/**
 * The Dashboard object carries no dead config or methods presented as live.
 *
 * INTERVENTION_WEEKS, TOTAL_STATIONS, STATION_DURATION_SECONDS and
 * SESSION_DURATION_SECONDS (a 2 × 20-minute station plan), Dashboard.getScaffoldingLevel
 * (a wrapper of ResearchConfig) and getSubmissionStats (which summed
 * `group.submissions`, a field no code sets on a group) have no use anywhere in
 * ar-app, tests, docs or html onclick attributes. The file's own alertThresholds
 * comment says unused config is removed "instead of left as dead config implying
 * features that do not run".
 *
 * STATIONS_PER_SESSION stays: it is the progress denominator and the "Station n/N"
 * label, and stations-per-scenario.test.mjs pins its ResearchConfig fallback. The
 * session clock is `durationMs` on the classSessions doc, not a constant.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const IDX = read('ar-app/teacher-dashboard/index.html');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function loadDashboard() {
    const win = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {} };
    const ctx = {
        window: win, localStorage: win.localStorage,
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, ctx);
    return win.Dashboard;
}

const DEAD = ['INTERVENTION_WEEKS', 'TOTAL_STATIONS', 'STATION_DURATION_SECONDS',
              'SESSION_DURATION_SECONDS', 'getScaffoldingLevel', 'getSubmissionStats'];

// ---------------------------------------------------------------------------

test('case 1: the unreferenced members are gone from the object', () => {
    const D = loadDashboard();
    for (const name of DEAD) {
        assert.ok(!(name in D), `Dashboard.${name} is dead config presented as live`);
    }
});

test('case 2: and nothing in the file still reads group.submissions', () => {
    // The only reader was getSubmissionStats; the field is never written.
    assert.ok(!/group\.submissions/.test(code(DASH)));
});

test('case 3: what is live stays live, and was never called from the page', () => {
    // STATIONS_PER_SESSION is real config with real readers.
    const D = loadDashboard();
    assert.equal(D.STATIONS_PER_SESSION, 2, 'the ResearchConfig fallback');
    assert.ok((code(DASH).match(/this\.STATIONS_PER_SESSION/g) || []).length >= 3, 'and it has readers');
    // The removed names were reachable from nowhere — including index.html's
    // inline handlers, the one place a grep of dashboard.js cannot see.
    for (const name of DEAD) {
        assert.ok(!IDX.includes('Dashboard.' + name), `index.html must not call ${name}`);
    }
});
