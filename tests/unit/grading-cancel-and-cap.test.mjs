/**
 * Two ways the grading surface was quietly wrong.
 *
 * ── Cancelling the feedback prompt still committed the grade ──────────
 *
 * gradeTeamReport asks twice. The FIRST prompt checks for cancel:
 *
 *     const grade = await mvPrompt(…);
 *     if (grade === null) return;              // Cancelled
 *
 * The second did not, so `feedback: null || ''` sailed straight into the
 * batch. The teacher pressed Cancel and the grade was written anyway — across
 * every contributor in the team report, since the commit fans out.
 *
 * WHAT MADE IT EASY TO MISS: feedback is OPTIONAL, so an empty string is a
 * legitimate answer and `null` looked like one. Cancel is unambiguous all the
 * same — the OK button on that dialog is literally labelled "Save grade", so
 * the other one means do not save.
 *
 * ── The graded list was capped at ten, silently ───────────────────────
 *
 *     gradedEl.innerHTML = graded.slice(0, 10).map(…)
 *
 * No count, no pagination, nothing on screen to say more existed. A class of
 * eight teams over six weeks has ~48 graded reports; the teacher saw ten and
 * had no way to know. Truncated data on a grading surface is the same class as
 * an earlier fix's silent save — the screen looked complete and was not.
 *
 * The cap STAYS by default: every entry carries the full report text, and
 * rendering all of it unasked is its own problem. What changed is that it is
 * now visible and reversible.
 *
 * BEHAVIOURAL where it can be: the real cancel guard and the real slice/count
 * logic are lifted and run.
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
const HUB_I18N = read('ar-app/js/hub-i18n.js');

/** The grading function's source, brace-matched. */
function gradeFn() {
    const at = HUB.indexOf('async function gradeTeamReport(gid) {');
    assert.notEqual(at, -1, 'gradeTeamReport not found — renamed?');
    let depth = 0, i = HUB.indexOf('{', at);
    for (; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') { depth--; if (depth === 0) break; }
    }
    return HUB.slice(at, i + 1);
}

/**
 * The real two-prompt cancel sequence, run.
 *
 * mvPrompt is stubbed to return the queued answers; the assertion is whether
 * a batch commit is reached.
 */
async function gradeRun(answers) {
    const src = gradeFn();
    // Everything up to the try — the prompts and their guards, which is what
    // the finding is about. Running the commit would need the whole Firestore batch.
    const upToTry = src.slice(0, src.indexOf('\n            try {'));
    const calls = [];
    const fn = new Function('mvPrompt', 'hubT', 'window', 'group_', 'calls',
        upToTry.replace('async function gradeTeamReport(gid) {', 'return (async function (gid) {')
            .replace("const group = (window._mcGradingGroups || {})[gid];", 'const group = group_;')
        + '\n calls.push("REACHED_COMMIT"); });')(
        () => Promise.resolve(answers.shift()),
        (k, d) => d,
        {},
        { teamName: 'Alpha', eventIds: ['e1', 'e2'], suggested: '80' },
        calls);
    await fn('g1');
    return calls;
}

// ---------------------------------------------------------------------------
// Cancel means cancel.
// ---------------------------------------------------------------------------

test('Cancel on the grade-and-feedback dialog commits nothing', async () => {
    // The finding. A cancelled feedback prompt fell through and wrote the grade;
    // grade and feedback are one dialog now, with one Cancel.
    assert.deepEqual(await gradeRun([null]), []);
});

test('Cancel after a refused grade still commits nothing', async () => {
    // The dialog asks again when the grade is not on the scale (R18).
    assert.deepEqual(await gradeRun([{ value: 'banana', note: 'Nice.' }, null]), []);
});

test('EMPTY feedback is a real answer and still saves', async () => {
    // The distinction the bug hid behind: feedback is optional, so '' is a
    // legitimate value. Rejecting it would replace one bug with another.
    assert.deepEqual(await gradeRun([{ value: '85/100', note: '' }]), ['REACHED_COMMIT']);
});

test('feedback text saves, obviously', async () => {
    assert.deepEqual(await gradeRun([{ value: '85/100', note: 'Good use of evidence.' }]), ['REACHED_COMMIT']);
});

test('the guard checks null EXPLICITLY, not falsiness', async () => {
    // `if (!answer) return` would read like a cancel test and is one; but the
    // feedback inside the answer is optional, and the old bug was exactly an
    // empty string mistaken for a cancel. Pin the explicit form.
    const src = gradeFn();
    assert.match(src, /if \(answer === null\) return;/);
    assert.ok(!/if \(!feedback\) return/.test(src),
        'an empty string must not be treated as a cancel');
});

