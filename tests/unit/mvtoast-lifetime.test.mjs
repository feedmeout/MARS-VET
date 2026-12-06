/**
 * mvToast lived 2.8 s; the project's success-toast lifetime is 3.2 s.
 *
 * docs/OPERATIONS.md states the convention plainly — "Success toasts live
 * 3.2 s, error toasts 7 s" — and the attention rail's toast implements it
 * (`isError ? 7000 : 3200`, pinned by teacher-controls-status-accurate).
 * The OTHER toast in the app, window.mvToast in ui-dialogs.js, is what the
 * student surface uses for "Draft saved!" and "AR moment captured!" and what
 * the hub uses for "Team report graded." / "Teacher approved." — and it
 * dismissed after 2800 ms, 0.4 s short of the documented lifetime.
 *
 * OBSERVED by running ui-dialogs.js against a fake document and recording
 * the delay of the dismiss timer mvToast registers: 2800 before, 3200 after.
 *
 * FIXED by changing the one number. The 300 ms fade-out grace, the polite
 * live region, and the create → mark → append → write order the live-region fix insisted on
 * are untouched, and every caller still passes a single message.
 *
 * DELIBERATELY NOT DONE: no error variant was added. Nothing routes an error
 * through mvToast — hub failures go through mvAlert (a modal), and the two
 * app.js callers that pass a computed `msg` are the revision-refusal
 * notice (whose own comment says the student "is not being blocked by an
 * error") and the role-picker notices. An `{error:true}` option with no
 * caller would be dead code presented as live.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 5).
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
const read = (p) => readFileSync(resolve(repo, p), 'utf8');

const UI = read('ar-app/js/ui-dialogs.js');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const OPS = read('docs/OPERATIONS.md');

/** The mvToast arrow body, from its assignment to the IIFE's closing line. */
function mvToastSrc() {
    const at = UI.indexOf('w.mvToast = (message) => {');
    assert.ok(at > 0, 'mvToast is defined in ui-dialogs.js');
    return UI.slice(at, UI.indexOf('})(window, document);', at));
}

/**
 * Run ui-dialogs.js against a fake window/document and return what mvToast
 * did: the element it appended and every setTimeout delay it registered.
 */
function runToast(message) {
    const timers = [];
    const appended = [];
    const makeEl = () => {
        const attrs = {};
        const classes = new Set();
        return {
            attrs, textContent: '', removed: false,
            set className(v) { classes.clear(); String(v).split(/\s+/).forEach((c) => c && classes.add(c)); },
            get className() { return [...classes].join(' '); },
            classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
            setAttribute(k, v) { attrs[k] = v; },
            appendChild() {},
            remove() { this.removed = true; },
        };
    };
    const document = {
        readyState: 'complete',
        getElementById: () => null,
        createElement: () => makeEl(),
        head: { appendChild() {} },
        documentElement: { appendChild() {} },
        body: { appendChild: (el) => appended.push(el) },
        addEventListener() {},
    };
    const window = {};
    const ctx = {
        window, document,
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        requestAnimationFrame: (fn) => fn(),
        console,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(UI, ctx);
    assert.equal(typeof window.mvToast, 'function', 'ui-dialogs.js exposes window.mvToast');
    window.mvToast(message);
    return { timers, appended };
}

test('case 1: the dismiss timer in the source is 3200 ms, not 2800', () => {
    const src = mvToastSrc();
    assert.ok(!/\b2800\b/.test(src), 'the 2.8 s lifetime is gone');
    assert.match(src, /\}, 3200\);/, 'the toast is dismissed after 3200 ms');
});

test('case 2: executed — a success toast is dismissed after 3.2 s', () => {
    const { timers, appended } = runToast('Draft saved!');
    assert.equal(appended.length, 1, 'one toast element is appended');
    assert.equal(appended[0].textContent, 'Draft saved!');
    assert.equal(appended[0].attrs.role, 'status', 'still a polite live region');
    assert.equal(appended[0].attrs['aria-live'], 'polite');
    assert.ok(appended[0].classList.contains('show'), 'shown on the next frame');
    assert.equal(timers.length, 1, 'exactly one dismiss timer is registered');
    assert.equal(timers[0].ms, 3200, 'and it fires after the documented 3.2 s');
});

test('case 3: mvToast and the attention rail toast agree on the success lifetime', () => {
    const m = AQ.match(/isError \? 7000 : (\d+)\)/);
    assert.ok(m, 'attention-queue.js still implements the success/error split');
    const railSuccess = Number(m[1]);
    const mine = mvToastSrc().match(/\}, (\d+)\);/);
    assert.ok(mine, 'mvToast has a dismiss timer');
    assert.equal(Number(mine[1]), railSuccess,
        'the two toast implementations must not drift apart');
});

test('case 4: the convention is still what OPERATIONS.md states', () => {
    assert.match(OPS, /Success toasts live 3\.2 s, error toasts 7 s/);
});

test('case 5: the fade-out grace and removal are preserved', () => {
    const { timers, appended } = runToast('AR moment captured!');
    timers[0].fn();                       // the dismiss timer fires
    assert.ok(!appended[0].classList.contains('show'), '"show" is dropped first');
    assert.equal(appended[0].removed, false, 'the element waits for the fade');
    assert.equal(timers.length, 2, 'a second timer covers the fade-out');
    assert.equal(timers[1].ms, 300, 'the 300 ms fade grace is unchanged');
    timers[1].fn();
    assert.equal(appended[0].removed, true, 'then the element is removed');
});
