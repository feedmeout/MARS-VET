/**
 * PseudonymisedIds — cross-device student-ID reservation.
 *
 * Pins the fix for the participant-ID collision: the S### mint counter was
 * device-local localStorage, so EVERY fresh device minted "S001". The
 * team-member dedupe (m.id === student.id) then collapsed all four teammates
 * into one member (roster stuck at 1/4, everyone captain), duplicate-role
 * blocking was defeated, and the rotation history marked all roles played
 * for everyone.
 *
 * Pinned behaviour:
 *   - final S### ids come from a CENTRAL Firestore transaction
 *     (reserveStudentId) over pseudonymised_ids_meta/studentCounter + the
 *     create-once pseudonymised_ids/student_S### reservation doc, so
 *     concurrent fresh devices always receive DISTINCT numbers;
 *   - the transaction probes past mapping docs left by older clients whose
 *     device-local counters lagged the shared counter;
 *   - offline, mintStudentId falls back to a device-suffixed PROVISIONAL id
 *     that CANNOT collide, is NOT spec-format (so safety nets keep retrying
 *     the central reservation), and is REUSED on later calls (one device
 *     never forks into two identities);
 *   - when the reservation finally lands, the provisional is upgraded in
 *     place: translate(provisional) → final S###, and the well-known
 *     localStorage identity keys are rewritten.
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
const pseudoCode = readFileSync(
    resolve(here, '..', '..', 'ar-app', 'js', 'pseudonymised-ids.js'), 'utf8');

/**
 * Minimal shared "cloud": a doc store with per-path versions and an
 * optimistic-concurrency runTransaction, so two devices' interleaved
 * reservation transactions genuinely conflict and retry like Firestore's.
 */
function makeCloud() {
    const docs = new Map();      // path → data
    const versions = new Map();  // path → int
    const bump = (p) => versions.set(p, (versions.get(p) || 0) + 1);

    const docRef = (path) => ({
        path,
        get: async () => snapshot(path),
        set: async (data, opts) => { write(path, data, opts); },
    });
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
                        // Yield a microtask so concurrent transactions interleave.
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
                if (conflict) continue;   // retry, like the real SDK
                for (const w of writes) write(w.path, w.data, w.opts);
                return result;
            }
            throw new Error('transaction: too much contention');
        },
    };
    return { db, docs };
}

