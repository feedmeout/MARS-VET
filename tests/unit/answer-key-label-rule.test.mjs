/**
 * Answer-key.js blankLabels() substituted '<hr>' for a '═' rule BEFORE
 * scanning the line for blanks; app.js stopped doing that in an earlier fix.
 *
 * The module's whole reason to exist is that the label the teacher reads in
 * the grading pane is character-for-character the aria-label the student
 * heard. app.js renderStructuredTemplate() has parsed the RAW line since the escaping fix
 * (the pre-substitution let an authored angle bracket eat the rest of a line)
 * and only turns '═' into a rule when it EMITS prose; the aria-label keeps
 * the '═' characters. answer-key.js still did `rawLine.replace(/═+/g, '<hr>')`
 * first, so on any line where a rule precedes a blank the two derivations
 * disagreed:
 *
 *     template              student heard (app.js)    teacher read (answer-key)
 *     '═══ Name: ___'       '═══ Name'                '<hr> Name'
 *     'Left ═ Right: ___'   'Left ═ Right'            'Left <hr> Right'
 *     'A═B' + '\n___'       'A B'                     'AB'
 *
 * Measured by lifting both derivations and running them over every
 * high-scaffold template in the shipped catalogue: 0 differences — the
 * authored templates never put a rule on a blank's line. Only teacher-authored
 * templates were affected, which is exactly where the teacher is least able to
 * spot a mislabelled row.
 *
 * The fix mirrors app.js: parse the raw line, and in the prose-only branch
 * (the heading a lone blank inherits) replace '═' with a space after the tag
 * strip, as the renderer does. Nothing else in the module changes —
 * reconstructBlankSpans() still maps '═' to the serializer's '\n---\n', which
 * is the report's shape, not the label's.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 5).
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

const APP = read('ar-app/app.js');
const KEY = read('ar-app/js/answer-key.js');

/** The real module, loaded the way hub.html loads it (answer-match first). */
function loadAnswerKey() {
    const ctx = { console, Object, Array, String, Number, JSON, Math, module: undefined };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/answer-match.js'), ctx, { filename: 'answer-match.js' });
    vm.runInContext(KEY, ctx, { filename: 'answer-key.js' });
    assert.ok(ctx.window.AnswerKey, 'answer-key must expose itself on window');
    return ctx.window.AnswerKey;
}

/** The blankLabels() body only — the source the renderer must match. */
function blankLabelsSource() {
    const at = KEY.indexOf('function blankLabels(');
    assert.notEqual(at, -1, 'blankLabels moved');
    return KEY.slice(at, KEY.indexOf('function gradeBlank(', at));
}

// ── 1-3. the defect ─────────────────────────────────────────────────────────

test('case 1: a rule before a blank stays a rule in the label, not "<hr>"', () => {
    const AK = loadAnswerKey();
    assert.deepEqual(Array.from(AK.blankLabels('═══ Name: ___')), ['═══ Name']);
    assert.deepEqual(Array.from(AK.blankLabels('Left ═ Right: ___')), ['Left ═ Right']);
});

test('case 2: a heading with an inline rule is inherited the way app.js spaces it', () => {
    // app.js strips tags, THEN replaces the rule with a space. The old
    // pre-substitution turned 'A═B' into 'A<hr>B', which the tag strip then
    // collapsed to 'AB'.
    const AK = loadAnswerKey();
    assert.deepEqual(Array.from(AK.blankLabels('A═B\n___')), ['A B']);
});

test('case 3: blankLabels parses the raw line, as app.js does', () => {
    const src = blankLabelsSource();
    assert.equal(/rawLine\.replace\(\/═\+\/g, '<hr>'\)/.test(src), false,
        'the "<hr>" pre-substitution is back');
    assert.match(src, /const line = rawLine;/, 'the raw line must be what the control scan reads');
    // The prose-only branch must space the rule out after the tag strip.
    assert.match(src, /\.replace\(\/<\[\^>\]\*>\/g, ''\)\s*\n\s*\.replace\(\/═\+\/g, ' '\)/,
        'the heading branch must replace a rule with a space, after stripping tags');
});

// ── 4-5. the premise, and what did not change ───────────────────────────────

test('case 4: app.js still derives the aria-label from the raw line', () => {
    const at = APP.indexOf('renderStructuredTemplate(template) {');
    assert.notEqual(at, -1, 'renderStructuredTemplate moved');
    const fn = APP.slice(at, APP.indexOf('collectWritingResponse() {', at));
    assert.match(fn, /const line = rawLine;/, 'app.js parses the raw line');
    assert.match(fn, /\.replace\(\/<\[\^>\]\*>\/g, ''\)\s*\n\s*\.replace\(\/═\+\/g, ' '\)/,
        'the prose-only branch spaces the rule out after the tag strip');
});

test('case 5: the report-side walker still maps a rule to the serializer\'s "---" line', () => {
    // The label fix must not leak into reconstruction: the REPORT really does
    // contain '\n---\n' where the template had '═', because that is what the
    // serializer wrote.
    const AK = loadAnswerKey();
    const tpl = 'Report\n═══\nName: ___\nStatus: ___';
    const report = 'Report\n---\nName: Maria\nStatus: OK';
    assert.deepEqual(Array.from(AK.reconstructBlanks(tpl, report)), ['Maria', 'OK']);
    assert.deepEqual(Array.from(AK.blankLabels(tpl)), ['Name', 'Status']);
});
