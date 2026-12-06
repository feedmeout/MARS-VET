/**
 * Two rows against one collection,
 * and the second one is why the first could only ever be half a fix.
 *
 * ── The graded report that came back as ungraded ───────────────────────────────────────────────────────────────────
 * A report the teacher had already graded in the hub came back in the
 * analytics "Grades & Submissions" tab with a "Grade" button, as if untouched:
 *
 *     if (dec && dec.rubric) s.grade = dec.rubric;
 *
 * The overlay applied a grading decision ONLY when it carried a `rubric`, and
 * the hub's team-grading tool does not write one — gradeTeamReport stores
 * { graded, grade, feedback, team, gradedAt, gradedBy }. So it silently
 * no-opped, and the comment above it claiming "both grading surfaces join up"
 * was false in the hub -> analytics direction.
 *
 * THE TRAP, which still governs the code today. The audit's suggested fix was
 * `s.grade = dec.rubric || dec.grade`. Applied verbatim that is worse than the
 * bug: the Grade column rendered `Number(s.grade.total) || 0}/16`, and a hub
 * grade is a STRING ("85", "85/100", "B"). `Number("85".total)` is NaN,
 * `NaN || 0` is 0 — so every hub-graded report would have shown a confident
 * **0/16**.
 *
 * ── One writer ────────────────────────────────────────────────────────────
 * the fix corrected the direction it could and left the cause: TWO surfaces writing
 * the same field of the same document with incompatible values. The hub grades
 * the whole team report at once and fans one free-text grade across every
 * contributor; the rubric modal wrote a letter ('A+') to ONE contributor's
 * doc. So a rubric grade left the hub showing the team as **pending** (the hub
 * needs every contributor graded), and on an already-graded team it silently
 * replaced one contributor's copy — which the gradebook export then reported
 * as a conflict.
 *
 * There is one grading path now: the hub's. The rubric modal writes nothing,
 * and the dashboard's submission view is read-only.
 *
 * The first row's warning banner is kept — as the grade, not as a warning. Its reasoning
 * (the two shapes must never share a field) is what removed the second writer;
 * only its conclusion, that both surfaces stay and one warns, is superseded.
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
const TD = read('ar-app/analytics/teacher-dashboard.html');
const HUB = read('ar-app/hub.html');

// Code only — the fix quotes the broken line and the naive fix to explain them.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real overlay loop, lifted from the page. */
const applyDecision = (() => {
    const start = TD.indexOf('submissions.forEach(s => {\n                        const dec =');
    assert.notEqual(start, -1, 'the overlay must still exist');
    const end = TD.indexOf('});', TD.indexOf('if (dec.gradedBy)', start));
    assert.notEqual(end, -1);
    const body = TD.slice(start, end + 3);
    assert.ok(body.length > 200, 'the extracted overlay must not be truncated');
    // eslint-disable-next-line no-new-func
    const run = new Function('submissions', 'byId', 'String', body);
    return (submission, decision) => {
        const s = { ...submission };
        run([s], { [s.docId || s.eventId]: decision }, String);
        return s;
    };
})();

const sub = (over = {}) => ({
    sessionId: 'sess_1', eventId: 'ev_1', docId: 'ev_1',
    teamName: 'Team Alpha', role: 'recorder', scenarioId: 'week-1',
    timestamp: '2026-03-01T10:00:00.000Z', content: 'text', wordCount: 150,
    ...over,
});

/** Exactly what hub.html gradeTeamReport writes — the only writer left. */
const HUB_DECISION = {
    graded: true, grade: '85', feedback: 'Good work',
    team: 'Team Alpha', gradedBy: 'teacher@school.gr',
};

/** What the analytics rubric modal used to write. Nothing produces the shape now. */
const LEGACY_RUBRIC_DECISION = {
    graded: true, grade: 'A', feedback: '',
    rubric: { total: 14, completeness: 4, language: 4, accuracy: 3, collaboration: 3, letterGrade: 'A' },
    teamName: 'Team Alpha', gradedBy: 'teacher@school.gr',
};

