/**
 * The open demo's writing page never shows a clue's expectedDiagnosis, the
 * text the AR loupe deliberately never shows a student.
 *
 * What was wrong (3 Dec 2026): app.js _demoTeammateFindings listed each
 * clue's expectedDiagnosis under "Found in the scene" on the writing page.
 * The owner decided then that the demo and the printed slips must match the
 * loupe, and the list became the loupe's finished sentence (pre + the right
 * word + post, scene-viewer.html buildSentence), or the clue's label where the
 * scene had no sentence (_demoClueSentence, _demoLoadSceneConfig).
 *
 * REWRITTEN 7 Dec 2026 (the owner's phone test, seam READING-LOAD): the
 * writing page lost the list. "What your team shared" with each teammate's
 * piece and findings was a wall of text, and the owner's decision of that day
 * is that each simulated teammate says one line, as speech, the way a
 * teammate in class tells one key fact (app.js _renderDemoTeamShared, the
 * line from js/briefing-v3.js saidLine). The rule this pin existed for still
 * binds, more widely: nothing the demo says for a teammate is a clue's
 * expectedDiagnosis, on the writing page or in the station page's team block.
 * The three helpers that built the list are gone with it.
 *
 * Executed for real: the said line runs in node:vm on the real catalogue,
 * for every station, every role and both languages.
 *
 * Fails against the unmodified tree: 2 of 2 (the helpers were there, and
 * the said line did not exist).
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
const APP = read('ar-app/app.js');

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const text = (v, lang) => (v == null ? '' : (typeof v === 'string' ? v : (v[lang] || v.en || '')));

/** The catalogue and the station page's modules in one realm. */
function realm() {
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} },
        document: { addEventListener() {}, getElementById: () => null },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js',
        'js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    const seen = new Set();
    const scenarios = [];
    for (const sector of Object.keys(ctx.SCENARIOS_DATA)) {
        for (const s of ctx.SCENARIOS_DATA[sector].scenarios) {
            if (seen.has(s.id)) continue;
            seen.add(s.id);
            scenarios.push(s);
        }
    }
    return { ctx, scenarios };
}

test('1. the writing page lists no findings: the helpers that built "Found in the scene" are gone', () => {
    for (const name of ['_demoTeammateFindings', '_demoClueSentence', '_demoLoadSceneConfig', '_demoPieceHTML']) {
        assert.equal(APP.indexOf('\n    ' + name + '('), -1, name + ' is gone');
    }
    assert.doesNotMatch(APP, /demoFoundInScene|What your team shared/, 'and their words');
    // The demo's team lines come from the said line, one per teammate.
    assert.match(APP, /BV\.saidLine\(BM\.forRole\(loc, role, 'en'/);
});

test('2. no line the demo says for a teammate is a clue\'s expectedDiagnosis, at any station, in either language', () => {
    const { ctx, scenarios } = realm();
    const BM = ctx.MARSVET_BriefModel;
    const said = ctx.MarsBriefingV3.saidLine;
    let lines = 0;
    for (const s of scenarios) {
        s.locations.forEach((loc, li) => {
            const spots = (loc.content && loc.content.hotspots) || loc.hotspots || [];
            for (const lang of ['en', 'el']) {
                const diagnoses = spots.map((h) => text(h.expectedDiagnosis, lang).trim()).filter((d) => d.length > 12);
                for (const role of ROLES) {
                    const m = BM.forRole(loc, role, lang);
                    if (BM.isEmpty(m)) continue;
                    const line = said(m);
                    if (!line) continue;
                    lines++;
                    for (const d of diagnoses) {
                        assert.ok(!line.includes(d) && !d.includes(line), `${s.id} #${li} ${lang} ${role}: "${line}" is an expectedDiagnosis`);
                    }
                }
            }
        });
    }
    assert.ok(lines >= 200, 'the walk said ' + lines + ' lines');
});
