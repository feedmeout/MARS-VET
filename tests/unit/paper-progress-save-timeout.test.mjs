/**
 * The paper arm's progress log (mcPpSave) bounds `commit()` and shows an
 * in-flight status.
 *
 *     await commit();
 *     status.textContent = 'Saved.';
 *
 * A Firestore transaction can take time to settle on a poor connection. An
 * unbounded commit would produce nothing (not "Saved.", not "Save failed") for as
 * long as the tab stayed open, and the logged grades are the paper arm's only
 * per-student outcome measure. The team-grade commit is pinned
 * (grade-commit-timeout.test.mjs) to go through hubWithTimeout for the same reason,
 * and so does mcPpSave's.
 *
 * The commit is raced against the shared 10 s budget, the status line says
 * "Saving…" while it is in flight, and a timeout says the one thing that decides the
 * outcome: keep the tab open. It deliberately does NOT say "failed" (the commit may
 * still land), and the genuine rejection path ("Save failed — check your
 * connection.") is unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn as fnOf } from './source.mjs';

const HUB = hubSource();

const SAVE_FN = fnOf(HUB, 'mcPpSave');
const SCALE_FN = fnOf(HUB, 'mcPpScaleGrades');
const TIMEOUT_FN = ['hubWithTimeout', 'hubErrorText', 'hubSaveRefused'].map(name => fnOf(HUB, name)).join('\n');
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
            runTransaction: async work => {
                const result = await work({
                    get: async () => ({ exists: false }),
                    set: (ref, data) => calls.sets.push({ path: ref._path, data })
                });
                await commit();
                return result;
            }
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n` +
        `let _ppDoc = { classId: 'C01', className: 'Α1', students: ['S001'], savedWeeks: {}, weeks: { 1: { S001: { attended: true } } } };\n` +
        `let _ppWeek = 1; function mcPpPaintGrid() {} let _ppDocId = 'teacher-uid-1__C01';\nlet _ppDirty = new Map([[1, 1]]);\n${SCALE_FN}\n${source}`, ctx);
    return {
        calls, timers, status,
        unsaved: () => vm.runInContext('[..._ppDirty.keys()]', ctx).join(),
        type: (week) => vm.runInContext(`_ppDirty.set(${week}, 99)`, ctx),
        fireTimers() { const due = [...timers.values()]; timers.clear(); due.forEach((t) => t.fn()); },
        run: () => ctx.mcPpSave()
    };
}

// The shipped function with the bound removed, rebuilt from the CURRENT source
// (lazily, so only the case that needs it is affected).
const oldSaveFn = () => {
    const bounded = 'await hubWithTimeout(write = commit(), HUB_SAVE_TIMEOUT_MS);';
    const saving = /\s*if \(status\) status\.textContent = hubT\('hub\.pp\.saving'[^\n]*\n/;
    assert.ok(SAVE_FN.includes(bounded), 'the bounded commit must still be there to un-do');
    assert.match(SAVE_FN, saving, 'the in-flight status must still be there to un-do');
    return SAVE_FN.replace(bounded, 'await commit();').replace(saving, '\n');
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

// Both fail without the change: any refusal was called a failed connection, and
// one that came after the wait message was not shown at all.
test('6. a refusal names its reason, also when it comes late', async () => {
    const refusal = Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' });
    const says = /^Not saved: the app has reached its limit for today\. It works again at 10:00.*What you typed is still here/s;
    const now = realm({ commit: () => Promise.reject(refusal) });
    await now.run();
    assert.match(now.status.textContent, says);

    let refuse;
    const late = realm({ commit: () => new Promise((_, no) => { refuse = no; }) });
    const done = late.run();
    for (let i = 0; i < 5; i++) await tick();
    late.fireTimers();
    await settled(done);
    assert.match(late.status.textContent, /keep the tab open/i);
    refuse(refusal);
    await tick();
    assert.match(late.status.textContent, says);
    assert.equal(late.unsaved(), '1', 'the grades still count as unsaved');
});

test('a week counts as saved only when its save came through, and not what was typed meanwhile', async () => {
    const good = realm({ commit: () => Promise.resolve() });
    await good.run();
    assert.equal(good.unsaved(), '', 'the hub would ask about saved grades');

    const meanwhile = realm({ commit: async () => { meanwhile.type(1); meanwhile.type(2); } });
    await meanwhile.run();
    assert.equal(meanwhile.unsaved(), '1,2');
    assert.match(meanwhile.status.textContent, /not saved/i);

    const refused = realm({ commit: () => Promise.reject(new Error('refused')) });
    await refused.run();
    assert.equal(refused.unsaved(), '1', 'the next Save would write nothing');
});
