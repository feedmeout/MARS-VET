/**
 * Auto-submit cannot race the pre-submit review modal.
 *
 * submitWritingTask suspends on `await showSubmitReview(...)` while the student confirms, and THREE callers can fire it:
 *
 *   the Submit button          app.js:890
 *   the writing timer          onExpire -> submitWritingTask(true)
 *   the class clock            js/session-timer.js:404
 *
 * A re-entrancy guard keeps a second call out while the first is parked, and the writing timer is stopped BEFORE that await. Otherwise
 * a deadline elapsing while the review sheet was open would fire the auto path, which would run to proceedAfterWriting and do
 * `currentLocationIndex++` without clearing #team-response, and then the parked manual call would resume and file location N's DOM
 * text under N+1.
 *
 * The guard is a thin wrapper around the real body, so it is testable in isolation: the wrapper is extracted from app.js by
 * brace-matching and driven with a stubbed inner that never resolves, which is the parked state. The ordering and onExpire changes are
 * asserted against source, as they are placement and not logic.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, methodBody } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();

const WRAPPER = methodBody(APP, 'submitWritingTask');

// The wrapper with a controllable inner standing in for the real 250-line body.
function makeSubmitter() {
    // The wrapper now locks #submit-btn on the same tick as the tap, so
    // it consults `document`. Lifting a module into a VM means supplying every
    // global it reads: without a `document` the whole wrapper threw ReferenceError and
    // took an earlier fix's re-entrancy assertions with it.
    //
    // A real element object rather than null, so the lock/release actually
    // runs here — the flag is what matters, but a wrapper that skipped the button
    // entirely would not be the wrapper that ships.
    const submitBtn = { disabled: false, dataset: {} };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Promise,
        document: { getElementById: (id) => (id === 'submit-btn' ? submitBtn : null) },
    };
    vm.createContext(ctx);
    const fn = vm.runInContext(`(async function (isAutoSubmit) ${WRAPPER})`, ctx);

    const calls = [];
    let release = null;
    const self = {
        _submitting: false,
        _submitWritingTaskInner: (isAutoSubmit) => {
            calls.push(isAutoSubmit);
            return new Promise((res, rej) => { release = { res, rej }; });
        },
    };
    return {
        self, calls,
        submit: (auto) => fn.call(self, auto),
        finish: (v) => release && release.res(v),
        fail: (e) => release && release.rej(e),
    };
}

const tick = () => new Promise((r) => setImmediate(r));

test('an auto-submit during the review modal is ignored', () => {
    // The manual call is parked on showSubmitReview; the writing
    // timer expires and fires submitWritingTask(true).
    const s = makeSubmitter();
    s.submit(false);                       // parks — inner never resolves
    return tick().then(async () => {
        assert.deepEqual(s.calls, [false], 'the manual submit started');
        await s.submit(true);              // timer expiry
        assert.deepEqual(s.calls, [false],
            'the auto-submit must not run a second submission');
    });
});

test('the class clock cannot double-submit either', async () => {
    // session-timer.js calls the same entry point, so it needs the same guard.
    const s = makeSubmitter();
    s.submit(false);
    await tick();
    await s.submit(true);
    await s.submit(true);
    assert.equal(s.calls.length, 1, 'no number of auto fires may re-enter');
});

test('a re-entrant call returns immediately rather than waiting', async () => {
    // It must not queue behind the parked call — the timer callback would hang.
    const s = makeSubmitter();
    s.submit(false);
    await tick();
    let resolved = false;
    s.submit(true).then(() => { resolved = true; });
    await tick();
    assert.equal(resolved, true, 'the blocked call must resolve at once');
});

test('a normal submit still works, and a later one is allowed', async () => {
    // The regression the guard could easily cause: a one-shot latch that
    // blocks every submission after the first, leaving the team unable to submit.
    const s = makeSubmitter();
    const first = s.submit(false);
    await tick();
    s.finish('ok');
    await first;
    assert.equal(s.self._submitting, false, 'the flag must clear on success');

    const second = s.submit(false);
    await tick();
    assert.deepEqual(s.calls, [false, false], 'a later submit must be allowed');
    s.finish('ok');
    await second;
});

test('the flag clears even when the submit throws', async () => {
    // Without `finally`, one failed submit would latch the guard forever and
    // the student could never submit again.
    const s = makeSubmitter();
    const p = s.submit(false);
    await tick();
    s.fail(new Error('network down'));
    await p.catch(() => {});
    assert.equal(s.self._submitting, false, 'a throwing submit must still clear the flag');
    s.submit(false);
    await tick();
    assert.equal(s.calls.length, 2, 'submitting must be possible after a failure');
});

test('the writing timer is stopped BEFORE the review modal is awaited', () => {
    // Placement, so asserted on source. If the stop drifts back below the
    // await, the race returns with every test above still green.
    const blockAt = APP.indexOf('if (!isAutoSubmit && window.MarsStates) {');
    const awaitAt = APP.indexOf('await window.MarsStates.showSubmitReview(', blockAt);
    const stopAt = APP.indexOf('window.WritingTaskTimer.stop();', blockAt);
    assert.ok(blockAt !== -1 && awaitAt !== -1 && stopAt !== -1, 'anchors must still exist');
    assert.ok(stopAt < awaitAt,
        'the timer must be stopped before suspending on the review modal');
});

test('no report-timer expiry is left to fire mid-submit or off-screen', () => {
    // The report is untimed, so it has no timer onExpire. The lesson clock's auto-submit checks
    // the screen itself (autosubmit-stale-dom.test.mjs), and the in-flight
    // guard is the wrapper's, for every caller.
    assert.doesNotMatch(APP, /onExpire:\s*(?:async\s*)?\(locationIndex\)\s*=>\s*\{/);
    // The screen predicate stays, failing CLOSED, for the phase notices.
    const predAt = APP.indexOf('_writingScreenIsUp() {');
    assert.notEqual(predAt, -1, 'the screen predicate must exist');
    const pred = APP.slice(predAt, APP.indexOf('\n    }', predAt));
    assert.match(pred, /getElementById\('writing-screen'\)/);
    assert.match(pred, /classList\.contains\('active'\)/,
        'the screen check must use the app-wide active-class convention');
    assert.match(pred, /catch \(e\) \{\s*return false;/,
        'and it must fail CLOSED — "don\'t know" cannot mean "submit"');
});

test('every auto caller goes through the guarded wrapper', () => {
    // Calling _submitWritingTaskInner directly would bypass the guard entirely.
    assert.ok(!/_submitWritingTaskInner\(/.test(read('ar-app/js/session-timer.js')),
        'session-timer.js must call the public guarded method');
    const calls = (src) => (src.match(/this\._submitWritingTaskInner\(/g) || []).length;
    assert.equal(calls(WRAPPER), 1);
    assert.equal(calls(APP), 2,
        'only the wrapper may call the inner implementation, and the lesson\'s end for the stations left open');
});

test('the stations left open are sent past the guard, one after the other, and none twice', () => {
    // The capture of the station on screen still holds the guard as they are sent
    // (_handInReportsLeftOpen). That is safe while an automatic send waits for nothing...
    const inner = methodBody(APP, '_submitWritingTaskInner');
    const review = inner.indexOf('if (!isAutoSubmit && window.MarsStates) {');
    const waits = [...inner.matchAll(/\bawait\b/g)].map((m) => m.index).filter((i) => !/^\s*(\/\/|\*)/.test(inner.slice(inner.lastIndexOf('\n', i) + 1, i)));
    assert.equal(waits.length, 2, 'the team\'s draft and the review are all that a send waits for');
    assert.match(inner, /if \(!isAutoSubmit && this\._teamDraftComing && !\(await this\._waitForTeamDraft\(\)\)\) return;/, 'an automatic one does not wait for the draft');
    assert.ok(review !== -1 && waits[1] > review && waits[1] < inner.indexOf('this.saveDraft(true);', review), 'and shows no review');
    // ...and while a station sent already is refused, before the send and in it.
    assert.match(methodBody(APP, '_handInReportsLeftOpen'),
        /if \([^;]*!this\._openSavedReportForCapture\(\)[^;]*\) continue;\s*this\._submitWritingTaskInner\(true\)/);
    assert.match(methodBody(APP, '_openSavedReportForCapture'), /if \(this\._stationReportSent\(\)\) return false;/);
    assert.match(inner, /if \(isAutoSubmit && submitKey && this\._submittedLocations &&\s*this\._submittedLocations\.has\(submitKey\)\) \{\s*return;/);
});
