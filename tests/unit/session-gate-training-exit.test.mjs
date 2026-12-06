/**
 * A student could play graded scenarios with the session NOT live.
 *
 * FOUND IN LIVE TESTING, not by reading the code — which is the point worth
 * recording: a code audit reads paths, a person walks them.
 *
 * The repro, in substance: create a student account → teacher
 * assigns them to a group → teacher has NOT started a live session → student
 * is offered the Week 0 training mission from the waiting room → student plays
 * it → student taps "back to scenarios" → the first Tourism scenario is open
 * and interactive, session still not live.
 *
 * THE GATE WAS NEVER MISSING. The classSessions snapshot handler already ends
 * in "otherwise → wait for the teacher to go live" and routes to the waiting
 * room. But it only runs when the SNAPSHOT fires. Navigating back from the
 * training mission fires nothing, and #exit-to-scenarios-btn called a bare
 * showScreen('scenario-screen') — so nothing re-applied the decision.
 *
 * Same shape as an earlier finding: a return path skipping a guard the entry path
 * applies. A recurring shape, which is why the predicate is now a named
 * method rather than an inline condition at one call site.
 *
 * BEHAVIOURAL: the real _mayBrowseScenarios and _exitToScenarios are lifted
 * and run, so the assertions are about which screen a student actually lands
 * on.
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
const INDEX = readFileSync(resolve(repo, 'ar-app', 'index.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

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

/** The real guard + exit, with the given session state. */
function student({ guest = false, revision = false, inLive = false, live = null, demo = false } = {}) {
    const shown = [];
    // CLASS body — members are NOT comma-separated. (The harness builds an
    // object literal, where they must be. Getting the commas the wrong way round is
    // a syntax error, which is how the harness failed first time.)
    const src = [member('_mayBrowseScenarios()'), member('_exitToScenarios()')].join('\n');
    const C = new Function('shown', 'return class S {\n' +
        '  constructor() { this._revisionMode = false; this._inLiveScenario = false;\n' +
        '                  this._liveSession = null; this._guest = false; this._demo = false;\n' +
        '                  this._waitingRendered = 0; }\n' +
        '  _isGuestSolo() { return this._guest; }\n' +
        // The gate now also asks whether the app runs in the DEMO environment — a demo
        // visitor has no teacher to wait for, exactly like a guest, and the
        // completion screen's "Start New Scenario" was dead-ending them in the
        // waiting room. The fake has to model it or every lift throws
        // "_isDemoMode is not a function" and the real behaviour is untested.
        '  _isDemoMode() { return this._demo; }\n' +
        '  _renderWaitingRoom(k) { this._waitingRendered++; }\n' +
        '  showScreen(s) { shown.push(s); }\n' +
        src.replace(/^\s*/, '') + '\n}')(shown);
    const s = new C();
    Object.assign(s, { _guest: guest, _revisionMode: revision, _inLiveScenario: inLive, _liveSession: live, _demo: demo });
    return { s, shown };
}

// ---------------------------------------------------------------------------
// The bug, as it was hit in live testing.
// ---------------------------------------------------------------------------

test('no live session — leaving the training mission returns to the WAITING ROOM', () => {
    // The finding. The exit landed on 'scenario-screen' with every scenario open.
    const { s, shown } = student({});           // team-verified, session not live
    s._exitToScenarios();
    assert.deepEqual(shown, ['waiting-room-screen']);
    assert.ok(!shown.includes('scenario-screen'), 'the picker must not be reachable');
});

test('and the waiting room is re-rendered, not just shown', () => {
    // A stale waiting room could still be showing "starting…" from before.
    const { s } = student({});
    s._exitToScenarios();
    assert.equal(s._waitingRendered, 1);
});

test('the guard says no for a gated student', () => {
    assert.equal(student({}).s._mayBrowseScenarios(), false);
});

// ---------------------------------------------------------------------------
// The three states that legitimately have no live session.
// ---------------------------------------------------------------------------

test('a guest/solo student is NOT gated', () => {
    // No teacher to wait for. Gating them would strand the whole guest flow.
    const { s, shown } = student({ guest: true });
    assert.equal(s._mayBrowseScenarios(), true);
    s._exitToScenarios();
    assert.deepEqual(shown, ['scenario-screen']);
});

