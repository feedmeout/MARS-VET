/**
 * The CEFR-referenced content model, authored for every scenario.
 *
 * Manuscript: "a CEFR-referenced content model was authored for every
 * scenario, mapping the four reference levels (A1 to B2) to vocabulary tiers,
 * scaffolding modes, and toggleable writing supports", and "a two-level fade
 * governs the writing scaffolds, from full templates, a visible word bank,
 * and worked examples under fuller support...". What has to hold:
 *   1. every built-in scenario (thirteen ids; the training scenario sits in
 *      both sectors) maps A1, A2, B1 and B2 to a complete variant, the two
 *      training copies agree, A1/A2 open the most and B2 the least;
 *   2. every vocabulary entry carries a drafted tier (A2, B1 or B2), and a
 *      term shared by two scenarios carries the same tier in both;
 *   3. every HIGH-week writing task (weeks 1-3, both sectors, both stations)
 *      and the training scenario's two tasks carry a worked example: English,
 *      60 to 110 words, under the task's own headings; no lighter-support
 *      task carries one;
 *   4. the helpers: a teacher-made scenario falls back to the template, level
 *      by level; an unknown level reads as B1; the word bank lists the terms
 *      at or below the tier, an untiered term at every tier, and never comes
 *      back empty while the location has terms.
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

const LEVELS = ['A1', 'A2', 'B1', 'B2'];
const SUPPORTS = ['wordBank', 'sentenceStarters', 'examples', 'hints'];

function catalogue() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, Object, Array, String, Number, JSON, Math, Date };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    return ctx.window;
}
const W = catalogue();
// The twelve scenarios and training. The library's extension scenarios
// (`extension: true`) are left out explicitly; extension-scenarios.test.mjs
// holds them to the same content model.
const ALL = Object.entries(W.SCENARIOS_DATA)
    .flatMap(([sector, s]) => s.scenarios.map((sc) => ({ sector, sc })))
    .filter(({ sc }) => sc.extension !== true);
const vocabOf = (loc) => Array.from((loc.content && loc.content.vocabulary) || loc.vocabulary || []);
const plain = (x) => JSON.parse(JSON.stringify(x));

test('case 1: every scenario declares all four levels, each a complete variant', () => {
    assert.equal(ALL.length, 14);
    assert.equal(new Set(ALL.map((x) => x.sc.id)).size, 13, 'thirteen scenario ids');
    for (const { sector, sc } of ALL) {
        const v = sc.cefrVariants;
        assert.ok(v, `${sector}/${sc.id} declares cefrVariants`);
        assert.deepEqual(Object.keys(v), LEVELS, `${sc.id}: exactly A1, A2, B1, B2, in order`);
        for (const level of LEVELS) {
            assert.equal(W.isCEFRVariant(v[level]), true, `${sc.id} ${level} has the full shape`);
            assert.deepEqual(Object.keys(v[level]).sort(), ['scaffoldingMode', 'supports', 'vocabularyTier']);
            assert.deepEqual(Object.keys(v[level].supports), SUPPORTS);
        }
        // The scenario's own variants are what the helper serves.
        assert.deepEqual(plain(W.getCEFRVariantsForScenario(sc)), plain(v));
    }
    const training = ALL.filter((x) => x.sc.id === 'week0-ministry-01').map((x) => plain(x.sc.cefrVariants));
    assert.equal(training.length, 2);
    assert.deepEqual(training[0], training[1], 'the two copies of the training scenario agree');
});

test('case 2: A1 and A2 open the most, B2 the least; the tier never falls as the level rises', () => {
    const rank = { A2: 2, B1: 3, B2: 4 };
    const opened = (x) => SUPPORTS.filter((k) => x.supports[k]).length;
    const modeRank = { full: 3, collapsed: 2, minimal: 1 };
    for (const { sc } of ALL) {
        const v = sc.cefrVariants;
        for (let i = 1; i < LEVELS.length; i++) {
            const lo = v[LEVELS[i - 1]], hi = v[LEVELS[i]];
            assert.ok(opened(lo) >= opened(hi), `${sc.id}: ${LEVELS[i - 1]} opens no less than ${LEVELS[i]}`);
            assert.ok(rank[lo.vocabularyTier] <= rank[hi.vocabularyTier], `${sc.id}: tier ${LEVELS[i]}`);
            assert.ok(modeRank[lo.scaffoldingMode] >= modeRank[hi.scaffoldingMode], `${sc.id}: mode ${LEVELS[i]}`);
            for (const k of SUPPORTS) {
                assert.ok(lo.supports[k] || !hi.supports[k], `${sc.id}: ${LEVELS[i]} never opens what ${LEVELS[i - 1]} keeps closed (${k})`);
            }
        }
        assert.ok(opened(v.A1) > opened(v.B2), `${sc.id}: A1 is fuller than B2`);
        assert.equal(v.A1.scaffoldingMode, 'full');
        assert.equal(v.B2.scaffoldingMode, 'minimal');
        assert.deepEqual([v.A1.vocabularyTier, v.A2.vocabularyTier, v.B1.vocabularyTier, v.B2.vocabularyTier],
            ['A2', 'A2', 'B1', 'B2'], `${sc.id}: the tiers`);
    }
    // The documented per-scenario differences: training opens more, and the
    // lighter-support weeks open sentence starters at B1.
    for (const { sc } of ALL) {
        const b1 = sc.cefrVariants.B1.supports;
        if (sc.id === 'week0-ministry-01') {
            assert.ok(SUPPORTS.every((k) => b1[k]), 'training: B1 opens everything');
            assert.equal(sc.cefrVariants.B2.supports.hints, true, 'training: B2 keeps the hints');
        } else {
            assert.equal(b1.sentenceStarters, sc.week >= 4, `${sc.id}: B1 starters follow the week`);
        }
    }
});

test('case 3: every vocabulary entry carries a tier, and a shared term the same tier everywhere', () => {
    const seen = new Map();
    let n = 0;
    for (const { sc } of ALL) {
        sc.locations.forEach((loc, i) => {
            for (const v of vocabOf(loc)) {
                n++;
                assert.ok(['A2', 'B1', 'B2'].includes(v.cefr), `${sc.id} loc ${i} "${v.term}" has a tier`);
                const key = v.term.toLowerCase();
                if (seen.has(key)) assert.equal(v.cefr, seen.get(key), `"${v.term}" carries one tier`);
                seen.set(key, v.cefr);
            }
        });
    }
    // 180 since the A2/B1 support terms of 18 Dec 2026 (MV-X-37): two at
    // hvac-refrigeration-02's machinery room, two at hvac-refrigeration-03's
    // customer station (word-bank-below-b2.test.mjs).
    assert.equal(n, 180, 'every authored entry (the training scenario counted twice)');
    // Spot checks of the drafted judgement: an everyday compound, a
    // professional word, a specialised term.
    assert.equal(seen.get('key card'), 'A2');
    assert.equal(seen.get('incident report'), 'B1');
    assert.equal(seen.get('superheat'), 'B2');
    // The tiers are drafts: the docs say who must review them.
    assert.match(read('docs/architecture/10-i18n-content.md'), /EFL specialist/);
});

/** A text's headings: its upper-case lines, cut at a bracket or a colon. */
function headings(text) {
    return text.split('\n')
        .map((l) => l.trim().replace(/\s*\(.*$/, '').replace(/:.*$/, '').trim())
        .filter((l) => l.length > 3 && /[A-Z]{3}/.test(l) && l === l.toUpperCase() && !/_{3}/.test(l));
}
/**
 * The same heading, allowing one different word: a model written for a
 * similar case names its own person ("WHAT ELENI CLAIMS HAPPENED" for the
 * task's "WHAT SOFIA CLAIMS HAPPENED").
 */
function sameHeading(a, b) {
    const x = a.split(/\s+/), y = b.split(/\s+/);
    return x.length === y.length && x.filter((w, i) => w !== y[i]).length <= 1;
}
const words = (t) => t.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

test('case 4: every HIGH-week task and the training tasks carry a worked example, in the task\'s genre', () => {
    let n = 0;
    for (const { sector, sc } of ALL) {
        sc.locations.forEach((loc, i) => {
            const high = loc.writingTask && loc.writingTask.scaffolding && loc.writingTask.scaffolding.high;
            const example = high && high.example;
            if (sc.week > 3) {
                assert.equal(example, undefined, `${sc.id} loc ${i}: no worked example under lighter support`);
                return;
            }
            n++;
            const where = `${sector}/${sc.id} loc ${i}`;
            assert.equal(typeof example, 'string', `${where} has a worked example`);
            const count = words(example);
            assert.ok(count >= 60 && count <= 110, `${where}: ${count} words, not 60 to 110`);
            assert.doesNotMatch(example, /[Ͱ-Ͽ]/, `${where}: the model text stays English`);
            // The task's own headings: every heading the example uses comes
            // from the template, and it uses at least four of them.
            const own = headings(high.template);
            const used = headings(example);
            assert.ok(used.length >= 4, `${where}: uses the task's headings (${used.length})`);
            for (const h of used) {
                assert.ok(own.some((o) => sameHeading(h, o)), `${where}: "${h}" is a heading of the task`);
            }
            // A similar case, not the station's own answer: no blank left in.
            assert.doesNotMatch(example, /_{3}/, `${where}: a model is written out, not a blank form`);
        });
    }
    assert.equal(n, 16, 'twelve HIGH-week tasks, and the training scenario\'s two in both sectors');
    const training = ALL.filter((x) => x.sc.id === 'week0-ministry-01')
        .map((x) => x.sc.locations.map((l) => l.writingTask.scaffolding.high.example));
    assert.deepEqual(training[0], training[1], 'the training copies carry the same examples');
});

test('case 5: a teacher-made scenario falls back to the template, level by level', () => {
    const T = W.CEFR_VARIANTS_TEMPLATE;
    assert.equal(W.getCEFRVariantsForScenario({ id: 'custom-1' }), T, 'no cefrVariants: the template itself');
    assert.equal(W.getCEFRVariantsForScenario(null), T);
    for (const level of LEVELS) assert.equal(W.isCEFRVariant(T[level]), true, 'the template is complete: ' + level);
    // A partial or malformed declaration keeps what is valid.
    const own = { A1: { vocabularyTier: 'A2', scaffoldingMode: 'full',
        supports: { wordBank: true, sentenceStarters: false, examples: false, hints: false } },
        B2: { vocabularyTier: 'C1', scaffoldingMode: 'minimal', supports: {} } };
    const got = W.getCEFRVariantsForScenario({ cefrVariants: own });
    assert.equal(got.A1, own.A1, 'a valid level is the scenario\'s own');
    assert.equal(got.A2, T.A2);
    assert.equal(got.B2, T.B2, 'an invalid level falls back');
    assert.equal(W.getCEFRVariant({ cefrVariants: own }, 'A1'), own.A1);
    for (const bad of ['C1', 'b1', '', null, undefined, '__proto__']) {
        assert.equal(W.getCEFRVariant({}, bad), T.B1, 'unknown level reads as B1: ' + String(bad));
    }
    assert.equal(W.CEFR_DEFAULT_LEVEL, 'B1');
    assert.deepEqual(Array.from(W.CEFR_LEVELS), LEVELS);
});

// The helper words that follow the terms: word-bank-every-level.test.mjs.
test('case 6: the word bank lists the terms at or below the tier', () => {
    const tourism01 = ALL.find((x) => x.sc.id === 'tourism-01').sc.locations[0];
    const termsAt = (loc, tier) => Array.from(W.getCEFRWordBankTerms(loc, tier)).filter((v) => v.definition).map((v) => v.term);
    const terms = (tier) => termsAt(tourism01, tier);
    const byTier = (t) => vocabOf(tourism01).filter((v) => v.cefr === t).map((v) => v.term);
    assert.ok(byTier('A2').length && byTier('B1').length && byTier('B2').length, 'fixture: all three tiers present');
    assert.deepEqual(terms('A2'), byTier('A2'));
    assert.deepEqual(terms('B1').sort(), [...byTier('A2'), ...byTier('B1')].sort());
    assert.equal(terms('B2').length, vocabOf(tourism01).length, 'B2 sees every term');
    assert.deepEqual(terms(undefined).sort(), terms('B1').sort(), 'no tier: the B1 default');
    // Never empty while the location has terms: an A2 class on a location
    // with no A2 term gets its easiest terms.
    const hvac01 = ALL.find((x) => x.sc.id === 'hvac-refrigeration-01').sc.locations[0];
    assert.ok(!vocabOf(hvac01).some((v) => v.cefr === 'A2'), 'fixture: no A2 term');
    const easiest = vocabOf(hvac01).filter((v) => v.cefr === 'B1').map((v) => v.term);
    assert.deepEqual(termsAt(hvac01, 'A2'), easiest);
    // An untiered term (a teacher-made scenario) is offered at every tier;
    // the older location-level vocabulary is read too.
    const custom = { vocabulary: [{ term: 'pallet' }, { term: 'forklift', cefr: 'B2' }, { term: '  ' }, null] };
    assert.deepEqual(Array.from(W.getCEFRWordBankTerms(custom, 'A2'), (v) => v.term), ['pallet']);
    assert.deepEqual(Array.from(W.getCEFRWordBankTerms(custom, 'B2'), (v) => v.term), ['pallet', 'forklift']);
    assert.deepEqual(Array.from(W.getCEFRWordBankTerms({}, 'B2')), []);
    assert.deepEqual(Array.from(W.getCEFRWordBankTerms(null, 'B2')), []);
});

test('case 7: every location of every scenario offers a word bank at every level', () => {
    for (const { sc } of ALL) {
        sc.locations.forEach((loc, i) => {
            for (const level of LEVELS) {
                const tier = W.getCEFRVariant(sc, level).vocabularyTier;
                assert.ok(W.getCEFRWordBankTerms(loc, tier).length > 0, `${sc.id} loc ${i} at ${level}`);
            }
        });
    }
});

test('case 8: the shared bundle exports the model and its helpers', () => {
    for (const name of ['CEFR_VARIANTS_TEMPLATE', 'getCEFRVariantsForScenario', 'getCEFRVariant',
        'getCEFRWordBankTerms', 'isCEFRVariant', 'CEFR_LEVELS', 'CEFR_DEFAULT_LEVEL']) {
        assert.ok(W[name] !== undefined, name);
    }
    // The canonical file carries the same header the generated one does.
    const DATA = read('ar-app/scenarios-data.js');
    const SHARED = read('ar-app/scenarios-shared.js');
    const block = (s) => s.slice(s.indexOf('CEFR CONTENT MODEL (class-level)'), s.indexOf('const SCENARIOS_DATA') === -1
        ? s.indexOf('// Bundle splitting') : s.indexOf('const SCENARIOS_DATA'));
    assert.equal(block(SHARED).trim(), block(DATA).trim());
});
