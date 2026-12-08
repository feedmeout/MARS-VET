/**
 * Toggling EN/EL with a panel open left it half-translated.
 *
 * toggleLanguage flips currentLang, re-localises the chrome and the decision /
 * dialogue subsystems, then calls loadLocation() to redraw the scene. What it
 * never did was refill a panel that was ALREADY OPEN: Info, Vocab and
 * Characters are only ever populated by their own toggle handlers, on open.
 *
 * So the heading retranslated and the body did not. A student who hit EN/EL
 * with Vocab open was left reading Greek definitions under an English
 * heading, and the only way out was to close and reopen the panel — which
 * nothing tells them.
 *
 * BEYOND THE FINDING: it names Info and Vocab. The Characters panel has the
 * same defect for the same reason — every card is built from
 * `char.role[currentLang]`, the localised description and `t('tapToTalk')` —
 * it simply wasn't named. Fixing two of three panels in one pass and leaving
 * the third would have been arbitrary, so toggleAgentsPanel's population step
 * was split into populateAgentsPanel() and included. That extraction is
 * pinned below, because a refactor that quietly changed what toggling does is
 * the risk it carries.
 *
 * Assertions are STRUCTURAL: the fix lives in scene-viewer.html's inline script,
 * which is far too large to instantiate, and the panels' populate functions
 * read module-scope scenario state. They pin the wiring, not the rendering.
 *
 * Since 8 Dec 2026 (owner's request) the AR view has no Vocabulary panel (a
 * third copy of the station page's Words list and the writing page's word
 * bank), so the cases below cover the two panels left, Info and Characters,
 * and hold that nothing still tries to repaint the one that went.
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

/** Comments stripped — the fix quotes the behaviour it replaced. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A function body, anchored on its DEFINITION and brace-matched. */
function body(anchor) {
    const at = SRC.indexOf(anchor);
    assert.notEqual(at, -1, anchor + ' not found — renamed?');
    const open = SRC.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < SRC.length; i++) {
        const c = SRC[i], next = SRC[i + 1];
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
    const out = SRC.slice(at, i + 1);
    assert.ok(out.length > 60, anchor + ' extracted suspiciously short');
    return out;
}

// ---------------------------------------------------------------------------
// The fix.
// ---------------------------------------------------------------------------

test('the language toggle repaints an open panel', () => {
    // The finding: it called loadLocation() and stopped.
    const t = code(body('window.toggleLanguage = function()'));
    assert.match(t, /refreshOpenPanels\(\)/);
    // After loadLocation, not before — loadLocation redraws the scene and
    // would otherwise be repainting over a panel filled from stale state.
    const iLoad = t.indexOf('loadLocation(currentLocation)');
    const iRefresh = t.indexOf('refreshOpenPanels()');
    assert.ok(iLoad !== -1 && iRefresh > iLoad,
        'refreshOpenPanels must run after loadLocation');
});

test('both panels are covered, Characters too, and not the Vocabulary that went', () => {
    const r = code(body('function refreshOpenPanels()'));
    assert.match(r, /populateInfoPanel\(\)/);
    assert.match(r, /populateAgentsPanel\(\)/,
        'Characters is language-dependent too and was not in the finding');
    assert.doesNotMatch(r, /populateVocabPanel|vocab-panel/, 'the Vocabulary panel went on 8 Dec 2026');
});

test('it repaints only what is actually open', () => {
    // Populating a closed panel is wasted work on every toggle, and for
    // Characters it would rebuild a list of cards nobody is looking at.
    const r = code(body('function refreshOpenPanels()'));
    assert.match(r, /classList\.contains\('active'\)/);
    assert.match(r, /style\.display !== 'none'/,
        'Characters toggles display as well as the class');
    for (const id of ['ar-info-panel', 'agents-panel']) {
        assert.match(r, new RegExp("open\\('" + id + "'\\)"));
    }
});

test('an open panel is rebuilt, NOT closed', () => {
    // Closing would trade a half-translated panel for a vanished one — the
    // student opened it deliberately.
    const r = code(body('function refreshOpenPanels()'));
    assert.ok(!/closeAllPanels/.test(r), 'the toggle must not shut the panel');
    assert.ok(!/display = 'none'/.test(r));
});

test('the decision and dialogue systems are NOT repainted here', () => {
    // Both already re-localise via setLanguage() a few lines above, and
    // decisionSystem.setLanguage repaints an OPEN decision in place. Adding
    // them here would repaint it twice.
    const r = code(body('function refreshOpenPanels()'));
    assert.ok(!/decisionSystem/.test(r));
    assert.ok(!/dialogueSystem/.test(r));
    const t = code(body('window.toggleLanguage = function()'));
    assert.match(t, /decisionSystem\.setLanguage\(currentLang\)/,
        'the existing re-localisation must survive');
    assert.match(t, /dialogueSystem\.setLanguage\(currentLang\)/);
});

