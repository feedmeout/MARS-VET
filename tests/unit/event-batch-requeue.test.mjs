/**
 * Fails against the unmodified tree: 5 of 13.
 * saveEventsBatch re-enqueues on failure, so offline events are not dropped.
 *
 * A fresh failure joins the queue. A replay keeps the original row until
 * the server confirms the session or the event.
 *
 * syncLocalStorageToFirebase marks events and retires finished sessions only on success.
 *
 * In a trial lesson with 28 phones on 1 January 2027 two in five event documents
 * were second copies, and a refused batch was refused again on every load. Each
 * event now goes up once, and a refused batch in halves.
 *
 * Re-enqueueing the whole batch is safe because batch.commit() is atomic, every
 * document or none, so a retry cannot duplicate a subset. (Event docs get random
 * ids, so a partial write would make retrying unsafe.)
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
    return { svc, store, committed, win: ctx.window };
}

const evt = (i) => ({ eventId: 'e' + i, eventType: 'writing_event', sessionId: 's1', n: i });

test('MV-C-19: local session replay preserves each owner and leaves missing owners unassigned', async () => {
    const { svc, committed } = loadService({ seed: {
        la_sessions: '["s1","s2"]',
        la_session_s1: JSON.stringify({ session: { sessionId: 's1' }, events: [evt(1), { ...evt(2), teacherUid: 'old' }] }),
        la_session_s2: JSON.stringify({ session: { sessionId: 's2', teacherUid: 'old' }, events: [{ ...evt(3), sessionId: 's2' }] }),
    } });
    const sessions = [];
    svc.db.collection = () => ({ doc: () => ({ set: async doc => sessions.push(doc) }) });
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(sessions.map(s => s.teacherUid), [null, 'old']);
    assert.deepEqual(committed.map(e => e.teacherUid), [null, 'old', null]);
});

// A guest visit or a tracking preference pauses uploads on a shared device.
// The next permitted replay still needs the last student's unsent work.
for (const reason of ['guest', 'do not track', 'database unavailable']) {
    test('reconnecting with ' + reason + ' keeps the offline queue until a real upload', async () => {
        const { svc, store, committed, win } = loadService();
        delete svc._isWriteBlocked;
        const key = 'marsvet-fb-offline-queue';
        const db = svc.db;
        const sessions = [];
        db.collection = () => ({ doc: () => ({ set: async data => sessions.push(data) }) });
        svc.currentUser = { uid: 'student' };
        svc._enqueueOffline({ type: 'session', data: { sessionId: 's1', participantId: 'S001' } });
        svc._enqueueOffline({ type: 'event', data: { ...evt(1), participantId: 'S001' } });
        const saved = store.get(key);
        if (reason === 'guest') svc.guestMode = true;
        if (reason === 'do not track') win.MARSVET_doNotTrack = () => true;
        if (reason === 'database unavailable') svc.db = null;
        await svc.processOfflineQueue();
        assert.deepEqual([sessions.length, committed.length], [0, 0]);
        assert.equal(store.get(key), saved);
        assert.equal(svc.offlineQueue.length, 2);

        svc.db = db;
        svc.guestMode = false;
        win.MARSVET_doNotTrack = () => false;
        await svc.processOfflineQueue();
        assert.deepEqual(sessions.map(s => s.participantId), ['S001']);
        assert.deepEqual(committed.map(e => e.eventId), ['e1']);
        assert.equal(store.has(key), false);
    });
}

test('pausing collection while a session uploads keeps the next rows for a later replay', async () => {
    const { svc, store, committed } = loadService();
    delete svc._isWriteBlocked;
    svc.currentUser = { uid: 'student' };
    const sent = [];
    svc.db.collection = () => ({ doc: () => ({ set: async data => {
        sent.push(data.sessionId);
        if (sent.length === 1) svc.guestMode = true;
    } }) });
    svc._enqueueOffline({ type: 'session', data: { sessionId: 's1' } });
    svc._enqueueOffline({ type: 'session', data: { sessionId: 's2' } });
    svc._enqueueOffline({ type: 'event', data: evt(1) });
    await svc.processOfflineQueue();
    assert.deepEqual(sent, ['s1']);
    assert.equal(committed.length, 0);
    const saved = JSON.parse(store.get('marsvet-fb-offline-queue') || '[]');
    assert.deepEqual(saved.map(item => item.data.eventId || item.data.sessionId), ['s2', 'e1']);
    svc.guestMode = false;
    await svc.processOfflineQueue();
    assert.deepEqual(sent, ['s1', 's2']);
    assert.deepEqual(committed.map(e => e.eventId), ['e1']);
    assert.equal(store.has('marsvet-fb-offline-queue'), false);
});

test('a session retry keeps the untouched events on disk while the next session is pending', async () => {
    const { svc, store } = loadService();
    const key = 'marsvet-fb-offline-queue';
    svc.currentUser = { uid: 'student' };
    let during;
    svc.db.collection = () => ({ doc: () => ({ set: async data => {
        if (data.sessionId === 's1') throw new Error('unavailable');
        during = JSON.parse(store.get(key));
    } }) });
    svc._enqueueOffline({ type: 'session', data: { sessionId: 's1' } });
    svc._enqueueOffline({ type: 'session', data: { sessionId: 's2' } });
    svc._enqueueOffline({ type: 'event', data: evt(1) });
    await svc.processOfflineQueue();
    assert.deepEqual(during.map(item => item.data.eventId || item.data.sessionId).sort(), ['e1', 's1', 's2']);
    assert.deepEqual(JSON.parse(store.get(key)).map(item => item.data.sessionId), ['s1']);
});

test('overlapping reconnects send each confirmed batch once and keep only the failed batch', async () => {
    const { svc, store } = loadService();
    const key = 'marsvet-fb-offline-queue';
    const uploaded = [];
    let passes = 0;
    svc.db.batch = () => {
        const ids = [];
        return {
            set: (ref, data) => ids.push(data.eventId),
            commit: async () => {
                if (++passes === 2) throw new Error('unavailable');
                uploaded.push(...ids);
            },
        };
    };
    svc.offlineQueue = Array.from({ length: 451 }, (_, i) => ({ type: 'event', data: evt(i) }));
    svc._persistOfflineQueue();
    await Promise.all([svc.processOfflineQueue(), svc.processOfflineQueue()]);
    assert.equal(passes, 2);
    assert.deepEqual(JSON.parse(store.get(key)).map(item => item.data.eventId), ['e450']);
    await svc.processOfflineQueue();
    assert.deepEqual(uploaded, Array.from({ length: 451 }, (_, i) => 'e' + i));
    assert.equal(store.has(key), false);
});

test('a session replays after handover with its original teacher and the current writer', async () => {
    const { svc, store } = loadService();
    const writes = [];
    svc.db.collection = () => ({ doc: () => ({ set: async doc => writes.push(doc) }) });
    svc.currentUser = { uid: 'A' };
    svc._enqueueOffline({ type: 'session', data: { sessionId: 's1', participantId: 'S001' } });
    const queued = JSON.parse(store.get('marsvet-fb-offline-queue'))[0].data;
    assert.equal(queued.teacherUid, 'teacher-1');
    assert.ok(!('userId' in queued));
    svc.offlineQueue = [];
    svc._loadOfflineQueue();
    svc.currentUser = { uid: 'B' };
    svc._activeClassTeacherUid = () => 'teacher-2';
    svc._enqueueOffline({ type: 'session', data: { sessionId: 's2', teacherUid: 'explicit' } });
    await svc.processOfflineQueue();
    assert.deepEqual(writes.map(d => d.sessionId), ['s1', 's2']);
    assert.deepEqual(writes.map(d => d.teacherUid), ['teacher-1', 'explicit']);
    assert.equal(writes[0].participantId, 'S001');
    assert.ok(writes.every(d => d.userId === 'B'));
    assert.equal(store.has('marsvet-fb-offline-queue'), false);
});

test('queued events upload under the next account with their own participant and teacher', async () => {
    const { svc, committed } = loadService();
    svc.currentUser = { uid: 'A' };
    svc._enqueueOffline({ type: 'event', data: { ...evt(1), participantId: 'S001' } });
    assert.ok(!('userId' in svc.offlineQueue[0].data));
    svc.currentUser = { uid: 'B' };
    svc._activeClassTeacherUid = () => 'teacher-2';
    svc._enqueueOffline({ type: 'event', data: { ...evt(2), participantId: 'S002' } });
    await svc.processOfflineQueue();
    assert.deepEqual(committed.map(d => [d.eventId, d.userId, d.participantId, d.teacherUid]), [
        ['e1', 'B', 'S001', 'teacher-1'], ['e2', 'B', 'S002', 'teacher-2'],
    ]);
    assert.equal(svc.offlineQueue.length, 0);
});

test('retries and legacy queued rows never borrow a later teacher', async () => {
    const { svc, committed } = loadService();
    svc.currentUser = { uid: 'A' };
    svc._enqueueOffline({ type: 'event', data: { ...evt(1), teacherUid: null } });
    svc._activeClassTeacherUid = () => null;
    svc._enqueueOffline({ type: 'event', data: evt(2) });
    svc.offlineQueue.push({ type: 'event', data: { ...evt(3), userId: 'old' } });
    svc._activeClassTeacherUid = () => 'later';
    await svc.processOfflineQueue();
    assert.deepEqual(committed.map(d => d.teacherUid), [null, null, null]);
    assert.ok(committed.every(d => d.userId === 'A' && !('writerUid' in d)));
});

test('a refused session re-enqueues without acquiring the current teacher or writer', async () => {
    const { svc, store } = loadService();
    svc.offlineQueue.push({ type: 'session', data: { sessionId: 's', userId: 'A' } });
    svc.currentUser = { uid: 'B' };
    svc._activeClassTeacherUid = () => 'later';
    const writes = [];
    svc.db.collection = () => ({ doc: () => ({ set: async doc => {
        writes.push(doc);
        if (writes.length === 1) throw new Error('permission-denied');
    } }) });
    await svc.processOfflineQueue();
    assert.equal(writes.length, 1, 'a different account still attempts the write');
    assert.equal(writes[0].userId, 'B');
    assert.equal(writes[0].teacherUid, null);
    assert.deepEqual(JSON.parse(store.get('marsvet-fb-offline-queue')), [
        { type: 'session', data: { sessionId: 's', teacherUid: null } },
    ]);
    svc.currentUser = { uid: 'C' };
    await svc.processOfflineQueue();
    assert.equal(writes[1].userId, 'C');
    assert.equal(writes[1].teacherUid, null);
    assert.equal(svc.offlineQueue.length, 0);
});

test('a failed batch re-enqueues every event instead of dropping them', () => {
    const { svc } = loadService({ commitFails: true });
    return svc.saveEventsBatch([evt(1), evt(2), evt(3)]).then(() => {
        assert.equal(svc.offlineQueue.length, 3, 'all three must be kept');
        // Joined instead of deepEqual: the arrays are built inside the VM,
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

test('R2-MV-04: a full device cannot interrupt replay or undo a successful upload', async () => {
    const { svc, store, committed } = loadService({ seed: {
        la_sessions: '["s1","s2","s3"]',
        la_session_s1: JSON.stringify({ session: { endTime: new Date().toISOString() }, events: [evt(1)] }),
        la_session_s2: JSON.stringify({ session: {}, events: [evt(2)] }),
        la_session_s3: JSON.stringify({ session: {}, events: [evt(3)] }),
    } });
    svc.saveSession = async () => {};
    store.set = (key, value) => {
        if (key === 'la_session_s1' || key === 'la_session_s2') throw new Error('quota');
        Map.prototype.set.call(store, key, value);
    };
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(committed.map(e => e.eventId), ['e1', 'e2', 'e3']);
    assert.deepEqual(JSON.parse(store.get('la_synced_sessions')), ['s1']);
    assert.equal(svc.offlineQueue.length, 0);
    delete store.set;
    await svc.syncLocalStorageToFirebase();
    assert.equal(committed.length, 3);
    assert.equal(JSON.parse(store.get('la_session_s2')).events[0]._synced, true);
});

test('R2-MV-07: replay migrates legacy counts even when every event was sent', async () => {
    const { svc, store, committed } = loadService({ seed: {
        la_sessions: '["s1","s2"]', la_synced_count_s1: '2', la_synced_count_s2: '1',
        la_session_s1: JSON.stringify({ session: {}, events: [evt(1), { ...evt(2), _synced: false }, evt(3), { ...evt(4), _synced: true }] }),
        la_session_s2: JSON.stringify({ session: {}, events: [evt(5)] }),
    } });
    svc.saveSession = async () => {};
    await svc.syncLocalStorageToFirebase();
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(committed.map(e => e.eventId), ['e2', 'e3']);
    for (const id of ['s1', 's2']) {
        assert.ok(JSON.parse(store.get('la_session_' + id)).events.every(e => e._synced));
        assert.equal(store.has('la_synced_count_' + id), false);
    }
});

test('a failed batch leaves the same events available for retry', () => {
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
        assert.deepEqual(JSON.parse(store.get('la_session_s1')).events, events);
    });
});

test('a successful replay remembers event ids across truncation and appends during the write', async () => {
    const session = { sessionId: 's1', endTime: null };
    const events = [evt(1), evt(2), evt(3)];
    const { svc, store, committed } = loadService({
        seed: {
            la_sessions: JSON.stringify(['s1']),
            la_synced_sessions: '[]',
            la_session_s1: JSON.stringify({ session, events }),
        },
    });
    svc.saveSession = async () => {
        store.set('la_session_s1', JSON.stringify({ session, events: [evt(3), evt(4)] }));
    };
    await svc.syncLocalStorageToFirebase();
    svc.saveSession = async () => ({});
    await svc.syncLocalStorageToFirebase();
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(committed.map(e => e.eventId), ['e1', 'e2', 'e3', 'e4']);
    assert.ok(committed.every(e => !('_synced' in e)));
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

// The first student's tab stayed open while the next one signed in: every load
// put the first one's session row in the queue, which outlives them both, and
// the rules refused it each time. Fails against the unmodified tree: 1 of 1.
test('a session the replay cannot save stays in the archive and out of the queue', async () => {
    const copy = (endTime) => JSON.stringify({ session: { sessionId: 's1', participantId: 'S001', ...endTime }, events: [evt(1)] });
    const { svc, store, committed } = loadService({ seed: { la_sessions: '["s1"]', la_session_s1: copy({}) } });
    let refuse = true;
    const rows = [];
    svc.db.collection = () => ({ doc: () => ({ set: async (doc) => {
        if (refuse) throw new Error('permission-denied');
        rows.push(doc.sessionId);
    } }) });
    for (let load = 0; load < 3; load++) await svc.syncLocalStorageToFirebase();
    assert.equal(svc.offlineQueue.length, 0, 'nothing piles up');
    assert.equal(committed.length, 1, 'its events go up once');

    // Finished, and still refused: kept for the next load, not taken for sent.
    const kept = JSON.parse(store.get('la_session_s1'));
    kept.session.endTime = '2026-07-25T11:00:00Z';
    store.set('la_session_s1', JSON.stringify(kept));
    await svc.syncLocalStorageToFirebase();
    assert.equal(store.get('la_synced_sessions') || '[]', '[]');
    refuse = false;
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(rows, ['s1']);
    assert.equal(store.get('la_synced_sessions'), '["s1"]');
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

// What the rules refuse, one by one or a whole batch of more than `most`.
function rulesThatRefuse(svc, { ids = [], most = Infinity, all = false } = {}) {
    const landed = [], requests = [];
    const refusal = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
    svc.db.batch = () => {
        const rows = [];
        return {
            set: (ref, data) => rows.push(data.eventId),
            commit: async () => {
                requests.push(rows.length);
                if (all || rows.length > most || rows.some(id => ids.includes(id))) throw refusal();
                landed.push(...rows);
            },
        };
    };
    return { landed, requests };
}
const ids = (rows) => rows.map(row => row.data.eventId).join(',');

// Fails against the unmodified tree: 6 of 7 (a refused account already stopped).
test('one event the rules refuse does not hold back the others', async () => {
    const { svc, store } = loadService();
    const { landed } = rulesThatRefuse(svc, { ids: ['e5'] });
    svc.offlineQueue = Array.from({ length: 20 }, (_, i) => ({ type: 'event', data: evt(i) }));
    await svc.processOfflineQueue();
    assert.equal(landed.length, 19);
    assert.equal(new Set(landed).size, 19, 'each of them once');
    assert.equal(ids(JSON.parse(store.get('marsvet-fb-offline-queue'))), 'e5');
    await svc.processOfflineQueue();
    assert.equal(landed.length, 19, 'and the next replay tries that one only');
});

test('a batch too large for the rules goes up in parts', async () => {
    const { svc } = loadService();
    const { landed } = rulesThatRefuse(svc, { most: 10 });
    assert.equal(await svc.saveEventsBatch(Array.from({ length: 100 }, (_, i) => evt(i))), true);
    assert.equal(new Set(landed).size, 100);
    assert.equal(landed.length, 100);
    assert.equal(svc.offlineQueue.length, 0);
});

test('a refused account gives up after a few requests and keeps every event', async () => {
    const { svc } = loadService();
    const { requests } = rulesThatRefuse(svc, { all: true });
    await svc.saveEventsBatch(Array.from({ length: 900 }, (_, i) => evt(i)));
    assert.ok(requests.length <= 13, requests.length + ' requests');
    assert.equal(svc.offlineQueue.length, 900);
});

test('the replay of a session marks the events that landed and keeps the refused one', async () => {
    const { svc, store } = loadService({ seed: {
        la_sessions: '["s1"]',
        la_session_s1: JSON.stringify({ session: { sessionId: 's1', endTime: '2026-07-25T11:00:00Z' }, events: [evt(1), evt(2), evt(3)] }),
    } });
    svc.saveSession = async () => true;
    const { landed } = rulesThatRefuse(svc, { ids: ['e2'] });
    await svc.syncLocalStorageToFirebase();
    await svc.syncLocalStorageToFirebase();
    assert.equal(landed.join(','), 'e1,e3', 'once each, over two loads');
    assert.equal(JSON.parse(store.get('la_session_s1')).events.map(e => !!e._synced).join(','), 'true,false,true');
    assert.equal(store.get('la_synced_sessions') || '[]', '[]', 'the session is not finished with');
});

test('a write the SDK sent twice is saved, not queued', async () => {
    const { svc } = loadService();
    svc.db.collection = () => ({ add: async () => { throw Object.assign(new Error('Document already exists'), { code: 'already-exists' }); } });
    assert.equal(await svc.saveEvent(evt(1)), true);
    assert.equal(svc.offlineQueue.length, 0);
});

test('an event in the queue and in its session goes up once', async () => {
    const { svc, store, committed, win } = loadService({ seed: {
        la_sessions: '["s1"]',
        la_session_s1: JSON.stringify({ session: { sessionId: 's1', endTime: '2026-07-25T11:00:00Z' }, events: [evt(1), evt(2)] }),
    } });
    svc.saveSession = async () => true;
    win.LA = { sessionId: 's1', events: [evt(1), evt(2)] };
    svc.offlineQueue = [{ type: 'event', data: evt(1) }];
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(committed.map(e => e.eventId), ['e2'], 'the replay leaves the queued one');
    assert.equal(store.get('la_synced_sessions') || '[]', '[]', 'and the session open');
    await svc.processOfflineQueue();
    assert.ok(JSON.parse(store.get('la_session_s1')).events.every(e => e._synced), 'marked in the stored copy');
    assert.ok(win.LA.events.every(e => e._synced), 'and on the page');
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(committed.map(e => e.eventId), ['e2', 'e1']);
    assert.equal(store.get('la_synced_sessions'), '["s1"]');
});

test('an event whose live save is under way is not replayed beside it', async () => {
    const { svc, committed } = loadService({ seed: {
        la_sessions: '["s1"]',
        la_session_s1: JSON.stringify({ session: { sessionId: 's1' }, events: [evt(1), evt(2)] }),
    } });
    svc.saveSession = async () => true;
    let answer;
    const live = svc.db.collection;
    svc.db.collection = () => ({ ...live(), add: () => new Promise((resolve) => { answer = resolve; }) });
    const saving = svc.saveEvent(evt(1));
    await svc.syncLocalStorageToFirebase();
    assert.deepEqual(committed.map(e => e.eventId), ['e2']);
    answer();
    assert.equal(await saving, true);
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
