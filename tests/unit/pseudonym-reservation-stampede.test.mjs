/**
 * "Pseudonym reservation: unbounded scan + one hot counter → sign-in
 * stampede splits research identities."
 *
 * Two defects, and the second is the one that costs data.
 *
 * ── 1. A scan that could never succeed ─────────────────────────────────────
 *
 * Before the transaction, reserveStudentId ran
 *
 *     coll.where('entityType', '==', 'student').get()
 *
 * to seed the probe past any S### already on record. That is a LIST, and the rules
 * made list teacher-only precisely because one query returning the whole map
 * WAS the exploit — firestore.rules says so in a comment beside the rule.
 * Students sign in ANONYMOUSLY. So for every student, on every sign-in, the scan
 * was a guaranteed round-trip to a PERMISSION_DENIED that fell into a catch
 * and left `seed` at 1.
 *
 * Unbounded, too: had it been permitted it would have read every student
 * mapping in the deployment on every reservation — a class signing in at once
 * turning into thousands of reads for a number the counter already holds.
 *
 * ── 2. The stampede ────────────────────────────────────────────────────────
 *
 * A class signs in together. Every device reads the same counter, probes
 * forward over the same reservation docs, and picks the same free slot — a
 * concurrent create is invisible to `tx.get` until it commits. One device
 * wins; the rest hit contention and Firestore re-runs them IMMEDIATELY, at
 * which point they collide again on the next slot. The herd stays in
 * lockstep, resolves roughly one device per round, and the tail runs out of
 * internal retries and gives up.
 *
 * A device with no reservation keeps its PROVISIONAL id. Its research rows
 * are then keyed to a different identity from the same student's later rows —
 * a split identity in the dataset, which is far worse than a slow sign-in.
 *
 * ── Why the fix jitters TIME and not the ID SPACE ──────────────────────────
 *
 * Starting each retry at a random offset would also break the lockstep, and
 * was rejected: the counter only ever moves forward (firestore.rules enforces
 * it), so a jittered winner would drag it past slots nobody claimed and leave
 * permanent holes in the S### space. Spreading retries in TIME keeps the ids
 * dense — once the losers can actually see the winner's doc, the probe loop
 * already does the right thing. That property is asserted below, because it
 * is the whole reason for the choice.
 *
 * BEHAVIOURAL. A shared doc store with real optimistic concurrency and a
 * REALISTIC internal retry budget, so the stampede actually reproduces. The
 * pre-existing reservation harness allows 20 internal retries, which is
 * generous enough to hide the stampede entirely.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'js', 'pseudonymised-ids.js'), 'utf8');

/**
 * A shared "cloud" with optimistic concurrency.
 *
 * @param txRetries how many times runTransaction re-runs a conflicted
 *   attempt before throwing. Firestore's compat SDK uses 5; the point of
 *   making it a knob is that a generous budget hides the very bug under test.
 * @param denyList  refuse `where().get()`, the way firestore.rules refuses a
 *   list from a non-teacher.
 */
