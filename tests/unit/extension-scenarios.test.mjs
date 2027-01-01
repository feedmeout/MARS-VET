/**
 * Extension scenarios: the library's content outside the six-week sequence.
 *
 * The study's paper says "the content gaps the participants named informed an
 * extension of the scenario inventory", and keeps "Twelve scenarios were authored,
 * six per specialisation" and the count of 124 observation tasks. There is one
 * extension scenario per specialisation, two stations each, in the library but
 * outside the six-week sequence. An extension scenario is a catalogue entry with
 * `extension: true` and no `week`; the inventory pins elsewhere in the suite leave
 * such entries out explicitly, so the checks below hold every extension scenario
 * to the rules those pins hold the twelve to:
 *   1. it sits outside the sequence: no week, no prerequisite, an id no export
 *      parses as a week, and the twelve plus training unchanged;
 *   2. it has the full shape of a built-in scenario, bilingual throughout;
 *   3. each station carries the four roles' briefings, all six perspective
 *      facets, gradeable role-exclusive detail and a tiered vocabulary that the
 *      pronunciation dictionary covers. The two authoring keys (each tone word and
 *      each overlay key) are written in the keys' format and are ones the twelve
 *      scenarios of the sequence use too, so an extension cannot introduce a key
 *      nothing else knows (the station page draws no "Tone" line or AR overlay
 *      chips, but the data keys stay in the catalogue and in the exports);
 *   4. each writing task has HIGH and LOW scaffolding, an aligned answer key whose
 *      every alternative grades itself correct, and a worked example;
 *   5. every observation task pairs a two-option judgement with a Finding Builder
 *      cloze, every wrong choice carries authored feedback, and the withheld word
 *      appears nowhere on the scene or in the feedback;
 *   6. the scenes are registered wherever the built-in scenes are;
 *   7. a teacher reaches it from the hub (Session tab, print kit at the fuller
 *      support or, for a class in weeks 4-6, the lighter), no week resolver ever
 *      picks it, and the student app drops into it when the session names it;
 *   8. it runs its writing at the class week's scaffolding level, counts in
 *      grading and the leaderboard like curricular content, and is skipped by the
 *      course-completion check.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { readSource, appSource, hubSource, withMV } from './source.mjs';
import { printSet } from './print-set.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const require = createRequire(import.meta.url);

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const SECTOR_FILES = ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js'];

// ── loaders ────────────────────────────────────────────────────────────────

/** The split catalogue and its helpers, loaded the way the pages load them. */
function loadWorld(extra = []) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, RegExp, module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of [...SECTOR_FILES, ...extra]) vm.runInContext(read(f), ctx, { filename: f });
    return ctx;
}
const W = loadWorld(['ar-app/js/role-marker.js', 'ar-app/js/decision-text.js']);
const DATA = W.SCENARIOS_DATA;
const ALL = Object.entries(DATA).flatMap(([bucket, b]) => (b.scenarios || []).map((sc) => ({ bucket, sc })));
const EXT = ALL.filter(({ sc }) => sc.extension === true);
const SEQ = ALL.filter(({ sc }) => sc.extension !== true);
/** The tone words and overlay keys the sequence's perspectives are authored with. */
const SEQ_KEYS = (() => {
    const tone = new Set();
    const overlays = new Set();
    for (const { sc } of SEQ) {
        for (const loc of sc.locations || []) {
            const np = (loc.content && loc.content.narrativePerspectives) || loc.narrativePerspectives || {};
            for (const p of Object.values(np)) {
                String((p && p.emotionalTone) || '').split('_').filter(Boolean).forEach((w) => tone.add(w));
                (((p && p.arVisuals) || {}).overlays || []).forEach((k) => overlays.add(k));
            }
        }
    }
    return { tone, overlays };
})();
/** Every case below starts here, so none passes vacuously on a catalogue without extensions. */
const someExtensions = () => assert.ok(EXT.length >= 1 && typeof W.isExtensionScenario === 'function',
    'the catalogue carries no extension scenario');

/** Every scene config, by scenario id. */
function loadScenes() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    withMV(vm.createContext(ctx));
    const files = [];
    for (const { sc } of EXT) {
        for (const loc of sc.locations) {
            const f = `ar-app/js/ar-scenes/${sc.id}_${loc.id}.js`;
            assert.ok(existsSync(resolve(repo, f)), `${f} exists`);
            files.push(f);
            vm.runInContext(read(f), ctx, { filename: f });
        }
    }
    return { scenes: ctx.window.AR_SCENES || {}, files };
}
const { scenes: SCENES, files: SCENE_FILES } = loadScenes();

/** A function or method, brace-matched from its signature, strings and comments aware. */
function fn(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, `${sig} moved`);
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1);
}

/** A vm-realm value as a plain host value, for deep comparisons. */
const plain = (x) => JSON.parse(JSON.stringify(x));
/** ResearchConfig, loaded the way the pages load it. */
function researchConfig() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, module: undefined };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/research-config.js'), ctx, { filename: 'research-config.js' });
    return vm.runInContext('ResearchConfig', ctx);
}

const isPair = (o) => !!o && typeof o === 'object' && typeof o.en === 'string' && typeof o.el === 'string'
    && o.en.trim() !== '' && o.el.trim() !== '';
const GREEK = /[Ͱ-Ͽἀ-῿]/;
/** A real translation: both sides present, the Greek written in Greek and not a copy. */
const translated = (o) => isPair(o) && o.el !== o.en && GREEK.test(o.el);
const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (t) => t.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
/** A text's headings: its upper-case lines, cut at a bracket or a colon. */
const headings = (text) => text.split('\n')
    .map((l) => l.trim().replace(/\s*\(.*$/, '').replace(/:.*$/, '').trim())
    .filter((l) => l.length > 3 && /[A-Z]{3}/.test(l) && l === l.toUpperCase() && !/_{3}/.test(l));
const svgText = (rel) => [...read(rel).matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]).join(' \n ');

// ── 1. outside the sequence ────────────────────────────────────────────────

