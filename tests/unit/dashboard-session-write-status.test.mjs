/**
 * The orchestration dashboard's session controls report what the write did, and
 * settle offline.
 *
 * Start / Lock / Unlock / End / auto-lock must not have the optimistic shape:
 *
 *     session.state = 'locked';                       // adopted FIRST
 *     try { await db...update({ state: 'locked' }); }
 *     catch (error) { console.error(...); }           // swallowed
 *     this._persistLocalSessionRecord();              // mirror says locked
 *     this.addActivityItem({ message: 'Session LOCKED - submissions disabled' });
 *
 * With a rejecting update(), Lock would flip memory and the localStorage mirror
 * (which the attention queue reads) to 'locked' and announce it while the
 * classSessions doc stayed ACTIVE and students could still submit; End on a
 * rejected update would still call _clearClassSession(), dropping the local record
 * and the doc listener (the only handle to a doc still admitting students) and
 * announce "Session ended"; and a set() that never settles (an offline SDK queue)
 * would park Start forever with no session, no popup and a dead button. Like the
 * hub's `_sessionWrite`, the dashboard uses a bounded write
 * (WRITE_TIMEOUT_MS) and reports the real outcome; the tests load dashboard.js in
 * node:vm against a fake Firestore.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { sessionBatch, lessonControls } from './session-start.mjs';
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

// Code only — a comment quotes the old shape in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-matched object-literal member, skipping strings and comments. */
function member(sig) {
    const at = DASH.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = DASH.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < DASH.length; i++) {
        const c = DASH[i], next = DASH[i + 1];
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    return DASH.slice(at, i + 1);
}

// ---------------------------------------------------------------------------
// The whole dashboard in a realm, over a stubbed DOM and a fake Firestore
// whose writes resolve, reject, or never settle.
// ---------------------------------------------------------------------------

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
            querySelector: sel => sel === '.dashboard-main' ? { prepend: n => ctx._popups.push(n) } : null,
            querySelectorAll: () => [],
            createElement: () => ({ ...stubElement('created'), getAttribute: () => null, focus() {}, scrollIntoView() {} }),
            body: { appendChild: (n) => ctx._popups.push(n) },
        },
        console: { log() {}, info() {}, warn() {}, error() {} },
        firebase: { firestore: { FieldValue: { delete: () => '__DELETE__', increment: (n) => ({ __increment: n }) } } },
        mvAlert: (m) => ctx._alerts.push(m),
        mvConfirm: async () => true,
        MutationObserver: function () { return { observe() {} }; },
        setInterval: () => 0,
        // Real timers, so the deadline can actually fire — unref'd so a
        // 45-minute auto-lock cannot hold the test process open.
        setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; },
        clearTimeout,
        Date, JSON, Math, Number, Object, Array, Promise, String, Set, Map, isFinite, parseInt,
        _alerts: [], _popups: [],
    };
    win.AppState = lessonControls(localStorage);
    ctx.globalThis = ctx;
    win.document = ctx.document;
    vm.runInNewContext(DASH, withMV(ctx));
    return { D: win.Dashboard, win, ctx, localStorage };
}

/** Firestore stub. mode: 'ok' | 'reject' | 'hang'. Records writes. */
function fakeDb(mode = 'ok') {
    const ops = [];
    const settle = (op) => {
        ops.push(op);
        if (mode === 'reject') return Promise.reject(new Error('permission-denied'));
        if (mode === 'hang') return new Promise(() => {});
        return Promise.resolve();
    };
    const query = () => ({ where: query, orderBy: query, limit: query, get: async () => ({ empty: true, docs: [] }) });
    return {
        ops,
        batch: sessionBatch,
        collection: (col) => ({
            ...query(),
            doc: (id) => ({
                set: (data) => settle({ op: 'set', col, id, data }),
                update: (data) => settle({ op: 'update', col, id, data }),
                onSnapshot: () => () => {},
                get: async () => ({ exists: false }),
            }),
        }),
    };
}

