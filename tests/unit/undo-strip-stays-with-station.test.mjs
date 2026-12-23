/**
 * The "Response sent · undo" strip stays with its station.
 *
 * A strip left on the page after Continue would sit its 30 seconds on the next station's "Mark shared with my team", so the tap would do nothing and
 * the share would be lost, and a share nudge would appear after the station's report was sent.
 *
 * What this file pins:
 *   1. showUndoWindow's hide(): the strip leaves the page, the window does not end early (the commit still comes on expiry), and dispose() still stops
 *      it, so a teammate's Undo still retracts.
 *   2. proceedAfterWriting, the one way on from the writing page, takes both strips off the screen (_hideUndoStrips) and keeps their handles.
 *   3. A device already at another station gets no strip for the report.
 *   4. The share nudge is not shown once the station's report is sent.
 *
 * Run via:  cd tests && node --test unit/undo-strip-stays-with-station.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, method, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();

/** ms-states.js in a page with just enough DOM for the undo strip, and hand-driven timers. */
function loadMarsStates() {
    const ticks = [];
    function makeEl(tag) {
        let html = '';
        const el = {
            tagName: tag, className: '', parentNode: null, children: [], listeners: {}, textContent: '',
            style: { cssText: '', setProperty() {} },
            setAttribute() {},
            appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
            remove() {
                if (!el.parentNode) return;
                el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
                el.parentNode = null;
            },
            querySelector(sel) { return el.parts[sel] || null; },
            addEventListener(type, fn) { (el.listeners[type] = el.listeners[type] || []).push(fn); },
            parts: {},
        };
        Object.defineProperty(el, 'innerHTML', {
            get() { return html; },
            set(v) {
                html = v;
                if (v.includes('class="label"')) el.parts['.label'] = makeEl('span');
                if (v.includes('data-ms-countdown')) el.parts['[data-ms-countdown]'] = makeEl('span');
                if (v.includes('data-ms-undo')) el.parts['[data-ms-undo]'] = makeEl('button');
            },
        });
        return el;
    }
    const body = makeEl('body');
    const document = { body, createElement: makeEl, addEventListener() {}, getElementById: () => null, querySelector: () => null };
    const window = { document, LoginI18n: null, addEventListener() {} };
    const ctx = {
        window, document, console,
        performance: { now: () => 0 },
        requestAnimationFrame: () => 0,
        cancelAnimationFrame() {},
        setInterval: (fn) => { ticks.push(fn); return ticks.length; },
        clearInterval: (id) => { ticks[id - 1] = null; },
        setTimeout: () => 0, clearTimeout() {},
    };
    window.window = window;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/ms-states.js'), ctx);
    const tick = (n) => { for (let k = 0; k < n; k++) ticks.forEach((fn) => fn && fn()); };
    return { MS: window.MarsStates, body, tick };
}

test('a local report offers Undo without claiming delivery before confirmation', () => {
    const { MS, tick } = loadMarsStates();
    const strip = MS.showUndoWindow({ seconds: 4 });
    assert.doesNotMatch(strip.innerHTML, /Response sent|your team can/);
    assert.match(strip.innerHTML, /unconfirmed/i);
    tick(1);
    assert.match(strip.children[0].textContent, /remaining to undo/);
    strip.confirm();
    assert.match(strip.querySelector('.label').textContent, /Response sent/);
});

test('hide(): the strip leaves the page, the commit still comes on expiry, and dispose() still stops it', () => {
    const { MS, body, tick } = loadMarsStates();
    let expired = 0, undone = 0;
    const strip = MS.showUndoWindow({ seconds: 3, onExpire: () => { expired++; }, onUndo: () => { undone++; } });
    assert.equal(body.children.length, 1, 'shown on the writing page');
    strip.hide();
    assert.equal(body.children.length, 0, 'gone when the student moves on');
    tick(2);
    assert.equal(expired, 0, 'the window does not end early');
    tick(1);
    assert.equal(expired, 1, 'the commit comes on expiry, unseen');
    assert.equal(strip.dispose(), false, 'an expired window has nothing to stop');

    const again = MS.showUndoWindow({ seconds: 3, onExpire: () => { expired++; }, onUndo: () => { undone++; } });
    again.hide();
    assert.equal(again.dispose(), true, 'a teammate\'s Undo still stops a hidden window');
    tick(5);
    assert.equal(expired, 1, 'and no commit follows it');
    assert.equal(undone, 0, 'dispose never fires onUndo');
    assert.equal(again.dispose(), false, 'idempotent');
});

test('the way on from the writing page takes both strips off the screen and keeps their handles', () => {
    const body = method(APP, 'proceedAfterWriting');
    const at = body.indexOf('this._hideUndoStrips();');
    assert.notEqual(at, -1);
    assert.ok(at < body.indexOf('this.showCompletion();') && at < body.indexOf('this.currentLocationIndex++;'),
        'before the next station or the end page');

    const ctx = { console };
    withMV(vm.createContext(ctx));
    vm.runInContext('globalThis.__app = {' + method(APP, '_hideUndoStrips') + '};', ctx);
    const app = ctx.__app;
    const log = [];
    const pending = { dismiss() { log.push('dismiss'); return true; } };
    const local = { hide() { log.push('hide'); }, dispose() { log.push('dispose'); } };
    const report = { strip: pending, timer: 1 };
    Object.assign(app, { _pendingSubmissions: new Map([['T__s__loc0', report]]), _localFallbackUndo: new Map([['T__s__loc1', { strip: local, key: 'k' }]]) });
    app._hideUndoStrips();
    assert.deepEqual(log, ['dismiss', 'hide'], 'the local strip is hidden, not disposed: its commit must still run');
    assert.equal(app._pendingSubmissions.get('T__s__loc0'), report, 'the handle stays, so the listener does not draw the strip again');
    assert.equal(report.timer, 1, 'and the commit timer still finds its doc');
    // Nothing to hide is fine.
    Object.assign(app, { _pendingSubmissions: null, _localFallbackUndo: null });
    app._hideUndoStrips();
});

