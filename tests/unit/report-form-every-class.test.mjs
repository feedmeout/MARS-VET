/**
 * The student report form and its results, in every class.
 *
 * The form changes nothing the study records and no information an arm gives (the demo review,
 * decision 6):
 *
 *   - the form flows in the page, first (not in a ~430 px scroll box of its own below the word bank,
 *     sentence starters, worked example and hints), each blank 44 px with a row of its own on a phone,
 *     each checkbox line one tap target, and the serialized report is the same text character for
 *     character;
 *   - a Submit bar at the end of the form, with "4 of 10 blanks filled" (no report clock: the report is
 *     not timed, a deadline a tab parked before is dropped as the writing screen opens, and the lesson
 *     clock, which sends a report in progress when the lesson ends, is the only one); in the page, not
 *     fixed over it, so nothing is lifted over it and no room is kept for it;
 *   - the help material in one "Help me write" section after it (open on arrival in a class with a
 *     research arm, so the week's supports show; folded in a class without one and in the demo);
 *   - "6 blanks are still empty. Send anyway?" for empty blanks;
 *   - a role-free review (not "Recorder · review before sending" for a Navigator), a vocabulary count
 *     by word family that knows the scene's words, and a blank count instead of a word target on a
 *     slip;
 *   - the lesson clock labelled "Lesson" and quiet on the writing page;
 *   - "Report check: 3 of 5 checked answers match" in a neutral colour, with each checked blank listed
 *     as matching, not matching or left empty (never the expected answer);
 *   - «Γράψε στα αγγλικά» over an English form in the Greek app;
 *   - a closing line with the stations' report scores ("Great work!" only when every report scored 80 %
 *     or more), and a route with a stop per station;
 *   - no phase notice once the station's report is sent, from this device or a teammate's.
 *
 * Executed for real where it can be: the renderer, the counts, the closing line, the notices and the
 * review's vocabulary count run in node:vm with small stubs; the renderer over every authored template,
 * against the port of the serializer the hub's answer key relies on; the blank list against the CASES
 * grader itself.
 *
 * MV-X-46. Fails against the unmodified tree: 1 of 1.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, loadMethod, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = appSource();
const INDEX = read('ar-app/index.html');
const CSS = read('ar-app/app-styles.css');
const I18N = read('ar-app/js/login-i18n.js');
const MS = read('ar-app/js/ms-states.js');
const SV = read('ar-app/scene-viewer.html');

/**
 * A method of a class in `src` ("    name(args) { … }" or "    static name(…)"),
 * as object-literal source. Strings, comments and regex literals are skipped
 * (the renderer's regexes hold quote characters).
 */