function seedClassState(win) {
    win.localStorage.setItem('marsvet-classes', JSON.stringify([
        { name: 'HVAC QA A', week: 3, track: 'hvac', specId: 'C01' },
    ]));
    win.localStorage.setItem('marsvet-selected-class', 'HVAC QA A');
    win.SCENARIOS_DATA = {
        'hvac-refrigeration': { scenarios: [{ id: 'hvac-refrigeration-03', week: 3, locations: [] }] },
    };
}

/** A dashboard with a live session started over a resolving db. */
async function started() {
    const d = loadDashboard();
    d.D.WRITE_TIMEOUT_MS = 40;     // the deadline, shortened for the test
    seedClassState(d.win);
    d.D.db = fakeDb('ok');
    await d.D.startNewSession();
    assert.equal(d.D.classSession.state, 'active', 'precondition: a live session');
    assert.equal(d.ctx._popups.length, 1);
    assert.equal(d.ctx._popups[0].id, 'session-code-modal');
    return d;
}

const feed = (D) => D.activityLog.map((e) => e.message);
const mirror = (ls) => JSON.parse(ls.getItem('marsvet-active-session') || 'null');

// ---------------------------------------------------------------------------

test('case 1: a rejected Lock leaves the session ACTIVE and says so', async () => {
    // Lock flipped memory and the mirror to 'locked' and
    // announced "Session LOCKED" over a doc that was still admitting submits.
    const { D, localStorage } = await started();
    D.db = fakeDb('reject');
    await D.lockCurrentSession();
    assert.equal(D.classSession.state, 'active', 'local state must not claim a lock the server refused');
    assert.equal(mirror(localStorage).state, 'active', 'the attention queue reads this mirror');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.equal(last.type, 'alert');
    assert.match(last.message, /NOT locked/);
    assert.match(last.message, /can still submit/i, 'it must say what the class can do right now');
    assert.ok(!feed(D).some((m) => /Session LOCKED/.test(m)), 'nothing may announce the lock');
});

test('case 2: a rejected Unlock leaves the session LOCKED and says so', async () => {
    const { D, localStorage } = await started();
    await D.lockCurrentSession();
    assert.equal(D.classSession.state, 'locked', 'precondition');
    D.db = fakeDb('reject');
    await D.unlockCurrentSession();
    assert.equal(D.classSession.state, 'locked', 'still frozen — the doc still says so');
    assert.equal(mirror(localStorage).state, 'locked');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.equal(last.type, 'alert');
    assert.match(last.message, /NOT unlocked/);
    assert.ok(!feed(D).some((m) => /Session UNLOCKED/.test(m)));
});

test('case 2b: after the lesson\'s time the page offers no Unlock, and a late press writes nothing', async () => {
    // Every phone goes by the lesson's own clock (js/app-state.js
    // lessonTimeIsUp): an Unlock after it was announced and opened nothing.
    const { D, win, ctx } = await started();
    assert.ok(win.AppState.lessonTimeIsUp);
    const shown = (id) => ctx.document.getElementById(id);
    await D.lockCurrentSession();
    assert.equal(shown('session-status-badge').textContent, 'Locked');
    assert.equal(shown('unlock-session-btn').style.display, 'inline-flex', 'a pause can be ended');

    const db = D.db = fakeDb('ok');
    D.classSession.liveStartTimeMs = Date.now() - D.classSession.durationMs - 1000;
    await D.unlockCurrentSession();
    assert.deepEqual(db.ops, []);
    assert.equal(D.classSession.state, 'locked');
    assert.equal(shown('session-status-badge').textContent, 'Time is up');
    assert.equal(shown('unlock-session-btn').style.display, 'none');
    assert.equal(shown('end-session-btn').style.display, 'inline-flex', 'End closes the session');
    assert.ok(!feed(D).some((m) => /Session UNLOCKED/.test(m)));
});

