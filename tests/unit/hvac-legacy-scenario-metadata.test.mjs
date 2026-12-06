/**
 * Hvac-refrigeration-05 and -06 were the only two scenarios in the
 * catalogue with no scenario-level `estimatedDuration`, `groupSize` or
 * `targetLevel`. Every sibling from week 1 to week 6 declares 40 minutes
 * (2 stations x 4+11+5 min) and a 3-4 student group; week 0 declares 45.
 * The two legacy-shaped objects carry the very same 4/11/5 phase block but
 * none of the three keys, and scenario-normalize.js repairs only the
 * location-level legacy shape, never scenario-level metadata.
 *
 * Observed through the renderers' own fallback expressions:
 *   - the student scenario card (app.js) prints
 *     `${scenario.estimatedDuration || 45}` — so weeks 5 and 6 of the HVAC
 *     track advertised 45 min while weeks 1-4 advertised 40;
 *   - the hub's print kit uses `(scenario.estimatedDuration || 40)` — a
 *     DIFFERENT fallback, so the kit and the card disagreed for those two;
 *   - the kit's team-rules list prints the "3–4 ·" prefix only when
 *     `scenario.groupSize` is set, so the group-size rule vanished for them.
 *
 * Fixed by adding the three keys to both objects in the canonical file
 * (next to their `week` / `prerequisite` keys) and regenerating the split
 * bundles. The two divergent fallbacks in app.js and hub.html were
 * deliberately left alone: with the catalogue complete they are never
 * reached, and reconciling them is a separate decision.
 *
 * Fails against the unmodified tree: 3 of 4 (case 1 is the premise).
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

/** The shipped catalogue exactly as the pages load it (shared + both sectors). */
function catalogue() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, Object, Array, String, Number, JSON, Math, Date };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const out = [];
    for (const entry of Object.values(ctx.window.SCENARIOS_DATA)) {
        out.push(...(Array.isArray(entry) ? entry : (entry && entry.scenarios) || []));
    }
    return out;
}

const byId = (list, id) => list.find((s) => s.id === id);

test('1. the premise: the renderers really do fall back as described', () => {
    const app = read('ar-app/app.js');
    const hub = read('ar-app/hub.html');
    assert.ok(app.includes('${scenario.estimatedDuration || 45}'), 'student card fallback is 45');
    assert.ok(hub.includes('(scenario.estimatedDuration || 40)'), 'print kit fallback is 40');
    // The group size no longer comes from the catalogue: teams of two, three
    // or four run in every arm, so the card and the kit print the platform's
    // rule (TeamManager.getAllowedSizes) — "2–4" — and the catalogue's
    // groupSize (still 3–4, cases 2 to 4) is not read for display. Updated
    // from the renderers' old `groupSize` expressions.
    assert.ok(app.includes('${this._teamSizeRange()}'), 'student card prints the platform rule');
    assert.match(hub, /TeamManager\.getAllowedSizes\(\) : \[2, 3, 4\];\s*\n\s*return `\$\{Math\.min\(\.\.\.sizes\)\}–\$\{Math\.max\(\.\.\.sizes\)\} · `;/,
        'the kit team-rules line prints the platform rule');
});

test('2. every scenario declares estimatedDuration, groupSize and targetLevel', () => {
    const missing = [];
    for (const s of catalogue()) {
        if (typeof s.estimatedDuration !== 'number') missing.push(`${s.id}.estimatedDuration`);
        if (!s.groupSize || typeof s.groupSize.min !== 'number' || typeof s.groupSize.max !== 'number') missing.push(`${s.id}.groupSize`);
        if (typeof s.targetLevel !== 'string' || !s.targetLevel) missing.push(`${s.id}.targetLevel`);
    }
    assert.deepEqual(missing, [], `scenario-level metadata missing: ${missing.join(', ')}`);
});

test('3. hvac-05 and -06 match their week 1-6 siblings through the card\'s own fallback', () => {
    const all = catalogue();
    const weekly = all.filter((s) => s.week >= 1 && s.week <= 6);
    assert.ok(weekly.length >= 12, 'twelve weekly scenarios expected');
    // What app.js prints on the student card, evaluated for every weekly scenario.
    const cardMinutes = new Set(weekly.map((s) => s.estimatedDuration || 45));
    assert.deepEqual([...cardMinutes], [40], 'every week 1-6 card should say 40 min');
    for (const id of ['hvac-refrigeration-05', 'hvac-refrigeration-06']) {
        const s = byId(all, id);
        assert.ok(s, `${id} present`);
        assert.equal(s.estimatedDuration || 45, 40, `${id} card minutes`);
        assert.equal((s.estimatedDuration || 40), 40, `${id} kit minutes agree with the card`);
        // Field-wise: the object comes from the vm realm, so deepEqual would fail on prototype.
        assert.equal(JSON.stringify(s.groupSize), JSON.stringify({ min: 3, max: 4 }), `${id} groupSize`);
        assert.equal(s.targetLevel, 'B1-B2', `${id} targetLevel`);
    }
});

test('4. the kit\'s team-rules line keeps its group-size prefix for every scenario', () => {
    for (const s of catalogue()) {
        const prefix = s.groupSize ? `${s.groupSize.min}–${s.groupSize.max} · ` : '';
        assert.notEqual(prefix, '', `${s.id}: the "3–4 ·" prefix is dropped when groupSize is undefined`);
    }
});
