/**
 * Reopening a minimised decision re-arms the timer, on every path.
 *
 * triggerDecision's resume branch carries a re-arm, and the comment above it says
 * why:
 *
 *   "closeAllPanels() [...] calls hide(), which stopTimer()s. Without re-arming,
 *    onTimerEnd() never fires, _liftDiscussHold() is never reached, and the
 *    submitter's options stay disabled for the rest of the session with no way to
 *    answer the decision at all."
 *
 * Every control that brings the decision back must go through triggerDecision, not
 * poke the DOM (closeAllPanels('decision-container') then classList.add('active')):
 * minimise a decision, open another panel (closeAllPanels → hide → stopTimer), close
 * it, and the panel would reopen with a frozen countdown and every option disabled,
 * with nothing telling the student to tap Decide in the bottom bar again.
 *
 * Verified by reading the paths, not in a browser: a two-student emulator run could
 * not establish the precondition (decisionSystem.teamSize read 1 on scene-viewer).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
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

/** triggerDecisionPoint's branch for a decision that was opened and left. */
function leftOpenBranch() {
    const b = code(SV);
    const at = b.indexOf('window.triggerDecisionPoint = function() {');
    assert.notEqual(at, -1, 'the Decide button\'s handler moved');
    const fn = b.slice(at, b.indexOf('\n        };', at));
    // decideTarget answers 'reopen' for a decision left open at its own
    // station, or one already answered (read-only feedback).
    const from = fn.indexOf("if (target.kind === 'reopen') {");
    assert.notEqual(from, -1, 'the Decide button must know a decision left open');
    return fn.slice(from, fn.indexOf('return;', from));
}

test('the Decide button goes back to a decision left open through the engine', () => {
    const branch = leftOpenBranch();
    assert.match(branch, /ds\.reopen\(\)/);
    assert.match(branch, /closeAllPanels\('decision-container'\)/,
        'reopening must not stack on another open panel');
    assert.ok(branch.indexOf("closeAllPanels('decision-container')") < branch.indexOf('ds.reopen()'),
        'close first, or the close strips the .active the reopen sets');
    // The test for "left open": a current decision, its page not showing.
    const b = code(SV);
    const at = b.indexOf('function decisionLeftOpen() {');
    assert.match(b.slice(at, at + 400), /ds && ds\.currentDecision && !\(page && page\.classList\.contains\('active'\)\)/);
    // It is asked BEFORE the next unanswered decision is looked for.
    const target = b.slice(b.indexOf('function decideTarget() {'));
    assert.ok(target.indexOf('if (decisionLeftOpen()) {') > -1);
    assert.ok(target.indexOf('if (decisionLeftOpen()) {') < target.indexOf('isDecisionAnswered'));
});

test('it degrades to the bare open if the engine is missing', () => {
    // A Decide button that throws would leave the student with no way back
    // at all, which is worse than one that reopens a frozen panel.
    const branch = leftOpenBranch();
    assert.match(branch, /typeof ds\.reopen === 'function'/);
    assert.match(branch, /classList\.add\('active'\)/, 'the fallback still opens it');
});

test('nothing else builds a way back: no pulsing button', () => {
    const b = code(SV);
    assert.ok(!/decision-reminder/.test(b), 'the pulsing button is gone');
    const min = b.indexOf('window.minimizeDecision = function() {');
    assert.notEqual(min, -1);
    const minFn = b.slice(min, b.indexOf('};', min));
    assert.ok(!/createElement|appendChild/.test(minFn), 'minimising builds nothing');
});

test('every way into a decision closes the other panels first, and the close spares the decision', () => {
    // A bare
    // classList.add would stack the decision over Characters, Vocab or Info.
    const b = code(SV);
    const fn = b.slice(b.indexOf('window.triggerDecisionPoint = function() {'));
    assert.match(fn, /closeAllPanels\('decision-container'\);\s*ds\.triggerDecision\(target\.decision\.id\)/,
        'the station\'s next unanswered decision opens after the others close');
    assert.ok(!/closeAllPanels\(\)/.test(fn.slice(0, fn.indexOf('\n        };'))),
        "a bare closeAllPanels() would strip the .active the engine is about to set");
    // And closeAllPanels honours the exemption it is given.
    const close = b.slice(b.indexOf('function closeAllPanels(exceptId) {'));
    const closeFn = close.slice(0, close.indexOf('\n        }\n'));
    assert.match(closeFn, /if \(exceptId !== 'decision-container'\)/);
    assert.match(closeFn, /dec\.classList\.remove\('active'\)/);
});

test('the Decide button marks a decision left open, in both languages', () => {
    const b = code(SV);
    const at = b.indexOf('function updateDecideButtonState() {');
    const fn = b.slice(at, b.indexOf('\n        }\n', at));
    assert.match(fn, /btn\.classList\.toggle\('is-pending', left\)/);
    // What the dot says: the answer is in, the student now sends, or the
    // decision is pending (decision-card-closes-on-tap.test.mjs runs it).
    assert.match(fn, /state\.textContent = !left \? '' : t\(answered \? 'decisionAnswered' : \(sends \? 'sendChip' : 'decisionPending'\)\)/);
    // A decision left with its feedback unread is not "Done".
    assert.match(fn, /var allDone = !left && /);
    assert.match(SV, /decisionPending: 'Decision pending'/);
    const el = SV.indexOf('decisionPending:', SV.indexOf('decisionPending:') + 1);
    assert.notEqual(el, -1, 'decisionPending needs a second (Greek) entry');
    assert.match(SV.slice(el, el + 120), /[Ͱ-Ͽ]/, 'the Greek entry must be real Greek');
    assert.match(SV, /id="decide-btn"[^>]*aria-describedby="decide-state"/);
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
    const minFn = b.slice(min, b.indexOf('};', min));
    assert.ok(!/reopen\(\)|stopTimer|\.hide\(\)/.test(minFn), 'minimising is not reopening, and the clock runs on');
    assert.match(b, /window\.continueAfterDecision = function\(\) \{\s*if \(window\.decisionSystem\) window\.decisionSystem\.continue\(\);/);
});
