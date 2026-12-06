/**
 * Two architecture docs still said the paper micro-survey flush
 * "stops at the first failure".
 *
 * The fix changed _flushPass() so a rejected write ('failed' — typically a
 * create that already landed and is permission-denied on retry) no longer
 * ends the pass; only a 'timeout' does (flush-denied-and-overlap pins
 * the behaviour). docs/architecture/08-pwa-offline.md and
 * docs/architecture/06-research-analytics.md each describe that retry rule
 * and were not updated, so a reader of either was told the flush blocks
 * behind any rejected document — the very behaviour the fix removed. The
 * neighbouring questionnaire paragraph in 08 already said "first timeout".
 *
 * Fixed: both rows describe the timeout-only stop and say a rejected
 * document is skipped while the rest are still attempted. No code changed.
 *
 * Fails against the unmodified tree: 2 of 3.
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

const PMS = read('ar-app/components/paper-micro-survey.js');
const PWA = read('docs/architecture/08-pwa-offline.md');
const RA = read('docs/architecture/06-research-analytics.md');

/** The paragraph of a doc that describes flushUnsynced(). */
function flushRow(doc) {
    const at = doc.indexOf('`flushUnsynced()`');
    assert.notEqual(at, -1, 'the doc must still describe flushUnsynced()');
    return doc.slice(at, at + 400).replace(/\s+/g, ' ');
}

test('the premise — _flushPass stops only on a timeout', () => {
    const at = PMS.indexOf('async _flushPass() {');
    assert.notEqual(at, -1);
    const body = PMS.slice(at, PMS.indexOf('return sent;', at));
    const breaks = body.match(/\bbreak;/g) || [];
    assert.equal(breaks.length, 1, 'one exit from the loop');
    assert.match(body, /if \(outcome === 'timeout'\) break;/);
    assert.ok(!/outcome === 'failed'\) break/.test(body), 'a rejection does not end the pass');
});

test('08-pwa-offline.md describes the timeout-only stop', () => {
    const row = flushRow(PWA);
    assert.ok(!/stopping at the first failure/.test(row), 'a rejected write no longer stops the pass');
    assert.match(row, /stopping at the first timeout/);
    assert.match(row, /rejected write/, 'and says what happens to a rejection');
});

test('06-research-analytics.md describes the timeout-only stop', () => {
    const row = flushRow(RA);
    assert.ok(!/stopping at the first\s+failure/.test(row), 'a rejected write no longer stops the pass');
    assert.match(row, /stopping at the first timeout/);
    assert.match(row, /permission-denied\) document is skipped/, 'and says what happens to a rejection');
});
