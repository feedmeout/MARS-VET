/**
 * The back button sent a student in a LIVE session to the lobby.
 *
 * REPORTED FROM LIVE TESTING, on two real phones against the real backend:
 * pressing the browser's back button out of the AR view landed on
 *
 *     Waiting for your teacher…
 *     The scenario list opens when your teacher starts the session.
 *
 * while the teacher's session was running the whole time.
 *
 * That second line identifies the path exactly. It is the waiting room's
 * 'blocked' state, and _exitToScenarios is the only caller that renders it — so
 * the screen is the browse gate refusing, not the boot gate waiting. Which
 * makes it a regression in the gate added for W, not old behaviour.
 *
 * WHY IT REFUSED. _liveSession is in-memory, so it is null for a moment after
 * ANY page load, and the browser's back button out of the AR view IS a page
 * load. The gate read `return !!this._liveSession` and called that "no live
 * session", when the truth was "not known yet".
 *
 * The ENTRY gate never had the problem. When it cannot verify liveness right
 * now it asks _wasClassCachedActive() and, if the cached clock has not run out,
 * sends the student to the scenario list — deliberate tolerance for a mid-lesson
 * blip. So the two gates answered the same question opposite ways, on the same
 * device, in the same second.
 *
 * The gate's own comment says why that is the bug: "Every exception the entry
 * path makes must be repeated here or the return path strands exactly the users
 * the entry path let in." The demo exception was carried across when that was
 * written; the cache exception was not.
 *
 * SAFETY, since the browse gate is a research control and must not become a way to
 * play graded scenarios unsupervised: the cache is CLOCK-BOUNDED. It stores the
 * session's end time and answers true only while that is still in the future, so
 * it cannot admit anyone to an expired or ended session. It covers the gap
 * before the snapshot lands and nothing else. Both halves are asserted below —
 * a cache with an expired clock, a cache for another class, and a corrupt cache
 * all still refuse.
 *
 * BEHAVIOURAL: the real _mayBrowseScenarios, _exitToScenarios and
 * _wasClassCachedActive run, against a stand-in for browser storage, so the
 * assertions are about which screen a student actually lands on.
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
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');

function member(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return APP.slice(at, i + 1).trim();
}

/**
 * A student whose page has just (re)loaded: _liveSession is null and
 * _inLiveScenario is false, because both die with the page. `cache` is whatever
 * 'marsvet-live-cache' holds.
 */
function afterReload({ cache = null, classId = 'C03', guest = false,
                       revision = false, demo = false } = {}) {
    const shown = [];
    const states = [];
    const cells = { 'marsvet-live-cache': cache === null ? undefined : JSON.stringify(cache) };
    const localStorage = {
        getItem: (k) => (k in cells && cells[k] !== undefined ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; }
    };
    const src = [member('_mayBrowseScenarios()'),
                 member('_exitToScenarios()'),
                 member('_wasClassCachedActive(classId)')].join('\n');
    const C = new Function('shown', 'states', 'localStorage', 'return class S {\n' +
        '  constructor() { this._revisionMode = false; this._inLiveScenario = false;\n' +
        '                  this._liveSession = null; this._guest = false; this._demo = false;\n' +
        '                  this._liveClassId = null; }\n' +
        '  _isGuestSolo() { return this._guest; }\n' +
        '  _isDemoMode() { return this._demo; }\n' +
        '  _renderWaitingRoom(s) { states.push(s); }\n' +
        '  showScreen(s) { shown.push(s); }\n' +
        src.replace(/^\s*/, '') + '\n}')(shown, states, localStorage);
    const s = new C();
    Object.assign(s, { _guest: guest, _revisionMode: revision, _demo: demo, _liveClassId: classId });
    return { s, shown, states };
}

const future = () => Date.now() + 20 * 60 * 1000;
const past = () => Date.now() - 60 * 1000;

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('after a reload, a cached-LIVE class reaches the scenario list', () => {
    // The report. The reload landed on the waiting room in its 'blocked' state.
    const { s, shown, states } = afterReload({ cache: { classId: 'C03', endMs: future() } });
    assert.equal(s._mayBrowseScenarios(), true, 'the gate still refuses a live session');
    s._exitToScenarios();
    assert.deepEqual(shown, ['scenario-screen']);
    assert.deepEqual(states, [], 'the waiting room should not be rendered at all');
});

test('and the misleading "blocked" copy is not shown to them', () => {
    // 'blocked' renders "The scenario list opens when your teacher starts the
    // session" — the exact line reported while a session was running.
    const { s, states } = afterReload({ cache: { classId: 'C03', endMs: future() } });
    s._exitToScenarios();
    assert.ok(!states.includes('blocked'),
        'a student in a live session was told to wait for it to start');
});

// ---------------------------------------------------------------------------
// The gate must NOT become a way around the research control.
// ---------------------------------------------------------------------------

