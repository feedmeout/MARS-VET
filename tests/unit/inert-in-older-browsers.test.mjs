/**
 * The page behind an open card does not answer, in every browser we support.
 *
 * A confirmation, a form or the review before sending marks the rest of the page
 * `inert`. Chrome knows that attribute from 102 and Safari from 15.5. In an older
 * one it did nothing: with "End the session?" open, every button behind it still
 * worked, and Tab went on into the page. js/shared/mv-core.js, which every page
 * loads first, now stands in for it there, and only there.
 *
 * Fails against the unmodified tree: 1 of 2 (a browser that knows it had, and has,
 * nothing added).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd, MV_CORE } from './source.mjs';

/** The shared file on a page of a browser that knows `inert`, or does not. */
function page(known) {
    const added = [], heard = {};
    class HTMLElement {}
    if (known) HTMLElement.prototype.inert = false;
    loadUmd(MV_CORE, { HTMLElement, document: {
        createElement: (tag) => ({ tag }), head: { appendChild: (el) => added.push(el) },
        addEventListener: (type, run, capture) => { heard[type] = { run, capture }; } } });
    const focus = (inside) => {
        const el = { blurred: false, blur() { this.blurred = true; }, closest: (s) => (s === '[inert]' && inside ? {} : null) };
        heard.focusin?.run({ target: el });
        return el.blurred;
    };
    return { added, heard, focus };
}

test('Chrome 90 and Safari 15: the page behind a card takes no tap and no focus', () => {
    const old = page(false);
    assert.equal(old.added.length, 1);
    assert.equal(old.added[0].tag, 'style');
    assert.match(old.added[0].textContent, /^\[inert\], \[inert\] \* \{ pointer-events: none !important;/);
    assert.equal(old.heard.focusin.capture, true);
    assert.equal(old.focus(true), true, 'a control behind the card gives the focus up');
    assert.equal(old.focus(false), false, 'the card keeps it');
});

test('a browser that knows inert has nothing added', () => {
    const now = page(true);
    assert.deepEqual(now.added, []);
    assert.equal(now.heard.focusin, undefined);
});