test('the library holds the Tourism and HVAC extension scenarios, outside the six-week sequence', () => {
    someExtensions();
    const tourism = EXT.filter(({ bucket }) => bucket === 'tourism').map(({ sc }) => sc.id);
    assert.deepEqual(tourism, ['tourism-x1'], 'one Tourism extension scenario, in the Tourism bucket');
    const hvac = EXT.filter(({ bucket }) => bucket === 'hvac-refrigeration').map(({ sc }) => sc.id);
    assert.deepEqual(hvac, ['hvac-refrigeration-x1'], 'one HVAC extension scenario, in the HVAC bucket');
    for (const { bucket, sc } of EXT) {
        const where = `${bucket}/${sc.id}`;
        assert.equal(W.isExtensionScenario(sc), true, where);
        assert.ok(sc.week == null, `${where}: an extension scenario has no week`);
        assert.notEqual(sc.practice, true, `${where}: and is not the training scenario`);
        assert.equal(sc.prerequisite, null, `${where}: and needs no earlier week`);
        // The research export falls back to parsing a week out of the id; an
        // extension id must not read as one.
        assert.ok(!/week[_-]?(\d+)/i.test(sc.id) && !/-0?(\d)$/.test(sc.id), `${where}: id parses as no week`);
    }
    for (const { sc } of SEQ) assert.equal(W.isExtensionScenario(sc), false, `${sc.id} is in the sequence`);
    // The sequence is unchanged: the twelve and training, weeks 0-6 in each specialisation.
    assert.equal(new Set(SEQ.map(({ sc }) => sc.id)).size, 13, 'twelve scenarios and the training scenario');
    for (const bucket of ['hvac-refrigeration', 'tourism']) {
        const weeks = SEQ.filter((x) => x.bucket === bucket).map(({ sc }) => sc.week).sort();
        assert.deepEqual(weeks, [0, 1, 2, 3, 4, 5, 6], bucket);
    }
});

// ── 2. the full shape ──────────────────────────────────────────────────────

const TOP = ['id', 'version', 'sector', 'specialization', 'templateType', 'name', 'description',
    'narrativeFlow', 'targetLevel', 'cefrVariants', 'estimatedDuration', 'groupSize', 'scaffoldingLevel',
    'languageFocus', 'characters', 'collaborativeRoles', 'locations', 'phases', 'collaborationSettings',
    'decisionPoints'];

test('an extension scenario has the full shape of a built-in scenario, bilingual throughout', () => {
    someExtensions();
    assert.ok(EXT.length >= 1);
    const RC = researchConfig();
    for (const { sc } of EXT) {
        for (const k of TOP) assert.ok(k in sc, `${sc.id}: ${k}`);
        assert.ok(translated(sc.name) && translated(sc.description), `${sc.id}: name and description`);
        assert.equal(sc.locations.length, RC.STATIONS_PER_SESSION, `${sc.id}: two stations`);
        assert.deepEqual(plain(sc.phases.map((p) => [p.id, p.duration])), [['discovery', 4], ['sharing', 11], ['output', 5]]);
        for (const p of sc.phases) assert.ok(translated(p.name) && translated(p.description), `${sc.id} phase ${p.id}`);
        // CEFR content model: all four levels, in full, the tiers rising.
        assert.deepEqual(Object.keys(sc.cefrVariants), ['A1', 'A2', 'B1', 'B2']);
        for (const l of ['A1', 'A2', 'B1', 'B2']) assert.equal(W.isCEFRVariant(sc.cefrVariants[l]), true, `${sc.id} ${l}`);
        assert.deepEqual(['A1', 'A2', 'B1', 'B2'].map((l) => sc.cefrVariants[l].vocabularyTier), ['A2', 'A2', 'B1', 'B2']);
        assert.deepEqual(Object.keys(sc.collaborativeRoles).sort(), [...ROLES].sort());
        assert.ok(sc.characters.length >= 2, `${sc.id}: characters`);
        for (const c of sc.characters) {
            assert.ok(translated(c.role), `${sc.id}/${c.id}: role title is { en, el }`);
            for (const k of ['description', 'personality', 'goal', 'obstacle', 'keyInfo']) {
                assert.ok(translated(c[k]), `${sc.id}/${c.id}: ${k}`);
            }
        }
        // Two or three decision points, each at a station, every option answered.
        const locIds = sc.locations.map((l) => l.id);
        assert.ok(sc.decisionPoints.length >= 2 && sc.decisionPoints.length <= 3, `${sc.id}: 2-3 decision points`);
        for (const dp of sc.decisionPoints) {
            const where = `${sc.id}/${dp.id}`;
            assert.ok(locIds.includes(dp.location), `${where}: at a station`);
            assert.ok(translated(W.MARSVET_DecisionText.build(dp)), `${where}: both surfaces resolve the question`);
            assert.ok(dp.options.length >= 2, where);
            for (const o of dp.options) {
                assert.ok(translated(o.text) && translated(o.consequence), `${where}/${o.id}`);
                assert.ok(translated(dp.feedbackByOptionId[o.id]), `${where}/${o.id}: feedback`);
            }
            if (dp.correctAnswer) assert.ok(dp.options.some((o) => o.id === dp.correctAnswer), `${where}: correctAnswer`);
        }
        assert.ok(sc.locations.every((l) => sc.decisionPoints.some((dp) => dp.location === l.id)),
            `${sc.id}: a decision point at every station`);
    }
});

// ── 3. stations: briefings, perspectives, hotspots, vocabulary ─────────────

const HOTSPOT = ['id', 'label', 'observationPrompt', 'position', 'sceneX', 'sceneY', 'visualStyle',
    'roleVisibility', 'expectedDiagnosis', 'reportFieldKey', 'required', 'vocabularyLink'];

