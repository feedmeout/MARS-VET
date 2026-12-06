/**
 * The PAPER arm's printed kit for HVAC weeks 5 and 6 was blank.
 *
 * Four locations in the shipped catalogue still use the ORIGINAL authoring
 * shape: hvac-refrigeration-05 (both stations) and hvac-refrigeration-06 (both
 * stations). They author vocabulary and role instructions at the LOCATION
 * level rather than under `content`, and writingTask.prompt /
 * .lowScaffolding rather than .instruction / .scaffolding.{low,high}.
 *
 * app.js repaired that at runtime, so the AR arm never saw a problem. hub.html
 * generates the paper station kit and does NOT load app.js, so it read the
 * modern keys off the catalogue and found nothing: no writing task, no
 * scaffolding hints, no role task steps, and — because the word bank is built
 * by walking loc.content.vocabulary across every location — no vocabulary
 * sheet either.
 *
 * That is the last third of the intervention, on one of the two IVs. The AR
 * arm got the full material and the paper arm got a blank sheet, which is a
 * manipulation failure rather than a formatting bug.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const require_ = createRequire(import.meta.url);

const HUB = read('ar-app/hub.html');
const INDEX = read('ar-app/index.html');
const APP = read('ar-app/app.js');
const SW = read('ar-app/sw.js');
const normalize = require_(resolve(root, 'ar-app/js/scenario-normalize.js'));

/** The four legacy locations, loaded from the real catalogue. */
function legacyScenarios() {
    const src = read('ar-app/scenarios-hvac.js');
    // The file writes window.SCENARIOS_DATA['hvac-refrigeration'].
    const win = {};
    new Function('window', src)(win);
    const spec = win.SCENARIOS_DATA && win.SCENARIOS_DATA['hvac-refrigeration'];
    assert.ok(spec && Array.isArray(spec.scenarios) && spec.scenarios.length > 0,
        'the HVAC catalogue must load — an empty list would make every case below vacuous');
    return spec.scenarios.filter((s) =>
        s.id === 'hvac-refrigeration-05' || s.id === 'hvac-refrigeration-06');
}

test('the four legacy locations really are still in the catalogue', () => {
    // If they are ever re-authored in the modern shape the test should be the
    // thing that says so, rather than the fix silently becoming a no-op.
    const found = legacyScenarios();
    assert.equal(found.length, 2, 'hvac-refrigeration-05 and -06');
    const legacyLocs = found.flatMap((s) => s.locations)
        .filter((l) => l.roleSpecificInstructions || l.vocabulary
            || (l.writingTask && (l.writingTask.prompt || l.writingTask.lowScaffolding)));
    assert.equal(legacyLocs.length, 4, 'both stations of each');
});

test('normalising fills exactly what the print kit reads', () => {
    for (const scenario of legacyScenarios()) {
        normalize(scenario);
        for (const loc of scenario.locations) {
            const c = loc.content || {};
            assert.ok(Array.isArray(c.vocabulary) && c.vocabulary.length > 0,
                `${scenario.id}/${loc.id}: the word bank walks content.vocabulary`);
            assert.ok(c.roleInstructions && Object.keys(c.roleInstructions).length > 0,
                `${scenario.id}/${loc.id}: the role strips read content.roleInstructions`);
            const t = loc.writingTask;
            if (t) {
                assert.ok(t.instruction, `${scenario.id}/${loc.id}: the mat prints writingTask.instruction`);
                assert.ok(t.type, `${scenario.id}/${loc.id}: type is required downstream`);
                assert.ok(t.scaffolding && (t.scaffolding.low || t.scaffolding.high),
                    `${scenario.id}/${loc.id}: the hints block reads scaffolding.{low,high}`);
            }
        }
    }
});

test('a modern scenario is untouched, and the repair is idempotent', () => {
    const modern = {
        locations: [{
            content: { vocabulary: [{ term: 'a' }], roleInstructions: { navigator: 'n' } },
            writingTask: { type: 'report', instruction: { en: 'i' }, scaffolding: { low: { hints: ['h'] } } },
        }],
    };
    const before = JSON.stringify(modern);
    assert.equal(JSON.stringify(normalize(modern)), before, 'nothing to fill, nothing changed');
    const legacy = legacyScenarios()[0];
    const once = JSON.stringify(normalize(legacy));
    assert.equal(JSON.stringify(normalize(legacy)), once, 'running twice is a no-op');
});

test('both pages load the normaliser, after the data and before the readers', () => {
    for (const [name, page] of [['index.html', INDEX], ['hub.html', HUB]]) {
        const data = page.lastIndexOf('scenarios-tourism.js');
        const norm = page.indexOf('js/scenario-normalize.js');
        assert.notEqual(norm, -1, `${name} must load the normaliser`);
        assert.ok(data < norm, `${name}: it must come after the scenario data`);
    }
    // hub.html still does not load app.js — that is the whole reason the module
    // exists, and if it ever did, the test should be revisited rather than
    // silently passing for a new reason.
    assert.equal((HUB.match(/src="app\.js"/g) || []).length, 0);
    assert.equal((INDEX.match(/src="app\.js"/g) || []).length, 1);
});

test('the print kit normalises before it walks the locations', () => {
    const at = HUB.indexOf('async function generateCaseMats(');
    assert.notEqual(at, -1);
    const body = HUB.slice(at, at + 3000);
    const norm = body.indexOf('MARSVET_normalizeScenarioShape');
    const firstRead = body.indexOf('scenario.locations');
    assert.notEqual(norm, -1, 'the kit generator must repair the shape');
    assert.ok(norm < firstRead, 'and it must do so before reading any location');
});

test('app.js delegates rather than keeping a second copy', () => {
    assert.match(APP, /window\.MARSVET_normalizeScenarioShape\(scenario\)/);
    // The old inline body must be gone — two copies of the normaliser is
    // exactly the drift that produced the defect.
    assert.ok(!/if \(!content\.roleInstructions && location\.roleSpecificInstructions\)/.test(APP),
        'app.js must not still carry the body');
});

test('the module is precached, like every other parser-blocking script', () => {
    assert.match(SW, /'\/js\/scenario-normalize\.js'/);
});
