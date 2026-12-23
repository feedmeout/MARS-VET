/**
 * The printed set asks the AR loupe's judgement instead of printing the
 * expected finding (seam PAPER-KIT-LOUPE; "match AR").
 *
 * hub.html's generator never reads a clue's expectedDiagnosis: the AR card
 * does not show it (scene-viewer.html renderJudgment; ar-overlay.js suppresses its
 * callout there), so paper students must not read a finding AR students never saw.
 * For every clue the paper asks what the card asks: the observed and expected
 * values, the question and its calls, the finding sentence with its gap and its
 * words. The answers and each wrong answer's `why` stand upside down: at the foot of
 * the case for the clues the whole team answers there, on the other side of the
 * sheet from the question everywhere else. As on the card, a clue goes by its
 * number: its label, "the answer the student is there to find", stands with the
 * answers.
 *
 * A clue some roles see is asked on the cards of those roles, one box for a call. A
 * clue every role sees is asked once, on the sheet the team shares, with a box for
 * each role, since on a phone every student gives an answer of their own. In a Greek
 * set what a student copies into the report stays English (the words, the sentence
 * around the gap, the finished sentence with the answers); the instructions, the
 * question, its calls, the word's meaning and every `why` are Greek.
 *
 * What these tests hold:
 *   - the generator reads no expectedDiagnosis, and loads the scene configs
 *     (through js/clue-judgement.js) and the card's option order
 *     (js/option-order.js) before it builds a sheet, with a timeout, and builds
 *     none without them;
 *   - PARITY: the generator's own clue and answer builders (clueHtml, checkHtml,
 *     judgementOf, lifted from hub.html and run with its own tl, tlx, L and
 *     escaping) print, for every built-in station, clue and language, in both forms,
 *     exactly the question, calls, whys, meaning, sentence and words of the scene
 *     config, in the card's order, with the clue's label at the answer alone, and
 *     nothing of the diagnosis;
 *   - a Greek set prints the copied text in English, marked so, and the rest in
 *     Greek;
 *   - the clues are given out by the AR arm's visibility predicate, the answers are
 *     turned upside down, and no finding stands on any sheet.
 * Which question stands on which side is tests/unit/print-set-four-sides.test.mjs's;
 * that each fits its paper, tests/e2e/print-set.spec.mjs's.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import {
    parseScenariosData, repoPaths, loadNormalizer, liftFunction, liftConstExpression,
} from '../../scripts/prescene-sources.mjs';
import { readSource, hubSource, withMV, loadMV, loadFn } from './source.mjs';
import { printSet, catalogue, sheetOf, cardOf, blocks, textOf } from './print-set.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '..', '..');
const PATHS = repoPaths(REPO);
const HUB = hubSource();
const GEN = liftFunction(HUB, 'generateCaseMats').body;
const CJ = createRequire(import.meta.url)(resolve(REPO, 'ar-app/js/clue-judgement.js'));

// Line comments first, then block comments (the kit's comments quote code).
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

function loadScenes() {
    const dir = resolve(REPO, 'ar-app/js/ar-scenes');
    const window = {};
    const ctx = withMV(vm.createContext({ window }));
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) vm.runInContext(readSource(join(dir, f), 'utf8'), ctx);
    return window.AR_SCENES;
}
const SCENES = loadScenes();

function stations() {
    const data = parseScenariosData(readSource(PATHS.data, 'utf8'));
    const normalize = loadNormalizer(PATHS);
    const seen = new Map();
    for (const sector of Object.keys(data)) {
        for (const s of data[sector].scenarios || []) if (s && s.id && !seen.has(s.id)) seen.set(s.id, normalize(JSON.parse(JSON.stringify(s))));
    }
    const out = [];
    for (const s of seen.values()) s.locations.forEach((loc, li) => out.push({ scenario: s, loc, li }));
    return out;
}
const STATIONS = stations();
/** A clue with a number on its picture, as every built-in one has (js/clue-judgement.js placeOf). */
const PLACE = { order: 1 };

