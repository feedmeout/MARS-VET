/**
 * The writing supports: a two-level fade coupled with the class's CEFR level.
 *
 * Manuscript: "a two-level fade governs the writing scaffolds, from full templates, a visible word bank, and worked examples under fuller support to withdrawn
 * templates and a hidden word bank under lighter support", and the CEFR content model maps each level to "toggleable writing supports". HIGH shows the fill-in template
 * and its hints, LOW a checklist and free text; #sentence-starters, getSentenceStarters and insertStarter are live; ResearchConfig.getScaffoldingFeatures
 * (wordBankAlwaysVisible, examplesShown...) has a reader; the writing screen has a word bank and a worked example.
 *
 * What has to hold, run on the REAL app.js methods, research-config.js and the shipped catalogue in node:vm:
 *   - the week's level decides what is allowed: HIGH shows the template, the word bank visible, a worked example available; LOW withdraws the template, hides the word
 *     bank (revealable) and offers no example (cases 1, 4);
 *   - the class's CEFR level decides which allowed supports start shown, and the word bank's vocabulary tier (cases 1 to 3);
 *   - the decision reads ResearchConfig.getScaffoldingFeatures, so its flags are real (case 6), and is the same in every research condition (case 5);
 *   - every support toggles, each toggle is logged, the delivery is logged once per task and level, and a re-render keeps the student's toggles (cases 3, 7);
 *   - a chip inserts where the student writes, through insertStarter, and a watcher's read-only form takes nothing (case 8); the markup is escaped (case 9).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = appSource();

// ── lifting the real methods (template literals nest, so the scanner tracks
//    quotes, comments and ${…} interpolation, as scaffolding-bump does) ─────

function skipQuoted(src, i, q) {
    i++;
    while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) return i + 1;
        i++;
    }
    return i;
}
function skipTemplate(src, i) {
    i++;
    while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '`') return i + 1;
        if (src[i] === '$' && src[i + 1] === '{') {
            i += 2;
            let d = 1;
            while (i < src.length && d > 0) {
                const c = src[i];
                if (c === '"' || c === "'") { i = skipQuoted(src, i, c); continue; }
                if (c === '`') { i = skipTemplate(src, i); continue; }
                if (c === '{') d++;
                else if (c === '}') d--;
                i++;
            }
            continue;
        }
        i++;
    }
    return i;
}
function methodSource(signature) {
    const start = APP.indexOf('\n    ' + signature);
    assert.notEqual(start, -1, `${signature} must exist`);
    let i = start + 5 + signature.length - 1;
    assert.equal(APP[i], '{', `${signature} must end at its opening brace`);
    let depth = 0;
    while (i < APP.length) {
        const c = APP[i], n = APP[i + 1];
        if (c === '/' && n === '/') { const e = APP.indexOf('\n', i); i = e === -1 ? APP.length : e; continue; }
        if (c === '/' && n === '*') { i = APP.indexOf('*/', i) + 2; continue; }
        if (c === '"' || c === "'") { i = skipQuoted(APP, i, c); continue; }
        if (c === '`') { i = skipTemplate(APP, i); continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(start + 5, i + 1); }
        i++;
    }
    assert.fail(`unbalanced braces extracting ${signature}`);
}

const METHODS = [
    'switchScaffoldLevel(level, opts = {}) {',
    '_resolveWritingSupports(level, scaffold) {',
    '_renderWritingSupports(state) {',
    '_renderWordBank(words) {',
    '_loadVocabSpec() {',
    '_greekWord(entry) {',
    '_applyWritingSupportVisibility(state) {',
    'toggleWritingSupport(name) {',
    'insertWordBankTerm(index) {',
    'insertSentenceStarter(index) {',
    '_bindWritingFieldFocus() {',
    '_placeBlankWords(field) {',
    'toggleBlankWords() {',
    "insertStarter(starter, hintType = 'sentence_starter') {",
    'getSentenceStarters() {',
    'getStudentCEFRLevel() {',
].map(methodSource);

// ── a DOM just real enough for the writing screen ──────────────────────────

