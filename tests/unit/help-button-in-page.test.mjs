/**
 * "Need help?" on a phone sits in the page, where it covers nothing.
 *
 * What was wrong: the student app's "Need help?" button (index.html
 * #student-help-btn) floated, position:fixed, in the screen's bottom-left
 * corner, 29 px tall. On a phone that corner is content: it covered option C
 * of a decision, the word bank on the writing screen, the text-size buttons
 * on Team Setup and the edge of Continue.
 *
 * How it was seen: the user test of 2 December 2026 (FINDINGS.md B11,
 * p3-12, p6-39, p6-43), students on a 390 x 844 phone.
 *
 * The fix: app.js _relocateChromeIntoScreen, which already moves the timer
 * and the language switch into each screen's banner, moves "Need help?" to
 * the end of the active screen's content (on the writing screen, the end of
 * .writing-content, ahead of the room kept for the Submit bar). Up to 900 px
 * wide app-styles.css makes it an ordinary button in the page there, 44 px
 * tall. A wider screen keeps it floating in its corner, as before: none of
 * its new ancestors makes a containing block for a fixed element.
 *
 * Fails against the unmodified tree: 4 of 5.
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
const CSS = read('ar-app/app-styles.css');
const INDEX = read('ar-app/index.html');

/** A method of the App class, brace-matched, as a function of (document, window, screen). */
function relocate() {
    const sig = '_relocateChromeIntoScreen(screen) {';
    const at = APP.indexOf(sig);
    assert.notEqual(at, -1, '_relocateChromeIntoScreen moved: re-point this test');
    let i = at + sig.length, depth = 1;
    for (; i < APP.length && depth; i++) {
        if (APP[i] === '{') depth++;
        else if (APP[i] === '}') depth--;
    }
    return new Function('document', 'window', 'screen', APP.slice(at + sig.length, i - 1));
}

/** Just enough DOM: elements with children, appendChild that moves, and a selector map. */
function node(name, selectors = {}) {
    const n = {
        name, children: [], parentElement: null, style: {},
        appendChild(c) {
            if (c.parentElement) c.parentElement.children.splice(c.parentElement.children.indexOf(c), 1);
            c.parentElement = n;
            n.children.push(c);
            return c;
        },
        get lastElementChild() { return n.children[n.children.length - 1] || null; },
        querySelector: (sel) => selectors[sel] || null,
    };
    return n;
}
function page() {
    const body = node('body');
    const help = node('help');
    const lang = node('lang');
    body.appendChild(lang);
    body.appendChild(help);
    const document = { body, getElementById: (id) => ({ 'student-help-btn': help, 'language-toggle-btn': lang })[id] || null };
    return { document, body, help };
}

test('on the writing screen it goes to the end of .writing-content', () => {
    const { document, help } = page();
    const content = node('writing-content');
    content.appendChild(node('form'));
    content.appendChild(node('writing-actions'));
    const screen = node('writing-screen', { '.writing-content': content, '.lang-toggle-slot': node('slot') });
    screen.appendChild(content);
    relocate()(document, {}, screen);
    assert.equal(help.parentElement, content);
    assert.equal(content.lastElementChild, help);
});

test('on any other screen it goes to the end of the screen', () => {
    const { document, help } = page();
    const screen = node('completion-screen');
    screen.appendChild(node('completion-content'));
    relocate()(document, {}, screen);
    assert.equal(help.parentElement, screen);
    assert.equal(screen.lastElementChild, help);
});

test('it follows the student from screen to screen, once each', () => {
    const { document, help } = page();
    const a = node('scenario-screen');
    const b = node('ar-screen');
    a.appendChild(node('list'));
    b.appendChild(node('content'));
    const fn = relocate();
    fn(document, {}, a);
    fn(document, {}, a);
    assert.equal(a.children.filter((c) => c === help).length, 1);
    fn(document, {}, b);
    assert.equal(help.parentElement, b);
    assert.equal(a.children.includes(help), false);
});

test('up to 900 px it is a 44 px button in the page, not over it', () => {
    const at = CSS.indexOf('@media (max-width: 900px) {\n    #student-help-btn {');
    assert.notEqual(at, -1, 'the phone rule for "Need help?"');
    const rule = CSS.slice(at, CSS.indexOf('}', at));
    assert.match(rule, /position: static !important;/, 'the inline position:fixed must lose');
    assert.match(rule, /min-height: 44px;/);
});

test('a wider screen keeps the corner it had', () => {
    // The markup is unchanged: fixed, bottom-left, named in both languages.
    const at = INDEX.indexOf('<button id="student-help-btn"');
    assert.notEqual(at, -1);
    const tag = INDEX.slice(at, INDEX.indexOf('">', at));
    assert.match(tag, /position: fixed;/);
    assert.match(tag, /left: 12px;/);
    assert.match(tag, /data-i18n-aria-label="a11y\.needHelp"/);
});
