/**
 * The decision gate had no escape, then a link, and now the Recorder's seat.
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
 * REWRITTEN 7 Dec 2026 (owner's decision, seam RECORDER-SEAT): the hatch is
 * gone. "No Recorder in your team? Submit the answer yourself." was one more
 * line to read and one more choice in the middle of a decision; the owner
 * asked for the app to see for itself that the Recorder is not there. The
 * Recorder's phone now checks in to the scenario's record
 * (js/recorder-seat.js), and when the Recorder has been away for the grace
 * window a teammate at the station takes the seat for the rest of that
 * station. What this pin kept from the hatch's story: ONE grace window,
 * owned by DecisionSystem and read by the seat module (app.js no longer has
 * a copy, or a predicate of its own: the draft broadcast it watched said
 * nothing about a Recorder who is reading); no dead end (a recorder-less
 * team still reaches its answer); and combined roles. What changed: an
 * unknown state hands nothing on (an offline device cannot see its
 * teammates), and nothing on the screen asks the team to do it.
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
const SEAT = read('ar-app/js/recorder-seat.js');
const SCENE = read('ar-app/scene-viewer.html');
const INDEX = read('ar-app/index.html');
const I18N = read('ar-app/js/login-i18n.js');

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

/** The seat module in a realm whose DecisionSystem carries the given window. */
function seat(quiet) {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    if (quiet) ctx.DecisionSystem = { RECORDER_QUIET_MS: quiet };
    vm.createContext(ctx);
    vm.runInContext(SEAT, ctx, { filename: 'recorder-seat.js' });
    return ctx.MARSVET_RecorderSeat;
}

// ---------------------------------------------------------------------------
// One grace window.
// ---------------------------------------------------------------------------

test('the seat reads the grace window off DecisionSystem, at call time', () => {
    const dsC = code(member(DS, 'static get RECORDER_QUIET_MS()'));
    assert.match(dsC, /return 90 \* 1000;/);
    // 60 s in the owner class: the Recorder last seen 61 s ago is away.
    const record = { firstAt: 0, beats: { recorder: 0, critic: 61 * 1000 } };
    assert.equal(seat(60 * 1000).decide(record, 0, 61 * 1000).reason, 'due');
    // With the real 90 s, the same record still has the Recorder.
    assert.equal(seat(90 * 1000).decide(record, 0, 61 * 1000).reason, 'present');
});

test('app.js keeps no copy of the window and no predicate of its own', () => {
    assert.ok(!/static get RECORDER_QUIET_MS\(\)/.test(APP), 'app.js must not declare its own window');
    assert.ok(!/_recorderRecentlyActive\(/.test(APP), 'typing is not presence');
});

// ---------------------------------------------------------------------------
// No dead end, and no link.
// ---------------------------------------------------------------------------

test('a team whose Recorder is away reaches its answer: the seat passes by itself', () => {
    const S = seat(90 * 1000);
    // The Recorder went quiet: due, and once the heir has written it, theirs.
    const quiet = { firstAt: 0, beats: { recorder: 0, critic: 95 * 1000 } };
    assert.deepEqual([S.decide(quiet, 1, 95 * 1000).reason, S.decide(quiet, 1, 95 * 1000).why], ['due', 'silent']);
    const seated = { ...quiet, seats: { 1: { role: 'critic', reason: 'silent', at: 95 * 1000 } }, newSeat: '1' };
    assert.equal(S.decide(seated, 1, 96 * 1000).holder, 'critic');
    // The Recorder never came: the scenario's first check-in starts the
    // clock, however recently the others checked in.
    const never = { firstAt: 0, beats: { narrator: 90 * 1000, critic: 95 * 1000, navigator: 100 * 1000 } };
    assert.deepEqual([S.decide(never, 0, 100 * 1000).reason, S.decide(never, 0, 100 * 1000).why], ['due', 'absent']);
    // The seat goes to a teammate's phone, never the Recorder's own.
    assert.equal(S.heirOf(['critic']), 'critic');
    assert.equal(S.heirOf(['recorder', 'critic']), null);
});

test('nothing on the Decide card asks the team to take over', () => {
    assert.ok(!/decision-gate-unlock|_unlockSubmission|submitUnlocked/.test(code(DS)), 'the link and its unlock are gone');
    assert.ok(!/decision\.gateUnlock/.test(DS + I18N + SCENE), 'and its words, in every table');
});

test('an unknown state hands nothing on', () => {
    const S = seat(90 * 1000);
    assert.equal(S.decide(null, 0, 500 * 1000).reason, 'unknown');
    assert.equal(S.decide({}, 0, 500 * 1000).reason, 'unknown');
    assert.equal(S.decide({ firstAt: 0, beats: { recorder: 0 } }, 0, null).reason, 'unknown', 'no clock, no takeover');
    // The module decides only on what the server has confirmed.
    assert.match(code(SEAT), /if \(snap\.metadata && \(snap\.metadata\.fromCache \|\| snap\.metadata\.hasPendingWrites\)\) return;/);
});

// ---------------------------------------------------------------------------
// The pages.
// ---------------------------------------------------------------------------

test('both pages that decide load the seat module before the decision system', () => {
    for (const [name, page] of [['scene-viewer.html', SCENE], ['index.html', INDEX]]) {
        const iSeat = page.indexOf('<script src="js/recorder-seat.js"></script>');
        const iDs = page.indexOf('<script src="js/decision-system.js"></script>');
        assert.ok(iSeat !== -1 && iDs !== -1 && iSeat < iDs, name);
    }
    assert.ok(!/<script src="app\.js">/.test(SCENE), 'the AR page still runs without app.js');
});

test('the gate copy is bilingual and names whoever holds the seat', () => {
    const gate = code(member(DS, '_renderGateNote(canSubmit) {'));
    assert.match(gate, /'Suggest an answer\. The \{role\} sends it\.'/);
    assert.match(gate, /'Πρότεινε μια απάντηση\. Τη στέλνει ο \{role\}\.'/);
    // Said once (owner's test of 7 Dec 2026, second round): no "Waiting for
    // the {role}…" under the lead line, which says who sends already. The
    // status line is there, empty, for the news that comes later.
    assert.ok(!/Waiting for the \{role\}/.test(gate) && !/Περιμένουμε τον/.test(gate));
    assert.match(gate, /status\.id = 'decision-gate-status';/);
    // The Greek accusative for "τον …", kept for any line that needs it.
    const label = code(member(DS, '_roleLabel(role, kase) {'));
    assert.match(label, /recorder: 'Καταγραφέα', critic: 'Κριτικό'/);
});

test('combined-role awareness is untouched', () => {
    // A dyad's critic-seat holder IS the Recorder.
    assert.match(code(DS), /return this\._holdsRecorderSeat\(\);/);
});
