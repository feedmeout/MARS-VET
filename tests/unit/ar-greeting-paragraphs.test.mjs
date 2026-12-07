/**
 * Character greetings rendered as one run-on paragraph.
 *
 * The breaks WERE authored. presentScenarioCharacterGreeting assembles the
 * greeting, description, key-info and personality and joins them with
 * `\n\n` — that part was never broken, which is worth checking before
 * "adding" paragraph support that already exists.
 *
 * What dropped them was the render. displayDialogue types with
 *
 *     this.textElement.innerHTML = text.substring(0, charIndex + 1);
 *
 * and in HTML a newline is just whitespace, so every break collapsed to a
 * single space. .dialogue-text carried no white-space rule, so the three
 * pieces ran together as one block.
 *
 * FIXED IN CSS, NOT BY CONVERTING TO <br>. The typewriter slices the string
 * one character at a time and assigns the partial result to innerHTML — a
 * `<br>` in the text would be cut down the middle and render as "<b" on the
 * way past. Leaving the newlines as newlines keeps every partial slice valid.
 *
 * pre-LINE, not pre-wrap: it honours authored newlines while still collapsing
 * runs of spaces, so indentation that creeps into a multi-line scenario
 * string does not become visible leading whitespace. The file already uses
 * pre-line elsewhere for exactly the same reason.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'scene-viewer.html'), 'utf8');
const DLG = readFileSync(resolve(repo, 'ar-app', 'js', 'dialogue-system.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function body(src, anchor) {
    const at = src.indexOf(anchor);
    assert.notEqual(at, -1, anchor + ' not found — renamed?');
    const open = src.indexOf('{', at);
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
    assert.equal(depth, 0, anchor + ' braces did not balance');
    const out = src.slice(at, i + 1);
    assert.ok(out.length > 60, anchor + ' extracted suspiciously short');
    return out;
}

/** The one declaration of .dialogue-text, comments stripped. */
function dialogueTextRule() {
    const stripped = code(SRC);
    const m = stripped.match(/\.dialogue-text \{[^}]*\}/);
    assert.ok(m, '.dialogue-text rule not found');
    return m[0];
}

// ---------------------------------------------------------------------------
// The fix.
// ---------------------------------------------------------------------------

test('the dialogue text preserves authored line breaks', () => {
    assert.match(dialogueTextRule(), /white-space:\s*pre-line/);
});

test('pre-line, not pre-wrap', () => {
    // pre-wrap would also preserve runs of spaces, so indentation inside a
    // multi-line scenario string would show up as visible leading space.
    const rule = dialogueTextRule();
    assert.ok(!/white-space:\s*pre-wrap/.test(rule));
    assert.ok(!/white-space:\s*pre\b(?!-line)/.test(rule));
});

test('the rule keeps what it already had', () => {
    // min-height stops the box collapsing between messages; line-height is
    // what makes the now-visible breaks readable.
    const rule = dialogueTextRule();
    assert.match(rule, /line-height:\s*1\.6/);
    assert.match(rule, /min-height:\s*60px/);
});

// ---------------------------------------------------------------------------
// The breaks were already authored — check before "adding" them.
// ---------------------------------------------------------------------------

test('the greeting is still assembled with blank lines between pieces', () => {
    const g = code(body(SRC, 'function presentScenarioCharacterGreeting(char)'));
    assert.match(g, /pieces\.join\('\\n\\n'\)/,
        'the paragraph breaks come from here and must stay');
});

test('a character says one line: their own, else what they know, else who they are', () => {
    // Owner's test of 7 Dec 2026: a greeting, a bio, the facts and a
    // personality ran to 60 words and more. A character now says one line
    // (char.line, written for every catalogue character); a teacher-made
    // character without one says its keyInfo, and failing that its
    // description. The panel's header names the character, so no greeting.
    const g = code(body(SRC, 'function presentScenarioCharacterGreeting(char)'));
    assert.match(g, /var said = localized\(char\.line\) \|\| localized\(char\.keyInfo\) \|\| localized\(char\.description\);/);
    assert.match(g, /var pieces = \[said\];/);
    assert.ok(!/localized\(char\.personality\)/.test(g), 'no personality line');
    assert.ok(!/t\('greetingPrefix'\)/.test(g), 'no "Hi, I am" greeting');
    assert.match(g, /LAx\.logEvent\('character_line_opened'/, 'an opened line is logged');
});

test('the pieces are still localised per-language', () => {
    const g = code(body(SRC, 'function presentScenarioCharacterGreeting(char)'));
    assert.match(g, /v\[currentLang\] \|\| v\.en/);
});

// ---------------------------------------------------------------------------
// Why CSS and not <br> — the constraint that made the choice.
// ---------------------------------------------------------------------------

test('the typewriter renders text as TEXT, so no markup may be injected', () => {
    // The fix hardened the earlier constraint: the loop now assigns textContent,
    // not innerHTML, so teacher-authored strings from customScenarios
    // (description/keyInfo fed through presentScenarioCharacterGreeting)
    // can never parse as markup on a student device — and a <br> sliced
    // mid-tag can no longer flash as "<b" either. The stylesheet rule
    // (white-space: pre-line) remains what renders the newlines.
    const d = code(body(DLG, 'displayDialogue(text, options = null)'));
    assert.match(d, /textContent = text\.substring\(0, charIndex \+ 1\)/);
    assert.ok(!/innerHTML\s*=\s*text/.test(d), 'the typed text must never go through innerHTML');
});

test('nothing converts the breaks to markup', () => {
    const g = code(body(SRC, 'function presentScenarioCharacterGreeting(char)'));
    assert.ok(!/<br\s*\/?>/i.test(g), 'the newlines must stay newlines');
    const d = code(body(DLG, 'displayDialogue(text, options = null)'));
    assert.ok(!/replace\([^)]*\\n[^)]*<br/i.test(d));
});

test('the completed message is written whole, so it renders the same', () => {
    // skipTyping / _finishTyping assigns _fullText in one go. Both paths land
    // in the same element, so the CSS covers the typed and the skipped case —
    // and both use textContent, so neither path can inject markup.
    const f = code(body(DLG, '_finishTyping()'));
    assert.match(f, /this\.textElement\.textContent = this\._fullText/);
});

test('pre-line is the convention this file already uses', () => {
    // Not a new idea imported into the page — the AR content block styles
    // authored text the same way.
    const hits = (code(SRC).match(/white-space:\s*pre-line/g) || []).length;
    assert.ok(hits >= 2, 'expected the existing pre-line usage plus this one');
});