function makeEl(id) {
    const el = {
        id, style: {}, hidden: false, textContent: '', _html: '', children: [],
        attrs: {},
        getAttribute(k) { return this.attrs[k]; },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        querySelectorAll(sel) {
            if (sel === '.ws-toggle') return el.children;
            if (sel === 'input.template-field') return el.children;
            return [];
        },
        addEventListener() {},
    };
    Object.defineProperty(el, 'innerHTML', {
        get() { return el._html; },
        set(v) {
            el._html = String(v);
            if (id === 'ws-toggles') {
                el.children = [...el._html.matchAll(/<button[^>]*data-support="(\w+)" aria-pressed="(\w+)"/g)]
                    .map((m) => { const b = makeEl('toggle-' + m[1]); b.attrs = { 'data-support': m[1], 'aria-pressed': m[2] }; return b; });
            }
            if (id === 'structured-response') {
                el.children = [...el._html.matchAll(/___/g)].map(() => field());
            }
        },
    });
    return el;
}
function field(value = '') {
    return {
        className: 'template-field', value, readOnly: false, disabled: false, selectionStart: value.length,
        events: [], focus() { this.focused = true; },
        dispatchEvent(e) { this.events.push(e.type); },
    };
}

const SCAFFOLD_IDS = ['scaffolding-level-label', 'scaffolding-level-desc', 'scaffolding-level-indicator',
    'scaffold-content', 'structured-response', 'guided-freeform', 'sentence-starters', 'checklist-items',
    'writing-checklist', 'writing-supports', 'ws-toggles', 'ws-word-bank', 'ws-word-bank-terms',
    'starter-buttons', 'ws-example', 'ws-example-text', 'writing-help-list'];

function catalogue() {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    return ctx.SCENARIOS_DATA;
}
const DATA = catalogue();
const scenario = (sector, id) => DATA[sector].scenarios.find((s) => s.id === id);

/**
 * The writing screen for one location of a real scenario, at a class level,
 * with the real research-config.js. `features` replaces getScaffoldingFeatures.
 */
function screen({ sector = 'hvac-refrigeration', id = 'hvac-refrigeration-01', loc = 0, cefr = null,
    condition = null, features = null, scaffolding = null } = {}) {
    const els = Object.fromEntries(SCAFFOLD_IDS.map((x) => [x, makeEl(x)]));
    const textarea = field();
    textarea.className = '';
    els['team-response'] = textarea;
    els['structured-response'].style.display = '';
    els['guided-freeform'].style.display = 'none';
    const store = new Map(cefr ? [['marsvet-class-cefr-level', cefr]] : []);
    const log = [];
    const LA = {
        trackScaffoldingSelection() {},
        trackHintUsage: (l, type, content) => log.push(['hint', type, content]),
        trackScaffoldingIntensityDelivered: (l, data) => log.push(['delivered', l, data]),
        trackWritingSupportToggled: (l, support, shown, ctx) => log.push(['toggled', l, support, shown, ctx]),
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem() {}, removeItem() {} },
        document: {
            getElementById: (x) => els[x] || null,
            querySelector: (sel) => (sel === '.writing-area' ? { addEventListener() {} } : null),
            activeElement: null,
        },
        Event: class { constructor(type) { this.type = type; } },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/js/research-config.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    if (features) {
        // ResearchConfig is frozen: replace it with a stand-in that answers
        // the flags under test.
        ctx.ResearchConfig = { getScaffoldingLevel: () => 'HIGH', getScaffoldingFeatures: features };
    }
    ctx.LA = LA;
    ctx.i18nT = (_k, d) => d;
    if (condition) ctx.ConditionSystem = { getCondition: () => condition, isAsymmetric: () => /ASYM/.test(condition) };
    vm.runInContext('var app = {\n' + METHODS.join(',\n') + ',\n' + `
        renderStructuredTemplate(t) { return '<div>' + t.replace(/_{3,}/g, '___') + '</div>'; },
        extractChecklistFromTemplate() { return '<label>check</label>'; },
        _snapshotStructuredFields() { return { fields: [], checks: [] }; },
        _restoreStructuredFields() {},
        escapeHTML(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); },
        getText(v) { return (v && typeof v === 'object') ? (v.en || '') : String(v == null ? '' : v); },
        _isDesignatedWriter() { return true; },
        _setWritingSurfacesReadOnly() {},
        _applyDraftToReadOnlyForm() {},
        _lastDraftData: null,
    };`, ctx);
    const app = ctx.app;
    const sc = scenario(sector, id);
    app.currentScenario = sc;
    app.currentLocationIndex = loc;
    app.currentScaffolding = scaffolding || sc.locations[loc].writingTask.scaffolding;
    const pressed = () => Object.fromEntries(els['ws-toggles'].children.map((b) => [b.attrs['data-support'], b.attrs['aria-pressed'] === 'true']));
    const shownPanels = () => ({
        wordBank: els['ws-word-bank'].style.display !== 'none',
        sentenceStarters: els['sentence-starters'].style.display !== 'none',
        examples: els['ws-example'].style.display !== 'none',
        hints: els['scaffold-content'].style.display !== 'none',
    });
    return { app, els, log, ctx, sc, pressed, shownPanels,
        structured: () => els['structured-response'].style.display !== 'none' };
}

