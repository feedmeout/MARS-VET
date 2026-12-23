/**
 * js/clue-judgement.js: a clue's judgement as the AR loupe asks it, for the
 * printed set (it asks the judgement instead of printing each clue's
 * expectedDiagnosis).
 *
 * The module reads the scene configs (js/ar-scenes/*.js). These tests run it
 * over every shipped config and pin three points against the scene viewer's own
 * source:
 *
 *   1. Order. The card (scene-viewer.html renderJudgment / renderBuild) shows the
 *      calls and the words in js/option-order.js's fixed order for the clue, and
 *      the module follows it, so the paper prints the card's order. When
 *      js/option-order.js is on the page (window.MarsOptionOrder) the module
 *      orders the calls and the words through it with the card's keys; without
 *      it, the authored order (tested with a stub; the real module is checked
 *      against the card in verify 1).
 *   2. The extra `note:` matches in two tourism configs (tourism-03 loc2,
 *      tourism-05 loc2) are hotspot ids ending in "_note", not second clozes:
 *      every clue has one Finding Builder.
 *   3. The configs register without ar-overlay.js: each runs in a sandbox
 *      holding nothing but an empty `window`, and touches no global but
 *      window.AR_SCENES. The hub needs no holder for them.
 *
 * The card's "observed" value is the config's `reading` when one is authored, else
 * its `observed`; the module returns that value. In Greek the words, the sentence
 * around the gap, the right word, the finished sentence and the term stay English;
 * the question, the calls, the meaning, the whys and the observed and expected
 * values are Greek.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { parseScenariosData, repoPaths, loadNormalizer } from '../../scripts/prescene-sources.mjs';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '..', '..');
const PATHS = repoPaths(REPO);
const read = (rel) => readSource(resolve(REPO, rel), 'utf8');
const SCENES_DIR = resolve(REPO, 'ar-app/js/ar-scenes');
const CJ_SRC = read('ar-app/js/clue-judgement.js');
const VIEWER = read('ar-app/scene-viewer.html');
const CJ = createRequire(import.meta.url)(resolve(REPO, 'ar-app/js/clue-judgement.js'));

const CONFIG_FILES = readdirSync(SCENES_DIR).filter((f) => f.endsWith('.js')).sort();

/** Every config, run as the hub runs it: alone, in a window with nothing else. */
function loadScenes() {
    const window = {};
    const ctx = vm.createContext({ window });
    for (const f of CONFIG_FILES) vm.runInContext(readSource(join(SCENES_DIR, f), 'utf8'), ctx, { filename: f });
    return window.AR_SCENES;
}
const SCENES = loadScenes();

/** Every built-in station (Week 0 sits in both subjects: once), normalised as the hub does. */
function stations() {
    const data = parseScenariosData(readSource(PATHS.data, 'utf8'));
    const normalize = loadNormalizer(PATHS);
    const seen = new Map();
    for (const sector of Object.keys(data)) {
        for (const s of data[sector].scenarios || []) if (s && s.id && !seen.has(s.id)) seen.set(s.id, normalize(JSON.parse(JSON.stringify(s))));
    }
    const out = [];
    for (const s of seen.values()) {
        s.locations.forEach((loc, li) => out.push({ scenario: s, loc, li, hotspots: (loc.content || {}).hotspots || [] }));
    }
    return out;
}
const STATIONS = stations();
const pick = (v, lang) => (typeof v === 'string' ? v : (v && (v[lang] || v.en || v.el)) || '');

test('every built-in station is checked, and every one has its scene config', () => {
    assert.ok(STATIONS.length >= 30, 'the catalogue loads: ' + STATIONS.length + ' stations');
    for (const st of STATIONS) {
        const id = `${st.scenario.id}/${st.loc.id}`;
        assert.ok(SCENES[st.scenario.id] && SCENES[st.scenario.id][st.loc.id], `${id}: a config registered under the location id`);
        assert.equal(SCENES[st.scenario.id][st.li], SCENES[st.scenario.id][st.loc.id], `${id}: and under the location index, the same entry`);
        assert.ok(existsSync(resolve(REPO, 'ar-app', CJ.configSrc(st.scenario.id, st.loc.id))), `${id}: configSrc names the file`);
    }
});

