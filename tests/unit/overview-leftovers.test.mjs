/**
 * Leftovers of the removed Overview tab presented as live code.
 *
 * The hub's Overview tab was removed (the markup carries the note: the hub
 * lands on My Classes). Three pieces of code kept describing it as present:
 *
 *   - showTab still dispatched `if (tabId === 'overview') renderOverviewGlance()`
 *     — unreachable, because showTab returns at "Tab not found" when no
 *     element carries that id, and none does.
 *   - gotoTab's comment said it was "Used by Overview quick-access cards"; its
 *     real callers are the attention rail's Fix-it action
 *     (teacher-dashboard/attention-queue.js) and the e2e specs.
 *   - renderOverviewGlance renders into #overview-glance and
 *     updateSystemStatistics into #stat-scenarios; neither element exists in
 *     hub.html, so both return at their first guard on every call — yet the
 *     first was headed "the one thing the front screen can show" as if it
 *     still painted anything, and the second "Dynamically compute system
 *     statistics" with the removal admitted only inside the body.
 *
 * OBSERVED: `grep -n 'id="overview"\|overview-glance\|stat-scenarios'` over
 * hub.html finds only the JavaScript references, no markup.
 *
 * FIXED, within the "no dead code presented as live, no comment describing
 * behaviour the code does not have" convention: the unreachable dispatch line
 * is gone, gotoTab's comment names its real callers, and both inert functions
 * now say in their headers that the tab was removed, that they return at
 * their guard, and why they are still here (the DOMContentLoaded init
 * handler still calls both, and renderOverviewGlance is exported on window).
 *
 * The headers named the wrong caller. They said "mcInit still
 * calls it", and case 4 here pinned that sentence; mcInit calls neither. The
 * only two calls sit in the `document.addEventListener('DOMContentLoaded',
 * …)` handler a few hundred lines below the functions, and the deletion
 * instruction has to point there. Case 4 now pins the true caller;
 * overview-leftovers-caller.test.mjs proves it against the source.
 *
 * DELIBERATELY NOT DONE: neither function was deleted. Both are referenced
 * from the DOMContentLoaded init handler, so removing them means removing
 * those calls together — a change for whoever next edits that init block,
 * not a silent deletion from here. Their behaviour (return before touching
 * the DOM) is pinned below so the honest comment stays true.
 *
 * Fails against the unmodified tree: 3 of 5.
 * (Cases 2, 3 and 4. Case 1 is the premise, case 5 the preservation check.)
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

/** A function's source, brace-matched from its signature. */
function fnSource(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    const open = at + sig.length - 1;
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') {
            depth--;
            if (depth === 0) return HUB.slice(at, i + 1);
        }
    }
    throw new Error('unbalanced: ' + sig);
}

/**
 * The run of `//` comment lines immediately above a function signature,
 * unwrapped into one whitespace-normalised line so a phrase can be matched
 * across a line break.
 */
function headerCommentAbove(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    const lines = HUB.slice(0, at).split('\n');
    lines.pop(); // the (indentation of the) signature line itself
    const out = [];
    while (lines.length && /^\s*\/\//.test(lines[lines.length - 1])) out.unshift(lines.pop());
    return out.map((l) => l.replace(/^\s*\/\/\s?/, '')).join(' ').replace(/\s+/g, ' ');
}

test('case 1 (premise): the Overview tab and its panels are not in the markup', () => {
    assert.ok(!/id="overview"/.test(HUB), 'if the Overview tab comes back, this whole pin is moot');
    assert.ok(!/id="overview-glance"/.test(HUB));
    assert.ok(!/id="stat-scenarios"/.test(HUB));
    assert.match(HUB, /Overview tab removed/, 'the removal note above the tab markup must still be there');
});

test('case 2: showTab no longer dispatches on a tab that does not exist', () => {
    const src = fnSource('function showTab(tabId, clickedBtn) {');
    assert.ok(!/tabId === 'overview'/.test(src),
        "showTab returns at 'Tab not found' before this line could ever run");
    // The live dispatches around it are untouched.
    assert.match(src, /tabId === 'content-library'/);
    assert.match(src, /tabId === 'students'/);
    assert.match(src, /tabId === 'admin'/);
});

test('case 3: gotoTab\'s comment names its real callers, not Overview cards', () => {
    const header = headerCommentAbove('function gotoTab(tabId) {');
    assert.ok(!/Overview/.test(header), 'no Overview cards call it — the tab is gone');
    assert.match(header, /attention-queue\.js/, 'the attention rail\'s Fix-it action is the in-app caller');
});

test('case 4: both inert Overview renderers say so in their headers', () => {
    for (const sig of ['function renderOverviewGlance() {', 'function updateSystemStatistics() {']) {
        const header = headerCommentAbove(sig);
        assert.match(header, /Overview tab/, sig + ': the header must name the tab it served');
        assert.match(header, /removed/, sig + ': and say that it was removed');
        assert.match(header, /returns at its (first )?guard on every call/,
            sig + ': and state what the function actually does now');
        assert.match(header, /DOMContentLoaded init handler[^.]*still calls/, sig + ': and why it is still here');
        assert.ok(!/mcInit/.test(header), sig + ': mcInit calls neither');
    }
});

test('case 5 (preserved): updateSystemStatistics returns before touching the DOM', () => {
    // The honest comment is only honest while case 5 holds. (renderOverviewGlance
    // is not lifted: it contains a regex literal with a quote, which the
    // brace-matcher convention says not to lift; its guard is asserted textually.)
    const src = fnSource('function updateSystemStatistics() {');
    const lookups = [];
    const ctx = {
        SCENARIOS_DATA: { hvac: { scenarios: [{ id: 's1', week: 1, locations: [{}] }] } },
        document: { getElementById: (id) => { lookups.push(id); return null; } },
        Object, Set, console,
    };
    vm.createContext(ctx);
    vm.runInContext(src + '\nglobalThis.__f = updateSystemStatistics;', ctx);
    assert.doesNotThrow(() => ctx.__f());
    assert.deepEqual(lookups, ['stat-scenarios'], 'one guard lookup, then return');

    const glance = fnSource('function renderOverviewGlance() {');
    assert.match(glance, /^function renderOverviewGlance\(\) \{\s*const el = document\.getElementById\('overview-glance'\);\s*if \(!el\) return;/,
        'renderOverviewGlance must still return at its first guard');
});
