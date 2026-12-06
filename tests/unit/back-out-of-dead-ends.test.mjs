/**
 * "and in general the back button etc to be working properly".
 *
 * The fix settled the rule for the codebase: A GATE REPLACES, A NAVIGATION
 * PUSHES. A redirect that fires on page load and bounces you somewhere must
 * not leave the page you were bounced off behind you, because Back then walks
 * straight back into the bounce.
 *
 * The rule was applied to hub.html and stopped there. Three more places kept
 * pushing:
 *
 *   1. THE TWO TEACHER DASHBOARDS. teacher-dashboard/dashboard.js and
 *      analytics/teacher-dashboard.html both gate on load and both used
 *      location.href to send an unauthorised visitor to teacher-login. Back
 *      from the login page returned to the dashboard, whose gate bounced them
 *      out again — the exact loop the fix describes, in the two surfaces it did
 *      not reach.
 *
 *   2. SIGNING IN. student-login → index and teacher-login → hub pushed, so
 *      one press of Back from inside the app dropped a student onto a
 *      "Welcome back! · Start Learning Experience" re-entry screen, mid
 *      lesson. Logging in is a door, not a stop on a journey; leaving by the
 *      Me panel is what going back to the login page is for.
 *
 *   3. LEAVING THE QUESTIONNAIRE. The fix corrected student-progress so its Back
 *      could never walk into research-questionnaire.html — and named why: a
 *      wave locks after submission, so a student who lands back in one meets
 *      either a confusing "already submitted" card or, on a kiosk where
 *      nothing locks, a live form inviting a second response under the same
 *      wave. But it fixed only the destination. The questionnaire's OWN two
 *      exits still pushed, so the stack read
 *      [progress, questionnaire, progress] and one press of Back put the
 *      student back in the survey they had just left.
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

/** Comments quote the old code; assertions must not read prose. */
const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

const DASH = code(read('ar-app/teacher-dashboard/dashboard.js'));
const LA = code(read('ar-app/analytics/teacher-dashboard.html'));
const SLOGIN = code(read('ar-app/student-login.html'));
const TLOGIN = code(read('ar-app/teacher-login.html'));
const QUEST = code(read('ar-app/research-questionnaire.html'));
const HUB = code(read('ar-app/hub.html'));

// ── 1. the two dashboards ────────────────────────────────────────────────

test('the orchestration dashboard gate replaces', () => {
    const gates = DASH.match(/window\.location\.(href|replace)\s*[=(]\s*'\.\.\/teacher-login\.html'\)?/g) || [];
    assert.ok(gates.length >= 2, `expected both gate redirects, found ${gates.length}`);
    for (const g of gates) assert.ok(/replace\(/.test(g), 'a gate still pushes: ' + g);
});

test('the analytics dashboard gate replaces', () => {
    const gates = LA.match(/window\.location\.(href|replace)\s*[=(]\s*'\.\.\/teacher-login\.html'\)?/g) || [];
    assert.ok(gates.length >= 2, `expected both gate redirects, found ${gates.length}`);
    for (const g of gates) assert.ok(/replace\(/.test(g), 'a gate still pushes: ' + g);
});

test('hub.html, which was already fixed, is untouched', () => {
    const gates = HUB.match(/window\.location\.(href|replace)\s*[=(]\s*'?teacher-login\.html'?\)?/g) || [];
    assert.ok(gates.length >= 3);
    for (const g of gates) assert.ok(/replace\(/.test(g), g);
});

// ── 2. signing in ────────────────────────────────────────────────────────

test('entering the app from the student login replaces the login page', () => {
    const navs = SLOGIN.match(/window\.location\.(href|replace)\s*[=(]\s*'index\.html'\)?/g) || [];
    assert.equal(navs.length, 2, 'goToApp and continueAsGuest');
    for (const n of navs) assert.ok(/replace\(/.test(n), 'still pushes: ' + n);
});

test('entering the hub from the teacher login replaces the login page', () => {
    const navs = TLOGIN.match(/window\.location\.(href|replace)\s*[=(]\s*'hub\.html'\)?/g) || [];
    assert.ok(navs.length >= 4, `expected every sign-in path, found ${navs.length}`);
    for (const n of navs) assert.ok(/replace\(/.test(n), 'still pushes: ' + n);
});

test('leaving is still possible — the Me panel signs out', () => {
    // Replacing the login entry is only acceptable because there is another
    // way to change account. If the profile panel's log-out ever goes, the
    // replacement becomes a trap.
    const INDEX = read('ar-app/index.html');
    assert.match(INDEX, /id="landing-me-btn"/);
    assert.match(INDEX, /onclick="openMePanel\(\)"/);
});

// ── 3. the questionnaire ─────────────────────────────────────────────────

test('both ways out of the questionnaire replace it', () => {
    // The header Back is an <a href>, which cannot replace on its own — the
    // href stays as the no-script fallback and the handler does the replace,
    // the same shape student-progress uses for marsvetProgressBack.
    assert.match(QUEST, /id="back-btn"[^>]*href="student-progress\.html"/);
    assert.match(QUEST, /onclick="return marsvetLeaveQuestionnaire\(\);"/);
    assert.match(QUEST, /id="done-back-btn"[^>]*onclick="marsvetLeaveQuestionnaire\(\)"/);
    const at = QUEST.indexOf('function marsvetLeaveQuestionnaire');
    assert.notEqual(at, -1, 'the handler must exist');
    const body = QUEST.slice(at, QUEST.indexOf('\n    }', at));
    assert.match(body, /location\.replace\('student-progress\.html'\)/);
    assert.match(body, /return false;/, 'and the anchor must not also follow its href');
    assert.ok(!/location\.href/.test(body),
        'no href fallback: a second path that pushes would re-open the trap');
});

test('no push-navigation to the profile is left in the questionnaire', () => {
    assert.ok(!/location\.href\s*=\s*'student-progress\.html'/.test(QUEST),
        'a second exit that pushes would re-open the trap');
});

test('the guard on the other side is still there', () => {
    // Both halves are needed: marsvetProgressBack stops Back LEAVING the
    // profile into a questionnaire, the replace above stops the questionnaire
    // being left behind in the first place.
    const PROGRESS = code(read('ar-app/student-progress.html'));
    assert.match(PROGRESS, /function marsvetProgressBack\(\)/);
    // The referrer test is a regex literal in the source, so the dots are
    // escaped there — match the source text, not the pattern it compiles to.
    assert.ok(PROGRESS.includes(
        'research-questionnaire\\.html|paper-survey\\.html|student-progress\\.html'),
        'the referrer guard must still name all three pages');
});

// ── the line the fix drew, still drawn ───────────────────────────────────────

test('real navigations still push', () => {
    // Not every location.href is a bounce. Opening the dashboard, the
    // progress page or the leaderboard are places the student chose to go,
    // and Back should bring them home.
    assert.match(HUB, /window\.location\.href = 'teacher-dashboard\/index\.html'/);
    const APP = code(read('ar-app/app.js'));
    assert.match(APP, /window\.location\.href = 'student-progress\.html\?focus=leaderboard'/);
    const INDEX = code(read('ar-app/index.html'));
    assert.match(INDEX, /onclick="window\.location\.href='student-progress\.html'"/);
});
