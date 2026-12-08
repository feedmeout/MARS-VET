/**
 * The running text students read is fully justified, in both arms.
 *
 * The owner's request of 8 Dec 2026, on a screenshot of the station page
 * (the station's line and the Narrator's card, ragged right): "the text is
 * not fully justified. I have OCD. Text should be fully justified where
 * possible." It is his rule for anything students read (6 Dec 2026), and it
 * reverses the decision this file used to pin.
 *
 * That decision (3 Dec 2026) took justification out because of the gaps it
 * opens on a phone. MEASURED in Chromium at a 390px viewport, widest
 * inter-word gap as a multiple of the natural space width:
 *
 *   rule                          measure    EN       EL
 *   .task-instruction             41 ch      2.9x     8.9x   (41.6px)
 *   .bv2-body (the old card)      43 ch      5.8x     3.8x
 *   .symc-sec-body                43 ch      4.7x     3.2x
 *
 * Chromium ships no Greek hyphenation dictionary, so hyphens:auto did not
 * close them there. The owner accepted that cost: some lines on a phone
 * open wide gaps. Two things from that decision still hold and are pinned
 * here:
 *
 *  1. One policy for both arms. The asymmetric role card and the symmetric
 *     shared brief are drawn with the same classes (.bv3-clue-line and the
 *     rest), so a change to one is a change to the other, and the 2x2 gets
 *     no arm-to-arm difference in how the briefing reads. The paper arms'
 *     printed deck (hub.html .cm-*) was justified already, a teacher request.
 *  2. English words are never broken. Hyphenation is a comprehension cost
 *     for students reading their second language. Greek text breaks at
 *     syllables where the browser can, as Greek print does (:lang(el)
 *     only); where it cannot, nothing changes.
 *
 * Headings, names, chips, buttons, form labels and centred notes keep their
 * own alignment: justification is for paragraphs and list items of running
 * text.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 7). The other five
 * pin neighbouring intent: no small-phone hatch, nothing interactive
 * justified, the printed deck, the card's single frame, the two columns
 * only on a wide screen.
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

// Each file and the running text it justifies.
const JUSTIFIED = {
    'ar-app/briefing-v3.css': ['.bv3-line-text', '.bv3-clue-lead', '.bv3-clue-line', '.bv3-clue li', '.bv3-steps li',
        '.bv3-job-text', '.bv3-key p', '.bv3-brief-lead', '.bv3-def-text', '.bv3-said'],
    'ar-app/app-styles.css': ['.consent-section p', '.consent-list li', '.consent-contact p', '.task-instruction',
        '.hints-list li', '.training-guide li > span:not(.micon)'],
    'ar-app/scene-viewer.html': ['#ar-info-content', '.dialogue-text', '.fd-q', '.fd-sentence', '.fd-gloss',
        '.decision-question', '.feedback-text'],
};
// Every file a student reads text from.
const STUDENT_FACING = [
    'ar-app/briefing-v3.css', 'ar-app/js/briefing-v3.js', 'ar-app/app-styles.css', 'ar-app/scene-viewer.html',
    'ar-app/js/dialogue-system.js', 'ar-app/js/collab-scene.js', 'ar-app/js/ar-overlay.js',
];

/** The selector lists of every rule in a file that sets the given declaration. */
function rulesWith(src, decl) {
    const out = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(src))) {
        if (decl.test(m[2])) out.push(m[1].replace(/\s+/g, ' ').trim());
    }
    return out;
}

test('1. the running text students read is justified, on every student page', () => {
    for (const [rel, sels] of Object.entries(JUSTIFIED)) {
        const rules = rulesWith(code(read(rel)), /text-align: *justify/).join(' , ');
        for (const sel of sels) {
            assert.ok(rules.includes(sel), rel + ': ' + sel + ' is not justified');
        }
    }
    // The guide's open line and the collaboration nudge, from their scripts.
    assert.match(read('ar-app/js/dialogue-system.js'), /'\.gd-text\{[^}]*text-align:justify/);
    assert.match(read('ar-app/js/collab-scene.js'), /'\.cs-nudge-text\{text-align:justify\}'/);
});

test('2. only Greek breaks at syllables: every hyphens:auto is under :lang(el)', () => {
    for (const rel of STUDENT_FACING) {
        const src = code(read(rel));
        // CSS in a stylesheet or a page's <style>.
        for (const sel of rulesWith(src, /(^|[;\s])hyphens: *auto/)) {
            assert.match(sel, /:lang\(el\)/, rel + ': ' + sel + ' hyphenates English too');
        }
        // CSS strings in a script: one rule per string.
        for (const rule of src.match(/'[^'\n]*hyphens:auto[^'\n]*'/g) || []) {
            assert.match(rule, /:lang\(el\)/, rel + ': ' + rule + ' hyphenates English too');
        }
    }
    // And there is some: the Greek rules exist.
    assert.match(code(read('ar-app/briefing-v3.css')), /\):lang\(el\) \{ -webkit-hyphens: auto; hyphens: auto; \}/);
});

test('3. no small-phone hatch undoes it', () => {
    for (const rel of ['ar-app/briefing-v3.css', 'ar-app/app-styles.css']) {
        const src = code(read(rel));
        assert.ok(!/max-width: *\d+px\)\s*\{[^}]*text-align: *(left|start)/.test(src),
            rel + ' undoes the justification on a narrow screen');
    }
});

test('4. nothing interactive is justified: buttons, chips, options and titles keep theirs', () => {
    for (const rel of Object.keys(JUSTIFIED)) {
        for (const sel of rulesWith(code(read(rel)), /text-align: *justify/)) {
            assert.doesNotMatch(sel, /button|btn|chip|option|title|-tile|\bh[1-6]\b/i, rel + ': ' + sel);
        }
    }
});

test('5. the printed classroom deck is untouched, on purpose', () => {
    // Print is a different typographic call and the comment beside it records
    // a teacher request. If someone removes it later the test fails, which is the
    // point: it should be a decision, not a sweep.
    const HUB = read('ar-app/hub.html');
    assert.match(HUB, /\.cm-rcard \.cm-rbody, \.cm-decision p, \.cm-panel ul, \.cm-deck-note \{ text-align: justify; \}/,
        'the printed deck lost its justification — was that asked for?');
    assert.match(HUB, /teacher request/,
        'the note recording WHY it is justified is gone');
});

test('6. the briefing card is still the single frame it was made into', () => {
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

test('7. the desktop two-column job panel survives the edit', () => {
    // Gated at 768px (900 px until the owner's request of 7 Dec 2026, so a
    // tablet has the two columns too): the card on the left, the scene, the
    // pieces, the words and the way on on the right, within 1,100 px.
    // Recorded because a phone-width split would put the card's text on a
    // measure too narrow to read, and justified on it the gaps would grow.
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
