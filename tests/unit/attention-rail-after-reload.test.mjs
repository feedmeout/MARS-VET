/**
 * After a reload during a lesson, the hub's "Needs attention" list still shows
 * the requests for help.
 *
 * The hub mounts the rail with the lesson this device remembers, before the
 * teacher's sign-in is back. The rules refuse a listener asked for with nobody
 * signed in, and a refused listener never delivers. The rail kept those
 * listeners, since neither the lesson nor its teams had changed, and said
 * "No active alerts" for the rest of the lesson while a student waited; the
 * idle-writer and flagged-report cards and the Recorders' drafts were lost the
 * same way. The hub asks the rail to look again once the sign-in is back
 * (loadActiveSession), and the rail now listens anew with that account.
 *
 * Fails against the unmodified tree: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));

const MIN = 60 * 1000;
const tick = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 4; i++) await tick(); };

/** The rail over a database that answers as the rules do: nobody signed in, nothing given. */
function page({ uid = null } = {}) {
    const now = Date.now();
    const session = {
        sessionId: 'session_test', className: 'Default Class', classCode: 'MARS-TEST',
        scenarioId: 'hvac-01', startTime: new Date(now - 10 * MIN).toISOString(),
        autoLockAfterMinutes: 40, durationMs: 40 * MIN, state: 'active',
    };
    const help = [{
        id: 'help_1', classCode: 'MARS-TEST', teacherUid: 'teacher-1', teamId: 'team_1',
        role: 'recorder', note: 'The sensor will not open', createdAt: new Date(now - 2 * MIN).toISOString(),
    }];
    const store = { 'marsvet-active-session': JSON.stringify(session) };
    const localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    const auth = { currentUser: uid ? { uid } : null };
    const asked = [];
    const query = (name, filters = []) => ({
        where: (field, op, value) => query(name, [...filters, [field, op, value]]),
        onSnapshot(ok, refused) {
            const q = { name, uid: auth.currentUser && auth.currentUser.uid, open: true };
            asked.push(q);
            setImmediate(() => {
                if (!q.open) return;
                const owner = filters.find(([f]) => f === 'teacherUid');
                if (!q.uid || (owner && owner[2] !== q.uid)) { q.open = false; refused({ code: 'permission-denied' }); return; }
                const rows = name === 'help-requests'
                    ? help.filter((d) => filters.every(([f, op, v]) => op !== '==' || d[f] === v)) : [];
                ok({ docs: rows.map(({ id, ...d }) => ({ id, data: () => d })) });
            });
            return () => { q.open = false; };
        },
    });
    const win = {
        db: { collection: (name) => query(name) },
        MarsErasure: { keep: (docs) => docs },
        TeamManager: { getAllTeams: () => [{ id: 'team_1', code: 'MARS-1234', name: 'Team A',
            isConfigured: true, maxSize: 4, members: ['S001'] }] },
        AppState: { getClassSpecId: (name) => (name ? 'C00' : null) },
        localStorage,
        location: { pathname: '/hub.html', href: '' },
    };
    const firebase = { auth: () => auth, apps: [] };
    win.firebase = firebase;
    const doc = {
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null, getElementById: () => null,
        createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
        body: { appendChild() {} }, currentScript: null, activeElement: null,
    };
    const ctx = {
        window: win, document: doc, localStorage, navigator: { onLine: true }, firebase,
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(SPEC) }),
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(AQ, withMV(ctx));
    const el = { innerHTML: '', addEventListener() {}, removeEventListener() {}, contains: () => false, querySelector: () => null };
    return { rail: win.AttentionQueue, el, auth, asked };
}

test('the teacher\'s sign-in comes back after the rail is mounted: the request for help shows', async () => {
    const { rail, el, auth, asked } = page();
    rail.mount(el);
    await settle();
    assert.doesNotMatch(el.innerHTML, /The sensor will not open/, 'nobody signed in yet: nothing may be read');

    auth.currentUser = { uid: 'teacher-1' };
    rail.refresh();             // as loadActiveSession does once the sign-in is back
    await settle();
    assert.match(el.innerHTML, /The sensor will not open/, 'the student\'s request is on the rail');
    const listening = asked.filter((q) => q.open);
    for (const name of ['help-requests', 'client_errors', 'pendingSubmissions', 'teamDrafts']) {
        assert.equal(listening.filter((q) => q.name === name).length, 1, `${name}: one listener`);
    }
    assert.ok(listening.every((q) => q.uid === 'teacher-1'));
});

test('with the same account the rail does not ask again', async () => {
    const { rail, el, asked } = page({ uid: 'teacher-1' });
    rail.mount(el);
    await settle();
    const first = asked.length;
    assert.ok(first >= 4);
    assert.match(el.innerHTML, /The sensor will not open/);
    rail.refresh();
    rail.refresh();
    await settle();
    assert.equal(asked.length, first, 'every look at the lesson would cost its reads again');
});
