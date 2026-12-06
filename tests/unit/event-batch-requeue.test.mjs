/**
 * saveEventsBatch never re-enqueued on failure, so offline events were
 * dropped.
 *
 * The tell is in the same file: saveSession, twenty lines above, already does
 *
 *     catch (error) { ...; this._enqueueOffline({ type: 'session', data }); }
 *
 * The batch path only logged. And processOfflineQueue carries a comment
 * saying it drains first "so a failing save can re-enqueue without being
 * immediately wiped" — describing behaviour that did not exist. Drain, fail,
 * gone.
 *
 * A SECOND, QUIETER LOSS PATH sat in syncLocalStorageToFirebase: the
 * per-session high-water mark (`la_synced_count_<id>`) advanced whether or not
 * the batch landed, and a finished session was marked fully synced the same
 * way. A failed sync therefore marked its events as already-sent and NOTHING
 * would ever retry them.
 *
 * Re-enqueueing the whole batch is safe because batch.commit() is atomic —
 * every document or none — so a retry cannot duplicate a subset. Event docs
 * get random ids, so a partial write would have made retrying unsafe; that
 * property is what makes the fix possible.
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

// Same loader shape as dashboard-read-storm.test.mjs, with a batch that can
// be told to fail and a localStorage that records what was written.
function loadService({ commitFails = false, seed = {} } = {}) {
    const store = new Map(Object.entries(seed));
    const committed = [];
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const ctx = {
        window: { IS_FIREBASE_CONFIGURED: false, addEventListener() {}, localStorage },
        localStorage,
        console: { log() {}, warn() {}, error() {} },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'ts' } } },
        setTimeout, clearTimeout, Promise, JSON, Date, Map, Set, Array, Object,
        String, Number, TypeError, Error,
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/analytics/firebase-service.js')}\nthis.__S = FirebaseService;`, ctx);

    const svc = new ctx.__S();
    const staged = [];
    svc.db = {
        batch: () => ({
            set: (ref, data) => staged.push(data),
            commit: async () => {
                if (commitFails) throw new Error('permission-denied');
                committed.push(...staged.splice(0));
            },
        }),
        collection: () => ({ doc: () => ({}) }),
    };
    svc._isWriteBlocked = () => false;
    svc._activeClassTeacherUid = () => 'teacher-1';
    return { svc, store, committed };
}

const evt = (i) => ({ eventType: 'writing_event', sessionId: 's1', n: i });

test('a failed batch re-enqueues every event instead of dropping them', () => {
    // The finding.
    const { svc } = loadService({ commitFails: true });
    return svc.saveEventsBatch([evt(1), evt(2), evt(3)]).then(() => {
        assert.equal(svc.offlineQueue.length, 3, 'all three must be kept');
        // Joined rather than deepEqual: the arrays are built inside the VM,
        // so their prototype is another realm's and strict deepEqual rejects
        // structurally identical values (the same cross-realm trap as the batch-requeue case).
        assert.equal(svc.offlineQueue.map(i => i.type).join(','), 'event,event,event');
        assert.equal(svc.offlineQueue.map(i => i.data.n).join(','), '1,2,3');
    });
});

test('it reports failure so callers can react', () => {
    // Returning nothing is what let syncLocalStorageToFirebase advance its
    // high-water mark over a batch that never landed.
    const ok = loadService();
    const bad = loadService({ commitFails: true });
    return Promise.all([
        ok.svc.saveEventsBatch([evt(1)]).then(r => assert.equal(r, true, 'success reported')),
        bad.svc.saveEventsBatch([evt(1)]).then(r => assert.equal(r, false, 'failure reported')),
    ]);
});

test('a successful batch queues nothing', () => {
    // The guard against over-correcting into duplicate sends.
    const { svc, committed } = loadService();
    return svc.saveEventsBatch([evt(1), evt(2)]).then(() => {
        assert.equal(committed.length, 2, 'both were written');
        assert.equal(svc.offlineQueue.length, 0, 'and nothing was queued');
    });
});

test('the sync high-water mark does NOT advance past a failed batch', () => {
    // The second loss path: those events were marked already-sent and never
    // retried by anything.
    const session = { sessionId: 's1', endTime: null };
    const events = [evt(1), evt(2), evt(3)];
    const { svc, store } = loadService({
        commitFails: true,
        seed: {
            la_sessions: JSON.stringify(['s1']),
            la_synced_sessions: '[]',
            la_session_s1: JSON.stringify({ session, events }),
        },
    });
    svc.saveSession = async () => ({});
    return svc.syncLocalStorageToFirebase().then(() => {
        assert.equal(store.get('la_synced_count_s1'), undefined,
            'a failed batch must leave the mark where it was');
    });
});

test('a SUCCESSFUL sync still advances the mark', () => {
    // Otherwise every load re-pushes the same events and mints duplicates —
    // the exact thing the high-water mark exists to prevent.
    const session = { sessionId: 's1', endTime: null };
    const events = [evt(1), evt(2), evt(3)];
    const { svc, store } = loadService({
        seed: {
            la_sessions: JSON.stringify(['s1']),
            la_synced_sessions: '[]',
            la_session_s1: JSON.stringify({ session, events }),
        },
    });
    svc.saveSession = async () => ({});
    return svc.syncLocalStorageToFirebase().then(() => {
        assert.equal(store.get('la_synced_count_s1'), '3', 'the mark must move on success');
    });
});

test('a finished session is not retired when its events failed', () => {
    // Marking it synced retires a session whose events never arrived —
    // nothing would ever look at it again.
    const session = { sessionId: 's1', endTime: '2026-07-25T11:00:00Z' };
    const { svc, store } = loadService({
        commitFails: true,
        seed: {
            la_sessions: JSON.stringify(['s1']),
            la_synced_sessions: '[]',
            la_session_s1: JSON.stringify({ session, events: [evt(1)] }),
        },
    });
    svc.saveSession = async () => ({});
    return svc.syncLocalStorageToFirebase().then(() => {
        assert.equal(JSON.parse(store.get('la_synced_sessions')).length, 0,
            'the session must stay open for a retry');
    });
});

test('a finished session IS retired when its events landed', () => {
    const session = { sessionId: 's1', endTime: '2026-07-25T11:00:00Z' };
    const { svc, store } = loadService({
        seed: {
            la_sessions: JSON.stringify(['s1']),
            la_synced_sessions: '[]',
            la_session_s1: JSON.stringify({ session, events: [evt(1)] }),
        },
    });
    svc.saveSession = async () => ({});
    return svc.syncLocalStorageToFirebase().then(() => {
        assert.equal(JSON.parse(store.get('la_synced_sessions')).join(','), 's1');
    });
});

test('the queue is bounded, keeping the NEWEST', () => {
    // Re-enqueueing is what makes unbounded growth newly possible: a permanent
    // failure would re-add the same batch on every retry forever.
    const { svc } = loadService({ commitFails: true });
    const many = Array.from({ length: 2500 }, (_, i) => evt(i));
    return svc.saveEventsBatch(many).then(() => {
        assert.equal(svc.offlineQueue.length, 2000, 'capped');
        assert.equal(svc.offlineQueue[svc.offlineQueue.length - 1].data.n, 2499,
            'the newest event must survive the cap');
        assert.equal(svc.offlineQueue[0].data.n, 500, 'the oldest were the ones dropped');
    });
});

test('saveSession still re-enqueues — the pattern this was missing', () => {
    // Pinned because saveEventsBatch was the odd one out in its own file; if
    // the session path ever loses it too, both are silently dropping data.
    const src = read('ar-app/analytics/firebase-service.js');
    const fn = src.slice(src.indexOf('async saveSession('), src.indexOf('Save event to Firebase'));
    assert.ok(fn.length > 200, 'the extracted method must not be empty');
    assert.match(fn, /_enqueueOffline\(\{ type: 'session'/,
        'saveSession must still re-enqueue on failure');
});