// ---------------------------------------------------------------------------
// The overlay reads what the hub writes.
// ---------------------------------------------------------------------------

test('a hub team-grade surfaces in the analytics tab', () => {
    // The finding.
    const s = applyDecision(sub(), HUB_DECISION);
    assert.equal(s.teacherGrade, '85');
    assert.equal(s.gradedBy, 'teacher@school.gr');
});

test('the OLD guard skipped it entirely — demonstrated', () => {
    const s = sub();
    const dec = HUB_DECISION;
    if (dec && dec.rubric) s.grade = dec.rubric;
    assert.equal(s.grade, undefined, 'no rubric, so the overlay did nothing at all');
});

test('the hub really does write no rubric — the premise', () => {
    // If gradeTeamReport ever starts writing one, the row's reasoning
    // changes and it is worth re-reading.
    const at = HUB.indexOf("batch.set(db.collection('gradingDecisions').doc(eid), {");
    assert.notEqual(at, -1, 'the hub team-grade write must still exist');
    const body = HUB.slice(at, at + 400);
    assert.match(body, /grade: grade,/);
    assert.match(body, /team: group\.teamName \|\| null,/);
    assert.ok(!/rubric/.test(body), 'and still carries no rubric field');
});

test('the naive fix would have rendered a hub grade as 0/16 — the trap', () => {
    // Why the two shapes were never merged into one field, and ultimately why
    // one of them was removed rather than reconciled.
    const mergedHub = undefined || HUB_DECISION.grade;
    assert.equal(Number(mergedHub.total) || 0, 0,
        'a string has no .total — every hub-graded report would read 0/16');
});

test('a decision with no grade string changes nothing', () => {
    const s = applyDecision(sub(), { graded: true, feedback: 'note only' });
    assert.equal(s.teacherGrade, undefined);
});

test('no decision at all leaves the submission untouched', () => {
    const s = applyDecision(sub(), null);
    assert.equal(s.teacherGrade, undefined);
});

// ---------------------------------------------------------------------------
// One writer, one shape, one column.
// ---------------------------------------------------------------------------

