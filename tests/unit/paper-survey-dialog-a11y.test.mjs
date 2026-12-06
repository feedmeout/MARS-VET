/**
 * The paper micro-survey modal was not a dialog, and its questions
 * were not attached to their answers.
 *
 * createModalElement() built the three-question instrument as three orphan
 * `<label class="question-text">` elements — no `for`, wrapping nothing —
 * followed by rows of radios. So the radio groups selfSharedInfo /
 * speakingAmount / teamDiscussed had no accessible group name at all: a
 * screen-reader student heard "Yes" / "No" or "1, Very little" with no
 * question attached. speakingAmount is the paper arm's turn-balance proxy,
 * so an answer given without its question is a row that looks like data.
 *
 * The overlay itself carried no role="dialog" and no aria-modal; focus was
 * never moved into it on show() nor handed back on hide() — a grep for
 * `.focus(` in the file returned nothing — so keyboard focus sat on the page
 * behind a z-index:10000 sheet. And #survey-error, which carries both
 * "Please answer all questions" and "your answers were not saved", had no
 * live-region role, so neither message was ever announced.
 *
 * The defect class is the one the fix corrected on research-questionnaire.html
 * (fieldset/legend) and the fix corrected for that page's status box. The sibling
 * instrument was left as it was, and paper-survey.html is not in the axe
 * page list, so nothing caught it.
 *
 * Fixed: each question is a <fieldset> with the question as its <legend>
 * (chrome cleared in addStyles, as the questionnaire's .item does); the
 * content box is role="dialog" aria-modal="true", named by its heading and
 * focusable with tabindex="-1"; show() moves focus into it and hide() hands
 * it back; #survey-error is role="alert".
 *
 * DELIBERATELY NOT DONE: no Tab trap. The two exits (close button, Escape)
 * that established stay the whole escape route, and the kiosk's own
 * completion/dismissal handlers already move focus on to the name box.
 *
 * Fails against the unmodified tree: 6 of 7
 * (case 6 passes either way: the old hide() never moved focus, so it had
 * nothing to hand back — it is here to pin that the new one lets go again)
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

const PMS = read('ar-app/components/paper-micro-survey.js');

/** Run the real component and capture the markup it builds for the modal. */
function modalHtml(lang = 'en') {
    let html = '';
    const ctx = {
        console: { log() {}, warn() {} },
        localStorage: { getItem: (k) => (k === 'marsvet_language' ? lang : null) },
        sessionStorage: { getItem: () => null },
        document: {
            documentElement: { lang },
            getElementById: () => null,
            createElement: () => ({
                style: {},
                set innerHTML(v) { html = v; },
                get innerHTML() { return html; },
            }),
            body: { appendChild() {} },
            head: { appendChild() {} },
            addEventListener() {},
        },
        setTimeout, clearTimeout, module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    vm.createContext(ctx);
    vm.runInContext(PMS, ctx);
    return { html, t: (k) => ctx.window.PaperMicroSurvey.t(k) };
}

/** The three question groups: { name, legend, radios } in source order. */
function groups(html) {
    const out = [];
    const re = /<fieldset class="survey-question" data-question="([^"]+)">([\s\S]*?)<\/fieldset>/g;
    for (const m of html.matchAll(re)) {
        const legend = /<legend class="question-text">([^<]*)<\/legend>/.exec(m[2]);
        const radios = [...m[2].matchAll(/<input type="radio" name="([^"]+)"/g)].map((r) => r[1]);
        out.push({ name: m[1], legend: legend ? legend[1].trim() : null, radios });
    }
    return out;
}

/**
 * One class method, brace-matched, aware of strings and comments — the
 * survey-dead-end harness's extractor. The opening brace is found AFTER the
 * parameter list because show()'s signature carries `options = {}`.
 */
