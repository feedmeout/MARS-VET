/**
 * The lesson's end captures the station's report however the Recorder left it.
 *
 * Codex QA on ff6500c, Tourism Week 2, 17 of 17 fields filled at Station 1;
 * the control (the teacher's End with the editor open) captured the 81-word
 * draft as the team's report. Three ways it did not:
 *   1. Submit pressed once and its review ("Submit your team's response?")
 *      left open at End: the end's auto-submit returned at the _submitting
 *      guard, nothing was sent, and the Session Complete page hid the review,
 *      which never resolved, so _submitting stayed true.
 *   2. Lock, Unlock (the team is taken back to the station page), End: the
 *      capture read only an open writing page; four no-submission events.
 *   3. End during the pause: the paused device's clock is stopped, so the
 *      lockout's capture never ran.
 *
 * Now: (1) the end closes an open review as "keep editing" and captures; a
 * submission past its review is left alone, so nothing is filed twice;
 * (2) off the writing page the capture reopens it, quietly, on the station's
 * OWN saved draft, on the writing device, when nothing for the station was
 * sent; (3) End after a pause runs the end's capture.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, methodBody, repoSource } from './source.mjs';

const APP = appSource();
const TIMER = repoSource('ar-app/js/session-timer.js');

function submitter() {
    const document = { getElementById: () => null };
    const fn = loadMethod(APP, 'submitWritingTask', { document });
    const calls = [];
    const self = { _submitWritingTaskInner: async (auto) => { calls.push(auto); } };
    return { self, calls, run: (auto) => fn.call(self, auto) };
}

test('1. the end under an open review closes it and captures', async () => {
    const s = submitter();
    let cancelled = 0;
    let finish;
    s.self._submitting = true;
    s.self._submitInFlight = new Promise((r) => { finish = r; });
    s.self._cancelSubmitReview = () => {
        cancelled++;
        // The student's submit ends as "keep editing": its finally clears the flag.
        Promise.resolve().then(() => { s.self._submitting = false; finish(); });
    };
    await s.run(true);
    assert.equal(cancelled, 1);
    assert.deepEqual(s.calls, [true], 'the end\'s own capture ran');
    assert.equal(s.self._submitting, false);
});

test('1. a submission past its review (no review to close) is left alone: nothing twice', async () => {
    const s = submitter();
    s.self._submitting = true;
    s.self._cancelSubmitReview = null;
    await s.run(true);
    assert.deepEqual(s.calls, []);
});

test('1. a second tap while a submit runs still does nothing', async () => {
    const s = submitter();
    s.self._submitting = true;
    s.self._cancelSubmitReview = () => { throw new Error('a tap must not close the review'); };
    await s.run(false);
    assert.deepEqual(s.calls, []);
});

test('1. the lockout closes a review the session page would hide', () => {
    const body = methodBody(APP, '_lockOutLiveSession');
    const close = body.indexOf('this._cancelSubmitReview?.()');
    const page = body.indexOf('showExpirationModal(');
    assert.ok(close > 0 && close < page);
});

// ── 2. off the writing page ────────────────────────────────────────────────

function reopen({ draft = 'The fault is in the compressor relay and the coil is iced', idx = 0, writer = true,
    sent = false, withdrawn = false, completed = false } = {}) {
    const opened = [];
    const screen = { classList: { contains: (c) => c === 'active' && opened.length > 0 } };
    const document = { getElementById: (id) => (id === 'writing-screen' ? screen : null) };
    const localStorage = { getItem: () => null };
    const fn = loadMethod(APP, '_openSavedReportForCapture', { document });
    const self = {
        currentScenario: { id: 'tourism-02', locations: [{ writingTask: {} }, { writingTask: {} }] },
        currentLocationIndex: idx,
        responses: { 'tourism-02': draft === null ? {} : { 'tourism-02-loc0': draft } },
        _revisionReadOnly: () => false,
        _isScenarioCompleted: () => completed,
        _isDesignatedWriter: () => writer,
        _writerNotInResearch: () => withdrawn,
        _outsideTheLesson: () => false,
        _hasRealWrittenContent: (t) => String(t).trim().split(/\s+/).length > 3,
        _stationReportSent: () => sent,
        // On the lesson's station (its own cases: reopen-keeps-the-report).
        _openedAfterTheLesson: () => false,
        _restoreStationForCapture: () => true,
        showWritingTask() { opened.push({ quiet: this._openingForCapture === true }); },
    };
    void localStorage;
    return { ok: fn.call(self), opened };
}

test('2. the station\'s own saved draft reopens the writing page, quietly', () => {
    const r = reopen();
    assert.equal(r.ok, true);
    assert.equal(r.opened.length, 1);
    assert.equal(r.opened[0].quiet, true);
});

test('2. never another station\'s text, nor an empty draft', () => {
    assert.equal(reopen({ idx: 1 }).ok, false, 'Station 2 has no draft; Station 1\'s does not count');
    assert.equal(reopen({ draft: '' }).ok, false);
    assert.equal(reopen({ draft: null }).ok, false);
});

test('2. only on the writing device, in the research, and only once', () => {
    assert.equal(reopen({ writer: false }).ok, false);
    assert.equal(reopen({ withdrawn: true }).ok, false);
    assert.equal(reopen({ sent: true }).ok, false, 'a station already sent is not sent again');
    assert.equal(reopen({ completed: true }).ok, false);
});

test('2. the end\'s capture asks for it when the writing page is closed', () => {
    const at = TIMER.indexOf('autoSubmitWriting() {');
    const body = TIMER.slice(at, TIMER.indexOf('\n    },', at));
    assert.match(body, /if \(!onWritingScreen && typeof app\._openSavedReportForCapture === 'function'\) \{\s*onWritingScreen = app\._openSavedReportForCapture\(\) === true;/);
});

test('2. reopened for the end, the page logs no reading time and no writing start', () => {
    const body = methodBody(APP, 'showWritingTask');
    assert.match(body, /if \(!quiet && this\.locationStartTime && window\.LA\)/);
    assert.match(body, /if \(!quiet && window\.LA\) \{\s*window\.LA\.trackWritingEvent\('start'/);
});

// ── 3. End during the pause ───────────────────────────────────────────────

test('3. End after a pause runs the end\'s capture, once, by the lockout\'s rule', () => {
    const at = APP.indexOf("shown.getAttribute('data-kind') === 'paused'");
    const branch = APP.slice(at, APP.indexOf('} catch (e) { /* the lock stands either way */ }', at));
    assert.match(branch, /const endedByTeacher = d\.state === 'ended' && !d\.endedReason;/);
    assert.match(branch, /t\.warnings && !t\.warnings\.expiredShown/);
    // Rewritten on purpose (Codex QA on 81b3c3d): the call moved into
    // _captureAtLessonEnd, which every end path now shares; same rule.
    assert.match(branch, /this\._captureAtLessonEnd\(atDeadline \? undefined : 'teacher-end', d\)/);
});

// Codex QA on ff6500c, in passing: on a Greek writing page the strip still
// read "Report 2 of 2". It is written when the page opens; a language switch
// on the page now writes it again.
test('a language switch on the writing page writes "Report n of n" again', () => {
    const body = methodBody(APP, 'setLanguage');
    assert.match(body, /if \(ws && ws\.classList\.contains\('active'\)\) this\.updateWritingProgressStrip\(\);/);
});