const chips = (html) => [...html.matchAll(/class="ws-chip"[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
const vocab = (loc) => Array.from((loc.content && loc.content.vocabulary) || loc.vocabulary || []);

// ── the fade × the level ────────────────────────────────────────────────────

test('case 1: HIGH week, a class left at B1 — template, visible word bank, example available', () => {
    const s = screen();
    s.app.switchScaffoldLevel('high');
    assert.equal(s.structured(), true, 'the full template');
    assert.equal(s.els['writing-supports'].hidden, false);
    assert.deepEqual(s.pressed(), { wordBank: true, sentenceStarters: false, examples: false, hints: true },
        'all four offered: the word bank and the hints open, the example and the starters on request');
    assert.deepEqual(s.shownPanels(), { wordBank: true, sentenceStarters: false, examples: false, hints: true });
    // The word bank lists the location's terms at or below B1 (or its easiest),
    // then helper words (word-bank-every-level.test.mjs).
    const loc = s.sc.locations[0];
    const atB1 = Array.from(s.ctx.getCEFRWordBankTerms(loc, 'B1'), (v) => v.term);
    assert.deepEqual(atB1.slice(0, 2), ['defrost cycle', 'maintain']);
    assert.deepEqual(chips(s.els['ws-word-bank-terms'].innerHTML), atB1);
    assert.equal(s.els['ws-example-text'].textContent, loc.writingTask.scaffolding.high.example);
    // Logged: one delivery with both mechanisms, and no hint use. Hints shown
    // on arrival are not a student's request. (Updated when hints_used came
    // to count requests only: the render logged a scaffold_hint here.)
    assert.equal(s.log.filter((e) => e[0] === 'hint').length, 0, 'a render is not a hint use');
    const delivered = s.log.filter((e) => e[0] === 'delivered');
    assert.equal(delivered.length, 1);
    assert.deepEqual({ ...delivered[0][2] }, {
        wordBankShown: true, sentenceStartersShown: false, templateShown: true, checklistShown: false,
        examplesShown: false, hintsShown: true, scaffoldingMode: 'collapsed', autoExpanded: true,
        hintsCount: loc.writingTask.scaffolding.high.hints.length, wordBankTermsCount: atB1.length,
        sentenceStartersCount: 8, fadeLevel: 'HIGH', cefrLevel: 'B1',
    });
});

// On a phone the list wraps under "Help me write", and its line began with a
// loose "·". Fails against the unmodified tree: 1 of 1.
test('case 1b: the fold names its supports, with no dot in front', () => {
    const s = screen();
    s.app.switchScaffoldLevel('high');
    assert.equal(s.els['writing-help-list'].textContent, 'Word bank, Sentence starters, Worked example, Hints');
});

test('case 2: HIGH week, an A1 class — the example and the starters open too, the easiest words', () => {
    const s = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'A1' });
    s.app.switchScaffoldLevel('high');
    assert.deepEqual(s.pressed(), { wordBank: true, sentenceStarters: true, examples: true, hints: true });
    assert.deepEqual(s.shownPanels(), { wordBank: true, sentenceStarters: true, examples: true, hints: true });
    const loc = s.sc.locations[0];
    assert.deepEqual(chips(s.els['ws-word-bank-terms'].innerHTML),
        [...vocab(loc), ...loc.writingTask.helperWords].filter((v) => v.cefr === 'A2').map((v) => v.term), 'A2-tier words only');
    assert.equal(chips(s.els['starter-buttons'].innerHTML).length, 8);
    // A2 keeps the example on request; the word bank is the same tier.
    const a2 = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'A2' });
    a2.app.switchScaffoldLevel('high');
    assert.deepEqual(a2.pressed(), { wordBank: true, sentenceStarters: true, examples: false, hints: true });
});

