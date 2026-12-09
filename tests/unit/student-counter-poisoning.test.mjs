/**
 * One anonymous write bricked pseudonym allocation for the whole cohort.
 *
 * `pseudonymised_ids_meta/studentCounter` holds `{ next: <int> }`. The rule
 * required only a strictly-greater int — no upper bound. reserveStudentId then
 * did
 *
 *     let next = Math.max(counterNext, seed, 1);
 *     for (let probes = 0; probes < 25 && next <= this.MAX_STUDENTS; probes++, next++) {
 *
 * so a single write of `{ next: 100000 }` by any signed-in client made the loop
 * BODY UNREACHABLE. Every later reservation fell straight through to
 * `throw new Error('student-id-space-exhausted')` and returned null.
 *
 * From that moment no new student ever received a canonical S###. They kept
 * device-local provisional ids, lost cross-device consistency, and the research
 * dataset started collecting identities that cannot be joined — with no error
 * anywhere a teacher would see it. Recovery required a teacher to delete the
 * counter doc, which is the only write students are not allowed.
 *
 * The counter is a low-water HINT. The reservation is the
 * `pseudonymised_ids/student_S###` doc, which the transaction probes before
 * claiming a number — so a counter outside the id space carries no information
 * worth obeying, and is now ignored and healed rather than trusted.
 *
 * The rules half (an upper bound on `next`, plus the heal) is pinned in
 * tests/firestore-rules/pseudonymised-ids.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const pseudoCode = readFileSync(resolve(repo, 'ar-app/js/pseudonymised-ids.js'), 'utf8');
const RULES = readFileSync(resolve(repo, 'firestore.rules'), 'utf8');

/** Same shared "cloud" shape the reservation suite uses. */
function makeCloud() {
    const docs = new Map();
    const versions = new Map();
    const bump = (p) => versions.set(p, (versions.get(p) || 0) + 1);

    const snapshot = (path) => {
        const data = docs.get(path);
        return {
            exists: data !== undefined,
            data: () => (data === undefined ? undefined : JSON.parse(JSON.stringify(data))),
        };
    };
    const write = (path, data, opts) => {
        const clean = JSON.parse(JSON.stringify(data));
        if (opts && opts.merge && docs.has(path)) {
            docs.set(path, Object.assign({}, docs.get(path), clean));
        } else {
            docs.set(path, clean);
        }
        bump(path);
    };
    const docRef = (path) => ({
        path,
        get: async () => snapshot(path),
        set: async (data, opts) => { write(path, data, opts); },
    });

    const db = {
        collection: (name) => ({
            doc: (id) => docRef(`${name}/${id}`),
            where: (field, _op, value) => ({
                get: async () => {
                    const hits = [];
                    for (const [p, d] of docs) {
                        if (p.startsWith(`${name}/`) && d && d[field] === value) {
                            hits.push({ id: p.slice(name.length + 1), data: () => JSON.parse(JSON.stringify(d)) });
                        }
                    }
                    return { empty: hits.length === 0, docs: hits, forEach: (fn) => hits.forEach(fn) };
                },
            }),
        }),
        runTransaction: async (fn) => {
            for (let attempt = 0; attempt < 20; attempt++) {
                const readVersions = new Map();
                const writes = [];
                const tx = {
                    get: async (ref) => {
                        readVersions.set(ref.path, versions.get(ref.path) || 0);
                        await Promise.resolve();
                        return snapshot(ref.path);
                    },
                    set: (ref, data, opts) => { writes.push({ path: ref.path, data, opts }); },
                    update: (ref, data) => { writes.push({ path: ref.path, data, opts: { merge: true } }); },
                };
                const result = await fn(tx);
                let conflict = false;
                for (const [p, v] of readVersions) {
                    if ((versions.get(p) || 0) !== v) { conflict = true; break; }
                }
                if (conflict) continue;
                for (const w of writes) write(w.path, w.data, w.opts);
                return result;
            }
            throw new Error('transaction: too much contention');
        },
    };
    return { db, docs };
}

