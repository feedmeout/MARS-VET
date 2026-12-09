/**
 * A number that merely ENDS a sentence is prose, not numbered steps.
 *
 * formatRoleInstructions renders "1. … 2. … 3. …" briefs as 01/02/03 step
 * rows. It detected the markers with /\d+[.)]\s/ and split the text with a
 * bare lookahead, (?=\d+[.)]\s) — which matches at EVERY digit position of a
 * number that happens to sit before ". " or ") ". OBSERVED on the canonical
 * hvac-refrigeration-04, location 2, narrator brief (EN):
 *
 *   "…the temporary fix for 105 and the missing fittings for 207. Help team
 *    understand the current state."
 *
 * rendered as four blocks — "…fittings for", "2", "0", and a step numbered
 * "07 Help team understand the current state." The room number the team must
 * report on was destroyed exactly where the brief names it. Both study arms
 * hit the bug: briefing-v2.js delegates the asymmetric card's task list to
 * app.formatRoleInstructions, and renderSymmetricConditionContent calls it
 * directly. Any teacher-authored brief ending a sentence with a time, a
 * temperature or a room number was garbled the same way.
 *
 * The fix anchors a step marker to a WHOLE 1-2 digit token: at the text start
 * or after whitespace. No lookbehind (the file's deliberate iOS Safari < 16.4
 * compatibility), so the split consumes the whitespace before the marker —
 * harmless, the per-step trim() already discarded it.
 *
 * What was deliberately NOT done: anchoring markers to a LINE start, as first
 * proposed. hvac-refrigeration-01, location 2, navigator brief is an INLINE
 * list — "…condenser inspection: 1) Visual inspection of coils, 2) Check for
 * obstructions, …" — and a line anchor would collapse it back into one
 * unnumbered paragraph. Cases 2 and 3 below hold the inline and the
 * newline-separated forms to their existing output (case 3 also carries a
 * synthetic "unit 207." sentence, which the old splitter tore as well).
 *
 * Fails against the unmodified tree: cases 1, 3 and 4 (3 of 4).
 *
 * The three briefs are quoted as they stood before the station texts were
 * cut to the owner's limits (9 Dec 2026, seam PRESCENE-TEXT-V2): since then
 * a built-in job is one short sentence, but a teacher's own brief may still
 * be a list or end a sentence with a number, so the cases keep them.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = read('ar-app/app.js');

/** Strip comments so a regex pin reads code, not prose about the code. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** A method body, brace-matched from its signature (never byte offsets). */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/**
 * The real formatter, lifted out of the class. Its only collaborator is
 * _escapeHtml, whose /[&<>"']/g literal the brace-matcher misreads — so a
 * faithful copy is supplied rather than lifted.
 */
const FORMAT_SIG = '    formatRoleInstructions(text) {';
const format = new Function('return function ' + body(APP, FORMAT_SIG))();
const self = {
    _escapeHtml: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c])),
};
const render = (text) => format.call(self, text);

/** The briefs as they stood before the cut of 9 Dec 2026 (English). */
const BRIEFS = {
    // hvac-refrigeration-04, location 2, narrator
    'hvac-04 #2 narrator': 'Explain the room-by-room status to the team. Share details about the temporary fix for 105 '
        + 'and the missing fittings for 207. Help team understand the current state.',
    // hvac-refrigeration-01, location 2, navigator
    'hvac-01 #2 navigator': 'Guide the team through the condenser inspection: 1) Visual inspection of coils, 2) Check for '
        + 'obstructions, 3) Check the compressor\'s condition, 4) Record pressure readings. Confirm all findings are noted.',
    // week0-ministry-01, location 1, navigator
    'week0 #1 navigator': '1. Open the AR view and find all marked spots\n2. Watch the clock — 20 minutes per station',
};

const stepNumbers = (html) =>
    [...html.matchAll(/min-width: 20px;">(\d+)<\/span>/g)].map((m) => m[1]);

test('case 1: the hvac-04 narrator brief keeps "207." as prose', () => {
    const text = BRIEFS['hvac-04 #2 narrator'];
    assert.ok(text.includes('for 207. Help'), 'the premise: a sentence ends with the room number');

    const html = render(text);
    assert.doesNotMatch(html, /<div>2<\/div>/, 'the room number was torn into a "2" block');
    assert.doesNotMatch(html, /<div>0<\/div>/, 'the room number was torn into a "0" block');
    assert.deepEqual(stepNumbers(html), [], 'a sentence-ending number became a numbered step');
    assert.ok(html.includes('fittings for 207. Help team understand the current state.'),
        'the brief must read as one continuous sentence');
});

test('case 2: an INLINE list ("…inspection: 1) …, 2) …") still renders 01-04', () => {
    const text = BRIEFS['hvac-01 #2 navigator'];
    assert.match(text, /: 1\) /, 'premise: the brief is an inline list');
    const html = render(text);
    assert.deepEqual(stepNumbers(html), ['01', '02', '03', '04']);
    assert.ok(html.includes('<div>Guide the team through the condenser inspection:</div>'),
        'the lead-in sentence stays its own block ahead of the steps');
    assert.ok(html.includes('<span>Visual inspection of coils,</span>'));
});

test('case 3: a newline-separated list still renders one row per step', () => {
    const text = BRIEFS['week0 #1 navigator'];
    assert.match(text, /^1\. [^\n]+\n2\. /, 'premise: the brief is "1. …\\n2. …"');
    // One row per line, the count read from the brief: it had a third
    // step, "Talk your role's info through with the team", until it went as a
    // repeat of the card's "Tell your team" (8 Dec 2026). A three-step list
    // keeps the case's original shape.
    const lines = text.split('\n').length;
    assert.deepEqual(stepNumbers(render(text)), Array.from({ length: lines }, (_, i) => '0' + (i + 1)));
    assert.deepEqual(stepNumbers(render('1. One\n2. Two\n3. Three')), ['01', '02', '03']);
    // Two-digit steps are still steps; a three-digit "step" is a number in
    // prose (nobody writes a 100-item brief; rooms, times and readings do).
    assert.deepEqual(stepNumbers(render('9. Nine\n10. Ten\n11. Eleven')), ['09', '10', '11']);
    assert.deepEqual(stepNumbers(render('Log the reading for unit 207. Then report.')), []);
});

test('case 4: the marker regexes are token-anchored, without lookbehind', () => {
    const src = code(body(APP, FORMAT_SIG));
    assert.doesNotMatch(src, /\(\?<[=!]/, 'lookbehind is off-limits (iOS Safari < 16.4)');
    // Both the detector and the splitter must demand a boundary before the
    // digits — the bare (?=\d+…) lookahead was the whole defect.
    assert.doesNotMatch(src, /\.test\(text\)[\s\S]*?split\(\/\(\?=\\d\+/, 'the splitter matches mid-number again');
    assert.match(src, /\(\?:\^\|\\s\)\\d\{1,2\}\[\\\.\\\)\]\\s\/\.test\(text\)/, 'the detector must be anchored');
    assert.match(src, /split\(\/\(\?:\^\|\\s\)\(\?=\\d\{1,2\}\[\\\.\\\)\]\\s\)\//, 'the splitter must be anchored');
});