test('case 3: HIGH week, a B2 class — the fade keeps the word bank visible; the rest on request, logged when opened', () => {
    const s = screen({ sector: 'tourism', id: 'tourism-02', loc: 1, cefr: 'B2' });
    s.app.switchScaffoldLevel('high');
    assert.equal(s.structured(), true);
    assert.deepEqual(s.pressed(), { wordBank: true, sentenceStarters: false, examples: false, hints: false },
        'the level prefers no word bank, the fade shows it under HIGH');
    assert.equal(s.els['scaffold-content'].style.display, 'none', 'the hints start closed');
    assert.equal(s.log.filter((e) => e[0] === 'hint').length, 0, 'hints not shown are not a hint use');
    assert.equal(chips(s.els['ws-word-bank-terms'].innerHTML).length, vocab(s.sc.locations[1]).length, 'B2 lists every word');
    // Opening the hints: a hint use, and a toggle event.
    s.app.toggleWritingSupport('hints');
    assert.equal(s.els['scaffold-content'].style.display, '');
    assert.equal(s.pressed().hints, true);
    assert.equal(s.log.filter((e) => e[0] === 'hint' && e[1] === 'scaffold_hint').length, 1);
    const toggled = s.log.filter((e) => e[0] === 'toggled');
    assert.deepEqual(toggled.map((e) => [e[2], e[3], { ...e[4] }]), [['hints', true, { fadeLevel: 'HIGH', cefrLevel: 'B2' }]]);
    // Every allowed support toggles both ways, each toggle logged.
    for (const k of ['examples', 'sentenceStarters', 'wordBank']) {
        s.app.toggleWritingSupport(k);
        assert.equal(s.pressed()[k], k !== 'wordBank', k);
        assert.equal(s.shownPanels()[k], k !== 'wordBank', k);
    }
    s.app.toggleWritingSupport('wordBank');
    assert.equal(s.shownPanels().wordBank, true);
    assert.equal(s.log.filter((e) => e[0] === 'toggled').length, 5);
    // Something not allowed does nothing and logs nothing.
    s.app.toggleWritingSupport('template');
    assert.equal(s.log.filter((e) => e[0] === 'toggled').length, 5);
});

test('case 4: LOW week — template withdrawn, word bank hidden but revealable, no worked example, at every level', () => {
    for (const cefr of [null, 'A1', 'A2', 'B2']) {
        const s = screen({ sector: 'tourism', id: 'tourism-05', cefr });
        s.app.switchScaffoldLevel('low');
        assert.equal(s.structured(), false, 'the template is withdrawn');
        assert.equal(s.els['guided-freeform'].style.display, 'block', 'free text with the checklist');
        const p = s.pressed();
        assert.equal(p.wordBank, false, `${cefr}: the word bank starts hidden, whatever the level`);
        assert.equal('examples' in p, false, `${cefr}: no worked example under lighter support`);
        assert.equal(s.shownPanels().examples, false);
        s.app.toggleWritingSupport('wordBank');
        assert.equal(s.shownPanels().wordBank, true, 'revealed on request');
        const d = s.log.find((e) => e[0] === 'delivered')[2];
        assert.equal(d.templateShown, false);
        assert.equal(d.checklistShown, true);
        assert.equal(d.wordBankShown, false);
        assert.equal(d.fadeLevel, 'LOW');
    }
    // Even a lighter-support task that carried an example would not offer it.
    const sc = scenario('tourism', 'tourism-05');
    const withExample = JSON.parse(JSON.stringify(sc.locations[0].writingTask.scaffolding));
    withExample.low.example = 'A model text.';
    const s = screen({ sector: 'tourism', id: 'tourism-05', cefr: 'A1', scaffolding: withExample });
    s.app.switchScaffoldLevel('low');
    assert.equal('examples' in s.pressed(), false);
    // B1 in weeks 4-6 opens the starters (the scenario's own variant).
    const b1 = screen({ sector: 'tourism', id: 'tourism-05' });
    b1.app.switchScaffoldLevel('low');
    assert.equal(b1.pressed().sentenceStarters, true);
});

