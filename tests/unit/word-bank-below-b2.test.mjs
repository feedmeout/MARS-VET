/**
 * No class at B1 or below meets a word bank of B2 terms only (MV-X-37).
 *
 * The word bank lists a location's terms at or below the class's vocabulary
 * tier, and the location's easiest terms when none qualifies
 * (getCEFRWordBankTerms). hvac-refrigeration-02's machinery room and
 * hvac-refrigeration-03's customer station held four B2 terms each, so their
 * A1, A2 and B1 classes were all given the four B2 terms. The owner's
 * decision of 18 December 2026: one or two A2/B1 support terms at each, with
 * both definitions, fitting the station's scene and text. What has to hold, on
 * the built catalogue and the pronunciation dictionary:
 *   1. at the two stations an A1, A2 or B1 class gets terms below B2, and a B2
 *      class still gets every term;
 *   2. across the catalogue no location leaves a class at B1 or below with B2
 *      terms only;
 *   3. each new term is drafted as the others are (tier, English and Greek
 *      definitions, example, pronunciation) and is a word of its station's own
 *      English text;
 *   4. no new term holds an answer the station's report key accepts, so a
 *      chip dropped into a blank gives nothing away;
 *   5. each has its dictionary entry, and none adds a tappable word to any
 *      station's line, where a tap is logged.
 *
 * Fails against the unmodified tree: 4 of 5 (case 4 checks the new terms, which that tree lacks).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadUmd, REPO } from './source.mjs';

const W = loadUmd(['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']);
const DICT = JSON.parse(readFileSync(resolve(REPO, 'ar-app/js/vocab-spec.json'), 'utf8')).dict;
const sc = (id) => W.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === id);
const STATIONS = [
    { scenario: sc('hvac-refrigeration-02'), loc: 1, id: 'compressor_unit', added: ['error code', 'warning'] },
    { scenario: sc('hvac-refrigeration-03'), loc: 1, id: 'customer_view', added: ['salesperson', 'service call'] },
];
const RANK = { A2: 2, B1: 3, B2: 4 };
const vocab = (loc) => Array.from((loc.content && loc.content.vocabulary) || loc.vocabulary || []);
const bank = (scenario, loc, level) => Array.from(W.getCEFRWordBankTerms(loc, W.getCEFRVariant(scenario, level).vocabularyTier));

test('1. at the two stations a class at B1 or below gets terms below B2, a B2 class every term', () => {
    for (const { scenario, loc, id, added } of STATIONS) {
        const location = scenario.locations[loc];
        assert.equal(location.id, id);
        for (const level of ['A1', 'A2', 'B1']) {
            const terms = bank(scenario, location, level);
            assert.deepEqual(terms.filter((v) => v.definition).map((v) => v.term), added, `${id} at ${level}`);
            assert.ok(terms.every((v) => RANK[v.cefr] < RANK.B2), `${id} at ${level}: below B2`);
        }
        assert.equal(bank(scenario, location, 'B2').length, vocab(location).length, `${id} at B2: every term`);
    }
});

test('2. no location leaves a class at B1 or below with B2 terms only', () => {
    const onlyB2 = [];
    for (const sector of Object.keys(W.SCENARIOS_DATA)) {
        for (const scenario of W.SCENARIOS_DATA[sector].scenarios) {
            scenario.locations.forEach((location, i) => {
                for (const level of ['A1', 'A2', 'B1']) {
                    const terms = bank(scenario, location, level);
                    if (terms.length && terms.every((v) => v.cefr === 'B2')) onlyB2.push(`${scenario.id}/${i} ${level}`);
                }
            });
        }
    }
    assert.deepEqual(onlyB2, []);
});

/** A station's own English text: what students read and the form they fill in. */
function stationText(scenario, location) {
    const out = [];
    const walk = (v) => {
        if (typeof v === 'string') out.push(v);
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') Object.keys(v).forEach((k) => { if (k !== 'el' && k !== 'vocabulary') walk(v[k]); });
    };
    walk(location.content);
    walk(location.writingTask && location.writingTask.scaffolding && location.writingTask.scaffolding.high.template);
    walk((scenario.characters || []).map((c) => c.line));
    return out.join('\n').toLowerCase();
}

test('3. each new term is drafted like the others and is a word of its station', () => {
    for (const { scenario, loc, added } of STATIONS) {
        const location = scenario.locations[loc];
        const text = stationText(scenario, location);
        for (const term of added) {
            const v = vocab(location).find((x) => x.term === term);
            assert.ok(v, term);
            assert.ok(v.cefr === 'A2' || v.cefr === 'B1', `${term}: A2 or B1`);
            assert.ok(v.definition && v.definition.en && !/[Ͱ-Ͽ]/.test(v.definition.en), `${term}: English definition`);
            assert.ok(v.definition.el && /[Ͱ-Ͽ]/.test(v.definition.el), `${term}: Greek definition`);
            assert.ok(v.example && v.example.toLowerCase().includes(term), `${term}: an example that uses it`);
            assert.match(v.pronunciation, /^\/.+\/$/, `${term}: pronunciation`);
            assert.ok(text.includes(term), `${term} is a word of ${location.id}'s own text`);
        }
    }
});

test('4. no new term holds an answer the report key accepts', () => {
    for (const { scenario, loc, added } of STATIONS) {
        const answers = scenario.locations[loc].writingTask.scaffolding.high.answers.filter(Boolean);
        // Spread into this realm's arrays: the catalogue's were made in the vm.
        const stems = [...answers].flatMap((a) => [...((a.accept && a.accept.en) || [])]).map((s) => s.toLowerCase());
        assert.ok(stems.length > 20, 'the premise: the key accepts words');
        for (const term of added) {
            const hit = stems.filter((s) => term.includes(s));
            assert.deepEqual(hit, [], `${term} holds an accepted answer`);
        }
    }
});

test('5. a dictionary entry for each, and no new tappable word on any station line', () => {
    const lines = [];
    for (const sector of Object.keys(W.SCENARIOS_DATA)) {
        for (const scenario of W.SCENARIOS_DATA[sector].scenarios) {
            for (const location of scenario.locations) {
                const s = location.content && location.content.scenario;
                if (s) lines.push(String(s.en || '').toLowerCase(), String(s.el || '').toLowerCase());
            }
        }
    }
    for (const { scenario, loc, added } of STATIONS) {
        for (const term of added) {
            const entry = Object.values(DICT).find((d) => d.en === term);
            assert.ok(entry, term + ': in the dictionary');
            const v = vocab(scenario.locations[loc]).find((x) => x.term === term);
            assert.equal(entry.def.en, v.definition.en, term + ': the catalogue\'s definition');
            assert.equal(entry.def.el, v.definition.el, term + ': and its Greek');
            for (const surface of [entry.en, entry.el]) {
                assert.ok(!lines.some((l) => l.includes(surface.toLowerCase())), `"${surface}" would become a tappable word`);
            }
        }
    }
});
