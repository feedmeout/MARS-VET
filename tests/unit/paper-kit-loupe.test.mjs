/**
 * The printed slips ask the AR loupe's judgement instead of printing the
 * expected finding (owner decision of 3 December 2026, "Yes, match AR";
 * seam PAPER-KIT-LOUPE).
 *
 * Before: hub.html's case-mat generator printed each clue's
 * expectedDiagnosis on the mat (shared clues) and on the owning role's slip
 * (gated clues). The AR card never shows it (scene-viewer.html
 * renderJudgment; ar-overlay.js suppresses its callout there), so paper
 * students read a finding AR students never saw. Now each slip asks, for
 * every clue its role sees, what the card asks: the observed and expected
 * values, the question and its calls, the finding sentence with its gap and
 * its words; the answers and each wrong answer's `why` sit on an upside-down
 * strip at the slip's foot, below a fold line.
 *
 * Updated on purpose for layout (b), 3 Dec 2026: the judgement moved from the
 * slip to a check page of its own, one per role at each station (a whole A4
 * page, two per A3 sheet), and the evidence slips went back to four to a
 * sheet (a symmetric card, the whole team brief, takes a page). And for the
 * owner's decision of 3 Dec 2026, 10:30: in a Greek kit what a student copies
 * into the report stays English (the words, the sentence around the gap, the
 * finished sentence on the strip); the instructions, the question, its calls,
 * the word's meaning and every `why` are Greek.
 *
 * What these tests hold:
 *   - the generator reads no expectedDiagnosis, and loads the scene configs
 *     (through js/clue-judgement.js) and the card's option order
 *     (js/option-order.js, when the app ships it) before it builds a sheet,
 *     with a timeout;
 *   - PARITY: the generator's own clue and strip builders (clueHtml,
 *     checkHtml, judgementOf, lifted from hub.html and run with its own tl,
 *     tlx, L and escaping) print, for every built-in station, clue and
 *     language, exactly the question, calls, whys, meaning, sentence and words
 *     of the scene config, in the card's order, and nothing of the diagnosis;
 *   - a Greek kit prints the copied text in English, marked so, and the rest
 *     in Greek;
 *   - the check page takes its clues with the AR arm's visibility predicate,
 *     the strip is turned upside down below a dotted fold line, and every new
 *     label is bilingual.
 * The printed kit itself, every scenario in both arms, is checked in a browser
 * by tests/e2e/kit-loupe.spec.mjs.
 *
 * Fails against the unmodified tree: every case (no loader, no builders, the
 * finding still read).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import {
    parseScenariosData, repoPaths, loadNormalizer, liftFunction, liftConstExpression,
} from '../../scripts/prescene-sources.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, '..', '..');
const PATHS = repoPaths(REPO);
const HUB = readFileSync(resolve(REPO, 'ar-app/hub.html'), 'utf8');
const GEN = liftFunction(HUB, 'generateCaseMats').body;
const CJ = createRequire(import.meta.url)(resolve(REPO, 'ar-app/js/clue-judgement.js'));

// Line comments first, then block comments (the kit's comments quote code).
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

function loadScenes() {
    const dir = resolve(REPO, 'ar-app/js/ar-scenes');
    const window = {};
    const ctx = vm.createContext({ window });
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) vm.runInContext(readFileSync(join(dir, f), 'utf8'), ctx);
    return window.AR_SCENES;
}
const SCENES = loadScenes();

function stations() {
    const data = parseScenariosData(readFileSync(PATHS.data, 'utf8'));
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

/**
 * The generator's builders, as the page runs them: its tl, deAR, tlx, L and
 * CM_LABELS, mcV2Escape, chipFor, chipIsAnswer, judgementOf, enLang,
 * clueHtml and checkHtml, lifted from hub.html and bound to one station and
 * language.
 */