test('case 5: the same supports in every research condition', () => {
    const states = [null, 'AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'].map((condition) => {
        const s = screen({ sector: 'tourism', id: 'tourism-03', cefr: 'A2', condition });
        s.app.switchScaffoldLevel('high');
        return JSON.stringify({ pressed: s.pressed(), panels: s.shownPanels(), words: s.els['ws-word-bank-terms'].innerHTML,
            delivered: s.log.filter((e) => e[0] === 'delivered').map((e) => e[2]) });
    });
    assert.equal(new Set(states).size, 1, 'the condition never enters the decision');
    assert.doesNotMatch(methodSource('_resolveWritingSupports(level, scaffold) {'), /Condition|condition/);
});

test('case 6: the fade is read from ResearchConfig.getScaffoldingFeatures, so its flags are real', () => {
    const asked = [];
    const RC = (over) => (level) => { asked.push(level); return { fullSentenceTemplates: true, wordBankAlwaysVisible: true,
        hintsAvailable: true, checklistEnabled: true, examplesShown: true, ...over }; };
    let s = screen({ cefr: 'A1', features: RC({ examplesShown: false, wordBankAlwaysVisible: false }) });
    s.app.switchScaffoldLevel('high');
    assert.deepEqual(asked, ['HIGH']);
    assert.equal('examples' in s.pressed(), false, 'examplesShown false: no example');
    assert.equal(s.pressed().wordBank, false, 'wordBankAlwaysVisible false: hidden');
    s = screen({ cefr: 'B1', features: RC({ hintsAvailable: false }) });
    s.app.switchScaffoldLevel('high');
    assert.equal('hints' in s.pressed(), false, 'hintsAvailable false: no hints toggle');
    s = screen({ sector: 'tourism', id: 'tourism-05', features: RC({ fullSentenceTemplates: true }),
        scaffolding: { low: { template: 'Name: ___' } } });
    s.app.switchScaffoldLevel('low');
    assert.equal(s.structured(), true, 'fullSentenceTemplates decides the surface');
    s = screen({ sector: 'tourism', id: 'tourism-05', features: RC({ fullSentenceTemplates: false, checklistEnabled: false }) });
    s.app.switchScaffoldLevel('low');
    assert.equal(s.els['writing-checklist'].style.display, 'none', 'checklistEnabled false: no checklist');
    // The study's two levels, as research-config.js ships them.
    const real = screen();
    const RCreal = real.ctx.ResearchConfig;
    assert.deepEqual({ ...RCreal.getScaffoldingFeatures('HIGH') }, { fullSentenceTemplates: true, wordBankAlwaysVisible: true,
        guidedDecisionPoints: 6, hintsAvailable: true, checklistEnabled: true, examplesShown: true });
    assert.equal(RCreal.getScaffoldingFeatures('LOW').wordBankAlwaysVisible, false);
    assert.equal(RCreal.getScaffoldingFeatures('LOW').examplesShown, false);
    assert.equal(RCreal.getScaffoldingFeatures('LOW').fullSentenceTemplates, false);
});

test('case 7: a re-render keeps the toggles; a new task or level starts again and is logged once', () => {
    const s = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'B1' });
    s.app.switchScaffoldLevel('high');
    s.app.toggleWritingSupport('examples');
    s.app.toggleWritingSupport('wordBank');
    // The language toggle re-renders the same level with preserveWork.
    s.app.switchScaffoldLevel('high', { preserveWork: true });
    assert.deepEqual(s.pressed(), { wordBank: false, sentenceStarters: false, examples: true, hints: true });
    assert.equal(s.log.filter((e) => e[0] === 'delivered').length, 1, 'still one delivery');
    // The teacher's bump to the other level: that level's defaults.
    s.app.switchScaffoldLevel('low', { preserveWork: true });
    assert.equal(s.pressed().wordBank, false);
    assert.equal(s.log.filter((e) => e[0] === 'delivered').length, 2);
    // The next station starts from its own defaults.
    s.app.currentLocationIndex = 1;
    s.app.currentScaffolding = s.sc.locations[1].writingTask.scaffolding;
    s.app.switchScaffoldLevel('high');
    assert.deepEqual(s.pressed(), { wordBank: true, sentenceStarters: false, examples: false, hints: true });
    assert.equal(s.log.filter((e) => e[0] === 'delivered').length, 3);
    // A task with no scaffolding at either level hides the block.
    s.app.currentScaffolding = {};
    s.app.switchScaffoldLevel('high');
    assert.equal(s.els['writing-supports'].hidden, true);
});

