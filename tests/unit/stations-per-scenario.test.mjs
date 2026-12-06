/**
 * The analytics dashboard hardcoded 3 writing locations per scenario.
 * Every shipped scenario has 2.
 *
 *     const progress = Math.min(100, Math.round((uniqueCompletedLocations / 3) * 100));
 *     statusText = `${uniqueCompletedLocations}/3 ...`;
 *     const expectedLocations = Math.max(1, data.scenarios.size) * 3;
 *
 * So a team that finished everything displayed as 2/3 = 67% done, forever.
 * And because completionPct carries 40% of the weight in calculateGreekGrade,
 * capping it at 67% caps the final grade around 17/20 — the top 18-20
 * "excellent" band was MATHEMATICALLY UNREACHABLE for any team, in the
 * on-screen gradebook and (since the fix shares one function) the exported one.
 *
 * Two charts had the same constant as a filter: `idx < 3` on
 * `[[], [], []]`-sized arrays, so both the Writing Analytics chart and the
 * narrative arc's Climax bar rendered a permanently empty third column. An
 * empty bar beside two full ones reads as "no team ever got there", not
 * "there is no there".
 *
 * The orchestration dashboard already knew the truth — dashboard.js reads
 * `ResearchConfig.STATIONS_PER_SESSION || 2`. teacher-dashboard.html just carried a stray
 * wrong constant, and now reads the same shared value.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const CONFIG = read('ar-app/js/research-config.js');

// Code only — the fix quotes the old constants to explain them.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a function out of the page, skipping strings and comments. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** The real grade pipeline, with stationsPerScenario reading a given config. */
function gradePipeline(stationsPerSession) {
    const parts = [
        lift(TD, 'function calculateGreekGrade(completionPct, writingScore, engagementScore) {'),
        lift(TD, 'function wordCountForSubmission(e) {'),
        lift(TD, 'function stationsPerScenario() {'),
        lift(TD, 'function computeTeamGradeMetrics(allData) {'),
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
    const engagement = ['content_interaction', 'vocabulary_interaction', 'audio_event',
                        'decision_point', 'collaborative_decision'];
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
    const fn = code(lift(TD, 'function stationsPerScenario() {'));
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
    const builder = code(lift(TD, 'function tdStationLabels() {'));
    assert.match(builder, /STATIONS_PER_SESSION\) \|\| 2/);
    assert.match(builder, /for \(var i = 1; i <= n; i\+\+\)/);
    // Construction, relabel-on-language-change, and the data refresh all use it.
    const calls = body.match(/tdStationLabels\(\)/g) || [];
    assert.ok(calls.length >= 5, `expected every label site to use it, found ${calls.length}`);
    assert.ok(!/tdT\('td\.chart\.station'\)\} 3/.test(body), 'no hardcoded "Station 3"');
});

test('the arc hides phases the scenario does not have, rather than drawing them empty', () => {
    const fn = code(lift(TD, 'function updateStorytellingMetrics(allData) {'));
    assert.match(fn, /const stations = stationsPerScenario\(\);/);
    assert.match(fn, /idx >= 0 && idx < stations/);
    // Bar 4 is Resolution (scenario completion) and always applies.
    assert.match(fn, /\(i < 4 && i > stations\) \? 'none' : ''/);
});

test('the arc still counts completion in its fourth bar', () => {
    // The hide rule must not take Resolution with it — that bar is driven by
    // scenario_completion, not by a location index.
    const fn = code(lift(TD, 'function updateStorytellingMetrics(allData) {'));
    assert.match(fn, /scenario_completion'\)\) \{\s*phaseCompletions\[3\]\+\+;/);
});

test('the orchestration dashboard already agreed — now both read one value', () => {
    // The two teacher surfaces must not disagree about how far a class has got.
    assert.match(DASH, /window\.ResearchConfig\?\.STATIONS_PER_SESSION \|\| 2;/);
    assert.match(code(TD), /window\.ResearchConfig && window\.ResearchConfig\.STATIONS_PER_SESSION/);
});
