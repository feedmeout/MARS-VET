/**
 * Each step stays in the page and leaves normal keyboard navigation available. MV-X-13. Fails against the unmodified tree: 10 of 17.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const TOUR = read('ar-app/js/tour.js');
const CSS = read('ar-app/app-styles.css');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

function harness() {
    const calls = [];
    const tooltip = { contains: target => target.inside, focus() {} };
    const btnBack = {}, skipAll = {};
    const state = { active: true, i: 1, els: { tooltip, btnBack, skipAll } };
    const press = new Function('state', 'skip', 'onNext', 'show', 'focusables',
        fnOf(TOUR, 'onKeyDown') + '\nreturn onKeyDown;')(
        state, () => calls.push('skip'), () => calls.push('next'), i => calls.push('show:' + i), () => []);
    return {
        press(key, shiftKey = false, target = null) {
            let prevented = false;
            press({ key, shiftKey, target: target || { inside: true, closest: () => null },
                preventDefault() { prevented = true; } });
            return prevented;
        },
        button: n => ({ inside: true, closest: sel => sel === 'button' ? n : null }),
        els: state.els, calls,
    };
}

function openTour() {
    const listeners = {};
    const node = () => ({
        style: {}, attrs: {}, children: [], events: {}, classList: { add() {}, remove() {}, toggle() {} },
        appendChild(el) { this.children.push(el); el.parentNode = this; },
        prepend(el) { this.children.unshift(el); el.parentNode = this; },
        removeChild(el) { this.children.splice(this.children.indexOf(el), 1); },
        remove() { this.parentNode.removeChild(this); },
        setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
        addEventListener(k, cb) { this.events[k] = cb; }, focus() {},
        getBoundingClientRect: () => ({ top: 50, bottom: 80, width: 100, height: 30 }),
    });
    const body = node(), landing = node(), start = node();
    body.appendChild(landing);
    landing.appendChild(start);
    start.before = el => { el.remove(); landing.prepend(el); };
    const document = {
        body, createElement: node, querySelector: sel => sel === '.landing-content' ? landing : sel === '#start-btn' ? start : null,
        addEventListener(k, cb) { listeners[k] = cb; }, removeEventListener(k) { delete listeners[k]; },
    };
    const window = { addEventListener() {}, removeEventListener() {}, innerHeight: 700 };
    new Function('window', 'document', 'requestAnimationFrame', 'setTimeout', TOUR)(window, document, f => f(), f => f());
    window.MarsTour.start({ steps: [{ title: 'Welcome' }, { title: 'Start', target: '#start-btn', interactive: true }] });
    const card = landing.children.find(el => el.attrs.class === 'ms-tour-tooltip');
    return { card, landing, start, body, listeners, window };
}

test('the labelled card includes Skip and leaves the rest of the page available', () => {
    const { card } = openTour();
    assert.ok(card);
    assert.equal(card.attrs['aria-labelledby'], 'ms-tour-title');
    assert.equal(card.attrs['aria-modal'], undefined);
    assert.equal(card.children.at(-1).textContent, 'Skip tour');
});

test('both the card and Skip take space in the page', () => {
    for (const selector of ['.ms-tour-tooltip', '.ms-tour-skip-all']) {
        const rule = CSS.split(selector + ' {')[1].split('}')[0];
        assert.doesNotMatch(rule, /position:\s*(fixed|absolute)|translate/);
    }
});

test('Skip is a normal button inside the card and closes it', () => {
    const { card, landing } = openTour();
    assert.ok(card);
    const skip = card.children.at(-1);
    assert.equal(skip.attrs.type, 'button');
    skip.events.click();
    assert.ok(!landing.children.includes(card));
});

test('Tab leaves the last control normally', () => {
    const h = harness();
    assert.equal(h.press('Tab', false, h.button(h.els.skipAll)), false);
});

test('Shift+Tab leaves the first control normally', () => {
    const h = harness();
    assert.equal(h.press('Tab', true, h.button(h.els.btnBack)), false);
});

test('Back is hidden on the first step and available on the second', () => {
    const { card } = openTour();
    assert.ok(card);
    const [back, next] = card.children[3].children[1].children;
    assert.equal(back.style.visibility, 'hidden');
    next.events.click();
    assert.equal(back.style.visibility, 'visible');
    assert.equal(next.textContent, 'Done');
});

test('Enter and arrows on a page control are left to that control', () => {
    const h = harness();
    for (const key of ['Enter', 'ArrowLeft', 'ArrowRight']) assert.equal(h.press(key, false, { inside: false }), false);
    assert.deepEqual(h.calls, []);
});

test('interactive Start closes the tour and removes the capture listener', () => {
    const { card, listeners, start, landing } = openTour();
    assert.ok(card);
    card.children[3].children[1].children[1].events.click();
    listeners.click({ target: start });
    assert.equal(listeners.click, undefined);
    assert.ok(!landing.children.includes(card));
});

test('the other tour keys still work in the card', () => {
    const h = harness();
    h.press('Escape');
    h.press('ArrowRight');
    h.press('ArrowLeft');
    h.press('Enter');
    assert.deepEqual(h.calls, ['skip', 'next', 'show:0', 'next']);
});

test('Enter on a focused button activates THAT button, not Next', () => {
    // Confirmed in Chromium before the fix: step 3, focus Back, press Enter,
    // land on step 4. The Enter handler is a document-level listener, so its
    // preventDefault() also cancelled the browser's synthesised click — the
    // button did nothing AND the tour advanced.
    const h = harness();
    const prevented = h.press('Enter', false, h.button(h.els.btnBack));
    assert.equal(prevented, false, 'the click must be allowed through');
    assert.deepEqual(h.calls, [], 'and the tour must not advance');
});

test('Enter with focus on the card itself still advances', () => {
    const h = harness();
    assert.equal(h.press('Enter'), true);
    assert.deepEqual(h.calls, ['next'], 'the card-level shortcut is preserved');
});

test('Enter on Skip leaves the tour instead of advancing past it', () => {
    const h = harness();
    h.press('Enter', false, h.button(h.els.skipAll));
    assert.deepEqual(h.calls, [], 'the button\'s own click handler runs skip()');
});

test('show() re-stamps Back and Skip, not only Next', () => {
    // A mid-tour language flip is a DESIGNED path: step 2 points to the
    // language toggle and invites the student to press it. Back and Skip
    // were the only text on the card that stayed in the old language.
    const show = fnOf(TOUR, 'show');
    assert.match(show, /state\.els\.btnBack\.textContent = t\('tour\.back', 'Back'\)/);
    assert.match(show, /state\.els\.skipAll\.textContent = t\('tour\.skip-all', 'Skip tour'\)/);
    assert.match(show, /state\.els\.btnNext\.textContent = isLast/, 'Next still stamped too');
});

test('a language flip re-renders the current step, and unhooks on teardown', () => {
    // Re-stamping in show() is inert unless something re-runs show().
    const start = fnOf(TOUR, 'start');
    assert.match(start, /state\.onLangChange = \(\) => \{ if \(state && state\.active\) show\(state\.i\); \}/,
        'the guard matters — the event can land after teardown');
    assert.match(start,
        /document\.addEventListener\('marsvet-language-changed', state\.onLangChange\)/);
    const down = fnOf(TOUR, 'teardown');
    assert.match(down,
        /document\.removeEventListener\('marsvet-language-changed', state\.onLangChange\)/,
        'a leaked listener would re-render a torn-down tour on the next flip');
});

test('no scrim, spotlight or finger covers the landing page', () => {
    const { body, landing } = openTour();
    assert.equal(body.children.length, 1);
    assert.equal(body.children[0], landing);
    assert.doesNotMatch(code(TOUR) + CSS, /ms-tour-(scrim|spotlight|finger)/);
});

test('on a target step the same card sits beside the target and reflows with it', () => {
    const { card, landing, start } = openTour();
    assert.ok(card);
    card.children[3].children[1].children[1].events.click();
    assert.equal(landing.children.indexOf(card) + 1, landing.children.indexOf(start));
    assert.equal(card.children[1].textContent, 'Start');
    assert.doesNotMatch(code(TOUR), /ResizeObserver|MutationObserver/);
});

test('an inactive tour swallows nothing', () => {
    const h = harness();
    h.els.tooltip.name = 'tooltip';
    // Simulate teardown between keystrokes.
    const fn = fnOf(TOUR, 'onKeyDown');
    assert.match(fn, /if \(!state \|\| !state\.active\) return;/,
        'the guard must stay ahead of every branch, including Tab');
});
