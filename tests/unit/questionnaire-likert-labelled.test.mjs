/**
 * The research instrument's Likert grid announced bare numbers.
 *
 * Each item was rendered as three unrelated blocks:
 *
 *     <div class="item-text">I feel anxious speaking English…</div>
 *     <div class="scale">
 *       <label><input type="radio" name="sflcas_1" value="1">1</label>  … ×5
 *     </div>
 *     <div class="scale-ends"><span>Strongly disagree</span><span>Strongly agree</span></div>
 *
 * No <fieldset>, no <legend>, no role="radiogroup", no aria-* anywhere in the
 * file. So each radio's accessible name was the numeral and nothing else: a
 * screen-reader student heard "radio button, 1" … "radio button, 5" with no
 * idea which question they belonged to, or which end meant "strongly
 * disagree". The question text and the endpoint words were both on screen and
 * both unreachable — no control pointed at either.
 *
 * That is not a cosmetic gap. The page IS the study's psychometric
 * instrument (S-FLCAS, WTC, cognitive load, manipulation checks). A student
 * who cannot tell which way the scale runs produces rows that look like data.
 *
 * The demographic fields and the class/name/wave inputs had the same defect
 * in its simpler form — a <label> with no `for` and no wrapping.
 *
 * The renderer is lifted out of the page and RUN here, over the page's own
 * SECTIONS/SCALES/DEMOGRAPHICS constants, so the assertions are made
 * against the markup a student actually gets rather than against the source
 * that produces it.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'research-questionnaire.html'), 'utf8');

/**
 * Slice a top-level declaration by matching its brackets, skipping strings
 * and comments. Handles both `const X = {` and `const X = [`.
 */
