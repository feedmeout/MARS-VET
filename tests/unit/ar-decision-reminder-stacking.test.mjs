/**
 * Reopening a minimized decision stacked it on top of an open panel.
 *
 * minimizeDecision() drops the decision's `.active` and leaves a pulsing
 * "Decision Pending" button. Its click handler was two lines:
 *
 *     document.getElementById('decision-container').classList.add('active');
 *     reminder.remove();
 *
 * A bare classList.add. So a student who minimized a decision, opened
 * Characters to check who they were dealing with, then tapped the reminder,
 * got the decision modal layered over the Characters panel — two overlapping
 * cards, neither obviously dismissable.
 *
 * The fix is the pattern scene-viewer.html already uses everywhere else.
 * Every other route into a decision closes the rest first: the triggerDecision
 * caller a few lines above passes closeAllPanels('decision-container'), and each
 * action-bar toggle calls closeAllPanels() before opening. The reminder was
 * simply the one path that skipped it.
 *
 * The 'decision-container' argument matters and is pinned: a bare
 * closeAllPanels() would strip the very `.active` the next line sets, so the
 * reminder would clear the panels and open nothing.
 *
 * Structural — the fix lives in scene-viewer.html's inline script, too large to
 * instantiate, and the handler is built inside minimizeDecision at runtime.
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

/** Comments stripped — the fix quotes the two lines it replaced. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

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

const minimize = () => code(body('window.minimizeDecision = function()'));

// ---------------------------------------------------------------------------
// The fix.
// ---------------------------------------------------------------------------

test('reopening from the reminder closes the other panels first', () => {
    const m = minimize();
    assert.match(m, /closeAllPanels\('decision-container'\)/);
});

test('it closes BEFORE reopening the decision', () => {
    // Reversed, closeAllPanels would strip the .active just set.
    const m = minimize();
    const iClose = m.indexOf("closeAllPanels('decision-container')");
    const iOpen = m.indexOf("classList.add('active')");
    assert.ok(iClose !== -1 && iOpen !== -1 && iClose < iOpen,
        'closeAllPanels must run before the decision is reopened');
});

test('the decision itself is exempted', () => {
    // The heart of it. A bare closeAllPanels() would clear the panels and
    // open nothing — the reminder would look broken.
    const m = minimize();
    // Presence asserted here too, so the case cannot pass merely because the
    // call is missing entirely — which is what "reverted" looks like.
    assert.match(m, /closeAllPanels\('decision-container'\)/);
    assert.ok(!/closeAllPanels\(\)/.test(m),
        "the reminder must pass 'decision-container', not close everything");
});

test('closeAllPanels actually honours that argument', () => {
    // If the exemption were ever dropped from closeAllPanels, the fix would
    // silently become the "opens nothing" bug.
    const c = code(body('function closeAllPanels(exceptId)'));
    assert.match(c, /if \(exceptId !== 'decision-container'\)/);
    assert.match(c, /dec\.classList\.remove\('active'\)/);
});

// ---------------------------------------------------------------------------
// The reminder still does what it did.
// ---------------------------------------------------------------------------

test('minimizing still hides the decision and shows the reminder', () => {
    const m = minimize();
    assert.match(m, /getElementById\('decision-container'\)\.classList\.remove\('active'\)/);
    assert.match(m, /reminder\.id = 'decision-reminder'/);
    assert.match(m, /document\.body\.appendChild\(reminder\)/);
});

test('tapping the reminder still reopens the decision and clears itself', () => {
    const m = minimize();
    assert.match(m, /classList\.add\('active'\)/);
    assert.match(m, /reminder\.remove\(\)/);
});

test('only one reminder is ever created', () => {
    // minimizeDecision can be called repeatedly; without the existence check
    // each minimize would stack another pulsing button.
    const m = minimize();
    assert.match(m, /if \(!document\.getElementById\('decision-reminder'\)\)/);
});

test('the reminder label is still localised', () => {
    // It is built at runtime from t(), not a hardcoded English string.
    const m = minimize();
    assert.match(m, /reminder\.textContent = t\('decisionPending'\)/);
    assert.match(SRC, /decisionPending: 'Decision Pending'/);
    // And the Greek side exists.
    const el = SRC.indexOf('decisionPending:', SRC.indexOf('decisionPending:') + 1);
    assert.notEqual(el, -1, 'decisionPending needs a second (Greek) entry');
    assert.match(SRC.slice(el, el + 120), /[Ͱ-Ͽ]/, 'the Greek entry must be real Greek');
});

test('completing a decision still removes the reminder', () => {
    // Otherwise a pulsing "Decision Pending" survives the decision it names.
    const c = code(body('window.continueAfterDecision = function()'));
    assert.match(c, /getElementById\('decision-reminder'\)/);
    assert.match(c, /reminder\.remove\(\)/);
});

test('the sibling path that already did this is unchanged', () => {
    // triggerDecision's caller is where the pattern was borrowed from.
    assert.match(code(SRC), /closeAllPanels\('decision-container'\);\s*window\.decisionSystem\.triggerDecision\(next\.id\)/);
});
