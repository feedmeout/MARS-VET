/**
 * The paper arm's progress log (mcPpSave) awaited `batch.commit()`
 * with no timeout and gave no in-flight status.
 *
 *     await batch.commit();
 *     status.textContent = 'Saved.';
 *
 * A Firestore write promise settles on SERVER ACK; offline it never settles.
 * Pressing Save produced nothing — not "Saved.", not "Save failed" — for as
 * long as the tab stayed open, and the logged grades are the paper arm's only
 * per-student outcome measure. The team-grade commit forty screens away is
 * pinned (grade-commit-timeout.test.mjs) to go through hubWithTimeout for
 * exactly the same reason; mcPpSave's commit was never wrapped.
 *
 * Now the commit is raced against the shared 10 s budget, the status line
 * says "Saving…" while it is in flight, and a timeout says the one thing that
 * decides the outcome: keep the tab open. It deliberately does NOT say
 * "failed" — the commit may still land — and the genuine rejection path
 * ("Save failed — check your connection.") is unchanged.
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

const SAVE_FN = extractFunction(HUB, 'window.mcPpSave = async function ()');
const TIMEOUT_FN = extractFunction(HUB, 'function hubWithTimeout(promise, ms)');
const BUDGET = HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0];

const tick = () => new Promise((r) => setImmediate(r));

// Settles when the function returns; on a tree without the bound it never
// does, so a few turns of the loop stand in and the assertions below fail
// on their own instead of hanging the file.
const settled = (p) => Promise.race([p, (async () => { for (let i = 0; i < 20; i++) await tick(); })()]);

function realm({ commit, source = SAVE_FN }) {
    const calls = { keys: [], warn: [], sets: [], updates: [] };
    const timers = new Map();
    let nextTimer = 1;
    const status = { textContent: '' };
    const ctx = {
        console: { warn: (...a) => calls.warn.push(a.join(' ')), error() {}, log() {} },
        setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
        clearTimeout: (id) => { timers.delete(id); },
        Promise, Object,
        hubT: (key, fallback) => { calls.keys.push(key); return fallback; },
        mcPpCollect: () => {},
        document: { getElementById: (id) => (id === 'pp-status' ? status : null) },
        firebase: { auth: () => ({ currentUser: { uid: 'teacher-uid-1' } }) },
        db: {
            collection: (c) => ({ doc: (id) => ({ _path: `${c}/${id}` }) }),
            batch: () => ({
                set: (ref, data) => calls.sets.push({ path: ref._path, data }),
                update: (ref, data) => calls.updates.push({ path: ref._path, data }),
                commit
            })
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n` +
        `let _ppDoc = { classId: 'C01', className: 'Α1', students: ['S001'], weeks: { 1: { S001: { attended: true } } } };\n` +
        `let _ppDocId = 'teacher-uid-1__C01';\nlet _ppDirty = new Set([1]);\n${source}`, ctx);
    return {
        calls, timers, status,
        fireTimers() { const due = [...timers.values()]; timers.clear(); due.forEach((t) => t.fn()); },
        run: () => ctx.mcPpSave()
    };
}

// The shipped function with the fix undone, rebuilt from the CURRENT source
// (lazily, so only the case that needs it fails on a tree without the fix).
const oldSaveFn = () => {
    const bounded = 'await hubWithTimeout(batch.commit(), HUB_SAVE_TIMEOUT_MS);';
    const saving = /\s*if \(status\) status\.textContent = hubT\('hub\.pp\.saving'[^\n]*\n/;
    assert.ok(SAVE_FN.includes(bounded), 'the bounded commit must still be there to un-do');
    assert.match(SAVE_FN, saving, 'the in-flight status must still be there to un-do');
    return SAVE_FN.replace(bounded, 'await batch.commit();').replace(saving, '\n');
};

test('1. OLD: an unsettled commit gave no feedback at all, ever', async () => {
    const r = realm({ commit: () => new Promise(() => {}), source: oldSaveFn() });
    r.run();
    for (let i = 0; i < 20; i++) await tick();
    assert.equal(r.status.textContent, '', 'not "Saved.", not "failed", not "Saving…"');
    assert.equal(r.timers.size, 0, 'nothing was ever going to break the stall');
    assert.equal(r.calls.sets.length, 1, 'the write was staged — it just never went anywhere');
});

test('2. the commit is raced against the shared 10 s budget, with a status while in flight', async () => {
    const r = realm({ commit: () => new Promise(() => {}) });
    r.run();
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(r.timers.size, 1, 'the commit must be racing a timer');
    assert.equal([...r.timers.values()][0].ms, 10000);
    assert.equal(r.status.textContent, 'Saving…', 'the teacher sees the save is in progress');
});

test('3. a timeout says keep the tab open — not "failed"', async () => {
    const r = realm({ commit: () => new Promise(() => {}) });
    const done = r.run();
    for (let i = 0; i < 5; i++) await tick();
    r.fireTimers();
    await settled(done);
    assert.match(r.status.textContent, /keep the tab open/i);
    assert.match(r.status.textContent, /grades are lost/i, 'and the cost of not doing it');
    assert.doesNotMatch(r.status.textContent, /failed/i, 'the commit may still land');
    assert.ok(r.calls.keys.includes('hub.pp.saveTimeout'), 'through the i18n table');
});

test('4. a commit that settles still reports "Saved." and clears itself', async () => {
    const r = realm({ commit: () => Promise.resolve() });
    await r.run();
    assert.equal(r.status.textContent, 'Saved.');
    assert.equal(r.timers.size, 1, 'only the 2.5 s "clear the status" timer remains');
    assert.equal([...r.timers.values()][0].ms, 2500);
});

test('5. a commit that REJECTS still reports the connection failure', async () => {
    const r = realm({ commit: () => Promise.reject(new Error('unavailable')) });
    await r.run();
    assert.match(r.status.textContent, /^Save failed/);
    assert.equal(r.calls.warn.length, 1);
});
