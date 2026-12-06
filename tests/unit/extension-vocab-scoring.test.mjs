/**
 * The extension scenarios' terms are in the professional-vocabulary lists
 * student writing is scored against.
 *
 * The manuscript (Paper 3): "Writing output is scored against per-sector
 * professional-vocabulary lists". Those lists are `location-targets` in
 * ar-app/js/vocab-spec.json, pooled per sector by key prefix ('hvac-',
 * 'tourism-') in ar-app/analytics/la-module.js `_getSectorVocabulary`,
 * which `analyzeVocabulary` scores every writing_submission against. The
 * two library extension scenarios (hvac-refrigeration-x1 "The
 * Commissioning", tourism-x1 "Four Out of Ten") were built with their terms
 * left out of the lists, so a team writing "pressure test" or "service
 * recovery" earned no professional-vocabulary credit. The owner's decision
 * (30 October 2026): the extension terms go in. The pins:
 *
 *   1. each extension station has a list entry keyed `<scenario id>-loc<N>`,
 *      holding the station's authored vocabulary as dictionary slugs, in
 *      authored order;
 *   2. every extension term sits in its own sector's pooled list, not the
 *      other sector's;
 *   3. the real la-module scorer credits every extension term, written as
 *      authored, to its own sector's writing ("Property Management System
 *      (PMS)" included: the scorer now normalises a term's parentheses as it
 *      normalises the learner text, or the term could never match);
 *   4. the simulator's mirror of the scorer (scripts/px-fixtures.mjs
 *      vocabularyMetrics) and the demo walkthrough's (Tourism only) give the
 *      same figures as la-module on the extension terms.
 *
 * Fails against the unmodified tree (c8c0e0f): every case (4 of 4).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const imp = (rel) => import(pathToFileURL(resolve(repo, rel)).href);
const fx = await imp('scripts/px-fixtures.mjs');

const SPEC = JSON.parse(read('ar-app/js/vocab-spec.json'));
const TARGETS = SPEC['location-targets'];
/** The location-targets prefix la-module keys each specialization on. */
const PREFIX = { 'hvac-refrigeration': 'hvac-', tourism: 'tourism-' };

/** The split catalogue, loaded the way the pages load it. */
const DATA = (() => {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    return ctx.SCENARIOS_DATA;
})();
const EXT = Object.entries(DATA).flatMap(([bucket, b]) => (b.scenarios || [])
    .filter((sc) => sc.extension === true)
    .map((sc) => ({ bucket, sc })));
const someExtensions = () => assert.ok(EXT.length >= 2, 'the catalogue carries the two extension scenarios');

/** A dictionary slug by its English surface form (the vocab-coverage rule). */
const SLUG = new Map(Object.entries(SPEC.dict).map(([slug, v]) => [String(v.en).trim().toLowerCase(), slug]));
const vocabOf = (loc) => (loc.content && loc.content.vocabulary) || loc.vocabulary || [];
/** Every slug a sector's location-targets keys pool, as _getSectorVocabulary pools them. */
const pooled = (specialization) => new Set(Object.keys(TARGETS)
    .filter((k) => k.indexOf(PREFIX[specialization]) === 0)
    .flatMap((k) => TARGETS[k]));
/** A term as the scorer matches it: the learner-text normalisation. */
const norm = (term) => term.toLowerCase().replace(/-/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
const other = (specialization) => (specialization === 'tourism' ? 'hvac-refrigeration' : 'tourism');

/** la-module.js in a sandbox, with the vocabulary spec app.js loads on boot. */
function loadLA() {
    const store = new Map();
    const api = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); },
        get length() { return store.size; },
        key: (i) => [...store.keys()][i],
    };
    const win = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, localStorage: api };
    const ctx = {
        window: win,
        localStorage: api,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null, referrer: '', title: '' },
        navigator: { userAgent: 'test', language: 'en', onLine: true },
        location: { href: 'http://localhost/', pathname: '/' },
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, Error, RegExp,
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o || {}); } },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(read('ar-app/analytics/la-module.js'), ctx);
    win.__vocabSpec = JSON.parse(JSON.stringify(SPEC));
    return win.LA;
}
const LA = loadLA();
const plain = (x) => JSON.parse(JSON.stringify(x));

test('each extension station has a list entry keyed by scenario and station, holding its terms in authored order', () => {
    someExtensions();
    for (const { bucket, sc } of EXT) {
        assert.equal(sc.id.indexOf(PREFIX[bucket]), 0, `${sc.id}: the key carries its sector's prefix`);
        sc.locations.forEach((loc, i) => {
            const key = `${sc.id}-loc${i + 1}`;
            // [...] makes the catalogue's (vm-realm) array a host one for deepEqual.
            const slugs = [...vocabOf(loc)].map((v) => SLUG.get(v.term.trim().toLowerCase()));
            assert.ok(slugs.length >= 6 && slugs.every(Boolean), `${key}: every term has a dictionary slug`);
            assert.deepEqual(TARGETS[key], slugs, `${key}: the station's terms, in authored order`);
        });
    }
});

