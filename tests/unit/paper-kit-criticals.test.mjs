/**
 * Four criticals. Each is a value that looks right to everyone who could have
 * caught it.
 *
 * 1. THE PAPER_SYMMETRIC KIT IS NOT THE ASYMMETRIC KIT.
 *    There is one print generator, and it takes the condition. A symmetric set puts
 *    every clue on the sheets the whole team reads and withholds none to a role's
 *    own card; otherwise every PAPER_SYMMETRIC class (one full cell of the 2x2)
 *    would receive the asymmetric treatment while every export labelled them
 *    SYMMETRIC. The AR arm branches (ar-overlay visibleToRole), which is what makes
 *    the defect specific to the paper medium: nobody could notice, since the teacher
 *    prints what the hub gives them and the CSV says what the class was ASSIGNED,
 *    not what was handed out. The tests read the finished sheets of every built-in
 *    scenario (tests/unit/print-set.mjs).
 *
 *    No sheet prints the expected finding, in either arm
 *    (tests/unit/paper-kit-loupe.test.mjs). A role card's text is the AR card's and
 *    the shared sheet's the AR team brief's, both from js/brief-model.js
 *    (tests/unit/paper-slip-brief-parity.test.mjs).
 *
 * 2. A PAPER-KIOSK STUDENT DOES NOT EXPORT attendance_rate = 0.
 *    research-analytics-export has a guard written for paper students, and it must
 *    not be gated on `medium === 'PAPER'`, which is derived from a condition a
 *    paper-kiosk student never carries (the questionnaire stamps doc.condition
 *    inside its AUTO_ID branch only, and a shared kiosk has no S###). Otherwise
 *    medium is UNKNOWN, the guard skips the population it names, and analysis_main
 *    ships 0-of-6 under attendance_source:'sessions', a column asserting the
 *    register measured it.
 *
 * 3. THE AUTO-GRADE SUGGESTION COMES FROM THE RIGHT WEEK.
 *    The overlay keys on scenario as well as team+location. The team key is stable
 *    for the whole study and every scenario has locations 0 and 1, so without the
 *    scenario one team's 14 reports across weeks 0-6 would collapse onto two keys,
 *    each holding only the latest week, and gradeTeamReport (which passes that
 *    number as the PRE-FILLED default of the grade prompt) would show older cards
 *    the newest week's auto-check.
 *
 * 4. AN EXPIRED-BUT-UNLOCKED SESSION DOES NOT RE-ADMIT STUDENTS FOR TWO HOURS.
 *    Nothing locks a session server-side; the auto-lock is a setTimeout in an open
 *    teacher tab. The student gate must not admit an 'active' doc up to two hours
 *    past its clock, and the timer's skew heuristic must not read a genuine expiry
 *    as a broken clock and hand out a fresh full-length countdown, or post-lesson
 *    work is logged with the finished lesson's classSessionId.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource, hubSource } from './source.mjs';
import { printSet, catalogue, normalized, sheetOf, cardOf, textOf, gated, labels, blocks } from './print-set.mjs';
import { loadBriefModel, loadKitText, repoPaths } from '../../scripts/prescene-sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const APP = appSource();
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
// The printed set.
// ---------------------------------------------------------------------------

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const ROLE_NAMES = { navigator: ['Navigator', 'Πλοηγός'], narrator: ['Narrator', 'Αφηγητής'], recorder: ['Recorder', 'Καταγραφέας'], critic: ['Critic', 'Κριτικός'] };
const pick = (v, lang) => (typeof v === 'string' ? v : (v && (v[lang] || v.en || v.el)) || '');
/** Both versions of every built-in scenario, in both languages. */
const PAIRS = [];
for (const raw of catalogue()) {
    for (const lang of ['en', 'el']) {
        PAIRS.push({ scenario: normalized(raw), lang, where: `${raw.id} ${lang}`,
            divided: await printSet(raw, { lang, mechanism: 'ASYMMETRIC' }), shared: await printSet(raw, { lang, mechanism: 'SYMMETRIC' }) });
    }
}
const BM = loadBriefModel(repoPaths(repo));
const { deAR } = loadKitText(repoPaths(repo));
const evidence = (set, st) => ['front', 'back'].map((f) => sheetOf(set, 'evidence', st, f).html).join('');

test('the print generator takes a mechanism', () => {
    const body = code(HUB);
    assert.match(body, /async function generateCaseMats\(mechanism\)/);
    assert.match(body, /const symmetric = mechanism === 'SYMMETRIC';/);
});

test('the teacher chooses it explicitly, and the default is unchanged', () => {
    // NOT inferred from the selected class: Print Materials is a Content
    // Library subtab, so the selected class need not be the class being
    // printed for, and guessing would silently print the wrong set.
    assert.match(HUB, /<select id="print-mech-select"[^>]*>/);
    assert.match(HUB, /<option value="ASYMMETRIC" selected/);
    assert.match(HUB, /<option value="SYMMETRIC"/);
    assert.match(code(HUB), /mechSel && mechSel\.value === 'SYMMETRIC'\) \? 'SYMMETRIC' : 'ASYMMETRIC'/);
});

