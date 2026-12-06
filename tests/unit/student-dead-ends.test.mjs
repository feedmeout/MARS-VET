/**
 * Three dead ends found by playing the student app, not by reading it.
 *
 * 1. THE WAITING-ROOM TRAP. A student working inside a scenario pressed
 *    "back to scenarios". The live-session gate correctly withheld the LIST
 *    and sent them to the waiting room — where the only controls are Try the
 *    training mission, View leaderboard and Change role, all of which lead
 *    AWAY from the work they had open. The reported escape was pressing the
 *    browser's Back button repeatedly until the scenario reappeared. The gate
 *    was right; stranding someone outside the scenario they were already in
 *    was not part of it.
 *
 * 2. "SESSION COMPLETE" WITH NOTHING TO PRESS. The end-of-session modal
 *    covers the screen, cannot be dismissed, and contained no control of any
 *    kind — so "All your work has been automatically saved" was followed by
 *    no way to look at it. Waiting for the teacher is still the instruction;
 *    reading your own saved work while you wait is not re-entering the run.
 *
 * 3. "RELYING ON EACH OTHER: 8%" FOR A STUDENT WHO WAS ALONE. The arithmetic
 *    was right and the number meaningless: one role shared something, the
 *    denominator is the team's CAPACITY (four slots, not four people), and
 *    integration and negotiation are structurally zero with nobody to
 *    integrate or negotiate with — 1/4 of 25 points over 75 applicable is
 *    8.3%. It reads as "your teamwork was poor" when the truth is "there was
 *    no team". Worse, the same figure drove the closing narrative outcome, so
 *    a solo student was also told their outcome was 'challenging'.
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
const INDEX = readFileSync(resolve(repo, 'ar-app', 'index.html'), 'utf8');
const TIMER = readFileSync(resolve(repo, 'ar-app', 'js', 'session-timer.js'), 'utf8');
const I18N = readFileSync(resolve(repo, 'ar-app', 'js', 'login-i18n.js'), 'utf8');

// ── 1. the waiting-room trap ──────────────────────────────────────────────

test('the waiting room offers a way back to a scenario in progress', () => {
    assert.match(INDEX, /id="waiting-room-resume"/, 'the button must exist');
    assert.match(INDEX, /_resumeScenarioFromWaitingRoom\(\)/, 'and must be wired to the handler');
    assert.match(APP, /_resumeScenarioFromWaitingRoom\(\)\s*\{/, 'the handler must exist');
});

test('resume reopens the SAME scenario at the SAME location', () => {
    // Verified in a browser: with currentScenario {id:'hvac-01'} and
    // currentLocationIndex 2, it called loadScenarioById('hvac-01', 2).
    const fn = APP.slice(APP.indexOf('_resumeScenarioFromWaitingRoom()'), APP.indexOf('_startTrainingFromWaitingRoom()'));
    assert.match(fn, /this\.currentScenario && this\.currentScenario\.id/);
    assert.match(fn, /this\.currentLocationIndex/, 'must resume where the student was, not at location 0');
    assert.match(fn, /this\.loadScenarioById\(id, at\)/);
});

test('resume is not a way around the gate: no scenario, no action', () => {
    // It reopens what is already loaded here. Browsing the LIST still needs a
    // live session, which is the whole point of the gate.
    const fn = APP.slice(APP.indexOf('_resumeScenarioFromWaitingRoom()'), APP.indexOf('_startTrainingFromWaitingRoom()'));
    assert.match(fn, /if \(!id\) return;/, 'must no-op when there is nothing to resume');
});

test('resume is hidden once the session has ended', () => {
    // Verified in a browser: display none for state 'ended', block for
    // 'blocked' with a scenario loaded, none with no scenario.
    const render = APP.slice(APP.indexOf("const resumeBtn = el('waiting-room-resume')"), APP.indexOf("const trainingBtn = el('waiting-room-training')"));
    assert.match(render, /!ended &&/, 'a finished run must not offer a way back into it');
    assert.match(render, /this\.currentScenario && this\.currentScenario\.id/);
});

test('the waiting room stays bilingual', () => {
    const render = APP.slice(APP.indexOf("const resumeBtn = el('waiting-room-resume')"), APP.indexOf("const trainingBtn = el('waiting-room-training')"));
    assert.match(render, /Πίσω στο σενάριό σου/, 'Greek label required — the app ships EN/EL');
});

// ── 2. the Session Complete dead end ──────────────────────────────────────

test('the Session Complete modal has something to press', () => {
    const at = TIMER.indexOf("this._t('Session Complete'");
    const modal = TIMER.slice(at, TIMER.indexOf('document.body.appendChild(modal)', at));
    assert.match(modal, /<button/, 'a full-screen undismissable modal with no control is a dead end');
    assert.match(modal, /student-progress\.html/, 'the way out should reach the work it just said was saved');
});

test('the modal still tells the student to wait', () => {
    // The instruction is correct — the run is over and must not be re-entered.
    // Only the absence of any affordance was the bug.
    const at = TIMER.indexOf("this._t('Session Complete'");
    const modal = TIMER.slice(at, TIMER.indexOf('document.body.appendChild(modal)', at));
    assert.match(modal, /Please wait for your teacher's instructions\./);
    assert.ok(!/startNewSession/.test(modal), 'the ended state must not offer a restart');
});

test('the exit is bilingual', () => {
    const at = TIMER.indexOf("this._t('Session Complete'");
    const modal = TIMER.slice(at, TIMER.indexOf('document.body.appendChild(modal)', at));
    assert.match(modal, /Δες την εργασία μου/);
});

// ── 3. a teamwork score for a student with no team ────────────────────────

test('a solo run reports no teamwork percentages', () => {
    // Verified in a browser against the reported inputs: one shared role,
    // integration 0 → {interdependence: null, integration: null, soloRun: true}.
    assert.match(APP, /tiles\.soloRun = !this\._hadCompanyThisRun\(teamTruth\);/);
    const block = APP.slice(APP.indexOf('tiles.soloRun ='), APP.indexOf('return tiles;', APP.indexOf('tiles.soloRun =')));
    assert.match(block, /tiles\.interdependence = null;/);
    assert.match(block, /tiles\.integration = null;/);
});

test('the counts a lone student did earn are kept', () => {
    // "You shared something once" is true whether or not anyone was listening.
    const block = APP.slice(APP.indexOf('tiles.soloRun ='), APP.indexOf('return tiles;', APP.indexOf('tiles.soloRun =')));
    assert.ok(!/tiles\.sharingEvents = null/.test(block), 'sharing count must survive a solo run');
    assert.ok(!/tiles\.contributions = null/.test(block), 'contribution count must survive a solo run');
});

test('company is detected from evidence, never from roster size', () => {
    // A four-slot team with one student present is exactly the case being
    // detected, so seat count must not count as company.
    const start = APP.indexOf('_hadCompanyThisRun(teamTruth) {');
    const fn = APP.slice(start, APP.indexOf('\n    }', start));
    assert.match(fn, /teamTruth.*drafts/s, 'a teammate\'s submitted draft is evidence');
    assert.match(fn, /infoSharingEvents/, 'a second role sharing is evidence');
    assert.ok(!/maxSize|capacity|_getTeamSize/.test(fn), 'seat count is not evidence anyone was there');
});

test('unreadable state assumes company, so nothing is hidden wrongly', () => {
    // Failing the other way would silently blank a real team's scores.
    const start = APP.indexOf('_hadCompanyThisRun(teamTruth) {');
    const fn = APP.slice(start, APP.indexOf('\n    }', start));
    assert.match(fn, /catch \(e\) \{[^}]*return true;/s);
});

test('a solo run does not get a narrative outcome tier either', () => {
    // Number(null) is 0, which graded a lone student 'challenging' — the same
    // false verdict re-entering through the outcome line.
    assert.match(APP, /const intgScore = tiles\.soloRun \? null : \(Number\(tiles\.integration\) \|\| 0\);/);
    // Since 3 Dec 2026 (R14) the reports' own result comes first, and a
    // solo run gets none of it either.
    assert.match(APP, /const reportTier = tiles\.soloRun \? null : this\._reportOutcomeTier\(teamTruth\);/);
    assert.match(APP, /const outcomeTier = reportTier \|\| \(intgScore === null \? null/);
});

test('a real team is unaffected', () => {
    // Verified in a browser: a two-role run still returned 62% / 55%.
    const block = APP.slice(APP.indexOf('tiles.soloRun ='), APP.indexOf('return tiles;', APP.indexOf('tiles.soloRun =')));
    assert.match(block, /if \(tiles\.soloRun\) \{/, 'the blanking must be conditional, not unconditional');
});

test('the solo explanation is translated', () => {
    assert.match(I18N, /'comp\.soloRun':/);
    assert.match(I18N, /Αυτό το σενάριο το έκανες χωρίς ομάδα/);
});