/**
 * The generator's builders, as the page runs them: its tl, deAR, together, tlx,
 * L and CM_LABELS, mcV2Escape, chipFor, chipIsAnswer, judgementOf, enLang,
 * numberSign, clueHtml and checkHtml, lifted from hub.html and bound to one
 * station and language.
 */
function kitBuilders(scenario, location, cardLang) {
    const parts = ['tl', 'deAR', 'together', 'tlx', 'L', 'chipFor', 'chipIsAnswer', 'judgementOf', 'enLang', 'numberSign', 'clueHtml', 'checkHtml']
        .map((name) => `const ${name} = ${liftConstExpression(GEN, name)};`).join('\n');
    const shared = ['CM_LABELS', 'CM_ROLE_META', 'CM_ROLE_ORDER'].map((name) => `const ${name} = ${liftConstExpression(HUB, name)};`).join('\n');
    const esc = liftFunction(HUB, 'mcV2Escape').text;
    // The scenario's pooled vocabulary, as generateCaseMats pools it.
    const body = `${esc}\n${shared}\n${parts}
        const kitVocabByTerm = {};
        (scenario.locations || []).forEach((loc) => (((loc.content || {}).vocabulary) || []).forEach((v) => {
            const t = tl(v.term) || '';
            if (t && !kitVocabByTerm[t.toLowerCase()]) kitVocabByTerm[t.toLowerCase()] = v;
        }));
        return { tl, tlx, paper: (text) => together(deAR(text)), judgementOf, clueHtml, checkHtml, chipIsAnswer };`;
    const window = { MARSVET_ClueJudgement: { forClue: (s, l, h, lang) => CJ.forClue(s, l, h, lang, SCENES) } };
    return new Function('window', 'MARSVET_ClueJudgement', 'scenario', 'location', 'cardLang', 'MV', body)(
        window, window.MARSVET_ClueJudgement, scenario, location, cardLang, loadMV());
}

const unescape = (s) => String(s).replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// An element by its class, whatever else its tag carries (a Greek kit marks
// its English with lang="en").
const all = (html, cls) => [...html.matchAll(new RegExp(`<(\\w+) class="${cls}"[^>]*>([\\s\\S]*?)</\\1>`, 'g'))].map((m) => unescape(m[2]));