/**
 * Load pseudonymised-ids.js in an isolated realm with a fresh (empty)
 * localStorage — i.e. a brand-new browser/device — optionally wired to a
 * shared cloud db and an auth stub.
 */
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
    const win = {
        localStorage,
        db,
        FirebaseService: { ensureAuth: async () => authUser },
    };
    const ctx = {
        window: win,
        localStorage,
        console: { log() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(pseudoCode, ctx);
    return { PseudonymisedIds: win.PseudonymisedIds, store, win };
}

test('two fresh devices reserve DISTINCT S### ids (no more everyone-is-S001)', async () => {
    const { db, docs } = makeCloud();
    const devA = loadDevice({ db });
    const devB = loadDevice({ db });

    const [a, b] = await Promise.all([
        devA.PseudonymisedIds.ensureReservedStudentId('C01'),
        devB.PseudonymisedIds.ensureReservedStudentId('C01'),
    ]);

    assert.match(a, /^S\d{3}$/);
    assert.match(b, /^S\d{3}$/);
    assert.notEqual(a, b, 'concurrent fresh devices must never share an id');
    assert.deepEqual([a, b].sort(), ['S001', 'S002']);

    // Both reservations exist as create-once mapping docs, and the shared
    // counter moved past them.
    assert.ok(docs.has('pseudonymised_ids/student_S001'));
    assert.ok(docs.has('pseudonymised_ids/student_S002'));
    assert.ok(docs.get('pseudonymised_ids_meta/studentCounter').next >= 3);
});

test('four devices, one shared deployment → four distinct ids', async () => {
    const { db } = makeCloud();
    const devices = [loadDevice({ db }), loadDevice({ db }), loadDevice({ db }), loadDevice({ db })];
    const ids = await Promise.all(devices.map((d) => d.PseudonymisedIds.ensureReservedStudentId()));
    assert.equal(new Set(ids).size, 4, 'all four ids must be distinct: ' + ids.join(','));
    ids.forEach((id) => assert.match(id, /^S\d{3}$/));
});

test('reservation probes PAST mapping docs left by old locally-counting clients', async () => {
    const { db, docs } = makeCloud();
    // An old client already synced S001–S003 without touching the counter.
    for (const n of [1, 2, 3]) {
        const pid = 'S00' + n;
        docs.set('pseudonymised_ids/student_' + pid,
            { entityType: 'student', internalId: pid, pseudoId: pid, assignedAt: 'x' });
    }
    const dev = loadDevice({ db });
    const id = await dev.PseudonymisedIds.ensureReservedStudentId();
    assert.equal(id, 'S004', 'must not re-issue an S### that already has a mapping doc');
});

test('offline fallback: device-suffixed provisional, reused, never spec-format, cross-device distinct', () => {
    const devA = loadDevice({ db: null });
    const devB = loadDevice({ db: null });

    const a1 = devA.PseudonymisedIds.mintStudentId('C01');
    const a2 = devA.PseudonymisedIds.mintStudentId();
    const b1 = devB.PseudonymisedIds.mintStudentId();

    assert.ok(devA.PseudonymisedIds.isProvisionalStudentId(a1), 'offline mint must be provisional: ' + a1);
    assert.equal(devA.PseudonymisedIds.isSpecFormat(a1), false, 'provisional must NOT pass isSpecFormat');
    assert.equal(a1, a2, 'same device must reuse its provisional (one device = one identity)');
    assert.notEqual(a1, b1, 'two offline devices must still differ');
});

test('provisional upgrades to the reserved S### on first successful sync', async () => {
    const { db, docs } = makeCloud();
    const dev = loadDevice({ db: null });   // starts offline

    const provisional = dev.PseudonymisedIds.mintStudentId('C01');
    // The app-level identity keys hold the provisional, as they would in the browser.
    dev.store.set('marsvet-participant-id', provisional);
    dev.store.set('marsvet-student-id', provisional);

    // Network comes back.
    dev.win.db = db;
    const finalId = await dev.PseudonymisedIds.ensureReservedStudentId('C01');

    assert.match(finalId, /^S\d{3}$/);
    assert.equal(dev.PseudonymisedIds.translate(provisional), finalId,
        'translate(provisional) must resolve to the reserved id');
    assert.equal(dev.store.get('marsvet-participant-id'), finalId,
        'LA identity key must be upgraded');
    assert.equal(dev.store.get('marsvet-student-id'), finalId,
        'app identity key must be upgraded');
    // The reservation doc records the provisional as internalId (research join).
    assert.equal(docs.get('pseudonymised_ids/student_' + finalId).internalId, provisional);
    // Subsequent sync mints hand back the reserved id — no new provisional.
    assert.equal(dev.PseudonymisedIds.mintStudentId(), finalId);
    // And repeated ensure calls are stable.
    assert.equal(await dev.PseudonymisedIds.ensureReservedStudentId(), finalId);
});

test('guest / no-auth devices never write a reservation and keep a provisional', async () => {
    const { db, docs } = makeCloud();
    const dev = loadDevice({ db, authUser: null });   // ensureAuth → null (guest mode)
    const id = await dev.PseudonymisedIds.ensureReservedStudentId();
    assert.ok(dev.PseudonymisedIds.isProvisionalStudentId(id),
        'without auth the device must fall back to a provisional: ' + id);
    assert.equal(docs.size, 0, 'no reservation docs may be written without auth');
});

test('assignStudentId never burns a local S### number on a provisional id', () => {
    const dev = loadDevice({ db: null });
    const provisional = dev.PseudonymisedIds.mintStudentId();
    const out = dev.PseudonymisedIds.getStudentPseudoId(provisional);
    assert.equal(out, provisional,
        'a provisional must resolve to itself until the central reservation lands');
});

test('one device never burns extra S###s: mint-scheduled upgrade + ensure coalesce into ONE reservation', async () => {
    const { db, docs } = makeCloud();
    const dev = loadDevice({ db });

    // Consent path: sync mint schedules a background reservation…
    const provisional = dev.PseudonymisedIds.mintStudentId('C01');
    assert.ok(dev.PseudonymisedIds.isProvisionalStudentId(provisional));
    // …and the join path asks for the reserved id at the same time.
    const [ensured] = await Promise.all([
        dev.PseudonymisedIds.ensureReservedStudentId('C01'),
        dev.PseudonymisedIds._studentUpgradePromise || Promise.resolve(null),
    ]);

    assert.match(ensured, /^S\d{3}$/);
    const reservations = [...docs.keys()].filter((k) => k.startsWith('pseudonymised_ids/student_'));
    assert.deepEqual(reservations, ['pseudonymised_ids/student_' + ensured],
        'exactly ONE reservation doc may exist for one device');
    assert.equal(docs.get('pseudonymised_ids_meta/studentCounter').next,
        parseInt(ensured.slice(1), 10) + 1,
        'the shared counter must advance by exactly one');
});
