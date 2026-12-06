/**
 * The open demo's "Found in the scene" list (what a teammate's role found,
 * on the writing page) reads as the AR loupe's findings do, never as the
 * clue's expectedDiagnosis.
 *
 * What was wrong: app.js _demoTeammateFindings listed each clue's
 * expectedDiagnosis, the text the AR loupe deliberately never shows a
 * student. In the AR view a student's finding is the finished sentence the
 * loupe builds (the scene config's note: pre + the right word + post,
 * scene-viewer.html buildSentence), which the writing page lists for the
 * student's own clues. The owner decided (3 Dec 2026) that the demo and the
 * printed slips must match the loupe.
 *
 * The fix: a teammate's finding is the clue's loupe sentence in the language
 * in use (_demoClueSentence, from window.AR_SCENES), or the clue's label
 * where the scene has no sentence for it; the demo loads the station's scene
 * config when it lists them (_demoLoadSceneConfig).
 *
 * Executed for real: the three methods run in node:vm on the real catalogue,
 * the real scene configs and the real visibility predicate.
 *
 * Fails against the unmodified tree: 3 of 3 (the list was the expected
 * diagnoses, and the two helpers did not exist).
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
const APP = read('ar-app/app.js');

/** A class method of `src` ("    name(args) { … }"), as object-literal source (brace-matched). */
function methodSource(src, name) {
    const start = src.indexOf('\n    ' + name + '(');
    assert.notEqual(start, -1, `${name} must exist`);
    let i = src.indexOf('{', start);
    let depth = 0, inStr = null;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = src.indexOf('\n', i); continue; }
        if (c === '/' && n === '*') { i = src.indexOf('*/', i) + 1; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return src.slice(start + 5, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${name}`);
}

/** The catalogue, the scene configs, the visibility predicate and the three methods, in one realm. */
function realm({ withScenes = true } = {}) {
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} },
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setTimeout: () => 0, clearTimeout() {}, Date, Math, JSON, Promise,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js', 'js/role-marker.js',
        'js/ar-hotspots.js', 'js/condition-system.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    if (withScenes) {
        for (const f of readdirSync(resolve(repo, 'ar-app/js/ar-scenes')).filter((x) => x.endsWith('.js'))) {
            vm.runInContext(read('ar-app/js/ar-scenes/' + f), ctx, { filename: f });
        }
    }
    // The open demo, a role-divided class with no arm.
    ctx.MARSVET_DEMO_SIMULATED_TEAM = true;
    ctx.MARSVET_DEMO_FOLLOWS_CLASS_INFO = true;
    vm.runInContext('globalThis.__app = {' + ['_demoTeammateFindings', '_demoClueSentence', '_visibilityCondition', 'getText']
        .map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
    const scenarios = [];
    for (const sector of Object.keys(ctx.SCENARIOS_DATA)) scenarios.push(...ctx.SCENARIOS_DATA[sector].scenarios);
    return { ctx, app: ctx.__app, scenarios };
}

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const text = (v, lang) => (v == null ? '' : (typeof v === 'string' ? v : (v[lang] || v.en || '')));

test('no expectedDiagnosis reaches the demo\'s list, at any station, for any pair of roles, in either language', () => {
    const { app, scenarios } = realm();
    let listed = 0;
    for (const s of scenarios) {
        s.locations.forEach((loc, li) => {
            const spots = (loc.content && loc.content.hotspots) || loc.hotspots || [];
            for (const lang of ['en', 'el']) {
                const diagnoses = spots.map((h) => text(h.expectedDiagnosis, lang).trim()).filter((d) => d.length > 12);
                for (const me of ROLES) {
                    Object.assign(app, { currentScenario: s, currentLocationIndex: li, currentLanguage: lang, currentRole: me, teamId: null,
                        _getEffectiveRoles: () => [me] });
                    for (const mate of ROLES.filter((r) => r !== me)) {
                        for (const f of app._demoTeammateFindings(mate)) {
                            listed++;
                            for (const d of diagnoses) {
                                assert.ok(!f.includes(d) && !d.includes(f) || f === text(spots.find((h) => text(h.expectedDiagnosis, lang).trim() === d).label, lang),
                                    `${s.id} #${li} ${lang} ${me}/${mate}: "${f}" is an expectedDiagnosis`);
                            }
                        }
                    }
                }
            }
        });
    }
    assert.ok(listed > 100, 'the demo lists teammates\' findings: ' + listed);
});

test('a teammate\'s finding is the loupe\'s finished sentence, in the language in use', () => {
    const { app, scenarios } = realm();
    const week0 = scenarios.find((s) => s.id === 'week0-ministry-01');
    Object.assign(app, { currentScenario: week0, currentLocationIndex: 0, currentRole: 'navigator', teamId: null, _getEffectiveRoles: () => ['navigator'] });
    app.currentLanguage = 'en';
    const en = app._demoTeammateFindings('narrator');
    assert.ok(en.includes('The empty frame is reserved for the next certified team.'), JSON.stringify(en));
    assert.ok(!en.some((f) => /engraving underneath reads/.test(f)), 'not the expected diagnosis');
    app.currentLanguage = 'el';
    const el = app._demoTeammateFindings('narrator');
    assert.ok(el.length === en.length && el.every((f) => /[Ͱ-Ͽ]/.test(f)), 'Greek sentences: ' + JSON.stringify(el));
    // The sentence is the scene viewer's: pre + the right word + post.
    const v = app._demoClueSentence('licence_wall');
    assert.equal(v, el.find((f) => f.startsWith(v.slice(0, 10))));
});

test('without the scene\'s sentence a finding is the clue\'s label, never its diagnosis', () => {
    const { app, scenarios } = realm({ withScenes: false });
    const week0 = scenarios.find((s) => s.id === 'week0-ministry-01');
    Object.assign(app, { currentScenario: week0, currentLocationIndex: 0, currentLanguage: 'en', currentRole: 'navigator', teamId: null,
        _getEffectiveRoles: () => ['navigator'] });
    const spots = week0.locations[0].content.hotspots;
    const labels = spots.map((h) => text(h.label, 'en'));
    const found = app._demoTeammateFindings('narrator');
    assert.ok(found.length > 0);
    for (const f of found) assert.ok(labels.includes(f), `"${f}" is a clue label`);
    assert.equal(app._demoClueSentence('licence_wall'), '');
});
