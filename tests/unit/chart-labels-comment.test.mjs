/**
 * The initCharts comment said the writing chart's labels are sized
 * from stationsPerScenario(); they are built by tdStationLabels(), which
 * reads ResearchConfig.STATIONS_PER_SESSION itself.
 *
 * The fix rewrote the comment to stop describing the retired 3-slot arrays and
 * said "labels here and the data arrays in updateCharts are both sized from
 * stationsPerScenario()". Only updateCharts calls stationsPerScenario();
 * tdStationLabels() never does (stations-per-scenario.test.mjs pins its
 * direct read of `STATIONS_PER_SESSION) || 2`). The two agree because they
 * read the same key with the same default — case 1 executes both to show
 * it — but a maintainer changing stationsPerScenario() would expect the
 * labels to follow, and they would not. That is the drift the comment was
 * rewritten to prevent.
 *
 * Fixed: the comment names both helpers and the config key they share. The
 * code is unchanged — tdStationLabels' direct read is pinned as deliberate.
 *
 * Fails against the unmodified tree: 1 of 2.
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

/** Brace-matched lift of a `function name() {` declaration (no regex literals in either). */
function lift(needle) {
    const at = TD.indexOf(needle);
    assert.notEqual(at, -1, needle);
    let depth = 0, i = TD.indexOf('{', at);
    for (; i < TD.length; i++) {
        if (TD[i] === '{') depth++;
        else if (TD[i] === '}') { depth--; if (depth === 0) break; }
    }
    return TD.slice(at, i + 1);
}

/** Both helpers, run against the same window. */
function helpers(ResearchConfig) {
    const src = lift('function tdStationLabels() {') + '\n' + lift('function stationsPerScenario() {')
        + '\nreturn { tdStationLabels, stationsPerScenario };';
    return new Function('window', 'tdT', src)({ ResearchConfig }, () => 'Station');
}

test('case 1: the premise — the labels read the config key directly and agree with stationsPerScenario()', () => {
    assert.ok(!/stationsPerScenario/.test(lift('function tdStationLabels() {')),
        'tdStationLabels does not call stationsPerScenario');
    for (const cfg of [undefined, { STATIONS_PER_SESSION: 2 }, { STATIONS_PER_SESSION: 3 }]) {
        const h = helpers(cfg);
        assert.equal(h.tdStationLabels().length, h.stationsPerScenario(),
            `both sized from STATIONS_PER_SESSION for ${JSON.stringify(cfg)}`);
    }
    assert.match(read('ar-app/js/research-config.js'), /STATIONS_PER_SESSION: 2,/, 'the shipped value');
});

test('case 2: the initCharts comment names the helper that builds the labels', () => {
    const at = TD.indexOf('function initCharts() {');
    assert.notEqual(at, -1);
    const head = TD.slice(at, TD.indexOf('const writingCtx', at)).replace(/\n\s*\/\/\s?/g, ' ');
    assert.ok(!/labels here and the data arrays in updateCharts are both sized from stationsPerScenario/.test(head),
        'the labels are not built by stationsPerScenario()');
    assert.match(head, /labels \(tdStationLabels\)/, 'the label builder is named');
    assert.match(head, /updateCharts \(stationsPerScenario\(\)\)/, 'and the data-array sizing');
    assert.match(head, /ResearchConfig\.STATIONS_PER_SESSION/, 'and the key both read');
});
