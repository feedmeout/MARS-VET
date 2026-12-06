/**
 * The two AR arms were counted with different instruments.
 *
 * station_content_delivered is the event la-module calls "RESEARCH CRITICAL …
 * records what content was shown based on condition". Measured on the
 * emulator, one student per arm, arriving at one station and then tapping the
 * language toggle three times:
 *
 *                            arrival   after 3 EN/EL taps
 *   AR_SYMMETRIC  before        2              5
 *   AR_SYMMETRIC  after         1              1
 *   AR_ASYMMETRIC after         1              1
 *
 * Two independent causes.
 *
 * 1. THE REPAINT OBSERVER RAN IN AN ARM IT DOES NOT RENDER FOR.
 *    briefing-v2 overrides renderAsymmetricConditionContent and nothing else,
 *    so `.bv2-card` is a thing only the ASYMMETRIC arm produces.
 *    renderSymmetricConditionContent lives in app.js and never makes one —
 *    so the observer's `already the new card` guard could never be satisfied
 *    in the symmetric arm, and the first paint of every symmetric station
 *    triggered one extra showRoleActions(), which logs the event
 *    unconditionally on entry. __bv2Tried capped it at two rather than
 *    looping, which is why it read as stable rather than broken. The comment
 *    above that function asserted the opposite ("we never double-fire
 *    showRoleActions()'s research tracking"); it reasoned only about the
 *    asymmetric case the file was written for.
 *
 * 2. THE LANGUAGE TOGGLE WAS TREATED AS ARRIVING AT A STATION.
 *    renderCurrentLocation wraps its lifecycle block in
 *    `if (!this._retranslating)` because the fix established that an EN/EL tap is
 *    "A TRANSLATION PASS, NOT A LIFECYCLE EVENT" — but showRoleActions() is
 *    called from OUTSIDE that block. So every tap re-logged the delivery in
 *    both arms, and in the asymmetric arm also re-logged
 *    cases_exclusive_info_viewed per held role. The students are Greek; the
 *    toggle is not a rare action.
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
const APP = read('ar-app/app.js');
const BV2 = read('ar-app/js/briefing-v2.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

// ── 1. the observer that ran in the wrong arm ────────────────────────────

test('the repaint observer only fires in the arm this module renders', () => {
    const b = code(BV2);
    const at = b.indexOf('var obs = new MutationObserver(function () {');
    assert.notEqual(at, -1, 'the observer must still exist');
    const fn = b.slice(at, b.indexOf('});', at));
    assert.match(fn, /if \(!isAsymmetricArm\(\)\) return;/);
    // Before anything else it might do — in particular before the
    // showRoleActions() call that carries the logging.
    assert.ok(fn.indexOf('isAsymmetricArm()') < fn.indexOf('showRoleActions'));
});

test('the arm is read at call time, not captured at install time', () => {
    // ConditionSystem hydrates from storage and can be corrected later by an
    // authoritative read or a teacher reassignment. A value captured when the
    // observer was installed would be the wrong one for exactly the students
    // whose arm arrived late.
    const b = code(BV2);
    const at = b.indexOf('function isAsymmetricArm() {');
    assert.notEqual(at, -1);
    const fn = b.slice(at, b.indexOf('\n  }', at));
    assert.match(fn, /window\.ConditionSystem\.isAsymmetric\(\)/);
    assert.ok(!/var\s+\w+\s*=\s*isAsymmetricArm\(\)/.test(b),
        'the result must not be cached into a variable at load');
});

test('not knowing the arm counts as NOT asymmetric', () => {
    // Being wrong that way costs a briefing its new rendering; being wrong
    // the other way costs a duplicated research event, and only one of those
    // is recoverable afterwards.
    const b = code(BV2);
    const at = b.indexOf('function isAsymmetricArm() {');
    const fn = b.slice(at, b.indexOf('\n  }', at));
    assert.match(fn, /catch \(e\) \{\s*return false;/);
    assert.match(fn, /typeof window\.ConditionSystem\.isAsymmetric === 'function'/);
});

test('the premise — only the asymmetric renderer makes a .bv2-card', () => {
    // The whole reason the guard was never satisfied in the symmetric arm.
    // If app.js ever starts emitting one, the fix should be revisited.
    assert.match(code(BV2), /var html = '<div class="bv2-card"/,
        'briefing-v2 is the only producer');
    // Anchored on the symmetric renderer's own body. app.js names bv2-card
    // twice — once in a comment and once in `innerContent.indexOf(...)`,
    // which DETECTS a card briefing-v2 produced — and a whole-file search
    // reads either of those as a producer.
    const b = code(APP);
    const at = b.indexOf('renderSymmetricConditionContent(location) {');
    assert.notEqual(at, -1, 'the symmetric renderer must still exist');
    const fn = b.slice(at, b.indexOf('\n    }', at));
    assert.ok(!/bv2-card/.test(fn),
        'the symmetric renderer must still not produce a bv2-card — if it '
        + 'starts to, the observer guard becomes unnecessary rather than wrong');
});

// ── 2. the language toggle ───────────────────────────────────────────────

test('neither delivery tracker fires on a translation pass', () => {
    const b = code(APP);
    const hits = b.match(/if \(window\.LA && window\.LA\.isActive && !this\._retranslating\) \{\s*window\.LA\.trackStationContentDelivery\(/g) || [];
    assert.equal(hits.length, 2, 'both the symmetric and the asymmetric branch');
    assert.ok(!/if \(window\.LA && window\.LA\.isActive\) \{\s*window\.LA\.trackStationContentDelivery\(/.test(b),
        'no unguarded call is left');
});

test('nor does the exclusive-info tracker', () => {
    const b = code(BV2);
    assert.match(b, /if \(window\.CASES && app\.casesEnabled && !app\._retranslating\) \{/);
    assert.ok(!/if \(window\.CASES && app\.casesEnabled\) \{/.test(b),
        'the unguarded form must be gone');
});

test('the premise — _retranslating really does mark a language repaint', () => {
    // Pinned because both fixes above are worthless if the flag stops
    // meaning what the fix made it mean, and nothing else in either file says so.
    const b = code(APP);
    assert.match(b, /this\._retranslating = true;/);
    assert.match(b, /this\._retranslating = false;/);
    assert.match(b, /if \(!this\._retranslating\) \{/,
        'renderCurrentLocation still gates its own lifecycle block on it');
});

test('the rendering itself is NOT suppressed — only the logging', () => {
    // A language tap must still repaint the copy; that is the entire point of
    // the tap. Only the research events are suppressed.
    const b = code(APP);
    const at = b.indexOf('showRoleActions() {');
    assert.notEqual(at, -1);
    const fn = b.slice(at, at + 4000);
    assert.ok(!/^\s*if \(this\._retranslating\) return;/m.test(fn),
        'showRoleActions must still run and redraw the card');
});
