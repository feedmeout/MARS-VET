/**
 * "Your profile" and the progress page count the same scenarios.
 *
 * The profile panel counted the training mission of week 0 as a completed scenario. The
 * progress page, which the panel links to, leaves it out of every figure. After the training and
 * one story the panel read "2 scenarios completed" and the page "1 Scenarios"; after the training
 * alone, "1 scenario completed" and 0.
 *
 * The test runs the real panel over the real rule for a practice scenario.
 *
 * Fails against the unmodified tree: 2 of 3 (the last test passes both ways).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadUmd, MV_CORE } from './source.mjs';

/** The panel's text on a phone that has finished `done`. */
function panel(done) {
    const body = { innerHTML: '' };
    const store = { 'marsvet-completed-scenarios': JSON.stringify(done), 'marsvet-team': '{"teamName":"Team 1"}' };
    const element = () => ({ textContent: '', setAttribute() {}, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} } });
    const page = loadUmd([MV_CORE, 'ar-app/js/condition-system.js', 'ar-app/js/pages/index/me-panel.js'], {
        localStorage: { getItem: (k) => store[k] ?? null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        addEventListener() {}, setTimeout() {},
        document: { readyState: 'complete', addEventListener() {}, querySelectorAll: () => [],
            getElementById: (id) => (id === 'me-body' ? body : element()) }
    });
    page.renderMePanel();
    return body.innerHTML.match(/(\d+ scenarios? completed)/)?.[1];
}

test('the training mission is not one of the completed scenarios', () => {
    assert.equal(panel(['week0-ministry-01', 'tourism-01']), '1 scenario completed');
});

test('after the training alone nothing is completed yet, as on the progress page', () => {
    assert.equal(panel(['week0-ministry-01']), '0 scenarios completed');
});

test('the stories themselves all count', () => {
    assert.equal(panel(['tourism-01', 'tourism-02', 'my-own-story']), '3 scenarios completed');
});