test('the generator reads no expectedDiagnosis any more', () => {
    assert.doesNotMatch(code(GEN), /expectedDiagnosis/, 'no read of the finding in generateCaseMats');
    assert.doesNotMatch(code(GEN), /cm-finding|\.diag\b/, 'and nothing left of the printed finding');
    assert.doesNotMatch(HUB, /\.cm-finding\s*\{/, 'its style is gone');
});

test('no sheet of any built-in scenario prints a finding, the teacher\'s included', async () => {
    const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();
    let findings = 0;
    for (const { scenario } of STATIONS.filter((st) => st.li === 0)) {
        const own = scenario.locations.flatMap((loc) => ((loc.content || {}).hotspots || []).flatMap((h) => ['en', 'el'].map((l) => squash(h.expectedDiagnosis && h.expectedDiagnosis[l])))).filter(Boolean);
        assert.ok(own.length > 0, `${scenario.id}: findings are authored, so there is something to look for`);
        findings += own.length;
        const raw = catalogue().find((s) => s.id === scenario.id);
        for (const lang of ['en', 'el']) {
            for (const mechanism of ['ASYMMETRIC', 'SYMMETRIC']) {
                for (const sheet of await printSet(raw, { lang, mechanism })) {
                    const text = squash(unescape(sheet.html.replace(/></g, '> <')));
                    assert.deepEqual(own.filter((d) => text.includes(d)), [], `${scenario.id} ${lang} ${mechanism}: ${sheet.kind} ${sheet.station}`);
                }
            }
        }
    }
    assert.ok(findings > 280, 'findings looked for: ' + findings);
});

test('the old reason for printing the finding is rewritten, with the reason it stopped', () => {
    assert.doesNotMatch(GEN, /Carry\s+both for medium parity/, 'the comment that justified printing it');
    assert.match(GEN, /The expectedDiagnosis does not print\./);
    assert.match(GEN, /seam PAPER-KIT-LOUPE/);
});

test('the scene configs load before any sheet is built, with a timeout, and no set is made without them', () => {
    // A file that did not come used to leave its questions out, or to print
    // the answers in another order than the app's, and nobody was told.
    const wait = GEN.indexOf('const [sceneDocs, ...loaded] = await Promise.all([');
    const stop = GEN.indexOf('if (!loaded.every(Boolean)) { cmNoSet(); return; }');
    assert.ok(wait > 0 && wait < stop && stop < GEN.indexOf('for (let i = 0; i < scenario.locations.length; i++)'), 'read, checked, then the first station');
    const asked = GEN.slice(wait, stop);
    assert.match(asked, /cmReadScene\(scenario, loc\)/, 'the teacher\'s own scenes');
    assert.match(asked, /cmLoadSceneConfigs\(scenario\)/, 'the configs');
    assert.match(asked, /window\.MARSVET_BriefModel \? true : cmLoadScript\('js\/brief-model\.js'\)/, 'and the cards\' text model');
    const one = liftFunction(HUB, 'cmLoadScript').body;
    assert.match(one, /setTimeout\(\(\) => done\(false\), \d+\)/, 'a stalled load settles');
    assert.match(one, /s\.onerror = \(\) => done\(false\)/, 'a failed load settles');
});

test('a ready station needs its config, a teacher\'s own station has none, and a scene that cannot be read is told', async () => {
    const run = (scenario, { fail = [], ready = ['a', 'b'] } = {}) => {
        const asked = [];
        const scope = {
            hubReadyStories: new Map([['s', { locations: ready.map((id) => ({ id })) }]]),
            MARSVET_ClueJudgement: { configSrc: (s, l) => `${s}_${l}` },
            cmLoadScript: async (src) => {
                asked.push(src);
                if (fail.includes(src)) return false;
                if (/^s_/.test(src)) { const all = scope.AR_SCENES = scope.AR_SCENES || { s: {} }; all.s[src.slice(2)] = {}; }
                return true;
            },
        };
        scope.window = scope;
        return loadFn(HUB, 'cmLoadSceneConfigs', scope)(scenario).then((ok) => [ok, asked.join(' ')]);
    };
    const two = { id: 's', locations: [{ id: 'a' }, { id: 'b' }] };
    const modules = 'js/clue-judgement.js js/option-order.js';
    assert.deepEqual(await run(two), [true, `${modules} s_a s_b`]);
    assert.deepEqual(await run(two, { fail: ['s_b'] }), [false, `${modules} s_a s_b`], 'one station\'s file is missing');
    assert.deepEqual(await run(two, { fail: ['js/option-order.js'] }), [false, modules], 'or the card\'s order');
    assert.deepEqual(await run({ id: 's', locations: [{ id: 'a', customSceneId: 'x' }, { id: 'new' }] }), [true, modules], 'the teacher\'s scene, and a station the teacher added');
    assert.deepEqual(await run({ id: 'custom-1', locations: [{ id: 'a' }] }), [true, modules], 'a story of the teacher\'s own');

    // The teacher's scene: none, the scene, or a rejection that ends in cmNoSet
    // (generatePrintKit), not in the ready picture under the teacher's points.
    const read = (loc, answer, page = {}) => loadFn(HUB, 'cmReadScene', {
        db: {}, hubWithTimeout: (p, ms) => { assert.equal(ms, 8000); return p; }, CustomScenes: { readForLocation: answer }, window: { CustomScenes: {} }, ...page,
    })({ id: 's' }, loc);
    assert.equal(await read({ id: 'a' }, () => assert.fail('nothing to ask for')), null);
    assert.equal((await read({ id: 'a', customSceneId: 'x' }, async (s, l) => ({ image: `${s}/${l}` }))).image, 's/a');
    for (const scene of [null, { image: '' }]) {
        await assert.rejects(read({ id: 'a', customSceneId: 'x' }, async () => scene), 'the assigned picture is missing');
    }
    await assert.rejects(read({ id: 'a', customSceneId: 'x' }, async () => { throw new Error('offline'); }));
    for (const page of [{ db: null }, { window: {} }]) {
        await assert.rejects(read({ id: 'a', customSceneId: 'x' }, () => assert.fail('there is nobody to ask'), page), 'a scene is set and cannot be asked for');
        assert.equal(await read({ id: 'a' }, () => assert.fail('nothing to ask for'), page), null, 'no scene: nothing is missing');
    }
});

test('PARITY: every clue the paper asks equals its scene config, in every language and in both forms, in the card\'s order', () => {
    let checked = 0;
    for (const st of STATIONS) {
        for (const lang of ['en', 'el']) {
            const K = kitBuilders(st.scenario, st.loc, lang);
            const hs = (st.loc.content || {}).hotspots || [];
            hs.forEach((h, idx) => {
                // As plain data: the configs ran in a sandbox, and its arrays
                // carry that realm's prototype.
                const fc = JSON.parse(JSON.stringify(CJ.forClue(st.scenario.id, st.loc.id, h.id, lang, SCENES)));
                const where = `${st.scenario.id}/${h.id} ${lang}`;
                const it = {
                    n: idx + 1, id: h.id, label: K.tlx(h.label), prompt: K.tlx(h.observationPrompt),
                    judge: K.judgementOf(h), roles: null, vocab: h.vocabularyLink || null, place: PLACE,
                };
                assert.ok(it.judge, `${where}: the kit reads a judgement`);
                const strip = K.checkHtml(it);
                const kit = (s) => K.paper(s);   // what the kit does to every text it prints
                // By its number: on a role's own card and on the shared sheet it
                // stands at the question, on the case beside it.
                assert.match(K.clueHtml(it, false, true), new RegExp(`<p class="cm-clue-h"><span class="cm-n">${it.n}</span> <span class="cm-clue-see">`), `${where}: its number`);
                assert.doesNotMatch(K.clueHtml(it, true, false), /class="cm-n"/, where);
                assert.ok(unescape(strip).startsWith(`${it.n}. ${unescape(it.label)}: ✓`), `${where}: its label, at the answer`);
                // On a role's own card, and on the sheet the whole team shares.
                for (const [clue, students] of [[K.clueHtml(it, false, true), 1], [K.clueHtml(it, true, true), 4]]) {
                    assert.match(clue, new RegExp(`data-clue="${h.id}"`), `${where}: the clue block names its clue`);
                    const head = /<p class="cm-clue-h">([\s\S]*?)<\/p>/.exec(clue)[1].replace(/<span class="cm-(n|clue-see|vchip)">[\s\S]*?<\/span>/g, '');
                    assert.equal(head.trim(), '', `${where}: the number, the values and the word, no label`);
                    // The comparison line, as the card shows it.
                    assert.deepEqual(all(clue, 'cm-clue-obs'), [kit(fc.observed)], `${where}: you see`);
                    assert.deepEqual(all(clue, 'cm-clue-exp'), [kit(fc.expected)], `${where}: expected`);
                    // Step one: the question and its calls, as tick boxes, in order.
                    assert.deepEqual(all(clue, 'cm-clue-q'), [kit(fc.question)], `${where}: question`);
                    assert.deepEqual(all(clue, 'cm-clue-opt'), fc.options.map((o) => kit(o.label)), `${where}: calls`);
                    assert.equal((clue.match(/class="cm-tick"/g) || []).length, fc.options.length * students, `${where}: a box per call for each student`);
                    // Step two: the meaning, the sentence with its gap, the words.
                    assert.deepEqual(all(clue, 'cm-cloze-gloss'), [kit(fc.cloze.gloss)], `${where}: meaning`);
                    assert.deepEqual(all(clue, 'cm-cloze-pre'), [kit(fc.cloze.pre)], `${where}: sentence before the gap`);
                    assert.deepEqual(all(clue, 'cm-cloze-post'), [kit(fc.cloze.post)], `${where}: sentence after the gap`);
                    assert.equal((clue.match(/class="cm-gap"/g) || []).length, 1, `${where}: one gap`);
                    assert.deepEqual(all(clue, 'cm-word'), fc.cloze.words.map((w) => kit(w.word)), `${where}: words`);
                    assert.doesNotMatch(clue, /cm-check/, `${where}: no answer beside its question`);
                }
                // The answers: the right call, each wrong call and its why; the
                // finished sentence and each wrong word and its why.
                const okCall = fc.options.find((o) => o.ok);
                const wrongCalls = fc.options.filter((o) => !o.ok);
                const wrongWords = fc.cloze.words.filter((w) => !w.ok);
                assert.deepEqual(all(strip, 'cm-check-ok'), [kit(okCall.label), kit(fc.cloze.answer)], `${where}: the right call and word`);
                assert.deepEqual(all(strip, 'cm-check-opt'), wrongCalls.map((o) => kit(o.label)), `${where}: wrong calls`);
                assert.deepEqual(all(strip, 'cm-check-word'), wrongWords.map((w) => kit(w.word)), `${where}: wrong words`);
                assert.deepEqual(all(strip, 'cm-check-why'), [...wrongCalls.map((o) => kit(o.why)), ...wrongWords.map((w) => kit(w.why))],
                    `${where}: every why, in order`);
                assert.deepEqual(all(strip, 'cm-check-sentence'), [kit(fc.cloze.sentence)], `${where}: the finished sentence`);
                // Nothing of the diagnosis, in the question or in the answer.
                for (const l of ['en', 'el']) {
                    const d = (h.expectedDiagnosis && h.expectedDiagnosis[l]) || '';
                    if (d) assert.ok(!unescape(K.clueHtml(it, false, true) + strip).includes(d), `${where}: the ${l} diagnosis is not printed`);
                }
                checked++;
            });
        }
    }
    assert.ok(checked >= 280, 'every clue in both languages: ' + checked);
});

test('a clue without a place on the picture keeps its label and prompt at its question', () => {
    // A clue in the teacher's own copy of a ready story that its picture has no
    // ring for: nothing on the picture leads to it.
    const st = STATIONS.find((s) => s.scenario.id === 'hvac-refrigeration-01');
    const K = kitBuilders(st.scenario, st.loc, 'en');
    const h = st.loc.content.hotspots[0];
    const it = { n: 1, id: h.id, label: K.tlx(h.label), prompt: K.tlx(h.observationPrompt), judge: K.judgementOf(h), roles: null, vocab: null };
    assert.ok(unescape(K.clueHtml(it, true, false)).includes(`${unescape(it.label)} — ${unescape(it.prompt)}`));
    assert.ok(unescape(K.checkHtml(it)).startsWith('1. ✓'), 'and the answer goes by the number alone');
});

test('a chip that names the gap\'s answer waits for the answers, as the card hides the word', () => {
    // Week 0's stamp clue links "approval", the cloze's own answer.
    const st = STATIONS.find((s) => s.scenario.id === 'week0-ministry-01'
        && ((s.loc.content || {}).hotspots || []).some((h) => h.id === 'stavroulas_stamp'));
    assert.ok(st, 'the clue is in the catalogue');
    const K = kitBuilders(st.scenario, st.loc, 'en');
    const h = st.loc.content.hotspots.find((x) => x.id === 'stavroulas_stamp');
    const it = { n: 1, id: h.id, label: K.tlx(h.label), prompt: '', judge: K.judgementOf(h), roles: null, vocab: h.vocabularyLink };
    assert.ok(K.chipIsAnswer(it), 'the chip is the answer');
    for (const shared of [false, true]) assert.doesNotMatch(K.clueHtml(it, shared), /cm-vchip/, 'not beside the question');
    assert.match(K.checkHtml(it), /cm-vchip/, 'with the answer');
    // Any other chip stays with its clue.
    const other = st.loc.content.hotspots.find((x) => x.vocabularyLink && x.id !== 'stavroulas_stamp');
    const it2 = { n: 2, id: other.id, label: K.tlx(other.label), prompt: '', judge: K.judgementOf(other), roles: null, vocab: other.vocabularyLink };
    assert.match(K.clueHtml(it2), /cm-vchip/);
    assert.doesNotMatch(K.checkHtml(it2), /cm-vchip/);
});

test('a Greek kit: the copied text in English, marked so; instructions, question, calls, meaning and whys in Greek', () => {
    // In Greek mode what a student copies
    // into the report stays English; menus, help and instructions are Greek;
    // never both languages for the same text.
    let checked = 0, differs = 0;
    for (const st of STATIONS) {
        const K = kitBuilders(st.scenario, st.loc, 'el');
        const KE = kitBuilders(st.scenario, st.loc, 'en');
        ((st.loc.content || {}).hotspots || []).forEach((h, idx) => {
            // As plain data: the configs ran in a sandbox.
            const v = JSON.parse(JSON.stringify(SCENES[st.scenario.id][st.loc.id].visuals[h.id]));
            const where = `${st.scenario.id}/${h.id}`;
            const en = (x) => K.paper(CJ.pick(x, 'en'));
            const el = (x) => K.paper(CJ.pick(x, 'el'));
            const it = { n: idx + 1, id: h.id, label: K.tlx(h.label), prompt: K.tlx(h.observationPrompt), judge: K.judgementOf(h), roles: null, vocab: h.vocabularyLink || null };
            const clue = K.clueHtml(it);
            const strip = K.checkHtml(it);
            const right = v.note.options.find((o) => o.ok);
            // English: the words to circle, the sentence around the gap, the
            // finished sentence and every wrong word among the answers.
            assert.deepEqual(all(clue, 'cm-word'), v.note.options.map((o) => en(o.word)), `${where}: the words, in English`);
            assert.deepEqual([all(clue, 'cm-cloze-pre')[0], all(clue, 'cm-cloze-post')[0]], [en(v.note.pre), en(v.note.post)], `${where}: the sentence, in English`);
            assert.deepEqual(all(strip, 'cm-check-sentence'), [en(v.note.pre) + en(right.word) + en(v.note.post)], `${where}: the finished sentence, in English`);
            assert.deepEqual(all(strip, 'cm-check-word'), v.note.options.filter((o) => !o.ok).map((o) => en(o.word)), `${where}: the wrong words, in English`);
            // Marked as English on the Greek sheet, and only there.
            assert.equal((clue.match(/<span class="cm-word" lang="en">/g) || []).length, v.note.options.length, `${where}: each word marked`);
            assert.match(clue, /<p class="cm-cloze" lang="en">/);
            assert.match(strip, /<span class="cm-check-sentence" lang="en">/);
            assert.doesNotMatch(KE.clueHtml({ ...it, judge: KE.judgementOf(h) }) + KE.checkHtml({ ...it, judge: KE.judgementOf(h) }), /lang="en"/,
                `${where}: an English kit marks nothing`);
            // Greek: the question, its calls, the meaning and every why.
            assert.deepEqual(all(clue, 'cm-clue-q'), [el(v.judge.q)], `${where}: the question, in Greek`);
            assert.deepEqual(all(clue, 'cm-clue-opt'), v.judge.opts.map((o) => el(o.label)), `${where}: the calls, in Greek`);
            assert.deepEqual(all(clue, 'cm-cloze-gloss'), [el(v.note.gloss)], `${where}: the meaning, in Greek`);
            assert.deepEqual(all(strip, 'cm-check-why'), [...v.judge.opts.filter((o) => !o.ok).map((o) => el(o.why)),
                ...v.note.options.filter((o) => !o.ok).map((o) => el(o.why))], `${where}: every why, in Greek`);
            assert.match(el(v.judge.q) + el(v.note.gloss), /[Ͱ-Ͽ]/, `${where}: the config's Greek is real Greek`);
            // Never both: the Greek sentence is not printed beside the English
            // one, and the copied text holds no Greek. (A Greek why or meaning
            // may name a word in Greek: it is help, not the sentence.)
            const sheet = unescape(clue + strip);
            const greekForms = [el(v.note.pre) + el(right.word) + el(v.note.post)].map((x) => x.trim()).filter((g) => /[Ͱ-Ͽ]/.test(g));
            for (const g of greekForms) assert.ok(!sheet.includes(g), `${where}: the Greek sentence "${g}" is not printed`);
            assert.doesNotMatch([...all(clue, 'cm-word'), ...all(clue, 'cm-cloze-pre'), ...all(clue, 'cm-cloze-post'),
                ...all(strip, 'cm-check-sentence'), ...all(strip, 'cm-check-word')].join(' '), /[Ͱ-Ͽ]/, `${where}: no Greek in the copied text`);
            if (greekForms.length) differs++;
            checked++;
        });
    }
    assert.ok(checked >= 140, 'every clue: ' + checked);
    assert.ok(differs >= 140, 'the rule matters: the configs author Greek sentences and words (' + differs + ')');
});

test('a role\'s card asks the clues that are its own to see, by the AR arm\'s own predicate', () => {
    const body = code(GEN);
    assert.match(body, /const armCondition = symmetric \? 'PAPER_SYMMETRIC' : 'PAPER_ASYMMETRIC';/);
    assert.match(body, /window\.ARHotspots\.isVisibleTo\(\{ roleVisibility: it\.roles \|\| \[\] \}, role, armCondition\)/);
    assert.match(body, /const judged = items\.filter\(it => it\.judge\);/, 'clues with a judgement');
    assert.match(body, /const own = judged\.filter\(it => it\.roles && sees\(it, role\)\);/, 'and of these the ones not every role sees; the case asks the others');
    // The predicate the generator relies on, as js/ar-hotspots.js defines it.
    const src = readSource(resolve(REPO, 'ar-app/js/ar-hotspots.js'), 'utf8');
    const ctx = withMV(vm.createContext({ window: {}, document: { querySelectorAll: () => [] }, console }));
    ctx.globalThis = ctx;
    vm.runInContext(src, ctx);
    const AH = ctx.window.ARHotspots || ctx.ARHotspots;
    assert.ok(AH && typeof AH.isVisibleTo === 'function', 'ARHotspots.isVisibleTo loads');
    assert.equal(AH.isVisibleTo({ roleVisibility: ['navigator', 'critic'] }, 'critic', 'PAPER_ASYMMETRIC'), true,
        'a two-role clue reaches the second role too (it used to print on the first role\'s slip only)');
    assert.equal(AH.isVisibleTo({ roleVisibility: ['navigator', 'critic'] }, 'narrator', 'PAPER_ASYMMETRIC'), false);
    assert.equal(AH.isVisibleTo({ roleVisibility: [] }, 'narrator', 'PAPER_ASYMMETRIC'), true, 'a shared clue reaches every role');
    assert.equal(AH.isVisibleTo({ roleVisibility: ['navigator'] }, 'critic', 'PAPER_SYMMETRIC'), true, 'symmetric: every clue, every role');
    // The case names every role whose card carries the point.
    assert.match(body, /const roleTag = \(roles\) => \(roles \|\| \[\]\)\.filter\(\(r\) => CM_ROLE_META\[r\]\)/);
    assert.match(body, /\.join\(' · '\);/);
});

test('the answers stand upside down, each headed by the rule: answer first, then turn the page', async () => {
    assert.match(HUB, /\.cm-check \{[^}]*transform: rotate\(180deg\);/);
    const words = new Function(`return (${liftConstExpression(HUB, 'CM_LABELS')});`)();
    const raw = catalogue().find((s) => s.id === 'hvac-refrigeration-01');
    for (const lang of ['en', 'el']) {
        const divided = await printSet(raw, { lang });
        const shared = await printSet(raw, { lang, mechanism: 'SYMMETRIC' });
        const heads = (html) => blocks(html, /<div class="cm-check[ "][^>]*>/g).map((b) => textOf(b).slice(0, 60));
        const first = (html, key) => assert.ok(heads(html).every((h) => h.startsWith(textOf(words[key][lang]).slice(0, 60))) && heads(html).length > 0, `${lang} ${key}: ${heads(html)}`);
        first(sheetOf(divided, 'case', 1).html, 'answersTeam');
        first(cardOf(divided, 1, 'critic').back, 'answersCard');
        first(sheetOf(shared, 'evidence', 1, 'back').html, 'answersBack');
    }
    // The rule in the words themselves: both steps, in order.
    for (const key of ['answersTeam', 'answersCard', 'answersBack']) {
        assert.match(words[key].en, /first/i, key);
        assert.match(words[key].el, /[Ππ]ρώτα/, key);
    }
});