let deviceSeq = 0;
// Each device is its own account: firestore.rules allow one student-id
// reservation per account (studentIdClaims).
function loadDevice({ db = null, authUser = { uid: 'anon-' + (++deviceSeq) } } = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage, db, FirebaseService: { ensureAuth: async () => authUser } };
    const ctx = { window: win, localStorage, console: { log() {}, warn() {}, error() {} } };
    ctx.globalThis = ctx;
    vm.runInNewContext(pseudoCode, ctx);
    return { PseudonymisedIds: win.PseudonymisedIds, store, win };
}

const reservation = (n) => ({
    entityType: 'student',
    internalId: 'S' + String(n).padStart(3, '0'),
    pseudoId: 'S' + String(n).padStart(3, '0'),
    assignedAt: '2026-01-01T00:00:00.000Z',
});

const counterOf = (docs) => (docs.get('pseudonymised_ids_meta/studentCounter') || {}).next;

// ---------------------------------------------------------------------------

test('a poisoned counter no longer stops the next student getting an S###', async () => {
    // The finding, exactly as filed.
    const { db, docs } = makeCloud();
    docs.set('pseudonymised_ids_meta/studentCounter', { next: 100000 });

    const dev = loadDevice({ db });
    const id = await dev.PseudonymisedIds.reserveStudentId('C01');
    assert.match(id, /^S\d{3}$/, 'a real reservation, not null');
    assert.equal(id, 'S001', 'and the first free number, since nothing was reserved');
});

test('the OLD arithmetic really did make the probe unreachable — demonstrated', () => {
    // No fake cloud needed: it is two lines of arithmetic.
    const MAX_STUDENTS = 500;
    const counterNext = 100000;
    const seed = 1;
    const next = Math.max(counterNext, seed, 1);
    assert.equal(next <= MAX_STUDENTS, false,
        'the loop guard was false on entry, so the body never ran');
    // Which lands on the throw, and reserveStudentId catches it and returns null.
    assert.equal(next, 100000);
});

test('the poisoned counter is healed on the way past', async () => {
    // Left alone it would keep failing every OTHER client — including ones
    // still running an old build.
    const { db, docs } = makeCloud();
    docs.set('pseudonymised_ids_meta/studentCounter', { next: 100000 });

    const dev = loadDevice({ db });
    await dev.PseudonymisedIds.reserveStudentId('C01');
    assert.equal(counterOf(docs), 2, 'back inside the id space');
});

test('it probes past reservations that already exist', async () => {
    // Ignoring the counter must not mean re-handing-out taken numbers. The
    // mapping doc is the reservation; the counter never was.
    const { db, docs } = makeCloud();
    docs.set('pseudonymised_ids_meta/studentCounter', { next: 999999 });
    for (const n of [1, 2, 3]) docs.set('pseudonymised_ids/student_S00' + n, reservation(n));

    const dev = loadDevice({ db });
    const id = await dev.PseudonymisedIds.reserveStudentId('C01');
    assert.equal(id, 'S004');
    assert.equal(counterOf(docs), 5);
});

test('concurrent devices still get DISTINCT ids through a poisoned counter', async () => {
    // The property the whole reservation mechanism exists for. A heal that
    // handed two students the same number would be worse than the brick.
    const { db, docs } = makeCloud();
    docs.set('pseudonymised_ids_meta/studentCounter', { next: 100000 });

    const devices = [0, 1, 2, 3].map(() => loadDevice({ db }));
    const ids = await Promise.all(devices.map(d => d.PseudonymisedIds.reserveStudentId('C01')));
    ids.forEach(id => assert.match(String(id), /^S\d{3}$/));
    assert.equal(new Set(ids).size, 4, 'all distinct: ' + ids.join(','));
});

