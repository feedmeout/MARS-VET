/**
 * Fails against the unmodified tree: 2 of 12.
 * saveToLocalStorage survives a full localStorage.
 *
 * logEvent() calls it on every event, and logEvent has 41 callers outside the
 * analytics module, many not wrapped in try/catch. A QuotaExceededError that
 * escaped would take the screen down mid-render, so a student with a full phone
 * would lose the app, not just the telemetry.
 *
 * The guard degrades in steps instead of giving up at the first throw, so that
 * telemetry does not stop for good: trim the current session's oldest events,
 * then metadata-only, then wait for the next event. It never prunes OTHER
 * sessions, which may hold events that were never uploaded.
 *
 * The fake localStorage below enforces a real byte budget, so quota pressure is
 * produced the way a device produces it instead of by stubbing setItem to
 * throw on command.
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

// localStorage with a byte cap, throwing the DOMException browsers throw.
function makeStorage(limitBytes = Infinity, seed = {}) {
    const store = new Map(Object.entries(seed));
    const used = () => [...store.entries()]
        .reduce((n, [k, v]) => n + k.length + String(v).length, 0);
    return {
        store,
        api: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            removeItem: (k) => store.delete(k),
            setItem: (k, v) => {
                const prev = store.get(k);
                store.set(k, String(v));
                if (used() > limitBytes) {
                    if (prev === undefined) store.delete(k); else store.set(k, prev);
                    const err = new Error('exceeded the quota');
                    err.name = 'QuotaExceededError';
                    throw err;
                }
            },
            get length() { return store.size; },
            key: (i) => [...store.keys()][i],
        },
    };
}

function loadLA({ limitBytes = Infinity, seed = {} } = {}) {
    const { store, api } = makeStorage(limitBytes, seed);
    const warnings = [];
    const win = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
    const ctx = {
        window: win,
        localStorage: api,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null,
                    referrer: '', title: '' },
        navigator: { userAgent: 'test', language: 'en', onLine: true },
        location: { href: 'http://localhost/', pathname: '/' },
        console: { log() {}, info() {}, warn: (...a) => warnings.push(a.join(' ')), error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, Error,
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o || {}); } },
    };
    win.localStorage = api;
    ctx.globalThis = ctx;
    vm.runInNewContext(read('ar-app/analytics/la-module.js'), ctx);
    const LA = win.LA;
    LA.sessionId = 'sess_test';
    LA.sessionData = { sessionId: 'sess_test', startTime: '2026-07-25T10:00:00Z' };
    LA.events = [];
    return { LA, store, warnings, api };
}

// One event, fat enough that a few hundred fill a small budget.
const evt = (i) => ({
    eventType: 'writing_event', timestamp: `t${i}`,
    data: { note: 'x'.repeat(200), index: i },
});

const saved = (store) => {
    const raw = store.get('la_session_sess_test');
    return raw ? JSON.parse(raw) : null;
};

test('a full device does not throw out of saveToLocalStorage', () => {
    // logEvent's callers are mid-render; an escaping throw would take the screen down.
    const { LA } = loadLA({ limitBytes: 2000 });
    LA.events = Array.from({ length: 200 }, (_, i) => evt(i));
    assert.doesNotThrow(() => LA.saveToLocalStorage());
});

test('logEvent itself stays safe on a full device', () => {
    // The real entry point — 41 callers reach logEvent, many unguarded.
    const { LA } = loadLA({ limitBytes: 2000 });
    LA.isActive = true;
    LA.events = Array.from({ length: 200 }, (_, i) => evt(i));
    assert.doesNotThrow(() => LA.logEvent('content_interaction', { a: 1 }));
});

test('telemetry keeps flowing — the NEWEST events survive', () => {
    // Telemetry must not stop for good. A teacher
    // watching live cares about the most recent events, so those are kept.
    const { LA, store } = loadLA({ limitBytes: 4000 });
    LA.events = Array.from({ length: 200 }, (_, i) => evt(i));
    LA.saveToLocalStorage();

    const out = saved(store);
    assert.ok(out, 'something must be written');
    assert.ok(out.events.length > 0, 'not everything may be dropped');
    assert.ok(out.events.length < 200, 'and it must have trimmed');
    const lastKept = out.events[out.events.length - 1];
    assert.equal(lastKept.data.index, 199, 'the newest event must be the one kept');
});

test('a trimmed session is FLAGGED, not silently short', () => {
    // Otherwise an analysis reads a truncated session as a student who barely
    // participated.
    const { LA, store } = loadLA({ limitBytes: 4000 });
    LA.events = Array.from({ length: 200 }, (_, i) => evt(i));
    LA.saveToLocalStorage();
    assert.equal(saved(store).session._truncated, true);
});

test('an old unsent event takes priority over newer confirmed events', () => {
    const { LA, store } = loadLA({ limitBytes: 1200 });
    LA.isActive = true;
    LA.events = [evt(0), ...Array.from({ length: 10 }, (_, i) => ({ ...evt(i + 1), _synced: true }))];
    LA.saveToLocalStorage();
    assert.ok(saved(store).events.some(e => e.data.index === 0));
    assert.equal(saved(store).session._truncated, undefined);
    assert.ok(!LA.events.some(e => e.eventType === 'storage_truncated'));
});

test('losing unsent events logs storage_truncated once across repeated saves', () => {
    const { LA, store } = loadLA({ limitBytes: 2000 });
    LA.isActive = true;
    LA.events = Array.from({ length: 30 }, (_, i) => evt(i));
    LA.saveToLocalStorage();
    assert.equal(saved(store).events.filter(e => e.eventType === 'storage_truncated').length, 1);
    for (let i = 0; i < 2; i++) LA.saveToLocalStorage();
    assert.equal(LA.events.filter(e => e.eventType === 'storage_truncated').length, 1);
    const out = saved(store);
    assert.equal(out.session._truncated, true);
    assert.equal(out.events.filter(e => e.eventType === 'storage_truncated').length, 1);
    assert.ok(out.events.some(e => e.data.index === 29));
});

test('a normal write is untouched and carries no flag', () => {
    // The guard must not change the happy path — the case that runs
    // on every device that is not full.
    const { LA, store } = loadLA();
    LA.events = [evt(1), evt(2)];
    LA.saveToLocalStorage();

    const out = saved(store);
    assert.equal(out.events.length, 2, 'all events written');
    assert.equal(out.session._truncated, undefined, 'no truncation flag');
    assert.deepEqual(JSON.parse(store.get('la_sessions')), ['sess_test']);
});

test('OTHER sessions are never pruned to make room', () => {
    // They may hold events that were never uploaded. Destroying another
    // session's un-flushed data to fit ours is the mistake.
    const other = JSON.stringify({ session: { sessionId: 'sess_old' }, events: [evt(1)] });
    const { LA, store } = loadLA({
        limitBytes: 4000,
        seed: { la_session_sess_old: other, la_sessions: JSON.stringify(['sess_old']) },
    });
    LA.events = Array.from({ length: 200 }, (_, i) => evt(i));
    LA.saveToLocalStorage();

    assert.equal(store.get('la_session_sess_old'), other,
        "another session's data must be byte-identical afterwards");
});

test('a corrupt session index does not throw', () => {
    // The same JSON.parse hazard, in the line right below the write.
    const { LA, store } = loadLA({ seed: { la_sessions: '{not json' } });
    LA.events = [evt(1)];
    assert.doesNotThrow(() => LA.saveToLocalStorage());
    assert.deepEqual(JSON.parse(store.get('la_sessions')), ['sess_test'],
        'the index is rebuilt rather than left broken');
});

test('an index holding a non-array is rebuilt too', () => {
    // JSON.parse succeeds on `"hello"` or `42` — valid JSON, wrong shape, and
    // .includes would throw on the number.
    const { LA, store } = loadLA({ seed: { la_sessions: '42' } });
    LA.events = [evt(1)];
    assert.doesNotThrow(() => LA.saveToLocalStorage());
    assert.deepEqual(JSON.parse(store.get('la_sessions')), ['sess_test']);
});

test('the storage warning is logged once, not per event', () => {
    // A warning per event on a full device is its own performance problem.
    const { LA, warnings } = loadLA({ limitBytes: 2000 });
    LA.events = Array.from({ length: 200 }, (_, i) => evt(i));
    for (let i = 0; i < 5; i++) LA.saveToLocalStorage();
    const quota = warnings.filter(w => /storage is full/i.test(w));
    assert.ok(quota.length <= 1, `warned ${quota.length} times`);
});

test('a non-quota failure is reported, not mistaken for quota', () => {
    // A SecurityError (Safari private mode, blocked cookies) cannot be fixed
    // by trimming, so the retry ladder must not spin on it.
    const { LA } = loadLA();
    const err = new Error('denied');
    err.name = 'SecurityError';
    assert.equal(LA._isQuotaError(err), false, 'not a quota error');

    for (const name of ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED']) {
        const q = new Error('full'); q.name = name;
        assert.equal(LA._isQuotaError(q), true, `${name} must be recognised`);
    }
    // Safari's legacy numeric codes.
    assert.equal(LA._isQuotaError({ code: 22 }), true);
    assert.equal(LA._isQuotaError({ code: 1014 }), true);
    assert.equal(LA._isQuotaError(null), false);
});