test('an EXPIRED cached clock still refuses', () => {
    // The whole reason using the cache is safe. If an expired clock ever
    // passes, the gate admits students to sessions that have finished.
    const { s, shown, states } = afterReload({ cache: { classId: 'C03', endMs: past() } });
    assert.equal(s._mayBrowseScenarios(), false);
    s._exitToScenarios();
    assert.deepEqual(shown, ['waiting-room-screen']);
    assert.deepEqual(states, ['blocked']);
});

test('a cache for a DIFFERENT class refuses', () => {
    const { s } = afterReload({ cache: { classId: 'C09', endMs: future() }, classId: 'C03' });
    assert.equal(s._mayBrowseScenarios(), false);
});

test('no cache at all refuses — the original W gate still holds', () => {
    const { s, shown, states } = afterReload({ cache: null });
    assert.equal(s._mayBrowseScenarios(), false);
    s._exitToScenarios();
    assert.deepEqual(shown, ['waiting-room-screen']);
    assert.deepEqual(states, ['blocked']);
});

test('a cache with no clock refuses', () => {
    // endMs missing or non-numeric must not be read as "live for ever".
    for (const bad of [{ classId: 'C03' }, { classId: 'C03', endMs: 'soon' },
                       { classId: 'C03', endMs: null }]) {
        const { s } = afterReload({ cache: bad });
        assert.equal(s._mayBrowseScenarios(), false, 'admitted on ' + JSON.stringify(bad));
    }
});

test('a corrupt cache refuses instead of throwing', () => {
    // localStorage is shared and hand-editable; a throw here would escape into
    // whatever was rendering.
    const shown = [];
    const src = [member('_mayBrowseScenarios()'), member('_wasClassCachedActive(classId)')].join('\n');
    const localStorage = { getItem: () => '{not json', setItem() {}, removeItem() {} };
    const C = new Function('shown', 'localStorage', 'return class S {\n' +
        '  constructor() { this._revisionMode = false; this._inLiveScenario = false;\n' +
        '                  this._liveSession = null; this._liveClassId = "C03"; }\n' +
        '  _isGuestSolo() { return false; }\n  _isDemoMode() { return false; }\n' +
        '  _renderWaitingRoom() {}\n  showScreen(s) { shown.push(s); }\n' +
        src.replace(/^\s*/, '') + '\n}')(shown, localStorage);
    assert.equal(new C()._mayBrowseScenarios(), false);
});

test('an unknown class id refuses rather than consulting the cache', () => {
    // _liveClassId is null until the boot gate resolves one. Passing that to the
    // cache check must not match a stored entry.
    const { s } = afterReload({ cache: { classId: 'C03', endMs: future() }, classId: null });
    assert.equal(s._mayBrowseScenarios(), false);
});

// ---------------------------------------------------------------------------
// The exceptions that were already there must survive.
// ---------------------------------------------------------------------------

test('guest, demo and revision still browse freely', () => {
    for (const opts of [{ guest: true }, { demo: true }, { revision: true }]) {
        const { s, shown } = afterReload({ cache: null, ...opts });
        assert.equal(s._mayBrowseScenarios(), true, JSON.stringify(opts));
        s._exitToScenarios();
        assert.deepEqual(shown, ['scenario-screen'], JSON.stringify(opts));
    }
});

test('a held live session is still enough on its own', () => {
    const { s } = afterReload({ cache: null });
    s._liveSession = { sessionId: 'x' };
    assert.equal(s._mayBrowseScenarios(), true);
});

test('the gate still returns a boolean, never a cache object', () => {
    const { s } = afterReload({ cache: { classId: 'C03', endMs: future() } });
    assert.strictEqual(s._mayBrowseScenarios(), true);
    assert.strictEqual(afterReload({ cache: null }).s._mayBrowseScenarios(), false);
});

// ---------------------------------------------------------------------------
// The two gates must keep agreeing.
// ---------------------------------------------------------------------------

test('both gates consult the SAME cache helper', () => {
    // The defect was two gates answering one question differently. If a third
    // liveness check appears that does not use _wasClassCachedActive, it will drift
    // the same way.
    const boot = APP.slice(APP.indexOf('// HARD GATE:'), APP.indexOf('this._liveClassId = classId;'));
    assert.match(boot, /_wasClassCachedActive\(classId\)/, 'the entry gate stopped using the cache');
    assert.match(member('_mayBrowseScenarios()'), /_wasClassCachedActive\(/,
        'the browse gate stopped using the cache');
});

test('the cache check remains clock-bounded at source', () => {
    // Everything above rests on the one line pinned here.
    assert.match(member('_wasClassCachedActive(classId)'),
        /c\.classId === classId && typeof c\.endMs === 'number' && c\.endMs > Date\.now\(\)/,
        'the cache is no longer bounded by the session clock — the gate is now a bypass');
});