test('a legitimate in-range counter is still obeyed', async () => {
    // The clamp must not become "always start at 1". Restarting the probe
    // from 1 on every reservation would make a full cohort quadratic and,
    // on an old client that minted locally without reservation docs, could
    // re-hand a number.
    const { db, docs } = makeCloud();
    docs.set('pseudonymised_ids_meta/studentCounter', { next: 42 });

    const dev = loadDevice({ db });
    assert.equal(await dev.PseudonymisedIds.reserveStudentId('C01'), 'S042');
    assert.equal(counterOf(docs), 43);
});

test('the last usable value is still usable', async () => {
    // MAX_STUDENTS itself is in range — an off-by-one here would silently
    // shrink the cohort by one student.
    const { db, docs } = makeCloud();
    const dev = loadDevice({ db });
    docs.set('pseudonymised_ids_meta/studentCounter', { next: dev.PseudonymisedIds.MAX_STUDENTS });

    const id = await dev.PseudonymisedIds.reserveStudentId('C01');
    assert.equal(id, 'S500');
    assert.equal(counterOf(docs), 501, 'and the resting value the rule allows');
});

test('a genuinely exhausted id space still returns null', async () => {
    // The clamp must not turn "full" into "start over and duplicate". Driven
    // against a shrunken MAX_STUDENTS so the test does not need 500 docs.
    const { db, docs } = makeCloud();
    const dev = loadDevice({ db });
    dev.PseudonymisedIds.MAX_STUDENTS = 3;
    for (const n of [1, 2, 3]) docs.set('pseudonymised_ids/student_S00' + n, reservation(n));
    docs.set('pseudonymised_ids_meta/studentCounter', { next: 100000 });

    assert.equal(await dev.PseudonymisedIds.reserveStudentId('C01'), null);
});

test('a missing or malformed counter is not fatal', async () => {
    for (const seedDoc of [undefined, { next: 'lots' }, { next: 0 }, { next: -5 }, {}]) {
        const { db, docs } = makeCloud();
        if (seedDoc !== undefined) docs.set('pseudonymised_ids_meta/studentCounter', seedDoc);
        const dev = loadDevice({ db });
        const id = await dev.PseudonymisedIds.reserveStudentId('C01');
        assert.equal(id, 'S001', 'counter=' + JSON.stringify(seedDoc));
    }
});

test('the clamp is anchored on MAX_STUDENTS, not a literal', () => {
    // A hardcoded 500 here and a changed constant there is how the bug comes
    // back silently.
    const at = pseudoCode.indexOf('const counterNext = (rawCounter >= 1 && rawCounter <= this.MAX_STUDENTS)');
    assert.notEqual(at, -1, 'the clamp must be expressed in terms of MAX_STUDENTS');
});

// ---------------------------------------------------------------------------
// The rules half, pinned in source. The emulator suite exercises it for real.
// ---------------------------------------------------------------------------

test('the rule caps `next` on both create and update', () => {
    const at = RULES.indexOf('match /pseudonymised_ids_meta/{docId} {');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    const caps = (block.match(/request\.resource\.data\.get\('next', 0\) <= 501/g) || []).length;
    assert.equal(caps, 2, 'create AND update — a hostile FIRST write bricks it just as well');
});

test('the rule still refuses a rewind from a healthy counter', () => {
    // The forward-only property the counter has always had. Rewinding a
    // healthy counter would make old clients re-mint reserved numbers.
    const at = RULES.indexOf('match /pseudonymised_ids_meta/{docId} {');
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(block, /request\.resource\.data\.get\('next', 0\) > resource\.data\.get\('next', 0\)/);
    // The heal is the ONLY exception, and only from a value past the range.
    assert.match(block, /resource\.data\.get\('next', 0\) > 500/);
});

test('501 is the resting value the client actually writes', () => {
    // The bound and the client must agree, or reserving the last student
    // fails at the rule.
    // _claimStudentSlot writes the claimed slot + 1, so S500 rests at 501.
    assert.match(pseudoCode, /next: n \+ 1,/);
    assert.match(pseudoCode, /MAX_STUDENTS: 500,/);
});