function methodSource(src, name) {
    let start = src.indexOf('\n    ' + name + '(');
    let skip = 5;
    if (start === -1) { start = src.indexOf('\n    static ' + name + '('); skip = 12; }
    assert.notEqual(start, -1, `${name} must exist`);
    // The body's brace comes after the parameters, which may hold a default
    // object ("opts = {}").
    let i = src.indexOf('(', start);
    for (let parens = 0; i < src.length; i++) {
        if (src[i] === '(') parens++;
        else if (src[i] === ')' && --parens === 0) break;
    }
    i = src.indexOf('{', i);
    let depth = 0, inStr = null, last = '{';
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = src.indexOf('\n', i); continue; }
        if (c === '/' && n === '*') { i = src.indexOf('*/', i) + 1; continue; }
        if (c === '/' && '(,=:[!&|?{};+-*%<>~^'.includes(last)) {
            // A regex literal: to its closing slash, outside any [class].
            let cls = false;
            for (i++; i < src.length; i++) {
                const r = src[i];
                if (r === '\\') { i++; continue; }
                if (r === '[') cls = true;
                else if (r === ']') cls = false;
                else if (r === '/' && !cls) break;
            }
            last = '/';
            continue;
        }
        if (c === '"' || c === "'" || c === '`') { inStr = c; last = c; continue; }
        if (!/\s/.test(c)) last = c;
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return src.slice(start + skip, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${name}`);
}

/** The App's methods `names`, and its static helpers on a MARSVETApp stub, in one realm. */
function lift(names, statics = [], extra = {}) {
    const ctx = { console: { log() {}, warn() {} }, Math, JSON, Number, String, Set, Array, Object, isFinite, ...extra };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext('globalThis.MARSVETApp = {' + statics.map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
    vm.runInContext('globalThis.__app = {' + names.map((n) => methodSource(APP, n)).join(',\n') + '};', ctx);
    return { app: ctx.__app, ctx };
}

function loadScenarios() {
    const ctx = { window: {}, console };
    withMV(vm.createContext(ctx));
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return ctx.SCENARIOS_DATA || ctx.window.SCENARIOS_DATA;
}
const DATA = loadScenarios();
const TEMPLATES = [];
for (const specData of Object.values(DATA)) {
    for (const sc of specData.scenarios || []) {
        (sc.locations || []).forEach((loc, li) => {
            const high = loc && loc.writingTask && loc.writingTask.scaffolding && loc.writingTask.scaffolding.high;
            if (high && typeof high.template === 'string') TEMPLATES.push({ id: sc.id + '[' + li + ']', high, loc });
        });
    }
}

// The serializer, ported as tests/unit/grading-answer-key.test.mjs ports it:
// each blank its value or "___", each checkbox "[X]"/"[ ]", a rule "\n---\n",
// lines joined by "\n", 3+ newlines collapsed, trimmed. The hub's answer key
// (js/answer-key.js) finds the blanks in exactly that text.
function serializeLikeApp(template, values, checks) {
    let vi = 0, ci = 0;
    const out = String(template).split('\n').map((rawLine) => (
        rawLine.replace(/═+/g, '\u0000HR\u0000').replace(/(___+|\[ \]|\[X\])/g, (tok) => {
            if (tok.charAt(0) === '_') { const v = values[vi++]; return v || '___'; }
            return checks[ci++] ? '[X]' : '[ ]';
        })
    )).join('\n');
    return out.replace(/\u0000HR\u0000/g, '\n---\n').replace(/\n{3,}/g, '\n\n').trim();
}

// What _serializeStructuredTemplate makes of the rendered HTML, by the same
// steps (inputs by value, <br> → "\n", <hr> → "\n---\n", then the text).
function flattenRendered(html, values, checks) {
    // A field's value is a text node in the page, not markup: it goes in
    // after the tags are gone, through a placeholder.
    let vi = 0, ci = 0;
    const text = html
        .replace(/<input type="text"[^>]*>/g, () => '\u0001' + (vi++) + '\u0001')
        .replace(/<input type="checkbox"[^>]*>/g, () => (checks[ci++] ? '[X]' : '[ ]'))
        .replace(/<br>/g, '\n')
        .replace(/<hr[^>]*>/g, '\n---\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/\u0001(\d+)\u0001/g, (m, k) => values[Number(k)] || '___');
    return text.replace(/\n{3,}/g, '\n\n').trim();
}

function renderer() {
    const { app } = lift(['renderStructuredTemplate'], ['_groupTemplateParts', '_isEnglishText'], { i18nT: (k, f) => f });
    return (tpl) => app.renderStructuredTemplate(tpl);
}

// ── 1. The form ─────────────────────────────────────────────────────────────

test('the form flows in the page: no scroll box, no monospace, one block per line', () => {
    const render = renderer();
    const html = render('Team name: ___\nDate: ___');
    assert.ok(!/max-height|overflow-y|monospace/.test(html), 'no box of its own');
    assert.match(html, /^<div class="structured-template" lang="en"><div class="tpl-line">/);
    assert.doesNotMatch(render('Όνομα ομάδας: ___'), /lang="en"/);
    assert.equal((html.match(/<div class="tpl-line">/g) || []).length, 2);
    assert.ok(!/>\s+</.test(html.replace(/<div class="tpl-line">/g, '')), 'no whitespace between the tags');
});

test('every blank sits in a label with the words before it; every checkbox with its option', () => {
    const render = renderer();
    const html = render('Coil condition: ___\nTemperature status: [ ] Normal  [ ] Warning\n[ ] Other: ___\n___');
    assert.match(html, /<label class="tpl-field"><span class="tpl-words">Coil condition: <\/span><input type="text" class="template-field" aria-label="Coil condition" placeholder="\.\.\."><\/label>/);
    assert.match(html, /<label class="tpl-check"><input type="checkbox" class="template-checkbox" aria-label="Temperature status: Normal" data-group="\d+"><span class="tpl-words"> Normal {2}<\/span><\/label>/);
    // A checkbox followed by the words of a blank leaves them to the blank.
    assert.match(html, /<label class="tpl-check"><input type="checkbox"[^>]*><\/label><label class="tpl-field"><span class="tpl-words"> Other: <\/span><input/);
    // A blank alone on its line (the last one here, so no <br>) still gets its label element.
    assert.match(html, /<div class="tpl-line"><label class="tpl-field"><input type="text" class="template-field"[^>]*><\/label><\/div><\/div>$/);
    assert.ok(!/style=/.test(html.replace(/<hr style="[^"]*">/g, '')), 'no inline style on the controls: the stylesheet sizes them');
});

test('the report sent is the same text, character for character, for every authored template', () => {
    // The hub's answer key reconstructs each blank from this text (js/answer-key.js
    // reconstructBlanks): a changed character would put an answer in the wrong blank.
    const render = renderer();
    assert.ok(TEMPLATES.length >= 20, `only ${TEMPLATES.length} templates`);
    for (const { id, high } of TEMPLATES) {
        const tpl = high.template;
        const blanks = (tpl.match(/___+/g) || []).length;
        const boxes = (tpl.match(/\[ \]|\[X\]/g) || []).length;
        for (const fill of [() => '', (i) => 'value ' + i + ' <ok> & "q"', (i) => (i % 2 ? 'x' : '')]) {
            const values = Array.from({ length: blanks }, (_, i) => fill(i));
            const checks = Array.from({ length: boxes }, (_, i) => i % 2 === 0);
            assert.equal(flattenRendered(render(tpl), values, checks), serializeLikeApp(tpl, values, checks), id);
        }
    }
});

// Found 25 Dec 2026, in the first lesson of every HVAC class: with all it asks for filled
// in, the form of week 1's first station asked "1 blank is still empty. Send anyway?" and
// stood flagged on the teacher's live page, for the words of "[ ] Other: ___", an option
// nobody had ticked. Fails without the change.
test('the words of an option nobody ticked are not a blank the team left empty', () => {
    const line = (box, blanks) => {
        const inputs = [...(box === null ? [] : [{ type: 'checkbox', checked: box }]), ...blanks.map((value) => ({ type: 'text', value }))];
        const el = { querySelectorAll: () => inputs };
        inputs.forEach((i) => { i.getAttribute = () => ''; i.closest = (s) => (s === '.tpl-line' ? el : null); });
        return inputs;
    };
    const statsOf = (lines) => {
        const all = lines.flat();
        const tpl = { querySelectorAll: (s) => all.filter((i) => (s.startsWith('input.template-field') ? i.type === 'text' : i.type === 'checkbox')) };
        const form = { style: {}, querySelector: () => tpl };
        const { app } = lift(['_getWritingResponseStats'], ['_isUntickedOption'], { document: { getElementById: () => form } });
        app._isTeacherStory = () => false;
        const st = app._getWritingResponseStats();
        return [st.totalFields, st.filledFields, st.optionalEmpty, st.optionalBlanks.join()];
    };
    assert.deepEqual(statsOf([line(null, ['6']), line(false, [''])]), [2, 1, 1, '1'], 'not ticked, no words');
    assert.deepEqual(statsOf([line(null, ['6']), line(true, [''])]), [2, 1, 0, ''], 'ticked: the words are asked for');
    assert.deepEqual(statsOf([line(null, ['']), line(false, ['a new fan'])]), [2, 1, 0, ''], 'an empty blank of its own counts');

    const { app, ctx } = lift(['_updateFillCount']);
    const el = { textContent: '' };
    ctx.document = { getElementById: () => el };
    app._getWritingResponseStats = () => ({ mode: 'structured', totalFields: 12, filledFields: 11, optionalEmpty: 1 });
    app._updateFillCount();
    assert.equal(el.textContent, '11 of 11 blanks filled');
});

test('the blanks keep their labels: the aria-label the student hears is the one the teacher reads', () => {
    const render = renderer();
    const ak = new Function('window', 'module', read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/answer-key.js') + '\nreturn window.AnswerKey;')({}, { exports: {} });
    const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    for (const { id, high } of TEMPLATES) {
        const labels = [...render(high.template).matchAll(/<input type="text" class="template-field" aria-label="([^"]*)"/g)].map((m) => unescape(m[1]));
        assert.deepEqual(labels, Array.from(ak.blankLabels(high.template)), id);
    }
});

test('the stylesheet: 44 px blanks, a row each on a phone, 44 px checkbox lines, 24 px boxes', () => {
    const block = (sel) => {
        const at = CSS.indexOf(sel + ' {');
        assert.notEqual(at, -1, sel);
        return CSS.slice(at, CSS.indexOf('}', at));
    };
    assert.match(block('#writing-screen input.template-field'), /min-height: 44px;/);
    assert.match(block('#writing-screen input.template-field'), /font-size: 1rem;/, '16 px: a phone does not zoom in');
    assert.match(block('#writing-screen .tpl-check'), /min-height: 44px;/);
    assert.match(block('#writing-screen .tpl-check input[type="checkbox"]'), /width: 24px;\s*height: 24px;/);
    const phone = CSS.slice(CSS.indexOf('@media (max-width: 600px) {\n    /* One field per row'));
    assert.match(phone, /label\.tpl-field \{\s*display: block;/);
    assert.match(phone, /\.tpl-field input\.template-field \{\s*display: block;\s*width: 100%;/);
    assert.ok(!/\.structured-template \{[^}]*max-height/.test(CSS.slice(CSS.indexOf('The report form, every class'))), 'no height cap');
    // The Submit bar takes a second row instead of covering the count (in
    // Greek on a phone "Στείλε την αναφορά" ran over it).
    assert.match(block('#writing-screen .writing-actions'), /flex-wrap: wrap;/);
    assert.match(block('.writing-status'), /flex: 999 1 0px;/);
    // In the page at the end of the form, not fixed at the foot of the screen
    // with the form scrolling under it. Nothing is lifted over it, and no room
    // is kept for it.
    assert.doesNotMatch(block('#writing-screen .writing-actions'), /position: (fixed|sticky|absolute)|z-index|bottom:/);
    assert.match(block('#writing-screen .writing-actions'), /margin: 16px 0 0;\s*padding: 10px 0;/);
    assert.doesNotMatch(CSS, /mv-writing-up|--mv-writing-bar/);
    assert.doesNotMatch(CSS, /--marsvet-ribbon-bottom/);
    assert.doesNotMatch(APP, /_trackWritingBar|mv-writing-up/);
});

// The box of "[ ] Other: ___" (walk-in cooler, IMMEDIATE ACTIONS) stood alone on a phone, a row
// above its words: they are the blank's label, and both labels took a full row.
test('on a phone the box of "[ ] Other: ___" stands on the row of its words', () => {
    const start = CSS.indexOf('/* One field per row');
    const phone = CSS.slice(start, CSS.indexOf('\n}\n', start));
    const rule = (sel) => {
        const at = phone.indexOf('#writing-screen .writing-area ' + sel + ' {');
        assert.notEqual(at, -1, sel + ' has a phone rule');
        return { at, body: phone.slice(at, phone.indexOf('}', at)) };
    };
    const box = rule('label.tpl-check:has(+ label.tpl-field)');
    assert.match(box.body, /display: inline-flex;\s*width: auto;/);
    assert.match(rule('label.tpl-check + label.tpl-field').body, /display: inline;/);
    // Every other box keeps its full row, and the blank its full width.
    assert.match(rule('label.tpl-check').body, /display: flex;\s*width: 100%;/);
    assert.match(phone, /\.tpl-field input\.template-field \{\s*display: block;\s*width: 100%;/);

    // The rule reaches the authored forms' boxes that have no words of their own, and only those.
    const render = renderer();
    let alone = 0;
    for (const t of TEMPLATES) {
        const html = render(t.high.template);
        const bare = (html.match(/<label class="tpl-check"><input[^>]*><\/label>/g) || []).length;
        const joined = (html.match(/<label class="tpl-check"><input[^>]*><\/label><label class="tpl-field"><span class="tpl-words">/g) || []).length;
        assert.equal(bare, joined, t.id + ': no box without words');
        alone += joined;
    }
    assert.ok(alone > 0, 'the walk-in cooler form has one');
});

test('the page: the form first, then the Submit bar with its count, then "Help me write"', () => {
    const scr = INDEX.slice(INDEX.indexOf('<div id="writing-screen"'), INDEX.indexOf('<!-- Completion Screen -->'));
    const at = (s) => { const i = scr.indexOf(s); assert.notEqual(i, -1, s); return i; };
    assert.ok(at('id="writing-lang-note"') < at('<div class="writing-area">'));
    assert.ok(at('<div class="writing-area">') < at('id="writing-actions"'));
    assert.ok(at('id="writing-actions"') < at('id="writing-fill-count"') && at('id="writing-fill-count"') < at('id="submit-btn"'));
    assert.ok(at('id="submit-btn"') < at('<details id="scaffolding-section"'), 'the help after the form');
    for (const id of ['ws-toggles', 'ws-word-bank', 'sentence-starters', 'ws-example', 'scaffold-content', 'scaffolding-level-indicator']) {
        assert.ok(at('id="' + id + '"') > at('<details id="scaffolding-section"'), id + ' is in "Help me write"');
    }
    assert.match(scr, /<summary class="writing-help-summary">[^\n]*data-i18n="writing\.help\.title">Help me write<\/span>/);
    // The bar holds the count and Submit, and no report clock: nothing starts one.
    assert.doesNotMatch(APP, /WritingTaskTimer\.start\(/);
});

test('"4 of 10 blanks filled", "1 of 1 blank filled", "35 words", nothing without a form', () => {
    const { app, ctx } = lift(['_updateFillCount']);
    const el = { textContent: 'old' };
    ctx.document = { getElementById: (id) => (id === 'writing-fill-count' ? el : null) };
    ctx.i18nT = (k, f) => f;
    const run = (stats) => { app._getWritingResponseStats = () => stats; app._updateFillCount(); return el.textContent; };
    assert.equal(run({ mode: 'structured', totalFields: 10, filledFields: 4 }), '4 of 10 blanks filled');
    assert.equal(run({ mode: 'structured', totalFields: 1, filledFields: 1 }), '1 of 1 blank filled');
    assert.equal(run({ mode: 'textarea', userText: 'one two three' }), '3 words');
    assert.equal(run({ mode: 'textarea', userText: 'one' }), '1 word');
    assert.equal(run({ mode: 'none' }), '');
    // Kept up to date: input and change on the writing area, the Recorder's
    // mirrored typing, a re-render.
    assert.match(methodSource(APP, '_bindFillCount'), /area\.addEventListener\('input', update\);\s*area\.addEventListener\('change', update\);/);
    assert.match(methodSource(APP, '_applyDraftToReadOnlyForm'), /if \(changed && typeof this\._updateFillCount === 'function'\) this\._updateFillCount\(\);/);
    assert.match(methodSource(APP, 'switchScaffoldLevel'), /this\._updateFillCount\(\);\s*\}$/);
});

test('"Help me write": open on arrival in a class with a research arm, folded otherwise, kept per station', () => {
    const { app, ctx } = lift(['_setWritingHelpOnArrival', '_hasResearchArm']);
    const help = { open: false };
    ctx.document = { getElementById: (id) => (id === 'scaffolding-section' ? help : null) };
    const arm = (cond, teamCond) => {
        ctx.ConditionSystem = { getCondition: () => cond };
        ctx.TeamManager = { getTeamById: () => (teamCond ? { condition: teamCond } : {}) };
    };
    Object.assign(app, { currentScenario: { id: 'hvac-refrigeration-01' }, currentLocationIndex: 0, teamId: 'T1' });
    arm('AR_ASYMMETRIC', null);
    app._setWritingHelpOnArrival();
    assert.equal(help.open, true, 'a study class: the supports show on arrival, as before');
    help.open = false;
    app._setWritingHelpOnArrival();
    assert.equal(help.open, false, 'the same station: as the student left it');
    arm(null, 'AR_SYMMETRIC');
    app.currentLocationIndex = 1;
    app._setWritingHelpOnArrival();
    assert.equal(help.open, true, 'the team record carries the arm while ConditionSystem resolves');
    arm(null, null);
    app.currentScenario = { id: 'week0-ministry-01' };
    app._setWritingHelpOnArrival();
    assert.equal(help.open, false, 'no arm (and the demo): folded, the form first');
    // A teacher's live "Add scaffolding" opens it.
    const bump = APP.slice(APP.indexOf('    _applyScaffoldingBump(live) {'), APP.indexOf('    _applyScaffoldingBump(live) {') + 2500);
    assert.match(bump, /const help = live \? document\.getElementById\('scaffolding-section'\) : null;\s*if \(help && 'open' in help && !help\.classList\.contains\('hidden'\)\) help\.open = true;/);
});

test('«Γράψε στα αγγλικά» over an English form in the Greek app, and only there', () => {
    const { app, ctx } = lift(['_applyWriteInEnglishNote'], ['_isEnglishText']);
    const note = { textContent: '', hidden: true };
    ctx.document = { getElementById: (id) => (id === 'writing-lang-note' ? note : null) };
    const greek = { 'writing.writeInEnglish': 'Γράψε στα αγγλικά' };
    ctx.i18nT = (k, f) => (app.currentLanguage === 'el' && greek[k]) || f;
    const loc = (template) => ({ writingTask: { instruction: { en: 'Write the report' }, scaffolding: template ? { high: { template } } : {} } });
    Object.assign(app, { _revisionReadOnly: () => false, currentLocationIndex: 0 });
    const run = (lang, template) => {
        app.currentLanguage = lang;
        app.currentScenario = { locations: [loc(template)] };
        app._applyWriteInEnglishNote();
        return note.hidden ? null : note.textContent;
    };
    assert.equal(run('el', 'Team name: ___\nDate: ___'), 'Γράψε στα αγγλικά');
    assert.equal(run('el'), 'Γράψε στα αγγλικά', 'MV-X-36: an English instruction with no HIGH form');
    assert.equal(run('en', 'Team name: ___\nDate: ___'), null, 'one language on screen: nothing in English mode');
    assert.equal(run('el', 'Όνομα ομάδας: ___\nΗμερομηνία: ___'), null, 'a teacher’s Greek form');
    assert.match(I18N, /'writing\.writeInEnglish':\s+\{ en: 'Write in English',\s+el: 'Γράψε στα αγγλικά' \}/);
});

// ── 2. Before sending ───────────────────────────────────────────────────────

test('the review: no role in its title, the empty blanks asked about, a slip counted in blanks', () => {
    assert.match(I18N, /'submit-review\.eyebrow':\s+\{ en: 'Review before sending',\s+el: 'Έλεγχος πριν την αποστολή' \}/);
    assert.match(MS, /t\('submit-review\.eyebrow', 'Review before sending'\)/, 'no "Recorder ·" in the fallback either');
    assert.match(MS, /escapeHtml\(options\.title \|\| t\('submit-review\.title'/);
    assert.match(MS, /escapeHtml\(options\.submitLabel \|\| t\('submit-review\.submit'/);
    const sub = methodSource(APP, 'async _submitWritingTaskInner');
    assert.match(sub, /const askedBlanks = writingStats\.totalFields - \(writingStats\.optionalEmpty \|\| 0\);/);
    assert.match(sub, /const emptyBlanks = isSlip \? Math\.max\(0, askedBlanks - writingStats\.filledFields\) : 0;/);
    assert.match(sub, /tt\('submit-review\.empty-some', '\{n\} blanks are still empty\. Send anyway\?', \{ n: emptyBlanks \}\)/);
    assert.match(sub, /submitLabel: askEmpty \? tt\('submit-review\.send-anyway', 'Send anyway'\) : null,/);
    assert.match(sub, /const lengthRow = isSlip\s*\? \{/, 'a slip: its blanks, not "80 words"');
    for (const [k, en, el] of [['submit-review.empty-some', '{n} blanks are still empty. Send anyway?', '{n} κενά είναι ακόμα άδεια. Τη στέλνεις έτσι;'],
        ['submit-review.empty-one', '1 blank is still empty. Send anyway?', '1 κενό είναι ακόμα άδειο. Τη στέλνεις έτσι;'],
        ['submit-review.send-anyway', 'Send anyway', 'Στείλε την έτσι'],
        ['submit-review.blanks-some', 'Blanks filled: {filled} of {total}', 'Συμπληρωμένα κενά: {filled} από {total}']]) {
        const at = I18N.indexOf(`'${k}':`);
        assert.notEqual(at, -1, k);
        const entry = I18N.slice(at, I18N.indexOf('},', at));
        assert.ok(entry.includes(`en: '${en}'`) && entry.includes(`el: '${el}'`), k);
    }
    // What is sent is counted as before: the pending submission's vocabUsed
    // is still the strict match on the station's own list.
    assert.match(sub, /vocabUsed = vocab\.filter\(\(term\) => \{\s*const re = new RegExp\('\\\\b' \+ String\(term\)/);
    assert.match(sub, /const targetWords = 80;/, 'free writing keeps its recommended length');
});

test('the vocabulary count: any form of the word, two-word terms whole, and the words the scene taught', () => {
    const store = new Map();
    const { app } = lift(['_vocabularyUsed', '_sceneTermsLogged'], ['_wordStem', '_sameWordFamily'], {
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null) }
    });
    Object.assign(app, {
        currentRole: 'navigator', _getEffectiveRoles: () => ['navigator'],
        currentScenario: { id: 'week0-ministry-01', locations: [
            { content: { vocabulary: [{ term: 'calibration' }, { term: 'certified' }, { term: 'door gasket' }] } },
            { content: { vocabulary: [{ term: 'signature' }, { term: 'submit' }] } }] }
    });
    const used = (text) => Array.from(app._vocabularyUsed(text));
    assert.deepEqual(used('Four signatures; the machine was calibrated.'), ['calibration', 'signature']);
    assert.deepEqual(used('We certify it and submitted it.'), ['certified', 'submit']);
    assert.deepEqual(used('the damaged gasket'), [], 'a two-word term needs both words');
    assert.deepEqual(used('the door gaskets'), ['door gasket']);
    assert.deepEqual(used('signal'), [], 'a short prefix is not the same word');
    // The scene's Finding Builder words, as the scene viewer stores them.
    store.set('marsvet:findings:week0-ministry-01::0::navigator', JSON.stringify({ findings: {
        a: { text: 'The Bureau-Tron is jammed.', term: { en: 'jammed', el: 'μπλοκαρισμένη' } } } }));
    assert.deepEqual(used('It jams when it is alone.'), ['jammed']);
    // A list's word and the scene's word in another form count once, as the
    // list has it (the review said "Used 4 vocabulary words" over three).
    store.set('marsvet:findings:week0-ministry-01::1::navigator', JSON.stringify({ findings: {
        b: { text: 'The slip has four signatures.', term: { en: 'signatures', el: 'υπογραφές' } } } }));
    assert.deepEqual(used('Four signatures, and it jams.'), ['signature', 'jammed']);
    assert.match(SV,/term: \(m\.note && m\.note\.term\) \|\| null,/, 'the scene viewer keeps the word with the finding');
});

// ── 3. One clock ────────────────────────────────────────────────────────────

test('one clock: the lesson\'s, labelled and quiet on the writing page; the report has none', () => {
    assert.match(I18N, /'sessionTimer\.label': +\{ en: 'Lesson', +el: 'Μάθημα' \}/);
    assert.match(read('ar-app/js/session-timer.js'), /<span class="session-timer-label" data-i18n="sessionTimer\.label">\$\{label\}<\/span>/);
    const quiet = CSS.slice(CSS.indexOf('#writing-screen .session-timer-slot .session-timer-container {'));
    assert.match(quiet, /^#writing-screen \.session-timer-slot \.session-timer-container \{\s*padding: 2px 8px;\s*font-size: 0\.8rem;/);
    // No "Report time": the report is not timed, and a deadline a tab parked before is dropped
    // as the writing screen opens. The lesson clock still sends a report in
    // progress when the lesson ends.
    const show = methodSource(APP, 'showWritingTask');
    assert.doesNotMatch(show, /WritingTaskTimer\.start\(/);
    assert.match(show, /window\.WritingTaskTimer\.stop\(\);/);
    assert.doesNotMatch(APP, /_reportTimeMs|_writingTimeLimitMs/, 'no report length is worked out');
    assert.match(read('ar-app/js/session-timer.js'), /handleExpiration\(reason\) \{[\s\S]*?this\.autoSubmitWriting\(\);/);
});

// ── 4. After sending ────────────────────────────────────────────────────────

function loadCollabUI(lang = 'en') {
    const makeEl = () => ({ className: '', id: '', innerHTML: '', textContent: '', style: {}, dataset: {}, appendChild() {}, addEventListener() {} });
    const document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: makeEl,
        head: { appendChild() {} }, body: { appendChild() {} }, addEventListener() {} };
    const window = { document, app: { currentLanguage: lang }, LoginI18n: null, ConditionSystem: null, addEventListener() {} };
    const ctx = { window, document, console };
    withMV(vm.createContext(ctx));
    vm.runInContext(`${read('ar-app/js/collaboration-ui.js')}\nthis.__ui = window.CollabUI;`, ctx);
    return ctx.__ui;
}

const COUNTED = {
    score: 0.21, graded: 'answers',
    breakdown: { factualCorrect: 1, factualTotal: 3, openEarned: 1, openTotal: 7, integrationMatched: 0, integrationTotal: 4 },
    feedback: [
        { type: 'partial', role: null, element: 'checked_answers', message: 'Auto-check: 1 of 3 answers match the scene evidence. 7 more answers will be reviewed by your teacher.' },
        { type: 'recheck', role: null, blankIndex: 3, message: 'Does not match the scene: The error display on the Bureau-Tron spells it out.' },
        { type: 'partial', role: null, element: null, message: 'The open sections (explanations, recommendations) need fuller answers from the team.' },
    ],
    missingElements: [],
};
const BLANKS = [
    { label: 'The Calibration Checklist has', value: '4', status: 'correct' },
    { label: 'The Bureau-Tron 3000 error code is', value: '4.4', status: 'wrong' },
    { label: 'The empty frame on the wall is reserved for', value: '', status: 'empty' },
];

test('the result says what it measures, in a neutral colour, with each checked blank', () => {
    const html = loadCollabUI().createIntegrationFeedback(COUNTED, { blanks: BLANKS }).innerHTML;
    assert.match(html, /Report check: 1 of 3 checked answers match/);
    assert.match(html, /7 more answers go to your teacher\./);
    assert.ok(!html.includes('More Collaboration Needed'));
    assert.match(html, /class="score-circle neutral">21%</, 'a low score is neutral, not red');
    assert.match(html, /<li class="blank-right">[^]*The Calibration Checklist has[^]*matches/);
    assert.match(html, /<li class="blank-wrong">[^]*The Bureau-Tron 3000 error code is[^]*“4\.4”[^]*does not match the scene/);
    assert.match(html, /<li class="blank-empty">[^]*The empty frame on the wall is reserved for[^]*left empty/);
    // Not the expected answer, not the hint, and not the lines the headline replaces.
    assert.ok(!/teamwork|spells it out|open sections|Auto-check/.test(html));
    const el = loadCollabUI('el').createIntegrationFeedback(COUNTED, { blanks: BLANKS }).innerHTML;
    assert.match(el, /Έλεγχος αναφοράς: 1 από 3 ελεγμένες απαντήσεις ταιριάζουν/);
    assert.match(el, /Άλλες 7 απαντήσεις πηγαίνουν στον εκπαιδευτικό σου\./);
    // A result with no answer key keeps its tier line, relabelled.
    const tier = loadCollabUI().createIntegrationFeedback({ score: 0.2, feedback: [], missingElements: [] }).innerHTML;
    assert.match(tier, /Report check: few answers match/);
});

test('the blank list grades each checked blank as the score did, for every authored key', () => {
    // The CASES grader itself (cases-framework.js), as grading-answer-key.test.mjs lifts it.
    const src = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/cases-framework.js');
    const Ctor = new Function('window', 'module', src + '\nreturn module.exports;')({}, { exports: {} });
    const proto = Ctor.prototype;
    const fw = Object.create(proto);
    Object.assign(fw, { requiredInfoElements: {}, collaborationMetrics: { roleContributions: {} }, logResearchEvent() {}, _lang: () => 'en' });
    const { app, ctx } = lift(['_checkedBlanks']);
    ctx.CASES = { gradeAnswerBlank: (s, v) => proto.gradeAnswerBlank.call(fw, s, v) };
    let checked = 0;
    for (const { id, high } of TEMPLATES.filter((t) => Array.isArray(t.high.answers))) {
        const values = high.answers.map((spec, i) => {
            if (!spec) return 'open text';
            const acc = spec.accept && (spec.accept.en || [])[0];
            return i % 3 === 0 ? '' : i % 3 === 1 ? 'nothing like it' : (acc || (spec.num ? String(spec.num.value) : (spec.range ? String(spec.range.min) : 'x')));
        });
        const stats = { mode: 'structured', totalFields: values.length, filledFields: values.filter(Boolean).length, fieldValues: values,
            fieldLabels: values.map((_, i) => 'blank ' + i), userText: values.filter(Boolean).join('\n'), answers: high.answers };
        const result = fw._validateStructuredWithAnswers(0, stats);
        const blanks = Array.from(app._checkedBlanks(stats, result));
        assert.equal(blanks.length, result.breakdown.factualTotal, id);
        assert.equal(blanks.filter((b) => b.status === 'correct').length, result.breakdown.factualCorrect, id);
        checked += blanks.length;
    }
    assert.ok(checked > 100, `${checked} checked blanks`);
    assert.deepEqual(Array.from(app._checkedBlanks({ answers: [{}] }, { graded: 'keywords' })), [], 'only a report graded against its key');
});

test('in the result list no label stops at an open bracket, and a phrase its blank cuts ends in "…"', () => {
    const ak = new Function('window', 'module', read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/answer-key.js') + '\nreturn window.AnswerKey;')({}, { exports: {} });
    const { app, ctx } = lift(['_checkedBlanks']);
    ctx.CASES = { gradeAnswerBlank: () => 'empty' };
    ctx.AnswerKey = ak;
    const shown = {};
    for (const { id, high, loc } of TEMPLATES.filter((t) => Array.isArray(t.high.answers))) {
        const fieldLabels = Array.from(ak.blankLabels(high.template));
        const before = fieldLabels.slice();
        Object.assign(app, { currentScenario: { locations: [loc] }, currentLocationIndex: 0 });
        shown[id] = Array.from(app._checkedBlanks({ answers: high.answers, fieldValues: [], fieldLabels }, { graded: 'answers' }), (b) => b.label);
        assert.equal(shown[id].length, high.answers.filter(Boolean).length, id);
        for (const label of shown[id]) {
            assert.ok(label.trim(), id + ': a label with no words');
            assert.doesNotMatch(label, /[([][^)\]]*$/, id + ': ' + label);
        }
        assert.deepEqual(fieldLabels, before, id + ': the labels the report check reads are untouched');
    }
    const outdoor = shown['hvac-refrigeration-01[1]'];
    for (const label of ['Lower electricity bills…', '3. Schedule regular maintenance every…', 'The cooling coils are…', 'System pressure', 'Debris blocking airflow']) {
        assert.ok(outdoor.includes(label), label + ' in ' + outdoor.join(' / '));
    }
});

test('the result labels are the same words in the hub’s table', () => {
    const hub = read('ar-app/js/hub-i18n.js');
    for (const k of ['grading.check-count', 'grading.check-open', 'grading.check-open-one', 'grading.blanks-title',
        'grading.blank-right', 'grading.blank-wrong', 'grading.blank-empty', 'grading.header-low']) {
        const entry = (src) => { const at = src.indexOf(`'${k}':`); assert.notEqual(at, -1, k); return src.slice(at, src.indexOf('},', at)).replace(/\s+/g, ' '); };
        assert.equal(entry(hub), entry(I18N), k);
    }
});

// ── 6. The end screen ───────────────────────────────────────────────────────

function closing() {
    const msg = { textContent: '' };
    const { app, ctx } = lift(['_renderClosingLine', '_safeTeamDrafts', 'getText']);
    ctx.document = { getElementById: (id) => (id === 'completion-message' ? msg : null) };
    ctx.i18nT = (k, f) => f;
    Object.assign(app, { currentLanguage: 'en', currentScenario: { name: { en: 'The Walk-in Cooler' }, locations: [{}, {}] } });
    return (truth) => { app._renderClosingLine(truth); return msg.textContent; };
}

test('the closing line matches the result, in every class', () => {
    const line = closing();
    const d = (score) => ({ submitted: true, integrationScore: score });
    assert.equal(line({ drafts: [d(0.21), d(0.36)] }), 'You completed "The Walk-in Cooler". Report scores: Station 1: 21% · Station 2: 36%.');
    assert.equal(line({ drafts: [d(0.85), d(0.9)] }), 'Great work! You completed "The Walk-in Cooler". Report scores: Station 1: 85% · Station 2: 90%.');
    assert.equal(line({ drafts: [d(0.85), null] }), 'You completed "The Walk-in Cooler". Report scores: Station 1: 85% · Station 2: –.');
    assert.equal(line(null), 'You completed "The Walk-in Cooler".', 'no scores to read: no praise and no numbers');
    assert.ok(!/MARSVET_DEMO_SIMULATED_TEAM/.test(methodSource(APP, '_renderClosingLine')), 'not the demo only');
    assert.ok(!/comp\.greatWork/.test(APP), '"Great work, {team}!" whatever the scores is gone');
});

test('the stamp: stations, new words, and a stop on the route per station', () => {
    assert.match(I18N, /'completion\.n\.location\.other':\{ en: '\{n\} stations',/);
    assert.match(I18N, /'completion\.n\.vocab\.other': +\{ en: '\{n\} new words',/);
    const ctx = { document: {}, Math, Number, Array };
    withMV(vm.createContext(ctx));
    vm.runInContext(MS.slice(MS.indexOf('    function routeSvg('), MS.indexOf('    function showCompletionScreen(')) + '\nthis.routeSvg = routeSvg;', ctx);
    assert.equal((ctx.routeSvg(2).match(/<circle /g) || []).length, 2);
    assert.equal((ctx.routeSvg(3).match(/<circle /g) || []).length, 3);
    assert.equal((ctx.routeSvg(2).match(/<line /g) || []).length, 1);
});

// ── 7. Phase notices ────────────────────────────────────────────────────────

test('no phase notice once the station’s report is sent, from this device or a teammate’s, in every class', () => {
    const { app, ctx } = lift(['_phaseNoticeText', '_reportSentHere', '_noteTeamReportSent', '_writingSubmitKey', '_writingSubmitKeyFor', 'getText']);
    ctx.i18nT = (k, f) => f;
    let hidden = 0;
    Object.assign(app, {
        currentLanguage: 'en', currentLocationIndex: 0, _revisionReadOnly: () => false, _writingScreenIsUp: () => false,
        _hidePhaseNotice: () => { hidden++; },
        currentScenario: { id: 'hvac-refrigeration-01', phases: [{ id: 'discovery', name: { en: 'Individual Discovery' } },
            { id: 'sharing', name: { en: 'Collaborative Sharing' } }, { id: 'output', name: { en: 'Writing' } }] },
    });
    const notice = () => app._phaseNoticeText('warning', { phaseId: 'discovery', scenarioId: 'hvac-refrigeration-01', locationIndex: 0, remainingSec: 25 });
    assert.match(notice(), /^About 25 seconds left in Individual Discovery/, 'before the report');
    // A teammate's report, as the pending-submission listener brings it.
    app._noteTeamReportSent({ scenarioId: 'hvac-refrigeration-01', locationIndex: 0 }, true);
    assert.equal(notice(), '', 'sent from a teammate’s device');
    assert.equal(hidden, 1, 'a notice already up goes');
    app._noteTeamReportSent({ scenarioId: 'hvac-refrigeration-01', locationIndex: 0 }, false);
    assert.match(notice(), /^About 25 seconds/, 'taken back with Undo: the notices may come again');
    app._submittedLocations = new Set(['hvac-refrigeration-01:0']);
    assert.equal(notice(), '', 'sent from this device');
    app.currentLocationIndex = 1;
    assert.equal(app._phaseNoticeText('warning', { phaseId: 'discovery', scenarioId: 'hvac-refrigeration-01', locationIndex: 1, remainingSec: 25 }).length > 0, true,
        'the next station has its own notices');
    // Wired to the listener, guarded for harnesses that lift a handler alone.
    for (const [m, flag] of [['_onPendingSubmissionAppeared', 'true'], ['_onPendingSubmissionFinalized', 'true, true'], ['_onPendingSubmissionRemoved', 'false']]) {
        assert.match(methodSource(APP, m), new RegExp(`if \\(typeof this\\._noteTeamReportSent === 'function'\\) this\\._noteTeamReportSent\\(data, ${flag}\\);`), m);
    }
});

test('the report check after Submit has its styles however the lesson opened its scenario', () => {
    // Opened by its id (the live lesson, a reload), nothing had brought the
    // collaboration panels, and the check came as a bare list, its words run
    // together, until the page loaded again.
    const calls = [];
    const app = {
        currentRole: 'recorder', collaborationEnabled: true, responses: {}, currentLanguage: 'en',
        _isPaperStudent: () => false, _normalizeScenarioShape: (s) => s, _initCasesForScenario: () => calls.push('cases'),
        showScreen: () => calls.push('station'), renderCurrentLocation() {}, _startSessionClock() {},
    };
    const scope = {
        SCENARIOS_DATA: { hvac: { scenarios: [{ id: 'hvac-refrigeration-01', locations: [{}] }] } },
        window: { CollabUI: { init: (role) => calls.push('panels for the ' + role) } },
    };
    loadMethod(APP, 'loadScenarioById', scope).call(app, 'hvac-refrigeration-01', 0);
    assert.deepEqual(calls, ['cases', 'panels for the recorder', 'station']);
});

// A blank after nothing but a list number was called "1.", on the form, in the
// team's checked answers and in the teacher's answer key ("10. 1."). Its name is
// now the heading of the list with the number behind it, the same in both places.
// Fails against the unmodified tree: 1 of 1.
test('a blank behind a list number is named by the heading of its list', () => {
    const ctx = { console };
    ctx.window = ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['answer-match.js', 'answer-key.js']) vm.runInContext(read('ar-app/js/' + f), ctx, { filename: f });
    const render = renderer();
    const onForm = (tpl) => [...render(tpl).matchAll(/class="template-field" aria-label="([^"]*)"/g)]
        .map((m) => m[1].replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'));
    assert.deepEqual(onForm('NEXT STEPS:\n1. ___ because ___\n2. ___'), ['NEXT STEPS 1.', 'because', 'NEXT STEPS 2.']);
    for (const t of TEMPLATES) {
        const names = onForm(t.high.template);
        assert.deepEqual(names, Array.from(ctx.AnswerKey.blankLabels(t.high.template)), t.id);
        assert.deepEqual(names.filter((n) => /^\d+\.$/.test(n)), [], t.id);
    }
});

// ── The new words, in both languages ────────────────────────────────────────

test('every new student-facing text has its Greek in the student table', () => {
    for (const k of ['writing.fillCount', 'writing.fillCount.one', 'writing.wordCount', 'writing.wordCount.one', 'writing.writeInEnglish',
        'writing.help.title', 'writing.reportSent', 'sessionTimer.label', 'submit-review.blanks-all', 'submit-review.blanks-some', 'submit-review.empty-one',
        'submit-review.empty-some', 'submit-review.send-anyway', 'comp.closing', 'comp.closing.strong', 'comp.closing.plain',
        'grading.check-count', 'grading.check-open', 'grading.check-open-one', 'grading.blanks-title', 'grading.blank-right',
        'grading.blank-wrong', 'grading.blank-empty']) {
        const at = I18N.indexOf(`'${k}':`);
        assert.notEqual(at, -1, k);
        const entry = I18N.slice(at, I18N.indexOf('},', at));
        assert.match(entry, /en: '[^']+'/, k + ' English');
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ][^']*'/, k + ' Greek');
    }
});
