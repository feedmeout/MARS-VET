/**
 * The four criticals. Each one is a value that looked right to everyone
 * who could have caught it.
 *
 * 1. THE PAPER_SYMMETRIC KIT WAS THE ASYMMETRIC KIT.
 *    There is one print generator and it took no condition. It always emitted
 *    the asymmetric layout: role-gated points shown on the team mat only as
 *    "Details on the role slip", with label, prompt and expected finding
 *    withheld to a private per-role slip headed "your eyes only". So every
 *    PAPER_SYMMETRIC class — one full cell of the 2x2 — received the
 *    asymmetric treatment while every export labelled them SYMMETRIC. The AR
 *    arm does branch (condition-system getSymmetricContent, ar-overlay
 *    visibleToRole), which is what makes the defect specific to the paper medium.
 *    Nobody could notice: the teacher printed what the hub gave them, and the
 *    CSV says what the class was ASSIGNED, not what was handed out.
 *
 *    Updated on purpose with the loupe slips (owner decision of 3 December
 *    2026, seam PAPER-KIT-LOUPE): no sheet prints the expected finding any
 *    more, in either arm. A slip asks, for every clue its role sees, the
 *    judgement the AR card asks; in SYMMETRIC that is every clue on every
 *    slip. The mechanism pins below hold as they were, and one more pins
 *    that the symmetric kit asks every clue on every slip
 *    (tests/unit/paper-kit-loupe.test.mjs holds the rest).
 *
 *    Updated on purpose again on 3 December 2026, with the slips on
 *    js/brief-model.js: the judgement moved to a check page per role, and a
 *    slip's text is the AR card's (asymmetric) or the AR team brief's
 *    (symmetric), from the same model. The two pins on the kit's own union
 *    (sharedExclusive, sharedKeyDetails) now pin the model's union.
 *
 * 2. EVERY PAPER-KIOSK STUDENT EXPORTED attendance_rate = 0.
 *    research-analytics-export has a guard written precisely for paper
 *    students — and it was gated on `medium === 'PAPER'`, which is derived
 *    from a condition a paper-kiosk student never carries (the questionnaire
 *    stamps doc.condition inside its AUTO_ID branch only, and a shared kiosk
 *    has no S###). So medium was UNKNOWN, the guard skipped the exact
 *    population it names, and analysis_main shipped 0-of-6 under
 *    attendance_source:'sessions' — a column actively asserting the register
 *    measured it.
 *
 * 3. THE AUTO-GRADE SUGGESTION CAME FROM THE WRONG WEEK.
 *    The overlay keyed on team+location with no scenario. The team key is
 *    stable for the whole study and every scenario has locations 0 and 1, so
 *    one team's 14 reports across weeks 0-6 collapsed onto two keys, each
 *    holding only the latest week. The grouping IS scenario-scoped, so older
 *    cards showed the newest week's auto-check — and gradeTeamReport passes
 *    that number as the PRE-FILLED default of the grade prompt.
 *
 * 4. AN EXPIRED-BUT-UNLOCKED SESSION RE-ADMITTED STUDENTS FOR TWO HOURS.
 *    Nothing locks a session server-side; the auto-lock is a setTimeout in an
 *    open teacher tab. The student gate admitted any 'active' doc up to two
 *    hours past its clock, and the timer's skew heuristic read a genuine
 *    expiry as a broken clock and handed out a fresh full-length countdown.
 *    Post-lesson work was logged with the finished lesson's classSessionId.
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
const HUB = read('ar-app/hub.html');
const APP = read('ar-app/app.js');
const TIMER = read('ar-app/js/session-timer.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const SEAMS = read('ar-app/analytics/export-seams.js');
const I18N = read('ar-app/js/hub-i18n.js');

// Line comments first — a `//` comment containing `*/`-bait would otherwise
// let the block stripper swallow real code and make assertions pass vacuously.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Balanced-brace body of a named function declaration. */
function fnBody(src, name) {
    const at = src.indexOf('function ' + name + '(');
    assert.ok(at > 0, name + ' not found');
    const open = src.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(open + 1, i); }
    }
    throw new Error(name + ' braces unbalanced');
}

// ---------------------------------------------------------------------------
// The printed kit.
// ---------------------------------------------------------------------------

test('the print generator takes a mechanism', () => {
    const body = code(HUB);
    assert.match(body, /async function generateCaseMats\(paper, mechanism\)/);
    assert.match(body, /const symmetric = mechanism === 'SYMMETRIC';/);
});

test('the teacher chooses it explicitly, and the default is unchanged', () => {
    // NOT inferred from the selected class: Print Materials is a Content
    // Library subtab, so the selected class need not be the class being
    // printed for, and guessing would silently print the wrong kit.
    assert.match(HUB, /<select id="print-mech-select">/);
    assert.match(HUB, /<option value="ASYMMETRIC" selected/,
        'untouched output must stay byte-identical');
    assert.match(HUB, /<option value="SYMMETRIC"/);
    assert.match(code(HUB), /mechSel && mechSel\.value === 'SYMMETRIC'\) \? 'SYMMETRIC' : 'ASYMMETRIC'/);
});

test('SYMMETRIC ungates the evidence at the single point that gates it', () => {
    // One collapse, before both consumers: the mat's shared/gated branch and
    // the slips' gatedLines read the same `roles`. Ungating in one and not the
    // other is how the mat and the cards would drift apart.
    const body = code(HUB);
    assert.match(body, /if \(symmetric\) items\.forEach\(\(it\) => \{ it\.roles = null; \}\);/);
    // And the branch it feeds is still the one that prints the full detail
    // on the mat (label and prompt; the finding no longer prints anywhere).
    assert.match(body, /const shared = !item\.roles;/);
});

test('the symmetric kit asks every clue on every slip', () => {
    // The slips take their clues by the AR arm's predicate with this arm's
    // condition; with `roles` null for every item, as above, it is true for
    // every clue and every role, as the AR symmetric arm shows every ring to
    // every student. In ASYMMETRIC a slip asks the clues all roles see and
    // each gated clue its role is among.
    const body = code(HUB);
    assert.match(body, /const armCondition = symmetric \? 'PAPER_SYMMETRIC' : 'PAPER_ASYMMETRIC';/);
    assert.match(body, /const sees = \(it, role\) => window\.ARHotspots\.isVisibleTo\(\{ roleVisibility: it\.roles \|\| \[\] \}, role, armCondition\);/);
    assert.match(body, /const clueItems = items\.filter\(it => it\.judge && sees\(it, role\)\);/);
});

test('symmetric cards carry the UNION of the roles evidence', () => {
    // Rewritten 3 Dec 2026 for the slips on js/brief-model.js (plan addendum
    // 3.1b): the union is the AR team brief, read from the same model, not a
    // union the kit built itself (sharedExclusive and sharedKeyDetails, gone).
    // Every role's piece (clock, who and scene, clue, key detail), in the
    // station's time order, on every symmetric card. Not the per-role slice,
    // which is what made the arms identical.
    const body = code(HUB);
    assert.match(body, /if \(symmetric\) \{\s*const models = teamOrder\.map\(r => BM\.forRole\(location, r, cardLang, \{ marker: 'all' \}\)\)/);
    assert.match(body, /const teamOrder = BM\.forStation\(location, cardLang\)\.order;/);
    assert.match(body, /return `\$\{models\.map\(m => pieceHtml\(m, true, m\.role === role\)\)\.join\(''\)\}/,
        'every role\'s piece on every symmetric card');
    // Every marker stripped (marker 'all', role-marker.js stripAll), not the
    // head-only strip. 136 of the catalogue's 272 role headings were
    // INTERIOR, so the union once printed on every symmetric card still said
    // "NAVIGATOR ONLY:" three times, while the AR symmetric panel stripped them
    // all: the two symmetric cells of the 2x2 differed by a regex flag. See
    // role-markers-symmetric.test.mjs; the printed strings are compared with
    // the AR brief in paper-slip-brief-parity.test.mjs.
    assert.match(read('ar-app/js/brief-model.js'), /return mode === 'all' \? rm\.stripAll\(s\) : rm\.stripLeading\(s\);/);
});

