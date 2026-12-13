/**
 * The teacher leaderboard follows the platform's demo flag.
 *
 * demo.html sets the platform flag
 *
 *     sessionStorage['marsvet-demo-mode'] = '1'
 *
 * and firebase-config.js, app.js and demo-mode.js all read it. The leaderboard
 * reads it too, through one chokepoint, isDemoModeEnabled(), which every consumer
 * in leaderboard-system.js and leaderboard-ui.js goes through. A teacher who
 * enters the advertised demo and opens Analytics > Leaderboard therefore sees the
 * shipped 8-team sample, not the "No session data" empty state.
 *
 * THE STATE IS DELIBERATELY THREE-VALUED. The panel's own toggle wins in both
 * directions once used; only an unset toggle inherits the platform session.
 * Otherwise a teacher who pressed "Exit demo mode" inside a demo session would
 * watch the mock data come straight back and conclude the button was broken.
 * That is why disableDemoMode() WRITES 'false' instead of removing the key:
 * absent means "inherit".
 *
 * Behavioural: leaderboard-system.js loads whole, so the real functions run
 * against swappable storage stubs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const LBS = readSource(resolve(repo, 'ar-app', 'js', 'leaderboard-system.js'), 'utf8');
const LBU = readSource(resolve(repo, 'ar-app', 'js', 'leaderboard-ui.js'), 'utf8');
const DEMO = readSource(resolve(repo, 'ar-app', 'demo.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A storage stub; pass `broken: true` to make every call throw. */
function storage(initial = {}, { broken = false } = {}) {
    const map = new Map(Object.entries(initial));
    const boom = () => { throw new Error('storage unavailable'); };
    return {
        getItem: broken ? boom : (k) => (map.has(k) ? map.get(k) : null),
        setItem: broken ? boom : (k, v) => map.set(k, String(v)),
        removeItem: broken ? boom : (k) => map.delete(k),
        _map: map,
    };
}

