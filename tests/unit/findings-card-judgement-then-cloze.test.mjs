/**
 * Each numbered ring resolves to ONE Inspection Findings card that pairs the
 * two-option professional judgement with the Finding Builder cloze.
 *
 * The study's description: "Each numbered ring resolves to an Inspection Findings
 * card pairing a two-option professional judgement with a Finding Builder cloze,
 * in which the key term is withheld, its definition serves as the clue, and the
 * learner completes a professional finding sentence from a three-word bank. Only
 * the correct choice logs the observation whereas, a wrong choice returns
 * feedback authored for that distractor."
 *
 * So the card asks the judgement first (all 124 shipped clues author both `judge`
 * and `note`); a wrong call shows the feedback authored for that option (`why`),
 * else the "compare it" nudge, and logs nothing; the correct call opens the
 * Finding Builder below it, labelled as such, on the same card; only the correct
 * word then logs the observation (the hidden .scene-hotspot is marked, which is
 * what emits hotspot_tap). Every answer on the card is recorded as a
 * `finding_attempt` LA event with its step and outcome.
 *
 * Executed for real: the Findings module, UI_STRINGS and t() are lifted out of
 * scene-viewer.html into node:vm with a small DOM, the real AR scene config, and a
 * stand-in ARHotspots whose mark path is the page's own hidden hotspot click.
 * Case 11 pins the scene data the card stands on (124 clues, each a two-option
 * judgement and a three-word bank).
 *
 * MV-C-46/MV-X-46. Fails against the unmodified tree: 1 of 1.
 * A teacher's own scene has points with a text and no question, so nothing on
 * its page may ask for a call or a word: the last test fails with
 * js/guide-lines.js and the scene viewer as they were before that fix.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { loadUmd } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SV = readSource(resolve(repo, 'ar-app/scene-viewer.html'), 'utf8');
// The options show in their fixed shuffled order.
const OPTION_ORDER = readSource(resolve(repo, 'ar-app/js/option-order.js'), 'utf8');
const SCENE_DIR = resolve(repo, 'ar-app/js/ar-scenes');

/** A statement starting at `marker`, through its balanced braces and the following `;`. */
function statement(marker) {
    const start = SV.indexOf(marker);
    assert.notEqual(start, -1, `${marker} must exist in scene-viewer.html`);
    let i = SV.indexOf('{', start), depth = 0, inStr = null, inLine = false, inBlock = false;
    for (; i < SV.length; i++) {
        const c = SV[i], n = SV[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${marker}: braces did not balance`);
    const semi = SV.indexOf(';', i);
    const nl = SV.indexOf('\n', i);
    return SV.slice(start, (semi !== -1 && (nl === -1 || semi < nl)) ? semi + 1 : i + 1);
}

const MODULE = [
    statement('var UI_STRINGS = {'),
    statement('function t(key) {'),
    statement('var Findings = (function () {'),
].join('\n');

function loadScenes() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    vm.createContext(ctx);
    for (const f of readdirSync(SCENE_DIR).filter((f) => f.endsWith('.js')).sort()) {
        vm.runInContext(readSource(resolve(SCENE_DIR, f), 'utf8'), ctx, { filename: f });
    }
    return ctx.window.AR_SCENES;
}
const SCENES = loadScenes();
const SID = 'hvac-refrigeration-01';
const LOC = 1;                                   // condenser_unit
const CLUE = 'elevated_high_pressure';

// ---------------------------------------------------------------------------
// A DOM small enough to read and real enough to trust.
// ---------------------------------------------------------------------------
function makeDom() {
    const byId = new Map();
    const doc = { activeElement: null };
    const hasClass = (n, c) => (n.className || '').split(/\s+/).includes(c);
    function textNode(s) { return { nodeType: 3, parentNode: null, get textContent() { return s; } }; }
    function node(tag, id) {
        const attrs = new Map();
        const ls = {};
        const n = {
            nodeType: 1, tagName: String(tag).toUpperCase(), className: '', type: '',
            children: [], childNodes: [], parentNode: null, _text: '', style: {}, _id: '',
            get id() { return this._id; },
            set id(v) { this._id = String(v); byId.set(this._id, this); },
            get firstChild() { return this.childNodes[0] || null; },
            get childElementCount() { return this.children.length; },
            get textContent() { return this._text + this.childNodes.map((c) => c.textContent).join(''); },
            set textContent(v) { this._text = String(v); this.childNodes = []; this.children = []; },
            set innerHTML(v) { this._text = ''; this.childNodes = []; this.children = []; },
            setAttribute(k, v) { attrs.set(k, String(v)); },
            getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
            appendChild(c) {
                c.parentNode = this; this.childNodes.push(c);
                if (c.nodeType === 1) { this.children.push(c); if (c.id) byId.set(c.id, c); }
                return c;
            },
            removeChild(c) {
                this.childNodes = this.childNodes.filter((x) => x !== c);
                this.children = this.children.filter((x) => x !== c);
                c.parentNode = null;
                return c;
            },
            addEventListener(t, fn) { (ls[t] = ls[t] || []).push(fn); },
            click() { (ls.click || []).forEach((fn) => fn({ type: 'click', target: n })); },
            focus() { doc.activeElement = n; },
            contains(o) { for (let x = o; x; x = x.parentNode) if (x === n) return true; return false; },
            classList: {
                contains: (c) => hasClass(n, c),
                add: (c) => { if (!hasClass(n, c)) n.className = (n.className + ' ' + c).trim(); },
                remove: (c) => { n.className = (n.className || '').split(/\s+/).filter((x) => x && x !== c).join(' '); },
                toggle: (c, on) => { if (on === undefined) on = !hasClass(n, c); if (on) n.classList.add(c); else n.classList.remove(c); return on; },
            },
            querySelectorAll(sel) {
                const cls = sel.replace(/^\./, '');
                const out = [];
                const walk = (x) => { for (const c of x.children) { if (hasClass(c, cls)) out.push(c); walk(c); } };
                walk(n);
                return out;
            },
            querySelector(sel) { return n.querySelectorAll(sel)[0] || null; },
        };
        if (id) n.id = id;
        return n;
    }
    // The band, shaped like the markup in scene-viewer.html.
    const band = node('section', 'inspection-findings');
    const kids = (parent, list) => list.map(([tag, id, cls]) => { const c = node(tag, id); if (cls) c.className = cls; parent.appendChild(c); return c; });
    kids(band, [['h2', 'fd-eyebrow']]);
    const empty = node('div', 'fd-empty'); empty.className = 'fd-empty'; band.appendChild(empty);
    const ic = node('div'); empty.appendChild(ic); kids(ic, [['span', null, 'micon micon-target']]);
    kids(empty, [['span', 'fd-empty-text']]);
    const card = node('div', 'fd-card'); card.className = 'fd-card'; band.appendChild(card);
    const head = kids(card, [['div', 'fd-clue-head', 'fd-clue-head']])[0];
    const back = kids(head, [['button', 'fd-back', 'fd-back'], ['span', 'fd-step', 'fd-step']])[0];
    kids(back, [['span', 'fd-back-lbl']]);
    kids(card, [['span', 'fd-vocab', 'fd-vocab']]);
    const reading = kids(card, [['div', 'fd-reading', 'fd-reading']])[0];
    kids(reading, [['span', 'fd-rlabel'], ['b', 'fd-now'], ['span', 'fd-elabel'], ['span', 'fd-exp']]);
    kids(card, [['div', 'fd-q', 'fd-q'], ['div', 'fd-opts', 'fd-opts'], ['div', 'fd-build', 'fd-build'],
        ['div', 'fd-logged', 'fd-logged'], ['div', 'fd-nudge', 'fd-nudge']]);
    const go = kids(card, [['button', 'fd-go', 'fd-go']])[0];
    kids(go, [['span', 'fd-go-lbl'], ['span', null, 'micon micon-arrow-right']]);
    kids(band, [['div', 'fd-report-notes', 'fd-report-notes']]);
    const report = kids(band, [['div', 'fd-report', 'fd-report']])[0];
    kids(report, [['span', 'fd-report-label'], ['div', 'fd-prefill', 'fd-prefill']]);

    doc.getElementById = (id) => byId.get(id) || null;
    doc.createElement = (tag) => node(tag);
    doc.createTextNode = (s) => textNode(String(s));
    return { doc, byId, node };
}

function world({ lang = 'en', store = new Map(), mutate } = {}) {
    const scenes = JSON.parse(JSON.stringify(SCENES));      // a per-test copy the test may edit
    if (mutate) mutate(scenes[SID][LOC].visuals);
    const { doc, byId, node } = makeDom();
    const visuals = scenes[SID][LOC].visuals;
    const ids = Object.keys(visuals);
    const marked = new Set();
    const subs = [];
    const events = [];
    const hotspots = new Map();
    const wrapper = node('div', 'scene-image-wrapper');
    for (const id of ids) {
        const h = node('div');
        h.className = 'scene-hotspot';
        h.setAttribute('data-hotspot-id', id);
        // The page's mark path: ARHotspots toggles on the hidden dot's click
        // and logs hotspot_tap. Findings' own focus listener is added on top.
        h.addEventListener('click', () => {
            if (marked.has(id)) marked.delete(id); else marked.add(id);
            events.push({ type: 'hotspot_tap', data: { hotspotId: id, marked: marked.has(id) } });
            subs.forEach((fn) => fn());
        });
        hotspots.set(id, h);
    }
    wrapper.querySelectorAll = (sel) => (sel === '.scene-hotspot[data-hotspot-id]' ? [...hotspots.values()] : []);
    wrapper.querySelector = (sel) => {
        const m = /data-hotspot-id="([^"]+)"/.exec(sel);
        return m ? hotspots.get(m[1]) || null : null;
    };
    const storage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = {
        AR_SCENES: scenes,
        ARHotspots: {
            getObservationState: () => {
                const items = ids.map((id) => ({ id, label: { en: id }, vocabularyLink: '', observationPrompt: null, required: true, marked: marked.has(id) }));
                return { locationKey: SID + '::condenser_unit', loaded: true, role: 'navigator', condition: 'AR_ASYM',
                    items, total: items.length, complete: items.every((x) => x.marked) };
            },
            subscribe: (fn) => subs.push(fn),
            obsStore: () => storage,
            isGuest: () => false,
        },
        LA: { logEvent: (type, data) => events.push({ type, data }) },
        LivingStory: { noteActivity() {} },
        localStorage: storage,
    };
    const ctx = {
        window: win, document: doc, console: { log() {}, warn() {} },
        currentLang: lang, currentScenario: { id: SID }, currentLocation: LOC,
        currentRole: 'navigator', currentCondition: 'AR_ASYM', wrapperEl: wrapper,
        JSON, Object, Array, String, Number, Math,
    };
    vm.createContext(ctx);
    vm.runInContext(OPTION_ORDER, ctx);
    vm.runInContext(MODULE + '\nwindow.Findings = Findings;', ctx);
    const F = win.Findings;
    F.boot();
    F.setScene();
    const v = visuals[CLUE];
    const open = (id = CLUE) => F.focus(Object.assign({ id }, visuals[id]));
    const $ = (id) => byId.get(id);
    const shown = (id) => $(id).classList.contains('show');
    const opts = () => $('fd-opts').querySelectorAll('.fd-opt');
    const words = () => $('fd-build').querySelectorAll('.fd-word');
    // By authored index (the button's data-i): the display order is shuffled.
    const opt = (i) => opts().find((b) => b.getAttribute('data-i') === String(i));
    const word = (i) => words().find((b) => b.getAttribute('data-i') === String(i));
    const order = (part, n) => win.MarsOptionOrder.permutation(n, [SID, scenes[SID][LOC].locationId, CLUE, part].join('|'));
    const wordIdx = (ok) => v.note.options.findIndex((o) => !!o.ok === ok);
    const callIdx = (ok) => v.judge.opts.findIndex((o) => !!o.ok === ok);
    // Plain objects from the vm realm, so deepEqual compares values, not prototypes.
    const attempts = () => JSON.parse(JSON.stringify(events.filter((e) => e.type === 'finding_attempt').map((e) => e.data)));
    return { F, ctx, doc, $, shown, opts, words, opt, word, order, wordIdx, callIdx, v, open, marked, events, attempts, store, visuals };
}

test('the card opens on the two-option judgement, with the Finding Builder not yet shown', () => {
    const w = world();
    w.open();
    assert.ok(w.shown('fd-card'));
    assert.equal(w.$('fd-q').textContent, w.v.judge.q.en);
    assert.equal(w.$('fd-q').style.display, 'block');
    assert.ok(w.shown('fd-opts'));
    // In the clue's fixed shuffled order, each button carrying its authored index.
    const shown = [...w.order('call', 2)];   // a plain array from the vm realm
    assert.deepEqual(w.opts().map((b) => b.textContent), shown.map((i) => w.v.judge.opts[i].label.en));
    assert.deepEqual(w.opts().map((b) => b.getAttribute('data-i')), shown.map(String));
    assert.equal(w.opts().length, 2, 'two options');
    assert.ok(!w.shown('fd-build'), 'the cloze waits for the correct call');
    assert.equal(w.$('fd-reading').style.display, '', 'the reading frames the judgement');
    assert.equal(w.marked.size, 0);
});

test('a wrong call logs nothing and returns the fallback nudge when no feedback is authored', () => {
    const w = world({ mutate: (vis) => { for (const o of vis[CLUE].judge.opts) delete o.why; } });
    w.open();
    const wrong = w.callIdx(false);
    w.opt(wrong).click();
    assert.equal(w.marked.size, 0, 'no observation logged');
    assert.ok(!w.events.some((e) => e.type === 'hotspot_tap'));
    assert.ok(w.shown('fd-nudge'));
    assert.equal(w.$('fd-nudge').textContent, 'Look again — compare it to the expected value.');
    const flagged = w.opt(wrong);
    assert.ok(flagged.classList.contains('wrong'));
    assert.equal(flagged.getAttribute('aria-describedby'), 'fd-nudge');
    assert.ok(!w.shown('fd-build'), 'still on the judgement');
    assert.deepEqual(w.attempts(), [{ locationKey: SID + '::condenser_unit', hotspotId: CLUE, step: 'judgement',
        choice: wrong, correct: false, scenario: SID, location: LOC, role: 'navigator', condition: 'AR_ASYM' }]);
});

test('a wrong call shows the feedback authored for THAT option when it has a `why`', () => {
    const w = world({ mutate: (vis) => {
        const o = vis[CLUE].judge.opts.find((x) => !x.ok);
        o.why = { en: '22 bar is above the 16–18 bar band, so it is not normal.', el: 'Τα 22 bar είναι πάνω από τα 16–18 bar.' };
    } });
    w.open();
    w.opt(w.callIdx(false)).click();
    // The authored feedback names the option itself, so the card does not repeat the label.
    assert.equal(w.$('fd-nudge').textContent, '✗ 22 bar is above the 16–18 bar band, so it is not normal.');
});

test('the correct call opens the Finding Builder below it, on the same card, the term withheld', () => {
    const w = world();
    w.open();
    w.opt(w.callIdx(true)).click();
    assert.equal(w.marked.size, 0, 'the right call alone does not log a cloze clue');
    // The call stays on the card as a compact line…
    assert.ok(w.shown('fd-logged') && w.$('fd-logged').classList.contains('is-call'));
    assert.match(w.$('fd-logged').textContent, new RegExp(w.v.judge.opts[w.callIdx(true)].label.en));
    assert.ok(!w.shown('fd-opts'));
    // …and the Finding Builder opens under it.
    const build = w.$('fd-build');
    assert.ok(w.shown('fd-build'));
    assert.ok(w.$('fd-card').contains(build) && w.$('fd-card').contains(w.$('fd-logged')), 'one card');
    const label = build.querySelector('.fd-build-h');
    assert.equal(label.textContent, 'Finding Builder');
    assert.equal(build.getAttribute('aria-labelledby'), 'fd-build-h');
    const gloss = build.querySelector('.fd-gloss').textContent;
    assert.equal(gloss, 'Choose the word that means: “' + w.v.note.gloss.en + '”', 'the definition is the clue');
    assert.doesNotMatch(gloss, new RegExp(w.v.note.term.en), 'the key term is withheld');
    assert.match(build.querySelector('.fd-blank').textContent, /^\s*_+\s*$/u, 'an empty blank');
    assert.equal(w.words().length, 3, 'a three-word bank');
    assert.equal(w.$('fd-reading').style.display, 'none', 'the sentence carries the reading now');
    assert.deepEqual(w.attempts().map((a) => [a.step, a.correct]), [['judgement', true]]);
});

test('only the correct word logs the observation; a wrong word returns its authored feedback', () => {
    const w = world();
    w.open();
    w.opt(w.callIdx(true)).click();
    const wrong = w.wordIdx(false);
    w.word(wrong).click();
    assert.equal(w.marked.size, 0, 'a wrong word logs nothing');
    const hint = w.$('fd-build').querySelector('.fd-bhint');
    const wo = w.v.note.options[wrong];
    assert.equal(hint.textContent, '✗ ' + wo.word.en + ' — ' + wo.why.en, 'the feedback authored for that distractor');
    assert.equal(w.word(wrong).getAttribute('aria-describedby'), 'fd-bhint');

    w.word(w.wordIdx(true)).click();
    assert.deepEqual([...w.marked], [CLUE], 'the observation is logged');
    assert.equal(w.events.filter((e) => e.type === 'hotspot_tap').length, 1, 'through the existing mark path, once');
    assert.ok(w.$('fd-build').querySelector('.fd-built-done'), 'the builder shows the logged finding');
    assert.ok(w.$('fd-logged').classList.contains('is-call'), 'the call stays on the card beside it');
    assert.deepEqual(w.attempts().map((a) => [a.step, a.choice, a.correct]),
        [['judgement', w.callIdx(true), true], ['cloze', wrong, false], ['cloze', w.wordIdx(true), true]],
        'both steps recorded');
    const saved = JSON.parse(w.store.get('marsvet:findings:' + SID + '::' + LOC + '::navigator'));
    const f = saved.findings[CLUE];
    assert.equal(f.text, w.v.note.pre.en + w.v.note.options[w.wordIdx(true)].word.en + w.v.note.post.en);
    assert.equal(f.label.en, w.v.judge.opts[w.callIdx(true)].label.en, 'the stored call is the judgement picked');
    assert.equal(f.anomaly, true);
});

test('a judgement-only clue logs on the correct call and never on a wrong one', () => {
    const w = world({ mutate: (vis) => { delete vis[CLUE].note; } });
    w.open();
    w.opt(w.callIdx(false)).click();
    assert.equal(w.marked.size, 0);
    w.opt(w.callIdx(true)).click();
    assert.deepEqual([...w.marked], [CLUE]);
    assert.match(w.$('fd-logged').textContent, /Logged: /);
    assert.ok(!w.shown('fd-build'));
});

test('"change" re-opens both steps and un-logs the observation', () => {
    const w = world();
    w.open();
    w.opt(w.callIdx(true)).click();
    w.word(w.wordIdx(true)).click();
    w.$('fd-build').querySelector('.fd-change').click();
    assert.equal(w.marked.size, 0);
    assert.ok(w.shown('fd-opts'), 'back to the judgement');
    assert.ok(!w.shown('fd-build'));
});

test('a restored finding shows its call and its logged sentence', () => {
    const store = new Map();
    const a = world({ store });
    a.open();
    a.opt(a.callIdx(true)).click();
    a.word(a.wordIdx(true)).click();
    const b = world({ store });
    b.open();
    assert.ok(!b.shown('fd-opts'));
    assert.ok(b.$('fd-logged').classList.contains('is-call'));
    assert.ok(b.$('fd-build').querySelector('.fd-built-done'));
});

test('keyboard continuity: focus follows the answer instead of dropping to the page', () => {
    const w = world();
    w.open();
    const wrong = w.callIdx(false);
    w.opt(wrong).focus();
    w.opt(wrong).click();
    assert.equal(w.doc.activeElement, w.opt(wrong), 'the flagged option keeps focus after the re-render');
    w.opt(w.callIdx(true)).focus();
    w.opt(w.callIdx(true)).click();
    assert.equal(w.doc.activeElement, w.words()[0], 'the correct call hands focus to the word bank');
    w.word(w.wordIdx(true)).click();
    assert.ok(w.$('fd-card').contains(w.doc.activeElement), 'and logging keeps it on the card');
    assert.equal(w.doc.activeElement.tagName, 'BUTTON');
});

test('bilingual: the step label and the judgement follow the language', () => {
    const w = world({ lang: 'el' });
    w.open();
    assert.equal(w.$('fd-q').textContent, w.v.judge.q.el);
    w.opt(w.callIdx(true)).click();
    assert.equal(w.$('fd-build').querySelector('.fd-build-h').textContent, 'Συμπλήρωσε το εύρημα');
    assert.match(w.$('fd-build').querySelector('.fd-gloss').textContent, /^Διάλεξε τη λέξη που σημαίνει: /);
});

test('Greek mode: the English task stays English, the instructions and buttons are Greek', () => {
    const w = world({ lang: 'el' });
    w.open();
    w.opt(w.callIdx(true)).click();
    const build = w.$('fd-build');
    // The word choices and the sentence: English only.
    for (const node of [build.querySelector('.fd-sentence'), build.querySelector('.fd-words'), ...w.words()]) {
        assert.equal(node.lang, 'en');
    }
    assert.deepEqual(w.words().map((b) => b.textContent).sort(), w.v.note.options.map((o) => o.word.en).sort());
    assert.equal(build.querySelector('.fd-sentence').textContent,
        w.v.note.pre.en + build.querySelector('.fd-blank').textContent + w.v.note.post.en);
    // The instruction and its clue (the definition): Greek only.
    assert.equal(build.querySelector('.fd-gloss').textContent, 'Διάλεξε τη λέξη που σημαίνει: “' + w.v.note.gloss.el + '”');
    assert.equal(w.$('fd-vocab').textContent, 'συμπλήρωσε');
    // A wrong word: named as shown, explained in Greek.
    const wrong = w.wordIdx(false);
    w.word(wrong).click();
    const wo = w.v.note.options[wrong];
    assert.equal(build.querySelector('.fd-bhint').textContent, '✗ ' + wo.word.en + ' — ' + wo.why.el);
    // Solved: the term English, the finding logged for the report in English.
    w.word(w.wordIdx(true)).click();
    assert.equal(w.$('fd-vocab').textContent, w.v.note.term.en);
    assert.equal(build.querySelector('.fd-gloss').textContent, w.v.note.term.en + ' — ' + w.v.note.gloss.el);
    const saved = JSON.parse(w.store.get('marsvet:findings:' + SID + '::' + LOC + '::navigator'));
    assert.equal(saved.findings[CLUE].text, w.v.note.pre.en + w.v.note.options[w.wordIdx(true)].word.en + w.v.note.post.en);
    assert.match(build.querySelector('.fd-built-done').textContent, /Καταγράφηκε στην αναφορά/);
});

test('every shipped clue pairs a two-option judgement with a three-word cloze', () => {
    // The card's two steps are only as real as the data behind them.
    // Every clue is checked; the count is the manuscript's, for the twelve
    // scenarios and training, so the library's extension scenarios
    // (`extension: true` in the catalogue) are left out of it explicitly.
    const extension = new Set();
    {
        const ctx = { console: { log() {}, warn() {}, error() {} } };
        ctx.window = ctx;
        vm.createContext(ctx);
        for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
            vm.runInContext(readSource(resolve(repo, f), 'utf8'), ctx, { filename: f });
        }
        for (const b of Object.values(ctx.window.SCENARIOS_DATA)) {
            for (const s of b.scenarios || []) if (s.extension === true) extension.add(s.id);
        }
    }
    const seen = new Set();
    let n = 0;
    for (const [sid, locs] of Object.entries(SCENES)) {
        for (const cfg of Object.values(locs)) {
            if (!cfg || !cfg.visuals || seen.has(cfg)) continue;
            seen.add(cfg);
            for (const [id, v] of Object.entries(cfg.visuals)) {
                if (!extension.has(sid)) n++;
                assert.ok(v.judge && v.judge.opts.length === 2, `${sid}/${id}: two options`);
                assert.equal(v.judge.opts.filter((o) => o.ok).length, 1, `${sid}/${id}: one correct call`);
                assert.ok(v.note && v.note.options.length === 3, `${sid}/${id}: three-word bank`);
                assert.equal(v.note.options.filter((o) => o.ok).length, 1, `${sid}/${id}: one correct word`);
            }
        }
    }
    assert.equal(n, 124, 'the manuscript counts 124 observation tasks');
});

test('a scene whose cards ask nothing is not told to make a call', () => {
    const none = (vis) => { for (const v of Object.values(vis)) { delete v.judge; delete v.note; } };
    const said = (opts) => world(opts).$('fd-empty-text').textContent;
    assert.equal(said({ mutate: none }), 'Tap a clue on the scene and read its card.');
    assert.equal(said({ mutate: none, lang: 'el' }), 'Πάτα έναν κύκλο στη σκηνή και διάβασε την κάρτα.');
    assert.equal(said({}), 'Tap a clue on the scene, then make the call.', 'a ready scene keeps its line');
    // The guide's first line there, for a story of the teacher's own.
    const [first] = loadUmd(['ar-app/js/guide-lines.js']).GuideLines.GENERIC.hints.hotspot;
    assert.doesNotMatch(first.en, /call|word/i);
    assert.doesNotMatch(first.el, /απόφαση|λέξη/i);
});
