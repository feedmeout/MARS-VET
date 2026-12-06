/**
 * The focus/visibility resync overrode the probe-verified online state,
 * re-flapping the banner on every tab return.
 *
 * _confirmOffline() exists because navigator.onLine === false is a CLAIM, not
 * a fact: on a Windows VPN / virtual adapter / sleep-resume the flag stays
 * false while packets flow, so the banner verifies with a /version.json fetch
 * and, on success, sets isOnline = true and runs onNetworkRestored(). The
 * stale-state resync() added later re-read navigator.onLine unconditionally
 * on every window focus and every visibilitychange-to-visible, saw false !==
 * true, and flipped the state offline: banner shown, network_lost logged, the
 * probe re-triggered, network_restored logged, "Back online!" toast — on
 * EVERY tab switch, for the whole lesson, on exactly the machines the probe
 * was written for.
 *
 * OBSERVED by lifting setupNetworkListeners / _confirmOffline /
 * updateOfflineIndicator out of the module and driving them with
 * navigator.onLine = false and a fetch that resolves ok: after the initial
 * verification, each simulated focus produced "banner shown, network_lost,
 * banner hidden, network_restored + toast", identically on the 1st and 2nd
 * focus.
 *
 * FIXED: when the flag says offline, resync() no longer believes it. It runs
 * the same probe and takes the offline path only if the probe fails (a
 * rejection or a non-ok answer — a captive portal's 503 is not proof of
 * connectivity, per the existing banner pins). The flag saying ONLINE is still
 * applied at once, because a missed 'online' event was the original reason
 * for the resync. The state is re-checked when the probe settles, so a real
 * 'offline' event that landed meanwhile is not logged twice.
 *
 * NOT changed: the 'online' / 'offline' event listeners themselves still trust
 * the event (an event is a transition the browser observed, not a stale
 * flag), and the exact resync line the offline-banner-verified pin asserts is
 * kept.
 *
 * Fails against the unmodified tree: 2 of 5.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const OM = read('ar-app/js/offline-manager.js');

/** Brace-match a method out of the source (same approach as the other suites). */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

const settle = () => new Promise((r) => setTimeout(r, 5));

/**
 * The three real methods on one holder, with the listeners captured so a
 * focus / visibility / offline event can be fired by hand. `probe` is a
 * function returning the next fetch result so it can change mid-test.
 */
function makeManager({ onLine, probe }) {
    const listeners = {};
    const log = [];
    const fetchCalls = [];
    const window = { addEventListener: (ev, fn) => { listeners['w:' + ev] = fn; } };
    const banner = {
        classList: {
            add: () => log.push('banner shown'),
            remove: () => log.push('banner hidden'),
        },
        querySelector: () => null,
    };
    const document = {
        hidden: false,
        addEventListener: (ev, fn) => { listeners['d:' + ev] = fn; },
        getElementById: () => banner,
    };
    const navigator = { onLine };
    const fetch = (url) => { fetchCalls.push(url); return probe(); };
    const body = [
        lift(OM, 'setupNetworkListeners() {'),
        lift(OM, '_confirmOffline() {'),
        lift(OM, 'updateOfflineIndicator() {'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    const m = new Function('window', 'document', 'navigator', 'fetch', 'Date', 'console',
        `return ({ ${body} });`)(window, document, navigator, fetch, Date, { log() {} });
    m.isOnline = onLine;
    m.onNetworkRestored = () => log.push('network_restored');
    m.onNetworkLost = () => log.push('network_lost');
    m.updateWritingTaskOfflineState = () => {};
    m._statesT = (k, f) => f;
    m.setupNetworkListeners();
    return { m, listeners, log, navigator, fetchCalls };
}

test('a probe-verified online state survives tab focus on a machine whose flag lies', async () => {
    // The finding. navigator.onLine is falsely false; the probe proves the
    // network works; the user then switches tabs and comes back — twice.
    const { m, listeners, log } = makeManager({
        onLine: false, probe: () => Promise.resolve({ ok: true, status: 200 }),
    });
    m.updateOfflineIndicator();          // banner up → verified → cleared
    await settle();
    assert.deepEqual(log, ['banner shown', 'banner hidden', 'network_restored'],
        'the premise: the probe cleared the false alarm once');
    log.length = 0;

    listeners['w:focus']();
    await settle();
    listeners['d:visibilitychange']();
    await settle();
    assert.equal(m.isOnline, true, 'the verified state must stand');
    assert.deepEqual(log, [],
        'no banner, no network_lost, no network_restored, no toast on a tab return');
});

test('a focus while genuinely offline still takes the offline path — once', async () => {
    // The other half. The probe is what decides: when it fails, the missed
    // transition is applied exactly as the resync always intended.
    let ok = true;
    const { m, listeners, log } = makeManager({
        onLine: false,
        probe: () => (ok ? Promise.resolve({ ok: true, status: 200 })
                         : Promise.reject(new TypeError('network down'))),
    });
    m.updateOfflineIndicator();
    await settle();
    log.length = 0;

    ok = false;                          // the network really went away
    listeners['w:focus']();
    await settle();
    assert.equal(m.isOnline, false);
    assert.deepEqual(log, ['banner shown', 'network_lost'],
        'a failed probe applies the offline transition');
});

test('a captive portal answering non-ok is not proof of connectivity', async () => {
    // Consistent with the banner pins: an HTTP error must not keep the app
    // "online" and let a queue flush fail immediately.
    const { m, listeners, log } = makeManager({
        onLine: false, probe: () => Promise.resolve({ ok: false, status: 503 }),
    });
    m.isOnline = true;                   // verified earlier in the session
    listeners['w:focus']();
    await settle();
    assert.equal(m.isOnline, false);
    assert.deepEqual(log, ['banner shown', 'network_lost']);
});

test('a missed ONLINE event is still repaired immediately, without a probe', () => {
    // The original purpose of the resync: the laptop slept through the
    // reconnect, the flag is true, the state is stale-false.
    const { m, listeners, log, fetchCalls } = makeManager({
        onLine: true, probe: () => Promise.resolve({ ok: true, status: 200 }),
    });
    m.isOnline = false;
    listeners['w:focus']();
    assert.equal(m.isOnline, true, 'applied synchronously');
    assert.deepEqual(log, ['banner hidden', 'network_restored']);
    assert.deepEqual(fetchCalls, [], 'the flag saying online needs no verification');
});

test('a real offline event landing during the probe is not logged twice', async () => {
    // apply() re-checks the state when the probe settles.
    let reject;
    const { m, listeners, log } = makeManager({
        onLine: false, probe: () => new Promise((_, r) => { reject = r; }),
    });
    m.isOnline = true;
    listeners['w:focus']();              // probe in flight
    listeners['w:offline']();            // the browser observed the transition
    assert.deepEqual(log, ['banner shown', 'network_lost']);
    reject(new TypeError('network down'));
    await settle();
    assert.deepEqual(log, ['banner shown', 'network_lost'],
        'the probe failure must not repeat the transition');
});