function kitBuilders(scenario, location, cardLang) {
    const parts = ['tl', 'deAR', 'tlx', 'L', 'chipFor', 'chipIsAnswer', 'judgementOf', 'enLang', 'clueHtml', 'checkHtml']
        .map((name) => `const ${name} = ${liftConstExpression(GEN, name)};`).join('\n');
    const labels = liftConstExpression(HUB, 'CM_LABELS');
    const esc = liftFunction(HUB, 'mcV2Escape').text;
    // The scenario's pooled vocabulary, as generateCaseMats pools it.
    const body = `${esc}\nconst CM_LABELS = ${labels};\n${parts}
        const kitVocabByTerm = {};
        (scenario.locations || []).forEach((loc) => (((loc.content || {}).vocabulary) || []).forEach((v) => {
            const t = tl(v.term) || '';
            if (t && !kitVocabByTerm[t.toLowerCase()]) kitVocabByTerm[t.toLowerCase()] = v;
        }));
        return { tl, tlx, deAR, judgementOf, clueHtml, checkHtml, chipIsAnswer };`;
    const window = { MARSVET_ClueJudgement: { forClue: (s, l, h, lang) => CJ.forClue(s, l, h, lang, SCENES) } };
    return new Function('window', 'MARSVET_ClueJudgement', 'scenario', 'location', 'cardLang', body)(
        window, window.MARSVET_ClueJudgement, scenario, location, cardLang);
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

test('the old reason for printing the finding is rewritten, with the reason it stopped', () => {
    assert.doesNotMatch(GEN, /Carry\s+both for medium parity/, 'the comment that justified printing it');
    assert.match(GEN, /The expectedDiagnosis does not print\./);
    assert.match(GEN, /seam PAPER-KIT-LOUPE/);
});

test('the scene configs load before any sheet is built, through the module, with a timeout', () => {
    const at = GEN.indexOf('cmLoadSceneConfigs(scenario)');
    assert.ok(at > 0, 'the generator loads them');
    assert.match(GEN, /const \[sceneDocs\] = await Promise\.all\(\[/, 'awaited, beside the custom-scene fetch');
    assert.ok(at < GEN.indexOf('for (let i = 0; i < scenario.locations.length; i++)'), 'before the station loop');
    assert.ok(at < GEN.indexOf('sheets.push('), 'before the first sheet');
    const loader = liftFunction(HUB, 'cmLoadSceneConfigs').body;
    assert.match(loader, /cmLoadScript\('js\/clue-judgement\.js'\)/, 'the module first');
    assert.match(loader, /MARSVET_ClueJudgement\.configSrc\(scenario\.id, loc\.id\)/, 'then each station\'s config, by the module\'s path rule');
    assert.match(loader, /\.concat\(window\.MarsOptionOrder \? \[\] : \[cmLoadScript\('js\/option-order\.js'\)\]\)/,
        'and the card\'s option order, when the app ships it (a missing file settles as a failed load)');
    assert.match(loader, /some\(\(s\) => s && s\.id === scenario\.id\)/, 'built-in scenarios only');
    // The slips' text model loads beside them, and the kit stops, saying so, without it.
    assert.match(GEN, /window\.MARSVET_BriefModel \? null : cmLoadScript\('js\/brief-model\.js'\)/);
    assert.match(GEN, /if \(!window\.MARSVET_BriefModel\) \{ mvAlert\(L\('kitLoadFailed'\)\); return; \}/);
    assert.ok(GEN.indexOf("mvAlert(L('kitLoadFailed'))") < GEN.indexOf('sheets.push('), 'before the first sheet');
    const one = liftFunction(HUB, 'cmLoadScript').body;
    assert.match(one, /setTimeout\(\(\) => done\(false\), \d+\)/, 'a stalled load settles');
    assert.match(one, /s\.onerror = \(\) => done\(false\)/, 'a failed load settles');
});

test('PARITY: every clue the slip asks equals its scene config, in every language, in the card\'s order', () => {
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
                    judge: K.judgementOf(h), roles: null, vocab: h.vocabularyLink || null,
                };
                assert.ok(it.judge, `${where}: the kit reads a judgement`);
                const clue = K.clueHtml(it);
                const strip = K.checkHtml(it);
                const kit = (s) => K.deAR(s);   // the kit's deAR, applied to what it prints
                assert.match(clue, new RegExp(`data-clue="${h.id}"`), `${where}: the clue block names its clue`);
                // The comparison line, as the card shows it.
                assert.deepEqual(all(clue, 'cm-clue-obs'), [kit(fc.observed)], `${where}: you see`);
                assert.deepEqual(all(clue, 'cm-clue-exp'), [kit(fc.expected)], `${where}: expected`);
                // Step one: the question and its calls, as tick boxes, in order.
                assert.deepEqual(all(clue, 'cm-clue-q'), [kit(fc.question)], `${where}: question`);
                assert.deepEqual(all(clue, 'cm-clue-opt'), fc.options.map((o) => kit(o.label)), `${where}: calls`);
                assert.equal((clue.match(/class="cm-tick"/g) || []).length, fc.options.length, `${where}: a box per call`);
                // Step two: the meaning, the sentence with its gap, the words.
                assert.deepEqual(all(clue, 'cm-cloze-gloss'), [kit(fc.cloze.gloss)], `${where}: meaning`);
                assert.deepEqual(all(clue, 'cm-cloze-pre'), [kit(fc.cloze.pre)], `${where}: sentence before the gap`);
                assert.deepEqual(all(clue, 'cm-cloze-post'), [kit(fc.cloze.post)], `${where}: sentence after the gap`);
                assert.equal((clue.match(/class="cm-gap"/g) || []).length, 1, `${where}: one gap`);
                assert.deepEqual(all(clue, 'cm-word'), fc.cloze.words.map((w) => kit(w.word)), `${where}: words`);
                // No answer on the front: the right call and word are only on the strip.
                assert.doesNotMatch(clue, /cm-check/, `${where}: no answer above the fold`);
                // The strip: the right call, each wrong call and its why; the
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
                // Nothing of the diagnosis, on either side of the fold.
                for (const l of ['en', 'el']) {
                    const d = (h.expectedDiagnosis && h.expectedDiagnosis[l]) || '';
                    if (d) assert.ok(!unescape(clue + strip).includes(d), `${where}: the ${l} diagnosis is not printed`);
                }
                checked++;
            });
        }
    }
    assert.ok(checked >= 280, 'every clue in both languages: ' + checked);
});

