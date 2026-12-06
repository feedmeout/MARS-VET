/**
 * The Recorder gate opened its escape hatch at the wrong moments, in
 * both directions.
 *
 * 1. THE WRITER AND THE READER USED DIFFERENT DOCUMENT IDS.
 *
 *    app.js _roleCoordDocId writes the team's role claims to
 *    {teamId}_w{week} only when _classWeekConfirmed === true — the class
 *    record matched the student's team AND was served fresh — and to
 *    {teamId}_wpending otherwise. Offline, a cache-served class record, or a
 *    team name that did not match all leave it unconfirmed, so _wpending is a
 *    normal state rather than an edge case.
 *
 *    decision-system's _checkRecorderClaim hardcoded {teamId}_w{week}, and
 *    could not have done better: _classWeekConfirmed lives on window.app, and
 *    the module also runs on scene-viewer.html, which does not load app.js.
 *    So for every unconfirmed team the read found nothing, _recorderClaimed
 *    stayed false, and "No Recorder in your team? Submit the answer yourself."
 *    appeared IMMEDIATELY — with none of the RECORDER_QUIET_MS grace it exists
 *    to enforce. The Recorder gate is a study manipulation; a teammate
 *    bypassing it on the first decision contaminates the condition and
 *    misattributes who submitted.
 *
 * 2. HIDING THE HATCH DID NOT ARM ITS REVEAL.
 *
 *    _renderGateNote hides the button AND schedules the reveal, so a claimed
 *    Recorder who then goes quiet does not dead-end their team — the deadlock
 *    the fix corrected. But it can only do that when the claim is already known,
 *    and _checkRecorderClaim, called on its LAST line, resolves
 *    asynchronously off a Firestore read.
 *
 *    So on the first render of every decision the claim was unknown, the
 *    button correctly showed, and then _refreshGateUnlockVisibility hid it
 *    again with no timer behind it. The reveal never happened, and the team
 *    waited for the next renderOptions() — which _liftDiscussHold only fires
 *    at the end of the 30-second discussion. The recorder deadlock came back
 *    through the async door.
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
const DS = read('ar-app/js/decision-system.js');
const APP = read('ar-app/app.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** Balanced-brace class method. */
function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' must still be defined');
    const open = src.indexOf('{', at + sig.length - 1);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/**
 * The REAL _applyGateUnlockState, executed. It touches only a button-like
 * object, a timer and document.getElementById, all of which are stubbed here,
 * so lifting it keeps the decision under test rather than a paraphrase.
 */
function gate({ claimed }) {
    // A static GETTER, not an assignment — read it as the expression it is
    // rather than retyping 90000 here, so a change to the grace window moves
    // the test with it.
    const m = /RECORDER_QUIET_MS\(\)\s*\{\s*return\s+([^;]+);/.exec(DS);
    assert.ok(m, 'RECORDER_QUIET_MS must still be declared');
    const QUIET = Function('return ' + m[1])();

    const btn = { style: { display: 'PRISTINE' } };
    const timers = [];
    const ctx = {
        DecisionSystem: { RECORDER_QUIET_MS: QUIET },
        document: { getElementById: () => btn },
        console: { warn() {}, log() {} },
        setTimeout: (fn) => timers.push(fn),
        clearTimeout: () => {},
    };
    vm.createContext(ctx);
    vm.runInContext('var __fn = ' + method(code(DS), '_applyGateUnlockState(btn) {')
        .trim().replace(/^_applyGateUnlockState\s*\(btn\)\s*\{/, 'function (btn) {'), ctx);

    const self = {
        _recorderClaimed: claimed,
        _gateRevealTimer: null,
        _clearGateRevealTimer() { this._gateRevealTimer = null; },
    };
    ctx.__fn.call(self, btn);
    return {
        display: btn.style.display,
        armed: timers.length,
        fireReveal: () => { timers.forEach((f) => f.call(self)); return btn.style.display; },
        quietMs: QUIET,
    };
}

// ── the reveal, on both paths ────────────────────────────────────────────

test('a confirmed claim hides the hatch AND schedules its reveal', () => {
    const g = gate({ claimed: true });
    assert.equal(g.display, 'none');
    assert.equal(g.armed, 1, 'hiding without arming is the deadlock the recorder-gate fix closed');
});

test('and the reveal actually puts it back', () => {
    const g = gate({ claimed: true });
    assert.equal(g.fireReveal(), '', 'after RECORDER_QUIET_MS the team gets its way out');
});

test('an UNKNOWN claim shows it, and arms nothing', () => {
    // The first render of every decision, before the Firestore read lands.
    const g = gate({ claimed: undefined });
    assert.equal(g.display, '');
    assert.equal(g.armed, 0, 'nothing to reveal — it is already visible');
});

test('an explicit "nobody claimed" shows it too', () => {
    const g = gate({ claimed: false });
    assert.equal(g.display, '');
    assert.equal(g.armed, 0);
});

test('both paths go through the one implementation', () => {
    // The async path used to set display directly and skip the timer, which
    // is how the deadlock returned. If either stops calling
    // _applyGateUnlockState, they can drift apart again.
    const b = code(DS);
    assert.match(method(b, '_refreshGateUnlockVisibility() {'), /this\._applyGateUnlockState\(/);
    assert.match(method(b, '_renderGateNote(canSubmit) {'), /this\._applyGateUnlockState\(unlock\)/);
    assert.ok(!/btn\.style\.display = \(this\._recorderClaimed === true\)/.test(b),
        'the old one-liner that hid without arming must be gone');
});

// ── the two document ids ─────────────────────────────────────────────────

test('the claim is looked for under BOTH ids the writer can use', () => {
    const b = method(code(DS), '_checkRecorderClaim() {');
    assert.match(b, /const ids = \[this\.teamId \+ '_w' \+ week, this\.teamId \+ '_wpending'\];/);
    assert.match(b, /found\.some\(Boolean\)/, 'a claim in EITHER document is a real claim');
});

test('the premise — the writer really does choose between them', () => {
    // If _roleCoordDocId ever stops emitting _wpending, reading it becomes
    // harmless rather than wrong — but the test should be revisited, not left as
    // a stale assumption.
    const b = method(code(APP), '_roleCoordDocId(week) {');
    assert.match(b, /if \(this\._classWeekConfirmed === true\) return this\.teamId \+ '_w' \+ week;/);
    assert.match(b, /return this\.teamId \+ '_wpending';/);
});

test('and the reader genuinely cannot see _classWeekConfirmed', () => {
    // The reason the reader could not simply mirror the writer: decision-system
    // runs on scene-viewer.html, which loads no app.js. Reading both ids is
    // the only thing available to it.
    assert.ok(!/_classWeekConfirmed/.test(code(DS)),
        'if decision-system ever gains access to it, prefer mirroring the writer');
    const viewer = read('ar-app/scene-viewer.html');
    assert.match(viewer, /src="js\/decision-system\.js"/);
    assert.ok(!/src="app\.js"/.test(viewer), 'app.js is still not loaded there');
});

test('a read failure still fails OPEN', () => {
    // Unknown must never dead-end a team: every branch of the lookup resolves
    // to false rather than rejecting, and false shows the hatch.
    const b = method(code(DS), '_checkRecorderClaim() {');
    assert.match(b, /\.catch\(\(\) => false\)/, 'a denied or offline read is "not claimed"');
    assert.match(b, /\.catch\(\(\) => \{ \/\* unknown — fail open \*\/ \}\)|\.catch\(\(\) => \{\s*\}\)/,
        'and the outer promise cannot throw into the render');
});