function makeCloud({ txRetries = 5, denyList = false } = {}) {
    const docs = new Map();
    const versions = new Map();
    const stats = { listCalls: 0, txAttempts: 0 };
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
        docs.set(path, (opts && opts.merge && docs.has(path))
            ? Object.assign({}, docs.get(path), clean) : clean);
        bump(path);
    };
    const docRef = (path) => ({ path, get: async () => snapshot(path) });

    const db = {
        collection: (name) => ({
            doc: (id) => docRef(`${name}/${id}`),
            where: (field, _op, value) => ({
                get: async () => {
                    stats.listCalls++;
                    if (denyList) {
                        const e = new Error('Missing or insufficient permissions.');
                        e.code = 'permission-denied';
                        throw e;
                    }
                    const hits = [];
                    for (const [p, d] of docs) {
                        if (p.startsWith(`${name}/`) && d && d[field] === value) {
                            hits.push({ id: p.slice(name.length + 1),
                                data: () => JSON.parse(JSON.stringify(d)) });
                        }
                    }
                    return { empty: !hits.length, docs: hits, forEach: (fn) => hits.forEach(fn) };
                },
            }),
        }),
        runTransaction: async (fn) => {
            for (let attempt = 0; attempt < txRetries; attempt++) {
                stats.txAttempts++;
                const readVersions = new Map();
                const writes = [];
                const tx = {
                    get: async (ref) => {
                        readVersions.set(ref.path, versions.get(ref.path) || 0);
                        await Promise.resolve();     // let peers interleave
                        return snapshot(ref.path);
                    },
                    set: (ref, data, opts) => writes.push({ path: ref.path, data, opts }),
                    update: (ref, data) => writes.push({ path: ref.path, data, opts: { merge: true } }),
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
    return { db, docs, stats };
}

/** One fresh device (empty localStorage), wired to a shared cloud. */
let deviceSeq = 0;
// Each device is its own anonymous account: firestore.rules allow one
// student-id reservation per account (studentIdClaims).
function device({ db, authUser = { uid: 'anon-' + (++deviceSeq), isAnonymous: true } } = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage, db, FirebaseService: { ensureAuth: async () => authUser } };
    const ctx = {
        window: win,
        localStorage,
        console: { log() {}, warn() {}, error() {} },
        // The backoff needs a real timer. Without it the retry path throws a
        // ReferenceError and the cases would test nothing.
        setTimeout, clearTimeout, Math, Date, Promise, JSON, Object, String, Number,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(SRC, ctx);
    return win.PseudonymisedIds;
}

// ---------------------------------------------------------------------------
// The stampede.
// ---------------------------------------------------------------------------

test('a whole class signing in at once all get a real S###', async () => {
    // The finding. 30 devices, one counter, a realistic internal retry budget.
    const cloud = makeCloud({ txRetries: 5, denyList: true });
    const devices = Array.from({ length: 30 }, () => device({ db: cloud.db }));
    const ids = await Promise.all(devices.map((p) => p.reserveStudentId('C01')));

    const failed = ids.filter((x) => x === null);
    assert.equal(failed.length, 0,
        `${failed.length}/30 devices fell back to a provisional id — split identities`);
    assert.equal(new Set(ids).size, 30, 'every device must get a DISTINCT id');
    for (const id of ids) assert.match(id, /^S\d{3}$/, id);
});

test('and the ids stay dense — no holes in the S### space', async () => {
    // The reason the fix jitters TIME rather than the id space. The counter
    // only moves forward, so a hole is permanent.
    const cloud = makeCloud({ txRetries: 5, denyList: true });
    const ids = await Promise.all(Array.from({ length: 20 },
        () => device({ db: cloud.db }).reserveStudentId('C01')));
    const nums = ids.map((s) => parseInt(s.slice(1), 10)).sort((a, b) => a - b);
    assert.deepEqual(nums, Array.from({ length: 20 }, (_, i) => i + 1),
        `expected S001..S020 with no gaps, got ${nums.join(',')}`);
});

test('a second wave continues from where the first stopped', async () => {
    // Two classes on the same deployment. The counter is a low-water hint, so
    // the case also proves the hint is still being advanced correctly.
    const cloud = makeCloud({ txRetries: 5, denyList: true });
    const wave = () => Promise.all(Array.from({ length: 10 },
        () => device({ db: cloud.db }).reserveStudentId('C01')));
    const first = await wave();
    const second = await wave();
    const all = [...first, ...second];
    assert.equal(new Set(all).size, 20, 'no id may be handed out twice');
    assert.ok(!all.includes(null));
});

test('one device alone still gets S001 on the first try', async () => {
    // The common case must not pay for the burst case.
    const cloud = makeCloud({ txRetries: 5, denyList: true });
    assert.equal(await device({ db: cloud.db }).reserveStudentId('C01'), 'S001');
    assert.equal(cloud.stats.txAttempts, 1, 'no retry, no backoff, for an uncontended sign-in');
});

// ---------------------------------------------------------------------------
// The scan that could never succeed.
// ---------------------------------------------------------------------------

test('an anonymous student never issues the denied list query', async () => {
    // Students are anonymous, and `list` is teacher-only since the fix. The old
    // code paid a round-trip for a guaranteed PERMISSION_DENIED on every
    // single sign-in.
    const cloud = makeCloud({ denyList: true });
    const id = await device({ db: cloud.db }).reserveStudentId('C01');
    assert.equal(id, 'S001');
    assert.equal(cloud.stats.listCalls, 0, 'no list may be attempted for an anonymous client');
});

test('a signed-in teacher still runs the seed, and it still heals', async () => {
    // The seed's real job: a counter lagging mapping docs written by older
    // clients with device-local counters. Dropping it wholesale would lose
    // that, so it is kept exactly where it works.
    const cloud = makeCloud();
    cloud.docs.set('pseudonymised_ids/student_S042', {
        entityType: 'student', pseudoId: 'S042', internalId: 'S042',
    });
    // The counter still says 1 — the lag the seed exists to repair.
    const id = await device({ db: cloud.db, authUser: { uid: 't1', isAnonymous: false } })
        .reserveStudentId('C01');
    assert.equal(cloud.stats.listCalls, 1, 'the teacher path must still seed');
    assert.equal(id, 'S043', 'and must probe PAST the highest id on record');
});

test('a denied seed for a teacher is still non-fatal', async () => {
    // Rules can tighten. A seed that throws must never take the reservation
    // down with it — the in-transaction probe is what guarantees correctness.
    const cloud = makeCloud({ denyList: true });
    const id = await device({ db: cloud.db, authUser: { uid: 't1', isAnonymous: false } })
        .reserveStudentId('C01');
    assert.equal(cloud.stats.listCalls, 1);
    assert.equal(id, 'S001');
});

test('a guest reserves nothing at all', async () => {
    // ensureAuth returns null in guest mode; guests keep a provisional id and
    // never write research data. Unchanged, and worth pinning next to a change
    // that touches every other exit from reserveStudentId.
    const cloud = makeCloud();
    const id = await device({ db: cloud.db, authUser: null }).reserveStudentId('C01');
    assert.equal(id, null);
    assert.equal(cloud.stats.txAttempts, 0);
    assert.equal(cloud.stats.listCalls, 0);
});

// ---------------------------------------------------------------------------
// Contention is not exhaustion. Conflating them made a nearly-empty id space
// report as full, and would stop a retry loop that should keep going.
// ---------------------------------------------------------------------------

test('a busy probe window and a full id space raise DIFFERENT errors', () => {
    const src = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(src, /next > this\.MAX_STUDENTS\s*\?\s*'student-id-space-exhausted'\s*:\s*'student-slot-window-busy'/);
});

test('a genuinely full id space fails fast, without burning the retries', async () => {
    // Retrying a full space is pure delay on a sign-in that cannot succeed.
    const cloud = makeCloud();
    const p = device({ db: cloud.db, authUser: { uid: 'a', isAnonymous: true } });
    p.MAX_STUDENTS = 3;
    for (const n of ['S001', 'S002', 'S003']) {
        cloud.docs.set('pseudonymised_ids/student_' + n,
            { entityType: 'student', pseudoId: n, internalId: n });
    }
    const before = cloud.stats.txAttempts;
    assert.equal(await p.reserveStudentId('C01'), null);
    assert.equal(cloud.stats.txAttempts - before, 1,
        'exhaustion must not be retried six times');
});

test('exhaustion is still reported when the space really is full', async () => {
    // The half that must not be lost while making contention retryable.
    const cloud = makeCloud();
    // Each device is its own VM realm, so the cap has to be set on EACH of
    // them. Setting it on the first and reusing only the shared cloud proved
    // nothing — the later devices still carried MAX_STUDENTS 500 and happily
    // handed out S003.
    const capped = () => {
        // A new account each time: one account holds one id (studentIdClaims).
        const p = device({ db: cloud.db });
        p.MAX_STUDENTS = 2;
        return p;
    };
    assert.equal(await capped().reserveStudentId('C01'), 'S001');
    assert.equal(await capped().reserveStudentId('C01'), 'S002');
    assert.equal(await capped().reserveStudentId('C01'), null,
        'the third must not invent an id past the maximum');
});

// ---------------------------------------------------------------------------
// The backoff itself.
// ---------------------------------------------------------------------------

test('the backoff is FULL jitter, not delay-plus-a-bit', async () => {
    // A herd that all waits ~the same time is still a herd. The draw has to
    // span the whole window to de-synchronise thirty devices.
    const p = device({ db: makeCloud().db });
    const draws = [];
    const realTimeout = setTimeout;
    const ctxTimeout = (fn, ms) => { draws.push(ms); return realTimeout(fn, 0); };
    // Re-lift the backoff against an instrumented timer.
    const backoff = new Function('setTimeout', 'Math', 'self',
        'return ' + p._reserveBackoff.toString().replace(/^_reserveBackoff/, 'function')
            .replace(/this\./g, 'self.') + ';')(ctxTimeout, Math, p);
    for (let i = 0; i < 200; i++) await backoff(0);
    assert.ok(Math.min(...draws) < 20, 'some draws must be near zero');
    assert.ok(Math.max(...draws) >= 100, 'and some near the top of the window');
    assert.ok(draws.every((d) => d >= 0 && d < p.RESERVE_BACKOFF_MS), 'all inside [0, base)');
});

test('the backoff grows, and is capped', async () => {
    const p = device({ db: makeCloud().db });
    const draws = [];
    const realTimeout = setTimeout;
    const ctxTimeout = (fn, ms) => { draws.push(ms); return realTimeout(fn, 0); };
    const backoff = new Function('setTimeout', 'Math', 'self',
        'return ' + p._reserveBackoff.toString().replace(/^_reserveBackoff/, 'function')
            .replace(/this\./g, 'self.') + ';')(ctxTimeout, Math, p);
    for (let a = 0; a < 12; a++) await backoff(a);
    assert.ok(draws.every((d) => d < p.RESERVE_BACKOFF_MAX_MS),
        'a runaway window would stall a sign-in for minutes');
    assert.ok(Math.max(...draws) > p.RESERVE_BACKOFF_MS,
        'later attempts must be able to wait longer than the first');
});

test('the tuning constants are sized for a class, and stated', () => {
    const p = device({ db: makeCloud().db });
    assert.ok(p.RESERVE_PROBES >= 30, 'one pass must clear a class-sized burst');
    assert.ok(p.RESERVE_ATTEMPTS >= 4 && p.RESERVE_ATTEMPTS <= 10);
    assert.ok(p.RESERVE_BACKOFF_MAX_MS <= 5000,
        'the worst case is a student staring at a sign-in screen');
});

// ---------------------------------------------------------------------------
// Nothing about the identity contract moved.
// ---------------------------------------------------------------------------

test('the reservation doc still records no PII', async () => {
    // The row rewrites the function around that write; the shape guard
    // must survive untouched.
    const cloud = makeCloud();
    const p = device({ db: cloud.db });
    await p.reserveStudentId('C01', 'Maria Papadopoulou');
    const doc = cloud.docs.get('pseudonymised_ids/student_S001');
    assert.equal(doc.pseudoId, 'S001');
    assert.equal(doc.entityType, 'student');
    assert.ok(!/Maria|Papadopoulou/.test(JSON.stringify(doc)),
        'a typed name must never reach the reservation doc');
});

test('a provisional id is still carried onto the reservation', async () => {
    // How rows written before the reservation join to the final S###.
    const cloud = makeCloud();
    const p = device({ db: cloud.db });
    const provisional = p.mintStudentId('C01');
    assert.ok(provisional, 'a provisional id should exist to carry');
    await p.reserveStudentId('C01', provisional);
    const doc = cloud.docs.get('pseudonymised_ids/student_S001');
    assert.equal(doc.internalId, provisional);
});

test('the counter is still moved forward, never backward', async () => {
    // firestore.rules enforces monotonicity; the client must not be the thing
    // that tries to violate it.
    const cloud = makeCloud({ denyList: true });
    await Promise.all(Array.from({ length: 6 },
        () => device({ db: cloud.db }).reserveStudentId('C01')));
    const counter = cloud.docs.get('pseudonymised_ids_meta/studentCounter');
    assert.equal(counter.next, 7, 'six reservations must leave the hint at 7');
});

// ---------------------------------------------------------------------------
// One reservation per account (studentIdClaims), and a counter that lies.
// ---------------------------------------------------------------------------

test('every reservation writes the account\'s claim in the same transaction', async () => {
    const cloud = makeCloud({ denyList: true });
    const id = await device({ db: cloud.db, authUser: { uid: 'kid-1', isAnonymous: true } }).reserveStudentId('C01');
    assert.equal(id, 'S001');
    assert.equal((cloud.docs.get('studentIdClaims/kid-1') || {}).pseudoId, 'S001',
        'firestore.rules refuse a student_S### doc that arrives without its claim');
    assert.ok(cloud.docs.has('pseudonymised_ids/student_S001'));
});

test('one account, one id: the same account on a second device gets its id back', async () => {
    // A student signing in on a second tablet (or a device that lost its
    // local mapping) used to reserve a second S### and split the identity.
    // A script with one account can no longer walk the id space either.
    const cloud = makeCloud({ denyList: true });
    const first = await device({ db: cloud.db, authUser: { uid: 'kid-2', isAnonymous: false } }).reserveStudentId('C01');
    const again = await device({ db: cloud.db, authUser: { uid: 'kid-2', isAnonymous: false } }).reserveStudentId('C01');
    assert.equal(again, first);
    const reservations = [...cloud.docs.keys()].filter((k) => k.startsWith('pseudonymised_ids/student_'));
    assert.equal(reservations.length, 1, 'no second reservation for the same account');
});

test('a counter pushed past the space no longer strands a class bigger than the probe window', async () => {
    // One write of {next: 501} sent every client back to probing S001..S040,
    // and a cohort past S040 then got no id at all. The rules now let only a
    // reservation move the counter; the client also stops trusting a counter
    // that points nowhere useful, and finds the frontier itself.
    const cloud = makeCloud({ denyList: true });
    for (let n = 1; n <= 60; n++) {
        const pid = 'S' + String(n).padStart(3, '0');
        cloud.docs.set(`pseudonymised_ids/student_${pid}`, { entityType: 'student', internalId: pid, pseudoId: pid });
    }
    cloud.docs.set('pseudonymised_ids_meta/studentCounter', { next: 501 });
    const id = await device({ db: cloud.db }).reserveStudentId('C01');
    assert.equal(id, 'S061', 'the first free slot after the real frontier');
    assert.equal(cloud.docs.get('pseudonymised_ids_meta/studentCounter').next, 62,
        'and the counter is healed to just past it');
});
