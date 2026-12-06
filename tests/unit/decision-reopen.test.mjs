/**
 * The pulsing "Decision pending" button was the one door without the fix.
 *
 * triggerDecision's resume branch carries a re-arm, and the comment above it
 * says exactly why it exists:
 *
 *   "closeAllPanels() [...] calls hide(), which stopTimer()s. Without
 *    re-arming, onTimerEnd() never fires, _liftDiscussHold() is never
 *    reached, and the submitter's options stay disabled for the rest of the
 *    session with no way to answer the decision at all."
 *
 * scene-viewer.html's reminder button did not go through triggerDecision. Its
 * handler poked the DOM — closeAllPanels('decision-container') then
 * classList.add('active') — so the control whose entire purpose is "come back
 * to the decision you minimised" was the one path that skipped the re-arm.
 *
 * Minimise a decision, open Vocabulary (closeAllPanels → hide → stopTimer),
 * close it, tap the pulsing button: the panel reopens with a frozen countdown
 * and every option disabled. The only way out is to tap Decide in the bottom
 * bar again, which nothing tells the student to do.
 *
 * WHAT WAS AND WAS NOT MEASURED. The fix is verified by reading both paths,
 * not in the browser. A two-student emulator run could not establish the
 * precondition: decisionSystem.teamSize read 1 on scene-viewer even with a
 * teammate present and live, so the discuss hold never engaged and there was
 * no clock to kill. That reading is carried forward as a separate lead — if
 * it is real in the field, the discuss hold and the recorder gate never engage at
 * all — and it is deliberately NOT asserted here, because the tests are about
 * the two doors, and a test that pinned the observation would pin a symptom
 * nobody has explained yet.
 *
 * The change is an extraction: reopen() holds what the resume branch held,
 * and both callers use it. triggerDecision's behaviour is unchanged by
 * construction.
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
const DS = read('ar-app/js/decision-system.js');
const SV = read('ar-app/scene-viewer.html');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

test('there is exactly one implementation of the resume', () => {
    const b = code(DS);
    const arms = (b.match(/if \(this\._discussHoldActive\(\) && !this\.discussionTimer && this\.teamSize > 1\)/g) || []);
    assert.equal(arms.length, 1, 'two copies is how the reminder came to lack one');
    const at = b.indexOf('\n    reopen() {');
    assert.notEqual(at, -1, 'and it lives in reopen()');
    const fn = b.slice(at, b.indexOf('\n    }', at));
    assert.match(fn, /this\.startTimer\(this\.discussionTime\)/);
    assert.match(fn, /this\.show\(\);/);
});

test('the resume branch delegates rather than repeating it', () => {
    const b = code(DS);
    const at = b.indexOf('if (this.currentDecision && this.currentDecision.id === decisionId && !this.answerSelected) {');
    assert.notEqual(at, -1, 'the resume branch must still be there');
    const branch = b.slice(at, b.indexOf('return;', at));
    assert.match(branch, /this\.reopen\(\);/);
});

test('the pulsing reminder goes through the engine, not the DOM', () => {
    const b = code(SV);
    const at = b.indexOf("reminder.onclick = function() {");
    assert.notEqual(at, -1, 'the reminder must still be built');
    const handler = b.slice(at, b.indexOf('};', b.indexOf('reminder.remove();', at)));
    assert.match(handler, /window\.decisionSystem\.reopen\(\)/);
    assert.match(handler, /closeAllPanels\('decision-container'\)/,
        'reopening must not stack on another open panel');
    assert.match(handler, /reminder\.remove\(\)/);
});

test('it degrades to the old behaviour if the engine is missing', () => {
    // A reminder that throws would leave the student with no way back at all,
    // which is worse than a reminder that reopens a frozen panel.
    const b = code(SV);
    const at = b.indexOf("reminder.onclick = function() {");
    const handler = b.slice(at, b.indexOf('};', b.indexOf('reminder.remove();', at)));
    assert.match(handler, /typeof window\.decisionSystem\.reopen === 'function'/);
    assert.match(handler, /classList\.add\('active'\)/, 'the fallback still opens it');
});

test('the clock resumes, it does not restart', () => {
    // A team must not earn a fresh thirty seconds of discussion by opening
    // the vocabulary panel. startTimer takes the REMAINING time.
    const b = code(DS);
    const at = b.indexOf('\n    reopen() {');
    const fn = b.slice(at, b.indexOf('\n    }', at));
    assert.match(fn, /this\.startTimer\(this\.discussionTime\)/);
    assert.ok(!/startTimer\(30\)|resetTimer|this\.discussionTime = /.test(fn),
        'nothing here may reset the remaining time');
});

test('an already-timed-out decision is not re-armed', () => {
    // The gate that stops a second `decision-timeout` firing for one
    // decision. It was part of the original branch and must survive the move.
    const b = code(DS);
    const at = b.indexOf('\n    reopen() {');
    const fn = b.slice(at, b.indexOf('\n    }', at));
    assert.match(fn, /this\._discussHoldActive\(\)/, 'only while the hold is still up');
    assert.match(fn, /!this\.discussionTimer/, 'and only if no clock is already running');
    assert.match(fn, /this\.teamSize > 1/, 'a student alone has nobody to discuss with');
});

test('the other two ways out of a decision are untouched', () => {
    // minimizeDecision keeps its interval running (documented), and Continue
    // still ends the decision. Neither should have acquired a re-arm.
    const b = code(SV);
    const min = b.indexOf('window.minimizeDecision = function() {');
    assert.notEqual(min, -1);
    const minFn = b.slice(min, b.indexOf('};', b.indexOf('appendChild(reminder)', min)));
    assert.ok(!/reopen\(\)/.test(minFn.slice(0, minFn.indexOf('reminder.onclick'))),
        'minimising is not reopening');
    assert.match(b, /window\.continueAfterDecision = function\(\) \{\s*if \(window\.decisionSystem\) window\.decisionSystem\.continue\(\);/);
});