test('case 8: a chip inserts where the student writes, through insertStarter; a read-only form takes nothing', () => {
    // HIGH: the blank the student last wrote in.
    let s = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'B1' });
    s.app.switchScaffoldLevel('high');
    const fields = s.els['structured-response'].children;
    assert.ok(fields.length > 2, 'fixture: template blanks');
    fields[0].value = 'Mr Harrington';
    fields[2].value = 'Late arrival';
    fields[2].selectionStart = fields[2].value.length;
    s.app._lastWritingField = fields[2];
    const first = s.app._writingSupports.terms[0].term;
    s.app.insertWordBankTerm(0);
    assert.equal(fields[2].value, 'Late arrival ' + first + ' ', 'a space before the word, one after');
    assert.deepEqual(fields[2].events, ['input'], 'autosave and the live draft hear it');
    assert.deepEqual(s.log.filter((e) => e[0] === 'hint').at(-1), ['hint', 'word_bank', first]);
    // MV-X-39: wait for a blank on the current form.
    const notices = [];
    s.ctx.mvToast = msg => notices.push(msg);
    s.app._lastWritingField = null;
    s.app.insertSentenceStarter(0);
    assert.equal(fields[1].value, '');
    assert.deepEqual(notices, ['Tap a blank first']);
    s.ctx.document.readyState = 'loading';
    s.ctx.document.addEventListener = () => {};
    vm.runInContext(read('ar-app/js/login-i18n.js'), s.ctx);
    s.ctx.i18nT = key => s.ctx.LoginI18n.map[key].el;
    s.app.insertWordBankTerm(0);
    assert.equal(notices.at(-1), 'Πάτα πρώτα ένα κενό');
    assert.equal(s.log.filter((e) => e[0] === 'hint').length, 1);
    s.app._lastWritingField = fields[1];
    s.app.insertSentenceStarter(0);
    assert.equal(fields[1].value, 'We found that ');
    assert.deepEqual(s.log.filter((e) => e[0] === 'hint').at(-1), ['hint', 'sentence_starter', 'We found that']);
    // A watcher's form is read-only: nothing goes in, nothing is logged.
    fields.forEach((f) => { f.readOnly = true; });
    const before = s.log.length;
    assert.equal(s.app.insertStarter('compressor', 'word_bank'), false);
    assert.equal(s.log.length, before);
    // LOW: the team textarea, at the caret.
    s = screen({ sector: 'tourism', id: 'tourism-05', cefr: 'A1' });
    s.app.switchScaffoldLevel('low');
    const ta = s.els['team-response'];
    ta.value = 'The guests were moved.';
    ta.selectionStart = 4;
    s.ctx.document.activeElement = ta;
    s.app.insertStarter('two', 'word_bank');
    assert.equal(ta.value, 'The two guests were moved.');
    // An index past the list does nothing.
    assert.doesNotThrow(() => s.app.insertWordBankTerm(999));
});

