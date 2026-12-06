/**
 * Two findings from owner live testing, both of the same family: the app made
 * a correct decision and then failed to say so, or failed to see the decision
 * someone else had already made.
 *
 * ── 1. The waiting room did not say why the student was sent there ─────────
 *
 * Owner repro: student in a scenario, no live session, taps "back to
 * scenarios" → lands on "Waiting for your teacher…". That redirect is the W
 * guard working (see session-gate-training-exit.test.mjs) — without it the
 * student could play graded content the teacher never unlocked. But the
 * screen said only "The activity starts the moment your teacher presses
 * Start", which answers a question the student did not ask. A deliberate
 * redirect with no explanation is indistinguishable from a broken button,
 * and it was reported as one.
 *
 * ── 2. Settings pinned the class condition; the Teams tab could not see it ──
 *
 * Owner repro: the sandbox Settings tab reads "Research condition:
 * AR + Asymmetric — All teams in this testing class share this condition",
 * while the Teams tab offers an enabled "No Condition" picker next to
 * "+ Add Teams".
 *
 * _conditionPickerHtml locks that picker whenever the class carries a pin, so
 * the picker being open means _getClassPin returned null on a class the
 * Settings tab shows as pinned. The panel resolves the class to its C## spec
 * id BEFORE rendering, so the picker asks for the pin by id — and a class
 * object with no specId of its own (the sandbox fallback,
 * `{name, week, isDefault}`, is exactly that) matches neither the specId
 * lookup nor the name lookup.
 *
 * The display was the smaller half. createTeams consults the picker whenever
 * the pin is absent, so the same miss let teams be minted into the wrong arm
 * — or with no condition at all — inside a class whose whole point is that
 * every team shares one condition.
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
const TMUI = readFileSync(resolve(repo, 'ar-app', 'js', 'team-manager-ui.js'), 'utf8');

/** Lift one member's source text, brace-balanced, ignoring strings/comments. */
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

// ---------------------------------------------------------------------------
// 1. The waiting room explains a redirect the student did not ask for.
// ---------------------------------------------------------------------------

/** The real _renderWaitingRoom against a stub DOM; returns the elements. */
function waitingRoom(state, { lang = 'en', teamName = 'Test Team' } = {}) {
    const els = {};
    const doc = {
        getElementById(id) {
            if (!els[id]) els[id] = { textContent: '', style: {} };
            return els[id];
        }
    };
    const C = new Function('document', 'return class S {\n' +
        '  constructor() { this.currentLanguage = "en"; this.teamName = null; }\n' +
        '  _resolvePracticeScenarioId() { return "week0-ministry-01"; }\n' +
        member(APP, '_renderWaitingRoom(state)').replace(/^\s*/, '') + '\n}')(doc);
    const s = new C();
    s.currentLanguage = lang;
    s.teamName = teamName;
    s._renderWaitingRoom(state);
    return els;
}

test('the blocked redirect explains that the list opens when the session starts', () => {
    // The finding: the waiting screen said "The activity starts the moment your teacher
    // presses Start" — true, but not an answer to "why didn't I get the list?"
    const els = waitingRoom('blocked');
    assert.match(els['waiting-room-sub'].textContent, /scenario list/i,
        'the blocked state must name the thing the student asked for');
    assert.match(els['waiting-room-sub'].textContent, /teacher starts the session/i);
});

test('blocked is still a wait — same title, spinner still running', () => {
    // It is NOT an error state: the teacher pressing Start still pulls the
    // student in. Only the explanation differs.
    const els = waitingRoom('blocked');
    assert.match(els['waiting-room-title'].textContent, /Waiting for your teacher/);
    assert.notEqual(els['waiting-room-spinner'].style.display, 'none');
    assert.notEqual(els['waiting-room-training'].style.display, 'none',
        'the training escape hatch stays available');
});

