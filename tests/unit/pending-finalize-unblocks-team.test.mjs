/**
 * On the NORMAL outcome, non-recorder teammates were left stuck at the
 * writing screen.
 *
 * The UI/UX audit found the same defect independently and
 * described it from the student's side: "After the Recorder submits, the
 * watcher's 'Continue' button becomes a disabled '✓ Submitted' and is never
 * restored — the watcher is stranded on the writing screen." Its suggested
 * fix — restore the button in _onPendingSubmissionFinalized the way the role
 * gate would have set it — is what the cases below already test, including the
 * label being role-dependent rather than hardcoded.
 *
 * The cross-reference is here rather than in a second test file so the audit
 * tick rests on the assertions below instead of on someone's reading of a
 * diff. If that defect regresses, the cases below are what fail.
 *
 * When the Recorder submits, every teammate's device runs
 * _onPendingSubmissionAppeared, which disables the shared #submit-btn — their
 * "Continue" button — and overwrites its label with "✓ Submitted". Thirty
 * seconds later the pending doc commits and _onPendingSubmissionFinalized
 * fires on every device. Its own comment says "Other devices just update their
 * UI." The body only dismissed the strip.
 *
 *     _onPendingSubmissionAppeared:  submitBtn.disabled = true;    // line 2561
 *     _onPendingSubmissionRemoved:   submitBtn.disabled = false;   // line 2604
 *     _onPendingSubmissionFinalized: (nothing)
 *
 * So the UNDO path — the exception — restored the button, and the finalize
 * path — what happens when the team simply does not undo — did not. Two or
 * three watching teammates sat looking at a disabled button mislabelled
 * "✓ Submitted" while the Recorder had already advanced. Only their own
 * writing-task timer eventually unstuck them, minutes later; on a
 * single-location scenario they never reached the completion screen manually
 * at all. That is 3 of 4 seats, on the expected outcome.
 *
 * A second defect found next door: the Undo path DID re-enable the button but
 * hardcoded "Submit Response" — the WRITER's label. A watcher's button came
 * back from an Undo inviting them to submit a form they cannot type in.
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
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

// Code only — the fix quotes the broken handlers in its own comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a method out of the class, skipping strings and comments. */
function lift(signature) {
    const start = APP.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = APP.indexOf('{', start);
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
    return APP.slice(start, i + 1);
}

/**
 * The two real methods under test, lifted as object methods and composed so
 * they call each other exactly as they do in the class.
 */
