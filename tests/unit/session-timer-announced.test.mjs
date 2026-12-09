/**
 * SessionTimer announces its warnings and its expiry to a screen reader.
 *
 *   - showWarning() builds the 5-minute and 1-minute cards as `role="alert"`, not an alertdialog: the card traps nothing and
 *     deletes itself after ten seconds, so moving focus into it would leave the student when it vanished mid-sentence. The
 *     beep goes through WebAudio and autoplay policy can veto it on a device with no prior gesture, so the markup is what
 *     carries the announcement.
 *   - showExpirationModal() appends the full-screen lock as `role="alertdialog" aria-modal="true" tabindex="-1"` and takes
 *     focus, which also puts the next Tab on "See my work" and not on the dead app underneath. The student's writing has
 *     already been auto-submitted by then, so a screen-reader student needs to hear that the session ended and their text
 *     was filed for grading.
 *
 * writing-task-timer.js sets the house pattern: a `role="status" aria-live="polite"` live region for ticking and an
 * alertdialog for its end-of-time card (case 5). timer-warning-windows.test.mjs mocks showWarning and pins only WHEN it fires,
 * so this file pins the markup. Case 2 guards the deliberate asymmetry between the two surfaces.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SRC = read('ar-app/js/session-timer.js');
const SIBLING = read('ar-app/js/writing-task-timer.js');

/** Run the real module in a vm and capture the elements it appends to body. */
function runTimer(call) {
    const appended = [];
    let focused = null;
    const mkEl = () => {
        const attrs = new Map();
        const el = {
            style: {}, className: '', id: '',
            set innerHTML(v) { el._html = v; },
            get innerHTML() { return el._html || ''; },
            setAttribute: (k, v) => attrs.set(k, String(v)),
            getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
            focus() { focused = el; },
            remove() {}, appendChild() {},
            querySelector: () => null, querySelectorAll: () => [],
            addEventListener() {},
            get parentElement() { return null; },
            _attrs: attrs,
        };
        return el;
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: {
            createElement: () => mkEl(),
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener() {},
            body: { appendChild: (el) => appended.push(el) },
            head: { appendChild() {} },
        },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx, { filename: 'session-timer.js' });
    const ST = ctx.window.SessionTimer;
    assert.ok(ST, 'window.SessionTimer must still be exported');
    call(ST);
    return { appended, focused };
}

test('case 1: a time warning is announced', () => {
    const { appended } = runTimer((ST) => ST.showWarning('5 minutes remaining', 'Wrap up.', 'warning'));
    assert.equal(appended.length, 1, 'the warning card must still be rendered');
    const card = appended[0];
    assert.equal(card.getAttribute('role'), 'alert',
        'a card that deletes itself after ten seconds must announce where the student already is');
    assert.equal(card.getAttribute('aria-live'), 'assertive');
    assert.equal(card.getAttribute('aria-atomic'), 'true');
});

test('case 2: the warning does NOT steal focus', () => {
    // Deliberate: it auto-dismisses, so focus moved into it would be stranded.
    const { focused } = runTimer((ST) => ST.showWarning('1 minute remaining!', 'Finish now.', 'critical'));
    assert.equal(focused, null, 'moving focus into a self-deleting card strands the student');
});

test('case 3: the expiry lock is an alertdialog', () => {
    const { appended } = runTimer((ST) => ST.showExpirationModal());
    assert.equal(appended.length, 1);
    const lock = appended[0];
    assert.equal(lock.getAttribute('role'), 'alertdialog');
    assert.equal(lock.getAttribute('aria-modal'), 'true');
    assert.equal(lock.getAttribute('tabindex'), '-1');
});

test('case 4: the expiry lock takes focus', () => {
    const { appended, focused } = runTimer((ST) => ST.showExpirationModal());
    assert.equal(focused, appended[0],
        'the run is over and the writing was auto-submitted — say so, and put Tab on "See my work"');
});

test('case 5: the sibling timer still shows the pattern being matched', () => {
    assert.match(SIBLING, /role="alertdialog" aria-modal="true" tabindex="-1"/,
        'writing-task-timer.js is the precedent this fix follows');
    assert.match(SIBLING, /role="status" aria-live="polite"/,
        'and its live region for the ticking clock');
});
