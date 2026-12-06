/**
 * Three panels that rendered nothing and meant something.
 *
 * All three are one defect wearing three costumes: a surface that FAILED looked
 * exactly like a surface that had nothing to show. In a classroom tool that is
 * the worst available confusion, because the two states call for opposite
 * actions — "carry on" versus "something is broken, go and look".
 *
 * ── The attention-rail finding is the dangerous one ────────────────────────────────
 *
 * The teacher's attention rail loads its signal definitions from
 * attention-spec.json. When that fetch failed the code ran the two lines
 * below, and the comment is the finding:
 *
 *     console.warn('[AttentionQueue] spec failed to load — panel will stay empty');
 *     return;
 *
 * The panel's entire job is to surface students who need the teacher. A blank
 * one says "nobody needs you" — and it said that silently, with the only trace
 * a console warning no teacher will ever see, while the thing that decides who
 * needs help had never started.
 *
 * ── An error dressed as a calm empty state ───────────────────────────
 *
 * _renderEmpty was used for BOTH "no standings published yet" (expected,
 * nothing to do) and "Failed to load standings" (broken, retry). Identical
 * markup, opposite meanings. It also dropped the icon and CTA every other
 * empty state in the app carries, so even the calm case looked like a
 * rendering glitch.
 *
 * ── Chart.js draws a grey circle for all-zero data ───────────────────
 *
 * The Role Distribution donut with every count at zero is a ring with no
 * labels and no explanation. It reads as a broken chart, not as "no roles
 * recorded yet".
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

const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const AQ_CSS = read('ar-app/teacher-dashboard/attention.css');
const LB = read('ar-app/js/leaderboard-ui.js');
const APP_CSS = read('ar-app/app-styles.css');
const TD = read('ar-app/analytics/teacher-dashboard.html');

// ---------------------------------------------------------------------------
// The attention rail admits when it is not watching.
// ---------------------------------------------------------------------------

test('a failed spec load no longer leaves the panel blank', () => {
    // The finding, in the source's own words.
    assert.ok(!/panel will stay empty'\);\s*\n\s*return;/.test(AQ),
        'the rail must not silently render nothing');
    const at = AQ.indexOf('loadSpec().then(function (spec) {');
    assert.notEqual(at, -1);
    const body = AQ.slice(at, at + 1200);
    assert.match(body, /renderSpecFailure\(\);/);
});

/** The real failure renderer, run. */
function specFailure(lang) {
    const at = AQ.indexOf('function renderSpecFailure() {');
    assert.notEqual(at, -1, 'the failure renderer is missing');
    const src = AQ.slice(at, AQ.indexOf('\n    }', at) + 6);
    const el = { innerHTML: '' };
    const fn = new Function('state', 'currentLang', 'escapeHtml',
        src + '\nreturn renderSpecFailure;')(
        { mountEl: el }, () => lang, (s) => String(s));
    fn();
    return el.innerHTML;
}

test('it says the panel is NOT checking, which is the whole point', () => {
    const html = specFailure('en');
    assert.match(html, /NOT currently checking/,
        'a teacher must not read a broken rail as "all clear"');
    assert.match(html, /Reload the page/, 'and be told what to do');
});

test('in Greek too', () => {
    const html = specFailure('el');
    assert.match(html, /ΔΕΝ ελέγχει/);
    assert.match(html, /[Ͱ-Ͽ]/);
});

test('it is marked as an alert for assistive tech', () => {
    assert.match(specFailure('en'), /role="alert"/);
});

test('it does NOT wear the calm all-clear shield', () => {
    // .attn-card-empty's icon is a shield with a tick — it means "checked,
    // nothing wrong". Reusing it here would be the original bug with extra
    // steps.
    const html = specFailure('en');
    assert.match(html, /attn-card-failed/);
    assert.ok(!/m9 12 2 2 4-4/.test(html), 'the tick-shield path must not be reused');
});

