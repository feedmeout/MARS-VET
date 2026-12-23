/**
 * "You're offline" showed on a machine with working internet.
 *
 * The banner trusted navigator.onLine, which is a claim about the OS's
 * belief, not about the network: a VPN or virtual adapter, a sleep-resume,
 * or a wifi the OS flags "no internet" all report offline while packets flow
 * fine. Worse, the online/offline EVENTS are only delivered to a tab that is
 * awake to hear them, so a laptop that slept through the reconnect kept the
 * stale "offline" state — and the banner — indefinitely. And because the app
 * shell is fully precached, everything else kept working during the false
 * alarm, making the banner the only (and wrong) signal the user saw.
 *
 * Two repairs, both pinned here:
 *   1. While the banner is up, the claim is VERIFIED: a fetch of
 *      /version.json (the one path sw.js exempts from interception, so no
 *      cache can answer it) proves the network; success clears the banner
 *      through the same recovery path a real 'online' event runs.
 *   2. The stale-state trap: the flag is re-read when the tab regains
 *      focus/visibility, taking the missed event's path.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const OM = read('ar-app/js/offline-manager.js');
const SW = read('ar-app/sw.js');

function makeManager({ fetchResult }) {
    const body = method(OM, '_confirmOffline');
    const calls = { restored: 0, indicator: 0 };
    const fetch = () => (fetchResult === 'ok'
        ? Promise.resolve({ ok: true, status: 200, json: async () => ({ v: 'one' }) })
        : fetchResult === 'http-error'
            ? Promise.resolve({ ok: false, status: 503 })
            : Promise.reject(new TypeError('network down')));
    // eslint-disable-next-line no-new-func
    const holder = new Function('fetch', 'Date', `return ({ ${body} });`)(fetch, Date);
    holder.isOnline = false;
    holder.updateOfflineIndicator = () => { calls.indicator++; };
    holder.onNetworkRestored = () => { calls.restored++; };
    return { m: holder, calls };
}

test('a false offline claim is cleared by a successful probe', async () => {
    // The reported symptom: banner up, internet fine.
    const { m, calls } = makeManager({ fetchResult: 'ok' });
    await m._confirmOffline();
    assert.equal(m.isOnline, true, 'a working network must clear the offline state');
    assert.ok(calls.indicator >= 1, 'the banner must be re-rendered');
    assert.equal(calls.restored, 1, 'recovery must run the same path as a real online event');
});

test('a genuine offline state survives the probe', async () => {
    const { m, calls } = makeManager({ fetchResult: 'reject' });
    await m._confirmOffline();
    assert.equal(m.isOnline, false, 'a failed probe must not fake being online');
    assert.equal(calls.restored, 0);
});

test('an HTTP error is not proof of connectivity worth clearing the banner for', async () => {
    // A captive portal answering 503s must not flip the app "online" and
    // trigger a queue flush that will immediately fail.
    const { m, calls } = makeManager({ fetchResult: 'http-error' });
    await m._confirmOffline();
    assert.equal(m.isOnline, false);
    assert.equal(calls.restored, 0);
});

test('the probe is single-flight', () => {
    // The banner re-renders on every indicator update; probes must not stack.
    const body = method(OM, '_confirmOffline');
    assert.match(body, /if \(this\._offlineProbe\) return this\._offlineProbe;/,
        'concurrent calls must share one in-flight probe');
});

test('the probe hits the one path the service worker refuses to intercept', () => {
    // The whole probe is worthless if a cache can answer it. sw.js exempts
    // exactly /version.json from respondWith — the two sides are pinned
    // together so neither can drift alone.
    assert.match(method(OM, '_confirmOffline'), /fetch\('\/version\.json\?/,
        'the probe must target /version.json');
    assert.match(SW, /url\.pathname === '\/version\.json'/,
        'sw.js must still bypass /version.json (the probe depends on it)');
});

test('showing the banner triggers verification', () => {
    const body = method(OM, 'updateOfflineIndicator');
    assert.match(body, /_confirmOffline\(\)/,
        'the offline branch of the indicator must verify the claim');
});

test('regaining focus re-reads the stale online/offline flag', () => {
    const body = method(OM, 'setupNetworkListeners');
    assert.match(body, /addEventListener\('focus', resync\)/,
        'a missed online event must be repaired on tab focus');
    assert.match(body, /visibilitychange/,
        'and when the tab becomes visible again');
    assert.match(body, /if \(now\) this\.onNetworkRestored\(\); else this\.onNetworkLost\(\);/,
        'the resync must take the same paths the missed event would have');
});
