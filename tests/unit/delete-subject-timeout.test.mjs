/**
 * deleteSubject awaited an unbounded Firestore delete after its confirm
 * dialog; offline it silently did nothing.
 *
 *     if (db) await db.collection('subjects').doc(id).delete();
 *     SubjectsRegistry.removeCached(id);
 *
 * A Firestore write promise settles on SERVER ACK; offline it never settles,
 * so the cache removal, the re-render and "Subject deleted." never ran and no
 * error showed either. Its sibling saveSubject was bounded for exactly the
 * offline case (hubWithTimeout / HUB_SAVE_TIMEOUT_MS); delete was left out.
 *
 * Now the delete is raced against the same budget and a timeout tells the
 * teacher to keep the tab open. It deliberately does NOT remove the subject
 * from the local cache on timeout — the delete has not landed, and painting
 * it gone would be the same lie as the missing status, only louder. The
 * genuine rejection path ("Could not delete: …") is unchanged.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 4).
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
const HUB = read('ar-app/hub.html');

function extractFunction(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

const DELETE_FN = extractFunction(HUB, 'async function deleteSubject(id)');
const TIMEOUT_FN = extractFunction(HUB, 'function hubWithTimeout(promise, ms)');
const BUDGET = HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0];

const tick = () => new Promise((r) => setImmediate(r));

// Settles when the function returns; on a tree without the bound it never
// does, so a few turns of the loop stand in and the assertions below fail
// on their own instead of hanging the file.
const settled = (p) => Promise.race([p, (async () => { for (let i = 0; i < 20; i++) await tick(); })()]);

function realm({ del, source = DELETE_FN }) {
    const calls = { status: [], removed: [], rendered: 0, warn: [], error: [] };
    const timers = new Map();
    let nextTimer = 1;
    const ctx = {
        console: { warn: (...a) => calls.warn.push(a.join(' ')), error: (...a) => calls.error.push(a.join(' ')), log() {} },
        setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
        clearTimeout: (id) => { timers.delete(id); },
        Promise, Array,
        SCENARIOS_DATA: {},
        SubjectsRegistry: {
            isBuiltinId: () => false,
            get: (id) => ({ id, name: { en: 'Welding', el: 'Συγκόλληση' } }),
            removeCached: (id) => calls.removed.push(id)
        },
        subjT: (key, fallback) => fallback,
        mvConfirm: async () => true,
        renderSubjectsManager: () => { calls.rendered++; },
        populateSpecializationDropdown: () => {},
        subjectsStatus: (msg, kind) => calls.status.push({ msg, kind }),
        db: { collection: () => ({ doc: () => ({ delete: del }) }) }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n${source}`, ctx);
    return {
        calls, timers,
        fireTimers() { const due = [...timers.values()]; timers.clear(); due.forEach((t) => t.fn()); },
        run: () => ctx.deleteSubject('welding')
    };
}

// Rebuilt from the CURRENT source, lazily, so only the case that needs it
// fails on a tree without the fix.
const oldDeleteFn = () => {
    const bounded = "if (db) await hubWithTimeout(db.collection('subjects').doc(id).delete(), HUB_SAVE_TIMEOUT_MS);";
    assert.ok(DELETE_FN.includes(bounded), 'the bounded delete must still be there to un-do');
    return DELETE_FN.replace(bounded, "if (db) await db.collection('subjects').doc(id).delete();");
};

test('1. OLD: an unsettled delete produced no status and no timer', async () => {
    const r = realm({ del: () => new Promise(() => {}), source: oldDeleteFn() });
    r.run();
    for (let i = 0; i < 20; i++) await tick();
    assert.deepEqual(r.calls.status, [], 'confirm, then silence');
    assert.equal(r.timers.size, 0, 'nothing was ever going to break the stall');
});

test('2. a timed-out delete says keep the tab open and leaves the subject in place', async () => {
    const r = realm({ del: () => new Promise(() => {}) });
    const done = r.run();
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(r.timers.size, 1, 'the delete must be racing a timer');
    assert.equal([...r.timers.values()][0].ms, 10000);
    r.fireTimers();
    await settled(done);
    const last = r.calls.status.at(-1);
    assert.match(last.msg, /not deleted yet/i);
    assert.match(last.msg, /keep the tab open/i);
    assert.deepEqual(r.calls.removed, [], 'the cache must not paint a delete that has not landed');
    assert.equal(r.calls.rendered, 0);
    assert.equal(r.calls.error.length, 0, 'a timeout is a warning, not an error');
});

test('3. a delete that settles still removes, re-renders and reports as before', async () => {
    const r = realm({ del: () => Promise.resolve() });
    await r.run();
    assert.deepEqual(r.calls.removed, ['welding']);
    assert.equal(r.calls.rendered, 1);
    assert.equal(r.calls.status.at(-1).msg, 'Subject deleted.');
    assert.equal(r.calls.status.at(-1).kind, 'success');
});

test('4. a delete that REJECTS is still "Could not delete"', async () => {
    const r = realm({ del: () => Promise.reject(new Error('permission-denied')) });
    await r.run();
    assert.match(r.calls.status.at(-1).msg, /^Could not delete: permission-denied/);
    assert.deepEqual(r.calls.removed, []);
});
