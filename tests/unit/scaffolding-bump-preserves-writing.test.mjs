/**
 * The teacher's "Add scaffolding" intervention destroyed the
 * team's in-progress writing, in two different ways, and on one scenario left
 * them with nowhere to write at all.
 *
 * _applyScaffoldingBump() re-renders the writing screen live:
 *
 *     try { this.switchScaffoldLevel('high'); } catch (_) {}
 *
 * Part one — LOW → HIGH. switchScaffoldLevel('high') does
 *
 *     structuredResponse.style.display = 'block';
 *     guidedFreeform.style.display = 'none';
 *
 * and #team-response, the textarea the Recorder has been writing in, lives
 * inside #guided-freeform. Their paragraphs were still in the DOM but
 * collectWritingResponse() picks its source by which surface is VISIBLE:
 *
 *     const isStructured = structured && structured.style.display !== 'none';
 *     if (isStructured) { ... return this._serializeStructuredTemplate(tpl); }
 *
 * So from the moment the teacher clicked, the team's response WAS the blank
 * template. That is what got graded, what got broadcast as the team draft, and
 * what _finalizeTeamDraft() then skipped as empty — leaving every teammate
 * looking at "Not completed" for work that had already been written.
 *
 * Part two — HIGH → HIGH. A week 1-3 team is on HIGH by default, so the
 * usual bump does not change level at all. It still re-rendered:
 *
 *     structuredResponse.innerHTML = this.renderStructuredTemplate(...)
 *
 * which rebuilt every input, so every blank the Recorder had filled came back
 * empty. HIGH → HIGH is the common case, not the exotic one.
 *
 * The `if (!scaffold)` early return fired BEFORE the block that reveals
 * a writing surface. hvac-refrigeration-05 and -06 ship lowScaffolding only,
 * so a bumped team on those scenarios got an error string and, because
 * #guided-freeform defaults to display:none, no writable input whatsoever.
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

// Code only — the fix quotes the old render in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// Lifting the real methods.
//
// switchScaffoldLevel is full of template literals that themselves contain
// template literals ( `${scaffold.hints.map(h => `<li>...`)}` ), so a naive
// "scan to the next backtick" brace matcher ends the outer literal early and
// then counts braces inside HTML. The scanner below tracks quotes, comments
// and ${…} interpolation nesting properly.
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
    i++;                                    // past the opening backtick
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

/** Source text of a class method, from its signature to its matching brace. */
function methodSource(signature) {
    const start = APP.indexOf('\n    ' + signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    // Anchor on the signature's OWN trailing brace. Searching for the first
    // '{' after the signature start lands inside `opts = {}` for a method with
    // a destructured default, and the matcher then closes on that empty
    // object — a two-token "method body" that silently passes every
    // pattern-free assertion.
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
    snapshot: methodSource('_snapshotStructuredFields(structuredEl) {'),
    restore: methodSource('_restoreStructuredFields(snapshot, structuredEl) {'),
    collect: methodSource('collectWritingResponse() {'),
};

// The extraction must not have truncated the method mid-way. Brace balance is
// the real check — a character-count floor once rejected a correct five-line
// helper, so count structure instead.
for (const [name, src] of Object.entries(SRC)) {
    const opens = (src.match(/\{/g) || []).length;
    const closes = (src.match(/\}/g) || []).length;
    assert.equal(opens, closes, `${name} extraction is unbalanced`);
}
assert.ok(SRC.switchScaffoldLevel.includes('renderStructuredTemplate'),
    'the structured branch must be inside the extraction');
assert.ok(SRC.switchScaffoldLevel.includes('extractChecklistFromTemplate'),
    'and so must the freeform branch');

// ---------------------------------------------------------------------------
// A fake DOM just real enough for the structured and freeform branches.
// ---------------------------------------------------------------------------

function makeEl(id) {
    const el = {
        id,
        style: {},
        _html: '',
        _inputs: [],
        classList: { contains: () => false, add() {}, remove() {} },
        querySelector: (sel) => (sel === '.structured-template' && el._inputs.length ? el : null),
        querySelectorAll: (sel) => {
            if (sel === 'input.template-field') return el._inputs.filter(i => i.className === 'template-field');
            if (sel === 'input[type="checkbox"]') return el._inputs.filter(i => i.type === 'checkbox');
            return [];
        },
    };
    Object.defineProperty(el, 'innerHTML', {
        get() { return el._html; },
        set(v) {
            el._html = String(v);
            if (el._rebuildOnWrite) el._rebuildOnWrite(el._html);
        },
    });
    return el;
}

const field = (value = '') => ({ className: 'template-field', type: 'text', value, readOnly: false });
const check = (checked = false) => ({ type: 'checkbox', checked, disabled: false });

/**
 * Build the writing screen and run the REAL switchScaffoldLevel against it.
 *
 * `surface` is what is on screen when the call happens: 'freeform' (LOW) or
 * 'structured' (HIGH).
 */
function screen({
    surface = 'freeform',
    scaffolding = { high: { hints: ['high hint'], template: 'A: ___\nB: ___' }, low: { hints: ['low hint'] } },
    textareaValue = '',
    fields = [],
    checks = [],
    templateShape = { fields: 2, checks: 1 },
    isWriter = true,
} = {}) {
    const els = {
        'scaffolding-level-label': makeEl('scaffolding-level-label'),
        'scaffolding-level-desc': makeEl('scaffolding-level-desc'),
        'scaffolding-level-indicator': makeEl('scaffolding-level-indicator'),
        'scaffold-content': makeEl('scaffold-content'),
        'structured-response': makeEl('structured-response'),
        'guided-freeform': makeEl('guided-freeform'),
        'sentence-starters': makeEl('sentence-starters'),
        'checklist-items': makeEl('checklist-items'),
        'team-response': makeEl('team-response'),
    };
    els['team-response'].value = textareaValue;

    // Writing an innerHTML into #structured-response destroys and rebuilds
    // every input — the mechanism behind the HIGH → HIGH half.
    els['structured-response']._rebuildOnWrite = () => {
        els['structured-response']._inputs = [
            ...Array.from({ length: templateShape.fields }, () => field('')),
            ...Array.from({ length: templateShape.checks }, () => check(false)),
        ];
    };

    if (surface === 'initial') {
        // Exactly what index.html ships before any render: #structured-response
        // carries no inline display and #guided-freeform is display:none:
        // the state a first render lands in, and the one stranded.
        els['structured-response'].style.display = '';
        els['guided-freeform'].style.display = 'none';
    } else if (surface === 'structured') {
        els['structured-response'].style.display = 'block';
        els['guided-freeform'].style.display = 'none';
        els['structured-response']._inputs = [
            ...fields.map(v => field(v)),
            ...checks.map(v => check(v)),
        ];
    } else {
        els['structured-response'].style.display = 'none';
        els['guided-freeform'].style.display = 'block';
    }

    const document_ = { getElementById: (id) => els[id] || null };
    const window_ = {
        i18nT: (_k, d) => d,
        LA: { trackScaffoldingSelection() {}, trackHintUsage() {} },
    };

    const app = new Function('window', 'document', 'console', `return {
        ${SRC.switchScaffoldLevel},
        ${SRC.snapshot},
        ${SRC.restore},
        ${SRC.collect},
        _serializeStructuredTemplate(tpl) {
            return tpl.querySelectorAll('input.template-field')
                .map(i => i.value || '___').join(' | ');
        },
        renderStructuredTemplate(tplText) { return 'RENDERED:' + tplText; },
        extractChecklistFromTemplate() { return '<li>check</li>'; },
        escapeHTML(s) { return s; },
        getText(v) { return String(v); },
        _isDesignatedWriter() { return ${isWriter ? 'true' : 'false'}; },
        _setWritingSurfacesReadOnly() { this._lockedReadOnly = true; },
        _applyDraftToReadOnlyForm() { this._mirrored = true; },
        currentScaffolding: null,
        currentLocationIndex: 0,
        _lastDraftData: null,
    };`)(window_, document_, { warn() {}, log() {} });

    app.currentScaffolding = scaffolding;

    return {
        app,
        els,
        run: (level, opts) => (opts === undefined
            ? app.switchScaffoldLevel(level)
            : app.switchScaffoldLevel(level, opts)),
        state: () => ({
            structuredVisible: els['structured-response'].style.display !== 'none',
            freeformVisible: els['guided-freeform'].style.display !== 'none',
            textarea: els['team-response'].value,
            fields: els['structured-response']._inputs
                .filter(i => i.className === 'template-field').map(i => i.value),
            checks: els['structured-response']._inputs
                .filter(i => i.type === 'checkbox').map(i => i.checked),
            hints: els['scaffold-content'].innerHTML,
        }),
        collect: () => app.collectWritingResponse(),
    };
}

const PARAGRAPH = 'Ο συμπιεστής σταμάτησε στις 14:10 και η πίεση έπεσε απότομα.';

// ---------------------------------------------------------------------------
// Part one — LOW → HIGH.
// ---------------------------------------------------------------------------

test('a bump no longer swaps the surface out from under a writing team', () => {
    // The finding.
    const s = screen({ surface: 'freeform', textareaValue: PARAGRAPH });
    s.run('high', { preserveWork: true });
    const st = s.state();
    assert.equal(st.freeformVisible, true, 'the team keeps writing where they were');
    assert.equal(st.structuredVisible, false);
    assert.equal(st.textarea, PARAGRAPH, 'and their text is untouched');
});

test('the OLD render hid the textarea holding their work — demonstrated', () => {
    // What shipped: no opts, so the level's default surface always won.
    const s = screen({ surface: 'freeform', textareaValue: PARAGRAPH });
    s.run('high');
    const st = s.state();
    assert.equal(st.structuredVisible, true);
    assert.equal(st.freeformVisible, false, 'the paragraph was still there, just invisible');
});

test('and the submission then WAS the blank template — demonstrated', () => {
    // collectWritingResponse picks by visibility, so the blank template got graded,
    // broadcast as the team draft, and skipped as empty by _finalizeTeamDraft.
    const s = screen({ surface: 'freeform', textareaValue: PARAGRAPH });
    s.run('high');
    const collected = s.collect();
    assert.ok(!collected.includes('συμπιεστής'), 'the team\'s writing is gone from the response');
    assert.equal(collected, '___ | ___', 'an empty template is what would have been submitted');
});

test('after the fix the submission is still the team\'s own writing', () => {
    const s = screen({ surface: 'freeform', textareaValue: PARAGRAPH });
    s.run('high', { preserveWork: true });
    assert.equal(s.collect(), PARAGRAPH);
});

test('the HIGH hints DO arrive — the support the teacher asked for', () => {
    // Keeping the surface must not quietly cancel the intervention. The hints
    // are the actual added support; only the writing surface is left alone.
    const s = screen({ surface: 'freeform', textareaValue: PARAGRAPH });
    s.run('high', { preserveWork: true });
    assert.match(s.state().hints, /high hint/);
    assert.ok(!/low hint/.test(s.state().hints), 'and the LOW hints are replaced');
});

test('free prose is NOT guessed into named template blanks', () => {
    // The rejected alternative. Which sentence belongs in "Compressor status:"
    // is a guess, and a wrong guess reads as the team's own answer on a graded
    // submission. The text stays whole, in the field the team wrote it in.
    const s = screen({ surface: 'freeform', textareaValue: PARAGRAPH });
    s.run('high', { preserveWork: true });
    assert.deepEqual(s.state().fields, [], 'no template was populated from prose');
    assert.equal(s.state().textarea, PARAGRAPH);
});

// ---------------------------------------------------------------------------
// Part two — HIGH → HIGH, the common case.
// ---------------------------------------------------------------------------

test('filled template blanks survive the re-render', () => {
    const s = screen({ surface: 'structured', fields: ['R-134a', '4.2 bar'], checks: [true] });
    s.run('high', { preserveWork: true });
    const st = s.state();
    assert.equal(st.structuredVisible, true, 'still on the structured surface');
    assert.deepEqual(st.fields, ['R-134a', '4.2 bar']);
    assert.deepEqual(st.checks, [true], 'and the checkbox the team ticked');
});

test('the OLD re-render emptied every blank — demonstrated', () => {
    // A week 1-3 team is already on HIGH, so the bump does not change level.
    // It still rebuilt innerHTML, and that is all it takes.
    const s = screen({ surface: 'structured', fields: ['R-134a', '4.2 bar'], checks: [true] });
    s.run('high');
    assert.deepEqual(s.state().fields, ['', ''], 'the Recorder\'s answers, gone');
    assert.deepEqual(s.state().checks, [false]);
});

test('the re-rendered response is the team\'s, not a blank form', () => {
    const s = screen({ surface: 'structured', fields: ['R-134a', '4.2 bar'], checks: [true] });
    s.run('high', { preserveWork: true });
    assert.equal(s.collect(), 'R-134a | 4.2 bar');
});

test('a template whose shape changed is not restored by index', () => {
    // Putting answer 1 into blank 3 reads as the team's own mistake on a
    // graded submission. The same guard _rehydrateStructuredFromText uses.
    const s = screen({
        surface: 'structured',
        fields: ['R-134a', '4.2 bar'],
        checks: [true],
        templateShape: { fields: 4, checks: 2 },
    });
    s.run('high', { preserveWork: true });
    assert.deepEqual(s.state().fields, ['', '', '', ''], 'skipped, not misaligned');
});

test('only non-empty values are restored', () => {
    // A re-render that legitimately produces different defaults must not be
    // overwritten with blanks from the snapshot.
    const s = screen({ surface: 'structured', fields: ['R-134a', ''], checks: [false] });
    s.run('high', { preserveWork: true });
    assert.deepEqual(s.state().fields, ['R-134a', '']);
    assert.deepEqual(s.state().checks, [false]);
});

// ---------------------------------------------------------------------------
// The behaviour that must NOT change.
// ---------------------------------------------------------------------------

test('an empty surface still swaps to HIGH', () => {
    // With nothing to lose, the bump does exactly what it always did.
    const s = screen({ surface: 'freeform', textareaValue: '' });
    s.run('high', { preserveWork: true });
    assert.equal(s.state().structuredVisible, true);
    assert.equal(s.state().freeformVisible, false);
});

test('whitespace is not work', () => {
    const s = screen({ surface: 'freeform', textareaValue: '   \n\n  ' });
    s.run('high', { preserveWork: true });
    assert.equal(s.state().structuredVisible, true);
});

test('an untouched template is not work either', () => {
    const s = screen({ surface: 'structured', fields: ['', ''], checks: [false] });
    s.run('high', { preserveWork: true });
    assert.equal(s.state().structuredVisible, true, 'a plain re-render, as before');
});

test('the NORMAL load path is unchanged — the trap this fix had to avoid', () => {
    // showWritingTask calls loadScaffolding() BEFORE it clears the textarea, so
    // on a fresh location the textarea still holds the PREVIOUS location's
    // draft when switchScaffoldLevel runs. Preserving unconditionally would
    // have stranded every week 1-3 location in freeform mode.
    const s = screen({ surface: 'freeform', textareaValue: 'previous location draft' });
    s.run('high');
    assert.equal(s.state().structuredVisible, true, 'HIGH weeks still get the template');
    assert.equal(s.state().freeformVisible, false);
});

test('loadScaffolding still calls it without opts', () => {
    // The premise of the test above, pinned in the source.
    const body = code(APP);
    assert.match(body, /this\.switchScaffoldLevel\(defaultLevel\);/);
});

test('LOW is still LOW', () => {
    const s = screen({ surface: 'structured', fields: ['x', 'y'], checks: [true] });
    s.run('low');
    assert.equal(s.state().structuredVisible, false);
    assert.equal(s.state().freeformVisible, true);
});

test('a watcher is still re-locked and re-mirrored after the render', () => {
    // The pre-existing contract at the end of the method. Preserving must not
    // hand a non-writer an editable form.
    const s = screen({ surface: 'structured', fields: ['x', 'y'], checks: [true], isWriter: false });
    s.app._lastDraftData = { text: 'broadcast' };
    s.run('high', { preserveWork: true });
    assert.equal(s.app._lockedReadOnly, true);
    assert.equal(s.app._mirrored, true, 'the Recorder\'s broadcast still wins for watchers');
});

// ---------------------------------------------------------------------------
// Nowhere to write at all.
// ---------------------------------------------------------------------------

test('a bump on a LOW-only scenario falls back instead of dying', () => {
    // hvac-refrigeration-05 and -06 ship lowScaffolding only.
    const s = screen({
        surface: 'freeform',
        textareaValue: PARAGRAPH,
        scaffolding: { low: { hints: ['low hint'] } },
    });
    s.run('high', { preserveWork: true });
    const st = s.state();
    assert.equal(st.freeformVisible, true, 'there is somewhere to write');
    assert.equal(st.textarea, PARAGRAPH, 'and the fallback preserved the work too');
    assert.match(st.hints, /low hint/);
});

test('the OLD early return left NO writable surface — demonstrated', () => {
    // #guided-freeform ships style="display: none", so returning before the
    // reveal block meant the student could not compose or submit at all.
    const INDEX = readFileSync(resolve(repo, 'ar-app/index.html'), 'utf8');
    assert.match(INDEX, /<div id="guided-freeform" class="guided-freeform" style="display: none;">/);
    assert.match(INDEX, /<textarea id="team-response"/);
});

test('with NEITHER level the textarea is revealed anyway', () => {
    // No template to give, but a student with no template must still be able
    // to write. The message goes in the hints area, not in place of the form.
    // Started from the SHIPPED markup — the old early return simply left it
    // as-is, which is the whole bug.
    const s = screen({ surface: 'initial', textareaValue: '', scaffolding: {} });
    s.run('high');
    const st = s.state();
    assert.equal(st.freeformVisible, true);
    assert.equal(st.structuredVisible, false);
    assert.match(st.hints, /No scaffolding available/);
});

test('a bumped LOW-only scenario reached the same dead end — demonstrated', () => {
    // Before the fallback existed, `high` was missing and the method returned
    // straight away, leaving #guided-freeform at the display:none it ships
    // with. The team had hints, an error string, and no input.
    const s = screen({ surface: 'initial', scaffolding: { low: { hints: ['low hint'] } } });
    s.run('high', { preserveWork: true });
    const st = s.state();
    assert.equal(st.freeformVisible, true, 'the fallback renders LOW, which reveals the textarea');
    assert.match(st.hints, /low hint/);
});

test('the fallback forwards opts, so a bump stays a bump', () => {
    const body = code(APP);
    assert.match(body, /return this\.switchScaffoldLevel\(fallbackLevel, opts\);/);
});

// ---------------------------------------------------------------------------
// The call site.
// ---------------------------------------------------------------------------

test('only mid-writing RE-RENDERS preserve', () => {
    // The bump, (since the fix) the reset that takes it back off, and (I1) the
    // language-toggle re-render. All three re-render the writing screen
    // while the team may be mid-sentence; the normal load path must not,
    // for the reason the trap case below explains.
    const body = code(APP);
    assert.match(body, /this\.switchScaffoldLevel\('high', \{ preserveWork: true \}\)/);
    assert.match(body, /this\.switchScaffoldLevel\(level, \{ preserveWork: true \}\)/);
    assert.match(body, /this\.switchScaffoldLevel\(this\._activeScaffoldLevel, \{ preserveWork: true \}\)/,
        'the language toggle must re-render hints without dropping typed work');
    const calls = (body.match(/switchScaffoldLevel\(/g) || []).length;
    const preserving = (body.match(/preserveWork: true/g) || []).length;
    assert.equal(preserving, 3, 'the bump, the reset, the language toggle — and nothing else');
    assert.ok(calls >= 5, 'definition, load path, fallback, bump, reset and toggle');
    // The load path, specifically, still does not.
    assert.match(body, /this\.switchScaffoldLevel\(defaultLevel\);/);
});

test('the bump still tells the student support was added', () => {
    // Keeping the surface is invisible; the toast is how they learn the
    // teacher acted.
    const at = APP.indexOf('_applyScaffoldingBump(live) {');
    assert.notEqual(at, -1);
    const fn = APP.slice(at, at + 1500);
    assert.match(fn, /_showTeacherHint\(msg, 'suggestion'\)/);
    assert.match(fn, /Your teacher added more writing support/);
});

test('collectWritingResponse still picks its source by visibility', () => {
    // The premise the whole row rests on. If collectWritingResponse ever reads both
    // surfaces, re-read the scaffolding-bump fix.
    const body = code(APP);
    assert.match(body, /const isStructured = structured && structured\.style\.display !== 'none';/);
});