test('case 2c: a page that has lost the platform says so, and judges no team', async () => {
    const { D, win, ctx } = await started();
    const shown = (id) => ctx.document.getElementById(id);
    const word = shown('.status-text'), dot = shown('.status-dot'), bar = shown('alert-bar-inner');
    shown('connection-status').querySelector = (sel) => (sel === '.status-text' ? word : dot);
    D.updateConnectionStatus('online');
    assert.equal(word.textContent, 'Connected');

    win.MARSVET_Connection = { offlineSince: Date.now() - 60_000 };
    D.updateConnectionStatus('online');
    D.updateAlertBar();
    assert.equal(word.textContent, 'No connection');
    assert.equal(dot.className, 'status-dot offline');
    assert.match(bar.innerHTML, /No connection since .+\. The teams are shown as they were then\./);
    win.AttentionQueue = { stuckTeams: () => { throw new Error('asked about a team it cannot hear from'); } };
    D.checkGroupAlerts({ id: 'Team A' });

    win.MARSVET_Connection.offlineSince = null;
    D.updateConnectionStatus('online');
    assert.equal(word.textContent, 'Connected');

    // The connection is there, and the database refuses the page its news.
    win.MARSVET_Connection.refusedSince = Date.now() - 60_000;
    D.updateConnectionStatus('online');
    D.updateAlertBar();
    assert.equal(word.textContent, 'No news');
    assert.equal(dot.className, 'status-dot offline');
    assert.match(bar.innerHTML, /No news from the teams since .+\. The page keeps trying by itself; until then, the teams are shown as they were\./);
    win.MARSVET_Connection.limitReached = true;
    D.updateAlertBar();
    assert.match(bar.innerHTML, /No news from the teams since .+: the app has reached its limit for today\. It works again at 10:00 in the morning, Greek time/);
    win.MARSVET_Connection.offlineSince = Date.now();
    D.updateConnectionStatus('online');
    assert.equal(word.textContent, 'No connection', 'the connection first');
});

test('opening an unconfirmed Start from the hub keeps End available without announcing Active', async () => {
    const { D, ctx, localStorage } = await started();
    const session = { ...D.classSession, startUnconfirmed: true };
    localStorage.setItem('marsvet-active-session', JSON.stringify(session));
    D._adoptLocalSessionRecord();
    const badge = ctx.document.getElementById('session-status-badge');
    assert.match(badge.textContent, /unconfirmed/i);
    assert.notEqual(ctx.document.getElementById('end-session-btn').style.display, 'none');
    delete session.startUnconfirmed;
    localStorage.setItem('marsvet-active-session', JSON.stringify(session));
    D._adoptLocalSessionRecord();
    assert.equal(badge.textContent, 'Active');
});

test('the live dashboard waits for confirmation before displaying the end summary', async () => {
    const { D, localStorage } = await started();
    const session = D.classSession;
    let listener, metadata;
    const ref = {
        onSnapshot(opts, next) {
            listener = typeof opts === 'function' ? opts : next;
            metadata = opts.includeMetadataChanges;
            return () => {};
        },
    };
    D.db = { collection: () => ({ doc: () => ref }) };
    D._refreshTeamsListenerScope = () => {};
    let summaries = 0;
    D._showEndSummary = () => { summaries++; };
    D._watchClassSessionDoc();
    const emit = (state, pending) => listener({
        id: session.sessionId, exists: true, data: () => ({ ...session, state }),
        metadata: { hasPendingWrites: pending, fromCache: false },
    });
    emit('locked', true);
    assert.equal(D.classSession.state, 'active');
    emit('ended', true);
    assert.equal(mirror(localStorage)?.state, 'active');
    assert.equal(summaries, 0);
    if (metadata) emit('ended', false);
    assert.equal(D.classSession, null);
    assert.equal(summaries, 1);
});