// Fails against the unmodified tree: 1 of 1.
test('case 8b: on a Greek page each word has its short Greek under it, and a tap writes the English alone', () => {
    const s = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'A1' });
    s.ctx.__vocabSpec = JSON.parse(read('ar-app/js/vocab-spec.json'));
    const html = () => s.els['ws-word-bank-terms'].innerHTML;
    s.app.switchScaffoldLevel('high');
    assert.doesNotMatch(html(), /ws-chip-el|[Ͱ-Ͽ]/, 'an English page shows the English word alone');
    s.app.currentLanguage = 'el';
    s.app.switchScaffoldLevel('high');
    const greek = [...html().matchAll(/<span class="ws-chip-el" lang="el">([^<]+)<\/span><\/button>/g)].map((m) => m[1]);
    assert.equal(greek.length, 6, 'every word');
    assert.equal(greek[0], Object.values(s.ctx.__vocabSpec.dict).find((d) => d.en === 'late check-in').el, 'a term: from the dictionary');
    assert.equal(greek[4], s.sc.locations[0].writingTask.helperWords.find((v) => v.term === 'request').el, 'a helper word: its own');
    const field = s.els['structured-response'].children[0];
    s.app._lastWritingField = field;
    s.app.insertWordBankTerm(4);
    assert.equal(field.value, 'request ');
    // A teacher's own words: escaped, and without a Greek word no empty line.
    s.app.currentScenario = { locations: [{ content: { vocabulary: [{ term: 'pallet' }] }, writingTask: { helperWords: [{ term: 'box', el: '<b>κουτί' }] } }] };
    s.app.switchScaffoldLevel('high');
    assert.match(html(), />pallet<\/button>/);
    assert.match(html(), />box<span class="ws-chip-el" lang="el">&lt;b&gt;κουτί<\/span>/);
});

// On the way back from a station's scene the writing page stands before the dictionary is there.
// Fails against the unmodified tree: 1 of 1.
test('case 8c: a term gets its Greek when the dictionary comes after the writing page; no panel opens for it', async () => {
    const s = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'A1' });
    s.ctx.MarsVocab = { init() {} };
    s.app._renderScenarioText = () => {};   // the station's line: vocab-word-marks.test.mjs
    s.ctx.fetch = async () => ({ ok: true, json: async () => JSON.parse(read('ar-app/js/vocab-spec.json')) });
    const greek = () => [...s.els['ws-word-bank-terms'].innerHTML.matchAll(/ws-chip-el/g)].length;
    const panels = () => [s.els['writing-supports'].hidden, ...['ws-word-bank', 'sentence-starters', 'ws-example', 'scaffold-content'].map((x) => s.els[x].style.display)];
    const arrive = async () => { s.app._loadVocabSpec(); await new Promise((r) => setTimeout(r, 0)); assert.ok(s.ctx.__vocabSpec); };
    s.app.currentLanguage = 'el';
    s.app.switchScaffoldLevel('high');
    s.app.toggleWritingSupport('sentenceStarters');
    const before = panels();
    assert.equal(greek(), 2, 'the helper words bring their own');
    await arrive();
    assert.equal(greek(), 6, 'and now every word has it');
    assert.deepEqual(panels(), before, 'every panel as the student left it');
    // The next task offers no writing help: the dictionary does not bring it back.
    s.app._renderWritingSupports(null);
    await arrive();
    assert.equal(s.els['writing-supports'].hidden, true);
});

// "Words" under the blank in use, in the browser: tests/e2e/words-at-the-blank.spec.mjs.
// Fails against the unmodified tree: 1 of 1.
test('case 8d: "Words" under a blank lists the word bank\'s words, and its toggle is logged with its place', () => {
    const s = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'A1' });
    s.ctx.__vocabSpec = JSON.parse(read('ar-app/js/vocab-spec.json'));
    const list = s.els['blank-words-list'] = makeEl('blank-words-list');
    const button = makeEl('button');
    let gone = 0;
    const row = s.els['blank-words'] = { children: [button, list], previousElementSibling: { getBoundingClientRect: () => ({ top: 300 }) },
        getBoundingClientRect: () => ({ bottom: 620 }), remove() { gone++; } };
    s.app.currentLanguage = 'el';
    s.app.switchScaffoldLevel('high');
    assert.equal(list.innerHTML, s.els['ws-word-bank-terms'].innerHTML, 'the same words, with their Greek');
    assert.match(list.innerHTML, /ws-chip-el/);

    // Over the phone's keyboard (400 px of room) the words come into view, as far as their blank stays in sight.
    const scrolled = [];
    s.ctx.scrollBy = (x, y) => scrolled.push(y);
    s.ctx.visualViewport = { offsetTop: 0, height: 400 };
    list.hidden = true;
    s.app.toggleBlankWords();
    assert.equal(list.hidden, false);
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    s.app.toggleBlankWords();
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    row.getBoundingClientRect = () => ({ bottom: 900 });
    s.app.toggleBlankWords();
    s.ctx.visualViewport = { offsetTop: 0, height: 1000 };
    s.app.toggleBlankWords();
    s.app.toggleBlankWords();
    assert.deepEqual(scrolled, [228, 292], 'by what is hidden, at most to the blank, and not at all where there is room');
    const at = { fadeLevel: 'HIGH', cefrLevel: 'A1', place: 'blank' };
    assert.deepEqual(JSON.parse(JSON.stringify(s.log.filter((e) => e[0] === 'toggled'))),
        [true, false, true, false, true].map((open) => ['toggled', 0, 'wordBank', open, at]));

    // A form that takes nothing, and a week without words: no row.
    const blank = { closest: () => ({}), readOnly: true };
    s.app._placeBlankWords(blank);
    s.app._writingSupports.allowed.wordBank = false;
    s.app._placeBlankWords({ ...blank, readOnly: false });
    assert.equal(gone, 2);
    // The help is taken back from a form that stays: the row goes with it.
    s.app._renderWritingSupports(null);
    assert.equal(gone, 3);
    assert.match(read('ar-app/js/login-i18n.js'), /'writing\.supports\.words':\s*\{ en: 'Words',\s*el: 'Λέξεις' \}/);
});

