/**
 * The questionnaire's Submit hung forever offline: button stuck,
 * response lost.
 *
 * The mechanism is specific and worth stating, because the page ALREADY had
 * an offline queue and a try/catch around the write — so at a glance it looks
 * handled. It is not:
 *
 *   Firestore's set() promise resolves only when the write is ACKNOWLEDGED BY
 *   THE SERVER. With the SDK loaded but no network it does not reject — it
 *   simply never settles.
 *
 * `dbReady` only means the SDK initialised, so a student on school wifi that
 * has dropped goes straight past the `if (!dbReady) throw` and awaits a
 * promise that never resolves. The button stays disabled, the catch that
 * queues the answers never runs, and the done card never appears.
 *
 * The fix races the write against a timeout so the existing offline path can
 * finally run. A timeout can only ever cause a duplicate WRITE, never a
 * duplicate ROW: doc.id is computed once per submission, so a queued copy
 * re-sets the same document.
 *
 * The functions are extracted from the page's inline <script> by
 * brace-matching, the same technique as team-progress-grouping.test.mjs.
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
const SRC = readFileSync(resolve(repo, 'ar-app', 'research-questionnaire.html'), 'utf8');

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
    const body = src.slice(start, i + 1);
    assert.ok(body.length > 40, `extracted ${signature} is suspiciously short`);
    return body;
}

// Build a context holding withTimeout / saveDoc / queueDoc / flushQueue over a
// controllable Firestore and localStorage.
// The fix gave flushQueue two collaborators — AUTO_ID and markDone — so it can
// set the wave lock the moment a queued response finally lands, and a
// formUntouched()/renderForm() pair so a wave that just locked stops offering
// a form. They are supplied here rather than stubbed away: the function under
// test is flushQueue itself, and the tests in
// questionnaire-save-status.test.mjs assert on what the collaborators record.
function load({ setBehaviour = 'resolve', limitBytes = Infinity, seed = {},
                autoId = '', untouched = true } = {}) {
    const store = new Map(Object.entries(seed));
    const writes = [];
    const marked = [];
    let renders = 0;
    const used = () => [...store.entries()]
        .reduce((n, [k, v]) => n + k.length + String(v).length, 0);

    const setImpl = (doc) => {
        writes.push(doc);
        if (setBehaviour === 'resolve') return Promise.resolve();
        if (setBehaviour === 'reject') return Promise.reject(new Error('permission'));
        return new Promise(() => {});          // 'hang' — offline Firestore
    };

    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => {
                const prev = store.get(k);
                store.set(k, String(v));
                if (used() > limitBytes) {
                    if (prev === undefined) store.delete(k); else store.set(k, prev);
                    const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e;
                }
            },
            removeItem: (k) => store.delete(k),
        },
        firebase: {
            firestore: () => ({
                collection: () => ({ doc: () => ({ set: setImpl }) }),
            }),
        },
        dbReady: true,
        AUTO_ID: autoId,
        markDone: (wave) => marked.push(wave),
        formUntouched: () => untouched,
        renderForm: () => { renders++; },
        Promise, Error, JSON, Array, Object, String, Date, Math,
        setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`const QUEUE_KEY = 'marsvet_questionnaire_queue';`, ctx);
    // Take the real timeout from the page rather than hardcoding it here, so
    // the tests cannot drift from the value that actually ships.
    const timeoutSrc = SRC.match(/const SAVE_TIMEOUT_MS = \d+;/);
    assert.ok(timeoutSrc, 'SAVE_TIMEOUT_MS must be declared in the page');
    vm.runInContext(timeoutSrc[0], ctx);
    vm.runInContext(extractFunction(SRC, 'function withTimeout(promise, ms)'), ctx);
    vm.runInContext(extractFunction(SRC, 'async function saveDoc(doc)'), ctx);
    vm.runInContext(extractFunction(SRC, 'function queueDoc(doc)'), ctx);
    // flushQueue now refuses to transmit for a withdrawn student. The
    // REAL predicate is lifted, not stubbed: it only reads localStorage, which
    // the harness already fakes, so lifting keeps the thing that decides
    // whether a withdrawal is honoured genuinely under test.
    vm.runInContext(extractFunction(SRC, 'function consentWithdrawn()'), ctx);
    vm.runInContext(extractFunction(SRC, 'async function flushQueue()'), ctx);
    return { ctx, store, writes, marked, renders: () => renders };
}

const doc = (id = 'q_T1_ABC_123') => ({ id, timepoint: 'T1', sflcas_1: 3 });
const queued = (store) => JSON.parse(store.get('marsvet_questionnaire_queue') || '[]');

test('an offline write REJECTS instead of hanging forever', async () => {
    // The finding. Firestore's set() never settles offline, so the await
    // above it never returned and the catch that queues never ran.
    const { ctx } = load({ setBehaviour: 'hang' });
    await assert.rejects(() => ctx.saveDoc(doc()), /timeout/,
        'the write must give up rather than hang');
});

test('the timeout is generous enough not to libel a slow connection', () => {
    // Calling a working-but-slow network "offline" shows the student a
    // warning that their answers are queued when they actually went through.
    assert.match(SRC, /SAVE_TIMEOUT_MS = (\d+)/);
    const ms = Number(SRC.match(/SAVE_TIMEOUT_MS = (\d+)/)[1]);
    assert.ok(ms >= 8000, `${ms}ms is too eager for school wifi`);
    assert.ok(ms <= 30000, `${ms}ms leaves the student staring at a dead button`);
});

test('a successful write still resolves normally', () => {
    // The happy path must not pay for the guard.
    const { ctx, writes } = load({ setBehaviour: 'resolve' });
    return ctx.saveDoc(doc()).then(() => {
        assert.equal(writes.length, 1, 'the write still happens');
    });
});

test('the timeout timer is cleared when the write wins the race', async () => {
    // A pending 10s timer per submission would keep the page alive and, in a
    // kiosk flow filling in a whole class, pile up.
    const { ctx } = load({ setBehaviour: 'resolve' });
    const before = process.getActiveResourcesInfo
        ? process.getActiveResourcesInfo().filter(r => r === 'Timeout').length : 0;
    await ctx.saveDoc(doc());
    const after = process.getActiveResourcesInfo
        ? process.getActiveResourcesInfo().filter(r => r === 'Timeout').length : 0;
    assert.ok(after <= before, 'no timer may be left pending after a fast write');
});

test('queueDoc reports whether the answers were actually stored', () => {
    // It used to swallow every failure into a console warning while the caller
    // showed the "done" card — telling a student their work was saved when
    // nothing had been written anywhere.
    const ok = load();
    assert.equal(ok.ctx.queueDoc(doc()), true);
    assert.equal(queued(ok.store).length, 1);

    const full = load({ limitBytes: 10 });
    assert.equal(full.ctx.queueDoc(doc()), false, 'a full device must report failure');
});

test('a corrupt queue is rebuilt, not allowed to lose the submission', () => {
    // Same JSON.parse class as an earlier fix's session index: the parse sat inside the
    // try, so a corrupt queue threw and took the CURRENT submission down with it.
    const { ctx, store } = load({ seed: { marsvet_questionnaire_queue: '{not json' } });
    assert.equal(ctx.queueDoc(doc()), true);
    assert.equal(queued(store).length, 1, 'the new submission is kept');
});

test('a queue holding valid JSON of the wrong shape is rebuilt too', () => {
    const { ctx, store } = load({ seed: { marsvet_questionnaire_queue: '42' } });
    assert.equal(ctx.queueDoc(doc()), true);
    assert.equal(queued(store).length, 1);
});

test('flushQueue stops at the first timeout instead of serially hanging', async () => {
    // Each saveDoc now waits up to SAVE_TIMEOUT_MS. Ten queued submissions on
    // a dead network would otherwise sit here for a hundred seconds
    // re-learning the same fact.
    const q = Array.from({ length: 5 }, (_, i) => doc(`q_T1_ABC_${i}`));
    const { ctx, store, writes } = load({
        setBehaviour: 'hang',
        seed: { marsvet_questionnaire_queue: JSON.stringify(q) },
    });
    await ctx.flushQueue();
    assert.equal(writes.length, 1, 'only the first is attempted');
    assert.equal(queued(store).length, 5, 'and none are lost');
});

test('flushQueue still drains everything when the network is up', () => {
    const q = Array.from({ length: 3 }, (_, i) => doc(`q_T1_ABC_${i}`));
    const { ctx, store, writes } = load({
        setBehaviour: 'resolve',
        seed: { marsvet_questionnaire_queue: JSON.stringify(q) },
    });
    return ctx.flushQueue().then(() => {
        assert.equal(writes.length, 3, 'all three sent');
        assert.equal(queued(store).length, 0, 'queue emptied');
    });
});

test('a rejecting (not hanging) write keeps trying the rest', async () => {
    // A per-document rejection — a schema/rules refusal, say — is not evidence
    // the network is down, so it must not abort the whole flush.
    const q = Array.from({ length: 3 }, (_, i) => doc(`q_T1_ABC_${i}`));
    const { ctx, store, writes } = load({
        setBehaviour: 'reject',
        seed: { marsvet_questionnaire_queue: JSON.stringify(q) },
    });
    await ctx.flushQueue();
    assert.equal(writes.length, 3, 'every document is attempted');
    assert.equal(queued(store).length, 3, 'and all are kept for a later retry');
});

test('a lost submission does NOT show the done card', () => {
    // The honesty half: if queueDoc fails there is nowhere the answers exist,
    // so the student must be told and allowed to retry rather than shown a
    // success screen.
    const submit = SRC.slice(SRC.indexOf('const btn = document.getElementById(\'submit-btn\')'),
                             SRC.indexOf('function resetForNextStudent'));
    assert.ok(submit.length > 200, 'the submit tail must still be findable');
    assert.match(submit, /if \(queueDoc\(doc\)\)/, 'the queue result must be checked');
    assert.match(submit, /btn\.disabled = false/, 'the button must be re-enabled to retry');
    assert.match(submit, /NOT saved/, 'and the student told plainly');
    assert.match(submit, /ΔΕΝ αποθηκεύτηκαν/, 'in Greek too — this page is Greek-first');
});
