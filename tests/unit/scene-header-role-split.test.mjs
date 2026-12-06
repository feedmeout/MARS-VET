/**
 * A scene module's "Role split" header contradicted the catalogue.
 *
 * tourism-01_tourism_01_loc1.js documents, "from the location's
 * roleVisibility", which role sees which clue. It said the narrator sees only
 * pms_room_conflict (1) and the recorder holds passport_verification (4
 * clues). The canonical data gives passport_verification to [narrator,
 * critic] and keycard_dispenser_ready to [narrator, recorder]: the narrator
 * sees 3 clues and the recorder 3, and the passport is the NARRATOR's. The
 * runtime reads the data, so students were unaffected — but the module's header is
 * the authoring map for the information jigsaw, and it was wrong on the one
 * property it exists to record.
 *
 * Fixed: the two lines. And so it cannot drift again, every scene module
 * that carries a "Role split" header is now checked against the catalogue —
 * every id claimed for a role, and the count where the header states one.
 *
 * Headers come in three hand-written shapes (comma lists with counts, comma
 * lists without, "shared + exclusive" pairs), and the parser accepts all
 * three; a module without such a header is simply not checked.
 *
 * Fails against the unmodified tree: tourism-01_tourism_01_loc1 (1 of 10).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

/** The real split catalogue, loaded the way the pages load it. */
function catalogue() {
    const ctx = { console: { log() {}, warn() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx);
    }
    const byId = new Map();
    for (const bucket of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios || []) byId.set(s.id, s);
    }
    return byId;
}

/** role → { ids: Set, count: number|null } parsed from a module's header, or null. */
function parseRoleSplit(src) {
    const head = src.slice(0, src.indexOf('(function'));
    const at = head.indexOf('Role split');
    if (at === -1) return null;
    const section = head.slice(at).split(/\n \*\s*\n/)[0];      // up to the first blank ` *` line
    const out = {};
    let cur = null;
    for (const raw of section.split('\n')) {
        const line = raw.replace(/^\s*\*\s?/, '');
        const m = new RegExp('^\\s*(' + ROLES.join('|') + ')\\s+→\\s+(.*)$').exec(line);
        if (m) { cur = m[1]; out[cur] = m[2]; continue; }
        if (cur && /^\s{4,}[a-z_0-9]/.test(line) && !/→/.test(line)) { out[cur] += ' ' + line.trim(); continue; }
        cur = null;
    }
    for (const role of Object.keys(out)) {
        let text = out[role];
        let count = null;
        const cm = /\((\d+)\)\s*$/.exec(text);
        if (cm) { count = Number(cm[1]); text = text.slice(0, cm.index); }
        const ids = text.replace(/\(shared\)/g, '').split(/[,+]/).map((s) => s.trim()).filter(Boolean);
        out[role] = { ids: new Set(ids), count };
    }
    return Object.keys(out).length ? out : null;
}

const DATA = catalogue();
const dir = resolve(repo, 'ar-app/js/ar-scenes');
const modules = readdirSync(dir).filter((f) => f.endsWith('.js')).sort();

let checked = 0;
for (const file of modules) {
    const src = readFileSync(resolve(dir, file), 'utf8');
    const split = parseRoleSplit(src);
    if (!split) continue;
    checked++;
    test(`${file} — the Role split header matches the catalogue`, () => {
        const scenarioId = /scenarioId:\s*'([^']+)'/.exec(src)[1];
        const locationId = /locationId:\s*'([^']+)'/.exec(src)[1];
        const scen = DATA.get(scenarioId);
        assert.ok(scen, scenarioId + ' is in the catalogue');
        const loc = scen.locations.find((l) => l.id === locationId);
        assert.ok(loc, locationId + ' is a location of ' + scenarioId);
        const actual = {};
        for (const role of ROLES) actual[role] = new Set();
        for (const h of loc.content.hotspots || []) {
            for (const role of h.roleVisibility || ROLES) actual[role].add(h.id);
        }
        for (const role of ROLES) {
            assert.ok(split[role], `${role} line present`);
            assert.deepEqual([...split[role].ids].sort(), [...actual[role]].sort(),
                `${role}: header vs roleVisibility`);
            if (split[role].count != null) {
                assert.equal(split[role].count, actual[role].size, `${role}: stated count`);
            }
        }
    });
}

test('the guard actually covers the scene modules that carry a Role split header', () => {
    assert.ok(checked >= 9, `parsed ${checked} headers`);
});
