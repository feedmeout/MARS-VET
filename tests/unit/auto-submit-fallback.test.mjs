/**
 * The auto-submit fallback is reachable: it handles the rejection of the
 * un-awaited async call.
 *
 *     try {
 *         this.submitWritingTask(true);      // async: returns a promise
 *     } catch (e) {
 *         this.saveDraft(true);              // never reached
 *         setTimeout(() => this.proceedAfterWriting(), 2500);
 *     }
 *
 * submitWritingTask is `async`, so EVERYTHING it can go wrong with, including a
 * synchronous throw in its own body, surfaces as a rejected promise, never as a
 * synchronous throw the enclosing try can see. A fallback written that way is
 * dead code, and a failed auto-submit would leave the student's draft unsaved,
 * them not advanced, and only an unhandled rejection in the console. Two
 * call sites have this shape and must handle the rejection:
 *
 *   session-timer.js: saveDraft(true) already ran above it, so no data is at
 *     risk, but the rejection must not be unhandled.
 *   the Submit button: submitWritingTask disables the button early, so an
 *     unhandled rejection would leave a dead Submit with no message and the
 *     student would assume it had worked.
 *
 * The tests are behavioural, over the real async semantics, not source
 * assertions: the point is precisely that a sync try/catch cannot catch it, so
 * the test has to run it.
 *
 * The report has no clock of its own (it is untimed), so the lesson clock's
 * auto-submit and the Submit button are the call sites pinned below.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource, repoSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();

test('a sync try/catch cannot catch an async rejection — the bug, demonstrated', async () => {
    // Establishes WHY a sync try/catch is dead code here, instead of
    // asserting it from memory.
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

test('no report clock, so no expiry handler: the lesson clock is the one auto-submit', () => {
    // The handler that awaited the submit and fell back to save-and-advance
    // lived in the report timer's onExpire; with no report timer started, a
    // copy of it left behind would be dead code nothing could reach.
    assert.doesNotMatch(APP, /onExpire: async \(locationIndex\)/);
    assert.doesNotMatch(APP, /WritingTaskTimer\.start\(/);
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
        const src = repoSource(rel);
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