test('the ordinary wait and the ended session are unchanged', () => {
    const waiting = waitingRoom('waiting');
    assert.match(waiting['waiting-room-sub'].textContent, /starts the moment your teacher presses Start/);
    const ended = waitingRoom('ended');
    assert.match(ended['waiting-room-title'].textContent, /Session ended/);
    assert.match(ended['waiting-room-sub'].textContent, /Time's up/);
    assert.equal(ended['waiting-room-spinner'].style.display, 'none');
});

test('the blocked explanation exists in Greek too', () => {
    // A bilingual app that falls back to English exactly where it is
    // explaining itself is worse than one that never explains.
    const el = waitingRoom('blocked', { lang: 'el' })['waiting-room-sub'].textContent;
    assert.ok(/[Ͱ-Ͽ]/.test(el), 'must be Greek, not an English fallback');
    assert.match(el, /σενα/i, 'and must name the scenario list');
});

test('_exitToScenarios asks for the blocked state, not the generic wait', () => {
    // The renderer can only explain if the caller tells it which kind of wait applies.
    assert.match(member(APP, '_exitToScenarios()'), /_renderWaitingRoom\('blocked'\)/);
});

// ---------------------------------------------------------------------------
// 1b. Every user-initiated way back to the picker applies the same gate.
// ---------------------------------------------------------------------------

/*
 * The W fix hardened ONE return path — the AR scene's exit button. Three more
 * buttons still called a bare showScreen('scenario-screen'), which is the
 * defect W was about, in paths W never covered:
 *
 *   • the QR scanner's Cancel button
 *   • the "Back to scenarios" CTA on the camera-blocked card
 *   • "Start New Scenario" on the completion screen
 *
 * Each is a student asking for the picker, which is exactly when the decision
 * has to be re-applied. Routing them through _exitToScenarios also means they
 * now explain the wait instead of appearing to do nothing.
 *
 * NOT changed, deliberately: the snapshot handler's permissive branches (guest
 * solo, demo, cached-active, revision) each carry their own explicit
 * condition; and the load-time resume bail, the malformed-scenario bail and
 * the already-submitted guard run either before the live-session state is
 * known or from inside a scenario the student is already in. Gating those
 * would stand people up, not protect them.
 */

const INDEX = readFileSync(resolve(repo, 'ar-app', 'index.html'), 'utf8');

test('the two gated QR surfaces are gone, not un-gated', () => {
    // The suite used to pin the gate on the QR scanner's Cancel button and on
    // the camera-blocked card's "Back to scenarios" CTA. The fix removed the whole
    // scanner: its trigger (#scan-qr-btn) existed in no HTML file, so
    // startQRScanner() could never run and neither surface could ever render —
    // while a deferred unpkg.com fetch shipped on every student page load for
    // it. The gate contract itself is unchanged and still pinned below for the
    // surface that is real.
    assert.ok(!INDEX.includes('id="scanner-screen"'), 'the scanner screen is gone');
    // Comments stripped: the removal note in app.js names what it removed.
    const src = APP.replace(/\/\/[^\n]*/g, '');
    assert.ok(!/startQRScanner|_renderScannerUnavailable/.test(src),
        'and so are the methods that rendered those two CTAs');
});

test('Start New Scenario applies the gate, and still degrades safely', () => {
    const fn = APP.slice(APP.indexOf('function startNewScenario()'));
    const body = fn.slice(0, fn.indexOf('\n}') + 2);
    assert.match(body, /_exitToScenarios\(\)/, 'finishing one scenario must not unlock the next');
    assert.match(body, /showScreen\('scenario-screen'\)/,
        'a missing _exitToScenarios must still leave a way out, not strand the student');
});

// ---------------------------------------------------------------------------
// 2. The class pin is found by spec id, not only by a stamped specId field.
// ---------------------------------------------------------------------------

/** The real _getClassPin over a given class list + assignment map. */
function pinFor(classId, classes, assignments) {
    const PSEUDO = {
        DEFAULT_CLASSROOM_ID: 'C00',
        DEFAULT_CLASSROOM_NAME: 'Default Class',
        // Read-only in the app; a mapping the teacher's device has learned.
        lookupClassroomPseudoId(name) {
            return ({ 'Default Class': 'C00', 'Class 7B': 'C03' })[name] || null;
        }
    };
    const obj = new Function('getClasses', 'getConditionAssignments', 'PseudonymisedIds',
        'return { ' + member(TMUI, '_getClassPin(classId)') + ' };'
    )(() => classes, () => assignments, PSEUDO);
    return obj._getClassPin(classId);
}

const AR_ASYM = { condition: 'AR_ASYMMETRIC' };

test('the sandbox pin resolves from C00 even with no specId on the class', () => {
    // The finding. getClasses' fallback object is {name, week, isDefault} —
    // no specId — so both original lookups missed and the picker unlocked.
    const pin = pinFor('C00',
        [{ name: 'Default Class', week: 1, isDefault: true }],
        { 'Default Class': AR_ASYM });
    assert.equal(pin, 'AR_ASYMMETRIC');
});

test('a non-default class predating the specId stamp resolves too', () => {
    // Same miss, no isDefault to fall back on — resolved via the read-only
    // name→C## mapping the teacher's device already holds.
    const pin = pinFor('C03',
        [{ name: 'Class 7B', week: 2 }],
        { 'Class 7B': { condition: 'PAPER_SYMMETRIC' } });
    assert.equal(pin, 'PAPER_SYMMETRIC');
});

test('a stamped class still resolves by its own specId', () => {
    const pin = pinFor('C00',
        [{ name: 'Default Class', specId: 'C00', isDefault: true }],
        { 'Default Class': AR_ASYM });
    assert.equal(pin, 'AR_ASYMMETRIC');
});

test('an unassigned class still reports no pin', () => {
    // The picker SHOULD be open here — an unassigned class is the case it exists for.
    assert.equal(pinFor('C00',
        [{ name: 'Default Class', isDefault: true }], {}), null);
});

test('a class id belonging to nobody reports no pin', () => {
    // No accidental fallback onto the default class's condition.
    assert.equal(pinFor('C99',
        [{ name: 'Default Class', specId: 'C00', isDefault: true }],
        { 'Default Class': AR_ASYM }), null);
});

test('resolving a pin never mints a pseudonym id', () => {
    // getClassroomPseudoId ALLOCATES; lookupClassroomPseudoId does not.
    // Rendering a picker must never have that side effect.
    assert.ok(!/getClassroomPseudoId/.test(member(TMUI, '_getClassPin(classId)')),
        '_getClassPin must use the read-only lookup only');
});

test('createTeams still lets any class pin overrule the picker', () => {
    // The display fix is worthless if the write path stops honouring the pin:
    // that is the half that put teams in the wrong arm.
    const src = member(TMUI, 'async createTeams(classId)');
    assert.match(src, /this\.CLASS_CONDITIONS\.includes\(pin\)\s*\?\s*pin/,
        'a pinned class must win over the picker, for every arm');
});
