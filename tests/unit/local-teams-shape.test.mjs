/**
 * The teams export's localStorage fallback reads the shape the app writes.
 *
 * team-manager.js keeps `marsvet_teams` as `{ teams: [...] }` (getStoredData
 * defaults to `{ teams: [] }` and setStoredData writes the same object back).
 * getLocalTeams() reads `parsed.teams` when it is there; taking
 * `Object.values(parsed)` of that shape gives `[[team, team, ...]]` (ONE element
 * that is the whole list), which _exportableTeam would map to one structurally
 * valid row with every field blank, for any number of real teams, and the same
 * blank row for `{ teams: [] }`, where the export should say "No teams data". A
 * bare array and any other object keep their previous handling (the bare-array
 * tests describe a supported input).
 *
 * The Firestore path and the field selection of _exportableTeam are pinned by
 * teams-export-pii.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');

// One team as team-manager.js shapes it (createTeam + joinTeam).
const TEAM = {
    id: 'team_1', name: 'Team Alpha', code: 'MARS-1234', classId: 'C01',
    condition: 'AR_ASYMMETRIC', createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'uid-teacher', maxSize: 3, isConfigured: true,
    roster: ['maria@school.gr', 'nikos@school.gr'],
    members: [{ id: 'uid-s1', name: 'Maria Papadopoulou', email: 'maria@school.gr',
                joinedAt: '2026-01-02T00:00:00.000Z', role: null }],
    captainId: 'uid-s1', isFull: false, isActive: true,
};
const TEAM_2 = { ...TEAM, id: 'team_2', name: 'Team Beta', members: [] };

function loadExporter(store) {
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: { log() {}, warn() {}, error() {} },
        document: { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = null;   // the fallback path
    return ex;
}

test('the shape team-manager writes exports one row per team, not one blank row', async () => {
    const store = new Map([['marsvet_teams', JSON.stringify({ teams: [TEAM, TEAM_2] })]]);
    const ex = loadExporter(store);
    const rows = JSON.parse(await ex.exportTeams({ format: 'json' }));
    assert.deepEqual(rows.map((r) => r.id), ['team_1', 'team_2'], JSON.stringify(rows));
    assert.equal(rows[0].name, 'Team Alpha');
    assert.equal(rows[0].classId, 'C01');
    assert.equal(rows[0].memberCount, 1);
    assert.equal(rows[1].memberCount, 0);
    // The same selection the Firestore path makes: no people, no secrets.
    const csv = await ex.exportTeams({ format: 'csv' });
    assert.ok(!csv.includes('@') && !csv.includes('Papadopoulou') && !csv.includes('MARS-1234'), csv);
    for (const k of ['captainId', 'createdBy', 'code', 'roster', 'members']) {
        assert.equal(rows[0][k], undefined, `${k} must not be exported`);
    }
});

test('an empty store — team-manager\'s default — says so instead of emitting a blank row', async () => {
    const store = new Map([['marsvet_teams', JSON.stringify({ teams: [] })]]);
    const csv = await loadExporter(store).exportTeams({ format: 'csv' });
    assert.equal(csv, 'No teams data');
});

test('a bare array is still read as before', async () => {
    const store = new Map([['marsvet_teams', JSON.stringify([TEAM])]]);
    const rows = JSON.parse(await loadExporter(store).exportTeams({ format: 'json' }));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, 'team_1');
});

test('premise — team-manager really does store { teams: [...] }', () => {
    const tm = read('ar-app/js/team-manager.js');
    assert.match(tm, /STORAGE_KEY: 'marsvet_teams'/);
    assert.match(tm, /getStoredData\(\) \{[\s\S]*?return data \? JSON\.parse\(data\) : \{ teams: \[\] \};/,
        'the default value is { teams: [] }');
});