test('the analytics page writes no grading decision at all', () => {
    // The whole row. Two surfaces writing incompatible values into the same
    // field of the same document was the defect; the row is its removal.
    const body = code(TD);
    assert.ok(!/collection\('gradingDecisions'\)[\s\S]{0,200}?\.set\(/.test(body),
        'no write to gradingDecisions may remain on this page');
    assert.ok(/collection\('gradingDecisions'\)/.test(body),
        'it must still READ them — the overlay and the gradebook export both do');
    for (const gone of ['function saveGrade(', 'function updateTotalScore(',
                        'marsvet_grades', "getElementById('rubric-completeness')"]) {
        assert.ok(!body.includes(gone), `${gone} must be gone with the write`);
    }
});

test('a legacy rubric decision is still shown, as text', () => {
    // Nothing writes one now, but a decision an earlier build left behind is
    // still a grade a teacher entered. It carries its letter in `grade`, so it
    // surfaces through the one remaining branch instead of vanishing.
    const s = applyDecision(sub(), LEGACY_RUBRIC_DECISION);
    assert.equal(s.teacherGrade, 'A');
    assert.equal(s.grade, undefined, 'and the rubric object is not read back');
});

test('the Grade column has one shape and no /16 coercion', () => {
    const body = code(TD);
    assert.ok(!/Number\(s\.grade\.total\)/.test(body),
        'the rubric rendering must be gone, not merely unreachable');
    assert.match(body, /escapeHtml\(s\.teacherGrade\)/,
        'escaped — it is teacher-entered free text');
    assert.match(body, /tdT\('td\.sub\.fromHub'\)/,
        'and labelled, so its origin is stated on a page that cannot enter one');
});

test('the action is View, never Grade or Edit', () => {
    const body = code(TD);
    assert.match(body, /onclick="openSubmissionModal\(\$\{i\}\)"/);
    assert.match(body, /tdT\('td\.sub\.view'\)/);
    assert.ok(!/tdT\('td\.sub\.edit'\)/.test(body) && !/tdT\('td\.sub\.grade'\)/.test(body),
        'a read-only view must not offer to grade');
});

test('the modal is read-only — no rubric, no feedback, no save', () => {
    for (const gone of ['id="rubric-completeness"', 'id="rubric-language"',
                        'id="rubric-accuracy"', 'id="rubric-collaboration"',
                        'id="teacher-feedback"', 'id="story-impact"',
                        'id="total-score"', 'id="letter-grade"',
                        'onclick="saveGrade()"']) {
        assert.ok(!TD.includes(gone), `${gone} must be gone from the modal`);
    }
    assert.match(TD, /data-i18n="td\.modal\.gradeInHub"/,
        'and it must say where grading happens instead');
});

test('nothing still calls the removed grading entry points', () => {
    // A stale onclick parses fine and throws only in front of a teacher.
    for (const gone of ['openGradingModal', 'closeGradingModal', 'saveGrade', 'updateTotalScore']) {
        assert.ok(!TD.includes(gone), `${gone} must have no remaining reference`);
    }
    // And the replacements are defined AND wired.
    for (const call of ['openSubmissionModal', 'closeSubmissionModal']) {
        assert.ok(TD.includes(`function ${call}(`), `${call} must be defined`);
        assert.ok(TD.includes(`${call}(`), `${call} must be called`);
    }
});

// ---------------------------------------------------------------------------
// The banner the fix added survives as the grade.
// ---------------------------------------------------------------------------

test('the modal shows the team grade, and hides the banner without one', () => {
    const body = code(TD);
    const at = body.indexOf('function openSubmissionModal(index) {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, at + 2000);
    assert.match(fn, /if \(submission\.teacherGrade\) \{/);
    assert.match(fn, /gradeBanner\.style\.display = '';/);
    assert.match(fn, /gradeBanner\.style\.display = 'none';/, 'and hides again for an ungraded one');
    assert.match(fn, /grade-team-grade-value'\)\.textContent = submission\.teacherGrade/,
        'textContent — the grade and the grader email are user-supplied');
});

test('the banner markup exists and starts hidden', () => {
    assert.match(TD, /id="grade-team-grade" style="display: none;/);
    assert.match(TD, /data-i18n="td\.modal\.teamGrade"/);
    // It is no longer a warning about overwriting, because nothing overwrites.
    assert.ok(!TD.includes('td.modal.alreadyGraded'),
        'the warning key must go with the behaviour it described');
});

test('every string on this path exists in English AND Greek', () => {
    for (const key of ['td.sub.fromHub', 'td.sub.view', 'td.modal.gradedBy',
                       'td.modal.teamGrade', 'td.modal.gradeInHub',
                       'td.modal.viewSubmission', 'td.btn.close']) {
        const hits = [...TD.matchAll(
            new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*(?:'([^']*)'|"([^"]*)")`, 'g'))];
        assert.equal(hits.length, 2, `${key} must be defined in both dictionaries`);
        const value = (h) => h[1] !== undefined ? h[1] : h[2];
        assert.ok(/[Ͱ-Ͽ]/.test(value(hits[1])), `${key} needs real Greek, got: ${value(hits[1])}`);
        assert.ok(!/[Ͱ-Ͽ]/.test(value(hits[0])), `${key}'s English entry must be English`);
    }
});

test('the strings the rubric needed are gone from both dictionaries', () => {
    // An orphaned key is a translator's invitation to restore the feature.
    for (const key of ['td.btn.saveAssessment', 'td.modal.rubric', 'td.rubric.completeness',
                       'td.rubric.comp.4', 'td.modal.totalScore', 'td.modal.letterGrade',
                       'td.modal.teacherFeedback', 'td.modal.storyImpact',
                       'td.alert.assessmentSynced', 'td.alert.assessmentLocalOnly',
                       'td.sub.edit', 'td.sub.grade', 'td.modal.gradeSubmission']) {
        assert.ok(!TD.includes(`'${key}'`), `${key} must be removed from TD_I18N`);
    }
});