test('verify 3: a config registers with nothing but an empty window, and touches no other global', () => {
    for (const f of CONFIG_FILES) {
        const src = readSource(join(SCENES_DIR, f), 'utf8');
        const window = {};
        vm.runInContext(src, vm.createContext({ window }), { filename: f });
        const sid = Object.keys(window.AR_SCENES || {})[0];
        assert.ok(sid, `${f} registered itself`);
        assert.deepEqual(Object.keys(window), ['AR_SCENES'], `${f} wrote only window.AR_SCENES`);
        const globals = [...new Set(src.match(/\bwindow\.[A-Za-z_$][\w$]*/g) || [])];
        assert.deepEqual(globals, ['window.AR_SCENES'], `${f} reads no other global (no ar-overlay.js needed)`);
    }
});

test('verify 2: one Finding Builder per clue; the extra "note:" matches are hotspot ids', () => {
    for (const f of CONFIG_FILES) {
        const src = readSource(join(SCENES_DIR, f), 'utf8');
        const window = {};
        vm.runInContext(src, vm.createContext({ window }), { filename: f });
        const sid = Object.keys(window.AR_SCENES)[0];
        const entry = Object.values(window.AR_SCENES[sid])[0];
        const clues = Object.keys(entry.visuals);
        const notes = clues.filter((id) => entry.visuals[id].note);
        assert.equal(notes.length, clues.length, `${f}: every clue has its note`);
        // A `note:` property (a line that opens with it) per clue, no more.
        assert.equal((src.match(/^\s*note:\s*\{/gm) || []).length, clues.length, `${f}: one note block per clue`);
    }
    for (const [f, id] of [['tourism-03_tourism_03_loc2.js', 'handwritten_desk_note'], ['tourism-05_tourism_05_loc2.js', 'tour05_mobility_note']]) {
        const src = readSource(join(SCENES_DIR, f), 'utf8');
        assert.equal((src.match(new RegExp('\\b' + id + ':\\s*\\{', 'g')) || []).length, 2, `${f}: ${id} is a key of visuals and of lively.visuals`);
    }
});

test('verify 1: the card shows the calls and the words in its fixed order for the clue, and so does the module', () => {
    // The card does not list the options as authored: it
    // shows them in js/option-order.js's fixed order for the clue (the right
    // option stood first at nearly every clue), and the module, which the kit
    // loads with option-order.js, prints that same order with the clue's question.
    const at = VIEWER.indexOf('var Findings = (function () {');
    const end = VIEWER.indexOf('return { boot: boot, setScene: setScene', at);
    assert.ok(at > 0 && end > at, 'the Findings block is found');
    const findings = VIEWER.slice(at, end);
    assert.match(findings, /optionOrder\(j\.opts\.length, 'call'\)\.forEach\(function \(i\)/, 'the calls, in the card\'s order');
    assert.match(findings, /optionOrder\(\(note\.options \|\| \[\]\)\.length, 'cloze'\)\.forEach\(function \(i\)/, 'the words, in the card\'s order');
    assert.match(findings, /return O\.permutation\(count, O\.key\(\(sc && sc\.scenarioId\) \|\| sid, locId, active, part\)\);/,
        'keyed by the config\'s scenario, its location, the clue and the part');
    assert.doesNotMatch(findings, /Math\.random/, 'nothing else reorders them');
    assert.doesNotMatch(findings, /(opts|options)\s*\.\s*(sort|reverse)\(/, 'nothing sorts them (the one sort orders the clues, by ring)');
    const overlay = read('ar-app/js/ar-overlay.js');
    assert.match(overlay, /judge: v\.judge \|\| null/, 'the overlay passes the judgement on as authored');
    assert.match(overlay, /note: v\.note \|\| null/, 'and the note');

    // At every clue of the catalogue, the module with option-order.js gives
    // the order the card shows.
    const OO = createRequire(import.meta.url)(resolve(REPO, 'ar-app/js/option-order.js'));
    globalThis.MarsOptionOrder = OO;
    try {
        let clues = 0;
        for (const st of STATIONS) {
            const entry = SCENES[st.scenario.id][st.loc.id];
            for (const h of st.hotspots) {
                const v = entry.visuals[h.id];
                const card = (list, part) => OO.permutation(list.length, OO.key(entry.scenarioId, entry.locationId, h.id, part)).map((i) => list[i]);
                for (const lang of ['en', 'el']) {
                    const fc = CJ.forClue(st.scenario.id, st.loc.id, h.id, lang, SCENES);
                    assert.deepEqual(fc.options.map((o) => o.label), card(v.judge.opts, 'call').map((o) => pick(o.label, lang)), `${h.id} ${lang}: calls`);
                    // The words in the report's language, English, in every language (see below).
                    assert.deepEqual(fc.cloze.words.map((w) => w.word), card(v.note.options, 'cloze').map((o) => pick(o.word, 'en')), `${h.id} ${lang}: words`);
                }
                clues++;
            }
        }
        assert.ok(clues >= 100, 'the walk checked ' + clues + ' clues');
    } finally {
        delete globalThis.MarsOptionOrder;
    }
});

test('the card\'s "observed" value: reading when authored, else observed', () => {
    assert.match(VIEWER, /els\.now\.textContent = pick\(m\.reading\) \|\| pick\(m\.observed\) \|\| '—';/,
        'the card prints reading first');
    assert.match(VIEWER, /els\.exp\.textContent = pick\(m\.expected\) \|\| '—';/);
    let both = 0;
    for (const st of STATIONS) {
        for (const h of st.hotspots) {
            const v = SCENES[st.scenario.id][st.loc.id].visuals[h.id];
            for (const lang of ['en', 'el']) {
                const fc = CJ.forClue(st.scenario.id, st.loc.id, h.id, lang, SCENES);
                assert.equal(fc.observed, pick(v.reading, lang) || pick(v.observed, lang), `${h.id} ${lang}: observed`);
                assert.equal(fc.expected, pick(v.expected, lang), `${h.id} ${lang}: expected`);
                assert.ok(fc.observed && fc.expected, `${h.id} ${lang}: both values authored`);
                if (v.reading && pick(v.reading, lang) !== pick(v.observed, lang)) both++;
            }
        }
    }
    assert.ok(both > 0, 'the rule matters: some clues word reading and observed differently');
});

test('every built-in clue has a judgement and a cloze, each with one right answer and a why for every wrong one', () => {
    let clues = 0;
    for (const st of STATIONS) {
        for (const h of st.hotspots) {
            for (const lang of ['en', 'el']) {
                const fc = CJ.forClue(st.scenario.id, st.loc.id, h.id, lang, SCENES);
                const id = `${st.scenario.id}/${h.id} ${lang}`;
                assert.ok(fc, `${id}: forClue answers`);
                assert.ok(fc.question, `${id}: a question`);
                assert.equal(fc.options.filter((o) => o.ok).length, 1, `${id}: one right call`);
                assert.ok(fc.options.length >= 2, `${id}: a choice`);
                for (const o of fc.options) {
                    assert.ok(o.label, `${id}: every call has a label`);
                    assert.equal(!!o.why, !o.ok, `${id}: a why on every wrong call, none on the right one`);
                }
                const c = fc.cloze;
                assert.ok(c && c.pre !== undefined && c.gloss && c.term, `${id}: a cloze with its meaning`);
                assert.equal(c.words.filter((w) => w.ok).length, 1, `${id}: one right word`);
                for (const w of c.words) assert.equal(!!w.why, !w.ok, `${id}: a why on every wrong word`);
                assert.equal(c.answer, c.words.find((w) => w.ok).word);
                assert.equal(c.sentence, c.pre + c.answer + c.post, `${id}: the finished sentence`);
                if (lang === 'en') clues++;
            }
        }
    }
    assert.ok(clues >= 140, 'every clue of the catalogue: ' + clues);
});

test('language: the one asked for, then English, then Greek', () => {
    const scenes = { s: { l: { visuals: {
        a: { judge: { q: { en: 'Q?', el: 'Ε;' }, opts: [{ label: { en: 'Yes', el: 'Ναι' }, ok: true }, { label: { en: 'No' }, ok: false, why: { el: 'μόνο' } }] } }
    } } } };
    const el = CJ.forClue('s', 'l', 'a', 'el', scenes);
    assert.equal(el.question, 'Ε;');
    assert.equal(el.options[1].label, 'No', 'no Greek label: English');
    assert.equal(el.options[1].why, 'μόνο', 'no English either: Greek');
    assert.equal(CJ.forClue('s', 'l', 'a', 'fr', scenes).question, 'Q?', 'an unknown language reads English');
    assert.equal(el.cloze, null, 'no note, no cloze');
    assert.deepEqual([el.observed, el.expected], ['', ''], 'no values authored: empty, not undefined');
});

test('null where the card has nothing to ask: teacher-made scenes, unknown clues, configs not loaded', () => {
    assert.equal(CJ.forClue('hvac-refrigeration-05', 'walk-in-cooler', 'no_such_clue', 'en', SCENES), null);
    assert.equal(CJ.forClue('no-such-scenario', 'x', 'y', 'en', SCENES), null);
    assert.equal(CJ.forClue('hvac-refrigeration-05', 'walk-in-cooler', 'hvac05_tev_stuck_closed', 'en', {}), null,
        'configs not loaded');
    // A visuals entry with neither (the Scene Builder's toEngineScene emits
    // no judge and no note: docs/architecture/05-ar-runtime.md).
    assert.equal(CJ.forClue('s', 'l', 'a', 'en', { s: { l: { visuals: { a: { anim: 'mark' } } } } }), null);
    assert.equal(CJ.forClue('s', 'l', 'a', 'en', { s: { l: { visuals: { a: { judge: { q: { en: 'Q' }, opts: [] } } } } } }), null,
        'a judgement with no calls is no judgement (the card\'s hasJudge)');
    // The default is window.AR_SCENES (globalThis outside a browser).
    globalThis.AR_SCENES = SCENES;
    try {
        assert.ok(CJ.forClue('hvac-refrigeration-05', 0, 'hvac05_tev_stuck_closed', 'en'), 'by index, from the global');
    } finally {
        delete globalThis.AR_SCENES;
    }
});

test('the report\'s language: in Greek the copied text stays English, the help around it is Greek', () => {
    // In Greek mode what a student copies
    // into the report stays English; instructions and help are Greek.
    assert.equal(CJ.REPORT_LANG, 'en');
    let n = 0;
    for (const st of STATIONS) {
        for (const h of st.hotspots) {
            const v = SCENES[st.scenario.id][st.loc.id].visuals[h.id];
            const el = CJ.forClue(st.scenario.id, st.loc.id, h.id, 'el', SCENES);
            const id = `${st.scenario.id}/${h.id}`;
            const right = v.note.options.find((o) => o.ok);
            assert.equal(el.cloze.pre, pick(v.note.pre, 'en'), id + ': the sentence before the gap, English');
            assert.equal(el.cloze.post, pick(v.note.post, 'en'), id + ': after the gap, English');
            assert.equal(el.cloze.term, pick(v.note.term, 'en'), id + ': the term, English');
            assert.equal(el.cloze.answer, pick(right.word, 'en'), id + ': the right word, English');
            assert.equal(el.cloze.sentence, pick(v.note.pre, 'en') + pick(right.word, 'en') + pick(v.note.post, 'en'), id + ': the finding, English');
            assert.equal(el.cloze.gloss, pick(v.note.gloss, 'el'), id + ': the meaning, Greek');
            assert.equal(el.question, pick(v.judge.q, 'el'), id + ': the question, Greek');
            assert.deepEqual(el.options.map((o) => o.label), v.judge.opts.map((o) => pick(o.label, 'el')), id + ': the calls, Greek');
            assert.deepEqual(el.options.map((o) => o.why), v.judge.opts.map((o) => (o.ok ? '' : pick(o.why, 'el'))), id + ': their whys, Greek');
            assert.deepEqual(el.cloze.words.map((w) => w.why), v.note.options.map((o) => (o.ok ? '' : pick(o.why, 'el'))), id + ': the words\' whys, Greek');
            assert.equal(el.observed, pick(v.reading, 'el') || pick(v.observed, 'el'), id + ': the values, Greek');
            n++;
        }
    }
    assert.ok(n >= 140, 'every clue: ' + n);
    // A sentence authored in Greek only keeps its Greek (pick falls back), so nothing prints blank.
    const g = CJ.forClue('s', 'l', 'a', 'el', { s: { l: { visuals: { a: { note: {
        pre: { el: 'Η ' }, post: { el: '.' }, gloss: { el: 'γ' }, term: { el: 'τ' }, options: [{ word: { el: 'λέξη' }, ok: true }],
    } } } } } });
    assert.equal(g.cloze.sentence, 'Η λέξη.');
});

test('the card\'s option order: through window.MarsOptionOrder when the page has it, with the card\'s keys; else authored', () => {
    // js/option-order.js comes with the camera session's scene work
    // (window.MarsOptionOrder: permutation(count, key), apply(list, key), key
    // [scenarioId, locationId, clueId, part] joined by "|"; part 'cloze' for
    // the words, 'call' for the judgement as first shown). A stub stands in.
    const entry = {
        scenarioId: 's', locationId: 'loc-1', visuals: {
            c: {
                judge: { q: { en: 'Q?' }, opts: [{ label: { en: 'A' }, ok: true }, { label: { en: 'B' }, ok: false, why: { en: 'no' } }] },
                note: {
                    pre: { en: 'The ' }, post: { en: '.' }, gloss: { en: 'g' }, term: { en: 't' },
                    options: [{ word: { en: 'w1' }, ok: true }, { word: { en: 'w2' }, ok: false, why: { en: 'x' } }, { word: { en: 'w3' }, ok: false, why: { en: 'y' } }],
                },
            },
        },
    };
    const set = { s: { 'loc-1': entry, 0: entry } };
    const keys = [];
    globalThis.MarsOptionOrder = { apply(list, key) { keys.push(key); return list.slice().reverse(); } };
    try {
        const fc = CJ.forClue('s', 0, 'c', 'en', set);
        assert.deepEqual(keys.slice().sort(), ['s|loc-1|c|call', 's|loc-1|c|cloze'],
            'the card\'s keys, with the config\'s own location id even when asked by index');
        assert.deepEqual(fc.options.map((o) => o.label), ['B', 'A']);
        assert.deepEqual(fc.cloze.words.map((w) => w.word), ['w3', 'w2', 'w1']);
        // The answers are named by their text, in any order.
        assert.equal(fc.options.find((o) => o.ok).label, 'A');
        assert.equal(fc.options.find((o) => !o.ok).why, 'no');
        assert.equal(fc.cloze.answer, 'w1');
        assert.equal(fc.cloze.sentence, 'The w1.');
        // A result that is not an order of the list leaves the authored order.
        globalThis.MarsOptionOrder = { apply: () => ['x'] };
        assert.deepEqual(CJ.forClue('s', 'loc-1', 'c', 'en', set).options.map((o) => o.label), ['A', 'B']);
        globalThis.MarsOptionOrder = { apply: () => null };
        assert.deepEqual(CJ.forClue('s', 'loc-1', 'c', 'en', set).cloze.words.map((w) => w.word), ['w1', 'w2', 'w3']);
    } finally {
        delete globalThis.MarsOptionOrder;
    }
    assert.deepEqual(CJ.forClue('s', 'loc-1', 'c', 'en', set).options.map((o) => o.label), ['A', 'B'], 'no module: the authored order');
    // The kit loads the module with the scene configs when the page lacks it.
    assert.match(hubSource(), /window\.MarsOptionOrder \|\| cmLoadScript\('js\/option-order\.js'\)/);
    // And this branch does not ship one of its own.
    assert.ok(!existsSync(resolve(REPO, 'ar-app/js/option-order.js')) || /MarsOptionOrder/.test(read('ar-app/js/option-order.js')),
        'option-order.js is the camera session\'s, when present');
});

test('the printed cooler line reaches the water on the floor under the door', () => {
    const art = read('ar-app/images/scenes/hvac-refrigeration-01_walk_in_cooler.svg');
    const pool = art.match(/translate\((\d+),(\d+)\)">\s*<path d="M20 30 Q50 20/);
    const [, , x, y] = CJ.PAPER_PLACES['hvac-refrigeration-01'].walk_in_cooler.door_propping_evidence;
    assert.ok(pool && +pool[1] >= 80 && +pool[1] + 240 <= 340 && +pool[2] + 22 > 700);
    assert.ok(x > +pool[1] + 20 && x < +pool[1] + 240 && y > +pool[2] + 24 && y < +pool[2] + 42);
});

test('the printed oil line ends on the rim of the crankcase sight glass', () => {
    const [, , x, y] = CJ.PAPER_PLACES['hvac-refrigeration-02'].compressor_unit.low_oil_sight_glass;
    const d = Math.hypot(x - 730, y - 638);
    assert.ok(d >= 11 && d <= 15);
});

test('the call line on paper ends beside the transcript on the tablet', () => {
    const [, , x, y] = CJ.PAPER_PLACES['hvac-refrigeration-03'].technician_view.phone_recording_excerpt;
    assert.ok(x > 300 && x <= 320 && y > 640 && y < 720);
});

test('the rooftop line meets the pipe just beyond the kink without its dot covering the bend', () => {
    const [, , x, y] = CJ.PAPER_PLACES['hvac-refrigeration-04'].outdoor_unit_area.hvac04_odu3_bend_hazard;
    assert.ok(x > 912 && x < 938 && y >= 344 && y <= 351);
});

test('the customer paper lines reach the phone, testimony, law and printed calls', () => {
    const sites = CJ.PAPER_PLACES['hvac-refrigeration-03'].customer_view;
    function reaches(id, left, top, right, bottom) {
        const [, , x, y] = sites[id];
        assert.ok(x >= left && x <= right && y >= top && y <= bottom, id);
    }
    reaches('salesperson_email_promise', 38, 410, 142, 480);
    reaches('neighbor_heat_testimony', 905, 159, 945, 234);
    reaches('consumer_law_printout', 924, 563, 1086, 611);
    reaches('service_call_history', 588, 310, 722, 395);
});

test('placeOf: every built-in clue has its number beside its object, and a line to it, in the order of the rings', () => {
    const overlay = read('ar-app/js/ar-overlay.js');
    assert.match(overlay, /\.sort\(function \(a, b\) \{ return VISUALS\[a\.id\]\.order - VISUALS\[b\.id\]\.order; \}\);\s*list\.forEach\(function \(f, i\) \{ f\.n = i \+ 1;/);
    // A number is 6.2 mm wide on a picture at most 190 mm wide: 39 of the
    // scene's 1200 units, 45 on the smallest picture a set prints.
    const WIDE = 45;
    let clues = 0;
    const seen = new Set();
    for (const st of STATIONS) {
        const entry = SCENES[st.scenario.id][st.loc.id], id = `${st.scenario.id}/${st.loc.id}`;
        const { width, height } = entry.coordinateSpace || { width: 1200, height: 800 };
        const table = CJ.PAPER_PLACES[entry.scenarioId][entry.locationId];
        assert.deepEqual(Object.keys(table).sort(), st.hotspots.map((h) => h.id).sort(), `${id}: a place for each clue, and for nothing else`);
        seen.add(`${entry.scenarioId}/${entry.locationId}`);
        const places = st.hotspots.map((h) => {
            const p = CJ.placeOf(st.scenario.id, st.loc.id, h.id, SCENES), at = `${id}/${h.id}`;
            const [x, y, endX, endY] = [p.x * width / 100, p.y * height / 100, p.to.x * width / 100, p.to.y * height / 100];
            assert.deepEqual([x, y, endX, endY].map(Math.round), table[h.id], at);
            assert.equal(p.order, entry.visuals[h.id].order, `${at}: the ring's rank`);
            assert.ok(x > WIDE / 2 && x < width - WIDE / 2 && y > WIDE / 2 && y < height - WIDE / 2, `${at}: the whole number is on the picture`);
            assert.ok(endX > 0 && endX < width && endY > 0 && endY < height, `${at}: and so is the end of its line`);
            const long = Math.hypot(endX - x, endY - y);
            assert.ok(long > WIDE / 2 + 5 && long < 200, `${at}: a line that shows and does not wander (${Math.round(long)})`);
            clues++;
            return { x, y, order: p.order, at };
        });
        assert.equal(new Set(places.map((p) => p.order)).size, places.length, `${id}: every clue has a number of its own`);
        places.forEach((a, i) => places.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > WIDE, `${a.at} and ${b.at}: one number on the other`)));
    }
    assert.ok(clues >= 140, 'every clue: ' + clues);
    for (const [s, stations] of Object.entries(CJ.PAPER_PLACES)) {
        for (const l of Object.keys(stations)) assert.ok(seen.has(`${s}/${l}`), `${s}/${l}: places of a station that is not there`);
    }
    // A scene without places of its own on paper: the ring's (ar-overlay.js:
    // the anchor, moved by ringOff) and the object under it.
    assert.match(overlay, /f\.ringX0 = a\.x \+ off\.x; f\.ringY0 = a\.y \+ off\.y;/);
    const bare = { s: { l: { scenarioId: 's', locationId: 'l', coordinateSpace: { width: 1000, height: 500 }, visuals: { h: { order: 2, anchor: { x: 100, y: 200 }, ringOff: { x: 50, y: -100 } } } } } };
    assert.deepEqual(CJ.placeOf('s', 'l', 'h', bare), { order: 2, x: 15, y: 20, to: { x: 10, y: 40 } });
    for (const [s, l, h] of [['none', 'l', 'h'], [STATIONS[0].scenario.id, 'none', 'h'], [STATIONS[0].scenario.id, STATIONS[0].loc.id, 'none']]) {
        assert.equal(CJ.placeOf(s, l, h, SCENES), null, 'no ring, no place');
    }
    assert.equal(CJ.placeOf('s', 'l', 'h', { s: { l: { visuals: { h: { order: 1 } } } } }), null, 'an entry without an anchor has no ring');
});

test('pure: no DOM, no network, and the diagnosis is never read', () => {
    const code = CJ_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /\bdocument\b|fetch\(|XMLHttpRequest|localStorage/, 'no DOM or I/O');
    assert.doesNotMatch(code, /expectedDiagnosis/, 'the diagnosis is never read');
    assert.equal(CJ.configSrc('a b', 'c/d'), 'js/ar-scenes/a%20b_c%2Fd.js', 'ids are encoded into the path');
});
