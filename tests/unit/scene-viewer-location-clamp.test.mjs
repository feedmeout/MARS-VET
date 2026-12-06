/**
 * The scene viewer never clamped the ?location= deep-link index, and -1
 * crashed it.
 *
 * Two halves, both needed:
 *
 *   var startLocation = parseInt(params.get('location'), 10) || 0;
 *
 * `|| 0` only catches NaN. parseInt('-1', 10) is -1, which is perfectly
 * truthy, so a negative sailed through. Then:
 *
 *   currentLocation = index % locations.length;
 *   var loc = locations[currentLocation];
 *   ... loc.name
 *
 * JavaScript's % PRESERVES THE SIGN: -1 % 3 === -1. locations[-1] is
 * undefined and the next line throws on loc.name. A shared or mistyped
 * ?location=-1 link crashed the viewer on load.
 *
 * THE MODULO WAS NOT WRAP-AROUND, which is why replacing it is safe: every
 * in-app caller already comes through goToLocation, which clamps with
 * Math.max(0, Math.min(length - 1, index)), and both nav buttons clamp again
 * themselves. The deep link was the only path that could reach it
 * out-of-range. Clamping matches the convention already in scene-viewer.html rather
 * than inventing a second one.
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
// Comment-stripped copy, for the proximity assertions below. A span limit
// measured in characters counts explanatory comments too, so a later fix that
// documents itself between two pinned lines fails a check about the CODE.
// The fix hit exactly that: it added a paragraph to goToLocation explaining why
// the panel close lives there, and pushed the clamp more than 400 characters
// from the loadLocation call it still correctly precedes.
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// The two expressions under test, lifted verbatim from the page so the test
// cannot drift from what ships. Both are single lines, so a regex locator is
// honest here — and each is asserted to have been found.
function parseStartLocation(raw) {
    const line = SRC.match(/var startLocation = ([^;]+);/);
    assert.ok(line, 'the startLocation expression must still exist');
    const _rawStart = parseInt(raw, 10);
    // eslint-disable-next-line no-new-func
    return new Function('_rawStart', 'isFinite', `return ${line[1]};`)(_rawStart, isFinite);
}

function clampIndex(index, length) {
    // Scoped to loadLocation's body. goToLocation contains a BYTE-IDENTICAL
    // clamp, so an unscoped regex matched that pre-existing line instead and
    // the cases below passed with the fix reverted — testing code that was
    // already correct while claiming to test the fix.
    const start = SRC.indexOf('function loadLocation(index)');
    assert.notEqual(start, -1, 'loadLocation must still exist');
    const body = SRC.slice(start, start + 1400);
    const line = body.match(/currentLocation = (Math\.max\(0, Math\.min\(locations\.length - 1, index\)\));/);
    assert.ok(line, 'loadLocation must clamp rather than use a modulo');
    // eslint-disable-next-line no-new-func
    return new Function('index', 'locations', 'Math', `return ${line[1]};`)(
        index, { length }, Math);
}

test('a negative deep link no longer produces a negative index', () => {
    // The finding, at the parse step.
    assert.equal(parseStartLocation('-1'), 0);
    assert.equal(parseStartLocation('-99'), 0);
});

test('the OLD expression really did let -1 through', () => {
    // Establishes the bug rather than asserting it from memory: `|| 0` catches
    // NaN and 0, never a negative.
    const old = (raw) => parseInt(raw, 10) || 0;
    assert.equal(old('-1'), -1, 'which is exactly what reached the modulo');
});

test('the OLD modulo turned that into an out-of-range lookup', () => {
    // JavaScript's % keeps the sign, so the modulo was never a safe wrap.
    assert.equal(-1 % 3, -1);
    const locations = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
    assert.equal(locations[-1 % locations.length], undefined,
        'and reading .name off that is the crash');
});

test('the clamp keeps every index inside the array', () => {
    const cases = [[-5, 3, 0], [-1, 3, 0], [0, 3, 0], [1, 3, 1], [2, 3, 2],
                   [3, 3, 2], [999, 3, 2], [0, 1, 0], [7, 1, 0]];
    for (const [index, length, expected] of cases) {
        assert.equal(clampIndex(index, length), expected,
            `index ${index} of ${length} must clamp to ${expected}`);
    }
});

test('an over-large deep link lands on the LAST location, not the first', () => {
    // A behaviour change worth stating: the modulo sent ?location=999 back to
    // location 0, which reads as "the link worked" when it did not. Clamping
    // to the last is what someone reading the URL expects, and matches
    // goToLocation.
    assert.equal(clampIndex(999, 3), 2);
});

test('non-numeric and empty params still fall back to the first location', () => {
    for (const raw of ['abc', '', 'null', undefined]) {
        assert.equal(parseStartLocation(raw), 0, `${raw} must fall back to 0`);
    }
});

test('a fractional param truncates rather than breaking the lookup', () => {
    // parseInt already truncates a fraction; pinned because a Number() rewrite would
    // produce 2.7 and index the array with a fraction.
    assert.equal(parseStartLocation('2.7'), 2);
});

test('in-app navigation still clamps at its own call sites', () => {
    // The reason replacing the modulo is safe — and it must stay true, or the
    // clamp in loadLocation becomes the only thing standing between a nav
    // button and an out-of-range index.
    // The window was 400 chars until the fix put the story-layer advance and the
    // teamShares re-arm between the clamp and the delegate. Both are still in
    // the same function and still in that order — which is what the test pins.
    const clamp = CODE.indexOf('currentLocation = Math.max(0, Math.min(locations.length - 1, index));');
    assert.ok(clamp !== -1, 'goToLocation must still clamp');
    const load = CODE.indexOf('loadLocation(currentLocation);', clamp);
    assert.ok(load !== -1 && load > clamp, 'and clamp before delegating');
    assert.match(SRC, /goToLocation\(Math\.min\(currentLocation \+ 1, locations\.length - 1\)\)/,
        'the next-location button must still clamp too');
});

test('no modulo indexing remains in the location path', () => {
    // The scan that stops it coming back.
    assert.ok(!/currentLocation = index % locations\.length/.test(SRC),
        'the sign-preserving modulo must be gone');
});
