/**
 * MCStudentRoster.render paints the class selected when the load LANDED, not the one
 * captured when it STARTED.
 *
 *     render(className) {
 *         if (this._students === null && !this._loading) {
 *             this._load().then(() => this.paint(className));
 *         }
 *         this.paint(className);
 *     }
 *
 * _load is a one-shot (the `_loading` latch), so a teacher who switches class while the students query is in flight gets a
 * second render that only paints "Loading..." for the new class, and then the FIRST call's `.then` fires. That callback must
 * not paint the OLD class (the per-student team dropdown would list the previous class's teams under the new class's header,
 * and assign(), which resolves the class independently through `this._className()`, would look a team code up in the wrong
 * class). So the load asks for the selected class when it lands, the same way refresh() guards its own repaint
 * (`still === className`), and paints nothing if the selection has been cleared meanwhile.
 *
 * The immediate `paint(className)` below it (the "Loading..." state) and the one-shot latch are unchanged.
 *
 * The real render method is lifted out of the object literal and run over a load the test settles by hand.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');

/** Brace-match one method out of the MCStudentRoster object literal. */
function liftMethod(name) {
    const obj = HUB.indexOf('window.MCStudentRoster = {');
    assert.notEqual(obj, -1, 'MCStudentRoster must still be an object literal');
    const start = HUB.indexOf(`\n            ${name}(`, obj);
    assert.notEqual(start, -1, `${name} must still be a method of MCStudentRoster`);
    const open = HUB.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i], next = HUB[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${name} braces did not balance`);
    return HUB.slice(start + 1, i + 1).trim();
}

const RENDER = liftMethod('render');

/**
 * The roster with the REAL render over fakes for what it touches: a
 * container that exists, a class selection the test moves, and a load the
 * test settles when it chooses.
 */
function roster(selection) {
    const hooks = {};
    const paints = [];
    const src = `return {
        _containerId: 'mc-roster',
        _students: null,
        _loading: false,
        _selected: new Set(),
        _refreshPlacements() {},
        _className() { return selection.value; },
        paint(className) { paints.push(className); },
        _load() {
            if (this._loading) return;
            this._loading = true;
            return new Promise((r) => { hooks.settle = () => { this._students = []; this._loading = false; r(); }; });
        },
        ${RENDER}
    };`;
    const r = new Function('selection', 'paints', 'hooks', 'document', src)(
        selection, paints, hooks, { getElementById: () => ({ innerHTML: '' }) });
    return { r, paints, settle: () => hooks.settle() };
}

const tick = () => new Promise((r) => setImmediate(r));

test('1. premise: with no class switch the landed load paints the same class', async () => {
    const sel = { value: 'A1' };
    const { r, paints, settle } = roster(sel);
    r.render('A1');
    assert.deepEqual(paints, ['A1'], 'the immediate "Loading…" paint');
    settle();
    await tick();
    assert.deepEqual(paints, ['A1', 'A1']);
});

test('2. a class switched mid-flight is painted with the NEW class when the load lands', async () => {
    const sel = { value: 'A1' };
    const { r, paints, settle } = roster(sel);
    r.render('A1');                 // starts the one-shot load for A1
    sel.value = 'B2';
    r.render('B2');                 // load in flight → only the immediate paint
    assert.deepEqual(paints, ['A1', 'B2']);
    settle();
    await tick();
    assert.equal(paints.at(-1), 'B2', 'the landed load must paint the class now selected, not the captured one');
    assert.ok(!paints.slice(2).includes('A1'), 'the old class must not be painted under the new header');
});

test('3. a selection cleared mid-flight paints nothing when the load lands', async () => {
    const sel = { value: 'A1' };
    const { r, paints, settle } = roster(sel);
    r.render('A1');
    sel.value = null;
    settle();
    await tick();
    assert.deepEqual(paints, ['A1'], 'no class → nothing to paint (render(null) clears the panel itself)');
});

test('4. the immediate paint and the one-shot latch are untouched', () => {
    assert.match(RENDER, /if \(this\._students === null && !this\._loading\)/, 'the latch');
    assert.match(RENDER, /this\.paint\(className\);\s*\/\/ paints loading/, 'the immediate paint');
    assert.match(RENDER, /const still = this\._className\(\);\s*if \(still\) this\.paint\(still\);/,
        'the landed paint reads the CURRENT selection');
});