test('the paper uses the card\'s own words for step two, and one student\'s card speaks to one student', () => {
    const CM_LABELS = new Function(`return (${liftConstExpression(HUB, 'CM_LABELS')});`)();
    for (const key of ['clueHead', 'seeNow', 'seeExp', 'clozeMeans', 'clozeCircle', 'answersTeam', 'answersCard', 'answersBack', 'allJobs']) {
        assert.ok(CM_LABELS[key] && CM_LABELS[key].en, key + ' has English');
        assert.match(CM_LABELS[key].el || '', /[Ͱ-Ͽ]/, key + ' has Greek');
    }
    // On the case the same words stand for the whole team, one student at a time.
    assert.match(CM_LABELS.clozeMeans.en, /^(Choose|Circle) the word that means:?$/);
    assert.match(CM_LABELS.clozeMeans.el, /λέξη που σημαίνει:?$/);
    for (const key of ['clueHead', 'clozeMeans', 'clozeCircle', 'answersCard']) {
        assert.doesNotMatch(CM_LABELS[key].el, /(ε|ά|ί)(τε|στε)(?![Ͱ-Ͽ])/, key + ': no polite plural to a single student');
    }
    // Capitals as written, without the tonos; what the styling capitalises is
    // marked with its language, which drops it.
    for (const [key, v] of Object.entries(CM_LABELS)) {
        for (const word of String(v.el).match(/[Ͱ-Ͽ]{3,}/g) || []) if (word === word.toUpperCase()) assert.doesNotMatch(word, /[ΆΈΉΊΌΎΏ]/, `${key}: ${word}`);
    }
});

test('the export discloses the change to both paper arms, by the print date', () => {
    // As an export publishes it: the seam module run as the pages load it.
    const window = {};
    vm.runInContext(readSource(resolve(REPO, 'ar-app/analytics/export-seams.js'), 'utf8'), withMV(vm.createContext({ window })));
    const seam = window.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'PAPER-KIT-LOUPE');
    assert.ok(seam, 'declared among the known discontinuities');
    assert.equal(seam.affectedConditions.join(','), 'PAPER_ASYMMETRIC,PAPER_SYMMETRIC');
    assert.match(seam.summary, /^Printed role slips no longer print each clue's expected finding\. They print the clue's observed and expected values, the two-option judgement and the fill-the-gap sentence the AR scene asks, with the answers on a fold-back check strip\. Before, paper students read a finding AR students never saw/);
    assert.match(seam.boundaryNote, /^The teacher's print date/);
    assert.match(seam.detection, /^Not detectable in the data/);
    assert.match(seam.notFolded, /Paper attempts are not recorded; finding_attempt stays AR-only/);
});
