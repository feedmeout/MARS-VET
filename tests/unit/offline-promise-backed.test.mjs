/**
 * Fails against the unmodified tree: 1 of 11.
 * The offline card's promise is kept by real mechanisms.
 *
 * The writing screen shows: "You can keep writing. We're holding your team's
 * response on the device, and it will upload automatically the moment the
 * connection returns."
 *
 * That promise is kept by two REAL mechanisms: Firestore's IndexedDB persistence
 * and FirebaseService's own offlineQueue, which catches writes that fail outright,
 * persists them and re-sends them. The second covers a browser where IndexedDB is
 * unavailable (Safari Private Browsing), where persistence cannot help.
 *
 * OfflineManager's reconnect handler (processLocalQueue) drains that queue, not an
 * array nothing writes to ('marsvet-offline-queue' via queueForSync(), which has no
 * callers). The service-worker half is consistent too: sw.js's processOfflineQueue
 * does
 *
 *     fetch(data.url, { method: data.method, body: JSON.stringify(data.body) })
 *
 * so anything posted as a QUEUE_ANALYTICS payload would need a url, method and
 * body, or every queued item would throw, be caught and be retained forever.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoSource, loadMethod } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const OM = read('ar-app/js/offline-manager.js');
const SW = read('ar-app/sw.js');
const FS = read('ar-app/analytics/firebase-service.js');

// Code only — the fix quotes the old queue in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real processLocalQueue, lifted and executed. */
function drainWith(firebaseService) {
    const start = OM.indexOf('async processLocalQueue() {');
    assert.notEqual(start, -1, 'processLocalQueue must still exist');
    const end = OM.indexOf('\n    },', start);
    assert.notEqual(end, -1);
    const body = OM.slice(OM.indexOf('{', start) + 1, end);
    // eslint-disable-next-line no-new-func
    const fn = new Function('window', 'console',
        `return (async function () { ${body} })();`);
    return fn({ FirebaseService: firebaseService }, { warn() {} });
}

test('reconnect now drains the queue that actually holds things', async () => {
    // It drains the queue that holds things, not an array nothing writes to.
    let drained = false;
    await drainWith({ processOfflineQueue: async () => { drained = true; } });
    assert.equal(drained, true);
});

test('the OLD queue had no writers — demonstrated', () => {
    // queueForSync was the only thing that could populate it, and nothing
    // called queueForSync. Scanned across the whole app.
    const everywhere = ['ar-app/js/offline-manager.js', 'ar-app/app.js',
                        'ar-app/analytics/la-module.js', 'ar-app/js/session-lock.js']
        .map(repoSource).map(code).join('\n');
    assert.ok(!/queueForSync\s*\(/.test(everywhere),
        'queueForSync must be gone entirely, not merely uncalled');
});

test('a missing FirebaseService cannot break the reconnect handler', async () => {
    // offline-manager loads on surfaces that may not have it.
    await assert.doesNotReject(() => drainWith(undefined));
    await assert.doesNotReject(() => drainWith({}));
});

test('a failing drain is caught, so the queue survives to retry', async () => {
    // The queue persists itself; swallowing the error here is what lets the
    // next reconnect try again rather than losing what it held.
    await assert.doesNotReject(() =>
        drainWith({ processOfflineQueue: async () => { throw new Error('offline'); } }));
});

test('the real queue persists to localStorage and re-sends', () => {
    // Why delegating is enough. The queue is the mechanism the card's promise
    // actually rests on when IndexedDB is unavailable.
    assert.match(FS, /_enqueueOffline\(item\) \{[\s\S]*?this\.offlineQueue\.push\(item\);\s*this\._persistOfflineQueue\(\);/);
    assert.match(FS, /localStorage\.setItem\(FirebaseService\.OFFLINE_QUEUE_KEY,/);
    assert.match(FS, /async processOfflineQueue\(\) \{/);
    // And it is fed by the write paths that matter.
    assert.match(FS, /this\._enqueueOffline\(\{ type: 'session', data: sessionData \}\);/);
    assert.match(FS, /this\._enqueueOffline\(\{ type: 'event', data: event \}\);/);
});

test('a replay keeps later arrivals and leaves absent owners null', async () => {
    const seen = [];
    const service = {
        offlineQueue: [{ type: 'session', data: { userId: 'old' } }, { type: 'event', data: { teacherUid: 'original' } }],
        db: {},
        _isWriteBlocked: () => false,
        _persistOfflineQueue() {},
        _writerUid: () => 'current',
        async saveSession(session, opts) {
            assert.equal(opts.requeue, false);
            this.offlineQueue.push({ type: 'session', data: { sessionId: 'later' } });
            seen.push(session.teacherUid);
            return true;
        },
        async saveEventsBatch(events) { seen.push(events[0].teacherUid); return true; },
        _markLocalEvents() {},
    };
    await loadMethod(FS, 'processOfflineQueue', { navigator: { onLine: true }, EVENT_WRITE_CHUNK: 450 }).call(service);
    assert.deepEqual(seen, [null, 'original']);
    assert.deepEqual(service.offlineQueue.map(row => row.data.sessionId), ['later']);
});

test('QUEUE_ANALYTICS is gone from both sides', () => {
    assert.ok(!/QUEUE_ANALYTICS/.test(code(OM)), 'no sender');
    assert.ok(!/'QUEUE_ANALYTICS'/.test(code(SW)), 'and no handler');
    assert.ok(!/queueData\s*\(/.test(code(SW)), 'nor the helper it called');
});

test('the SW queue drops entries it could never send', () => {
    // The retained-forever half. QUEUE_ANALYTICS wrote raw events with no
    // url; each one threw, was caught, and stayed. Nothing writes them now,
    // but a device on an older build still holds them.
    const body = code(SW);
    assert.match(body, /if \(!data \|\| typeof data\.url !== 'string' \|\| !data\.url\) \{\s*await cache\.delete\(request\);\s*continue;/);
});

test('a well-formed queued request is still sent, not dropped', () => {
    // The guard must not eat the shape the queue was designed for.
    const body = code(SW);
    const at = body.indexOf('const response = await fetch(data.url, {');
    assert.notEqual(at, -1);
    assert.match(body.slice(at, at + 300), /method: data\.method,/);
    assert.match(body.slice(at, at + 400), /if \(response\.ok\) \{\s*await cache\.delete\(request\);/);
});

test('the card\'s promise is left as written — it is true now', () => {
    // The fix turned on the persistence the promise assumed, and the queue above
    // covers the browsers where persistence cannot run. Softening the copy
    // would understate what the app now actually does.
    assert.match(OM, /your team's response is held on the device/i);
});

test('the reconnect handler still calls it', () => {
    // Delegation is worthless if the signal is lost.
    const body = code(OM);
    assert.match(body, /this\.processLocalQueue\(\);/);
});
