/**
 * The dashboard's Start could still hang silently, upstream of the
 * fix that routed the publish through _sessionWrite.
 *
 * The fix routed the session publish through _sessionWrite (WRITE_TIMEOUT_MS),
 * so an offline Start says "NOT started" instead of nothing. But the
 * prior-session sweep that runs BEFORE it was ported from hub.html without
 * the hub's timeout: `await Promise.all(...ref.update({ state: 'ended',
 * endedReason: 'superseded' }))`, awaited bare. The dashboard enables
 * persistence and listens to its own classSessions doc, so offline the
 * teacherId get() resolves from cache while the update() never settles —
 * and startNewSession stopped there: no session, no feed item, no warning,
 * a dead Start button. The realistic trigger is an earlier fix's own recovery story:
 * a timed-out Start leaves its set() queued as a pending mutation the
 * cache query returns as ACTIVE, so the "press Start again" the teacher is
 * told to do parks on the sweep forever.
 *
 * Observed in node:vm with a prior ACTIVE doc for the same teacher and
 * class whose ref.update() never settles: startNewSession() had not
 * settled after 400 ms, classSession null, activityLog empty, no warn.
 *
 * Fixed by wrapping the Promise.all in the file's own _withTimeout with
 * WRITE_TIMEOUT_MS — the hub's shape. On timeout the existing catch logs
 * "Could not end prior active sessions" and the flow carries on to the
 * guarded publish, which reports honestly.
 *
 * Deliberately NOT changed: a resolving sweep still ends the prior doc; a
 * timed-out sweep does not block a publish that lands (the pending update
 * stays queued in the SDK, as in the hub).
 *
 * Fails against the unmodified tree: 3 of 4.
 * (Case 3 pins the sweep the fix had to keep and passes either way — a
 *  resolving update() never reaches the deadline.)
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
const DASH = read('ar-app/teacher-dashboard/dashboard.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function stubElement(id) {
    return {
        id, style: {}, dataset: {}, textContent: '', innerHTML: '', title: '', value: '',
        checked: false, disabled: false, children: { length: 0 },
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
        insertAdjacentHTML() {}, appendChild() {}, remove() {},
    };
}

/**
 * Start a session for teacher-A / C01 over a Firestore holding one prior
 * ACTIVE doc of the same class. `update` and `publish` say whether the
 * sweep's ref.update() and the publish's doc().set() resolve or never
 * settle. Real timers, so the deadline can actually fire.
 */
function start({ update = 'hang', publish = 'hang' } = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage, addEventListener() {}, dispatchEvent() {}, MarsErasure: { isErasing: () => false } };
    const ctx = {
        window: win, localStorage,
        document: {
            addEventListener() {}, getElementById: stubElement, querySelector: () => null,
            querySelectorAll: () => [], createElement: () => stubElement('created'),
            body: { appendChild() {} },
        },
        console: { log() {}, info() {}, warn: (m) => ctx._warns.push(String(m)), error() {} },
        mvAlert() {}, mvConfirm: async () => true,
        MutationObserver: function () { return { observe() {} }; },
        setInterval: () => 0,
        setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; },
        clearTimeout,
        Date, JSON, Math, Number, Object, Array, Promise, String, Set, Map, isFinite, parseInt,
        _warns: [],
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, ctx);
    const D = win.Dashboard;
    D.WRITE_TIMEOUT_MS = 40;     // the deadline, shortened for the test
    D.teacherScope = { uid: 'teacher-A', isAdmin: false };
    localStorage.setItem('marsvet-classes', JSON.stringify([
        { name: 'HVAC QA A', week: 3, track: 'hvac', specId: 'C01' },
    ]));
    localStorage.setItem('marsvet-selected-class', 'HVAC QA A');
    win.SCENARIOS_DATA = { 'hvac-refrigeration': { scenarios: [{ id: 'hvac-refrigeration-03', week: 3, locations: [] }] } };

    const settle = (mode) => (mode === 'hang' ? new Promise(() => {}) : Promise.resolve());
    const ended = [];
    const prior = {
        id: 'session_prior',
        data: () => ({ state: 'active', classId: 'C01', className: 'HVAC QA A', teacherId: 'teacher-A' }),
        ref: { update: (patch) => { ended.push(patch); return settle(update); } },
    };
    const query = () => ({ where: query, orderBy: query, limit: query,
        get: async () => ({ empty: false, docs: [prior] }), onSnapshot: () => () => {} });
    D.db = { collection: () => ({
        ...query(),
        doc: () => ({ set: () => settle(publish), update: () => settle(publish),
            onSnapshot: () => () => {}, get: async () => ({ exists: false }) }),
    }) };
    return { D, ended, warns: ctx._warns };
}

/**
 * Resolves to true when `p` settles within `ms`, false when it does not.
 * The race timer is ref'd so the loop stays alive for the deadlines.
 */
const settlesWithin = (p, ms) => Promise.race([
    p.then(() => true, () => true),
    new Promise((r) => setTimeout(() => r(false), ms)),
]);

// ---------------------------------------------------------------------------

test('case 1: a prior doc whose update never settles no longer parks Start — it says NOT started', async () => {
    // The finding.
    const { D, warns } = start({ update: 'hang', publish: 'hang' });
    assert.ok(await settlesWithin(D.startNewSession(), 400),
        'Start must settle within the budget (WRITE_TIMEOUT_MS for the sweep, the same again for the publish)');
    assert.equal(D.classSession, null, 'nothing adopted on a publish that never landed');
    assert.ok(warns.some((m) => /Could not end prior active sessions/.test(m)),
        'the timed-out sweep goes through the existing warn');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.ok(last && last.type === 'alert' && /NOT started/.test(last.message),
        'the honest path must be reached');
});

test('case 2: a timed-out sweep does not block a publish that lands', async () => {
    const { D, warns } = start({ update: 'hang', publish: 'ok' });
    assert.ok(await settlesWithin(D.startNewSession(), 400));
    assert.ok(D.classSession && D.classSession.state === 'active', 'the session starts');
    assert.ok(warns.some((m) => /Could not end prior active sessions/.test(m)));
});

test('case 3: a resolving sweep still ends the prior same-class doc', async () => {
    const { D, ended } = start({ update: 'ok', publish: 'ok' });
    await D.startNewSession();
    // JSON round-trip: the patch object was built inside the vm realm.
    assert.deepEqual(JSON.parse(JSON.stringify(ended)), [{ state: 'ended', endedReason: 'superseded' }]);
    assert.ok(D.classSession && D.classSession.state === 'active');
});

test('case 4: the sweep is raced through the file\'s own _withTimeout, as the hub\'s is', () => {
    const at = DASH.indexOf('async startNewSession() {');
    assert.notEqual(at, -1);
    const body = code(DASH.slice(at, DASH.indexOf('\n    },', at)));
    assert.match(body, /await this\._withTimeout\(Promise\.all\(priorSnap\.docs[\s\S]*?endedReason: 'superseded' \}\)\)\), this\.WRITE_TIMEOUT_MS\)/,
        'the Promise.all of supersede updates must be bounded by WRITE_TIMEOUT_MS');
    assert.ok(!/await Promise\.all\(priorSnap/.test(body), 'no bare await on the sweep');
});