test('SYMMETRIC withholds nothing: every point of the scene is open to the whole team', () => {
    // One collapse, before every consumer of an item's roles (the case, the
    // checks, the teacher's key). Ungating in one and not another is how the
    // sheets would drift apart.
    assert.match(code(HUB), /if \(symmetric\) items\.forEach\(\(it\) => \{ it\.roles = null; \}\);/);
    let points = 0;
    for (const { scenario, divided, shared, where } of PAIRS) {
        scenario.locations.forEach((loc, i) => {
            const n = ((loc.content || {}).hotspots || []).filter(gated).length;
            const closed = (set) => blocks(sheetOf(set, 'case', i + 1).html, /<div class="cm-ev cm-ev-gated[^>]*>/g).length;
            assert.equal(closed(divided), n, `${where} station ${i + 1}: per role, the case says whose card holds each`);
            assert.equal(closed(shared), 0, `${where} station ${i + 1}: the same for all, none is closed`);
            points += n;
        });
        assert.ok(shared.every((s) => s.kind !== 'cards') && divided.every((s) => s.kind !== 'evidence'), `${where}: no role has a card of its own in the shared set`);
    }
    assert.ok(points > 100, 'points checked: ' + points);
});

test('who sees a clue is the AR arm\'s own rule, asked with the paper arm\'s condition', () => {
    const body = code(HUB);
    assert.match(body, /const armCondition = symmetric \? 'PAPER_SYMMETRIC' : 'PAPER_ASYMMETRIC';/);
    assert.match(body, /const sees = \(it, role\) => window\.ARHotspots\.isVisibleTo\(\{ roleVisibility: it\.roles \|\| \[\] \}, role, armCondition\);/);
    assert.match(body, /it\.judge/, 'and a clue without a judgement is asked by nobody');
});

test('the shared sheet carries every role\'s evidence and every role\'s job, each under its role\'s name', () => {
    // Symmetry removes the information asymmetry, not the roles: the AR team
    // brief lists every role's piece and every role's job, and so does the
    // sheet. Without the names the arm would lose its role structure as well.
    let pieces = 0, jobs = 0;
    for (const { scenario, lang, shared, divided, where } of PAIRS) {
        scenario.locations.forEach((loc, i) => {
            const html = evidence(shared, i + 1), at = `${where} station ${i + 1}`;
            for (const role of ROLES) {
                const name = ROLE_NAMES[role][lang === 'el' ? 1 : 0];
                const m = BM.forRole(loc, role, lang, { marker: 'all' });
                if (!BM.isEmpty(m)) {
                    const piece = blocks(html, new RegExp(`<div class="cm-sl-piece"[^>]*data-role="${role}"`, 'g')).map(textOf);
                    assert.equal(piece.length, 1, `${at}: ${role}'s piece, once`);
                    assert.ok(piece[0].includes(name) && (!m.keyDetail || piece[0].includes(deAR(textOf(m.keyDetail)))), `${at}: ${role}'s piece, named and whole`);
                    pieces++;
                }
                if (m.job) {
                    const row = textOf(html.slice(html.indexOf('<ul class="cm-sl-jobs">')));
                    assert.ok(row.includes(name) && m.jobSteps.every((step) => row.includes(deAR(textOf(step)))), `${at}: ${role}'s job, named and whole`);
                    // In the divided set it is on that role's card and on no other.
                    for (const r of ROLES) assert.equal(cardOf(divided, i + 1, r).text.includes(deAR(textOf(m.jobSteps[0]))), r === role, `${at}: ${role}'s job on the ${r}'s card`);
                    jobs++;
                }
            }
        });
    }
    assert.ok(pieces > 200 && jobs > 60, `pieces ${pieces}, jobs ${jobs}`);
});

test('the shared set does not print the divided set\'s instructions over it', () => {
    // "Your card holds what only you know", "share it aloud", "cut along the
    // dashed lines", printed over a sheet the whole team reads: the words
    // would contradict the paper in the students' hands. Each text that differs
    // has a twin, chosen where it is used.
    const body = code(HUB), words = labels();
    for (const [own, twin] of [['doDictate', 'symDictate'], ['q2', 'symQ2'], ['tGetsCards', 'symGetsSame'], ['tCut', 'symNoCut'], ['tWho', 'symWho']]) {
        assert.match(body, new RegExp("symmetric \\? [^\n]{0,60}'" + twin + "'\\)? : '" + own + "'"), own + ' has no shared twin at its use site');
        for (const { lang, shared, divided, where } of PAIRS) {
            const [a, b] = [shared, divided].map((set) => set.map((s) => s.text).join(' '));
            const [mine, other] = [textOf(words[twin][lang]), textOf(words[own][lang])];
            assert.ok(a.includes(mine) && !a.includes(other), `${where}: ${twin}`);
            assert.ok(b.includes(other) && !b.includes(mine), `${where}: ${own}`);
        }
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
    assert.match(HUB, /Set\s+Mechanism to “Shared \(symmetric\)” in Print Materials before you/,
        'the Help card names the control the teacher must set');
    // In Greek it names the control by its Greek name («Τι βλέπει κάθε μαθητής»,
    // option «Τα ίδια για όλους»), since the hub is in Greek too now.
    assert.match(I18N, /ορίστε «Τα ίδια για όλους» πριν τυπώσετε το σετ/, 'and says so in Greek');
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
