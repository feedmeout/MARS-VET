/**
 * At every station, a class at any level has six words or more in its word bank.
 *
 * The word bank lists a station's terms at or below the class's level, and most
 * of them are B2. So the weaker the class, the fewer its words: at B1, the
 * level a class starts with, 10 of the 12 refrigeration stations of weeks 1 to
 * 6 gave one or two. Each writing task now has helper words
 * (writingTask.helperWords) that fill the bank up to six
 * (getCEFRWordBankTerms). What has to hold, on the built catalogue:
 *   1. six words or more at every station and level;
 *   2. nobody loses a word: the terms of before come first, then only as many
 *      helper words as six takes, none above the level, the nearest to it first;
 *   3. a helper word has the level of the published list and a short Greek, and
 *      is no second copy of another helper word or of a term of its station;
 *   4. it stands in the English text of its station;
 *   5. it answers no blank of its scenario;
 *   6. the training scenario, which stands in every sector, has the same ones;
 *   7. a teacher's own helper word (no level) is offered to every class, and a
 *      story without any keeps the bank it had;
 *   8. where a station uses a word as the harder kind (a noun or a verb), its
 *      Greek names that kind too.
 *
 * Fails against the unmodified tree: 5 of 7 (1, 3, 4, 5 and 7). Case 8 came a
 * few hours later and fails on the first helper words: "promise" read only
 * "υπόσχεση" beside a form that says "we promise to".
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd } from './source.mjs';

const W = loadUmd(['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js', 'ar-app/js/answer-match.js']);
const LEVELS = ['A1', 'A2', 'B1', 'B2'];
const RANK = { A2: 2, B1: 3, B2: 4 };

/**
 * The helper words with their level in The CEFR-J Wordlist Version 1.5.
 * Compiled by Yukio Tono, Tokyo University of Foreign Studies. Retrieved from
 * http://www.cefr-j.org/download.html. A word can have one level as a noun and
 * another as a verb: the kind named here, the easier one, is always in its Greek.
 */
const LIST = {
    'A1 adjective': 'warm',
    'A1 noun': 'door health machine owner reason visit',
    'A1 verb': 'agree arrive change choose clean collect repeat share',
    'A2 adjective': 'complete empty extra missing private regular',
    'A2 noun': 'air bill budget complaint condition customer danger delay detail diary effect error evidence fact fault guard ' +
        'issue law level material power pressure promise repair reply request response schedule situation solution space task temperature',
    'A2 verb': 'accept cause check claim consider continue decide discover enter explain fall gather include increase lose move offer prepare prevent receive return',
    'B1 adjective': 'available electrical frustrated outdoor previous serious steady temporary urgent',
    'B1 adverb': 'overnight',
    'B1 noun': 'apology comparison conclusion conflict contribution deadline decision delivery department electricity equipment flow ' +
        'freezer hazard inspection insurance invitation location maintenance measurement moisture option progress risk status',
    'B1 verb': 'affect combine confirm contribute deserve maintain observe propose protect prove recommend reduce refuse remove require resolve',
};
const LISTED = new Map(Object.entries(LIST).flatMap(([kind, words]) => words.split(' ').map((w) => [w, kind.slice(0, 2)])));

const SCENARIOS = Object.values(W.SCENARIOS_DATA).flatMap((sector) => Array.from(sector.scenarios));
const STATIONS = SCENARIOS.flatMap((scenario) => Array.from(scenario.locations, (loc, i) => ({ scenario, loc, where: `${scenario.id} station ${i + 1}` })));
const termsOf = (loc) => Array.from((loc.content && loc.content.vocabulary) || loc.vocabulary || []);
const helpersOf = (loc) => Array.from(loc.writingTask.helperWords || []);
const bank = (loc, tier) => Array.from(W.getCEFRWordBankTerms(loc, tier));
const tierOf = (scenario, level) => W.getCEFRVariant(scenario, level).vocabularyTier;

/** What the word bank held before: the terms at or below the level, else the easiest ones. */
function before(loc, tier) {
    const fits = termsOf(loc).filter((v) => RANK[v.cefr] <= RANK[tier]);
    const easiest = Math.min(...termsOf(loc).map((v) => RANK[v.cefr]));
    return fits.length ? fits : termsOf(loc).filter((v) => RANK[v.cefr] === easiest);
}

test('1. six words or more at every station, for a class at any level', () => {
    const few = [];
    for (const { scenario, loc, where } of STATIONS) {
        for (const level of LEVELS) {
            const words = bank(loc, tierOf(scenario, level));
            if (words.length < 6) few.push(`${where} at ${level}: ${words.length}`);
            assert.equal(new Set(words.map((v) => v.term.toLowerCase())).size, words.length, `${where} at ${level}: no word twice`);
        }
    }
    assert.equal(STATIONS.length, 32, 'every station, the two of the training scenario in both sectors');
    assert.deepEqual(few, []);
});

test('2. nobody loses a word, and helper words only fill up, the nearest level first', () => {
    for (const { scenario, loc, where } of STATIONS) {
        for (const level of LEVELS) {
            const tier = tierOf(scenario, level), words = bank(loc, tier), had = before(loc, tier), at = `${where} at ${level}`;
            assert.deepEqual(words.slice(0, had.length).map((v) => v.term), had.map((v) => v.term), at);
            const added = words.slice(had.length).map((v) => RANK[v.cefr]);
            assert.ok(words.length === had.length || words.length === 6, `${at}: no more than six takes`);
            assert.ok(added.every((r) => r <= RANK[tier]), `${at}: none above the level`);
            assert.deepEqual(added, [...added].sort((a, b) => b - a), `${at}: the nearest first`);
        }
    }
});