test('a chip that names the gap\'s answer waits for the strip, as the card hides the word', () => {
    // Week 0's stamp clue links "approval", the cloze's own answer.
    const st = STATIONS.find((s) => s.scenario.id === 'week0-ministry-01'
        && ((s.loc.content || {}).hotspots || []).some((h) => h.id === 'stavroulas_stamp'));
    assert.ok(st, 'the clue is in the catalogue');
    const K = kitBuilders(st.scenario, st.loc, 'en');
    const h = st.loc.content.hotspots.find((x) => x.id === 'stavroulas_stamp');
    const it = { n: 1, id: h.id, label: K.tlx(h.label), prompt: '', judge: K.judgementOf(h), roles: null, vocab: h.vocabularyLink };
    assert.ok(K.chipIsAnswer(it), 'the chip is the answer');
    assert.doesNotMatch(K.clueHtml(it), /cm-vchip/, 'not above the fold');
    assert.match(K.checkHtml(it), /cm-vchip/, 'on the strip');
    // Any other chip stays with its clue.
    const other = st.loc.content.hotspots.find((x) => x.vocabularyLink && x.id !== 'stavroulas_stamp');
    const it2 = { n: 2, id: other.id, label: K.tlx(other.label), prompt: '', judge: K.judgementOf(other), roles: null, vocab: other.vocabularyLink };
    assert.match(K.clueHtml(it2), /cm-vchip/);
    assert.doesNotMatch(K.checkHtml(it2), /cm-vchip/);
});

