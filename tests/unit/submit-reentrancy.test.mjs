/**
 * Auto-submit raced the pre-submit review modal.
 *
 * submitWritingTask suspends on `await showSubmitReview(...)` while the student
 * confirms. THREE callers can fire it:
 *
 *   the Submit button          app.js:890
 *   the writing timer          onExpire -> submitWritingTask(true)
 *   the class clock            js/session-timer.js:404
 *
 * There was no re-entrancy guard, and the writing timer was not stopped until
 * AFTER that await. So a deadline elapsing while the review sheet was open
 * fired the auto path, which ran all the way to proceedAfterWriting and did
 * `currentLocationIndex++` without clearing #team-response — and then the
 * parked manual call resumed and filed location N's DOM text under N+1.
 *
 * The guard is a thin wrapper around the real body, so it is testable in
 * isolation: the wrapper is extracted from app.js by brace-matching and driven
 * with a stubbed inner that never resolves, which is exactly the parked state.
 * The ordering and onExpire changes are asserted against source — they are
 * placement, not logic.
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
const APP = read('ar-app/app.js');

// Brace-match a method out of app.js. Skips strings AND comments: an
// apostrophe inside a // comment throws a string-only scanner off (see
// undo-draft-clobber.test.mjs, where that cost a debugging round).
function extractMethod(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(open, i + 1);
}

const WRAPPER = extractMethod(APP, 'async submitWritingTask(isAutoSubmit = false) {');

// The wrapper with a controllable inner standing in for the real 250-line body.
function makeSubmitter() {
    // The wrapper now locks #submit-btn on the same tick as the tap, so
    // it consults `document`. Lifting a module into a VM means supplying every
    // global it reads: without a `document` the whole wrapper threw ReferenceError and
    // took an earlier fix's re-entrancy assertions with it.
    //
    // A real element object rather than null, so the lock/release actually
    // runs here — the finding is about the flag, but a wrapper that skipped the button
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
    // The finding. The manual call is parked on showSubmitReview; the writing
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
    // blocks every submission after the first, stranding the team.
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
    // The two guards this case pinned sat in the report timer's onExpire,
    // which went with the report's clock (owner's test of 7 Dec 2026, second
    // round: the report is untimed). The lesson clock's auto-submit checks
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
    const innerCalls = APP.match(/this\._submitWritingTaskInner\(/g) || [];
    assert.equal(innerCalls.length, 1,
        'only the wrapper may call the inner implementation');
});