test('case 3: a rejected End keeps the handle to the still-live session', async () => {
    // The unrecoverable one. Clearing the record and the listener on a
    // failed End left a doc still ACTIVE with nothing on the dashboard able to
    // reach it.
    const { D, localStorage } = await started();
    const id = D.classSession.sessionId;
    D.db = fakeDb('reject');
    await D.endCurrentSession();
    assert.ok(D.classSession, 'the session must survive a failed End');
    assert.equal(D.classSession.sessionId, id);
    assert.equal(D.classSession.state, 'active');
    assert.ok(mirror(localStorage), 'and so must the mirror');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.equal(last.type, 'alert');
    assert.match(last.message, /NOT ended/);
    assert.match(last.message, /press End again/i, 'so pressing End again still works');
    assert.ok(!feed(D).some((m) => /Session ended\./.test(m)));
});

test('case 4: an offline Start settles, adopts nothing, and says students cannot join', async () => {
    // set() never resolves offline. A hang must not park the whole method: no session, no popup, no message, a dead button.
    const { D, win, ctx, localStorage } = loadDashboard();
    D.WRITE_TIMEOUT_MS = 40;
    seedClassState(win);
    D.db = fakeDb('hang');
    let settled = false;
    const p = D.startNewSession().then(() => { settled = true; });
    await Promise.race([p, new Promise((r) => setTimeout(r, 2000))]);
    assert.ok(settled, 'Start must settle within the deadline');
    assert.equal(D.classSession, null, 'nothing may be adopted on an unconfirmed publish');
    assert.equal(localStorage.getItem('marsvet-active-session'), null);
    assert.equal(ctx._popups.length, 0, 'no code popup for a session nobody can join');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.equal(last.type, 'alert');
    assert.match(last.message, /cannot join/i);
    assert.match(last.message, /press Start session again/i);
    assert.ok(!feed(D).some((m) => /Session started for/.test(m)));
});

test('case 5: an offline Lock settles within the deadline instead of hanging', async () => {
    const { D } = await started();
    D.db = fakeDb('hang');
    let settled = false;
    const p = D.lockCurrentSession().then(() => { settled = true; });
    await Promise.race([p, new Promise((r) => setTimeout(r, 2000))]);
    assert.ok(settled, 'Lock must report rather than hang');
    assert.equal(D.classSession.state, 'active');
    assert.match(D.activityLog[D.activityLog.length - 1].message, /NOT locked/);
});

test('a failed auto-lock leaves the record active but the students’ time is up', async () => {
    const { D, win, ctx, localStorage } = await started();
    vm.runInNewContext(read('ar-app/js/app-state.js'), { window: win, Date, Number });
    D.classSession.liveStartTimeMs = Date.now() - D.classSession.durationMs;
    D.db = fakeDb('reject');
    D.classSession.liveStartTimeMs = Date.now() - D.classSession.durationMs - 1000;
    D._persistLocalSessionRecord();
    await D._autoLockExpiredSession();
    assert.equal(D.classSession.state, 'active');
    assert.equal(mirror(localStorage).state, 'active');
    const last = D.activityLog[D.activityLog.length - 1];
    assert.equal(last.type, 'alert');
    assert.match(last.message, /lock.*not confirmed/i);
    assert.match(last.message, /time is up.*phones.*stop/i);
    assert.equal(ctx.document.getElementById('session-status-badge').textContent, 'Time is up');
    assert.equal(ctx.document.getElementById('lock-session-btn').style.display, 'none');
    assert.equal(ctx.document.getElementById('end-session-btn').style.display, 'inline-flex');
    await D.endCurrentSession();
    assert.match(feed(D).at(-1), /press End again/i);
    assert.doesNotMatch(feed(D).join(' '), /can still|students are locked out/i);
});

