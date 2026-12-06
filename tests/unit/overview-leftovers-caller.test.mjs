/**
 * The headers on the two inert Overview renderers named a caller
 * that does not call them.
 *
 * overview-leftovers rewrote the headers of renderOverviewGlance and
 * updateSystemStatistics to say why the dead functions are still in the
 * file: "Kept only because mcInit still calls it", with the instruction to
 * delete the calls from mcInit together with the functions. mcInit contains
 * neither name. The only two calls sit in the
 * `document.addEventListener('DOMContentLoaded', () => {…})` handler below
 * the functions ("Update statistics from loaded scenarios"). Whoever
 * followed the header would look in mcInit, find nothing, and either leave
 * two dangling calls in the DOMContentLoaded handler (ReferenceError at
 * page load, breaking the rest of that init block) or conclude the
 * functions are unreferenced. overview-leftovers case 4 pinned the
 * false sentence.
 *
 * OBSERVED by brace-matching `function mcInit() {` (no match for either
 * name in its body) and enumerating every `updateSystemStatistics()` /
 * `renderOverviewGlance()` call in hub.html: two, both inside the
 * DOMContentLoaded handler.
 *
 * FIXED: both headers name the DOMContentLoaded init handler as the caller
 * and point the deletion instruction at its two calls; the r43 pin is
 * rewritten to the true caller.
 *
 * DELIBERATELY NOT DONE: the functions and their two calls are still not
 * deleted — that remains a change for whoever next edits that init block.
 *
 * Fails against the unmodified tree: 1 of 4.
 * (Case 3. Cases 1 and 2 are the premise, case 4 the preservation check.)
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

/** A block's source, brace-matched from the first `{` at or after `from`. */
function bracedFrom(from) {
    const open = HUB.indexOf('{', from);
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') {
            depth--;
            if (depth === 0) return { open, close: i, src: HUB.slice(open, i + 1) };
        }
    }
    throw new Error('unbalanced braces');
}

/** The run of `//` comment lines immediately above a signature, unwrapped. */
function headerCommentAbove(sig) {
    const at = HUB.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    const lines = HUB.slice(0, at).split('\n');
    lines.pop();
    const out = [];
    while (lines.length && /^\s*\/\//.test(lines[lines.length - 1])) out.unshift(lines.pop());
    return out.map((l) => l.replace(/^\s*\/\/\s?/, '')).join(' ').replace(/\s+/g, ' ');
}

const CALLS = ['updateSystemStatistics();', 'renderOverviewGlance();'];

test('case 1 (premise): mcInit calls neither function', () => {
    const at = HUB.indexOf('function mcInit() {');
    assert.notEqual(at, -1, 'mcInit moved');
    const { src } = bracedFrom(at);
    for (const call of CALLS) assert.ok(!src.includes(call.slice(0, -3)), 'mcInit does not call ' + call);
});

test('case 2 (premise): the only calls sit inside the DOMContentLoaded init handler', () => {
    for (const call of CALLS) {
        const positions = [];
        for (let i = HUB.indexOf(call); i !== -1; i = HUB.indexOf(call, i + 1)) positions.push(i);
        assert.equal(positions.length, 1, call + ' is called from exactly one place');
        const handlerAt = HUB.lastIndexOf("document.addEventListener('DOMContentLoaded', () => {", positions[0]);
        assert.notEqual(handlerAt, -1);
        const { open, close } = bracedFrom(handlerAt + "document.addEventListener('DOMContentLoaded', () => ".length);
        assert.ok(open < positions[0] && positions[0] < close, call + ' is inside that handler');
    }
});

test('case 3: both headers name the real caller, not mcInit', () => {
    for (const sig of ['function renderOverviewGlance() {', 'function updateSystemStatistics() {']) {
        const header = headerCommentAbove(sig);
        assert.ok(!/mcInit/.test(header), sig + ': mcInit does not call it');
        assert.match(header, /DOMContentLoaded init handler[^.]*still calls/,
            sig + ': the header must name the handler that does');
    }
});

test('case 4 (preserved): the rest of the earlier header holds', () => {
    for (const sig of ['function renderOverviewGlance() {', 'function updateSystemStatistics() {']) {
        const header = headerCommentAbove(sig);
        assert.match(header, /Overview tab/);
        assert.match(header, /removed/);
        assert.match(header, /returns at its (first )?guard on every call/);
    }
    assert.match(HUB, /window\.renderOverviewGlance = renderOverviewGlance;/,
        'the window export the glance header still mentions');
});
