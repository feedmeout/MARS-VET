/**
 * Two ways the paper micro-survey's retry flush wasted its budget.
 *
 * ── A denied response blocked every response behind it ────────────────────
 *
 * flushUnsynced() broke out of its loop at the first failure of ANY kind.
 * The comment justified the break with "one timeout means the network is down",
 * which is right for a timeout — but the rule for paper_micro_surveys
 * allows create only, so a response whose create landed without an observed
 * ack is permission-denied on every retry (the exact case PMS_MAX_SYNC_TRIES
 * exists for). With such a response at the head of the local queue, each
 * flush attempted it, was denied, and stopped before reaching responses
 * that had genuinely never been sent. Observed in a node:vm realm with a
 * Firestore fake that denies A and accepts B: flushes 1-4 attempted only A;
 * B reached Firestore on flush 5, i.e. five stations later.
 *
 * An earlier fix's flushQueue on the questionnaire — which the same comment cites as
 * the lesson — already distinguished the two ("a rejecting (not hanging)
 * write keeps trying the rest"). _syncToCloud now resolves 'synced',
 * 'timeout' or 'failed', and the pass stops only on 'timeout'.
 *
 * ── Overlapping flushes doubled the writes and the try count ──────────────
 *
 * show() and the window "online" listener both fire-and-forget a flush, with
 * no in-flight guard. Two calls before the first settled re-issued .set()
 * for the same document id (observed: writes ["A", "A"]) and each timeout
 * charged _tries separately (observed: 2 from one overlapping pair, against
 * a cap of 5). flushUnsynced now keeps the running pass on the instance and
 * hands it to any caller arriving mid-pass.
 *
 * DELIBERATELY KEPT: the stop-at-first-timeout rule, and the try cap. The
 * pin for the former is re-fixtured with a hanging write in
 * paper-survey-save-status.test.mjs; its header says why.
 *
 * Fails against the unmodified tree: 3 of 5
 * (cases 2 and 4 pin behaviour that was already right)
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
const SRC = readFileSync(resolve(repo, 'ar-app/components/paper-micro-survey.js'), 'utf8');

const LOCAL_KEY = 'marsvet-paper-micro-surveys';
const tick = () => new Promise((r) => setImmediate(r));

/**
 * A realm holding the real component, with a Firestore fake whose behaviour
 * is decided per document id: 'ok' | 'deny' | 'hang'.
 */
function realm(behaviour) {
    const store = new Map();
    const writes = [];
    const timers = new Map();
    const ctx = {
        console: { warn() {}, log() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        sessionStorage: { getItem: () => null },
        setTimeout: (fn, ms) => { const id = Symbol(); timers.set(id, { fn, ms }); return id; },
        clearTimeout: (id) => timers.delete(id),
        Promise, Object, Array, JSON, Date, Math, Symbol, Error, CustomEvent: class {},
        document: {
            documentElement: { lang: 'en' },
            getElementById: () => null,
            createElement: () => ({ style: {} }),
            body: { appendChild() {} },
            head: { appendChild() {} },
            addEventListener() {},
        },
        firebase: {
            apps: [{}],
            firestore: () => ({
                collection: () => ({
                    doc: (id) => ({
                        set: () => {
                            writes.push(id);
                            const b = behaviour(id);
                            if (b === 'deny') return Promise.reject(new Error('permission-denied'));
                            if (b === 'hang') return new Promise(() => {});
                            return Promise.resolve();
                        },
                    }),
                }),
            }),
        },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    ctx.LA = null;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return {
        writes, timers,
        survey: ctx.window.PaperMicroSurvey,
        seed: (rows) => store.set(LOCAL_KEY, JSON.stringify(rows)),
        stored: () => JSON.parse(store.get(LOCAL_KEY) || '[]'),
        fireTimers() {
            const due = [...timers.values()];
            timers.clear();
            due.forEach((t) => t.fn());
        },
    };
}

const response = (id, tries = 0) => ({
    id, stationId: 'paper_7A_W2_S3', studentId: 'P_1f4a9c22',
    timestamp: '2026-09-01T10:00:00.000Z',
    selfSharedInfo: true, speakingAmount: 3, teamDiscussed: true,
    _synced: false, _tries: tries,
});

test('case 1: a denied response at the head does not block the ones behind it', async () => {
    // A's create landed without an ack (tries 1); B was never sent.
    const r = realm((id) => (id === 'A' ? 'deny' : 'ok'));
    r.seed([response('A', 1), response('B')]);
    const sent = await r.survey.flushUnsynced();
    assert.deepEqual(r.writes, ['A', 'B'], 'B must be attempted in the same pass');
    assert.equal(sent, 1);
    const [a, b] = r.stored();
    assert.equal(b._synced, true, 'B reached Firestore on the first flush, not the fifth');
    assert.equal(a._synced, false);
    assert.equal(a._tries, 2, 'and A still burns a try toward the cap');
});

test('case 2: a timeout still stops the pass', async () => {
    const r = realm(() => 'hang');
    r.seed([response('A'), response('B'), response('C')]);
    const flush = r.survey.flushUnsynced();
    for (let i = 0; i < 4; i++) await tick();
    r.fireTimers();
    const sent = await flush;
    assert.equal(sent, 0);
    assert.deepEqual(r.writes, ['A'], 'one timeout is the whole verdict on the network');
});

test('case 3: overlapping calls share one pass and one write', async () => {
    const r = realm(() => 'hang');
    r.seed([response('A')]);
    const p1 = r.survey.flushUnsynced();
    const p2 = r.survey.flushUnsynced();          // the "online" blip
    for (let i = 0; i < 4; i++) await tick();
    assert.deepEqual(r.writes, ['A'], 'the same document was written twice');
    assert.equal(r.timers.size, 1, 'one write, one timeout race');
    r.fireTimers();
    for (let i = 0; i < 6; i++) await tick();
    assert.deepEqual([await p1, await p2], [0, 0], 'both callers see the pass settle');
});

test('case 4: once a pass has settled the next call starts a fresh one', async () => {
    const r = realm(() => 'ok');
    r.seed([response('A')]);
    assert.equal(await r.survey.flushUnsynced(), 1);
    r.seed([...r.stored(), response('B')]);
    assert.equal(await r.survey.flushUnsynced(), 1, 'B, queued after the first pass, is sent by the second');
    assert.deepEqual(r.writes, ['A', 'B']);
});

test('case 5: an overlapping pair charges one try, not two', async () => {
    const r = realm(() => 'hang');
    r.seed([response('A')]);
    const p1 = r.survey.flushUnsynced();
    const p2 = r.survey.flushUnsynced();
    for (let i = 0; i < 4; i++) await tick();
    r.fireTimers();
    for (let i = 0; i < 6; i++) await tick();
    r.fireTimers();                                 // nothing left to fire
    await p1; await p2;
    assert.equal(r.stored()[0]._tries, 1,
        'five attempts must mean five flushes, not two and a half');
});