test('every extension term is in its own sector\'s list, not the other sector\'s', () => {
    someExtensions();
    for (const { bucket, sc } of EXT) {
        const own = pooled(bucket);
        const theirs = pooled(other(bucket));
        for (const loc of sc.locations) {
            for (const v of vocabOf(loc)) {
                const slug = SLUG.get(v.term.trim().toLowerCase());
                assert.ok(own.has(slug), `${sc.id} "${v.term}": in the ${bucket} list`);
                assert.ok(!theirs.has(slug), `${sc.id} "${v.term}": not in the ${other(bucket)} list`);
            }
        }
    }
});

test('the real scorer credits every extension term, written as authored, to its own sector', () => {
    someExtensions();
    for (const { bucket, sc } of EXT) {
        for (const loc of sc.locations) {
            for (const v of vocabOf(loc)) {
                const text = `The report names the ${v.term} twice: ${v.term}.`;
                const mine = LA.analyzeVocabulary(text, bucket);
                assert.ok(plain(mine.professionalTermsUsed).includes(norm(v.term)),
                    `${sc.id} "${v.term}": credited to ${bucket} writing (got ${JSON.stringify(mine.professionalTermsUsed)})`);
                assert.ok(mine.professionalVocabCount >= 2, `${sc.id} "${v.term}": both uses counted`);
                assert.ok(mine.professionalVocabRatio > 0, `${sc.id} "${v.term}": the ratio moves`);
                const theirs = LA.analyzeVocabulary(text, other(bucket));
                assert.ok(!plain(theirs.professionalTermsUsed).includes(norm(v.term)),
                    `${sc.id} "${v.term}": no credit in ${other(bucket)} writing`);
            }
        }
    }
});

test('the simulator\'s and the demo walkthrough\'s scorers agree with la-module on the extension terms', () => {
    someExtensions();
    const sandbox = { console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('ar-app/js/demo-walkthrough.js'), sandbox);
    const W = sandbox.MarsvetWalkthrough;
    assert.ok(W && typeof W.vocabularyMetrics === 'function', 'the walkthrough exports its scorer');
    for (const { bucket, sc } of EXT) {
        const terms = sc.locations.flatMap((loc) => vocabOf(loc).map((v) => v.term));
        const text = terms.map((t) => `We checked the ${t} on site.`).join(' ');
        const la = plain(LA.analyzeVocabulary(text, bucket));
        for (const t of terms) assert.ok(la.professionalTermsUsed.includes(norm(t)), `${sc.id} "${t}": la-module credits it`);
        assert.deepEqual(plain(fx.vocabularyMetrics(SPEC, text, bucket)), la, `${sc.id}: px-fixtures`);
        if (bucket === 'tourism') {
            const demo = plain(W.vocabularyMetrics(SPEC, text));
            assert.deepEqual({ ...demo, professionalTermsUsed: [...demo.professionalTermsUsed].sort() },
                { ...la, professionalTermsUsed: [...la.professionalTermsUsed].sort() }, `${sc.id}: demo walkthrough`);
        }
    }
});

test('a phrase uses up its words: a term inside a longer term is not counted twice', () => {
    // The extension terms brought the first overlaps into the pooled lists
    // ("refrigerant charge" holds "refrigerant", "check-in time" holds
    // "check-in"). Fails against the unmodified tree: the longer term scored
    // once as itself and again as the shorter one.
    const sandbox = { console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('ar-app/js/demo-walkthrough.js'), sandbox);
    const W = sandbox.MarsvetWalkthrough;
    let pairs = 0;
    for (const specialization of ['hvac-refrigeration', 'tourism']) {
        const terms = [...new Set([...pooled(specialization)].map((slug) => norm(String((SPEC.dict[slug] || {}).en || slug))))];
        for (const long of terms) {
            const inside = terms.filter((t) => t !== long && (' ' + long + ' ').includes(' ' + t + ' '));
            if (!inside.length) continue;
            pairs++;
            const la = plain(LA.analyzeVocabulary(`${long}.`, specialization));
            assert.equal(la.professionalVocabCount, 1, `${specialization} "${long}": counted once (inside it: ${inside.join(', ')})`);
            assert.deepEqual(la.professionalTermsUsed, [long], `${specialization} "${long}": credited as itself only`);
            assert.deepEqual(plain(fx.vocabularyMetrics(SPEC, `${long}.`, specialization)), la, `${specialization} "${long}": px-fixtures agrees`);
            if (specialization === 'tourism') assert.deepEqual(plain(W.vocabularyMetrics(SPEC, `${long}.`)), la, `"${long}": demo walkthrough agrees`);
        }
    }
    assert.ok(pairs >= 2, `the pooled lists hold overlapping terms to check (found ${pairs})`);
    // Separate uses still count separately.
    const both = plain(LA.analyzeVocabulary('The refrigerant charge was low, so we added refrigerant.', 'hvac-refrigeration'));
    assert.ok(both.professionalTermsUsed.includes('refrigerant charge') && both.professionalTermsUsed.includes('refrigerant'));
});
