/**
 * A teacher's message or scaffolding change has a deadline, so offline the
 * control does not stay "Sending…" forever, and the page says what is true of it:
 * it waits, and goes when the line is back.
 *
 * sendMessageToGroup reports a REJECTED write honestly (the feed says "Could not
 * deliver…") and every caller releases its busy marker in a finally after awaiting
 * it. The write itself,
 *
 *     this.db.collection('hints').doc(docId).set({...}).then(...).catch(...)
 *
 * would otherwise be raced by nothing, and an offline Firestore write never settles
 * (docs/OPERATIONS.md): sendGroupMessage would stay pending, the button would read
 * "Sending…" and stay disabled, the modal would stay open, and no activity item
 * would be logged. The same applies to _writeScaffolding's interventions.add().
 *
 * Both writes race through `_withTimeout(…, WRITE_TIMEOUT_MS)` (hub.html's
 * hubWithTimeout / HUB_SAVE_TIMEOUT_MS): at the deadline the busy marker is
 * released, the modal closes, and the optimistic scaffolding button is put back.
 *
 * Until 25 Dec 2026 the page then said "the message was not sent … try again", and
 * "the change was not applied". Neither was true: Firestore keeps the write and
 * sends it by itself when the line is back, so the teacher sent the message again
 * and the team read it twice, and a team got full writing support that the page
 * had said was refused. The page now says that it waits, takes the words out of
 * the box, and says "sent" when it lands (cases 1-3 and 6-9; the attention rail's
 * own buttons, which said nothing at all offline, in 8 and 9).
 * A write that the server REFUSES still reads "Could not deliver".
 * Fails against the code before that change: 7 of 9.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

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
    vm.runInNewContext(DASH, withMV(ctx));
    const D = win.Dashboard;
    D.WRITE_TIMEOUT_MS = 40;
    D.groups['Team A'] = { id: 'Team A', sessions: [{ id: 's1', teamId: 'T1' }] };
    D.selectedGroupId = 'Team A';
    const held = [];
    const hold = () => new Promise((ok, no) => held.push({ ok, no }));
    const settle = (how) => async () => { held.splice(0).forEach((w) => w[how](new Error('permission-denied'))); await new Promise((r) => setTimeout(r, 5)); };
    const back = settle('ok'), refuse = settle('no');
    D.db = {
        collection: () => ({
            doc: () => ({ set: hold }),   // unanswered, until the test lets the line back
            add: hold,
        }),
    };
    return { D, el: byId, back, refuse };
}

const within = (p, ms = 2000) => Promise.race([
    p.then(() => true),
    new Promise((r) => setTimeout(() => r(false), ms)),
]);

// ---------------------------------------------------------------------------

test('case 1: an offline group message releases the button, says that it waits, and says "sent" when it lands', async () => {
    const { D, el, back } = loadDashboard();
    el('group-message').value = 'look at the condenser';
    assert.ok(await within(D.sendGroupMessage()), 'the send must settle within the deadline');
    assert.equal(el('group-send-btn').disabled, false, 'the control must come back');
    assert.notEqual(el('group-send-btn').textContent, 'Sending…');
    assert.equal(D.activityLog.length, 1);
    assert.equal(D.activityLog[0].type, 'alert');
    assert.match(D.activityLog[0].message, /Not sent yet to Team A/);
    assert.match(D.activityLog[0].message, /Do not send it again/);
    assert.equal(el('group-message').value, '', 'the words are on their way: left in the box they went twice');
    await back();
    assert.equal(D.activityLog.length, 2);
    assert.match(D.activityLog[1].message, /^Message sent to Team A: "look at the condenser"/);
});

test('case 2: an offline broadcast closes the modal and says that it waits for every team', async () => {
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
    assert.match(summary.message, /Not sent yet to 2 teams/);
    assert.equal(el('broadcast-message').value, '');
});

test('case 3: an offline scaffolding change resolves false so the button goes back, and lights it when it lands', async () => {
    const { D, back } = loadDashboard();
    let applied;
    assert.ok(await within(D.setScaffolding('high').then((v) => { applied = v; })));
    assert.equal(applied, false, 'the optimistic paint must be reverted');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.equal(last.type, 'alert');
    assert.match(last.message, /Scaffolding for Team A has not changed yet/);
    assert.ok(!/not applied/.test(last.message), 'it will be applied when the line is back');
    let lit = null;
    D._paintScaffold = (level) => { lit = level; };
    await back();
    assert.equal(lit, 'high', 'the team has it now');
    assert.equal(D.activityLog[D.activityLog.length - 1].type, 'intervention');
});

test('case 4: both writes are raced through the shared deadline', () => {
    const body = code(DASH);
    for (const write of [/const write = this\.db\.collection\('hints'\)\.doc\(docId\)\.set\(/,
        /const write = this\.db\.collection\('interventions'\)\.add\(/]) {
        const at = body.search(write);
        assert.ok(at > 0, String(write));
        assert.match(body.slice(at, at + 1600), /return this\._withTimeout\(write, this\.WRITE_TIMEOUT_MS\)\.then\(/, 'the budget is the shared constant');
    }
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

test('case 6: a hint, and the message dialog, wait in the same words', async () => {
    const { D, el } = loadDashboard();
    assert.ok(await within(D.sendHint()));
    assert.match(D.activityLog.at(-1).message, /Not sent yet to Team A/);
    D.selectedGroupId = 'Team A';
    el('modal-group-message').value = 'two minutes left';
    assert.ok(await within(D.sendModalGroupMessage()));
    assert.equal(el('modal-group-message').value, '');
    await new Promise((r) => setTimeout(r, 40));
    assert.match(el('dash-toast-alert').textContent, /Not sent yet to Team A.*Do not send it again/);
});

test('case 7: a message that waited and was then refused says so', async () => {
    const { D, el, refuse } = loadDashboard();
    el('group-message').value = 'look at the condenser';
    await D.sendGroupMessage();
    await refuse();
    assert.match(D.activityLog.at(-1).message, /Could not deliver to Team A — the message was not sent/);
});

// The attention rail's own buttons (attention-queue.js), on the live page and on the hub.
function pressOnRail(actionId, lang, answer) {
    const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
    const fn = (name) => {
        const at = AQ.indexOf('    function ' + name + '(');
        assert.ok(at >= 0, name);
        return AQ.slice(at, AQ.indexOf('\n    }\n', at) + 7);
    };
    const toasts = [], timers = [];
    const write = () => answer;
    const db = { collection: () => ({ doc: () => ({ set: write }), add: write }) };
    new Function('getDb', 'currentLang', 'toast', 'stubbed', 'getTeams', 'getCurrentSession', 'setTimeout', 'clearTimeout',
        `${fn('sayWhileWaiting')}\n${fn('writeHintDoc')}\n${fn('handleAction')}\nreturn handleAction;`)(
        () => db, () => lang, (m) => toasts.push(m), () => toasts.push('stub'), () => [], () => ({}),
        (f, ms) => { timers.push({ f, ms }); return timers.length - 1; }, (i) => { timers[i] = null; },
    )(actionId, { who: 'Team A', meta: { teamId: 'T1' } });
    return { toasts, late: () => timers.filter(Boolean).forEach((t) => t.f()), timers };
}

test('case 8: a button of the rail that gets no answer says so, once, in the page\'s language', async () => {
    for (const action of ['send-hint', 'send-nudge', 'nudge-turns', 'add-scaffolding']) {
        for (const [lang, words] of [['en', /^Not sent yet:.*Do not press it again/], ['el', /^Δεν στάλθηκε ακόμη:.*Μην το πατήσετε ξανά/]]) {
            let ok;
            const r = pressOnRail(action, lang, new Promise((res) => { ok = res; }));
            r.late();
            assert.equal(r.toasts.length, 1, action);
            assert.match(r.toasts[0], words);
            ok();
            await new Promise((res) => setImmediate(res));
            assert.equal(r.toasts.length, 2, action + ' says that it went');
        }
    }
});

test('case 9: a button of the rail that is answered at once says only that it went', async () => {
    const r = pressOnRail('send-hint', 'en', Promise.resolve());
    await new Promise((res) => setImmediate(res));
    r.late();
    assert.deepEqual(r.toasts, ['Hint sent to Team A']);
});
