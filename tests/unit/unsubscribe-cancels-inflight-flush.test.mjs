/**
 * _attachSessionsSnapshot still called onChange after unsubscribe when
 * a flush was mid-fetch.
 *
 * The teardown comment promised that unsubscribing "must also cancel a
 * debounced flush still in flight, or a torn-down dashboard fires onChange
 * after the caller has gone", and the pin ("no callback may fire after
 * unsubscribe") covered the timer-pending case. But flush() checked
 * `disposed` only BEFORE `await Promise.all(needsFetch...)`. Measured with
 * firebase-service.js in a VM, getEventsForSession returning a promise
 * resolved by hand: deliver one snapshot, let the debounce start the flush,
 * call the returned unsubscribe, then resolve the fetch — onChange fired
 * once, after unsubscribe. The only caller (analytics/teacher-dashboard.html)
 * tears down on beforeunload, so the practical window was small; the comment
 * and the pin nonetheless promised a guarantee the code did not provide.
 *
 * The fix re-checks `disposed` immediately after the await, before `out` is
 * built and onChange is called; the comment now says both cases are covered.
 *
 * Deliberately NOT changed: the fetch itself is not aborted (Firestore reads
 * have no cancel), and the pending-timer case is left to the pin.
 *
 * Fails against the unmodified tree: 2 of 3.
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

/** Comments quote the old behaviour; assertions must not read prose. */
const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

function loadService() {
    let snapshotHandler = null;
    const sessionsQuery = {
        orderBy: () => sessionsQuery,
        limit: () => sessionsQuery,
        onSnapshot: (onNext) => { snapshotHandler = onNext; return () => {}; },
    };
    const ctx = {
        window: {
            IS_FIREBASE_CONFIGURED: false,
            addEventListener() {},
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, Promise, JSON, Date, Map, Set, Array, Object, String, TypeError,
    };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(`${read('ar-app/analytics/firebase-service.js')}\nthis.__S = FirebaseService;`, ctx);
    const svc = new ctx.__S();
    svc.db = {};
    svc._sessionsDebounceMs = 1;
    // A fetch the test resolves by hand, so unsubscribe can land mid-flight.
    // _readSessionEvents is the per-session read the flush's events path
    // (_windowEvents) calls since the read bound; getEventsForSession wraps it.
    const pending = [];
    svc._readSessionEvents = () => new Promise((r) => { pending.push(r); });
    return {
        pending,
        attach: (onChange) => svc._attachSessionsSnapshot(sessionsQuery, onChange, 500),
        fire: () => {
            const docs = [{ id: 's1', data: () => ({ sessionId: 's1', startTime: 1 }) }];
            snapshotHandler({ docs, docChanges: () => docs.map((doc) => ({ type: 'added', doc })) });
        },
    };
}

const tick = () => new Promise((r) => setTimeout(r, 15));

test('unsubscribing while the fetch is in flight suppresses the callback', async () => {
    const h = loadService();
    let calls = 0;
    const unsub = h.attach(() => { calls++; });
    h.fire();
    await tick();                       // debounce fired; flush is awaiting the fetch
    assert.equal(h.pending.length, 1, 'the premise: a fetch is in flight');
    unsub();
    h.pending[0]([{ eventType: 'x' }]); // the fetch settles AFTER teardown
    await tick();
    assert.equal(calls, 0, 'no callback may fire after unsubscribe, even from a mid-fetch flush');
});

test('the same flush still delivers when nobody unsubscribed', async () => {
    const h = loadService();
    let got = null;
    h.attach((data) => { got = data; });
    h.fire();
    await tick();
    h.pending[0]([{ eventType: 'x' }]);
    await tick();
    assert.ok(Array.isArray(got) && got.length === 1, 'the normal path is unchanged');
    assert.deepEqual(got[0].events, [{ eventType: 'x' }]);
});

test('the guard sits between the await and the onChange call', () => {
    // Since the read bound the fetches and `out` are built in _windowEvents,
    // which the flush awaits; the guard has to sit between that await and
    // the callback.
    const body = code(read('ar-app/analytics/firebase-service.js'));
    const at = body.indexOf('_attachSessionsSnapshot(');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('getSessionsByTeam', at));
    const awaitAt = fn.indexOf('const out = await this._windowEvents(');
    const guardAt = fn.indexOf('if (disposed) return;', awaitAt);
    const callAt = fn.indexOf('onChange(out)', awaitAt);
    assert.ok(awaitAt !== -1 && guardAt !== -1 && callAt !== -1);
    assert.ok(guardAt < callAt, 'disposed must be re-checked after the await and before onChange is called');
});