test('symmetry removes the information asymmetry, not the roles', () => {
    // Rewritten 3 Dec 2026 for the slips on js/brief-model.js. The AR
    // symmetric branch keeps roles too: the team brief lists every role's job
    // and marks the reader's. The cards stay one per role; on A4 each lists
    // every role's tasks with its own marked (on A3 the tasks are on the mat's
    // role boxes), so collapsing to one card would strip role structure from
    // the arm rather than symmetrise it.
    const body = code(HUB);
    assert.match(body, /const slips = CM_ROLE_ORDER\.map\(role => \{/,
        'still one card per role');
    assert.match(body, /const taskSteps = showTasksOnSlip \? models\.filter\(m => m\.job\)\.map\(m =>/,
        'a symmetric A4 card lists every role\'s tasks');
    assert.match(body, /<li class="cm-sl-jobrole\$\{m\.role === role \? ' is-mine' : ''\}">/, 'its own marked');
    assert.match(body, /taskSteps \? `<div class="cm-slip-tasks"><b>\$\{L\('allJobs'\)\}<\/b>/);
    assert.match(body, /taskSteps \? `<div class="cm-slip-tasks"><b>\$\{L\('yourTasks'\)\}<\/b>\$\{taskSteps\}<\/div>`/,
        'an asymmetric card carries its own tasks');
});

test('the symmetric kit does not print asymmetric instructions over it', () => {
    // "your eyes only", "possession of the slip IS the information asymmetry",
    // "only YOUR role checks" — printed over identical contents, the phrases
    // contradict the sheet in the student's hand.
    const body = code(HUB);
    for (const [asym, sym] of [
        ['slipsCut', 'symSlipsCut'],
        ['slipsTitle', 'symSlipsTitle'],
        ['sceneOnlyYou', 'symSceneAll'],
        ['deckNote', 'symDeckNote'],
        ['yourSlip', 'symYourSlip'],
        ['kitSlips', 'symKitSlips'],
        ['kitGuideWeek', 'symKitGuideWeek'],
        ['kitGuideHand', 'symKitGuideHand'],
    ]) {
        assert.match(body, new RegExp("symmetric \\? '" + sym + "' : '" + asym + "'"),
            asym + ' has no symmetric twin at its use site');
    }
});

test('every symmetric string is bilingual', () => {
    // Greek is the classroom language, and the symmetric text is printed and
    // handed to students — an English fallback here is a defect, not a nicety.
    for (const key of ['symSlipsCut', 'symSceneAll', 'symDeckNote', 'symYourSlip',
                       'symSlipsTitle', 'symKitSlips', 'symKitGuideWeek',
                       'symKitGuideWeekA3', 'symKitGuideHand']) {
        const at = HUB.indexOf(key + ':');
        assert.ok(at > 0, key + ' is defined');
        const entry = HUB.slice(at, at + 1400);
        assert.match(entry, /en: '[^']+'/, key + ' has English');
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ][^']*'/, key + ' has real Greek');
    }
});

test('the new hub control is registered in both languages', () => {
    for (const key of ['hub.pm.mech.label', 'hub.pm.mech.asym', 'hub.pm.mech.sym']) {
        const at = I18N.indexOf("'" + key + "'");
        assert.ok(at > 0, key + ' registered');
        const entry = I18N.slice(at, at + 400);
        assert.match(entry, /en: '[^']+'/);
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ][^']*'/);
    }
});

test('the two hub texts that were false now say what is true', () => {
    // The pane label claimed one kit served both arms; the Help card promised
    // symmetric teams that "nothing is role-exclusive", which was false for
    // every kit printed to date.
    assert.ok(!/used for both Paper \+ Asymmetric and Paper \+ Symmetric/.test(HUB),
        'the pane no longer claims one kit serves both');
    assert.match(HUB, /Set Mechanism to .Symmetric. in Print Materials before you/,
        'the Help card names the control the teacher must set');
    // In Greek it names the control by its Greek name («Τι βλέπει κάθε μαθητής»,
    // option «Τα ίδια για όλους»), since the hub is in Greek too now.
    assert.match(I18N, /ορίστε «Τα ίδια για όλους» πριν δημιουργήσετε το σετ/, 'and says so in Greek');
});

test('the export discloses that earlier PAPER_SYMMETRIC rows were mislabelled', () => {
    // A correction is impossible — the kit leaves no trace in any collection,
    // because the app is not open in the paper arm. Disclosure is the only
    // honest option, and silently dropping one cell of a 2x2 would be a
    // larger intervention than the analyst asked for.
    assert.match(SEAMS, /id: 'R14-PAPER-SYM-KIT'/);
    assert.match(SEAMS, /affectedConditions: \['PAPER_SYMMETRIC'\]/);
    assert.match(SEAMS, /NOT detectable from the data/);
    // It sits in knownDiscontinuities, in that array's shape.
    const at = SEAMS.indexOf('R14-PAPER-SYM-KIT');
    const kd = SEAMS.indexOf('knownDiscontinuities');
    assert.ok(kd > 0 && at > kd, 'declared among the known discontinuities');
});

// ---------------------------------------------------------------------------
// attendance.
// ---------------------------------------------------------------------------

test('no session docs means the attendance guard fires, whatever the arm', () => {
    // The guard was gated on a resolved PAPER medium, and a paper-kiosk
    // student carries no condition anywhere — so it skipped the very
    // population its own comment names.
    assert.match(code(RAE), /if \(medium === 'PAPER' \|\| studentSessions\.length === 0\) \{/);
});

test('the widened guard cannot fabricate a rate', () => {
    // Falling into the guard with no paper register sets both sides null, and
    // the rate is null-guarded on the denominator — so the honest outcome is
    // null/null/'none', never 0-of-6.
    const body = code(RAE);
    const at = body.indexOf("if (medium === 'PAPER' || studentSessions.length === 0)");
    const region = body.slice(at, at + 1400);
    assert.match(region, /sessionsAttended = null;/);
    assert.match(region, /sessionsExpected = null;/);
    assert.match(region, /attendanceSource = 'none';/);
    assert.match(region, /attendanceSource = 'paper_log';/, 'the paper register still wins');
    assert.match(body, /const attendanceRate = sessionsExpected\s*\?\s*Math\.round/);
});

test('the AR arm is untouched — it has sessions', () => {
    // The new clause only fires when there are no session docs at all, which
    // is never true of a student who opened the app.
    const body = code(RAE);
    assert.match(body, /const studentSessions = student\.sessions;/);
    // attendance_source is still emitted, so an analyst can still tell the
    // register apart from the paper log apart from nothing.
    assert.match(body, /attendance_source/);
});

// ---------------------------------------------------------------------------
// The auto-grade key.
// ---------------------------------------------------------------------------

test('the auto-grade overlay is keyed by scenario as well', () => {
    const body = code(HUB);
    assert.match(body, /`t:\$\{teamKeyFor\(sess, e\.participantId\)\}::\$\{scen\}::\$\{loc\}`/);
    assert.match(body, /`s:\$\{e\.sessionId\}::\$\{scen\}::\$\{loc\}`/);
    assert.match(body, /const scen = sess\.scenarioId \|\| '';/);
});

test('the lookup uses the same key shape', () => {
    // A build/lookup mismatch would silently return no suggestion at all,
    // which is quieter than the bug but still wrong.
    const body = code(HUB);
    assert.match(body, /autoGrades\.get\(`t:\$\{teamKeyFor\(session, e\.participantId\)\}::\$\{scen\}::\$\{loc\}`\)/);
    assert.match(body, /autoGrades\.get\(`s:\$\{e\.sessionId\}::\$\{scen\}::\$\{loc\}`\)/);
});

test('the key uses the RAW scenarioId, never the translated display value', () => {
    // The display value falls back to a translated "Unknown", so an EN and an
    // EL teacher would compute different keys for the same session. The raw id
    // is the one detail that must not be gotten wrong.
    const body = code(HUB);
    const at = body.indexOf('autoGrade: (() => {');
    assert.ok(at > 0);
    const region = body.slice(at, at + 500);
    assert.match(region, /const scen = session\.scenarioId \|\| '';/);
    assert.ok(!/hubT\(/.test(region), 'no translated value enters the key');
});

test('the grouping the keys must match is still scenario-scoped', () => {
    // The asymmetry between a scenario-scoped grouping and scenario-free keys
    // is what produced the wrong number. Pin both halves.
    assert.match(code(HUB), /const gkey = `\$\{teamKey\}\|\|\$\{s\.scenarioId\}\|\|\$\{s\.locationIndex\}`;/);
});

test('the stale comment no longer states the old contract', () => {
    assert.match(HUB, /key primarily by\s*\n?\s*\/\/ TEAM\+SCENARIO\+location/);
});

// ---------------------------------------------------------------------------
// The expired session.
// ---------------------------------------------------------------------------

test('a session past its clock is not live, however its state reads', () => {
    const body = code(APP);
    assert.match(body, /const ON_CLOCK_TOLERANCE_MS = 60 \* 1000;/);
    assert.match(body, /const pastItsClock = !!newestOnClock && timeLeft\(newestOnClock\) < -ON_CLOCK_TOLERANCE_MS;/);
    assert.match(body, /const liveNow = \(newestOnClock && newestOnClock\.state === 'active' && !pastItsClock\)/);
});

test('the two-hour candidate grace survives — only the admission tightened', () => {
    // The fix exists because a skewed tablet was stranded for a whole lesson. The
    // grace must keep such a device in the candidate set so the code can SEE
    // the session and say something specific about it.
    const body = code(APP);
    assert.match(body, /const STALE_SESSION_GRACE_MS = 2 \* 60 \* 60 \* 1000;/);
    assert.match(body, /\.filter\(s => timeLeft\(s\) > -STALE_SESSION_GRACE_MS\)/);
});

test('the fall-through says the session ended, it does not strand', () => {
    // 'waiting' + spinner here is the stranding again — indistinguishable
    // from a lesson about to start. 'ended' is already bilingual and already
    // hides the spinner.
    //
    // The anchor gained a state test. The fall-through is for a doc
    // STILL 'active' past its clock (the header above says as much); a
    // locked/ended doc past its clock is a lesson that ended normally and
    // takes branch 4's ordinary wait — see
    // tests/unit/ended-doc-past-clock-waits.test.mjs.
    const body = code(APP);
    const at = body.indexOf("if (pastItsClock && newestOnClock.state === 'active') {");
    assert.ok(at > 0, 'the fall-through exists');
    const region = body.slice(at, at + 300);
    assert.match(region, /_renderWaitingRoom\('ended-stale'\)/);
    assert.match(region, /showScreen\('waiting-room-screen'\)/);
    assert.match(region, /return;/);
    // 'ended-stale' IS the ended screen — same title, no spinner — plus one
    // line. It must not fork into a third, untranslated state.
    assert.match(body, /const ended = state === 'ended' \|\| staleActive;/);
    // And it is reached before the revision branch, not after it.
    assert.ok(at < body.indexOf("sessions.some(s => s.state === 'revision')"));
});

test('the stale-active screen names the one thing the student can check', () => {
    // We cannot tell "the teacher's tab closed" from "the device's clock is
    // fast" without a trusted clock. The base sentence is true either way; the
    // extra line is the fix for the second case and harmless in the first.
    // Bilingual, because a Greek student is the default reader.
    assert.match(APP, /If your class is still running, check your device's date and time\./);
    assert.match(APP, /έλεγξε την ημερομηνία και την ώρα της συσκευής σου\./);
    // Only on the stale variant — a normally-ended lesson must not tell the
    // student to go looking at their clock.
    assert.match(code(APP), /\+ \(staleActive/);
});

test('a device already in the run still takes the lock-out path', () => {
    // An earlier fix's deadline capture lives there; routing an in-run device to the
    // waiting room instead would skip the end-of-session auto-submit.
    const body = code(APP);
    const lockOut = body.indexOf('this._lockOutLiveSession(newestOnClock);');
    const past = body.indexOf("if (pastItsClock && newestOnClock.state === 'active') {");
    assert.ok(lockOut > 0 && past > lockOut,
        'the _inLiveScenario branch is checked first');
});

test('the timer expires a finished session instead of re-basing it', () => {
    const body = code(TIMER);
    assert.match(body, /if \(raw >= this\.config\.autoSubmitAt\) \{/);
    const at = body.indexOf('if (raw >= this.config.autoSubmitAt) {');
    const region = body.slice(at, at + 420);
    assert.match(region, /return 0;/, 'no skew correction');
    assert.ok(!/return raw;/.test(region), 'the re-base is gone');
});

test('the genuine behind-the-epoch correction is kept', () => {
    // elapsed < 0 is impossible for a started session, so it really is skew.
    // Only the ambiguous branch changed.
    const body = code(TIMER);
    const at = body.indexOf('if (raw < 0) {');
    assert.ok(at > 0);
    assert.match(body.slice(at, at + 260), /return raw;/);
});

test('the false premise is gone from the doc comment', () => {
    // It claimed "A genuinely finished session is refused at the join gate
    //". That gate's grace was the same two hours, so the branch's
    // trigger window and the gate's admit window were the same window.
    assert.ok(!/A genuinely finished session is refused at the join gate/.test(TIMER));
    assert.match(TIMER, /expiring, not re-basing/);
});
