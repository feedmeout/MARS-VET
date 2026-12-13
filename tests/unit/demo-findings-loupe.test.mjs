/**
 * The open demo never says a clue's expectedDiagnosis, the text the AR loupe
 * deliberately never shows a student.
 *
 * The demo and the printed slips match the loupe: where the loupe shows a finished
 * sentence (pre + the right word + post, scene-viewer.html buildSentence) or the
 * clue's label, the demo uses the same. Each simulated teammate says one line, as
 * speech, the way a teammate in class tells one key fact (app.js
 * _renderDemoTeamShared, the line from js/briefing-v3.js saidLine), instead of
 * listing findings under "What your team shared". The rule binds everywhere:
 * nothing the demo says for a teammate is a clue's expectedDiagnosis, on the
 * writing page or in the station page's team block.
 *
 * Executed for real: the said line runs in node:vm on the real catalogue, for every
 * station, every role and both languages.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();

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