test('case 7: the bounded helper exists and reports rather than assumes', () => {
    const helper = code(member('async _sessionWrite(run)'));
    assert.match(helper, /await this\._withTimeout\(run\(\), this\.WRITE_TIMEOUT_MS\)/,
        'an offline write must not hang forever');
    assert.match(helper, /return true;/);
    assert.match(helper, /return false;/);
    assert.match(helper, /if \(!this\.db\) return false;/);
    assert.match(code(member('_withTimeout(promise, ms)')), /Promise\.race\(/);
    assert.match(code(DASH), /WRITE_TIMEOUT_MS: 10000,/, 'the hub\'s HUB_SAVE_TIMEOUT_MS budget');
});

test('case 8: every control routes its classSessions write through the helper', () => {
    for (const sig of ['async startNewSession()', 'async lockCurrentSession()',
                       'async unlockCurrentSession()', 'async endCurrentSession()',
                       'async _autoLockExpiredSession()']) {
        const body = code(member(sig));
        assert.match(body, /await this\._sessionWrite\(/, sig + ' must confirm its write');
        assert.ok(!/catch \(error\) \{\s*console\.error\('Error (locking|unlocking|ending|saving) session/.test(body),
            sig + ' must not still swallow the failure');
    }
});

test('case 9: the server is asked BEFORE local state changes, and End before it lets go', () => {
    // Both anchors must exist: an absent write (-1) would sort "first".
    const before = (body, write, adopt, why) => {
        const w = body.indexOf(write), a = body.indexOf(adopt);
        assert.ok(w !== -1 && a !== -1, `${write} and ${adopt} must both exist`);
        assert.ok(w < a, why);
    };
    before(code(member('async lockCurrentSession()')), '_sessionWrite(', "session.state = 'locked'",
        'the server must confirm before local state says locked');
    before(code(member('async unlockCurrentSession()')), '_sessionWrite(', "session.state = 'active'",
        'confirm, then adopt');
    before(code(member('async endCurrentSession()')), '_sessionWrite(', 'this._clearClassSession()',
        'the handle must survive a failed End');
    before(code(member('async startNewSession()')), '_sessionWrite(', 'this.classSession = session;',
        'nothing is adopted before the publish is confirmed');
    before(code(member('async _autoLockExpiredSession()')), '_sessionWrite(', "session.state = 'locked'",
        'the auto-lock confirms too');
});

// ---------------------------------------------------------------------------
// What must NOT have changed.
// ---------------------------------------------------------------------------

test('case 10: the success paths are exactly what they were', async () => {
    const { D, localStorage } = await started();
    await D.lockCurrentSession();
    assert.equal(D.classSession.state, 'locked');
    assert.ok(D.classSession.lockedAt);
    assert.equal(mirror(localStorage).state, 'locked');
    assert.ok(feed(D).some((m) => /Session LOCKED - submissions disabled/.test(m)));
    await D.unlockCurrentSession();
    assert.equal(D.classSession.state, 'active');
    assert.equal(D.classSession.lockedAt, undefined);
    assert.ok(feed(D).some((m) => /Session UNLOCKED - submissions enabled/.test(m)));
    await D.endCurrentSession();
    assert.equal(D.classSession, null);
    assert.equal(localStorage.getItem('marsvet-active-session'), null);
    // The End message changed on purpose (12 Dec 2026): End hands in each
    // team's unsent report as it stands (unit/session-end-message.test.mjs).
    assert.ok(feed(D).some((m) => /Session ended\. Sent reports are saved, and unsent ones are handed in as they stand\./.test(m)));
    assert.equal(D.db.ops.filter((o) => o.op === 'update').length, 3, 'one write per control');
});

test('case 11: with no database the controls still act locally, as before', async () => {
    // Offline dev / unconfigured deployment: nothing to confirm, nothing to
    // refuse — the pre-existing local-only behaviour is kept.
    const { D, win, localStorage } = loadDashboard();
    seedClassState(win);
    D.db = null;
    await D.startNewSession();
    assert.equal(D.classSession.state, 'active');
    await D.lockCurrentSession();
    assert.equal(D.classSession.state, 'locked');
    assert.equal(mirror(localStorage).state, 'locked');
    await D.endCurrentSession();
    assert.equal(D.classSession, null);
});