test('every station carries the four roles\' briefings and all six perspective facets', () => {
    someExtensions();
    for (const { sc } of EXT) {
        for (const loc of sc.locations) {
            const where = `${sc.id}/${loc.id}`;
            const c = loc.content;
            assert.ok(translated(loc.name) && translated(c.introduction) && translated(c.scenario), where);
            assert.ok(existsSync(resolve(repo, 'ar-app', loc.sceneImage)), `${where}: ${loc.sceneImage}`);
            for (const r of ROLES) {
                assert.ok(translated(c.roleInstructions[r]), `${where} ${r}: instructions`);
                const info = c.roleExclusiveInfo[r];
                assert.ok(translated(info), `${where} ${r}: exclusive info`);
                assert.match(info.en, new RegExp('^' + r.toUpperCase() + ' ONLY: '), `${where} ${r}: heading`);
                assert.match(info.el, /^ΜΟΝΟ [Α-Ω]+: /, `${where} ${r}: Greek heading`);
                for (const lang of ['en', 'el']) {
                    assert.doesNotMatch(W.MARSVET_RoleMarker.stripAll(info[lang]), /ONLY:|ΜΟΝΟ [Α-Ω]+:/, `${where} ${r} ${lang}: strips`);
                }
                const p = c.narrativePerspectives[r];
                for (const k of ['timeframe', 'witness', 'scene', 'keyDetail']) assert.ok(translated(p[k]), `${where} ${r}: ${k}`);
                // The last two facets are data keys: a
                // known tone and at least one known overlay, as the sequence writes them.
                assert.match(String(p.emotionalTone), /^[a-z]+(_[a-z]+)*$/, `${where} ${r}: tone key`);
                for (const w of p.emotionalTone.split('_')) assert.ok(SEQ_KEYS.tone.has(w), `${where} ${r}: tone ${w}`);
                assert.ok(p.arVisuals.overlays.length, `${where} ${r}: an AR overlay`);
                for (const k of p.arVisuals.overlays) {
                    assert.match(k, /^[a-z0-9]+(_[a-z0-9]+)*$/, `${where} ${r}: overlay key ${k}`);
                    assert.ok(SEQ_KEYS.overlays.has(k), `${where} ${r}: overlay ${k}`);
                }
            }
            assert.ok(c.hotspots.length >= 4, `${where}: hotspots`);
            const terms = new Set(sc.locations.flatMap((l) => l.content.vocabulary.map((v) => v.term)));
            for (const h of c.hotspots) {
                for (const k of HOTSPOT) assert.ok(k in h, `${where}/${h.id}: ${k}`);
                for (const k of ['label', 'observationPrompt', 'expectedDiagnosis']) assert.ok(translated(h[k]), `${where}/${h.id}: ${k}`);
                assert.ok(h.roleVisibility.length && h.roleVisibility.every((r) => ROLES.includes(r)), `${where}/${h.id}: roles`);
                assert.ok(terms.has(h.vocabularyLink), `${where}/${h.id}: the link names a term the scenario defines`);
            }
            for (const r of ROLES) {
                assert.ok(c.hotspots.some((h) => h.roleVisibility.includes(r)), `${where}: ${r} sees a clue`);
            }
            assert.ok(c.hotspots.some((h) => h.roleVisibility.length === 4), `${where}: a shared anchor`);
            assert.ok(c.hotspots.some((h) => h.roleVisibility.length < 4), `${where}: role-gated clues`);
        }
    }
});

test('every vocabulary entry carries a CEFR tier and a dictionary entry with its definition verbatim', () => {
    someExtensions();
    const spec = JSON.parse(read('ar-app/js/vocab-spec.json'));
    const dict = new Map(Object.values(spec.dict).map((v) => [v.en.toLowerCase(), v]));
    // A term shared with the twelve keeps their tier and definition.
    const elsewhere = new Map();
    for (const { sc } of SEQ) {
        for (const loc of sc.locations) {
            for (const v of (loc.content && loc.content.vocabulary) || loc.vocabulary || []) {
                elsewhere.set(v.term.toLowerCase(), v);
            }
        }
    }
    for (const { sc } of EXT) {
        for (const loc of sc.locations) {
            const vocab = loc.content.vocabulary;
            assert.ok(vocab.length >= 6, `${sc.id}/${loc.id}: a word bank`);
            for (const v of vocab) {
                const where = `${sc.id}/${loc.id} "${v.term}"`;
                assert.ok(['A2', 'B1', 'B2'].includes(v.cefr), `${where}: tier`);
                assert.ok(translated(v.definition), `${where}: definition`);
                assert.equal(typeof v.example, 'string', `${where}: example`);
                const d = dict.get(v.term.toLowerCase());
                assert.ok(d, `${where}: in vocab-spec.json`);
                assert.equal(d.def.en, v.definition.en, `${where}: dictionary definition verbatim`);
                assert.ok(GREEK.test(d.el) && /^\/.+\/$/.test(d.ipa), `${where}: Greek term and IPA`);
                const other = elsewhere.get(v.term.toLowerCase());
                if (other) {
                    assert.equal(v.cefr, other.cefr, `${where}: same tier as in the sequence`);
                    assert.equal(v.definition.en, other.definition.en, `${where}: same definition as in the sequence`);
                }
            }
            // Every level's word bank offers something.
            for (const l of ['A1', 'A2', 'B1', 'B2']) {
                assert.ok(W.getCEFRWordBankTerms(loc, W.getCEFRVariant(sc, l).vocabularyTier).length, `${sc.id}/${loc.id} ${l}`);
            }
        }
    }
});

test('every station\'s role-exclusive detail yields grading requirements for all four roles', () => {
    someExtensions();
    const storage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    const document = { readyState: 'loading', addEventListener() {}, getElementById() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; }, body: {}, documentElement: {} };
    const window = { document, addEventListener() {}, dispatchEvent() {}, localStorage: storage,
        location: { search: '' }, navigator: { userAgent: 'node' } };
    window.window = window;
    const ctx = withMV(vm.createContext({ console: { log() {}, warn() {}, error() {} }, window, document,
        localStorage: storage, sessionStorage: storage, navigator: window.navigator, location: window.location,
        setTimeout, clearTimeout, setInterval, clearInterval, alert() {}, URLSearchParams,
        CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } } }));
    vm.runInContext(appSource(), ctx, { filename: 'app.js' });
    const app = vm.runInContext('Object.create(MARSVETApp.prototype)', ctx);
    for (const { sc } of EXT) {
        for (const loc of sc.locations) {
            const req = app.extractRequiredInfoElements(loc);
            // A role's piece holds at most two numbers since the 9 Dec cut, so
            // two distinct terms is the floor; any one of them, written in the
            // report, counts the role's detail as integrated.
            for (const r of ROLES) {
                assert.ok(req[r] && req[r][0].terms.length >= 2, `${sc.id}/${loc.id} ${r}: distinctive terms`);
            }
        }
    }
});

// ── 4. writing ─────────────────────────────────────────────────────────────