test('3. a helper word has the level of the published list and a short Greek, and is there once', () => {
    const used = new Set();
    for (const { loc, where } of STATIONS) {
        const words = helpersOf(loc);
        assert.ok(words.length, where);
        for (const v of words) {
            const at = `${where}: ${v.term}`;
            assert.ok(LISTED.has(v.term), `${at} is not in the list above: look its level up first`);
            assert.equal(v.cefr, LISTED.get(v.term) === 'A1' ? 'A2' : LISTED.get(v.term), at);
            assert.match(v.el, /^[Ͱ-Ͽἀ-῿ ]{3,24}(, [Ͱ-Ͽἀ-῿ ]{3,12})?$/, at);
            used.add(v.term);
        }
        const all = [...words, ...termsOf(loc)].map((v) => v.term.toLowerCase());
        assert.equal(new Set(all).size, all.length, `${where}: no word twice`);
    }
    assert.deepEqual([...LISTED.keys()].filter((w) => !used.has(w)), [], 'the list above names no word that no station has');
});

/** The English a student can read at a station: its texts, its form and its model text, and what its people say. */
function textOf(scenario, loc) {
    const out = [];
    const walk = (v, key) => {
        if (key === 'helperWords' || key === 'answers' || key === 'arVisuals') return;
        if (typeof v === 'string') { if (['en', 'template', 'example'].includes(key)) out.push(v); }
        else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
        else if (v && typeof v === 'object') Object.keys(v).forEach((k) => walk(v[k], k));
    };
    walk(loc, '');
    walk(Array.from(scenario.characters || []), '');
    return out.join('\n');
}

test('4. a helper word stands in the English text of its station', () => {
    const lost = [];
    for (const { scenario, loc, where } of STATIONS) {
        const text = textOf(scenario, loc);
        for (const { term } of helpersOf(loc)) {
            const stem = term.replace(/[ey]$/, '');
            if (!new RegExp(`\\b${stem}(e|y|es|ies|ed|ied|d|s|ing|er)?\\b`, 'i').test(text)) lost.push(`${where}: ${term}`);
        }
    }
    assert.ok(STATIONS.some(({ loc }) => helpersOf(loc).length));
    assert.deepEqual(lost, []);
});

test('5. a helper word answers no blank of its scenario', () => {
    const { gradeAgainstSpec } = W.MARSVET_AnswerMatch;
    const given = [];
    let compared = 0;
    for (const { scenario, loc, where } of STATIONS) {
        const blanks = Array.from(scenario.locations).flatMap((l) => Array.from(l.writingTask.scaffolding.high.answers || [])).filter(Boolean);
        for (const { term } of helpersOf(loc)) {
            for (const spec of blanks) {
                compared++;
                if (gradeAgainstSpec(spec, term) !== 'wrong') given.push(`${where}: ${term}`);
            }
        }
    }
    assert.ok(compared > 1500, `the premise: words and blanks to compare, ${compared}`);
    assert.deepEqual(given, []);
});

test('6. the training scenario has the same helper words in every sector', () => {
    const copies = SCENARIOS.filter((s) => s.id === 'week0-ministry-01').map((s) => JSON.stringify(Array.from(s.locations, helpersOf)));
    assert.equal(copies.length, 2);
    assert.equal(copies[0], copies[1]);
});

test('7. a teacher\'s own helper word is offered to every class; a story without any keeps its bank', () => {
    const names = (loc, tier) => bank(loc, tier).map((v) => v.term);
    const content = { vocabulary: [{ term: 'pallet' }, { term: 'forklift', cefr: 'B2' }] };
    const own = { content, writingTask: { helperWords: [{ term: 'heavy', cefr: 'A2', el: 'βαρύς' }, { term: 'lift', el: 'σηκώνω' }, { term: ' ' }, null] } };
    assert.deepEqual(names(own, 'A2'), ['pallet', 'lift', 'heavy']);
    assert.deepEqual(names(own, 'B2'), ['pallet', 'forklift', 'lift', 'heavy']);
    const many = { content, writingTask: { helperWords: 'one two three four five six seven'.split(' ').map((term) => ({ term, el: '' })).concat({ term: 'heavy', cefr: 'A2', el: '' }) } };
    assert.equal(names(many, 'A2').length, 8, 'every word the teacher wrote, and none of the others past six');
    for (const writingTask of [undefined, {}, { helperWords: null }, { helperWords: 'door' }]) {
        assert.deepEqual(names({ content, writingTask }, 'A2'), ['pallet']);
    }
});

test('8. where a station uses the harder kind of a word, its Greek names that kind too', () => {
    const USED = {
        promise: ['υπόσχομαι', 'week0-ministry-01 station 2', 'tourism-05 station 1', 'tourism-x1 station 1'],
        request: ['ζητώ', 'hvac-refrigeration-03 station 2'],
        cause: ['αιτία', 'hvac-refrigeration-02 station 1', 'hvac-refrigeration-02 station 2', 'tourism-02 station 1'],
        fall: ['πτώση', 'hvac-refrigeration-x1 station 1'],
    };
    for (const [term, [greek, ...places]] of Object.entries(USED)) {
        for (const place of places) {
            const stations = STATIONS.filter(({ where }) => where === place);
            assert.ok(stations.length, place);
            for (const { loc } of stations) {
                const word = helpersOf(loc).find((v) => v.term === term) || {};
                assert.ok(String(word.el).split(', ').includes(greek), `${place}: ${term} = ${word.el}`);
            }
        }
    }
});
