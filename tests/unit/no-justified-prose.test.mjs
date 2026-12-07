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
 * Rewritten 3 Dec 2026 for the v3 station page: briefing-v2.css is gone,
 * and the station page's own stylesheet is briefing-v3.css (with the
 * renderer js/briefing-v3.js, whose markup carries inline styles). Both are
 * now in the sweep, so the rule holds on the new page in both arms: the
 * role card (.bv3-card) and the shared brief (.bv3-brief) are styled by the
 * same file. briefing-v3.css carries the note and the measurement that
 * briefing-v2.css carried, as the rule asks of every file the rule was taken
 * out of. The last two cases pinned briefing-v2.css's neighbouring intent;
 * they now pin briefing-v3.css's: the card is still a single frame (the
 * wrappers around it draw none), and the two columns open only on a wide
 * screen (900 px), never as a split on a phone. The printed deck is
 * unchanged.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): text-align: justify on
 * .bv3-clue li fails case 1; hyphens: auto on .bv3-who fails case 2; a
 * 360px hatch with text-align: left in briefing-v3.css fails case 3; the
 * note removed from briefing-v3.css fails case 4; a border put back on the
 * .role-card wrapper fails case 6; the two columns opened at 600 px fails
 * case 7.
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

// The surfaces a student reads prose on. The renderer is in the list for
// the inline styles its markup carries.
const STUDENT_FACING = [
    'ar-app/briefing-v3.css',
    'ar-app/js/briefing-v3.js',
    'ar-app/app-styles.css',
    'ar-app/js/ar-overlay.js',
];
// The files the justification was taken out of, each of which must say so.
const REMOVED_FROM = [
    'ar-app/briefing-v3.css',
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
    for (const rel of ['ar-app/briefing-v3.css', 'ar-app/app-styles.css']) {
        const src = code(read(rel));
        assert.ok(!/max-width: *360px\)\s*\{[^}]*text-align: *left/.test(src),
            rel + ' still carries the escape hatch for a rule it no longer has');
    }
});

test('every removal is explained where it was removed', () => {
    // Each file has to carry its own reason; a reader of one file should not
    // need to find the test to learn why the rule went.
    for (const rel of REMOVED_FROM) {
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
    // Guarding the neighbouring intent while editing the station page's
    // stylesheet: the card draws its own frame, and neither the column
    // holding it nor the app's .role-card wrapper draws a second one.
    const CSS = code(read('ar-app/briefing-v3.css'));
    assert.match(CSS, /#ar-screen \.bv3-main \.role-actions,\s*#ar-screen #ar-content \.role-actions \{\s*max-width: none;\s*margin: 0;\s*\}/,
        'the card is a narrow floating box again');
    assert.match(CSS, /#ar-screen \.role-specific-content > \.role-card \{\s*background: transparent;\s*border: 0;\s*box-shadow: none;\s*overflow: visible;\s*\}/,
        'the wrapper draws a frame around the card\'s frame');
    assert.match(CSS, /\.bv3-card \{\s*border-top: 4px solid var\(--ink\);/, 'the frame is the card\'s own');
});

test('the desktop two-column job panel survives the edit', () => {
    // Gated at 768px (900 px until the owner's request of 7 Dec 2026, so a
    // tablet has the two columns too): the card on the left, the scene, the
    // pieces, the words and the way on on the right, within 1,100 px.
    // Recorded because a phone-width split would put the card's text on a
    // measure too narrow to read, the defect this file is about.
    const CSS = code(read('ar-app/briefing-v3.css'));
    const at = CSS.indexOf('@media (min-width: 768px) {');
    assert.notEqual(at, -1, 'the wide-screen layout');
    const wide = CSS.slice(at);
    assert.match(wide, /#ar-screen \.ar-content \{\s*display: grid;\s*grid-template-columns: minmax\(0, 7fr\) minmax\(0, 5fr\);/);
    assert.match(wide, /max-width: 1100px;/);
    // Below that, one column: the wrappers step aside, and nothing that holds
    // prose (the page, the card, the brief's pieces) is split into columns.
    const narrow = CSS.slice(0, at);
    assert.match(narrow, /\.bv3-main,\s*\.bv3-side \{ display: contents; \}/);
    for (const sel of ['.ar-content', '#ar-content', '.bv3-card', '.bv3-brief-grid', '.bv3-piece']) {
        const re = new RegExp(sel.replace(/[.#]/g, '\\$&') + '\\s*\\{[^}]*grid-template-columns');
        assert.ok(!re.test(narrow), sel + ' is split into columns below 768 px');
    }
});
