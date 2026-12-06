/**
 * The decision gate had no escape, and the escape-hatch fix must not drift.
 *
 * _renderGateNote built a "No Recorder in your team? Submit the answer
 * yourself." button and then did:
 *
 *     if (this._recorderClaimed === true) unlock.style.display = 'none';
 *
 * with nothing ever putting it back. A team whose Recorder was absent
 * or whose phone died mid-session sat on "Waiting for your
 * Recorder…" with no way out and lost the decision activity for the whole
 * session.
 *
 * The missing escape is the DEADLOCK half of the mechanism the fix got wrong
 * in the other direction by always offering the hatch. One rule fixes both:
 * offer it when the Recorder is genuinely not responding — presence, not enrolment.
 *
 * WHY THE TWO SURFACES MEASURE PRESENCE DIFFERENTLY, and why that is not
 * sloppiness: scene-viewer.html loads decision-system.js and does NOT load
 * app.js. So on the page where decisions actually happen, window.app does not
 * exist and the broadcast gate's _recorderRecentlyActive() — which reads live teamDraft
 * broadcasts — is unreachable. decision-system.js subscribes only to
 * roleRotationHistory and teamDecisions and has no view of drafts at all.
 * The writing gate therefore uses broadcast recency; the decision gate uses
 * elapsed silence. Same rule, different observation, ONE shared constant.
 *
 * The constant lives in DecisionSystem because that is the file both pages
 * load. A test below asserts app.js carries no second literal, which is the
 * anti-drift mechanism — cheaper and more honest than clever plumbing.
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
const DS = readFileSync(resolve(repo, 'ar-app', 'js', 'decision-system.js'), 'utf8');
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');
const SCENE = readFileSync(resolve(repo, 'ar-app', 'scene-viewer.html'), 'utf8');
const INDEX = readFileSync(resolve(repo, 'ar-app', 'index.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function member(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = src.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    return src.slice(at, i + 1).trim();
}

/** Both constants, executed — not read as text. */
function constants() {
    const dsC = member(DS, 'static get RECORDER_QUIET_MS()');
    const appC = member(APP, 'static get RECORDER_QUIET_MS()');
    const DecisionSystem = new Function('return class DecisionSystem { ' + dsC + ' }')();
    const App = new Function('DecisionSystem', 'return class MARSVETApp { ' + appC + ' }')(DecisionSystem);
    const AppAlone = new Function('return class MARSVETApp { ' + appC + ' }')();
    return { DecisionSystem, App, AppAlone };
}

// ---------------------------------------------------------------------------
// One constant, two surfaces.
// ---------------------------------------------------------------------------

test('both gates resolve the SAME grace window', () => {
    const { DecisionSystem, App } = constants();
    assert.equal(typeof DecisionSystem.RECORDER_QUIET_MS, 'number');
    assert.equal(App.RECORDER_QUIET_MS, DecisionSystem.RECORDER_QUIET_MS);
});

test('app.js reads it rather than declaring its own', () => {
    // The anti-drift mechanism. If app.js reintroduces a literal, the two
    // gates can be tuned apart without anyone noticing.
    const appC = code(member(APP, 'static get RECORDER_QUIET_MS()'));
    assert.match(appC, /DecisionSystem/, 'app.js must defer to the owner');
    const literals = appC.match(/\b\d{2,}\s*\*\s*1000|\b\d{4,}\b/g) || [];
    assert.ok(literals.length <= 1,
        'app.js should carry at most the documented fallback, found: ' + literals.join(', '));
});

test('app.js still works if the owner class is absent', () => {
    // Defensive only — index.html loads decision-system first — but a throw
    // here would take the whole writing gate down.
    const { AppAlone, DecisionSystem } = constants();
    assert.equal(typeof AppAlone.RECORDER_QUIET_MS, 'number');
    assert.equal(AppAlone.RECORDER_QUIET_MS, DecisionSystem.RECORDER_QUIET_MS,
        'the fallback must not silently differ from the real value');
});

test('the value is read at call time, not captured', () => {
    const appC = code(member(APP, 'static get RECORDER_QUIET_MS()'));
    assert.match(appC, /typeof DecisionSystem !== 'undefined'/);
});

// ---------------------------------------------------------------------------
// The deadlock is gone.
// ---------------------------------------------------------------------------

test('a hidden hatch is now scheduled to come back', () => {
    // The finding: it was hidden and nothing ever revealed it.
    const src = code(DS);
    assert.match(src, /this\._gateRevealTimer = setTimeout\(/);
    assert.match(src, /DecisionSystem\.RECORDER_QUIET_MS\)/);
});

