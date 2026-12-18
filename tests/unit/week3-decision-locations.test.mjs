/**
 * Week-3 decisions print on ONE station sheet each, like every other week's.
 *
 * The printed paper kit assigns a decision to a station sheet by `dp.location || dp.locationId`, and a decision with NEITHER matches every station. The six
 * week-3 decision points (both subjects) author a location, as weeks 1-2 and 4-6 do (probed across the full catalogue), so the paper arm's two station sheets
 * do not each carry all three decisions (six prompts for three decisions, with nothing saying which station they belong to).
 *
 * The mapping follows the authored texts, not a mechanical 1+2 split: hvac-refrigeration-03's three decisions each state they follow BOTH perspectives ("After
 * hearing both perspectives..." - it is the mediation scenario), so all three sit on the second station's sheet; tourism-03's initial assessment names "the first
 * round of perspectives" (loc1) and the other two turn on loc2's key-card evidence and the wrap-up.
 *
 * The live decision UI now follows the same mapping (owner's test of 18 December 2026, seam DECIDE-AT-ITS-STATION): a decision is asked at its own
 * station, as the paper kit prints it on its own station's sheet, so the two media agree. That makes the location a live key too, so every authored
 * location must name a station of its scenario, or the decision could never be reached (pinned below).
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

/** The real split catalogue, loaded the way the pages load it. */
function catalogue() {
    const ctx = { console: { log() {}, warn() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/scenarios-shared.js'), ctx);
    vm.runInContext(read('ar-app/scenarios-hvac.js'), ctx);
    vm.runInContext(read('ar-app/scenarios-tourism.js'), ctx);
    return ctx.window.SCENARIOS_DATA;
}

const DATA = catalogue();

function scenario(sector, id) {
    const s = (DATA[sector].scenarios || DATA[sector]).find
        ? (DATA[sector].scenarios || DATA[sector]).find((x) => x.id === id)
        : null;
    if (s) return s;
    // Sector shape: { scenarios: [...] } or keyed — walk whatever it is.
    const pool = DATA[sector].scenarios || Object.values(DATA[sector]);
    return pool.find ? pool.find((x) => x && x.id === id) : null;
}

/** hub.html's station filter, replayed: which sheets would print the given dp? */
function sheetsFor(scen, dp) {
    const dpLoc = dp.location || dp.locationId;
    return (scen.locations || []).filter((loc) => !dpLoc || dpLoc === loc.id);
}

for (const [sector, id, expected] of [
    ['hvac-refrigeration', 'hvac-refrigeration-03',
        { dp_blame_assignment: 'customer_view', dp_resolution_choice: 'customer_view', dp_process_improvement: 'customer_view' }],
    ['tourism', 'tourism-03',
        { dp_initial_assessment: 'tourism_03_loc1', dp_key_evidence: 'tourism_03_loc2', dp_procedural_improvement: 'tourism_03_loc2' }],
]) {
    test(`every ${id} decision prints on exactly ONE station sheet`, () => {
        const scen = scenario(sector, id);
        assert.ok(scen, id + ' must exist');
        const dps = scen.decisionPoints || [];
        assert.equal(dps.length, 3, 'the three authored decisions');
        for (const dp of dps) {
            const sheets = sheetsFor(scen, dp);
            assert.equal(sheets.length, 1,
                `${dp.id} prints on ${sheets.length} sheets — must be exactly 1`);
            assert.equal(sheets[0].id, expected[dp.id],
                `${dp.id} belongs on ${expected[dp.id]} per its own text`);
        }
    });
}

test('every decision in the WHOLE catalogue prints on exactly one sheet', () => {
    const offenders = [];
    for (const sector of Object.keys(DATA)) {
        const pool = DATA[sector].scenarios || Object.values(DATA[sector]);
        for (const scen of pool) {
            if (!scen || !Array.isArray(scen.decisionPoints)) continue;
            for (const dp of scen.decisionPoints) {
                const n = sheetsFor(scen, dp).length;
                if (n !== 1) offenders.push(`${scen.id}/${dp.id}: ${n} sheets`);
            }
        }
    }
    assert.deepEqual(offenders, [], 'week 3 was the last unlocated batch');
});

test('the live UI asks each decision at its own station, and every authored location names a station, so none is unreachable', () => {
    // scene-viewer chooses through decideTarget, station by station; a
    // decision whose location names no station of its scenario opens
    // anywhere (stationOf gives -1), so a typo cannot hide it, but every
    // built-in decision must name a real station.
    const SV = read('ar-app/scene-viewer.html');
    assert.match(SV, /function decideTarget\(\)/);
    assert.match(SV, /var target = decideTarget\(\);/, 'the Decide button acts on it');
    const offenders = [];
    for (const sector of Object.keys(DATA)) {
        const pool = DATA[sector].scenarios || Object.values(DATA[sector]);
        for (const scen of (Array.isArray(pool) ? pool : [])) {
            if (!scen || !Array.isArray(scen.decisionPoints)) continue;
            const ids = new Set((scen.locations || []).map((l) => l.id));
            for (const dp of scen.decisionPoints) {
                const loc = dp.location || dp.locationId;
                if (!loc || !ids.has(loc)) offenders.push(`${scen.id}/${dp.id}: ${loc || 'no location'}`);
            }
        }
    }
    assert.deepEqual(offenders, [], 'every built-in decision belongs to one of its own stations');
});
