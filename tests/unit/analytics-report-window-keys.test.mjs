/**
 * The report window of the analytics page works from the keyboard.
 *
 * "View report" opened a window over the page, but the focus stayed on the
 * button behind it and Escape did nothing: only the × closed it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../ar-app/js/pages/analytics-dashboard/controller.js', import.meta.url), 'utf8');
const START = SRC.indexOf('        function openSubmissionModal(index) {');
const CLOSE = SRC.indexOf('        function closeSubmissionModal() {');
const KEYS = SRC.indexOf('        function onSubmissionModalKey(e) {');
const PART = SRC.slice(START, SRC.indexOf('\n        }\n', Math.max(CLOSE, KEYS)) + 11);

function page() {
    const keys = new Set();
    const doc = {
        activeElement: null,
        addEventListener: (type, fn) => { if (type === 'keydown') keys.add(fn); },
        removeEventListener: (type, fn) => { keys.delete(fn); },
        contains: () => true,
        getElementById: (id) => els[id] || (els[id] = { style: {}, querySelector: () => null }),
    };
    const button = (name) => ({ name, focus() { doc.activeElement = this; } });
    const view = button('View report');
    const close = button('×');
    const last = button('Close');
    const els = { 'grading-modal': {
        style: { display: 'none' }, querySelector: () => close, querySelectorAll: () => [close, last],
        contains: (el) => el === close || el === last,
    } };
    doc.activeElement = view;
    const MV = { html: { opener: () => doc.activeElement } };
    const api = new Function('document', 'MV', 'tdT', 'tdRoleName', 'tdStoriesHtml', 'tdDateTime',
        `let currentViewedSubmission = null; const currentSubmissions = [{ teamName: 'Team A', content: 'Text' }];
        ${PART}
        return { open: openSubmissionModal, close: closeSubmissionModal };`)(doc, MV, (k) => k, () => 'Recorder', () => '', () => '');
    return {
        ...api, doc, view, closeBtn: close, lastBtn: last, keys,
        shown: () => els['grading-modal'].style.display,
        press: (key, shiftKey = false) => {
            let stopped = false;
            [...keys].forEach((fn) => fn({ key, shiftKey, preventDefault() { stopped = true; } }));
            return stopped;
        },
    };
}

test('the focus goes into the window, Tab goes round inside it and Escape closes it', () => {
    const p = page();
    p.open(0);
    assert.equal(p.shown(), 'flex');
    assert.equal(p.doc.activeElement, p.closeBtn, 'the focus is on the ×');
    assert.equal(p.press('Tab'), false, 'inside the window Tab is the browser\'s own');
    p.press('Tab', true);
    assert.equal(p.doc.activeElement, p.lastBtn, 'back from the × is the last button');
    p.press('Tab');
    assert.equal(p.doc.activeElement, p.closeBtn, 'on from the last button is the ×');
    p.doc.activeElement = p.view;
    p.press('Tab');
    assert.equal(p.doc.activeElement, p.closeBtn, 'from the page behind, Tab comes back in');
    p.press('Escape');
    assert.equal(p.shown(), 'none');
    assert.equal(p.doc.activeElement, p.view, 'the focus is back on "View report"');
    assert.equal(p.keys.size, 0, 'no key is watched while the window is closed');
});

test('the × closes the window the same way', () => {
    const p = page();
    p.open(0);
    p.close();
    assert.equal(p.shown(), 'none');
    assert.equal(p.doc.activeElement, p.view);
    assert.equal(p.keys.size, 0);
});
