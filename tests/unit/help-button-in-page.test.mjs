// Help follows the student at every width.

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const APP = appSource();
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
    const at = CSS.indexOf('#student-help-btn {');
    assert.notEqual(at, -1, 'the phone rule for "Need help?"');
    const rule = CSS.slice(at, CSS.indexOf('}', at));
    assert.doesNotMatch(rule, /position: (fixed|absolute)/);
    assert.match(rule, /min-height: 44px;/);
});

test('a wide screen keeps help in the page too', () => {
    const at = INDEX.indexOf('<button id="student-help-btn"');
    assert.notEqual(at, -1);
    const tag = INDEX.slice(at, INDEX.indexOf('">', at));
    assert.doesNotMatch(tag, /position: (fixed|absolute)/);
    assert.match(tag, /data-i18n-aria-label="a11y\.needHelp"/);
});
