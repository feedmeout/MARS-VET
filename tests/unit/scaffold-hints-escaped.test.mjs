/**
 * Teacher-authored scaffolding text reaches the student writing screen escaped, and
 * the hint-usage event logs the text the student saw.
 *
 *   1. switchScaffoldLevel renders each hint into #scaffold-content via innerHTML, so it escapes
 *      `<li ...>${this.getText(h)}</li>`. Built-in hints are {en, el} objects that carry no markup, but the story wizard
 *      (hub.html #scaffold-high-hints / #scaffold-low-hints -> splitHints -> customScenarios) publishes plain strings typed
 *      by the teacher, and loadCustomScenarios overlays those into SCENARIOS_DATA for every student in the class. getText
 *      passes a string through unchanged, so unescaped the raw text would be markup.
 *
 *   2. extractChecklistFromTemplate picks heading lines out of the HIGH template (teacher-authored text, escaped in
 *      renderStructuredTemplate) and escapes them in the LOW checklist's <span>: a template line
 *      `<img src=x onerror="alert(1)">:` must not come out verbatim, and "Recipient: <head of department>" must not open
 *      a bogus tag.
 *
 *   3. `scaffold.hints.join('; ')` is handed to LA.trackHintUsage as hintContent. For every catalogue scenario the hints are
 *      objects, so they are mapped through getText first; otherwise the stored field reads "[object Object]; [object
 *      Object]". The logged content is the text the student actually saw.
 *
 * Both sinks escape at emission with the file's own escapeHTML.
 *
 * No markup subset is rendered in hints or checklist rows: the catalogue's 48 hint arrays and 24 templates contain no HTML
 * (one template has a literal "F&B", which escapes to the same glyphs), and neither authoring surface offers formatting.
 * renderStructuredTemplate's ═ -> <hr> substitution is its own and is unaffected: the checklist strips box-drawing rows
 * before escaping. Cases 3 and 7 pin what must stay.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

// ---------------------------------------------------------------------------
// Lifting. switchScaffoldLevel nests template literals inside template
// literals, so the scanner tracks quotes, comments and ${…} nesting (same
// approach as scaffolding-bump-preserves-writing.test.mjs). Neither lifted
// method contains a regex literal with quotes or braces.
// ---------------------------------------------------------------------------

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

/** Source of a class method, from its signature to its matching brace. */
function methodSource(signature) {
    const start = APP.indexOf('\n    ' + signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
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

const SRC = {
    switchScaffoldLevel: methodSource('switchScaffoldLevel(level, opts = {}) {'),
    extractChecklist: methodSource('extractChecklistFromTemplate(template) {'),
    toggleWritingSupport: methodSource('toggleWritingSupport(name) {'),
    applyWritingSupportVisibility: methodSource('_applyWritingSupportVisibility(state) {'),
};
for (const [name, src] of Object.entries(SRC)) {
    const opens = (src.match(/\{/g) || []).length;
    const closes = (src.match(/\}/g) || []).length;
    assert.equal(opens, closes, `${name} extraction is unbalanced`);
}

// The escape helper is stubbed with the same semantics as the file's own
// escapeHTML — its `/"/g` regex literal is the documented brace-matcher trap.
const escapeHTML = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function makeEl(id) {
    return {
        id, style: {}, innerHTML: '', textContent: '',
        querySelector: () => null,
        querySelectorAll: () => [],
    };
}

/** The writing screen with the REAL switchScaffoldLevel wired to fakes. */
function screen(scaffolding, { lang = 'en' } = {}) {
    const els = {};
    ['scaffolding-level-label', 'scaffolding-level-desc', 'scaffolding-level-indicator',
     'scaffold-content', 'structured-response', 'guided-freeform', 'sentence-starters',
     'checklist-items', 'team-response'].forEach((id) => { els[id] = makeEl(id); });
    els['team-response'].value = '';
    els['structured-response'].style.display = '';
    els['guided-freeform'].style.display = 'none';

    const hintLog = [];
    const document_ = { getElementById: (id) => els[id] || null };
    const window_ = {
        i18nT: (_k, d) => d,
        LA: {
            trackScaffoldingSelection() {},
            trackHintUsage(loc, type, content) { hintLog.push({ loc, type, content }); },
        },
    };
    const app = new Function('window', 'document', 'console', `return {
        ${SRC.switchScaffoldLevel},
        ${SRC.extractChecklist},
        ${SRC.toggleWritingSupport},
        ${SRC.applyWritingSupportVisibility},
        _snapshotStructuredFields() { return { fields: [], checks: [] }; },
        _restoreStructuredFields() {},
        renderStructuredTemplate(tplText) { return 'RENDERED:' + tplText; },
        escapeHTML: ${escapeHTML.toString()},
        getText(v) { return (v && typeof v === 'object') ? (v['${lang}'] || v.en || '') : String(v == null ? '' : v); },
        _isDesignatedWriter() { return true; },
        _setWritingSurfacesReadOnly() {},
        _applyDraftToReadOnlyForm() {},
        currentScaffolding: null,
        currentLocationIndex: 0,
        _lastDraftData: null,
    };`)(window_, document_, { warn() {}, log() {} });
    app.currentScaffolding = scaffolding;
    return { app, els, hintLog };
}

const HOSTILE = '<img src=x onerror="alert(1)">';

// ---------------------------------------------------------------------------
// The hints sink.
// ---------------------------------------------------------------------------

test('case 1: a wizard-published string hint is escaped in #scaffold-content', () => {
    const s = screen({ low: { hints: [HOSTILE, 'Check completeness'] } });
    s.app.switchScaffoldLevel('low');
    const html = s.els['scaffold-content'].innerHTML;
    assert.ok(!html.includes('<img'), 'the teacher\'s markup reached innerHTML as a tag');
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'), 'it renders as text instead');
    assert.ok(html.includes('<li style="margin-bottom: 6px;">Check completeness</li>'),
        'a plain hint still renders as before');
});

test('case 2: the HIGH level uses the same escaped render', () => {
    const s = screen({ high: { hints: [HOSTILE], template: 'A: ___' } });
    s.app.switchScaffoldLevel('high');
    const html = s.els['scaffold-content'].innerHTML;
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('&lt;img'));
});

test('case 3: a built-in {en, el} hint still renders in the student\'s language', () => {
    const hint = { en: 'Check the temperature reading', el: 'Ελέγξτε την ένδειξη θερμοκρασίας' };
    const s = screen({ low: { hints: [hint] } }, { lang: 'el' });
    s.app.switchScaffoldLevel('low');
    assert.ok(s.els['scaffold-content'].innerHTML.includes('Ελέγξτε την ένδειξη θερμοκρασίας'));
});

// ---------------------------------------------------------------------------
// The hint_usage event.
// ---------------------------------------------------------------------------

test('case 4: hint_usage logs the rendered text, not "[object Object]"', () => {
    const hints = [
        { en: 'Check the temperature reading', el: 'Ελέγξτε' },
        { en: 'Use correct technical terms', el: 'Όροι' },
    ];
    const s = screen({ low: { hints } });
    s.app.switchScaffoldLevel('low');
    // A render is not a hint use; the student opening the hints is.
    // (Updated when hints_used came to count requests only: the render logged
    // the event here, and the content check moved to the student's request.)
    assert.equal(s.hintLog.length, 0, 'no scaffold_hint event for a render');
    s.app._writingSupports = { allowed: { hints: true }, shown: { hints: false }, hints };
    s.app.toggleWritingSupport('hints');
    assert.equal(s.hintLog.length, 1, 'one scaffold_hint event per request');
    assert.equal(s.hintLog[0].type, 'scaffold_hint');
    assert.equal(s.hintLog[0].content, 'Check the temperature reading; Use correct technical terms');
    assert.ok(!s.hintLog[0].content.includes('[object Object]'));
});

// ---------------------------------------------------------------------------
// The checklist sink.
// ---------------------------------------------------------------------------

test('case 5: a hostile heading line in the HIGH template is escaped in the LOW checklist', () => {
    const s = screen({
        high: { hints: [], template: `${HOSTILE}:\nSTATUS WE FOUND:\nCondition: ___` },
        low: { hints: ['low hint'] },
    });
    s.app.switchScaffoldLevel('low');
    const html = s.els['checklist-items'].innerHTML;
    assert.ok(!html.includes('<img'), 'the template line reached #checklist-items as a tag');
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;'));
    assert.ok(html.includes('<span>STATUS WE FOUND</span>'), 'ordinary headings are unchanged');
});

test('case 6: the documented example — an angle-bracket placeholder — no longer opens a tag', () => {
    const s = screen({
        high: { hints: [], template: 'Recipient: <head of department>\nDate: ___' },
        low: { hints: [] },
    });
    s.app.switchScaffoldLevel('low');
    const html = s.els['checklist-items'].innerHTML;
    assert.ok(html.includes('<span>Recipient &lt;head of department&gt;</span>'));
    assert.ok(!html.includes('<head of department>'));
});

test('case 7: the checkbox tracking hook survives the escaping', () => {
    const s = screen({
        high: { hints: [], template: 'STATUS WE FOUND:\nCondition of rooms:\nAction taken:' },
        low: { hints: [] },
    });
    s.app.switchScaffoldLevel('low');
    const html = s.els['checklist-items'].innerHTML;
    assert.match(html, /data-index="0" data-on-change="window\.app\.trackChecklistItem\(Number\(this\.dataset\.index\), this\.checked\)"/);
    assert.match(html, /data-index="2" data-on-change="window\.app\.trackChecklistItem\(Number\(this\.dataset\.index\), this\.checked\)"/);
});

test('case 8: both sinks escape at emission in the source itself', () => {
    assert.ok(SRC.switchScaffoldLevel.includes('${this.escapeHTML(this.getText(h))}'),
        'the hint <li> must escape the resolved text');
    assert.ok(SRC.extractChecklist.includes("${this.escapeHTML(s.replace(/[:\\-═─│]/g, '').trim())}"),
        'the checklist <span> must escape the section text');
    // The hint_usage content is the rendered text, logged where the student
    // asks for the hints. (Moved from the render, which logs nothing now.)
    assert.ok(SRC.toggleWritingSupport.includes("state.hints.map(h => this.getText(h)).join('; ')"),
        'the hint_usage content must be the rendered text');
    assert.ok(!SRC.switchScaffoldLevel.includes('trackHintUsage'), 'the render logs no hint use');
});
