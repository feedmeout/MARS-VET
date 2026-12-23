/**
 * The analytics dashboard counts the 2 writing locations every shipped scenario has,
 * not a hardcoded 3.
 *
 * A divisor of 3 (`Math.round((uniqueCompletedLocations / 3) * 100)`, `${uniqueCompletedLocations}/3`,
 * `Math.max(1, data.scenarios.size) * 3`) would show a team that finished everything as 2/3 = 67% done. Because completionPct
 * carries 40% of the weight in calculateGreekGrade, that would cap the final grade around 17/20 and make the top 18-20 "excellent"
 * band unreachable, in the on-screen gradebook and the exported one (they share one function).
 *
 * Two charts must not filter on `idx < 3` over `[[], [], []]`-sized arrays either: the Writing Analytics chart and the narrative
 * arc's Climax bar would render a permanently empty third column, which reads as "no team ever got there" and not "there is no
 * there".
 *
 * dashboard.js reads `ResearchConfig.STATIONS_PER_SESSION || 2`, and teacher-dashboard.html reads the same shared value.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const CONFIG = read('ar-app/js/research-config.js');

// Code only — the fix quotes the old constants to explain them.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real grade pipeline, with stationsPerScenario reading a given config. */
function gradePipeline(stationsPerSession) {
    const parts = [
        fnOf(TD, 'calculateGreekGrade'),
        fnOf(TD, 'wordCountForSubmission'),
        fnOf(TD, 'dashboardTeamKey'),
        fnOf(TD, 'teamCodeWhereNeeded'),
        fnOf(TD, 'newestReports'),
        fnOf(TD, 'stationsPerScenario'),
        fnOf(TD, 'isStudentAction'),
        fnOf(TD, 'computeTeamGradeMetrics'),
    ].join('\n');
    const win = stationsPerSession == null
        ? {}
        : { ResearchConfig: { STATIONS_PER_SESSION: stationsPerSession } };
    // eslint-disable-next-line no-new-func
    return new Function('window', `${parts}; return { computeTeamGradeMetrics, stationsPerScenario, calculateGreekGrade };`)(win);
}

/** A team that submitted every location of one two-station scenario, at length. */
const perfectTeam = () => {
    const words = Array.from({ length: 200 }, (_, i) => `w${i}`).join(' ');
    const engagement = ['hotspot_tap', 'hotspot_tap', 'vocabulary_interaction', 'cases_info_sharing', 'decision_vote'];
    return ['S001', 'S002', 'S003', 'S004'].map((participantId, i) => ({
        session: { participantId, teamName: 'Team Alpha', scenarioId: 'week-1' },
        events: [
            ...(i === 0 ? [
                { eventType: 'writing_submission', data: { locationIndex: 0, wordCount: 200, userText: words } },
                { eventType: 'writing_submission', data: { locationIndex: 1, wordCount: 200, userText: words } },
            ] : []),
            ...Array.from({ length: 2 }, () => engagement).flat().map(t => ({ eventType: t, data: {} })),
        ],
    }));
};

test('every shipped scenario really does have 2 locations — the premise', () => {
    // If a scenario is ever authored with 3, the constant becomes right again
    // and the row deserves re-reading. Loaded and counted, not grepped.
    // The SPLIT files, because those are what deployed pages load —
    // scenarios-data.js is the hand-maintained canonical source and is no
    // longer served. build-scenarios.mjs --check keeps the two in step.
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date,
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js',
                     'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx);
    }
    const data = ctx.window.SCENARIOS_DATA;
    assert.ok(data, 'SCENARIOS_DATA must be defined');

    const counts = {};
    let total = 0;
    for (const sector of Object.values(data)) {
        for (const scenario of (sector.scenarios || [])) {
            const n = (scenario.locations || []).length;
            counts[n] = (counts[n] || 0) + 1;
            total++;
        }
    }
    assert.ok(total >= 14, `expected the shipped scenarios, counted ${total}`);
    assert.deepEqual(Object.keys(counts), ['2'],
        `every scenario must have exactly 2 locations, got ${JSON.stringify(counts)}`);
});

test('a fully finished team now reads 100%, not 67%', () => {
    const { computeTeamGradeMetrics } = gradePipeline(2);
    const [m] = computeTeamGradeMetrics(perfectTeam());
    assert.equal(m.completionPct, 100);
});

test('the OLD constant really did cap it at 67% — demonstrated', () => {
    const { computeTeamGradeMetrics } = gradePipeline(3);   // the stray value
    const [m] = computeTeamGradeMetrics(perfectTeam());
    assert.equal(m.completionPct, 67, '2 of a phantom 3');
});

