/**
 * A teacher's message or scaffolding change had no deadline, so
 * offline the control stayed "Sending…" forever.
 *
 * The fix made sendMessageToGroup honest about a REJECTED write (the feed
 * says "Could not deliver…") and every caller releases its busy marker in
 * a finally after awaiting it. But the write itself was
 *
 *     this.db.collection('hints').doc(docId).set({...}).then(...).catch(...)
 *
 * with nothing racing it, and an offline Firestore write never settles
 * (docs/OPERATIONS.md). Observed in node:vm with a set() that never
 * resolves: sendGroupMessage stayed pending, the button read "Sending…"
 * and stayed disabled, the modal stayed open, and no activity item —
 * success or failure — was ever logged. The same shape sat under
 * _writeScaffolding's interventions.add().
 *
 * Fixed by racing both writes through `_withTimeout(…, WRITE_TIMEOUT_MS)`
 * (hub.html's hubWithTimeout / HUB_SAVE_TIMEOUT_MS): a timeout rejects, so
 * the EXISTING catch branch logs the honest "Could not deliver… Check your
 * connection" item, the busy marker is released, the modal closes, and the
 * optimistic scaffolding button is put back.
 *
 * Deliberately NOT changed: the resolving and rejecting paths and their
 * messages (teacher-send-status.test.mjs still pins them); a write that
 * lands late is not double-reported, because the chain is the same promise.
 *
 * Fails against the unmodified tree: 4 of 5.
 * (Case 5 pins the unchanged success path and passes either way.)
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
        id, style: {}, dataset: {}, textContent: 'Send', innerHTML: '', title: '', value: '',
        checked: false, disabled: false, children: { length: 0 },
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {},
        insertAdjacentHTML() {}, appendChild() {}, remove() {},
    };
}

function loadDashboard() {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage, addEventListener() {}, dispatchEvent() {}, MarsErasure: { isErasing: () => false } };
    const els = {};
    const byId = (id) => (els[id] ||= stubElement(id));
    const ctx = {
        window: win, localStorage,
        document: {
            addEventListener() {}, getElementById: byId,
            querySelector: () => null, querySelectorAll: () => [],
            createElement: () => stubElement('created'), body: stubElement('body'),
            activeElement: null,
        },
        console: { log() {}, info() {}, warn() {}, error() {} },
        mvAlert: (m) => ctx._alerts.push(m),
        mvConfirm: async () => true,
        MutationObserver: function () { return { observe() {} }; },
        setInterval: () => 0,
        setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; },
        clearTimeout,
        Date, JSON, Math, Number, Object, Array, Promise, String, Set, Map, isFinite, parseInt,
        _alerts: [],
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, ctx);
    const D = win.Dashboard;
    D.WRITE_TIMEOUT_MS = 40;
    D.groups['Team A'] = { id: 'Team A', sessions: [{ id: 's1', teamId: 'T1' }] };
    D.selectedGroupId = 'Team A';
    D.db = {
        collection: () => ({
            doc: () => ({ set: () => new Promise(() => {}) }),   // never settles
            add: () => new Promise(() => {}),
        }),
    };
    return { D, el: byId };
}

const within = (p, ms = 2000) => Promise.race([
    p.then(() => true),
    new Promise((r) => setTimeout(() => r(false), ms)),
]);

// ---------------------------------------------------------------------------

test('case 1: an offline group message releases the button and reports non-delivery', async () => {
    // The finding.
    const { D, el } = loadDashboard();
    el('group-message').value = 'look at the condenser';
    assert.ok(await within(D.sendGroupMessage()), 'the send must settle within the deadline');
    assert.equal(el('group-send-btn').disabled, false, 'the control must come back');
    assert.notEqual(el('group-send-btn').textContent, 'Sending…');
    assert.equal(D.activityLog.length, 1);
    assert.equal(D.activityLog[0].type, 'alert');
    assert.match(D.activityLog[0].message, /Could not deliver to Team A/);
    assert.match(D.activityLog[0].message, /Check your connection/);
    assert.equal(el('group-message').value, 'look at the condenser', 'the words are kept for a retry');
});

test('case 2: an offline broadcast closes the modal and says nobody was reached', async () => {
    const { D, el } = loadDashboard();
    D.groups['Team B'] = { id: 'Team B', sessions: [{ id: 's2', teamId: 'T2' }] };
    el('broadcast-message').value = 'five minutes left';
    el('broadcast-type').value = 'info';
    let closed = false;
    D.closeModal = (id) => { if (id === 'broadcast-modal') closed = true; };
    assert.ok(await within(D.sendBroadcast()));
    assert.equal(el('broadcast-send-btn').disabled, false);
    assert.ok(closed, 'the modal must not stay open on a dead connection');
    const summary = D.activityLog[D.activityLog.length - 1];
    assert.equal(summary.type, 'alert');
    assert.match(summary.message, /reached 0 of 2 teams/);
});

test('case 3: an offline scaffolding change resolves false so the button goes back', async () => {
    const { D } = loadDashboard();
    let applied;
    assert.ok(await within(D.setScaffolding('high').then((v) => { applied = v; })));
    assert.equal(applied, false, 'the optimistic paint must be reverted');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.equal(last.type, 'alert');
    assert.match(last.message, /Could not change scaffolding for Team A/);
});

test('case 4: both writes are raced through the shared deadline', () => {
    const body = code(DASH);
    assert.match(body, /return this\._withTimeout\(this\.db\.collection\('hints'\)\.doc\(docId\)\.set\(/);
    assert.match(body, /return this\._withTimeout\(this\.db\.collection\('interventions'\)\.add\(/);
    assert.match(body, /\}\), this\.WRITE_TIMEOUT_MS\)\.then\(/, 'the budget is the shared constant');
});

test('case 5: a write that lands still reads "sent"', async () => {
    const { D, el } = loadDashboard();
    D.db = { collection: () => ({ doc: () => ({ set: () => Promise.resolve() }) }) };
    el('group-message').value = 'nice work';
    await D.sendGroupMessage();
    assert.equal(D.activityLog[0].type, 'message');
    assert.match(D.activityLog[0].message, /Message sent to Team A/);
    assert.equal(el('group-message').value, '', 'cleared only once delivered');
});