test('each station\'s writing task has HIGH and LOW scaffolding, an aligned key and a worked example', () => {
    someExtensions();
    const AM = require(resolve(repo, 'ar-app/js/answer-match.js'));
    for (const { sc } of EXT) {
        const types = new Set();
        for (const loc of sc.locations) {
            const where = `${sc.id}/${loc.id}`;
            const t = loc.writingTask;
            types.add(t.type);
            assert.ok(t.type && t.genre && translated(t.instruction), `${where}: task`);
            const high = t.scaffolding.high, low = t.scaffolding.low;
            const blanks = (high.template.match(/_{3,}/g) || []).length;
            assert.ok(blanks >= 8, `${where}: a template to fill`);
            assert.equal(high.answers.length, blanks, `${where}: one key entry per blank`);
            let keyed = 0;
            high.answers.forEach((a, i) => {
                if (a === null) return;
                keyed++;
                assert.equal(['accept', 'num', 'range'].filter((k) => a[k] !== undefined).length, 1, `${where} [${i}]`);
                assert.ok(isPair(a.hint), `${where} [${i}]: bilingual hint`);
                if (a.accept) {
                    // ^ and $ mark where a wording has to stand and are no part of the answer.
                    for (const alt of AM.acceptAlternatives(a).map(alt => alt.replace(/^\^|\$$/g, ''))) {
                        assert.equal(AM.gradeAgainstSpec(a, alt), 'correct', `${where} [${i}]: "${alt}" grades itself correct`);
                    }
                }
            });
            assert.ok(keyed >= blanks / 2, `${where}: most blanks are keyed`);
            assert.ok(high.hints.length >= 2 && high.hints.every(translated), `${where}: HIGH hints`);
            assert.ok(low.hints.length >= 2 && low.hints.every(translated), `${where}: LOW hints`);
            // The worked example: English, 80 to 110 words, the task's own
            // headings, written out for a similar case.
            const ex = high.example;
            assert.equal(typeof ex, 'string', `${where}: example`);
            const n = words(ex);
            assert.ok(n >= 80 && n <= 110, `${where}: ${n} words`);
            assert.doesNotMatch(ex, GREEK, `${where}: English`);
            assert.doesNotMatch(ex, /_{3}/, `${where}: written out`);
            const own = headings(high.template), used = headings(ex);
            assert.ok(used.length >= 4 && used.every((h) => own.includes(h)), `${where}: the task's headings`);
        }
        assert.equal(types.size, sc.locations.length, `${sc.id}: a different genre at each station`);
    }
    const x1 = EXT.find(({ sc }) => sc.id === 'tourism-x1').sc;
    assert.deepEqual(plain(x1.locations.map((l) => l.writingTask.type)), ['management_response', 'service_recovery_note'],
        'a public reply to the review, then the internal service-recovery note');
    const hx1 = EXT.find(({ sc }) => sc.id === 'hvac-refrigeration-x1').sc;
    assert.deepEqual(plain(hx1.locations.map((l) => l.writingTask.type)), ['diagnostic_notes', 'customer_communication'],
        'the pressure-test record and snag list, then the commissioning status letter to the client');
});

// ── 5. observation tasks ───────────────────────────────────────────────────

test('every observation task pairs a two-option judgement with a Finding Builder cloze, with authored feedback', () => {
    someExtensions();
    for (const { sc } of EXT) {
        const reg = SCENES[sc.id];
        assert.ok(reg, `${sc.id}: scene configs registered`);
        sc.locations.forEach((loc, li) => {
            const cfg = reg[li];
            const where = `${sc.id}/${loc.id}`;
            assert.ok(cfg && reg[loc.id] === cfg && cfg.locationId === loc.id && cfg.locationIndex === li, `${where}: registered`);
            assert.ok(existsSync(resolve(repo, 'ar-app', cfg.targetImg)), `${where}: ${cfg.targetImg}`);
            for (const img of [loc.sceneImage, cfg.targetImg]) {
                assert.match(read('ar-app/' + img), /viewBox="0 0 1200 800"/, `${img}: the 1200×800 scene space`);
            }
            const ids = plain(loc.content.hotspots.map((h) => h.id));
            assert.deepEqual(Object.keys(cfg.visuals).sort(), [...ids].sort(), `${where}: a visual per hotspot`);
            assert.deepEqual(Object.values(cfg.visuals).map((v) => v.order).sort((a, b) => a - b),
                ids.map((_, i) => i + 1), `${where}: rings numbered 1..n`);
            const art = svgText('ar-app/' + loc.sceneImage) + '\n' + svgText('ar-app/' + cfg.targetImg);
            let tags = 0;
            for (const [id, v] of Object.entries(cfg.visuals)) {
                const at = `${where}#${id}`;
                const h = loc.content.hotspots.find((x) => x.id === id);
                for (const k of ['reading', 'observed', 'expected']) assert.ok(translated(v[k]) || isPair(v[k]), `${at}: ${k}`);
                // Judgement: two options, one accurate, the other explained.
                assert.ok(translated(v.judge.q), `${at}: judgement question`);
                assert.equal(v.judge.opts.length, 2, `${at}: two options`);
                assert.equal(v.judge.opts.filter((o) => o.ok).length, 1, `${at}: one accurate call`);
                // Finding Builder: the term withheld, its definition the clue, three words.
                const n = v.note;
                for (const k of ['term', 'gloss', 'pre', 'post', 'hint']) assert.ok(translated(n[k]), `${at}: note.${k}`);
                assert.equal(n.options.length, 3, `${at}: three-word bank`);
                const right = n.options.filter((o) => o.ok);
                assert.equal(right.length, 1, `${at}: one correct word`);
                assert.deepEqual(plain(right[0].word), plain(n.term), `${at}: the correct word is the withheld term`);
                const ans = n.term;
                const wrong = [...v.judge.opts.filter((o) => !o.ok).map((o) => ({ label: o.label, why: o.why })),
                    ...n.options.filter((o) => !o.ok).map((o) => ({ label: o.word, why: o.why }))];
                assert.equal(wrong.length, 3, `${at}: one wrong call and two distractors`);
                for (const w of wrong) {
                    assert.ok(translated(w.why), `${at}: feedback for "${w.label.en}"`);
                    assert.deepEqual(plain(Object.keys(w.why).sort()), ['el', 'en']);
                    assert.doesNotMatch(w.why.en, /\b(this|these)\b/i, `${at}: names the thing`);
                    for (const lang of ['en', 'el']) {
                        const text = fold(w.why[lang]).split(fold(w.label[lang])).join(' ');
                        assert.ok(!text.includes(fold(ans[lang])), `${at} [${lang}]: feedback prints "${ans[lang]}"`);
                    }
                }
                // Nothing the learner sees before the cloze prints its answer.
                const visible = [h.label, h.observationPrompt, v.reading, v.observed, v.expected, v.judge.q,
                    ...v.judge.opts.map((o) => o.label), n.gloss, n.pre, n.post, n.hint,
                    v.mark && v.mark.text].filter(Boolean);
                for (const lang of ['en', 'el']) {
                    for (const s of visible) assert.ok(!fold(s[lang]).includes(fold(ans[lang])), `${at} [${lang}]: "${s[lang]}" prints the answer`);
                }
                assert.ok(!fold(h.vocabularyLink).includes(fold(ans.en)), `${at}: the vocabulary chip prints the answer`);
                assert.ok(!fold(art).includes(fold(ans.en)), `${at}: the illustration prints "${ans.en}"`);
                if (v.mark && v.mark.text) {
                    tags++;
                    const t = v.mark.text;
                    assert.ok(isPair(t), `${at}: tag is { en, el }`);
                    const codesOnly = !t.en.split(/[^A-Za-z]+/).some((x) => x.length >= 2);
                    assert.ok(t.el !== t.en || codesOnly, `${at}: Greek tag copies "${t.en}"`);
                }
            }
            assert.ok(tags >= 1, `${where}: overlay tags`);
        });
    }
});

