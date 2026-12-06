/**
 * Two ways the Grading tab lied to the teacher, and one way it lost
 * their work.
 *
 * 7. THE PAPER GRID DISCARDED UNSAVED GRADES ON ANY RE-RENDER.
 *    For a PAPER class the Grading tab IS the grading surface, and the only
 *    writer is the explicit Save button. mcRenderPaperProgress reset _ppDoc and
 *    _ppDirty and re-read Firestore every time it ran — and it runs on a
 *    sub-tab switch, on re-clicking the already-active Grading tab
 *    (mcV2ShowTab calls mcSwitchSubtab unconditionally), and on a hub language
 *    toggle. Tick twelve attendances, type twelve writing grades off the marked
 *    papers, click Teams to check an absence: all gone, no prompt, no error,
 *    status line blank. Those grades are the PAPER arm's only per-student
 *    outcome measure (data-export's paperProgressToCSV emits writing_grade
 *    straight from weeks[wk][id].grade).
 *
 *    The sibling paths in the same pane were already hardened against exactly
 *    the loss — mcPpRefreshRoster and the week <select> both call mcPpCollect()
 *    first. Only the outer re-entry had no guard.
 *
 * 8. THE FREE-PROSE WEEKS WERE GRADED AGAINST A TEMPLATE NOBODY SAW.
 *    Scaffolding is week-based: weeks 1-3 HIGH (fill-in template), weeks 4-6
 *    LOW (a plain textarea). buildMirror read scaffolding.high unconditionally,
 *    and reconstructBlanks is fail-closed, so on weeks 4-6 every factual row
 *    came back "?" above a note blaming a "template mismatch". The teacher saw
 *    12-25 unanswered blanks beside a report that fully satisfied the week's
 *    task, and the false explanation actively discouraged questioning it.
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
const I18N = read('ar-app/js/hub-i18n.js');
const CFG = read('ar-app/js/research-config.js');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

// ---------------------------------------------------------------------------
// Unsaved paper grades.
// ---------------------------------------------------------------------------

test('a re-render does not re-read Firestore over unsaved grades', () => {
    const body = code(HUB);
    assert.match(body, /const _ppSameClass = !!_ppDoc && _ppDoc\.classId === specId;/);
    assert.match(body, /const _ppKeepEdits = _ppSameClass && _ppDirty && _ppDirty\.size > 0;/);
    // The guard must come BEFORE the reset and the get(), or it protects nothing.
    const guard = body.indexOf('const _ppKeepEdits');
    const reset = body.indexOf("_ppDoc = { classId: specId, className: className, students: [], weeks: {} };");
    const load = body.indexOf("db.collection('paperProgress').doc(ownedId).get()");
    assert.ok(guard > 0 && reset > guard && load > guard);
});

test('it repaints rather than bailing out', () => {
    // The language-change listener is a real caller. Returning early with the
    // live grid on screen would keep the values but leave the title, week
    // select, column headers and Save button in the old language — and
    // re-translating is the entire reason that listener exists.
    const body = code(HUB);
    const at = body.indexOf('if (_ppKeepEdits) {');
    assert.ok(at > 0);
    const region = body.slice(at, at + 320);
    assert.match(region, /mcPpCollect\(\);/, 'the visible week is folded back in first');
    assert.match(region, /_ppDoc\.className = className;/);
    assert.match(region, /mcPpPaint\(pane, esc\);/);
    assert.match(region, /return;/);
});

test('both paths render through the same function', () => {
    // A second render path is how the guarded and unguarded views drift apart.
    const body = code(HUB);
    assert.match(body, /function mcPpPaint\(pane, esc\) \{/);
    assert.equal((body.match(/mcPpPaint\(pane, esc\)/g) || []).length, 3,
        'defined once, called from the guard and from the load path');
});

test('the guard only fires for the SAME class with real edits', () => {
    // Switching class must still reload — the doc is per-class — and a clean
    // grid must still pick up a colleague's concurrent save.
    const body = code(HUB);
    assert.match(body, /_ppDoc\.classId === specId/, 'same class only');
    assert.match(body, /_ppDirty\.size > 0/, 'unsaved edits only');
});

test('the sibling guards this one was missing are still there', () => {
    // mcPpRefreshRoster and the week select were hardened against the same
    // loss. If either regresses, the outer guard alone will not save the data.
    const body = code(HUB);
    assert.match(body, /mcPpCollect\(\);\s*\n\s*_ppWeek = e\.target\.value;/);
    const refresh = body.indexOf('window.mcPpRefreshRoster = async function ()');
    assert.ok(refresh > 0, 'the refresh handler is still there');
    assert.match(body.slice(refresh, refresh + 400), /mcPpCollect\(\)/);
    // And Save collects too, or the last thing typed never reaches Firestore.
    const save = body.indexOf('window.mcPpSave = async function ()');
    assert.ok(save > 0);
    assert.match(body.slice(save, save + 300), /mcPpCollect\(\)/);
});

// ---------------------------------------------------------------------------
// The answer key on free-prose weeks.
// ---------------------------------------------------------------------------

test('no HIGH answer key is shown for a LOW-scaffolding week', () => {
    // The fix moved the decision from the week to the report, and the test
    // moved with it. The behaviour the fix established is unchanged — a LOW week
    // whose team wrote free prose still gets the honest note instead of a wall
    // of "?" rows — but the week is no longer what decides it.
    //
    // It could not be: a teacher scaffolding bump puts a struggling team back
    // on the HIGH template in weeks 4-6, and those teams do fill in blanks.
    // Refusing on the week told the teacher who made that intervention that
    // the team "wrote free prose, with no template and no blanks to fill",
    // beside a report full of them. buildMirror's `aligned` answers the real
    // question — could the report be reconstructed against the template —
    // so the mirror is built either way and dropped only when a LOW week
    // genuinely did not use it. See grading-mirror-bumped.test.mjs, which
    // measures both cases against the shipped catalogue.
    const body = code(HUB);
    assert.match(body, /if \(location && window\.AnswerKey\) \{/);
    assert.match(body, /if \(mirror && !mirror\.aligned && weekLevel === 'LOW'\) mirror = null;/);
    assert.match(body, /weekLevel = String\(ResearchConfig\.getScaffoldingLevel\(scenario\.week\)\)\.toUpperCase\(\);/);
});

test('weekLevel is hoisted out of the try that computes it', () => {
    // The note that reads it is outside that block. A ReferenceError there is
    // thrown inside the .map() and caught by the outer handler, so the teacher
    // would get "Submissions could not be loaded" instead of a grading list —
    // a worse bug than the one being fixed.
    const body = code(HUB);
    const declAt = body.indexOf('let weekLevel = null;');
    const tryAt = body.indexOf('const scenario = (typeof sbFindScenario');
    assert.ok(declAt > 0 && tryAt > declAt, 'declared before the try body');
    const useAt = body.indexOf("weekLevel === 'LOW'", tryAt);
    assert.ok(useAt > tryAt, 'and read after it');
});

test('the LOW week says what is true instead of blaming a mismatch', () => {
    const body = code(HUB);
    assert.match(body, /hub\.mc\.grading\.mirrorLowScaffold/);
    // The old "no authored answer key" line survives for the case it really
    // describes — a scenario that has no key at all.
    assert.match(body, /hub\.mc\.grading\.mirrorNoKey/);
});

test('the new note is bilingual', () => {
    const at = I18N.indexOf("'hub.mc.grading.mirrorLowScaffold'");
    assert.ok(at > 0, 'registered');
    const entry = I18N.slice(at, at + 900);
    assert.match(entry, /en: '[^']+'/);
    assert.match(entry, /el: '[^']*[Ͱ-Ͽ][^']*'/);
    // Plain words since 2 Dec 2026 (decision 15): "writing help", not "scaffolding".
    assert.match(entry, /week runs with light writing help/);
});

test('the week->level rule this depends on is unchanged', () => {
    // If the boundary moves, the suppression must move with it. Pin the source
    // of truth rather than duplicating the number.
    assert.match(code(CFG), /return weekNumber <= 3 \? 'HIGH' : 'LOW';/);
});

test('the mismatch note is still available for a real mismatch', () => {
    // A HIGH week whose report genuinely does not line up is a different case
    // and must keep its explanation.
    assert.match(code(HUB), /hub\.mc\.grading\.mirrorUnaligned/);
});
