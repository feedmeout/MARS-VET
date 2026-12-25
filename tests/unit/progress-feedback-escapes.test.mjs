/**
 * The Feedback tab on the student progress page escapes what the teacher typed, and
 * prints no "undefined/16" for a mark-less grade.
 *
 * student-progress.html reads `gradingDecisions`, whose `grade` and `feedback` are free text
 * from the hub's two mvPrompt dialogs ('e.g., A, B, C or 85/100'; 'Feedback for the team
 * (optional)'). renderFeedback passes both, plus the scenario title (which falls back to the
 * raw scenarioId when the catalogue cannot resolve it), through escHtml before they reach
 * `container.innerHTML`: the hub escapes the same two strings when showing them to the
 * teacher, the analytics dashboard escapes teacherGrade, and since
 * `allow write: if isTeacher()` is collection-wide, any activated teacher's feedback would
 * otherwise run as markup in every rostered student's browser on the app's own origin. The
 * test lifts renderFeedback into node against a fake document: a feedback of
 * '<img src=x onerror="alert(1)">', a grade of '<b>A</b>' and a scenario id of 'x-01<i>'
 * must not come back verbatim. renderChapters' title, which falls back to the same raw id,
 * is escaped too.
 *
 * The grade badge is rendered only when a mark exists: nothing on the page sets `total` (the
 * /16 belongs to the removed rubric) and the hub accepts an empty grade string (it rejects
 * only null, the cancel value), which the page maps to letterGrade null, so a teacher who
 * saved feedback without a mark must not hand the student a badge reading "undefined/16".
 * The comment beside the grade mapping describes the badge the code prints.
 *
 * Unchanged: which grades are fetched (own team only, graded === true), the "last three,
 * newest first" ordering, the empty-state copy, and the escHtml helper itself. escHtml
 * contains regex literals with quotes, so it is not lifted here; the test supplies an
 * equivalent one.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readSource(resolve(repo, 'ar-app/student-progress.html'), 'utf8');

const ESC = "function escHtml(s){return String(s==null?'':s)"
    + ".replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')"
    + ".replace(/\"/g,'&quot;').replace(/'/g,'&#39;');}";

/** Run renderFeedback for real and return what it assigned to #feedback-list. */
function renderFeedback(grades) {
    const el = { innerHTML: '' };
    const body = fnOf(SRC, 'renderFeedback') + '\n' + fnOf(SRC, 'scenarioTitleForId') + '\n' + ESC
        + '\nreturn renderFeedback;';
    const fn = new Function('document', 'tProg', 'SCENARIOS_DATA', 'window', body);
    const render = fn({ getElementById: () => el }, (k, fallback) => fallback, undefined, {});
    render(grades);
    return el.innerHTML;
}

const PAYLOAD = '<img src=x onerror="alert(1)">';

test('case 1: teacher feedback text is escaped, not parsed as markup', () => {
    const html = renderFeedback([{ scenario: 'tourism-01', letterGrade: 'A', feedback: PAYLOAD, timestamp: 1 }]);
    assert.ok(!html.includes(PAYLOAD), 'the payload must not reach innerHTML verbatim');
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'), 'it is rendered as text');
});

test('case 2: the grade badge is escaped too', () => {
    const html = renderFeedback([{ scenario: 'tourism-01', letterGrade: '<b>A</b>', feedback: 'ok', timestamp: 1 }]);
    assert.ok(!html.includes('<b>A</b>'));
    assert.ok(html.includes('&lt;b&gt;A&lt;/b&gt;'));
});

test('case 3: an unresolved scenario id falls back to its ESCAPED form', () => {
    const html = renderFeedback([{ scenario: 'x-01<i>', letterGrade: 'A', feedback: 'ok', timestamp: 1 }]);
    assert.ok(!html.includes('x-01<i>'));
    assert.ok(html.includes('x-01&lt;i&gt;'));
});

test('case 4: a mark-less grade shows no badge — never "undefined/16"', () => {
    const html = renderFeedback([{ scenario: null, letterGrade: null, feedback: 'Well done.', timestamp: 1 }]);
    assert.ok(!html.includes('undefined'), 'the literal string "undefined" must not be rendered');
    assert.ok(!html.includes('/16'), 'the removed rubric total must not be rendered');
    assert.ok(!html.includes('feedback-grade'), 'no empty badge pill either');
    assert.ok(html.includes('"Well done."'), 'the feedback itself still renders');
});

test('case 5: a real mark still renders in the badge (control)', () => {
    const html = renderFeedback([{ scenario: 'tourism-01', letterGrade: '85/100', feedback: 'ok', timestamp: 1 }]);
    assert.match(html, /<span class="feedback-grade">85\/100<\/span>/);
});

test('case 6: renderFeedback no longer references the removed /16 total', () => {
    const body = fnOf(SRC, 'renderFeedback');
    assert.ok(!body.includes("g.total"), 'no `total` field exists on this page\'s grades');
    assert.ok(!body.includes("'/16'"), 'the /16 rubric was removed');
});

test('case 7: the Journey chapter title is escaped as well', () => {
    const body = fnOf(SRC, 'renderChapters');
    assert.match(body, /tChapterLabel\(idx, escHtml\(scenarioTitleForId\(ch\.scenario\)\)\)/,
        'the raw-id fallback must go through escHtml');
});

test('case 8: the grade mapping comment does not describe a /16 branch', () => {
    const at = SRC.indexOf("letterGrade: (g.grade === 0 || g.grade)");
    assert.notEqual(at, -1, 'the mapping moved');
    const above = SRC.slice(Math.max(0, at - 600), at);
    assert.ok(!above.includes("total + '/16'"),
        'the comment must not describe a branch the code does not have');
});

test('two marks of one story say which station each is for', () => {
    const html = renderFeedback([
        { scenario: 'tourism-01', locationIndex: 0, letterGrade: '70/100', feedback: '', timestamp: 1 },
        { scenario: 'tourism-01', locationIndex: 1, letterGrade: '46/100', feedback: '', timestamp: 2 },
    ]);
    assert.match(html, /Station 2<\/span>[\s\S]*46\/100[\s\S]*Station 1<\/span>[\s\S]*70\/100/);
    const whole = renderFeedback([{ scenario: 'tourism-01', letterGrade: 'A', feedback: 'ok', timestamp: 1 }]);
    assert.ok(!whole.includes('Station'), 'a mark for no station names none');
});

test('the line breaks a teacher typed in a comment are kept on the page', () => {
    const html = renderFeedback([{ scenario: 'x', letterGrade: 'A', feedback: 'Δείτε:\n1. ένα\n2. δύο', timestamp: 1 }]);
    assert.ok(html.includes('Δείτε:\n1. ένα\n2. δύο'));
    assert.match(/\.feedback-text \{([^}]*)\}/.exec(SRC)[1], /white-space:\s*pre-line/);
});
