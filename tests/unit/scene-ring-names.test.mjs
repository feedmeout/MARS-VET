/**
 * A ring on the AR scene is named by its number, not by its answer.
 *
 * Each numbered ring of the AR overlay (js/ar-overlay.js, .arov-hotspot) has the aria-label ringName(f): "Clue 3" /
 * "Στοιχείο 3", the findings card's own words, built at render and refreshed on a language switch. The scene shows only the
 * number and the student's task is to find out what the clue is, so a screen reader must not announce the answer ("Inspect
 * fault 3: Worn door gasket on bottom edge") before the student looks. The findings card says what the clue is once it is
 * opened. Display only: what is logged on a tap is unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readSource(resolve(here, '..', '..', 'ar-app', rel), 'utf8');
const OVERLAY = read('js/ar-overlay.js');
const VIEWER = read('scene-viewer.html');

function ringName(lang, n) {
    const at = OVERLAY.indexOf('function ringName(f) {');
    assert.notEqual(at, -1, 'ringName is gone: re-point this test');
    const src = OVERLAY.slice(at, OVERLAY.indexOf('\n', at));
    const ctx = { S: { lang } };
    vm.createContext(ctx);
    vm.runInContext(src + '\nthis.out = ringName({ n: ' + n + ', label: { en: "Worn door gasket", el: "Φθαρμένο λάστιχο" }, id: "gasket" });', ctx);
    return ctx.out;
}

test('a ring is "Clue 3" in English and "Στοιχείο 3" in Greek, whatever its label', () => {
    assert.equal(ringName('en', 3), 'Clue 3');
    assert.equal(ringName('el', 3), 'Στοιχείο 3');
});

test('the name is set from ringName at build and on a language switch, never from the label', () => {
    assert.doesNotMatch(OVERLAY, /'Inspect fault '|'Εξέτασε το εύρημα '/, 'the old name, label and all, as a string');
    assert.match(OVERLAY, /b\.setAttribute\('aria-label', ringName\(f\)\);/);
    assert.match(OVERLAY, /f\.dom\.hotspot\.setAttribute\('aria-label', ringName\(f\)\);/);
    assert.equal((OVERLAY.match(/hotspot\.setAttribute\('aria-label'|b\.setAttribute\('aria-label'/g) || []).length, 2, 'no third writer');
});

test('"Clue" and "Στοιχείο" are the findings card\'s own words', () => {
    assert.match(VIEWER, /findClue: 'Clue',/);
    assert.match(VIEWER, /findClue: 'Στοιχείο',/);
});