test('one dialog asks for grade and feedback, and guards before the commit', async () => {
    const src = gradeFn();
    // Two pop-ups in a row over the report were the R18 finding.
    assert.equal(src.split('mvPrompt(').length - 1, 1, 'one dialog, not two');
    assert.match(src, /note: \{ label: hubT\('hub\.mc\.grading\.enterFeedback'/);
    const iCancel = src.indexOf('if (answer === null) return;');
    const iTry = src.indexOf('try {');
    assert.ok(iCancel !== -1 && iTry !== -1);
    assert.ok(iCancel < iTry, 'nothing may be written before the answer is in');
});

test('the OK button really is labelled "Save grade"', async () => {
    // The reason Cancel unambiguously means do-not-save. If that label ever
    // changed to "Next", the row would need re-reading.
    assert.match(gradeFn(), /okText: hubT\('hub\.mc\.grading\.saveGrade', 'Save grade'\)/);
});

// ---------------------------------------------------------------------------
// The cap is visible and reversible.
// ---------------------------------------------------------------------------

/** The real paging decision, lifted. */
function paging(total, showAll) {
    const at = HUB.indexOf('const GRADED_PAGE = 10;');
    assert.notEqual(at, -1, 'the paging block moved — re-verify this row');
    const end = HUB.indexOf('gradedEl.innerHTML = countLine', at);
    const src = HUB.slice(at, end);
    return new Function('graded', 'window', 'hubT',
        src + '\nreturn { shown: shown.length, countLine };')(
        Array.from({ length: total }, (_, i) => ({ gid: 'g' + i })),
        { _mcGradedShowAll: showAll },
        (k, d) => d);
}

test('ten or fewer shows them all, with a plain count', () => {
    const r = paging(7, false);
    assert.equal(r.shown, 7);
    assert.match(r.countLine, /\{n\} graded reports\.|7 graded reports\./);
    assert.ok(!/Show all/.test(r.countLine), 'no toggle when there is nothing hidden');
});

test('more than ten says how many are hidden', () => {
    // The finding: the list used to render ten with no count at all.
    const r = paging(48, false);
    assert.equal(r.shown, 10);
    assert.match(r.countLine, /most recent/);
    assert.match(r.countLine, /Show all/);
});

test('"show all" really shows all', () => {
    const r = paging(48, true);
    assert.equal(r.shown, 48);
    assert.match(r.countLine, /Showing all/);
    assert.match(r.countLine, /Show fewer/, 'and can be collapsed again');
});

test('exactly ten is not "truncated"', () => {
    // Off-by-one on the boundary would show a "Show all" that reveals nothing.
    const r = paging(10, false);
    assert.equal(r.shown, 10);
    assert.ok(!/Show all/.test(r.countLine));
});

test('eleven is', () => {
    const r = paging(11, false);
    assert.equal(r.shown, 10);
    assert.match(r.countLine, /Show all/);
});

test('the toggle re-renders through the NORMAL loader', () => {
    // One render path. A second would let the count and the rows drift apart,
    // which is the bug in a new place.
    const at = HUB.indexOf('function mcToggleGradedShowAll()');
    assert.notEqual(at, -1);
    const body = HUB.slice(at, HUB.indexOf('\n        }', at));
    assert.match(body, /window\._mcGradedShowAll = !window\._mcGradedShowAll;/);
    assert.match(body, /mcLoadPendingSubmissions\(\);/);
});

test('the raw slice(0, 10) no longer feeds the list', () => {
    // Anchored on the ASSIGNMENT, not the bare fragment: the fix's own comment
    // quotes `graded.slice(0, 10)` to say what it replaced, and a fragment
    // scan would flag that comment as the bug.
    assert.ok(!/gradedEl\.innerHTML = graded\.slice\(0, 10\)/.test(HUB),
        'the silent cap must not feed the rendered list');
    assert.match(HUB, /const shown = showAll \? graded : graded\.slice\(0, GRADED_PAGE\);/,
        'and the paged slice must be what does');
});

// ---------------------------------------------------------------------------
// Strings.
// ---------------------------------------------------------------------------

test('every new label exists in EN and EL', () => {
    for (const key of ['hub.mc.grading.showingCount', 'hub.mc.grading.showingSome',
                       'hub.mc.grading.showingAll', 'hub.mc.grading.showAll',
                       'hub.mc.grading.showFewer']) {
        const at = HUB_I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, key + ' is not defined');
        const entry = HUB_I18N.slice(at, at + 400);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek');
    }
});

test('the placeholders survive translation', () => {
    // A Greek string that dropped {n} would render the sentence with a hole in
    // it — worse than the English it replaced.
    const greek = (key) => {
        const at = HUB_I18N.indexOf(`'${key}':`);
        const m = HUB_I18N.slice(at, at + 400).match(/el: '((?:\\.|[^'\\])*)'/);
        assert.ok(m, key);
        return m[1];
    };
    assert.match(greek('hub.mc.grading.showingCount'), /\{n\}/);
    assert.match(greek('hub.mc.grading.showingAll'), /\{n\}/);
    const some = greek('hub.mc.grading.showingSome');
    assert.match(some, /\{n\}/);
    assert.match(some, /\{shown\}/);
});