function extractDecl(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.search.call(src, /[{[]/) === -1 ? -1 : (() => {
        const braceAt = src.indexOf('{', start);
        const brackAt = src.indexOf('[', start);
        return (brackAt !== -1 && brackAt < braceAt) ? brackAt : braceAt;
    })();
    assert.notEqual(open, -1);
    const openCh = src[open], closeCh = openCh === '{' ? '}' : ']';
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
        if (c === openCh) depth++;
        else if (c === closeCh) { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} brackets did not balance`);
    return src.slice(start, i + 1) + ';';
}

function extractFunction(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** Render one wave in one language and hand back the HTML a student gets. */
function render(wave = 'T1', lang = 'en') {
    const host = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
    // renderForm() now stashes the student's answers before it replaces
    // the host and restores them afterwards, so it walks the rendered
    // fieldsets. Nothing is rendered when the harness calls it, so the walk
    // finds nothing; the stub just has to exist.
    const noFieldsets = () => [];
    const submitCard = { style: { display: '' } };
    const ctx = {
        console: { log() {}, warn() {} },
        lang,
        document: {
            getElementById: (id) => {
                if (id === 'form-host') return host;
                if (id === 'submit-btn') return { parentElement: submitCard };
                if (id === 'timepoint') return { value: wave };
                return null;
            },
            querySelectorAll: noFieldsets,
        },
        // Supplied, not under test: the lock has its own coverage in
        // questionnaire-save-status.test.mjs.
        waveLocked: () => false,
        currentWave: () => wave,
        Number, String, Object, Array, JSON, Math,
    };
    vm.createContext(ctx);
    vm.runInContext(extractDecl(SRC, 'const SCALES = {'), ctx);
    vm.runInContext(extractDecl(SRC, 'const SECTIONS = ['), ctx);
    vm.runInContext(extractDecl(SRC, 'const DEMOGRAPHICS = {'), ctx);
    vm.runInContext(extractFunction(SRC, 'function attr(s)'), ctx);
    // renderForm's two new bookends. Lifted rather than stubbed so the
    // harness keeps running the real function unmodified.
    vm.runInContext('const answerStash = Object.create(null);', ctx);
    // renderForm also reads `doneShowing`: once the thank-you card is
    // up it owns the screen, and a language toggle must not paint a
    // greyed-out submit button back over it. False here is the pre-submit
    // state every case below is about.
    vm.runInContext('let doneShowing = false;', ctx);
    vm.runInContext(extractFunction(SRC, 'function stashAnswers()'), ctx);
    vm.runInContext(extractFunction(SRC, 'function restoreAnswers()'), ctx);
    vm.runInContext(extractFunction(SRC, 'function renderForm()'), ctx);
    ctx.renderForm();
    assert.ok(host.innerHTML.length > 500, 'the form rendered nothing');
    return host.innerHTML;
}

/** Every `<fieldset …>` opening tag in the rendered markup. */
const fieldsets = (html) => [...html.matchAll(/<fieldset[^>]*>/g)].map((m) => m[0]);
/** Every `<input type="radio" …>` tag. */
const radios = (html) => [...html.matchAll(/<input type="radio"[^>]*>/g)].map((m) => m[0]);
const attrOf = (tag, name) => (tag.match(new RegExp(`${name}="([^"]*)"`)) || [])[1];

// Rendered lazily and memoised: doing it at module scope meant that a
// regression which stops the renderer loading at all — a missing helper, say
// — failed the whole FILE with one opaque line, instead of failing the cases
// that describe what was lost.
const _cache = new Map();
function rendered(wave, lang) {
    const key = wave + '/' + lang;
    if (!_cache.has(key)) _cache.set(key, render(wave, lang));
    return _cache.get(key);
}

// ---------------------------------------------------------------------------
// The radiogroup.
// ---------------------------------------------------------------------------

test('every Likert item is a real radiogroup', () => {
    // The finding: a grep of the whole file used to return zero <fieldset>.
    const groups = fieldsets(rendered('T1','en'));
    assert.ok(groups.length >= 10, `only ${groups.length} groups rendered`);
    // One group per item, and each still carries the code the collector and
    // the missing-answer highlighter look up.
    for (const tag of groups) {
        assert.match(tag, /class="item"/);
        assert.ok(attrOf(tag, 'data-code'), `no data-code on ${tag}`);
    }
});

test('the question text is the group\'s accessible name', () => {
    // <legend> is what makes a fieldset announce its question before each
    // option. As a <div class="item-text"> it named nothing.
    const legends = [...rendered('T1','en').matchAll(/<legend class="item-text">([^<]+)<\/legend>/g)]
        .map((m) => m[1]);
    assert.equal(legends.length, fieldsets(rendered('T1','en')).length,
        'every group needs exactly one legend');
    for (const text of legends) {
        assert.ok(text.trim().length > 10, `"${text}" is not a question`);
    }
    assert.ok(!/<div class="item-text">/.test(rendered('T1','en')),
        'the question must not go back to being a floating div');
});

test('the numbers carry the meaning of the two ends', () => {
    // "radio button, 1" told a student nothing about which way the scale ran.
    const named = radios(rendered('T1','en')).map((r) => attrOf(r, 'aria-label'));
    assert.ok(named.every(Boolean), 'every radio needs an accessible name');

    const ends = named.filter((n) => n.includes(' — '));
    assert.ok(ends.length >= 2, 'the endpoints must be named');
    assert.ok(ends.some((n) => /^1 — /.test(n)), 'the low end: ' + ends.join(' | '));
    assert.ok(ends.some((n) => /Strongly agree|agree/i.test(n)), 'the high end');
});

test('only the ENDS are named — the middle is not given invented meaning', () => {
    // A scale's midpoints have no authored wording. Labelling them "2 of 5"
    // or "slightly disagree" would put words into the instrument.
    const first = fieldsets(rendered('T1','en'))[0];
    const group = rendered('T1','en').slice(rendered('T1','en').indexOf(first), rendered('T1','en').indexOf('</fieldset>', rendered('T1','en').indexOf(first)));
    const names = radios(group).map((r) => attrOf(r, 'aria-label'));
    assert.ok(names.length >= 5, names.join(' | '));
    assert.match(names[0], / — .+/, 'first is named');
    assert.match(names[names.length - 1], / — .+/, 'last is named');
    for (const middle of names.slice(1, -1)) {
        assert.match(middle, /^\d+$/, `"${middle}" invents a label for a midpoint`);
    }
});

test('the scale key and the section stem describe the group', () => {
    // Both were visible text that no control pointed at.
    const tag = fieldsets(rendered('T2','en')).find((t) => /aria-describedby/.test(t));
    assert.ok(tag, 'no group is described by anything');
    for (const id of attrOf(tag, 'aria-describedby').split(/\s+/)) {
        assert.ok(new RegExp(`id="${id}"`).test(rendered('T2','en')), `describedby points at missing #${id}`);
    }
});

test('a section WITHOUT a stem does not point at an element that is absent', () => {
    // aria-describedby naming a missing id is worse than naming nothing:
    // some screen readers drop the whole description.
    for (const doc of [rendered('T1', 'en'), rendered('T2', 'en')]) {
        for (const tag of fieldsets(doc)) {
            const ids = (attrOf(tag, 'aria-describedby') || '').split(/\s+/).filter(Boolean);
            assert.ok(ids.length > 0, 'every group should be described by something');
            for (const id of ids) {
                assert.ok(new RegExp(`id="${id}"`).test(doc), `dangling ${id}`);
            }
        }
    }
});

test('the visible ends row is not read out a second time', () => {
    // It now duplicates what the first and last radios announce, and it is
    // still free-floating — so it is hidden from the accessibility tree
    // rather than left to be read as a stray pair of words.
    assert.match(rendered('T1','en'), /<div class="scale-ends" aria-hidden="true">/);
    assert.ok(!/<div class="scale-ends">/.test(rendered('T1','en')));
});

// ---------------------------------------------------------------------------
// The plain fields.
// ---------------------------------------------------------------------------

test('every demographic field\'s label names its control', () => {
    const labels = [...rendered('T1','en').matchAll(/<label for="([^"]+)">/g)].map((m) => m[1]);
    assert.ok(labels.length >= 5, `only ${labels.length} associated labels`);
    for (const id of labels) {
        assert.ok(new RegExp(`id="${id}"`).test(rendered('T1','en')), `label points at missing #${id}`);
    }
    // Every OTHER rendered label must be associated too — but wrapping the
    // control is a valid association, and that is what the scale's
    // `<label><input type="radio">N</label>` does. So the rule is: a label
    // either names a control by id, or contains one.
    for (const m of rendered('T1','en').matchAll(/<label(?: [^>]*)?>/g)) {
        const tag = m[0];
        if (/ for="/.test(tag)) continue;
        const after = rendered('T1','en').slice(m.index + tag.length, m.index + tag.length + 40);
        assert.match(after, /^\s*<input/,
            `${tag} neither names a control nor wraps one`);
    }
});

test('the class, name and wave fields are associated too', () => {
    // Static markup rather than rendered, but the same defect and the same
    // student — the three fields are the first controls on the page.
    for (const id of ['timepoint', 'class-name', 'student-name']) {
        assert.match(SRC, new RegExp(`<label for="${id}"`), id + ' has no label');
        assert.match(SRC, new RegExp(`id="${id}"`), id + ' must exist');
    }
});

// ---------------------------------------------------------------------------
// Nothing else moved.
// ---------------------------------------------------------------------------

test('the radios still answer to the collector', () => {
    // collect() reads `input[name=<code>]:checked` and markMissing() reads
    // `.item[data-code=<code>]`. An a11y rewrite that renamed either would
    // silently stop recording answers.
    assert.match(rendered('T1','en'), /<input type="radio" name="sflcas_1" value="1"/);
    assert.match(rendered('T1','en'), /data-code="sflcas_1"/);
    const collect = extractFunction(SRC, 'function collect()');
    assert.match(collect, /input\[name="' \+ it\.code \+ '"\]:checked/);
    assert.match(SRC, /\.item\[data-code="' \+ code \+ '"\]/);
});

test('values are still 1..n in order', () => {
    // The stored value IS the datum. Reordering or reindexing while adding
    // labels would corrupt every row on the page.
    const first = fieldsets(rendered('T1','en'))[0];
    const group = rendered('T1','en').slice(rendered('T1','en').indexOf(first), rendered('T1','en').indexOf('</fieldset>', rendered('T1','en').indexOf(first)));
    const values = radios(group).map((r) => attrOf(r, 'value'));
    assert.equal(values.join(','), values.map((_, i) => String(i + 1)).join(','));
});

test('the Greek build is labelled in Greek', () => {
    // An English aria-label over a Greek question would be worse than none:
    // the student hears two languages and trusts neither.
    const named = radios(rendered('T1','el')).map((r) => attrOf(r, 'aria-label')).filter((n) => n.includes(' — '));
    assert.ok(named.length >= 2);
    assert.ok(named.some((n) => /[Ͱ-Ͽ]/.test(n)), 'endpoints: ' + named.join(' | '));
    const legends = [...rendered('T1','el').matchAll(/<legend class="item-text">([^<]+)<\/legend>/g)].map((m) => m[1]);
    assert.ok(legends.some((t) => /[Ͱ-Ͽ]/.test(t)), 'questions must be Greek too');
});

test('attribute values are escaped', () => {
    // The endpoints are authored constants today, so a missing escape is not
    // a live injection risk — but they are translated prose, and one apostrophe in
    // an unescaped aria-label truncates the attribute and takes the
    // accessible name with it, invisibly to everyone but the student who
    // needs it.
    const ctx = vm.createContext({ String, Object });
    vm.runInContext(extractFunction(SRC, 'function attr(s)'), ctx);
    assert.equal(ctx.attr(`don't "stop"`), 'don&#39;t &quot;stop&quot;');
    assert.equal(ctx.attr(null), '');
    assert.match(SRC, /aria-label="' \+ attr\(name\) \+ '"/);
});

test('the fieldset\'s browser chrome is cleared', () => {
    // <fieldset> brings a groove border, an indent and a min-content width.
    // Left alone, every question on the instrument would grow a box it never
    // had, and .scale — a flex row — would stop shrinking on a phone.
    const css = SRC.slice(SRC.indexOf('<style>'), SRC.indexOf('</style>'));
    const rule = /\.item \{([^}]*)\}/.exec(css);
    assert.ok(rule, '.item rule must exist');
    assert.match(rule[1], /border:\s*0/);
    assert.match(rule[1], /margin:\s*0/);
    assert.match(rule[1], /min-width:\s*0/);
    const legend = /\.item-text \{([^}]*)\}/.exec(css);
    assert.match(legend[1], /display:\s*block/);
});