/** Load leaderboard-system.js for real against the given storages. */
function load({ local = {}, session = {}, brokenLocal = false, brokenSession = false } = {}) {
    const ls = storage(local, { broken: brokenLocal });
    const ss = storage(session, { broken: brokenSession });
    const ctx = {
        window: {}, document: { addEventListener() {}, querySelector: () => null,
                                querySelectorAll: () => [], getElementById: () => null },
        localStorage: ls, sessionStorage: ss,
        console: { log() {}, warn() {}, error() {} },
        // Every global the module consults — an absent one throws at load and
        // every case below fails for an unrelated reason.
        setTimeout, clearTimeout, setInterval, clearInterval,
        Array, Object, String, Boolean, Number, Math, JSON, Date, RegExp, Error, Promise,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(LBS, ctx);
    const sys = ctx.window.LeaderboardSystem;
    assert.ok(sys, 'leaderboard-system.js did not export LeaderboardSystem');
    assert.equal(typeof sys.isDemoModeEnabled, 'function');
    return { sys, ls, ss };
}

// ---------------------------------------------------------------------------
// A demo session shows the sample.
// ---------------------------------------------------------------------------

test('entering the platform demo turns the leaderboard demo on', () => {
    // What demo.html actually sets, in the medium it actually sets it.
    const { sys } = load({ session: { 'marsvet-demo-mode': '1' } });
    assert.equal(sys.isDemoModeEnabled(), true);
});

test('outside a demo session it stays off', () => {
    const { sys } = load();
    assert.equal(sys.isDemoModeEnabled(), false);
});

test('the platform key matches what demo.html writes', () => {
    // The whole defect was a key that did not match. Read both ends.
    assert.match(DEMO, /sessionStorage\.setItem\('marsvet-demo-mode','1'\)/);
    assert.match(code(LBS), /PLATFORM_DEMO_KEY: 'marsvet-demo-mode'/);
});

test('a stray value in the platform key is not treated as demo', () => {
    const { sys } = load({ session: { 'marsvet-demo-mode': '0' } });
    assert.equal(sys.isDemoModeEnabled(), false);
});

// ---------------------------------------------------------------------------
// The panel's own toggle keeps authority.
// ---------------------------------------------------------------------------

test('turning demo OFF inside a demo session sticks', () => {
    // The bug the fix could have introduced. If an absent key meant
    // "inherit", Exit demo mode would appear to do nothing.
    const { sys } = load({ session: { 'marsvet-demo-mode': '1' } });
    assert.equal(sys.isDemoModeEnabled(), true);
    sys.disableDemoMode();
    assert.equal(sys.isDemoModeEnabled(), false, 'the teacher turned it off');
});

test('disable writes an explicit false rather than removing the key', () => {
    const { sys, ls } = load({ session: { 'marsvet-demo-mode': '1' } });
    sys.disableDemoMode();
    assert.equal(ls._map.get('marsvet_demo_mode'), 'false');
});

test('turning demo ON outside a demo session still works', () => {
    // The in-panel button predates the row and must keep working.
    const { sys } = load();
    sys.enableDemoMode();
    assert.equal(sys.isDemoModeEnabled(), true);
});

test('the toggle can be flipped back on after being turned off', () => {
    const { sys } = load({ session: { 'marsvet-demo-mode': '1' } });
    sys.disableDemoMode();
    sys.enableDemoMode();
    assert.equal(sys.isDemoModeEnabled(), true);
});

test('outside a demo session, disabled and never-set behave the same', () => {
    const a = load().sys;
    const b = load({ local: { marsvet_demo_mode: 'false' } }).sys;
    assert.equal(a.isDemoModeEnabled(), b.isDemoModeEnabled());
    assert.equal(a.isDemoModeEnabled(), false);
});

// ---------------------------------------------------------------------------
// Storage that isn't there.
// ---------------------------------------------------------------------------

test('unavailable localStorage falls through to the platform flag', () => {
    // Private-mode Safari and locked-down school browsers throw on access.
    const { sys } = load({ session: { 'marsvet-demo-mode': '1' }, brokenLocal: true });
    assert.equal(sys.isDemoModeEnabled(), true);
});

test('unavailable sessionStorage is not fatal either', () => {
    const { sys } = load({ brokenSession: true });
    assert.equal(sys.isDemoModeEnabled(), false);
});

test('enable and disable survive unavailable storage', () => {
    const { sys } = load({ brokenLocal: true });
    assert.doesNotThrow(() => sys.enableDemoMode());
    assert.doesNotThrow(() => sys.disableDemoMode());
});

// ---------------------------------------------------------------------------
// One chokepoint serves both files.
// ---------------------------------------------------------------------------

test('every consumer goes through isDemoModeEnabled', () => {
    // If any read the key directly, the fix would cover only some of them.
    for (const src of [code(LBS), code(LBU)]) {
        const direct = (src.match(/getItem\(\s*['"]marsvet_demo_mode['"]/g) || []).length;
        assert.equal(direct, 0, 'no consumer may read the raw key');
    }
    assert.ok(code(LBU).includes('LeaderboardSystem.isDemoModeEnabled()'),
        'the UI must ask the system');
});

test('the mock data still loads behind that check', () => {
    const src = code(LBS);
    assert.match(src, /if \(this\.isDemoModeEnabled\(\)\)/);
});

test('real data is still never mistaken for demo data', () => {
    // hasRealData is `stored teams && !isDemoModeEnabled()`. Widening when
    // demo counts as enabled widens what hasRealData excludes, which is the safe
    // direction, but it must still be wired that way.
    assert.match(code(LBS), /return Object\.keys\(stored\.teams \|\| \{\}\)\.length > 0 && !this\.isDemoModeEnabled\(\)/);
});

test('exiting demo still clears the mock data before disabling', () => {
    // clearMockData is gated on isDemoModeEnabled(); disabling first would
    // make the clear a silent no-op and strand mock rows.
    const src = code(LBU);
    const iClear = src.indexOf('LeaderboardSystem.clearMockData()');
    const iDisable = src.indexOf('LeaderboardSystem.disableDemoMode()');
    assert.ok(iClear !== -1 && iDisable !== -1 && iClear < iDisable,
        'clearMockData must run while demo mode is still enabled');
});