test('the failed variant is styled apart from the calm one', () => {
    assert.match(AQ_CSS, /\.attn-card-empty\.attn-card-failed \{/);
    const at = AQ_CSS.indexOf('.attn-card-empty.attn-card-failed {');
    assert.match(AQ_CSS.slice(at, at + 200), /#8E2F26|#B3261E/,
        'a failure must not render in the calm palette');
});

// ---------------------------------------------------------------------------
// Empty and broken are different pictures.
// ---------------------------------------------------------------------------

/** The real _renderEmpty / _renderError, run. */
function lbRender(which, message, opts) {
    const at = LB.indexOf('    _renderEmpty(message, opts) {');
    assert.notEqual(at, -1, '_renderEmpty was renamed');
    const end = LB.indexOf('\n};', at);
    const obj = new Function('return ({\n' + LB.slice(at, end) + '\n})')();
    obj._esc = (s) => String(s);
    return obj[which](message, opts);
}

test('the empty state has a mark again', () => {
    // The finding: it rendered a bare <p> in a box.
    const html = lbRender('_renderEmpty', 'Nothing yet');
    assert.match(html, /<svg/, 'every other empty state in the app carries one');
    assert.match(html, /Nothing yet/);
});

test('and can carry a call to action', () => {
    const html = lbRender('_renderEmpty', 'Nothing yet', { cta: { label: 'Go', href: 'index.html' } });
    assert.match(html, /lb8-empty-cta/);
    assert.match(html, /href="index\.html"/);
    assert.match(html, />Go</);
});

test('no CTA when none is given', () => {
    // A button that goes nowhere is worse than no button.
    assert.ok(!/lb8-empty-cta/.test(lbRender('_renderEmpty', 'Nothing yet')));
});

test('a FAILURE renders differently from an empty state', () => {
    const empty = lbRender('_renderEmpty', 'Nothing yet');
    const error = lbRender('_renderError', 'Failed to load');
    assert.match(error, /lb8-empty-box--error/);
    assert.ok(!/lb8-empty-box--error/.test(empty));
    assert.match(error, /role="alert"/);
    assert.ok(!/role="alert"/.test(empty), 'a calm state must not shout');
});

test('the load failure actually routes to the error renderer', () => {
    // The behaviour the split exists for. The catch said `_renderEmpty` before, so
    // a failed fetch told the student their class had no standings.
    const at = LB.indexOf("catch (e) {\n            console.error('[LeaderboardUI] renderClassStandings error:'");
    assert.notEqual(at, -1, 'the catch moved');
    assert.match(LB.slice(at, at + 400), /this\._renderError\(/);
});

test('the "not published yet" case stays calm', () => {
    // It is genuinely expected — the teacher has simply not published. Turning
    // it red would be the opposite mistake.
    const at = LB.indexOf("'paper.standings.empty'");
    assert.notEqual(at, -1);
    const near = LB.slice(Math.max(0, at - 200), at + 200);
    assert.match(near, /_renderEmpty\(/);
    assert.ok(!/_renderError\(/.test(near));
});

test('both variants are styled', () => {
    assert.match(APP_CSS, /\.lb8-empty-box svg \{/);
    assert.match(APP_CSS, /\.lb8-empty-cta \{/);
    assert.match(APP_CSS, /\.lb8-empty-box--error \{/);
});

// ---------------------------------------------------------------------------
// An all-zero donut explains itself.
// ---------------------------------------------------------------------------

test('the role chart has an empty-state layer', () => {
    assert.match(TD, /id="role-chart-empty"/);
    // Positioned over the canvas, so it hides the meaningless grey ring
    // rather than sitting beside it.
    const at = TD.indexOf('id="role-chart-empty"');
    assert.match(TD.slice(at, at + 300), /position: absolute; inset: 0/);
});

test('it is toggled on the TOTAL, not on the array length', () => {
    // Object.values() of {navigator:0, narrator:0, …} is length 4, not 0 —
    // testing the array would never show the empty state at all.
    const at = TD.indexOf('const roleTotal =');
    assert.notEqual(at, -1, 'the total is not computed');
    const body = TD.slice(at - 200, at + 400);
    assert.match(body, /reduce\(\(a, b\) => a \+ \(Number\(b\) \|\| 0\), 0\)/);
    assert.match(body, /roleTotal > 0 \? 'none' : 'flex'/);
});

test('the chart still receives its data', () => {
    // The empty state must not replace the update — a chart that stops
    // updating would be a worse bug than the one being fixed.
    const at = TD.indexOf('const roleValues = Object.values(roleCounts);');
    assert.notEqual(at, -1);
    const body = TD.slice(at, at + 500);
    assert.match(body, /roleChart\.data\.datasets\[0\]\.data = roleValues;/);
    assert.match(body, /roleChart\.update\(\);/);
});

test('the message exists in EN and EL', () => {
    // teacher-dashboard.html keeps two flat tables rather than paired entries.
    const en = TD.indexOf("'td.roleDist.empty': 'No roles recorded yet");
    const el = TD.indexOf("'td.roleDist.empty': 'Δεν έχουν καταγραφεί ρόλοι");
    assert.notEqual(en, -1, 'English missing');
    assert.notEqual(el, -1, 'Greek missing');
    assert.ok(en < el, 'the EN table comes first in this file');
});

test('the markup points at the key', () => {
    const at = TD.indexOf('id="role-chart-empty"');
    assert.match(TD.slice(at, at + 500), /data-i18n="td\.roleDist\.empty"/);
});