// ── 6. registration ────────────────────────────────────────────────────────

test('the extension scenes are registered wherever the built-in scenes are', () => {
    someExtensions();
    const viewer = read('ar-app/scene-viewer.html');
    const sw = read('ar-app/sw.js');
    const list = (name) => {
        const at = sw.indexOf(`const ${name} = [`);
        const body = sw.slice(at, sw.indexOf('];', at)).replace(/\/\/[^\n]*/g, '');
        return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    };
    const core = list('CACHE_FILES'), optional = list('OPTIONAL_CACHE_FILES');
    for (const f of SCENE_FILES) {
        const rel = f.replace(/^ar-app\//, '');
        assert.ok(viewer.includes(`<script src="${rel}"></script>`), `scene-viewer.html loads ${rel}`);
        assert.ok(core.includes('/' + rel), `sw.js precaches ${rel}`);
    }
    for (const { sc } of EXT) {
        sc.locations.forEach((loc, li) => {
            assert.ok(optional.includes('/' + loc.sceneImage), `sw.js caches ${loc.sceneImage}`);
            assert.ok(optional.includes('/' + SCENES[sc.id][li].targetImg), `sw.js caches the target`);
        });
        // The scenario card's thumbnail comes from the data, with no table entry.
        const ctx = { window: { SCENARIOS_DATA: DATA } };
        withMV(vm.createContext(ctx));
        vm.runInContext(fn(read('ar-app/js/ar-hotspots.js'), 'function getRealSceneThumbId(scenarioId) {')
            + '\nwindow.thumb = getRealSceneThumbId;', ctx);
        assert.equal(ctx.window.thumb(sc.id), sc.locations[0].sceneImage.replace(/^images\/scenes\/|\.svg$/g, ''));
        assert.equal(ctx.window.thumb('tourism-02'), 'tourism-02_tourism_02_loc1', 'the built-ins keep their entries');
        assert.equal(ctx.window.thumb('custom-1'), null);
    }
});

// ── 7. reachable from the library, absent from week sequencing ─────────────

const HUB = hubSource();

/** The hub's Session tab, run against the real catalogue for a class on `week`. */
function sessionTab(week, track = 'tourism', before = () => {}) {
    const el = () => ({ value: '', textContent: '', label: '', children: [], appendChild(c) { this.children.push(c); } });
    const select = el();
    Object.defineProperty(select, 'innerHTML', { set() { select.children = []; }, get() { return ''; } });
    const pane = { innerHTML: '' };
    const ctx = loadWorld(['ar-app/js/subjects-registry.js']);
    before(ctx.window);
    Object.assign(ctx, {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: {
            getElementById: (id) => (id === 'mc-sub-session' ? pane : id === 'mc-session-scenario-select' ? select : null),
            createElement: () => el(),
        },
        HubI18n: { getLanguage: () => 'en' },
        hubT: (key, fallback) => fallback,
        AppState: { getSelectedClassName: () => 'Class A' },
        getClasses: () => [{ name: 'Class A', week, track }],
        mcUpdateSessionUI() {},
    });
    vm.runInContext([
        fn(HUB, 'function scenarioSubjectLabel(scenario) {'),
        fn(HUB, 'function scenarioLibraryLabel(scenario) {'),
        fn(HUB, 'function hubScenarioName(scenario) {'),
        fn(HUB, 'function mcV2TrackToSpecialization(track) {'),
        fn(HUB, 'function mcV2ResolveScenarioForWeek(track, week) {'),
        // The class display rule the Session header uses, and the grouped
        // scenario dropdown with its per-class memory of the teacher's pick.
        fn(HUB, 'function mcClassRecord(name) {'),
        fn(HUB, 'function mcIsSandboxClass(cls) {'),
        fn(HUB, 'function mcShownClassName(name) {'),
        fn(HUB, 'function mcClassSubjectId(cls) {'),
        fn(HUB, 'function mcClassSectorLabel(cls) {'),
        fn(HUB, 'function mcClassSectorNote(cls) {'),
        fn(HUB, 'function mcClassWeekBadge(cls, opts) {'),
        fn(HUB, 'function mcClassLabelHtml(name, opts) {'),
        'var _mcScenarioChoice = Object.create(null);',
        fn(HUB, 'function mcV2FillScenarioSelect(scenarioSelect, className) {'),
        fn(HUB, 'function mcRenderSessionSubtab() {'),
        'window.render = mcRenderSessionSubtab; window.resolve = mcV2ResolveScenarioForWeek;',
    ].join('\n'), ctx);
    ctx.window.render();
    return { ctx, select };
}

test('a teacher can start a session on an extension scenario from the Session tab; no week pre-selects it', () => {
    someExtensions();
    const extIds = new Set(EXT.map(({ sc }) => sc.id));
    // Every scenario sits in a group: Training, the class's own sector, the
    // other sector, the Library. Every option reads "Week N · Title"; a
    // library scenario, which has no week, "Sector · Title".
    const groupsOf = (select) => select.children.filter((c) => c.children.length);
    const optionsOf = (group) => group.children;
    for (let week = 0; week <= 6; week++) {
        const { ctx, select } = sessionTab(week);
        assert.ok(!extIds.has(select.value), `week ${week} pre-selects ${select.value}`);
        assert.equal(select.value, ctx.window.resolve('tourism', week), `week ${week}: the week's own scenario`);
        const groups = groupsOf(select);
        assert.deepEqual(groups.map((g) => g.label), ['Training', 'Tourism & Hospitality', 'HVAC & Refrigeration', 'Library'],
            'a Tourism class lists its own sector first');
        const library = groups[3];
        assert.deepEqual(optionsOf(library).map((o) => o.value).sort(), [...extIds].sort(), 'every extension is offered');
        assert.ok(optionsOf(library).some((o) => o.textContent === 'Tourism & Hospitality · Four Out of Ten: Answering an Online Review'));
        // The weeks' own options: grouped, one label pattern, none an extension.
        const weeks = groups.slice(0, 3).flatMap(optionsOf);
        assert.ok(weeks.every((o) => !extIds.has(o.value)));
        assert.ok(weeks.every((o) => /^(Week \d|Training) · \S/.test(o.textContent)),
            'every week option reads "Week N · Title", Week 0 "Training · Title" (decision 15)');
        assert.ok(optionsOf(groups[0]).some((o) => o.value === 'week0-ministry-01'), 'Week 0 is under Training');
        assert.ok(optionsOf(groups[1]).some((o) => o.value === 'tourism-03'));
        // Nothing is left outside a group but the placeholder.
        assert.deepEqual(select.children.filter((c) => !c.children.length).map((o) => o.value), ['']);
    }
    // An HVAC class: its own sector first, the HVAC extension named by its subject.
    for (let week = 0; week <= 6; week++) {
        const { ctx, select } = sessionTab(week, 'hvac');
        assert.ok(!extIds.has(select.value), `hvac week ${week} pre-selects ${select.value}`);
        assert.equal(select.value, ctx.window.resolve('hvac', week), `hvac week ${week}: the week's own scenario`);
        const groups = groupsOf(select);
        assert.deepEqual(groups.map((g) => g.label), ['Training', 'HVAC & Refrigeration', 'Tourism & Hospitality', 'Library']);
        assert.ok(optionsOf(groups[3]).some((o) => o.textContent === 'HVAC & Refrigeration · The Commissioning: New Cold-Room Installation'));
    }
    // No week of either track resolves to an extension, in the hub or the live dashboard.
    const { ctx } = sessionTab(1);
    const DASH = read('ar-app/teacher-dashboard/dashboard.js');
    const dash = vm.runInContext('({' + [
        fn(DASH, '    _inferTrack(className) {'), fn(DASH, '    _trackToSpecialization(track) {'),
        fn(DASH, '    _resolveScenarioForClass(cls) {')].join(',\n') + '})', ctx);
    for (const track of ['tourism', 'hvac', 'hvac-refrigeration']) {
        for (let week = 0; week <= 8; week++) {
            const hub = ctx.window.resolve(track, week);
            const live = dash._resolveScenarioForClass({ name: 'Class A', week, track });
            assert.ok(!extIds.has(hub) && !extIds.has(live), `${track} week ${week}: ${hub} / ${live}`);
        }
    }
});

// The wizard tells a teacher "Start a lesson in its class, and the students who
// join get your story", but with the class on another week the field held Week 1
// of a ready subject. Fails with the hub as it was before that fix.
test('a class of a subject the teacher made pre-selects one of its own stories, whatever the week', () => {
    const own = 'subj-electricians';
    const story = (id, week) => ({ id, week, ownerUid: 't1', specialization: own, name: { en: id }, locations: [{}, {}] });
    const pick = (week, stories) => sessionTab(week, own, (w) => {
        w.SCENARIOS_DATA[own] = { name: { en: 'Electricians' }, scenarios: stories };
    }).select.value;
    assert.equal(pick(2, [story('custom-2', 2), story('custom-4', 4)]), 'custom-2', 'the week\'s own story');
    assert.equal(pick(1, [story('custom-2', 2), story('custom-4', 4)]), 'custom-2', 'none for the week: the next');
    assert.equal(pick(3, [story('custom-2', 2), story('custom-4', 4)]), 'custom-4');
    assert.equal(pick(6, [story('custom-2', 2), story('custom-4', 4)]), 'custom-4', 'past the last: the last');
    // None written, or not read yet on a slow line: the field held Week 1 of HVAC.
    for (const week of [1, 4]) assert.equal(pick(week, []), '', `no story of the subject in week ${week}`);
    assert.equal(pick(0, []), 'week0-ministry-01', 'the training is every class\u2019s');
});

// Start on the live page asks nothing about the story: for such a class it started
// Week 1 of a ready subject, and the map named that story's stations beforehand.
// Fails against the live page as it was before (hvac-refrigeration-01).
test('the live page starts no story of another subject for a class of a subject the teacher made', () => {
    const { ctx } = sessionTab(1);
    const DASH = read('ar-app/teacher-dashboard/dashboard.js');
    const dash = vm.runInContext('({' + [
        fn(DASH, '    _inferTrack(className) {'), fn(DASH, '    _trackToSpecialization(track) {'),
        fn(DASH, '    _resolveScenarioForClass(cls) {')].join(',\n') + '})', ctx);
    const story = (cls) => dash._resolveScenarioForClass({ name: 'Class A', ...cls });
    for (const week of [undefined, 1, 4, 6]) assert.equal(story({ track: 'subj-electricians', week }), null, `week ${week}`);
    assert.equal(story({ track: 'subj-electricians', week: 0 }), 'week0-ministry-01', 'the training is every class\u2019s');
    assert.equal(story({ track: 'tourism', week: 3 }), 'tourism-03');
    assert.ok(story({ week: 1 }), 'a class with no subject on record keeps the week\u2019s story');
});

test('the print kit lists an extension scenario under the library and labels its sheets', async () => {
    someExtensions();
    const ctx = loadWorld(['ar-app/js/subjects-registry.js']);
    // The list holds optgroups: `options`
    // reads them flat, each with the label of its group.
    const select = {
        innerHTML: '', children: [], appendChild(o) { this.children.push(o); },
        get options() { return this.children.flatMap((c) => (c.children ? c.children.map((o) => Object.assign(o, { group: c.label })) : [c])); },
    };
    Object.assign(ctx, {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: {
            getElementById: (id) => (id === 'cards-scenario-select' ? select : null),
            createElement: (tag) => (tag === 'optgroup' ? { label: '', children: [], appendChild(o) { this.children.push(o); } } : {}),
        },
        HubI18n: { getLanguage: () => 'en' },
        hubT: (key, fallback) => fallback,
        pmSyncPrintButtons() {},
    });
    vm.runInContext([fn(HUB, 'function scenarioSubjectLabel(scenario) {'), fn(HUB, 'function scenarioLibraryLabel(scenario) {'), fn(HUB, 'function hubScenarioName(scenario) {'),
        fn(HUB, 'function populateCardsScenarioDropdown() {'), 'window.populate = populateCardsScenarioDropdown;'].join('\n'), ctx);
    ctx.window.populate();
    // "Week 4 · Title" under the subject's group, the Library as "Subject ·
    // Title" under "Library", as on the Session tab.
    const texts = select.options.map((o) => `${o.group} / ${o.textContent}`);
    assert.ok(texts.includes('Library / Tourism & Hospitality · Four Out of Ten: Answering an Online Review'), texts.join('\n'));
    assert.ok(texts.includes('Tourism & Hospitality / Week 2 · The Conference Disaster: Reconstructing a Service Failure'), 'weeks unchanged');
    assert.ok(!texts.some((t) => /Week undefined/.test(t)));
    assert.ok(texts.includes('Library / HVAC & Refrigeration · The Commissioning: New Cold-Room Installation'), texts.join('\n'));
    // A class in weeks 4-6 runs an extension at the lighter support, so its
    // paper teams need those sheets: each extension has a second entry that
    // asks the kit for them, and no week's entry does.
    for (const { sc } of EXT) {
        const entries = select.options.filter((o) => o.value && JSON.parse(o.value).id === sc.id);
        assert.deepEqual(entries.map((o) => JSON.parse(o.value).printLevel), [undefined, 'low'], sc.id);
    }
    assert.ok(texts.includes('Library / HVAC & Refrigeration · The Commissioning: New Cold-Room Installation (weeks 4–6, lighter support)'));
    assert.ok(texts.includes('Library / Tourism & Hospitality · Four Out of Ten: Answering an Online Review (weeks 4–6, lighter support)'));
    assert.equal(select.options.filter((o) => o.value && JSON.parse(o.value).printLevel).length, EXT.length);
    // The sheets: "Library" where a week stands, in both print languages, and the fuller support.
    for (const { sc } of EXT) {
        for (const [lang, library, week] of [['en', 'Library', /Week/], ['el', 'Βιβλιοθήκη', /Εβδομάδα/]]) {
            const set = await printSet(JSON.parse(JSON.stringify(sc)), { lang });
            for (const s of set.filter((x) => /^(case|report|teacher)$/.test(x.kind))) {
                assert.match(s.html, new RegExp(`<div class="cm-title"><b>[^<]*</b><span>[^<]*${library}</span>`), `${sc.id} ${lang} ${s.kind}`);
                assert.doesNotMatch(s.html.slice(0, s.html.indexOf('class="cm-title"') + 400), week, `${sc.id} ${lang} ${s.kind}: no week to print`);
            }
            assert.match(set.find((x) => x.kind === 'report').html, /<div class="cm-tpl">/, `${sc.id}: the form`);
            const lighter = await printSet({ ...JSON.parse(JSON.stringify(sc)), printLevel: 'low' }, { lang });
            for (const s of lighter.filter((x) => /^(case|report|teacher)$/.test(x.kind))) {
                assert.ok(s.text.includes(lang === 'el' ? 'Λίγη βοήθεια' : 'Lighter'), `${sc.id} ${lang} ${s.kind}: lighter support`);
            }
            assert.doesNotMatch(lighter.find((x) => x.kind === 'report').html, /<div class="cm-tpl">/, `${sc.id}: lines for weeks 4 to 6`);
        }
    }
    assert.match(HUB, /getScaffoldingWeekForScenario\(scenario, null\)/);
    assert.match(HUB, /scenario\.printLevel === 'low' && scenarioLibraryLabel\(scenario\)\s*\? window\.getScaffoldingWeekForScenario\(scenario, 4\)/,
        'the lighter entry prints at the level of a class in week 4');
    assert.match(read('ar-app/js/hub-i18n.js'), /'hub\.pm\.opt\.libraryLighter':\{ en: 'weeks 4–6, lighter support', +el: 'εβδομάδες 4–6, λίγη βοήθεια στο γράψιμο' \}/);
});

test('the student app drops into an extension scenario the live session names, and never counts it towards the course', async () => {
    someExtensions();
    const store = new Map();
    const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const document = { readyState: 'loading', addEventListener() {}, getElementById() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; }, body: {}, documentElement: {} };
    const window = { document, addEventListener() {}, dispatchEvent() {}, localStorage: storage,
        location: { search: '' }, navigator: { userAgent: 'node' } };
    window.window = window;
    const ctx = withMV(vm.createContext({ console: { log() {}, warn() {}, error() {} }, window, document,
        localStorage: storage, sessionStorage: storage, navigator: window.navigator, location: window.location,
        setTimeout, clearTimeout, setInterval, clearInterval, alert() {}, URLSearchParams,
        CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } } }));
    vm.runInContext(read('ar-app/scenarios-data.js'), ctx, { filename: 'scenarios-data.js' });
    vm.runInContext(appSource(), ctx, { filename: 'app.js' });
    const app = vm.runInContext('Object.create(MARSVETApp.prototype)', ctx);
    const loaded = [];
    Object.assign(app, {
        currentSpecialization: 'hvac-refrigeration',
        loadScenarioById: (id, at) => loaded.push([id, at]),
        _readActiveScenario: () => null,
        _isScenarioCompleted: () => false,
        showScreen() {}, _renderWaitingRoom() {},
        _isGuestSolo: () => false,
    });
    // The lesson opens once the teacher's stories have been read (there are none here).
    app.loadCustomScenarios = async () => {};
    const drop = (live) => {
        Object.assign(app, { _liveSession: live, _inLiveScenario: true });
        app._dropIntoLiveScenario(live);
        return new Promise((ok) => setImmediate(ok));
    };
    await drop({ scenarioId: 'tourism-x1', sessionId: 'session_1' });
    assert.deepEqual(loaded, [['tourism-x1', 0]], 'the session\'s scenario is loaded at its first station');
    assert.equal(app.currentSpecialization, 'tourism', 'the student follows it into its subject');
    loaded.length = 0;
    await drop({ scenarioId: 'hvac-refrigeration-x1', sessionId: 'session_2' });
    assert.deepEqual(loaded, [['hvac-refrigeration-x1', 0]], 'the HVAC one too');
    assert.equal(app.currentSpecialization, 'hvac-refrigeration', 'from a Tourism device, into HVAC');
    const hvacWeeks = SEQ.filter(({ bucket, sc }) => bucket === 'hvac-refrigeration' && sc.week >= 1).map(({ sc }) => sc.id);
    store.set('marsvet-completed-scenarios', JSON.stringify([...hvacWeeks.slice(1), 'hvac-refrigeration-x1']));
    assert.equal(app._courseComplete(), false, 'the HVAC extension does not stand in for a week');
    store.set('marsvet-completed-scenarios', JSON.stringify(hvacWeeks));
    assert.equal(app._courseComplete(), true);
    app.currentSpecialization = 'tourism';

    // Course completion: the six weeks finish the course whether or not the
    // extension was played, and the extension alone finishes nothing.
    const weeks = SEQ.filter(({ bucket, sc }) => bucket === 'tourism' && sc.week >= 1).map(({ sc }) => sc.id);
    store.set('marsvet-completed-scenarios', JSON.stringify(weeks));
    assert.equal(app._courseComplete(), true);
    store.set('marsvet-completed-scenarios', JSON.stringify(['tourism-x1']));
    assert.equal(app._courseComplete(), false);
    store.set('marsvet-completed-scenarios', JSON.stringify([...weeks.slice(1), 'tourism-x1']));
    assert.equal(app._courseComplete(), false, 'the extension does not stand in for a week');

    // The scenario list: no week unlocks a library card; it is listed only
    // when it can be opened, after the weeks, labelled Library in both languages.
    const APP = appSource();
    const list = fn(APP, '    loadScenarioList() {');
    assert.match(list, /\.filter\(s => !isLibrary\(s\) \|\| libraryOpen\(s\)\)/);
    assert.match(list, /this\._liveSession && this\._liveSession\.scenarioId === s\.id/);
    assert.match(list, /window\.i18nT\('scenarios\.library', 'Library'\)/);
    assert.match(read('ar-app/js/login-i18n.js'), /'scenarios\.library': +\{ en: 'Library', +el: 'Βιβλιοθήκη' \}/);
});

