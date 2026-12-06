/**
 * showScreen()'s focus move was DEAD CODE the day it shipped.
 *
 * The fix added a block to showScreen() that moves focus to the new screen's
 * heading, so a screen transition is announced instead of dropping focus to
 * <body>. It included what looked like a sensible guard:
 *
 *     if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
 *
 * index.html carries `#me-panel` permanently, with role="dialog"
 * aria-modal="true" and display:none. So that selector matched on EVERY call,
 * the block returned immediately every time, and the fix did nothing at all —
 * through 2973 unit tests and a full green e2e sweep. Only driving the real
 * page caught it: focus was still on <body> after every transition.
 *
 * Two things are pinned here, and the second is the one that matters:
 *
 *   1. the guard tests VISIBILITY, not mere presence;
 *   2. it uses getClientRects(), not offsetParent — the modal overlays are
 *      position:fixed, and offsetParent is null for a fixed element even
 *      while it is on screen, which would have made the guard useless in the
 *      opposite direction (never standing aside for a real modal).
 *
 * Behavioural: the real function body is lifted and run against a fake DOM,
 * because a source scan is exactly what failed to notice the first time.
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
const INDEX = read('ar-app/index.html');

/** The focus block from showScreen(), as source. */
function focusBlock() {
    const at = APP.indexOf('// Focus follows the screen.');
    assert.notEqual(at, -1, 'the focus block is gone from showScreen()');
    const CLOSE = "} catch (e) { /* non-fatal */ }";
    const end = APP.indexOf(CLOSE, at);
    assert.notEqual(end, -1);
    return APP.slice(at, end + CLOSE.length);
}

test('the premise: index.html really does carry a hidden aria-modal dialog', () => {
    // If the premise ever stops being true the guard is still right, but the story
    // above stops making sense — so pin the thing that made it dead code.
    const at = INDEX.indexOf('id="me-panel"');
    assert.notEqual(at, -1, '#me-panel is gone — re-read this test');
    const tag = INDEX.slice(at, at + 400);
    assert.match(tag, /role="dialog"/);
    assert.match(tag, /aria-modal="true"/);
    assert.match(tag, /display:none/);
});

test('the OLD guard matched that hidden panel — demonstrated', () => {
    // One line, showing why the fix was inert. A selector on presence alone
    // cannot tell an open modal from markup that is always there.
    const alwaysPresent = { role: 'dialog', ariaModal: 'true', display: 'none' };
    const oldGuardMatches = alwaysPresent.role === 'dialog' && alwaysPresent.ariaModal === 'true';
    assert.equal(oldGuardMatches, true,
        'presence alone matches a permanently-hidden dialog — hence the dead code');
});

test('the guard now tests visibility', () => {
    const block = focusBlock();
    assert.match(block, /getClientRects\(\)\.length > 0/,
        'an open modal is one that is RENDERED, not one that exists');
    assert.ok(!/if \(document\.querySelector\('\[role="dialog"\]\[aria-modal="true"\]'\)\) return;/.test(block),
        'the presence-only guard must not come back');
});

test('it does NOT use offsetParent, which is null for a fixed overlay', () => {
    // The obvious visibility idiom, and the wrong one here: every one of
    // the modal overlays is position:fixed, so offsetParent is null even when the
    // modal is on screen — the guard would then never stand aside.
    // Comments stripped first: the block EXPLAINS why offsetParent is wrong,
    // and scanning the prose for the word it warns against is the same trap
    // that let the dead guard through in the first place.
    const code = focusBlock().replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/offsetParent/.test(code),
        'offsetParent cannot judge a fixed overlay; use getClientRects()');
});

/** A DOM just real enough to run the block against. */
function world({ dialogs = [], activeId = 'body', screenActive = true, heading = true } = {}) {
    const doc = { activeElement: null };
    const mk = (id, opts = {}) => {
        // Closed over, not `this`: an arrow in an object literal has no
        // useful `this`, which would make the harness throw rather than test
        // anything.
        const rects = opts.rects === undefined ? 1 : opts.rects;
        const attrs = new Map(Object.entries(opts.attrs || {}));
        const classes = new Set(opts.classes || []);
        const node = {
            id,
            _kids: [],
            _heading: null,
            getClientRects: () => new Array(rects),
            classList: { contains: (c) => classes.has(c) },
            hasAttribute: (k) => attrs.has(k),
            setAttribute: (k, v) => attrs.set(k, String(v)),
            contains: (other) => other === node || node._kids.indexOf(other) !== -1,
            querySelector: () => (heading ? node._heading : null),
            focus: () => { doc.activeElement = node; },
        };
        return node;
    };
    const screen = mk('scenario-screen', { classes: screenActive ? ['active'] : [] });
    screen._heading = mk('h2', {});
    screen._kids = [screen._heading];
    const body = mk('body');
    doc.activeElement = activeId === 'body' ? body : screen._heading;

    const dialogNodes = dialogs.map((d, i) => mk('dlg' + i, { rects: d.visible ? 1 : 0 }));
    const document_ = {
        getElementById: (id) => (id === 'scenario-screen' ? screen : null),
        querySelectorAll: () => dialogNodes,
        get activeElement() { return doc.activeElement; },
    };
    return { doc, screen, body, document_ };
}

/** Run the lifted block for one screenId, resolving its rAF synchronously. */
function runBlock(w, screenId) {
    const frames = [];
    const fn = new Function('document', 'requestAnimationFrame', 'screenId', 'Array',
        focusBlock().replace('const wanted = screenId;', 'const wanted = screenId;'));
    fn(w.document_, (cb) => frames.push(cb), screenId, Array);
    frames.forEach((cb) => cb());
}

test('with no modal open, focus moves to the new screen\'s heading', () => {
    const w = world({ dialogs: [] });
    assert.equal(w.doc.activeElement, w.body, 'premise: focus starts on body');
    runBlock(w, 'scenario-screen');
    assert.equal(w.doc.activeElement, w.screen._heading);
});

test('a HIDDEN dialog does not block it — the whole bug', () => {
    const w = world({ dialogs: [{ visible: false }] });
    runBlock(w, 'scenario-screen');
    assert.equal(w.doc.activeElement, w.screen._heading,
        '#me-panel sitting in the markup must not disable screen-change focus');
});

test('a VISIBLE dialog still blocks it', () => {
    // The guard has to keep doing its job: a modal's own trap is
    // authoritative while it is open.
    const w = world({ dialogs: [{ visible: true }] });
    runBlock(w, 'scenario-screen');
    assert.equal(w.doc.activeElement, w.body, 'an open modal keeps focus');
});

test('one visible dialog among hidden ones is enough to block', () => {
    const w = world({ dialogs: [{ visible: false }, { visible: true }, { visible: false }] });
    runBlock(w, 'scenario-screen');
    assert.equal(w.doc.activeElement, w.body);
});

test('focus is not yanked off a control inside the screen already', () => {
    // showScreen('ar-screen') is called re-entrantly while the student is
    // working on that screen.
    const w = world({ dialogs: [], activeId: 'inside' });
    const was = w.doc.activeElement;
    runBlock(w, 'scenario-screen');
    assert.equal(w.doc.activeElement, was);
});

test('a screen that is no longer active is left alone', () => {
    // The deferred frame can land after the student has moved on again.
    const w = world({ dialogs: [], screenActive: false });
    runBlock(w, 'scenario-screen');
    assert.equal(w.doc.activeElement, w.body);
});

test('preventScroll is used, so the scroll reset above survives', () => {
    const block = focusBlock();
    assert.match(block, /preventScroll: true/);
});
