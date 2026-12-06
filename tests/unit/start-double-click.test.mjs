/**
 * HUB-1: a double-click on "Start Session" must not close the supersede
 * confirm as Cancel, and must not start the session twice.
 *
 * Reproduced in Chromium against the emulators (T3 with the Demo session
 * live): the overlay is appended synchronously by the first click, the
 * second click of the double-click lands on the backdrop outside the 440 px
 * dialog box, and ui-dialogs.js resolved it as Cancel — "Kept the live
 * session running. Nothing was started." With no confirm in the way (no
 * other class live), the second click ran startClassSession again and two
 * ACTIVE classSessions docs were published 1 ms apart; End ended only one.
 *
 * 1. The backdrop handler ignores a click whose e.detail > 1.
 * 2. mcStartClassSession is single-flight while startClassSession runs.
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
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const DIALOGS = readFileSync(resolve(repo, 'ar-app/js/ui-dialogs.js'), 'utf8');
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

/** A function, brace-matched from its signature, strings and comments aware. */
function fn(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1);
}

// ── 1. the dialog backdrop ──────────────────────────────────────────────────

/** Just enough DOM for ui-dialogs.js: elements record their listeners. */
function element(tag) {
    const e = {
        tag, children: [], listeners: {}, attrs: {}, style: {}, isConnected: true,
        classList: { add() {}, remove() {} },
        setAttribute(k, v) { e.attrs[k] = v; },
        appendChild(c) { e.children.push(c); c.parentNode = e; return c; },
        remove() { e.removed = true; },
        focus() { e.focused = true; },
        addEventListener(t, f) { (e.listeners[t] = e.listeners[t] || []).push(f); },
        removeEventListener(t, f) { e.listeners[t] = (e.listeners[t] || []).filter((x) => x !== f); },
        querySelector(sel) {
            if (sel === '.mv-dialog-input') return null;
            if (sel.indexOf('data-act="ok"') !== -1) return (e.okBtn = e.okBtn || element('button'));
            if (sel.indexOf('data-act="cancel"') !== -1) return (e.cancelBtn = e.cancelBtn || element('button'));
            return null;
        },
        querySelectorAll() { return []; },
    };
    return e;
}

function loadDialogs() {
    const document = {
        readyState: 'complete', activeElement: null,
        head: element('head'), body: element('body'),
        getElementById: () => null, createElement: element,
        addEventListener() {}, removeEventListener() {},
    };
    const ctx = { window: {}, document, setTimeout, clearTimeout, console };
    vm.createContext(ctx);
    vm.runInContext(DIALOGS, ctx);
    return { mvConfirm: ctx.window.mvConfirm, document };
}

const settledWithin = (p, ms) => Promise.race([
    p.then(() => 'settled', () => 'settled'),
    new Promise((r) => setTimeout(() => r('open'), ms)),
]);

test('the second click of a double-click on the backdrop leaves the confirm open', async () => {
    const { mvConfirm, document } = loadDialogs();
    const p = mvConfirm('Starting a session for Tourism 2B will END the live session for Demo class (Tourism).',
        { title: "End the other class's live session?", okText: 'End it and start', danger: true });
    const ov = document.body.children[document.body.children.length - 1];
    assert.equal(ov.className, 'mv-dialog-overlay');
    const click = ov.listeners.click[0];
    // The double-click's second click: same screen point as the Start button,
    // which is now covered by the backdrop.
    click({ target: ov, detail: 2 });
    assert.equal(await settledWithin(p, 60), 'open',
        'the confirm was closed by the second click of the double-click');
    assert.ok(!ov.removed, 'the overlay must still be on screen');
});

test('a deliberate backdrop click still cancels', async () => {
    const { mvConfirm, document } = loadDialogs();
    const p = mvConfirm('Delete this class?', { okText: 'Delete', danger: true });
    const ov = document.body.children[document.body.children.length - 1];
    ov.listeners.click[0]({ target: ov, detail: 1 });
    assert.equal(await p, false, 'a confirm dismissed from the backdrop takes its safe default');
    assert.ok(ov.removed);
});

// ── 2. the Start handler ────────────────────────────────────────────────────

function liftStart(startClassSession) {
    const calls = [];
    const src = 'let _mcStartInFlight = false;\n' + fn(HUB, 'function mcStartClassSession() {')
        + '\nreturn mcStartClassSession;';
    const document = { getElementById: (id) => ({ value: id === 'mc-session-scenario-select' ? 'tourism-04' : '45' }) };
    // eslint-disable-next-line no-new-func
    const start = new Function('window', 'AppState', 'document', 'hubT', 'mcShowSessionMessage', 'startClassSession', src)(
        { AppState: { getSelectedClassName: () => 'Tourism 2B' } }, { getSelectedClassName: () => 'Tourism 2B' },
        document, (_k, fb) => fb, () => {}, (opts) => { calls.push(opts); return startClassSession(opts); });
    return { start, calls };
}

test('a double-click starts the session once, and Start works again once the run settles', async () => {
    let release;
    const pending = new Promise((r) => { release = r; });
    const { start, calls } = liftStart(() => pending);
    start();
    start();   // the double-click's second click, before the first run's awaits return
    assert.equal(calls.length, 1, 'the second click ran startClassSession again');
    release();
    await pending;
    await new Promise((r) => setTimeout(r, 0));
    start();
    assert.equal(calls.length, 2, 'the next lesson must still be startable');
    assert.deepEqual(calls[0], { className: 'Tourism 2B', scenarioId: 'tourism-04', autoLockMinutes: '45' });
});
