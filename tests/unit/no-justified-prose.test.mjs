/**
 * Justified prose was opening rivers of white space in the text
 * students read aloud.
 *
 * A screenshot of the Narrator briefing card shows "qualified
 * professional   using   manufacturer-" with three word-gaps stretched
 * across one line. Justification with no hyphenation on a ~40-character
 * measure has nowhere else to put the slack.
 *
 * MEASURED in Chromium at a 390px viewport (iPhone 12/13/14 logical width),
 * widest inter-word gap as a multiple of the natural space width at that
 * font. Ragged-right is 1.0x by construction; past roughly 1.6x the gap
 * reads as a hole in the paragraph:
 *
 *   rule                          measure    EN       EL
 *   .task-instruction             41 ch      2.9x     8.9x   (41.6px)
 *   .panel-body                   43 ch      5.8x     3.8x
 *   .symc-sec-body                43 ch      4.7x     3.2x
 *   .arov-guide .g1               37 ch     16.2x     4.2x   (58.9px)
 *   .bv2-body                     43 ch      5.8x     3.8x
 *
 * Three things the measurement settled that reading the CSS did not:
 *
 *  1. `hyphens:auto` does not rescue it. Two of the five rules carried it and
 *     still measured 2.9x and 5.8x — Chromium ships no Greek hyphenation
 *     dictionary at all, and Greek is half of a bilingual study. It is
 *     removed with the justification, not kept as a consolation: breaking
 *     words mid-line is a comprehension cost for second-language readers.
 *
 *  2. The `@media (max-width:360px)` escape hatches were set at the wrong
 *     threshold. The rivers above are all at 390px, which is wider than
 *     360px, so the hatch never fired on the phones the app runs on.
 *
 *  3. Both arms of the 2x2 were affected — .bv2-body is the asymmetric
 *     briefing and .symc-sec-body the symmetric one, at 5.8x and 4.7x. So
 *     the fix had to be one sweep: fixing the screenshotted card and
 *     leaving its counterpart would have introduced an arm-to-arm difference
 *     in how hard the briefing is to read, which is the one kind of
 *     difference the 2x2 design cannot afford.
 *
 * DELIBERATELY NOT CHANGED, and asserted below so the exclusion stays a
 * decision rather than an oversight:
 *
 *   hub.html .cm-*   the PRINTED classroom deck (mm units, page-break rules,
 *                    a kit badge). Its own comment records it as a teacher
 *                    request, print typography is a different call from
 *                    screen, and it is not mine to revert.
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

/** Strip comments so a rule quoted in prose cannot satisfy — or trip — a check. */
function code(src) {
    return src
        .replace(/^[ \t]*\/\/.*$/gm, '')        // line comments FIRST
        .replace(/\/\*[\s\S]*?\*\//g, '');      // then block comments
}

const STUDENT_FACING = [
    'ar-app/briefing-v2.css',
    'ar-app/app-styles.css',
    'ar-app/js/ar-overlay.js',
];

test('no student-facing surface justifies prose', () => {
    for (const rel of STUDENT_FACING) {
        const hits = (code(read(rel)).match(/text-align: *justify/g) || []).length;
        assert.equal(hits, 0,
            rel + ' justifies again — see the measured gap table in this file');
    }
});

test('and none of them hyphenates it either', () => {
    // Kept with the same reasoning, in the same change: no Greek dictionary
    // exists, and word-breaking costs a second-language reader more than a
    // ragged edge does.
    for (const rel of STUDENT_FACING) {
        const hits = (code(read(rel)).match(/hyphens: *auto/g) || []).length;
        assert.equal(hits, 0, rel + ' hyphenates again');
    }
});

test('the dead 360px escape hatches are gone with it', () => {
    // An override that exists only to undo a rule that no longer exists is
    // exactly the residue the project keeps asking to be rid of.
    for (const rel of ['ar-app/briefing-v2.css', 'ar-app/app-styles.css']) {
        const src = code(read(rel));
        assert.ok(!/max-width: *360px\)\s*\{[^}]*text-align: *left/.test(src),
            rel + ' still carries the escape hatch for a rule it no longer has');
    }
});

test('every removal is explained where it was removed', () => {
    // Each file has to carry its own reason; a reader of one file should not
    // need to find the test to learn why the rule went.
    for (const rel of STUDENT_FACING) {
        const src = read(rel);
        assert.match(src, /justif\w*[^\n]{0,30}\bremoved\b/i, rel + ' has no note about the change');
        assert.match(src, /justif/i, rel + ' does not say what was removed');
        assert.ok(/measured/i.test(src) || /\dx/.test(src),
            rel + ' asserts a judgement without the measurement behind it');
    }
});

test('the printed classroom deck is untouched, on purpose', () => {
    // Print is a different typographic call and the comment beside it records
    // a teacher request. If someone removes it later the test fails, which is the
    // point: it should be a decision, not a sweep.
    const HUB = read('ar-app/hub.html');
    assert.match(HUB, /\.cm-rcard \.cm-rbody, \.cm-decision p, \.cm-panel ul, \.cm-deck-note \{ text-align: justify; \}/,
        'the printed deck lost its justification — was that asked for?');
    assert.match(HUB, /teacher request/,
        'the note recording WHY it is justified is gone');
});

test('the briefing card is still the single frame it was made into', () => {
    // Guarding the neighbouring intent while editing briefing-v2.css: the
    // card was deliberately un-nested from .role-actions / .role-card.
    const CSS = read('ar-app/briefing-v2.css');
    assert.match(CSS, /max-width:none; margin-left:0; margin-right:0;/,
        'the card is a narrow floating box again');
});

test('the desktop two-column job panel survives the edit', () => {
    // It is gated at 900px, so each column lands near 400px — a comfortable
    // measure, and not part of what was wrong here. Recorded because the
    // first read of briefing-v2.css mistook it for a phone-width 50/50 split.
    const CSS = read('ar-app/briefing-v2.css');
    assert.match(CSS, /@media \(min-width:900px\)/);
    assert.match(CSS, /grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\);/);
});
