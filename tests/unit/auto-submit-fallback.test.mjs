/**
 * The auto-submit try/catch wrapped an un-awaited async call, so the
 * fallback was dead code.
 *
 *     try {
 *         this.submitWritingTask(true);      // async — returns a promise
 *     } catch (e) {
 *         this.saveDraft(true);              // never reached
 *         setTimeout(() => this.proceedAfterWriting(), 2500);
 *     }
 *
 * submitWritingTask is `async`, so EVERYTHING it can go wrong with — including
 * a synchronous throw in its own body — surfaces as a rejected promise, never
 * as a synchronous throw the enclosing try can see. When the submit failed on
 * a timer expiry the student's draft was not saved, they were not advanced,
 * and the only trace was an unhandled rejection in the console.
 *
 * Two sibling call sites were the same shape and are fixed here too:
 *
 *   session-timer.js — milder: saveDraft(true) already ran above it, so no
 *     data was at risk, but the rejection was still unhandled.
 *   the Submit button — worse: submitWritingTask disables the button early,
 *     so a rejection left a dead Submit with no message. The student assumed
 *     it had worked. Same shape as an earlier fix's questionnaire hang.
 *
 * The tests are behavioural, over the real async semantics, not source
 * assertions: the point is precisely that the OLD arrangement cannot catch,
 * so the test has to run it.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = read('ar-app/app.js');

test('a sync try/catch cannot catch an async rejection — the bug, demonstrated', async () => {
    // Establishes WHY the old code was dead, rather than asserting it from
    // memory. The arrangement below is exactly what shipped.
    const failingSubmit = async () => { throw new Error('submit failed'); };
    let fallbackRan = false;
    let leaked;
    try {
        leaked = failingSubmit();        // un-awaited, as before
    } catch (e) {
        fallbackRan = true;
    }
    assert.equal(fallbackRan, false,
        'a synchronous catch cannot see an async rejection — hence dead code');
    // Settle the promise that actually leaked, not a fresh one: an un-awaited
    // rejection is exactly what the shipped code produced, and leaving it
    // dangling here would fail the test file the same way it polluted the console
    // in the app.
    await assert.rejects(() => leaked, /submit failed/,
        'and the rejection was real — it simply had nowhere to go');
});

test('awaiting makes the same catch live', async () => {
    // The one-word difference the fix turns on.
    const failingSubmit = async () => { throw new Error('submit failed'); };
    let fallbackRan = false;
    try {
        await failingSubmit();
    } catch (e) {
        fallbackRan = true;
    }
    assert.equal(fallbackRan, true, 'awaiting routes the rejection into the catch');
});

test('onExpire awaits the submit', () => {
    // Structural, because onExpire is a closure inside showWritingTask that
    // cannot be extracted without the surrounding 8k-line class. What matters
    // is one token, and its absence is the whole finding.
    const start = APP.indexOf('onExpire: async (locationIndex)');
    assert.notEqual(start, -1, 'onExpire must be async');
    const body = APP.slice(start, APP.indexOf('// Log role compliance action'));
    assert.ok(body.length > 200, 'the extracted handler must not be empty');
    assert.match(body, /await this\.submitWritingTask\(true\)/,
        'the submit must be awaited or the catch below it is dead again');
});

test('the fallback still saves the draft and advances', () => {
    // The behaviour the dead catch was supposed to provide: on failure the
    // student keeps their work and is moved on rather than stranded.
    const start = APP.indexOf('onExpire: async (locationIndex)');
    const body = APP.slice(start, APP.indexOf('// Log role compliance action'));
    const catchAt = body.indexOf('} catch (e) {');
    assert.notEqual(catchAt, -1, 'the fallback must still exist');
    const tail = body.slice(catchAt);
    assert.match(tail, /this\.saveDraft\(true\)/, 'the draft must be saved');
    assert.match(tail, /this\.proceedAfterWriting\(\)/, 'and the student advanced');
});

test('the pre-submit guards still run before the submit', () => {
    // Making onExpire async must not have reordered the re-entrancy and
    // active-screen checks the fix put in front of it.
    const start = APP.indexOf('onExpire: async (locationIndex)');
    const body = APP.slice(start, APP.indexOf('// Log role compliance action'));
    assert.ok(body.indexOf('if (this._submitting) return;') < body.indexOf('await this.submitWritingTask'),
        'the in-flight guard must still precede the submit');
    assert.ok(body.indexOf("classList.contains('active')") < body.indexOf('await this.submitWritingTask'),
        'the active-screen guard must still precede the submit');
});

test('the session-timer sibling handles its rejection', () => {
    const st = read('ar-app/js/session-timer.js');
    assert.match(st, /Promise\.resolve\(app\.submitWritingTask\(true\)\)\.catch\(/,
        'the session-clock auto-submit must not leave an unhandled rejection');
    // Its draft save must still come first — that is why it is the milder case.
    assert.ok(st.indexOf('app.saveDraft(true)') < st.indexOf('app.submitWritingTask(true)'),
        'saveDraft must still run before the submit on this path');
});

test('the Submit button re-enables and explains when a submit fails', () => {
    // submitWritingTask disables the button early, so an unhandled rejection
    // left a dead Submit and no message.
    const handler = APP.slice(APP.indexOf("document.getElementById('submit-btn').addEventListener('click'"),
                              APP.indexOf("document.getElementById('submit-btn').addEventListener('click'") + 1200);
    assert.match(handler, /\.catch\(/, 'the click handler must handle a rejection');
    assert.match(handler, /btn\.disabled = false/, 'and re-enable the button');
    assert.match(handler, /writing\.submitFailed/, 'and say what happened');
});

test('the failure message exists in both languages', () => {
    const i18n = read('ar-app/js/login-i18n.js');
    const entry = i18n.slice(i18n.indexOf("'writing.submitFailed'"),
                             i18n.indexOf("'writing.submitFailed'") + 400);
    assert.match(entry, /en:/, 'English missing');
    assert.match(entry, /el:/, 'Greek missing — students see this mid-lesson');
    assert.match(entry, /nothing has been lost/,
        'it must be honest that the draft survives, or a team will retype it');
});

test('no un-awaited, unhandled submitWritingTask call remains', () => {
    // The scan that stops a fourth call site appearing with the same shape.
    const offenders = [];
    for (const rel of ['ar-app/app.js', 'ar-app/js/session-timer.js']) {
        const src = read(rel);
        src.split('\n').forEach((line, i) => {
            if (!/\bsubmitWritingTask\(/.test(line)) return;
            if (/async submitWritingTask|_submitWritingTaskInner/.test(line)) return;
            if (line.trim().startsWith('//') || line.trim().startsWith('*')) return;
            const handled = /await |\.catch\(|Promise\.resolve\(/.test(line);
            if (!handled) offenders.push(`${rel}:${i + 1}  ${line.trim().slice(0, 70)}`);
        });
    }
    assert.deepEqual(offenders, [],
        `these calls can still reject unhandled:\n  ${offenders.join('\n  ')}`);
});