function method(sig) {
    const at = PMS.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let i = PMS.indexOf('(', at), parens = 0;
    for (; i < PMS.length; i++) {
        if (PMS[i] === '(') parens++;
        else if (PMS[i] === ')') { parens--; if (parens === 0) break; }
    }
    const open = PMS.indexOf('{', i);
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (i = open; i < PMS.length; i++) {
        const c = PMS[i], next = PMS[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return PMS.slice(at, i + 1).trim();
}

/** The real show()/hide() over a stub DOM that tracks focus. */
function focusHarness() {
    const doc = { activeElement: null };
    const mk = (id, focusable) => {
        const el = { id, style: {}, reset() {} };
        if (focusable) el.focus = () => { doc.activeElement = el; };
        return el;
    };
    const nodes = {
        'paper-micro-survey-modal': mk('paper-micro-survey-modal'),
        'paper-micro-survey-form': mk('paper-micro-survey-form'),
        'survey-thanks': mk('survey-thanks'),
        'survey-error': mk('survey-error'),
        'paper-micro-survey-dialog': mk('paper-micro-survey-dialog', true),
    };
    const startBtn = mk('start-btn', true);
    doc.getElementById = (id) => nodes[id] || null;
    const src = [method('show(stationId, options = {}) {'), method('hide() {')].join(',\n');
    const obj = new Function('document',
        'return ({\n'
        + '  currentStationId: null, currentStudentId: null, isVisible: false,\n'
        + '  _pendingComplete: null, _restoreFocus: null,\n'
        + '  flushUnsynced() { return Promise.resolve(0); },\n'
        + src + '\n})')(doc);
    return { s: obj, doc, nodes, startBtn };
}

test('case 1: the content box is a modal dialog named by its heading', () => {
    const { html } = modalHtml();
    const box = /<div class="paper-micro-survey-content"[^>]*>/.exec(html);
    assert.ok(box, 'the content box must still exist');
    assert.match(box[0], /role="dialog"/);
    assert.match(box[0], /aria-modal="true"/);
    const labelled = /aria-labelledby="([^"]+)"/.exec(box[0]);
    assert.ok(labelled, 'the dialog must be named');
    assert.match(html, new RegExp(`<h3 id="${labelled[1]}">`),
        'aria-labelledby must point at the heading that is actually there');
    assert.match(box[0], /tabindex="-1"/, 'so that show() can move focus into it');
});

test('case 2: every question is a fieldset whose legend is the question', () => {
    const { html, t } = modalHtml();
    const g = groups(html);
    assert.deepEqual(g.map((x) => x.name), ['selfSharedInfo', 'speakingAmount', 'teamDiscussed']);
    assert.deepEqual(g.map((x) => x.legend), [t('q1'), t('q2'), t('q3')],
        'a screen reader must hear the question with each radio');
    assert.ok(!/<label class="question-text">/.test(html),
        'the orphan label that wrapped nothing must be gone');
});

test('case 3: every radio sits inside the fieldset that names it', () => {
    const { html } = modalHtml();
    for (const g of groups(html)) {
        assert.ok(g.radios.length >= 2, `${g.name} must still have its options`);
        assert.ok(g.radios.every((n) => n === g.name),
            `${g.name}: a radio of another group inside this fieldset would inherit the wrong question`);
    }
    // Both languages build the same structure.
    assert.equal(groups(modalHtml('el').html).length, 3);
});

test('case 4: the error box is a live region', () => {
    const { html } = modalHtml();
    const err = /<div class="survey-error" id="survey-error"[^>]*>/.exec(html);
    assert.ok(err);
    assert.match(err[0], /role="alert"/,
        '"not saved" and "answer all questions" must be announced, not only painted');
});

test('case 5: show() moves focus into the dialog', () => {
    const h = focusHarness();
    h.doc.activeElement = h.startBtn;
    h.s.show('paper_B2_W4_S1');
    assert.equal(h.s.isVisible, true);
    assert.equal(h.doc.activeElement, h.nodes['paper-micro-survey-dialog'],
        'focus stayed on the page behind a full-screen overlay');
});

test('case 6: hide() hands focus back to what opened it', () => {
    const h = focusHarness();
    h.doc.activeElement = h.startBtn;
    h.s.show('paper_B2_W4_S1');
    h.s.hide();
    assert.equal(h.doc.activeElement, h.startBtn);
    assert.equal(h.s._restoreFocus, null, 'and forgets it, so a later hide() cannot re-focus a stale node');
    // A DOM with nothing focused and no dialog node (the harness shape)
    // must not throw.
    const bare = focusHarness();
    delete bare.nodes['paper-micro-survey-dialog'];
    bare.s.show('s1');
    bare.s.hide();
});

test('case 7: the fieldset chrome is cleared, as the questionnaire precedent does', () => {
    const q = read('ar-app/research-questionnaire.html');
    assert.match(q, /<fieldset class="item"/);
    assert.match(q, /<legend class="item-text">/);
    // The fieldset chrome reset the fix copies from an earlier fix.
    const at = PMS.indexOf('.survey-question {');
    assert.notEqual(at, -1);
    const css = PMS.slice(at, PMS.indexOf('}', at));
    assert.match(css, /border: 0;/);
    assert.match(css, /min-width: 0;/, 'a fieldset\'s min-content width would stop the Likert row shrinking on a phone');
});