test('a DEMO visitor is NOT gated', () => {
    // Added with the demo exception. The completion screen's primary button,
    // "Start New Scenario", routed through the guard — so an examiner clicking
    // through demo.html finished a scenario and was told to "wait for your
    // teacher", who does not exist in demo mode. The ENTRY path already had a
    // demo exception; only the return path was missing one, which is the same
    // shape as the bug the rest of the suite is about.
    const { s, shown } = student({ demo: true });
    assert.equal(s._mayBrowseScenarios(), true);
    s._exitToScenarios();
    assert.deepEqual(shown, ['scenario-screen']);
});

test('demo is an exception, not a bypass of the gate for everyone', () => {
    // The exception must be conditional. If _isDemoMode() ever returned true
    // generally, every rostered student could browse graded scenarios with no
    // live session — reintroducing the original defect through the fix for it.
    assert.equal(student({ demo: false }).s._mayBrowseScenarios(), false);
});

test('revision mode is NOT gated', () => {
    // "Course finished, revisit freely" — the snapshot handler routes the revision
    // state to the picker itself, so the guard must agree with it.
    const { s, shown } = student({ revision: true });
    assert.equal(s._mayBrowseScenarios(), true);
    s._exitToScenarios();
    assert.deepEqual(shown, ['scenario-screen']);
});

test('a student in a live scenario is NOT gated', () => {
    const { s, shown } = student({ inLive: true });
    s._exitToScenarios();
    assert.deepEqual(shown, ['scenario-screen']);
});

test('a held live session is enough on its own', () => {
    // _inLiveScenario false but _liveSession set — mid-transition.
    const { s, shown } = student({ live: { sessionId: 'x' } });
    assert.equal(s._mayBrowseScenarios(), true);
    s._exitToScenarios();
    assert.deepEqual(shown, ['scenario-screen']);
});

test('the guard returns a boolean, never a session object', () => {
    // It reads `return !!this._liveSession`. Leaking the object would make
    // callers that log or compare it behave oddly.
    assert.strictEqual(student({ live: { sessionId: 'x' } }).s._mayBrowseScenarios(), true);
    assert.strictEqual(student({}).s._mayBrowseScenarios(), false);
});

// ---------------------------------------------------------------------------
// Wiring.
// ---------------------------------------------------------------------------

test('the exit button goes through the guard, not showScreen directly', () => {
    // The bare call was the whole bug.
    const at = INDEX.indexOf('id="exit-to-scenarios-btn"');
    assert.notEqual(at, -1, 'the exit button is gone');
    const tag = INDEX.slice(at, INDEX.indexOf('>', at));
    assert.match(tag, /_exitToScenarios\(\)/);
});

test('it still works if app has not booted', () => {
    // The handler is inline HTML; a hard failure there would trap the student
    // in the scenario with no way out at all — worse than the bug.
    const at = INDEX.indexOf('id="exit-to-scenarios-btn"');
    const tag = INDEX.slice(at, INDEX.indexOf('>', at));
    assert.match(tag, /window\.app \?/, 'needs a fallback when app is absent');
    assert.match(tag, /showScreen\('scenario-screen'\)/);
});

test('the snapshot handler still routes to the waiting room itself', () => {
    // The fix re-applies that decision; it does not replace it. If the
    // handler stopped gating, the guard would be enforcing a rule nothing
    // else believed in.
    const src = code(APP);
    assert.match(src, /this\._renderWaitingRoom\('waiting'\);\s*\n\s*this\.showScreen\('waiting-room-screen'\);/);
});

test('the training mission still does not disturb live-session state', () => {
    // _startTrainingFromWaitingRoom deliberately leaves _liveSession and
    // _inLiveScenario alone so the teacher pressing Start still pulls the
    // student in. The guard depends on exactly that being true.
    const t = code(member('_startTrainingFromWaitingRoom()'));
    assert.ok(!/this\._liveSession\s*=/.test(t), 'must not set _liveSession');
    assert.ok(!/this\._inLiveScenario\s*=/.test(t), 'must not set _inLiveScenario');
    assert.match(t, /if \(this\._inLiveScenario\) return;/, 'and must not run mid-session');
});
