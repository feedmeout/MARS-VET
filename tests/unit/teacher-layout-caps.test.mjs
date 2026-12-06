/**
 * The teacher panel is desktop-only in practice but was capped at
 *        1400px, so everything wider sat in a centred column with empty
 *        gutters. The tables suffered most: Team Progress and grading wrap
 *        columns that would fit given the room.
 *
 * The grading view crammed the submitted report into a 100px scroll
 *        box. "EXPLANATION FOR CUSTOMER..." and "WHY THIS MATTERS..." were
 *        unreachable without scrolling a window smaller than one section,
 *        while a teacher is trying to grade the work.
 *
 * Both are CSS/DOM findings, so the tests are structural assertions over the
 * markup rather than behavioural tests — stated plainly rather than dressed
 * up. What they protect is specific: that no height clamp returns to the
 * grading report, that the two grading views stay identical to each other,
 * that the auto-grade block and Grade button survive the rewrite, and that
 * raising the caps did not disturb the existing mobile breakpoints.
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
// Comments document the OLD clamp values verbatim, which would match the
// "is it gone?" checks below. Strip them: the question is what the markup
// does, not what the notes say it used to do.
const stripComments = (src) => src.replace(/<!--[\s\S]*?-->/g, '')
                                  .replace(/\/\*[\s\S]*?\*\//g, '');
const HUB_CODE = stripComments(HUB);
const LA = read('ar-app/analytics/teacher-dashboard.html');

// ------------------------------------------------- the LA dashboard container

test('the LA dashboard container is no longer pinned to 1400px', () => {
    const rule = LA.slice(LA.indexOf('.dashboard-container {'),
                          LA.indexOf('.dashboard-container {') + 200);
    assert.ok(rule.length > 20, 'the rule must still exist');
    assert.ok(!/max-width:\s*1400px/.test(rule),
        'the fixed cap must be gone');
    assert.match(rule, /max-width:\s*96vw/,
        'and replaced by one that tracks the viewport');
});

test('the hub tab content is not pinned either', () => {
    // The hub's wrapper has to be checked for a second cap —
    // raising only the LA dashboard would leave Grades boxed in.
    const rule = HUB.slice(HUB.indexOf('.tab-content {'),
                           HUB.indexOf('.tab-content {') + 220);
    assert.ok(!/max-width:\s*1400px/.test(rule), 'the second cap must be gone');
    assert.match(rule, /max-width:\s*96vw/);
});

test('below the old cap the layout is byte-for-byte as before', () => {
    // 96vw would make narrow screens NARROWER than they were (96% of the
    // viewport instead of 100%), which would be a regression on exactly the
    // devices that already worked.
    for (const [name, src] of [['hub', HUB], ['LA dashboard', LA]]) {
        assert.match(src, /@media \(max-width: 1400px\)/,
            `${name} must reset the cap below the old width`);
    }
    const hubReset = HUB.slice(HUB.indexOf('@media (max-width: 1400px)'),
                               HUB.indexOf('@media (max-width: 1400px)') + 160);
    assert.match(hubReset, /max-width:\s*100%/, 'reset to full width, not 96vw');
});

test('the existing mobile breakpoints are untouched', () => {
    // They are kept intact by design.
    assert.match(LA, /@media \(max-width: 1024px\) \{\s*\.grid-2, \.grid-3 \{ grid-template-columns: 1fr; \}/,
        'the 1024px stacking rule must be unchanged');
    assert.match(LA, /@media \(max-width: 640px\) \{\s*\.grid-4 \{ grid-template-columns: 1fr; \}/,
        'the 640px rule must be unchanged');
});

test('large screens get a multi-column rule that cannot fight the small ones', () => {
    // A min-width rule below the max-width ones would otherwise re-expand the
    // grid on a phone if the breakpoints were ever reordered.
    const big = LA.indexOf('@media (min-width: 1600px)');
    assert.notEqual(big, -1, 'the large-screen rule must exist');
    assert.ok(big > LA.indexOf('@media (max-width: 640px)'),
        'it must come after the mobile breakpoints so cascade order is safe');
});

test('the hub header stays aligned with the content below it', () => {
    // The header width was an INLINE style; an inline max-width beats any
    // media query, so the sub-1400 reset could never reach it and the header
    // would sit narrower than the content beneath.
    assert.match(HUB, /\.main-header-inner \{[^}]*max-width:\s*96vw/,
        'the header width must live in the stylesheet');
    const header = HUB.slice(HUB.indexOf('class="main-header-inner"'),
                             HUB.indexOf('class="main-header-inner"') + 200);
    assert.ok(!/max-width/.test(header),
        'and must not be re-pinned inline where a media query cannot reach it');
    assert.match(HUB, /\.tab-content, \.main-header-inner \{ max-width: 100%; \}/,
        'both must reset together below the old cap');
});

// ------------------------------------------------- the grading report clamp

test('the grading report has no height clamp', () => {
    // The finding: a 100px window onto a multi-section report.
    assert.match(HUB, /\.mc-grading-report \{/, 'the shared class must exist');
    const rule = HUB.slice(HUB.indexOf('.mc-grading-report {'),
                           HUB.indexOf('.mc-grading-report {') + 260);
    assert.ok(!/max-height/.test(rule), 'no max-height');
    assert.ok(!/overflow/.test(rule), 'and no overflow clamp');
});

test('the report keeps its own line breaks', () => {
    // The ungraded view lacked white-space: pre-wrap that the graded view
    // had, so its sections ran together even inside the sliver that showed.
    const rule = HUB.slice(HUB.indexOf('.mc-grading-report {'),
                           HUB.indexOf('.mc-grading-report {') + 260);
    assert.match(rule, /white-space:\s*pre-wrap/);
});

test('both grading views render the report identically', () => {
    // They are the same report. Two inline styles had already drifted apart
    // (100px vs 160px, pre-wrap on one only) — one class prevented a third.
    //
    // The guarantee got STRONGER when the answer-key mirror landed: the report
    // is no longer written into each card's template, it is emitted once by
    // mcRenderAnswerMirror() and both cards call that. So the class now appears
    // ONCE — in the single builder — and the invariant is checked as "one
    // renderer, two callers" rather than "two copies that happen to match".
    const uses = (HUB.match(/class="mc-grading-report"/g) || []).length;
    assert.equal(uses, 1, 'the report must be emitted from exactly one place');
    const at = HUB.indexOf('function mcRenderAnswerMirror');
    assert.notEqual(at, -1, 'the shared report builder is gone');
    const end = HUB.indexOf('\n        }', at);
    assert.ok(HUB.slice(at, end).includes('class="mc-grading-report"'),
        'the one occurrence must be inside the shared builder, not a card');
    assert.equal((HUB.match(/\$\{mcRenderAnswerMirror\(/g) || []).length, 2,
        'the graded and ungraded cards must both call it');
    assert.ok(!/max-height:\s*100px;\s*overflow-y:\s*auto/.test(HUB_CODE),
        'the old ungraded clamp must be gone');
    assert.ok(!/max-height:\s*160px;\s*overflow-y:\s*auto/.test(HUB_CODE),
        'and the old graded clamp too');
});

test('the auto-grade suggestion and Grade button survive', () => {
    // Both have to stay. Removing a container is exactly the
    // kind of edit that takes a sibling with it.
    assert.equal((HUB.match(/\$\{autoGradeBlockOf\(g\)\}/g) || []).length, 2,
        'the auto-grade block must remain in both views');
    assert.match(HUB, /onclick="gradeTeamReport\('\$\{g\.gid\}'\)"/,
        'the Grade team report button must remain');
    assert.match(HUB, /hub\.mc\.grading\.gradeTeamBtn/,
        'with its translated label');
});

test('a long report is not truncated in the markup itself', () => {
    // Guard against "fixing" the clamp by trimming the text instead — the
    // completion summary does exactly that elsewhere (substring(0, 200)),
    // and the grading view must not.
    const region = HUB.slice(HUB.indexOf('mc-grading-report'),
                             HUB.indexOf('mc-grading-report') + 400);
    assert.ok(!/substring\(/.test(region), 'the report body must not be sliced');
});

test('the Teams tab shows the class\'s teams before the students to place', () => {
    // Under a roster of twenty rows the team cards began some 2,200px down
    // the page (user test, 3 Dec 2026).
    const pane = HUB_CODE.slice(HUB_CODE.indexOf('<div id="mc-sub-teams"'), HUB_CODE.indexOf('<div id="mc-sub-session"'));
    const teams = pane.indexOf('<div id="mc-teams-container">');
    const roster = pane.indexOf('<div id="mc-student-roster-container"></div>');
    assert.ok(teams > 0 && roster > 0, 'both containers are in the Teams pane');
    assert.ok(teams < roster, 'the teams come first');
});