test('the reveal re-reads the node instead of closing over it', () => {
    // The gate may be re-rendered or torn down while the window elapses;
    // writing to a detached element would silently do nothing and the team
    // would still be stuck.
    const src = code(DS);
    assert.match(src, /const live = document\.getElementById\('decision-gate-unlock'\)/);
    assert.match(src, /if \(live\) live\.style\.display = ''/);
});

test('the button carries the id the reveal looks up', () => {
    // A missing id makes the reveal a permanent no-op — the original bug,
    // with tests still green.
    assert.match(code(DS), /unlock\.id = 'decision-gate-unlock'/);
});

test('an unknown recorder state still fails OPEN', () => {
    // A genuinely recorder-less team must see the hatch immediately, not
    // after waiting out a grace window for a Recorder who does not exist.
    // The hide/reveal decision moved into _applyGateUnlockState so the
    // async claim path arms the same reveal timer the render path does, and
    // the condition is now written as an early-return on NOT-true. The
    // guarantee is unchanged and is what the test asserts: nothing but a
    // confirmed claim may hide the hatch.
    const src = code(DS);
    assert.match(src, /if \(this\._recorderClaimed !== true\) \{[\s\S]{0,200}?btn\.style\.display = '';[\s\S]{0,80}?return;/,
        'unknown and not-claimed both show it');
    assert.ok(!/_recorderClaimed\s*(&&|\?)/.test(src),
        'no truthy shortcut — undefined must not read as claimed');
});

// ---------------------------------------------------------------------------
// The timer must not outlive the gate.
// ---------------------------------------------------------------------------

test('the pending reveal is cleared on teardown', () => {
    // The fix landed a whole row about an interval nobody cleared; not repeating
    // it here.
    assert.match(code(member(DS, '_unsubscribeTeamDecision()')), /_clearGateRevealTimer\(\)/);
});

test('it is also cleared before arming a new one', () => {
    // _renderGateNote can run repeatedly; without the clear each render stacks
    // another pending reveal.
    const src = code(DS);
    const at = src.indexOf("if (this._recorderClaimed === true) {");
    const before = src.slice(Math.max(0, at - 200), at);
    assert.match(before, /this\._clearGateRevealTimer\(\)/);
});

test('clearing is safe when nothing is armed', () => {
    const c = code(member(DS, '_clearGateRevealTimer()'));
    assert.match(c, /if \(this\._gateRevealTimer\)/);
    assert.match(c, /clearTimeout\(this\._gateRevealTimer\)/);
    assert.match(c, /this\._gateRevealTimer = null/);
});

// ---------------------------------------------------------------------------
// The constraint that forced two measurements.
// ---------------------------------------------------------------------------

test('the AR page really does load decisions without app.js', () => {
    // The absent app.js is WHY the decision gate cannot reuse the broadcast
    // predicate. If scene-viewer ever loads app.js, the two could be unified
    // and the split should be revisited deliberately.
    assert.match(SCENE, /<script src="js\/decision-system\.js"><\/script>/);
    assert.ok(!/<script src="app\.js">/.test(SCENE),
        'scene-viewer now loads app.js — reconsider unifying the two predicates');
    // index.html loads both, decision-system FIRST, which is what makes the
    // shared constant resolvable there.
    const iDs = INDEX.indexOf('js/decision-system.js');
    const iApp = INDEX.indexOf('src="app.js"');
    assert.ok(iDs !== -1 && iApp !== -1 && iDs < iApp,
        'decision-system.js must load before app.js');
});

test('the decision system still has no view of teamDrafts', () => {
    // The other half of the same constraint. If a drafts subscription is ever
    // added here, the two surfaces can share one predicate.
    assert.ok(!/collection\('teamDrafts'\)/.test(code(DS)));
});

// ---------------------------------------------------------------------------
// What must not regress.
// ---------------------------------------------------------------------------

test('taking over still actually unlocks submission', () => {
    const u = code(member(DS, '_unlockSubmission()'));
    assert.match(u, /this\.submitUnlocked = true/);
});

test('the unlock is still wired to the button', () => {
    assert.match(code(DS), /unlock\.onclick = \(\) => this\._unlockSubmission\(\)/);
});

test('the gate copy is still bilingual', () => {
    const src = code(DS);
    assert.match(src, /decision\.gateUnlock/);
    assert.match(src, /decision\.waitingForRecorder/);
    // Both carry a Greek third argument.
    const at = src.indexOf("'decision.gateUnlock'");
    assert.match(src.slice(at, at + 400), /[Ͱ-Ͽ]/);
});

test('combined-role awareness is untouched', () => {
    // A dyad's critic-seat holder IS the Recorder. The hatch logic must not
    // reintroduce a bare role comparison.
    assert.match(code(DS), /return this\._holdsRecorderSeat\(\);/);
});
