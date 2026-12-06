/**
 * "Delete my data" on a dropped connection did nothing, silently.
 *
 * data-erasure's fileRequest awaited `deletionRequests.add(...)` with no
 * deadline. Persistence is on (firebase-service calls
 * enablePersistence({synchronizeTabs:true})), so a write made after the
 * classroom wifi drops parks in IndexedDB and its promise NEVER RESOLVES NOR
 * REJECTS. That is the codebase's own documented rule, applied at four other
 * write sites — app.js OFFLINE_SUBMIT_TIMEOUT_MS, research-questionnaire's
 * withTimeout, hub.html HUB_SAVE_TIMEOUT_MS, the paper survey's _withTimeout —
 * and at the auth step INSIDE THE SAME FUNCTION, whose comment says "a hang
 * here would stall the erasure the student just asked for". The write itself
 * had no such guard.
 *
 * Everything the student is waiting for happens AFTER that await:
 *
 *   - the whole-keyspace sweep that removes marsvet_pseudonymised_ids — the
 *     on-device raw-identity → S### re-identification map — along with their
 *     written answers, the la_* analytics blobs and sessionStorage's
 *     studentName / studentId;
 *   - the "your consent has been withdrawn" confirmation;
 *   - the other identifiers: revokeConsent awaits each id in turn, so only
 *     the FIRST was ever attempted.
 *
 * So a student who tapped it on a dropped connection got no confirmation and
 * no local wipe, and on a shared classroom tablet their identity map was left
 * behind for the next child.
 *
 * The parked write is not abandoned — it still delivers on reconnect — and the
 * local queue adds a retry that survives the tab closing. A duplicate request
 * is harmless: the processor keys on the pseudonym.
 *
 * BEHAVIOURAL: the real module is executed against a write that never settles.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const QUEUE_KEY = 'marsvet-erasure-queue';

/**
 * Load the real module. `write` decides what add() does:
 *   'ok'      resolves with a doc ref (online)
 *   'parked'  never settles (offline, persistence on) — the case under test
 *   'throws'  rejects (a rules denial)
 * Timers fire for real, on a short clock, so the race can actually resolve.
 */
function loadErasure({ write = 'ok', storage = {} } = {}) {
    const store = new Map(Object.entries(storage));
    const writes = [];
    const scheduled = [];

    const auth = () => ({ currentUser: { uid: 'uid-1' }, signInAnonymously: async () => ({ user: { uid: 'uid-1' } }) });
    const firestore = () => ({
        collection: (name) => ({
            add: (payload) => {
                if (write === 'throws') return Promise.reject(new Error('PERMISSION_DENIED'));
                if (write === 'parked') return new Promise(() => {});   // never settles
                writes.push({ collection: name, payload });
                return Promise.resolve({ id: 'req-' + writes.length });
            },
        }),
    });
    firestore.FieldValue = { serverTimestamp: () => 'ts' };

    const ctx = {
        window: { firebase: { auth, firestore, apps: [{}] }, addEventListener() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: { log() {}, warn() {}, error() {} },
        // Real timers, but collapsed: the module's own deadline is 6s and a
        // test must not wait for it. Every scheduled callback is recorded so
        // the assertions can show the deadline was actually used.
        setTimeout: (fn, ms) => { scheduled.push(ms); return setTimeout(fn, 1); },
        clearTimeout,
        JSON, Date, Array, Promise, Error, Object, String, Number,
    };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/data-erasure.js'), ctx);

    return {
        api: ctx.window.DataErasure,
        writes, scheduled,
        queue: () => JSON.parse(store.get(QUEUE_KEY) || '[]'),
    };
}

// ── the finding ──────────────────────────────────────────────────────────────

test('a write that never settles no longer stalls the erasure', async () => {
    const e = loadErasure({ write: 'parked' });
    const res = await e.api.fileRequest({ pseudonym: 'S001', authUid: 'uid-1' });
    assert.equal(res.ok, true, 'the caller must get an answer, so the local wipe runs');
    assert.equal(res.timedOut, true);
    assert.equal(res.queued, true);
});

test('and the request is kept, so it is filed on reconnect', async () => {
    const e = loadErasure({ write: 'parked' });
    await e.api.fileRequest({ pseudonym: 'S001', authUid: 'uid-1' });
    assert.equal(e.queue().length, 1, 'a withdrawal must never be dropped');
    assert.equal(e.queue()[0].pseudonym, 'S001');
});

test('every identifier gets attempted, not just the first', async () => {
    // The fix files one request per id, sequentially awaited. Before the deadline
    // the first parked call swallowed the rest.
    const e = loadErasure({ write: 'parked' });
    const ids = ['S001', 'P_ab12cd34', 'prov-1'];
    for (const id of ids) await e.api.fileRequest({ pseudonym: id, authUid: 'uid-1' });
    assert.deepEqual(e.queue().map((q) => q.pseudonym), ids);
});

test('the deadline is what does it, not a swallowed error', async () => {
    const e = loadErasure({ write: 'parked' });
    await e.api.fileRequest({ pseudonym: 'S001' });
    assert.ok(e.scheduled.includes(6000),
        'expected the 6s file deadline among ' + JSON.stringify(e.scheduled));
});

// ── nothing else moved ───────────────────────────────────────────────────────

test('an online write still reports its request id and queues nothing', async () => {
    const e = loadErasure({ write: 'ok' });
    const res = await e.api.fileRequest({ pseudonym: 'S001', authUid: 'uid-1' });
    assert.equal(res.ok, true);
    assert.match(String(res.requestId), /^req-/);
    assert.equal(res.timedOut, undefined);
    assert.equal(e.queue().length, 0, 'a confirmed write must not leave a retry behind');
    assert.equal(e.writes.length, 1);
    assert.equal(e.writes[0].collection, 'deletionRequests');
});

test('a denied write still falls back to the queue', async () => {
    const e = loadErasure({ write: 'throws' });
    const res = await e.api.fileRequest({ pseudonym: 'S001' });
    assert.equal(res.queued, true);
    assert.equal(e.queue().length, 1);
});

test('a request with no identifiers is still refused', async () => {
    const e = loadErasure({ write: 'ok' });
    const res = await e.api.fileRequest({});
    assert.equal(res.ok, false);
    assert.equal(e.queue().length, 0);
});

// ── the premise ──────────────────────────────────────────────────────────────

test('persistence really is on, which is why an offline write parks', () => {
    assert.match(read('ar-app/analytics/firebase-service.js'),
        /enablePersistence\(\{\s*synchronizeTabs: true\s*\}\)/);
});

test('the same function already deadlined its auth step, for this reason', () => {
    // The inconsistency the fix closes: one await guarded, the next not.
    const src = read('ar-app/js/data-erasure.js');
    assert.match(src, /a hang here would stall the erasure the student just asked for/);
    assert.match(src, /const FILE_TIMEOUT_MS = 6000;/);
    assert.match(src, /Promise\.race\(\[\s*\n\s*db\.collection\(COLLECTION\)\.add\(/);
});

test('and the local wipe still runs after the call, where it always did', () => {
    // The reason the deadline matters: everything below is downstream of it.
    const app = read('ar-app/app.js');
    const file = app.indexOf('await window.DataErasure.fileRequest');
    assert.notEqual(file, -1);
    const sweep = app.indexOf('marsvet_pseudonymised_ids', file);
    assert.ok(sweep > file, 'the keyspace sweep must still come after the filing');
});
