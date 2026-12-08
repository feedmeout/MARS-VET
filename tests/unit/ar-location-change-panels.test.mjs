/**
 * Navigating to the next location left the open panel showing the old
 * one's content.
 *
 * loadLocation() rebuilds hotspots, the header, the overlay and Findings, but
 * never touched the panels. The "Next" button sat in the top observation
 * strip, above the panels' top edge, so it was never covered — a student with
 * Info or Vocab open could tap it and be left reading location 1's content
 * over location 2's scene, with nothing marking it stale. (The strip and its
 * Next went on 7 Dec 2026; the station change in place stays guarded.)
 *
 * WHERE THE FIX DIVERGES FROM THE AUDIT: its first suggestion was
 * "call closeAllPanels() at the top of loadLocation()". That would have
 * regressed the repaint-in-place fix, which landed hours earlier. loadLocation is ALSO how the
 * language toggle redraws the scene — toggleLanguage calls
 * loadLocation(currentLocation) on the SAME location — so closing there would
 * shut the panel on every EN/EL tap and undo the repaint-in-place that fix
 * exists to provide.
 *
 * The audit offered "(or in goToLocation)" as an alternative and that is the
 * correct seam: every real navigation goes through it, and the language
 * toggle and the boot path call loadLocation directly, so they are untouched.
 *
 * A change-check inside loadLocation would NOT have worked either:
 * goToLocation assigns currentLocation before calling loadLocation, so by the
 * time loadLocation runs, "previous" and "new" are already the same value.
 *
 * Structural, for the same reason as its siblings: the fix lives in
 * scene-viewer.html's inline script, too large to instantiate.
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

// ---------------------------------------------------------------------------
// The fix.
// ---------------------------------------------------------------------------

test('changing location closes the open panels', () => {
    const g = code(body('function goToLocation(index)'));
    assert.match(g, /closeAllPanels\(\)/);
});

test('it closes BEFORE the new location is drawn', () => {
    // Otherwise the stale panel is briefly on screen over the new scene.
    const g = code(body('function goToLocation(index)'));
    const iClose = g.indexOf('closeAllPanels()');
    const iLoad = g.indexOf('loadLocation(currentLocation)');
    assert.ok(iClose !== -1 && iLoad !== -1 && iClose < iLoad);
});

test('only on an ACTUAL change of location', () => {
    // goToLocation(currentLocation) is a legitimate same-place refresh;
    // shutting the student's panel for that would be its own surprise.
    const g = code(body('function goToLocation(index)'));
    assert.match(g, /var from = currentLocation;/);
    // The guard grew a body: the station change now also advances the
    // Rashomon story layer and re-keys the teamShares listener, which are
    // per-station for the same reason the panels are. Pinned on the guard and
    // on closeAllPanels being INSIDE it, not on the one-liner it used to be.
    const guard = g.indexOf('if (currentLocation !== from)');
    assert.ok(guard !== -1, 'the change guard is still there');
    const guardBody = g.slice(guard, g.indexOf('loadLocation(currentLocation)', guard));
    assert.match(guardBody, /closeAllPanels\(\)/,
        'closing panels happens only on an actual change');
    // `from` must be read BEFORE the assignment, or it can never differ.
    const iFrom = g.indexOf('var from = currentLocation');
    const iAssign = g.indexOf('currentLocation = Math.max');
    assert.ok(iFrom !== -1 && iFrom < iAssign,
        'the previous index must be captured before it is overwritten');
});

// ---------------------------------------------------------------------------
// The regression the fix could have caused — the reason it is not in
// loadLocation, where the defect first showed.
// ---------------------------------------------------------------------------

test('loadLocation itself does NOT close panels', () => {
    // The audit's first suggestion. toggleLanguage calls
    // loadLocation(currentLocation) to redraw the scene, so closing there
    // would shut the panel on every EN/EL tap and undo the repaint-in-place.
    const l = code(body('function loadLocation(index)'));
    assert.ok(!/closeAllPanels/.test(l),
        'closing here would fire on the language toggle too');
});

test('the language toggle still repaints instead of closing', () => {
    // An earlier fix's guarantee, restated as a regression guard: the two fixes touch
    // the same redraw path and must not cancel each other.
    const t = code(body('window.toggleLanguage = function()'));
    assert.match(t, /refreshOpenPanels\(\)/);
    assert.ok(!/closeAllPanels/.test(t));
});

test('the toggle reaches loadLocation without passing through goToLocation', () => {
    // If it were ever routed through goToLocation, the same-location guard is
    // the only thing keeping the panel open. Pin the call it actually makes.
    const t = code(body('window.toggleLanguage = function()'));
    assert.match(t, /loadLocation\(currentLocation\)/);
    assert.ok(!/goToLocation\(/.test(t));
});

// ---------------------------------------------------------------------------
// Navigation still works.
// ---------------------------------------------------------------------------

test('every navigation path goes through goToLocation', () => {
    // The fix only covers what routes through it. Since 7 Dec 2026 the AR
    // view has no Next or Previous of its own (they are on the station
    // page); window.nextLocation is the page's one station change in place.
    const nav = code(body('window.nextLocation = function()'));
    assert.match(nav, /goToLocation\(/);
    const callers = (code(SRC).match(/goToLocation\(/g) || []).length;
    // The definition plus nextLocation.
    assert.ok(callers >= 2, 'unexpected number of goToLocation references: ' + callers);
    assert.ok(!/navLocation/.test(code(SRC)), 'no Next/Previous button left to call navLocation');
});

test('nextLocation still does not wrap past the last location', () => {
    // Established by an earlier row; the fix must not disturb it.
    const nav = code(body('window.nextLocation = function()'));
    assert.match(nav, /goToLocation\(Math\.min\(currentLocation \+ 1, locations\.length - 1\)\)/);
});

test('the decision system still learns the new index', () => {
    // It sits next to the new line; losing it would desync the decision
    // modal from the location.
    const g = code(body('function goToLocation(index)'));
    assert.match(g, /decisionSystem\.locationIndex = currentLocation/);
});

test('the clamp survives', () => {
    // A ?location=-1 deep link used to crash here.
    const g = code(body('function goToLocation(index)'));
    assert.match(g, /Math\.max\(0, Math\.min\(locations\.length - 1, index\)\)/);
});
