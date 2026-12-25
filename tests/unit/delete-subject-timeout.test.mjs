/**
 * deleteSubject bounds its Firestore delete after the confirm dialog, so offline
 * it tells the teacher what happened.
 *
 *     if (db) await db.collection('subjects').doc(id).delete();
 *     SubjectsRegistry.removeCached(id);
 *
 * A Firestore write promise settles on SERVER ACK; offline it never settles, so
 * unbounded the cache removal, the re-render and "Subject deleted." would never run
 * and no error would show. Like its sibling saveSubject (hubWithTimeout /
 * HUB_SAVE_TIMEOUT_MS), the delete is raced against the same budget and a timeout
 * tells the teacher to keep the tab open. It deliberately does NOT remove the
 * subject from the local cache on timeout: the delete has not landed, and painting
 * it gone would be a lie. The genuine rejection path ("Could not delete: …") is
 * unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn as fnOf } from './source.mjs';

const HUB = hubSource();

const DELETE_FN = fnOf(HUB, 'writeSubject') + '\n' + fnOf(HUB, 'deleteSubject');
const TIMEOUT_FN = fnOf(HUB, 'hubWithTimeout');
const ERROR_FN = fnOf(HUB, 'hubErrorText');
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
        hubT: (key, fallback) => fallback,
        mvConfirm: async () => true,
        getClasses: () => [],
        renderSubjectsManager: () => { calls.rendered++; },
        populateSpecializationDropdown: () => {},
        subjectsStatus: (msg, kind) => calls.status.push({ msg, kind }),
        db: {
            collection: () => ({ doc: id => ({ id, delete: del }) }),
            async runTransaction(work) {
                let pending;
                const result = await work({
                    get: async ref => ({ exists: true, data: () => ctx.SubjectsRegistry.get(ref.id) }),
                    delete: ref => { pending = ref.delete(); }
                });
                await pending;
                return result;
            }
        }
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(`${BUDGET}\n${TIMEOUT_FN}\n${ERROR_FN}\n${source}`, ctx);
    return {
        calls, timers,
        fireTimers() { const due = [...timers.values()]; timers.clear(); due.forEach((t) => t.fn()); },
        run: () => ctx.deleteSubject('welding')
    };
}

// Rebuilt from the CURRENT source, lazily, so only the case that needs it
// fails without the guard.
const oldDeleteFn = () => {
    const bounded = 'await hubWithTimeout(db.runTransaction(';
    const end = '}), HUB_SAVE_TIMEOUT_MS);';
    assert.ok(DELETE_FN.includes(bounded) && DELETE_FN.includes(end), 'the delete transaction has a timeout');
    return DELETE_FN.replace(bounded, 'await db.runTransaction(').replace(end, '});');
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
    assert.match(last.msg, /deletion is still unconfirmed/i);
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