const app = (() => {
    const parts = [
        lift('_restoreSubmitButtonAffordance() {'),
        lift('_pendingDocIsForCurrentLocation(data) {'),
        lift('_onPendingSubmissionFinalized(docId, data) {'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${parts} });`)();
})();

/** A #submit-btn as _onPendingSubmissionAppeared leaves it. */
const pendingButton = () => ({
    id: 'submit-btn',
    disabled: true,
    dataset: { pending: 'true' },
    textContent: '✓ Submitted',
    innerHTML: '',
    style: { background: '#D0D7DE', color: '#475569', cursor: 'not-allowed' },
});

/** A device: role, where it is on screen, and the DOM it can reach. */
function device({ canWrite, locationIndex = 0, scenarioId = 'week-1', lang = 'en' } = {}) {
    const btn = pendingButton();
    const readOnlyCalls = [];
    return {
        btn,
        readOnlyCalls,
        ctx: {
            ...app,
            currentLocationIndex: locationIndex,
            currentScenario: { id: scenarioId },
            currentLanguage: lang,
            studentId: 'S002',
            _activePendingStrip: null,
            _activePendingDocId: null,
            _pendingCommitTimer: null,
            _isDesignatedWriter: () => canWrite,
            _setWritingSurfacesReadOnly: (v) => readOnlyCalls.push(v),
        },
    };
}

// A minimal document/window for the lifted methods. `window.i18nT` returns the
// fallback, which is what an unloaded dictionary does.
function withDom(btn, fn) {
    const priorDoc = globalThis.document, priorWin = globalThis.window;
    globalThis.document = { getElementById: (id) => (id === 'submit-btn' ? btn : null) };
    globalThis.window = { i18nT: (_key, fallback) => fallback };
    try { return fn(); }
    finally { globalThis.document = priorDoc; globalThis.window = priorWin; }
}

/** The pending doc, as SessionLock writes it. */
const finalDoc = (over = {}) => ({
    locationIndex: 0, scenarioId: 'week-1',
    recorderStudentId: 'S001', finalizedBy: 'S001',
    responseText: 'the team answer', userText: 'the team answer',
    wordCount: 3, timeSpentSec: 120, teamId: 'team_a',
    ...over,
});

test('a watcher\'s Continue button is usable again after finalize', () => {
    // The finding. The case is the normal outcome — nobody tapped Undo.
    const d = device({ canWrite: false });
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(d.btn.disabled, false, 'they must be able to tap it');
    assert.match(d.btn.innerHTML, /Continue/, 'and it must say Continue, not "✓ Submitted"');
    assert.equal(d.btn.dataset.pending, '');
    assert.equal(d.btn.style.background, '', 'the greyed-out styling is cleared');
    assert.equal(d.btn.style.cursor, '');
});

test('the OLD handler left it disabled — demonstrated', () => {
    // What the body actually did: dismiss the strip, and nothing else.
    const btn = pendingButton();
    const ctx = { _activePendingStrip: { dismiss() {} }, _pendingCommitTimer: null };
    if (ctx._activePendingStrip) ctx._activePendingStrip.dismiss();
    assert.equal(btn.disabled, true, 'still disabled');
    assert.equal(btn.textContent, '✓ Submitted', 'still mislabelled');
});

test('the writer gets the writer\'s label back, the watcher gets Continue', () => {
    // The label is role-dependent — _applyWritingRoleGate sets one or the
    // other — so restoring it means asking the same question that set it.
    const w = device({ canWrite: true });
    withDom(w.btn, () => w.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.match(w.btn.innerHTML, /Submit Response/);

    const v = device({ canWrite: false });
    withDom(v.btn, () => v.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.match(v.btn.innerHTML, /Continue/);
});

test('a Greek watcher gets the Greek label', () => {
    const d = device({ canWrite: false, lang: 'el' });
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.match(d.btn.innerHTML, /Συνέχεια/);
});

test('the form stays read-only — the submission is final', () => {
    // Only the button is an affordance to give back. Unlocking the textarea
    // would invite edits to a submission that has already committed.
    const d = device({ canWrite: true });
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.deepEqual(d.readOnlyCalls, [true], 'read-only for the writer too');
});

test('a device already on the NEXT location is not touched', () => {
    // An earlier fix's lesson. The pending window is 30s and the Recorder does not wait
    // it out, so the finalize fires while a device may be typing location N+1.
    // Relabelling its button — or locking its form — from under it would be
    // that bug in a new place.
    const d = device({ canWrite: true, locationIndex: 1 });
    d.btn.disabled = false;
    d.btn.innerHTML = 'the next location\'s button';
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc({ locationIndex: 0 })));
    assert.equal(d.btn.innerHTML, 'the next location\'s button', 'left alone');
    assert.deepEqual(d.readOnlyCalls, [], 'and the form is not re-locked');
});

test('a doc from a different scenario is not touched either', () => {
    const d = device({ canWrite: false, scenarioId: 'week-2' });
    d.btn.innerHTML = 'untouched';
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc({ scenarioId: 'week-1' })));
    assert.equal(d.btn.innerHTML, 'untouched');
});

test('a missing button cannot throw and abort the handler', () => {
    // The finalize handler also fires team-level telemetry; a TypeError here
    // would take that down with it.
    const d = device({ canWrite: false });
    assert.doesNotThrow(() => withDom(null, () =>
        d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc())));
});

test('the strip and the commit timer are still cleaned up', () => {
    // The one thing the old handler DID do must survive the change.
    const d = device({ canWrite: false });
    let dismissed = false;
    d.ctx._activePendingStrip = { dismiss: () => { dismissed = true; } };
    d.ctx._activePendingDocId = 'doc_1';
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(dismissed, true);
    assert.equal(d.ctx._activePendingStrip, null);
    assert.equal(d.ctx._activePendingDocId, null);
});

test('the Undo path no longer hands a watcher the writer\'s label', () => {
    // The second defect, one line away: _onPendingSubmissionRemoved
    // re-enabled the button but hardcoded "Submit Response".
    const body = code(APP);
    const at = body.indexOf('_onPendingSubmissionRemoved(docId, data) {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('_onPendingSubmissionFinalized', at));
    assert.match(fn, /this\._restoreSubmitButtonAffordance\(\);/);
    assert.ok(!/writing\.submitBtn/.test(fn),
        'the hardcoded writer label must be gone from the Undo path');
});

test('every restore goes through the one restorer', () => {
    // Was `=== 2` (Undo and finalize). The fix added a THIRD legitimate caller:
    // goLocal, which releases the tap-time submit lock when the pending write
    // is rejected — that write never echoes through onSnapshot, so neither of
    // the original two handlers will ever run to clear it.
    //
    // The count was only ever a proxy for what the row cares about: that
    // nothing restores the button by hand instead of asking the role. So the
    // callers are named now rather than counted, which keeps catching an
    // ad-hoc restore while letting a legitimate one be added deliberately.
    const body = code(APP);
    const calls = body.match(/this\._restoreSubmitButtonAffordance\(\);/g) || [];
    assert.equal(calls.length, 3, 'Undo, finalize and the rejected-write release');
    for (const caller of ['_onPendingSubmissionRemoved(docId, data) {',
                          '_onPendingSubmissionFinalized(docId, data) {']) {
        const at = body.indexOf(caller);
        assert.notEqual(at, -1, caller + ' not found');
        assert.match(body.slice(at, at + 2600), /this\._restoreSubmitButtonAffordance\(\);/,
            caller + ' must restore through the role-aware path');
    }
    // And the new one, which is the only caller outside the two handlers.
    const goLocal = body.indexOf('const goLocal = (why) => {');
    assert.notEqual(goLocal, -1);
    assert.match(body.slice(goLocal, body.indexOf('};', goLocal)),
        /this\._restoreSubmitButtonAffordance\(\);/);
});

test('both handlers share one definition of "same location"', () => {
    const body = code(APP);
    const calls = body.match(/this\._pendingDocIsForCurrentLocation\(data\)/g) || [];
    assert.equal(calls.length, 3, 'the finalize guard, the same-location draft guard and the undo strip\'s station (R12)');
    // And the predicate itself still compares both halves.
    const pred = lift('_pendingDocIsForCurrentLocation(data) {');
    assert.match(pred, /data\.locationIndex === this\.currentLocationIndex/);
    assert.match(pred, /data\.scenarioId === \(this\.currentScenario && this\.currentScenario\.id\)/);
});

test('the restorer mirrors the role gate\'s markup, so they cannot drift', () => {
    // If the gate's label changes and the restorer's does not, the button
    // silently changes appearance after every submission.
    const gate = code(APP).slice(code(APP).indexOf('const canWrite = this._isDesignatedWriter();'));
    for (const fragment of ['micon micon-circle-check', 'micon micon-arrow-right', 'Συνέχεια']) {
        assert.ok(gate.includes(fragment), `the gate must still use ${fragment}`);
        assert.ok(code(lift('_restoreSubmitButtonAffordance() {')).includes(fragment),
            `and the restorer must match on ${fragment}`);
    }
});

test('watchers are NOT auto-advanced — a deliberate choice', () => {
    // proceedAfterWriting on every device would keep the team in lockstep,
    // but it fires ~30s after the submit, on devices that may be reading a
    // feedback panel or have navigated away. Yanking a student out of a
    // screen they chose is a worse failure than the one being fixed.
    const fn = code(lift('_onPendingSubmissionFinalized(docId, data) {'));
    assert.ok(!/proceedAfterWriting/.test(fn));
});

// ---------------------------------------------------------------------------
// The watcher's way FORWARD, not just their button back.
//
// The fix restored the watcher's Continue on the WRITING screen; the location
// nav had the same defect one screen over. _refreshLocationNav's needsReport
// gate resolves against DEVICE-LOCAL responses only, and on a non-Recorder
// device the accepted report exists only in the team doc — so after a team
// submission the watchers' Next stayed grey behind "Finish this location's
// writing task to move on", which their read-only form cannot do. A hard
// stop on every multi-location scenario for everyone but the Recorder, and
// it kept showCompletion (and marsvet-completed-scenarios) unreachable on
// their devices. The finalize handler now stashes the finalized team text
// as the device's local response and re-runs the nav refresh.
// ---------------------------------------------------------------------------

test('finalize stashes the team text as this device\'s local response', () => {
    const d = device({ canWrite: false });
    d.ctx.responses = {};
    let navRefreshed = 0;
    d.ctx._refreshLocationNav = () => { navRefreshed++; };
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(d.ctx.responses['week-1']['week-1-loc0'], 'the team answer');
    assert.equal(navRefreshed, 1, 'the nav gate must recompute off the stash');
});

test('a response this device already holds is never clobbered', () => {
    // The Recorder's own copy, or a fallback-unlocked teammate's draft.
    const d = device({ canWrite: true });
    d.ctx.responses = { 'week-1': { 'week-1-loc0': 'my own copy' } };
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc()));
    assert.equal(d.ctx.responses['week-1']['week-1-loc0'], 'my own copy');
});

test('blank finalized text stashes nothing', () => {
    const d = device({ canWrite: false });
    d.ctx.responses = {};
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc({ responseText: '   ' })));
    assert.deepEqual(d.ctx.responses, {}, 'a blank cannot mark the location done');
});

test('the stash lands for OTHER locations of the same scenario too', () => {
    // A watcher already on location 1 must still bank location 0's finalize —
    // that is exactly the record the completion sweep will ask for.
    const d = device({ canWrite: false, locationIndex: 1 });
    d.ctx.responses = {};
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc({ locationIndex: 0 })));
    assert.equal(d.ctx.responses['week-1']['week-1-loc0'], 'the team answer');
});

test('a context with no responses map cannot throw', () => {
    // Same rule as the missing button: the handler also fires the team-level
    // telemetry, and a TypeError here would take that down with it.
    const d = device({ canWrite: false });
    assert.equal(d.ctx.responses, undefined);
    assert.doesNotThrow(() => withDom(d.btn, () =>
        d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc())));
    assert.equal(d.ctx.responses['week-1']['week-1-loc0'], 'the team answer');
});

test('a foreign scenario\'s finalize still stashes under ITS OWN key only', () => {
    const d = device({ canWrite: false, scenarioId: 'week-2' });
    d.ctx.responses = {};
    let navRefreshed = 0;
    d.ctx._refreshLocationNav = () => { navRefreshed++; };
    withDom(d.btn, () => d.ctx._onPendingSubmissionFinalized('doc_1', finalDoc({ scenarioId: 'week-1' })));
    assert.equal(d.ctx.responses['week-1']['week-1-loc0'], 'the team answer');
    assert.equal(d.ctx.responses['week-2'], undefined);
    assert.equal(navRefreshed, 0, 'no nav refresh for a scenario not on screen');
});