test('a Greek kit: the copied text in English, marked so; instructions, question, calls, meaning and whys in Greek', () => {
    // Owner decision of 3 Dec 2026, 10:30: in Greek mode what a student copies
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
            const en = (x) => K.deAR(CJ.pick(x, 'en'));
            const el = (x) => K.deAR(CJ.pick(x, 'el'));
            const it = { n: idx + 1, id: h.id, label: K.tlx(h.label), prompt: K.tlx(h.observationPrompt), judge: K.judgementOf(h), roles: null, vocab: h.vocabularyLink || null };
            const clue = K.clueHtml(it);
            const strip = K.checkHtml(it);
            const right = v.note.options.find((o) => o.ok);
            // English: the words to circle, the sentence around the gap, the
            // finished sentence and every wrong word on the strip.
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

test('a check page holds every clue its role sees, by the AR arm\'s own predicate', () => {
    const body = code(GEN);
    assert.match(body, /const armCondition = symmetric \? 'PAPER_SYMMETRIC' : 'PAPER_ASYMMETRIC';/);
    assert.match(body, /window\.ARHotspots\.isVisibleTo\(\{ roleVisibility: it\.roles \|\| \[\] \}, role, armCondition\)/);
    const pages = body.indexOf('const checkPages = CM_ROLE_ORDER.map(role => {');
    assert.ok(pages > 0, 'one check page per role');
    assert.match(body.slice(pages, pages + 200), /const clueItems = items\.filter\(it => it\.judge && sees\(it, role\)\);/,
        'clues with a judgement: every one the role sees, shared ones included');
    // The predicate the generator relies on, as js/ar-hotspots.js defines it.
    const src = readFileSync(resolve(REPO, 'ar-app/js/ar-hotspots.js'), 'utf8');
    const ctx = vm.createContext({ window: {}, document: { querySelectorAll: () => [] }, console });
    ctx.globalThis = ctx;
    vm.runInContext(src, ctx);
    const AH = ctx.window.ARHotspots || ctx.ARHotspots;
    assert.ok(AH && typeof AH.isVisibleTo === 'function', 'ARHotspots.isVisibleTo loads');
    assert.equal(AH.isVisibleTo({ roleVisibility: ['navigator', 'critic'] }, 'critic', 'PAPER_ASYMMETRIC'), true,
        'a two-role clue reaches the second role too (it used to print on roles[0]\'s slip only)');
    assert.equal(AH.isVisibleTo({ roleVisibility: ['navigator', 'critic'] }, 'narrator', 'PAPER_ASYMMETRIC'), false);
    assert.equal(AH.isVisibleTo({ roleVisibility: [] }, 'narrator', 'PAPER_ASYMMETRIC'), true, 'a shared clue reaches every role');
    assert.equal(AH.isVisibleTo({ roleVisibility: ['navigator'] }, 'critic', 'PAPER_SYMMETRIC'), true, 'symmetric: every clue, every role');
    // The mat's tag names every role whose slip carries the point.
    assert.match(body, /const roleTag = \(roles\) => \(roles \|\| \[\]\)\.filter\(\(r\) => CM_ROLE_META\[r\]\)/);
    assert.match(body, /\.join\(' · '\);/);
});

test('the mat lists number, label and prompt; a judged clue\'s chip goes to the slips', () => {
    const body = code(GEN);
    const at = body.indexOf('const evidenceHtml = items.map(item => {');
    assert.ok(at > 0);
    const shared = body.slice(at, body.indexOf('cm-ev-gated', at));
    assert.match(shared, /<b>\$\{item\.label\}<\/b>\$\{item\.prompt \? `<p>\$\{item\.prompt\}<\/p>` : ''\}\$\{item\.judge \? '' : chipFor\(item\)\}/);
});

test('the strip is upside down, below a dotted, labelled fold line, at the check page\'s foot', () => {
    assert.match(HUB, /\.cm-check \{ transform: rotate\(180deg\); \}/);
    assert.match(HUB, /\.cm-fold \{ margin-top: auto; border-top: 1\.3px dotted #18222e;/,
        'dotted, not dashed like the cut lines, and pushed to the foot');
    const body = code(GEN);
    assert.match(body, /<div class="cm-fold"><span>\$\{L\('foldHere'\)\}<\/span><\/div>\s*<div class="cm-check"><h5>\$\{L\('checkHead'\)\}<\/h5>/);
});

test('layout (b): a check page per role, a page each; the slips four to a sheet; the counts set by arm and paper', () => {
    const body = code(GEN);
    // The check pages: one per A4 sheet, two per A3, in the slips' print run
    // (data-cm="slips", data-part="checks"), with a label of their own.
    assert.match(body, /const perCheckSheet = paper === 'a3' \? 2 : 1;/);
    assert.match(body, /<div class="cm-sheet" data-cm="slips" data-station="\$\{i \+ 1\}" data-part="checks">/);
    assert.match(body, /<div class="cm-checks-grid">\$\{checkPages\.slice\(k, k \+ perCheckSheet\)\.join\(''\)\}<\/div>/);
    assert.match(body, /KIT_SHEET_LABELS\[part \|\| kind\]/);
    assert.match(body, /checks: L\('kitChecks'\)/);
    // No judgement on a slip any more: its text is the brief model's (tests/unit/paper-slip-brief-parity.test.mjs).
    const slips = body.slice(body.indexOf('const slips = CM_ROLE_ORDER.map(role => {'), body.indexOf('const checkPages = CM_ROLE_ORDER.map'));
    assert.doesNotMatch(slips, /clueHtml|checkHtml|cm-fold/, 'the slips hold no judgement');
    // Four to a sheet; a symmetric card, the whole team brief, a page (two per A3).
    assert.match(body, /const perSlipSheet = symmetric \? \(paper === 'a3' \? 2 : 1\) : 4;/);
    assert.match(body, /<div class="cm-slips-grid\$\{symmetric \? ' cm-slips-full' : ''\}">/);
    assert.match(HUB, /\.cm-a4 \.cm-slips-grid\.cm-slips-full \{ grid-template-columns: 1fr; \}/);
    // Nothing in the counts reads the text: no length, no measuring.
    assert.doesNotMatch(body.slice(body.indexOf('const perSlipSheet'), body.indexOf('const perSlipSheet') + 60), /length \/|\.length\s*[<>]/);
});

test('every new label is bilingual, and the Greek speaks to one student', () => {
    const CM_LABELS = new Function(`return (${liftConstExpression(HUB, 'CM_LABELS')});`)();
    for (const key of ['clueHead', 'seeNow', 'seeExp', 'clozeMeans', 'clozeCircle', 'foldHere', 'checkHead', 'kitGuideCheck',
        'checksTitle', 'checksCut', 'checksCutA3', 'kitChecks', 'allJobs', 'yourRole', 'kitLoadFailed']) {
        assert.ok(CM_LABELS[key] && CM_LABELS[key].en, key + ' has English');
        assert.match(CM_LABELS[key].el || '', /[Ͱ-Ͽ]/, key + ' has Greek');
    }
    assert.equal(CM_LABELS.checkHead.en, 'Tick first. Then fold back and check.', 'the spec\'s heading');
    // The card's own words for step two.
    assert.equal(CM_LABELS.clozeMeans.en, 'Choose the word that means:');
    assert.equal(CM_LABELS.clozeMeans.el, 'Διάλεξε τη λέξη που σημαίνει:');
    for (const key of ['clueHead', 'clozeMeans', 'clozeCircle', 'foldHere', 'checkHead', 'yourRole']) {
        assert.doesNotMatch(CM_LABELS[key].el, /(ε|ά|ί)(τε|στε)\b/, key + ': no polite plural to a single student');
    }
    // Capitals as written, without the tonos (the print window sets no language).
    for (const key of ['foldHere', 'checksTitle', 'allJobs', 'yourRole']) {
        const el = CM_LABELS[key].el;
        assert.equal(el, el.toUpperCase(), key + ': written in capitals');
        assert.doesNotMatch(el, /[ΆΈΉΊΌΎΏ]/, key + ': Greek capitals carry no accent');
    }
});

test('the export discloses the change to both paper arms, by the print date', () => {
    // As an export publishes it: the seam module run as the pages load it.
    const window = {};
    vm.runInContext(readFileSync(resolve(REPO, 'ar-app/analytics/export-seams.js'), 'utf8'), vm.createContext({ window }));
    const seam = window.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'PAPER-KIT-LOUPE');
    assert.ok(seam, 'declared among the known discontinuities');
    assert.equal(seam.affectedConditions.join(','), 'PAPER_ASYMMETRIC,PAPER_SYMMETRIC');
    assert.match(seam.summary, /^Printed role slips no longer print each clue's expected finding\. They print the clue's observed and expected values, the two-option judgement and the fill-the-gap sentence the AR scene asks, with the answers on a fold-back check strip\. Before, paper students read a finding AR students never saw/);
    assert.match(seam.boundaryNote, /^The teacher's print date/);
    assert.match(seam.detection, /^Not detectable in the data/);
    assert.match(seam.notFolded, /Paper attempts are not recorded; finding_attempt stays AR-only/);
});