test('the top grade band was mathematically unreachable — the real cost', () => {
    // completionPct carries 40% of calculateGreekGrade, so capping it at 67%
    // capped the grade. Hence the row is HIGH and not cosmetic.
    const perfect = gradePipeline(2).computeTeamGradeMetrics(perfectTeam())[0];
    const capped = gradePipeline(3).computeTeamGradeMetrics(perfectTeam())[0];
    assert.ok(perfect.grade >= 18, `a perfect team must be able to reach 18-20, got ${perfect.grade}`);
    assert.ok(capped.grade < 18, `and used to top out below it, got ${capped.grade}`);
});

test('the shared constant is what is read, and it says 2', () => {
    assert.match(CONFIG, /STATIONS_PER_SESSION: 2,/);
    assert.equal(gradePipeline(2).stationsPerScenario(), 2);
    const fn = code(fnOf(TD, 'stationsPerScenario'));
    assert.match(fn, /window\.ResearchConfig && window\.ResearchConfig\.STATIONS_PER_SESSION/);
});

test('it degrades to 2 rather than throwing when the config is absent', () => {
    // teacher-dashboard.html is opened directly; a missing script must not blank the
    // gradebook.
    assert.equal(gradePipeline(null).stationsPerScenario(), 2);
});

test('a nonsense config value cannot produce a divide-by-zero', () => {
    assert.equal(gradePipeline(0).stationsPerScenario(), 2);
    assert.equal(gradePipeline(-1).stationsPerScenario(), 2);
});

test('the page now loads research-config.js, before it is used', () => {
    const tag = TD.indexOf('<script src="../js/research-config.js"></script>');
    assert.notEqual(tag, -1, 'the config must be loaded');
    // Anchored on the SCRIPT TAG, not the filename — the comment added above
    // the script tags names the file too.
    for (const dep of ['../js/pseudonymised-ids.js', 'data-export.js']) {
        const at = TD.indexOf(`<script src="${dep}"></script>`);
        assert.notEqual(at, -1, `${dep} must still be loaded`);
        assert.ok(tag < at, `research-config.js must precede ${dep}`);
    }
});

test('no literal 3 survives as a location count', () => {
    // Scanned over code only — the fix's comments quote the old constants.
    const body = code(TD);
    assert.ok(!/uniqueCompletedLocations \/ 3/.test(body));
    assert.ok(!/uniqueCompletedLocations\}\/3/.test(body));
    assert.ok(!/data\.scenarios\.size\) \* 3/.test(body));
    assert.ok(!/idx >= 0 && idx < 3/.test(body));
    assert.ok(!/typeof idx === 'number' && idx >= 0 && idx < 3/.test(body));
});

test('the writing chart no longer draws a phantom third station', () => {
    const body = code(TD);
    assert.match(body, /const locationWordCounts = Array\.from\(\{ length: stations \}, \(\) => \[\]\);/);
    assert.match(body, /const locationTimes = Array\.from\(\{ length: stations \}, \(\) => \[\]\);/);
    assert.match(body, /if \(idx >= 0 && idx < stations\)/);
    assert.ok(!/\[\[\], \[\], \[\]\]/.test(body), 'the fixed-3 arrays must be gone');
});

test('the chart labels are built from the station count, in one place', () => {
    const body = code(TD);
    const builder = code(fnOf(TD, 'tdStationLabels'));
    assert.match(builder, /STATIONS_PER_SESSION\) \|\| 2/);
    assert.match(builder, /for \(var i = 1; i <= n; i\+\+\)/);
    // Construction, relabel-on-language-change, and the data refresh all use it.
    const calls = body.match(/tdStationLabels\(\)/g) || [];
    assert.ok(calls.length >= 5, `expected every label site to use it, found ${calls.length}`);
    assert.ok(!/tdT\('td\.chart\.station'\)\} 3/.test(body), 'no hardcoded "Station 3"');
});

test('the arc hides phases the scenario does not have, rather than drawing them empty', () => {
    const fn = code(fnOf(TD, 'updateStorytellingMetrics'));
    assert.match(fn, /const stations = stationsPerScenario\(\);/);
    assert.match(fn, /idx >= 0 && idx < stations/);
    // Bar 4 is Resolution (scenario completion) and always applies.
    assert.match(fn, /\(i < 4 && i > stations\) \? 'none' : ''/);
});

test('the arc still counts completion in its fourth bar', () => {
    // The hide rule must not take Resolution with it — that bar is driven by
    // scenario_completion, not by a location index.
    const fn = code(fnOf(TD, 'updateStorytellingMetrics'));
    assert.match(fn, /scenario_completion'\)\) \{\s*phaseCompletions\[3\]\+\+;/);
});

test('the orchestration dashboard already agreed — now both read one value', () => {
    // The two teacher surfaces must not disagree about how far a class has got.
    assert.match(DASH, /window\.ResearchConfig\?\.STATIONS_PER_SESSION \|\| 2;/);
    assert.match(code(TD), /window\.ResearchConfig && window\.ResearchConfig\.STATIONS_PER_SESSION/);
});
