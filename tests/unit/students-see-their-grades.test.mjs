/**
 * Students can finally see their grades, and the progress page can
 * finally read anything at all.
 *
 * THE PRODUCT DECISION: "OF COURSE THEY SHOULD BE ABLE TO SEE THEIR GRADES
 * AFTER COMPLETING A WEEKLY CLASS."
 *
 * student-progress.html had a grades panel, competency bars and a feedback
 * list wired to a `grades` array that was permanently empty, and its own
 * comment said why: gradingDecisions "cannot simply be repointed at ...
 * firestore.rules keeps that collection teacher-only, and opening it to
 * students is a research-consent question about publishing grades, not a
 * wiring fix". That question is answered, so here is the wiring.
 *
 * ── The thing found on the way, which is bigger ─────────────────────────────
 *
 * student-progress.html loads firebase-firestore-compat WITHOUT
 * firebase-auth-compat. index.html loads both. So `firebase.auth` was not a
 * function and every rule-protected read on the page was anonymous.
 *
 * MEASURED — a student signed in on student-login.html (same origin, LOCAL
 * persistence) then opening the progress page:
 *
 *                      before              after
 *   firebase.auth      not a function      present
 *   currentUser        (throws)            pupil@school.gr
 *   teams read         permission-denied   OK
 *   gradingDecisions   permission-denied   OK
 *
 * The teams denial is the costly one and it long predates the grades wiring.
 * primeTeamSubmissionTruth exists precisely so a device-switched student —
 * dead phone, new browser — does not open the progress page to "0 Scenarios / 0 Words
 * / an empty Journey"; its remedy is to union in the TEAM's submitted work
 * from Firestore. /teams read is `token.email in roster`, which an anonymous
 * caller cannot satisfy. So that rescue has been denied on the progress page all
 * along and the page fell back to the device-local view it was written to
 * rescue.
 *
 * ── What is deliberately NOT done ───────────────────────────────────────────
 *
 * No four-part rubric. The hub's grade commit writes `grade` and `feedback`;
 * storyImpact / infoIntegration / language / completeness belong to the
 * analytics rubric modal an earlier fix removed and have no writer. Deriving them
 * from the single mark would put invented numbers into a research app's
 * competency display, so they stay absent and the bars compute exactly what
 * they computed before. What the student gains is the thing they were missing:
 * their mark, and what their teacher wrote to them.
 *
 * No "the week is finished" gate. A gradingDecisions doc exists only once a
 * teacher has read the report and committed a mark, which is already strictly
 * after the class. A second client-side check would invent a rule the data
 * does not need and could hide a grade a teacher had deliberately released.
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

const PROG = read('ar-app/student-progress.html');
const RULES = read('firestore.rules');
const I18N = read('ar-app/js/login-i18n.js');

/** Strip comments — the prose here quotes the very strings under test. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

// ── the SDK that was missing ────────────────────────────────────────────────

test('the progress page loads the auth SDK', () => {
    assert.match(PROG, /vendor\/firebase\/[0-9.]+\/firebase-auth-compat\.js/,
        'without it every rule-protected read on this page is anonymous');
});

test('and loads it before firebase-config initialises', () => {
    const iAuth = PROG.indexOf('firebase-auth-compat.js');
    const iStore = PROG.indexOf('firebase-firestore-compat.js');
    const iCfg = PROG.indexOf('<script src="firebase-config.js">');
    assert.ok(iAuth !== -1 && iStore !== -1 && iCfg !== -1);
    assert.ok(iAuth < iCfg, 'the session must exist before the first Firestore call');
    assert.ok(iStore < iCfg, 'firestore too, as before');
});

test('it matches the set index.html loads', () => {
    // The two student surfaces diverging on SDK set is what produced the denials.
    const IDX = read('ar-app/index.html');
    for (const sdk of ['firebase-app-compat', 'firebase-app-check-compat',
                       'firebase-auth-compat', 'firebase-firestore-compat']) {
        assert.ok(IDX.includes(sdk), 'index.html lost ' + sdk);
        assert.ok(PROG.includes(sdk), 'student-progress.html is missing ' + sdk);
    }
});

// ── the rule ────────────────────────────────────────────────────────────────

test('gradingDecisions is readable by the team it belongs to', () => {
    const at = RULES.indexOf('match /gradingDecisions/{eventId}');
    assert.notEqual(at, -1, 'the rule moved');
    const rule = RULES.slice(at, RULES.indexOf('match /', at + 10));
    assert.match(rule, /request\.auth\.token\.email in\s*\n?\s*get\(\/databases\/\$\(database\)\/documents\/teams\/\$\(resource\.data\.teamId\)\)\s*\n?\s*\.data\.get\('roster', \[\]\)/,
        'the roster scope is gone — see student-reads-own-grades.test.mjs');
    assert.match(rule, /allow create: if isTeacher\(\) &&/,
        'students must never write a grade');
    assert.match(rule, /allow update, delete: if isTeacher\(\) &&/,
        'students must never write a grade');
});

test('the rule guards teamId presence BEFORE dereferencing it', () => {
    // get(/teams/null) is an evaluation error, which denies the whole read
    // rather than the one legacy doc — taking a student's other grades with
    // it. Same for a team deleted after grading, hence exists() before get().
    const at = RULES.indexOf('match /gradingDecisions/{eventId}');
    const rule = RULES.slice(at, RULES.indexOf('match /', at + 10));
    const iGuard = rule.indexOf("resource.data.get('teamId', null) != null");
    const iExists = rule.indexOf('exists(/databases/$(database)/documents/teams/');
    const iGet = rule.indexOf('get(/databases/$(database)/documents/teams/');
    assert.ok(iGuard !== -1 && iExists !== -1 && iGet !== -1,
        'one of the three guards is gone');
    assert.ok(iGuard < iExists, 'presence check must precede exists()');
    assert.ok(iExists < iGet, 'exists() must precede get()');
});

// ── the client ──────────────────────────────────────────────────────────────

test('the page queries its own team only', () => {
    const src = code(PROG);
    assert.match(src, /\.collection\('gradingDecisions'\)\s*\n?\s*\.where\('teamId', '==', gradeTeamId\)/,
        'an unscoped read would be denied AND would ask for other teams\' grades');
    assert.match(src, /if \(g\.graded !== true\) return;/,
        'an ungraded placeholder must not render as a grade');
});

test('it waits for auth, but not forever', () => {
    const src = code(PROG);
    assert.match(src, /onAuthStateChanged/,
        'querying before the session restores is an anonymous read the rule denies');
    assert.match(src, /setTimeout\(finish, 3000\)/,
        'a signed-out visitor must not hang the page');
});

test('no rubric field is invented from the mark', () => {
    // The competency bars read storyImpact / infoIntegration / language /
    // completeness. The live grading path writes none of them. Synthesising
    // them would put fabricated numbers on a research app's progress page.
    const at = code(PROG).indexOf("collection('gradingDecisions')");
    assert.notEqual(at, -1);
    const region = code(PROG).slice(at - 500, at + 1600);
    for (const invented of ['storyImpact:', 'infoIntegration:', 'language:', 'completeness:']) {
        assert.ok(!region.includes(invented),
            'the grade mapping invents ' + invented + ' — the hub never writes it');
    }
});

test('the demo still seeds its own grades rather than fetching', () => {
    const src = code(PROG);
    assert.match(src, /isProgressDemoMode\(\) \? null :/,
        'the public demo would make a doomed round trip and log a denial');
    assert.match(src, /grades = seed\.grades;/,
        'the demo seed is gone — the rubric bars lose their only exercise');
});

test('a failed load leaves the panel empty rather than breaking', () => {
    const src = code(PROG);
    const at = src.indexOf("collection('gradingDecisions')");
    assert.match(src.slice(at), /catch \(e\) \{[\s\S]{0,400}?could not load grades/,
        'a denial, an offline device or no team must all just mean "no grades"');
});

// ── the copy ────────────────────────────────────────────────────────────────

test('the empty state no longer sends students to the gradebook', () => {
    // It said "your teacher records grades in the class gradebook — ask them
    // how you did", which was honest while nothing could appear here. Now the
    // grade IS here, so that would send them away from the page showing it.
    assert.ok(!/ask them how you did/.test(I18N),
        'the old redirect-to-teacher copy is back');
    const at = I18N.indexOf("'progress.empty.feedback'");
    assert.notEqual(at, -1, 'the key is gone');
    const line = I18N.slice(at, I18N.indexOf('\n', at));
    assert.match(line, /once they have marked/, 'the English must say why it is empty YET');
    assert.match(line, /μόλις βαθμολογηθεί/, 'and the Greek must say the same');
});
