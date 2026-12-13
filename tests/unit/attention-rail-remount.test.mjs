/**
 * The attention rail can be remounted, as the teacher dashboard needs after a
 * back/forward-cache restore.
 *
 * AttentionQueue.unmount() clears the poll, the listeners and the element's
 * innerHTML, and also forgets state.lastRenderHtml / state.lastRenderMount (the
 * render dedupe) and state.subscribedTeamKey. Otherwise a later mount() on the
 * SAME element whose first render produced the same markup would hit
 *
 *     if (state.lastRenderHtml === html && state.lastRenderMount === state.mountEl) return;
 *
 * and paint nothing into the now-empty panel.
 *
 * dashboard.js remounts on a persisted `pageshow` (and registers `pagehide`
 * without `once`, so a second round trip tears down again): a bfcache restore of
 * the dashboard tab (pageshow with `persisted`, no init()) must not leave an empty
 * rail, no poll and no listeners for the rest of the lesson, with the "Needs
 * Attention" KPI silently falling back to the internal alert list.
 *
 * The render dedupe itself stays (these tests pin it), and hub.html mounts the
 * rail once and never unmounts it (case 5).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const HUB = hubSource();
const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));

const MIN = 60 * 1000;
const tick = () => new Promise((r) => setImmediate(r));

/** Whole module in an isolated realm, no Firestore (getDb() returns null). */
function loadQueue() {
    const now = Date.now();
    const session = {
        sessionId: 'session_test', className: 'Default Class', classCode: 'MARS-TEST',
        scenarioId: 'hvac-01', startTime: new Date(now - 20 * MIN).toISOString(),
        autoLockAfterMinutes: 40, durationMs: 40 * MIN, state: 'active',
    };
    const store = { 'marsvet-active-session': JSON.stringify(session) };
    const localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    const team = { id: 'team_1', code: 'MARS-1234', name: 'Test Team (MARS-1234)',
        isConfigured: true, maxSize: 4, members: ['captain@example.com'] };
    const win = {
        TeamManager: { getAllTeams: () => [team] },
        AppState: { getClassSpecId: (name) => (name ? 'C00' : null) },
        localStorage,
        location: { pathname: '/teacher-dashboard/index.html', href: '' },
    };
    const doc = {
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null, getElementById: () => null,
        createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
        body: { appendChild() {} }, currentScript: null, activeElement: null,
    };
    const ctx = {
        window: win, document: doc, localStorage, navigator: {},
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(SPEC) }),
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(AQ, withMV(ctx));
    return win.AttentionQueue;
}

const panel = () => ({ innerHTML: '', addEventListener() {}, removeEventListener() {},
    contains: () => false, querySelector: () => null });

test('case 1: mount -> unmount -> mount on the same element paints again', async () => {
    const api = loadQueue();
    const el = panel();
    api.mount(el);
    await tick(); await tick();
    const first = el.innerHTML;
    assert.ok(first.length > 0, 'the first mount paints the rail');

    api.unmount();
    assert.equal(el.innerHTML, '', 'unmount empties the element');

    api.mount(el);
    await tick(); await tick();
    assert.equal(el.innerHTML, first,
        'the remount must repaint the same rail, not leave the emptied element blank');
});

test('case 2: unmount forgets the last paint and the team-scope key', async () => {
    const api = loadQueue();
    const el = panel();
    api.mount(el);
    await tick(); await tick();
    assert.ok(api._state.lastRenderHtml, 'precondition: a paint was recorded');
    assert.ok(api._state.subscribedTeamKey, 'precondition: the team scope was recorded');

    api.unmount();
    assert.equal(api._state.lastRenderHtml, null);
    assert.equal(api._state.lastRenderMount, null);
    assert.equal(api._state.subscribedTeamKey, null);
    assert.equal(api._state.subscribedSessionId, null);
    assert.equal(api._state.mountEl, null);
});

/** The dashboard's mount block, from the mount call to the end of init(). */
function dashboardMountBlock() {
    const at = DASH.indexOf('window.AttentionQueue.mount(attnPanel);');
    assert.notEqual(at, -1, 'the dashboard must still mount the rail');
    const end = DASH.indexOf('this.isInitialized = true;', at);
    assert.notEqual(end, -1);
    return DASH.slice(at, end);
}

test('case 3: the dashboard remounts the rail on a persisted pageshow', () => {
    const block = dashboardMountBlock();
    const m = /addEventListener\('pageshow',\s*\((\w+)\)\s*=>\s*\{([\s\S]*?)\n\s*\}\);/.exec(block);
    assert.ok(m, 'a pageshow handler must exist beside the pagehide unmount');
    const [, ev, body] = m;
    assert.match(body, new RegExp(`${ev}\\.persisted`),
        'only a bfcache restore skips init(); a normal load already mounted');
    assert.match(body, /window\.AttentionQueue\.mount\(attnPanel\)/,
        'the handler must mount the same panel');
});

test('case 4: the pagehide unmount is not once-only, so a second round trip tears down too', () => {
    const block = dashboardMountBlock();
    const m = /addEventListener\('pagehide',[\s\S]*?\}(?:,\s*(\{[^}]*\}))?\);/.exec(block);
    assert.ok(m, 'the pagehide unmount must still exist');
    assert.ok(!m[1] || !/once/.test(m[1]),
        'a { once: true } unmount would leave the SECOND bfcache exit with live listeners');
});

test('case 5: hub.html mounts once and never unmounts, so it is not on this path', () => {
    assert.ok(HUB.includes('window.AttentionQueue.mount(attnPanel)'));
    assert.ok(!HUB.includes('AttentionQueue.unmount('),
        'if the hub starts unmounting it needs the same pageshow counterpart');
});