test('a device already at another station gets no strip for the report', () => {
    const body = method(APP, '_onPendingSubmissionAppeared');
    const ctx = { window: { MarsStates: { renderUndoStrip: () => assert.fail('off-station strip') } }, setTimeout: () => 1 };
    const app = vm.runInNewContext('({' + body + '})', ctx);
    app._pendingDocIsForCurrentLocation = () => false;
    app._onPendingSubmissionAppeared('T__s__loc0', { version: 1 });
    assert.equal(app._pendingSubmissions.get('T__s__loc0').timer, 1, 'the commit is scheduled all the same');
});

test('the local echo before the timeout cannot announce a submitted report', () => {
    const window = { MarsStates: { renderUndoStrip: () => assert.fail('still sending') } };
    const app = vm.runInNewContext('({' + method(APP, '_onPendingSubmissionAppeared') + ',' +
        method(APP, '_showPendingSubmission') + '})', { window });
    app._pendingDocIsForCurrentLocation = () => true;
    app._onPendingSubmissionAppeared('T__s__loc0', { version: 7, recordedAt: null }, { isLive: true });
    assert.ok(!app._pendingSubmissions?.size);
});

test('the only phone on the report finalizes an offline send after acknowledgement', () => {
    const calls = [], timers = [];
    const window = {
        MarsStates: { renderUndoStrip: () => assert.fail('the local strip already owns Undo') },
        SessionLock: { commitSubmission: (...args) => calls.push(args) },
    };
    const app = vm.runInNewContext('({' + method(APP, '_onPendingSubmissionAppeared') + ',' +
        method(APP, '_showPendingSubmission') + '})', {
        window, setTimeout: (fn, ms) => timers.push({ fn, ms }),
    });
    const id = 'T__s__loc0';
    app._pendingDocIsForCurrentLocation = () => true;
    app.currentRole = 'recorder';
    app._localFallbackDocIds = new Set([id]);
    let confirmed = 0;
    app.studentId = 'S1';
    app._localFallbackUndo = new Map([[id, { version: 7, strip: { confirm() { confirmed++; } } }]]);
    app._onPendingSubmissionAppeared(id, { version: 7, recordedAt: null }, { isLive: true });
    assert.equal(confirmed, 0);
    assert.equal(timers.length, 0, 'local echo cannot start a server transaction');
    const ack = { version: 7, recorderStudentId: 'S1', recordedAt: { toMillis: () => Date.now() } };
    app._onPendingSubmissionAppeared(id, ack, { isLive: true });
    app._onPendingSubmissionAppeared(id, ack, { isLive: true });
    assert.equal(timers.length, 1, 'no second phone is needed');
    assert.equal(confirmed, 1, 'the active strip shows delivery once');
    assert.equal(timers[0].ms, 30000);
    app._showPendingSubmission(app._pendingSubmissions.get(id));
    timers[0].fn();
    assert.deepEqual(calls, [[id, 7]]);
    const other = 'T__s__loc1';
    app._localFallbackDocIds.add(other);
    app._onPendingSubmissionAppeared(other, ack, { isLive: true });
    app._localFallbackDocIds.delete(other);
    timers[1].fn();
    assert.equal(calls.length, 1, 'a local Undo still in flight cancels the commit');
});

test('"Share what you saw!" is not shown once the station\'s report is sent', () => {
    const makeEl = () => ({ className: '', id: '', innerHTML: '', textContent: '', style: {}, dataset: {}, appendChild() {}, addEventListener() {} });
    const listeners = {};
    const document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: makeEl,
        head: { appendChild() {} }, body: { appendChild() {} }, addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); } };
    let sent = false;
    const window = { document, app: { currentLanguage: 'en', _reportSentHere: () => sent }, LoginI18n: null,
        ConditionSystem: { isAsymmetric: () => true }, addEventListener() {} };
    const ctx = { window, document, console };
    withMV(vm.createContext(ctx));
    vm.runInContext(`${read('ar-app/js/collaboration-ui.js')}\nthis.__ui = window.CollabUI;`, ctx);
    const ui = ctx.__ui;
    const shown = [];
    ui.showNudge = (text) => { shown.push(text); };
    ui._bindRashomonEventListeners();
    assert.ok(listeners['living-story-nudge'], 'the nudge listener is wired');
    const fire = (nudge) => {
        const detail = { nudge, delivered: false };
        listeners['living-story-nudge'].forEach((fn) => fn({ detail }));
        return detail.delivered;
    };
    const share = { text: 'Remember, each person witnessed a different moment. Share what you saw!', type: 'suggestion', metric: 'infoSharingProgress' };
    assert.equal(fire(share), true, 'before the report: shown and logged');
    sent = true;
    assert.equal(fire(share), false, 'after the report: not shown, so not logged as delivered');
    assert.equal(fire({ text: 'Keep collaborating!', type: 'suggestion', metric: 'overall' }), true, 'other nudges are unchanged');
    assert.equal(shown.length, 2);
});