// ── 8. scaffolding, grading, leaderboard ───────────────────────────────────

test('an extension runs its writing at the class week\'s scaffolding level; the print kit at the fuller support or, on request, the lighter', () => {
    someExtensions();
    const RC = researchConfig();
    const x1 = EXT.find(({ sc }) => sc.id === 'tourism-x1').sc;
    const t02 = SEQ.find(({ sc }) => sc.id === 'tourism-02').sc;
    const level = (sc, classWeek) => RC.getScaffoldingLevel(W.getScaffoldingWeekForScenario(sc, classWeek));
    assert.equal(level(x1, 2), 'HIGH');
    assert.equal(level(x1, 5), 'LOW', 'a class in weeks 4-6 writes with the lighter support');
    assert.equal(level(x1, 0), 'HIGH');
    assert.equal(W.getScaffoldingWeekForScenario(x1, null), 1, 'no class (the print kit): the fuller support');
    assert.equal(level(x1, 4), 'LOW', 'the print kit\'s lighter library entry: a class in week 4');
    const hx1 = EXT.find(({ sc }) => sc.id === 'hvac-refrigeration-x1').sc;
    assert.deepEqual([0, 1, 3, 4, 6].map((w) => level(hx1, w)), ['HIGH', 'HIGH', 'HIGH', 'LOW', 'LOW'], 'the HVAC one alike');
    assert.equal(W.getScaffoldingWeekForScenario(x1, 'x'), 1);
    assert.equal(W.getScaffoldingWeekForScenario(t02, 5), 2, 'a sequence scenario keeps its own week');
    assert.equal(W.getScaffoldingWeekForScenario(null, 5), undefined);
    // The surfaces that decide the level use it: the writing screen (with the
    // class's week) and the teacher's override reset through one rule, and the
    // grading mirror.
    const APP = appSource();
    assert.match(fn(APP, '_scaffoldingLevelNow() {'), /getScaffoldingWeekForScenario\(scenario, this\.getCurrentWeek\(\)\)/);
    for (const from of ['async loadScaffolding(scaffolding) {', '_clearScaffoldingBump(live) {']) {
        assert.match(fn(APP, from), /this\._scaffoldingLevelNow\(\)/, from);
    }
    assert.match(fn(HUB, 'function mcRenderAnswerMirror(reportText, scenarioId, locationIndex, arm = null) {'),
        /window\.isExtensionScenario\(scenario\)[\s\S]*getScaffoldingWeekForScenario\(scenario, _cls/);
    // The research export reads the session's recorded week (the class's) and
    // never invents one from an extension id.
    const ctx = { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        setTimeout: () => 0, clearTimeout() {}, module: undefined };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    for (const f of ['ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/erasure-filter.js', 'ar-app/analytics/research-analytics-export.js']) {
        vm.runInContext(read(f), ctx);
    }
    for (const { sc } of EXT) assert.equal(ctx.window.ResearchAnalyticsExport.extractWeekNumber(sc.id), null, sc.id);
});

test('an extension counts in grading and the leaderboard like curricular content', () => {
    someExtensions();
    // Training is the one scenario both exclusions leave out; an extension is not training.
    for (const [file, sig] of [['ar-app/js/condition-system.js', '    isPracticeScenario(scenarioOrId) {'],
        ['ar-app/js/leaderboard-system.js', '    isPracticeScenario(scenarioId) {']]) {
        const ctx = loadWorld();
        const o = vm.runInContext('({' + fn(read(file), sig) + '})', ctx);
        for (const { sc } of EXT) {
            assert.equal(o.isPracticeScenario(sc.id), false, `${file}: ${sc.id}`);
        }
        assert.equal(o.isPracticeScenario('week0-ministry-01'), true, `${file}: training still excluded`);
    }
});