test('case 9: the supports markup is escaped and labelled', () => {
    const sc = scenario('tourism', 'tourism-01');
    const hostile = JSON.parse(JSON.stringify(sc));
    hostile.locations[0].content.vocabulary = [{ term: '<img src=x onerror=alert(1)>', cefr: 'A2',
        definition: { en: '"><script>x</script>' } }];
    const s = screen({ sector: 'tourism', id: 'tourism-01', cefr: 'A1' });
    s.app.currentScenario = hostile;
    s.app.switchScaffoldLevel('high');
    const html = s.els['ws-word-bank-terms'].innerHTML;
    assert.ok(!html.includes('<img') && !html.includes('<script'), 'no markup from the content');
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    const bar = s.els['ws-toggles'].innerHTML;
    for (const label of ['Word bank', 'Sentence starters', 'Worked example', 'Hints']) assert.ok(bar.includes('>' + label + '<'), label);
    assert.match(bar, /aria-controls="ws-word-bank"/);
    assert.match(bar, /aria-controls="scaffold-content"/);
    // The static markup: a labelled group, bilingual keys, the model text marked English.
    const INDEX = read('ar-app/index.html');
    assert.match(INDEX, /<div id="ws-toggles" class="ws-toggles" role="group" aria-label="Writing supports" data-i18n-aria-label="writing\.supports\.label"><\/div>/);
    // Its scroll box a keyboard can reach (axe scrollable-region-focusable),
    // named by a label of its own: the panel has no visible title, since the
    // toggle above names it, and neither has each panel.
    assert.match(INDEX, /<div id="ws-example-text" class="ws-example-text" lang="en" tabindex="0" role="region" aria-label="Worked example" data-i18n-aria-label="writing\.supports\.example"><\/div>/);
    assert.ok(!/class="ws-panel-title"/.test(INDEX), 'no panel repeats its toggle as a title');
    for (const [id, key, name] of [['ws-word-bank', 'wordBank', 'Word bank'], ['sentence-starters', 'starters', 'Sentence starters'],
                                   ['ws-example', 'example', 'Worked example']]) {
        assert.match(INDEX, new RegExp('id="' + id + '"[^>]*role="group" aria-label="' + name + '" data-i18n-aria-label="writing\\.supports\\.' + key + '"'), id);
    }
    const I18N = read('ar-app/js/login-i18n.js');
    for (const k of ['writing.supports.label', 'writing.supports.wordBank', 'writing.supports.starters',
        'writing.supports.example', 'writing.supports.hints', 'writing.supports.wordBankHelp', 'writing.supports.exampleNote']) {
        const at = I18N.indexOf(`'${k}':`);
        assert.notEqual(at, -1, k);
        assert.match(I18N.slice(at, I18N.indexOf('},', at)), /el: ['"][^'"]*[Ͱ-Ͽ]/, k + ' has Greek');
    }
    // #sentence-starters is not inside the LOW-only surface.
    const free = INDEX.slice(INDEX.indexOf('<div id="guided-freeform"'), INDEX.indexOf('<textarea id="team-response"'));
    assert.ok(!free.includes('id="sentence-starters"'));
});