// ---------------------------------------------------------------------------
// The extraction — the risk the change carries.
// ---------------------------------------------------------------------------

test('populateAgentsPanel exists as its own function', () => {
    assert.match(SRC, /\n        function populateAgentsPanel\(\) \{/,
        'it must be callable without going through the toggle');
});

test('toggling Characters still opens it', () => {
    // The extraction moved the display/class flip out of the middle of the
    // build. If it were lost, the panel would populate and never show.
    const t = code(body('window.toggleAgentsPanel = function()'));
    assert.match(t, /populateAgentsPanel\(\)/);
    assert.match(t, /panel\.style\.display = 'block'/);
    assert.match(t, /panel\.classList\.add\('active'\)/);
});

test('toggling it a second time still closes it', () => {
    // `isVisible` is read BEFORE closeAllPanels() and short-circuits the
    // reopen. Losing that ordering would make the button impossible to
    // switch off.
    const t = code(body('window.toggleAgentsPanel = function()'));
    const iVisible = t.indexOf('var isVisible');
    const iClose = t.indexOf('closeAllPanels()');
    const iReturn = t.indexOf('if (isVisible) return');
    assert.ok(iVisible !== -1 && iVisible < iClose && iClose < iReturn,
        'isVisible must be captured before closeAllPanels and checked after');
});

test('populateAgentsPanel does not open or close anything', () => {
    // It is now called from a language toggle as well as from the button. If
    // it flipped display itself, toggling the language would pop the
    // Characters panel open over whatever the student was doing.
    const p = code(body('function populateAgentsPanel()'));
    assert.ok(!/panel\.style\.display = 'block'/.test(p));
    assert.ok(!/classList\.add\('active'\)/.test(p));
    assert.ok(!/closeAllPanels/.test(p));
});

test('the character cards show name, job and type, for the station\'s characters only', () => {
    // Owner's test of 7 Dec 2026: no bio on the cards (what a character says
    // is one line, a tap away), and only the characters the station uses (a
    // character's `stations`, where the scenario gives one).
    const p = code(body('function populateAgentsPanel()'));
    assert.match(p, /char\.role\[currentLang\]/);
    assert.ok(!/char\.description/.test(p), 'no bio on the card');
    assert.match(p, /c\.stations\.indexOf\(here\.id\) === -1/, 'only the station\'s characters');
    assert.match(p, /t\('tapToTalk'\)/, 'the card still names its action for a screen reader');
    assert.match(p, /t\('noCharacters'\)/);
    assert.match(p, /resolveAvatarGlyph/);
    assert.match(p, /matchHardcodedNPC\(char\.id\)/, 'the tap-to-talk wiring must survive');
    assert.match(p, /if \(!char\.line\)/, 'a character with a line says it before any authored tree');
    assert.match(p, /presentScenarioCharacterGreeting\(char\)/);
});

test('tapping a character still closes the panel first', () => {
    // The card's handler hid the panel before opening dialogue. That lived
    // inside the block that moved.
    //
    // The test asserted the SHAPE of the assignment
    // (`card.onclick = function() { … display = 'none'`). The handler was then
    // lifted into a named function so that Enter and Space could invoke the
    // same body instead of a copy of it (the cards were keyboard-unreachable),
    // and the literal stopped matching even though nothing it cared about had
    // changed. The behaviour being pinned is the ORDER — panel down, then
    // dialogue — so pin that, and let the handler be named or inline.
    const p = code(body('function populateAgentsPanel()'));
    assert.match(p, /card\.onclick =/, 'a tap must still open the character');
    const hide = p.indexOf("panel.style.display = 'none'");
    assert.ok(hide !== -1, 'the handler must still hide the panel');
    // Search forward FROM the hide: populateAgentsPanel touches
    // window.dialogueSystem elsewhere too, so an absolute comparison would
    // measure the wrong pair.
    assert.notEqual(p.indexOf('window.dialogueSystem', hide), -1,
        'the panel must be hidden BEFORE dialogue opens');
});

test('the populate functions it calls all exist', () => {
    // A name that resolves to nothing would throw inside the toggle and take
    // the language switch down with it.
    for (const name of ['populateInfoPanel', 'populateAgentsPanel']) {
        assert.match(SRC, new RegExp('function ' + name + '\\(\\)'), name + ' is missing');
    }
});

test('the language toggle still persists and reports the switch', () => {
    // Everything the toggle did before must survive: the shared storage key,
    // the cross-page event, and the research telemetry.
    const t = code(body('window.toggleLanguage = function()'));
    assert.match(t, /localStorage\.setItem\('marsvet_language', currentLang\)/);
    assert.match(t, /marsvet-language-changed/);
    assert.match(t, /logEvent\('language_changed'/);
});
