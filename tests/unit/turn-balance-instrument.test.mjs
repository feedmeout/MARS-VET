/**
 * turn_balance measures a behaviour, not an instrument.
 *
 * One student in a real AR_ASYMMETRIC team opens the team report and types three separate turns, spaced past the five seconds that DEFINE a turn
 * in collaboration-ui.js. The app records them as `cases_collaborative_contribution` x 3 ({role: 'navigator', action: 'typing', wordCount: 10}), and
 * the same journey gives turn_balance = 0.25. Two independent things have to hold, and fixing either alone changes nothing.
 *
 * 1. THE LIST NAMES THE RIGHT EVENTS. la-module and the research export each counted six types, of which `cases_turn_taking` and
 *    `collaborative_action` have no caller anywhere in the tree (their only producers are two zero-caller methods in la-module itself), and
 *    `writing_submission` and `writing_event` carry no `role` in their payload (attribution is `e.data?.role`). Only `cases_info_sharing` and
 *    `decision_vote` could contribute, and `cases_info_sharing` comes from the share button, which exists only in the ASYMMETRIC briefing: the two
 *    arms of a 2x2 would be measured on different instruments, and with no role-tagged events the function returns 0, which the export writes as a
 *    measured value and not a null. The stream that exists in BOTH arms is `cases_collaborative_contribution`; leaderboard-system.js counts it
 *    ("so real sessions don't flatline at 0"), and the two research-facing aggregators now do too, with one list.
 *
 * 2. THE PRODUCER STAMPS A STATION. calculateTurnBalance is per-location and filters on `e.data?.locationIndex`, so trackCollaborativeContribution
 *    is called with the location as well as `{ wordCount }`, or every event would be invisible to it.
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
const CT = read('ar-app/js/contribution-types.js');
const LA = read('ar-app/analytics/la-module.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const LB = read('ar-app/js/leaderboard-system.js');
const CUI = read('ar-app/js/collaboration-ui.js');
// The FOURTH copy. The suite never read data-export.js, and the
// comment below ("A fourth copy would do it again") turned out to be a
// prediction: it kept the pre-fix six-type literal and is the exporter
// hub.html and the teacher dashboard actually load.
const DE = read('ar-app/analytics/data-export.js');
const CASES = read('ar-app/js/cases-framework.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

// ── the canon ────────────────────────────────────────────────────────────

test('the turn stream that exists in both arms is counted', () => {
    const b = code(CT);
    assert.match(b, /'cases_collaborative_contribution'/,
        'the one type a student produces by typing, in either arm');
    assert.match(b, /window\.MARSVET_ContributionTypes/);
});

test('the canon hands out a copy, not the array itself', () => {
    // A caller that sorted or spliced it in place would silently redefine
    // the metric for every other reader on the page.
    assert.match(code(CT), /list: function \(\) \{ return TYPES\.slice\(\); \}/);
});

test('every aggregator reads the same list', () => {
    for (const [src, name] of [[LA, 'la-module'], [RAE, 'research-export'],
                               [LB, 'leaderboard'], [DE, 'data-export']]) {
        const b = code(src);
        assert.match(b, /window\.MARSVET_ContributionTypes/, `${name} must read the canon`);
        assert.match(b, /CT \? CT\.list\(\) : \[/,
            `${name} needs a fallback — these files load on pages that may not have it`);
        assert.match(b, /'cases_collaborative_contribution', 'cases_info_sharing', 'decision_vote'/,
            `${name}'s fallback must agree with the canon`);
    }
});

test('no aggregator keeps its own inline list any more', () => {
    // The failure was three lists that had each drifted a different way —
    // the export omitted the live stream, the leaderboard omitted
    // writing_submission. A fourth copy would do it again.
    for (const [src, name] of [[LA, 'la-module'], [RAE, 'research-export'],
                               [LB, 'leaderboard'], [DE, 'data-export']]) {
        const b = code(src);
        assert.ok(!/eventType === 'cases_turn_taking' \|\|/.test(b),
            `${name} still has the old chain of comparisons`);
    }
});

test('the page that loads each aggregator also loads the canon, first', () => {
    for (const [page, consumer] of [
        ['ar-app/index.html', 'analytics/la-module.js'],
        ['ar-app/scene-viewer.html', 'analytics/la-module.js'],
        ['ar-app/analytics/teacher-dashboard.html', '../js/leaderboard-system.js'],
        ['ar-app/analytics/teacher-dashboard.html', 'data-export.js'],
        ['ar-app/hub.html', 'analytics/data-export.js'],
    ]) {
        // Anchored on the TAG, not the bare filename. teacher-dashboard
        // mentions data-export.js in a comment on line 154, a thousand lines
        // above the script tag, so a filename search reported the load order
        // backwards against correct markup. Same trap team-size-one-source
        // records; it keeps recurring.
        const html = read(page);
        const tag = (f) => new RegExp('<script src="[^"]*' + f.replace(/[./]/g, '\\$&') + '"');
        const canon = html.search(tag('contribution-types.js'));
        const use = html.search(tag(consumer.replace(/^.*\//, '')));
        assert.ok(canon > 0, `${page} must load the canon`);
        assert.ok(use > 0, `${page} must load ${consumer}`);
        assert.ok(use > canon, `${page}: the canon must come before ${consumer}`);
    }
});

// ── the producer ─────────────────────────────────────────────────────────

test('a typing turn records WHICH STATION it happened at', () => {
    const b = code(CUI);
    const at = b.indexOf("window.CASES.trackCollaborativeContribution(role, 'typing', {");
    assert.notEqual(at, -1, 'the one caller must still be there');
    const call = b.slice(at, b.indexOf('});', at));
    assert.match(call, /locationIndex:/);
    assert.match(call, /window\.app\.currentLocationIndex === 'number'/,
        'read from the app, guarded — collaboration-ui also loads where app may not exist');
    assert.match(call, /wordCount:/, 'and it still carries what it always did');
});

test('the metric really does filter on that field', () => {
    // If calculateTurnBalance ever stopped filtering by location the stamp
    // above would become decoration, and the test should say so rather
    // than keep passing.
    const at = code(LA).indexOf('calculateTurnBalance(locationIndex) {');
    assert.notEqual(at, -1);
    const b = code(LA).slice(at, at + 900);
    assert.match(b, /const loc = e\.data\?\.locationIndex;/);
    assert.match(b, /matchesLocation && TYPES\.indexOf\(e\.eventType\) !== -1/);
});

test('the producer chain still ends in a role-tagged event', () => {
    // trackCollaborativeContribution → logResearchEvent → LA.logEvent with a
    // `cases_` prefix. Attribution is e.data.role, so the role must survive
    // the whole chain or the count is unattributable.
    const b = code(CASES);
    const at = b.indexOf('trackCollaborativeContribution(role, action, details = {}) {');
    assert.notEqual(at, -1);
    const fn = b.slice(at, b.indexOf('\n    }', at));
    assert.match(fn, /const event = \{\s*role,/);
    assert.match(fn, /\.\.\.details/, 'and the locationIndex the caller now passes');
    assert.match(fn, /this\.logResearchEvent\('collaborative_contribution', event\)/);
    assert.match(b, /window\.LA\.logEvent\(`cases_\$\{eventType\}`, data\)/,
        'the prefix is what makes the canon name match');
});

test('the dead types are kept deliberately, and cost nothing', () => {
    // Not an oversight. An event with no role is never counted, and a
    // producer that later starts stamping one should start counting without
    // anyone having to remember contribution-types.js exists.
    const b = code(CT);
    for (const dead of ['cases_turn_taking', 'collaborative_action',
                        'writing_submission', 'writing_event']) {
        assert.match(b, new RegExp("'" + dead + "'"), `${dead} stays in the list`);
    }
    assert.match(CT, /Currently role-less or unproduced/,
        'and the file says which ones those are');
});

test('the two zero-caller producers really do have no callers', () => {
    // The premise of the paragraph above. If either is ever wired up, the
    // list is already right and the test should be the thing that notices.
    for (const fn of ['trackTurnTaking', 'trackCollaborativeAction']) {
        const hits = [];
        for (const rel of ['ar-app/app.js', 'ar-app/js/collaboration-ui.js',
                           'ar-app/js/cases-framework.js', 'ar-app/scene-viewer.html',
                           'ar-app/js/decision-system.js']) {
            if (new RegExp('\\.' + fn + '\\(').test(code(read(rel)))) hits.push(rel);
        }
        assert.deepEqual(hits, [], `${fn} is documented as uncalled`);
    }
});
