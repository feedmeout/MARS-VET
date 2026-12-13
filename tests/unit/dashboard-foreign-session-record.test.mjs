/**
 * On a shared staff-room machine the dashboard does not adopt another teacher's
 * live session from localStorage.
 *
 * _initClassSession reads 'marsvet-active-session', and hub.html handleLogout does
 * not clear that key, while hub loadActiveSession drops a record whose teacherId is
 * not the signed-in uid. Teacher B opening the dashboard after A signed out must
 * not see A's MARS code and Active badge, watch A's doc, or have B's
 * Lock/Unlock/End writes denied by rules (classSessions is owner-scoped).
 *
 * _loadLocalSessionRecord (both the startup read and the cross-tab adopt go
 * through it) applies the hub's predicate: a record whose teacherId is set, is not
 * 'unknown', and is not the signed-in uid is refused (and the key dropped:
 * dashboard-foreign-record-dropped.test.mjs). Checked in node:vm with a stored
 * record with teacherId 'teacher-A' and a scope uid of 'teacher-B':
 * classSession.sessionId is not A's.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const HUB = hubSource();

function stubElement() {
    return {
        style: {}, dataset: {}, textContent: '', innerHTML: '', title: '',
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        querySelector: () => null, querySelectorAll: () => [], children: { length: 0 },
        addEventListener() {}, insertAdjacentHTML() {}, appendChild() {}, remove() {},
    };
}

/** A dashboard whose scope is `uid`, over a stored record stamped `teacherId`. */
function withStored({ uid, teacherId }) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const record = { sessionId: 'sess-stored', classCode: 'MARS-AAAA', state: 'active',
        startTime: new Date().toISOString(), teacherId };
    localStorage.setItem('marsvet-active-session', JSON.stringify(record));
    const win = { localStorage, addEventListener() {}, MarsErasure: { isErasing: () => false } };
    const ctx = {
        window: win, localStorage,
        document: { addEventListener() {}, getElementById: stubElement, querySelector: () => null, querySelectorAll: () => [] },
        console: { log() {}, info() {}, warn() {}, error() {} },
        MutationObserver: function () { return { observe() {} }; },
        setInterval: () => 0, setTimeout: () => 1, clearTimeout() {},
        Date, JSON, Math, Number, Object, Array, Promise, String, Set, Map, isFinite, parseInt,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, withMV(ctx));
    const D = win.Dashboard;
    D.teacherScope = uid ? { uid, isAdmin: false } : null;
    // A Firestore with nothing to recover, so what the dashboard shows is
    // decided by the stored record alone.
    const query = () => ({ where: query, orderBy: query, limit: query,
        get: async () => ({ empty: true, docs: [] }), onSnapshot: () => () => {} });
    D.db = { collection: () => ({ ...query(), doc: () => ({ onSnapshot: () => () => {} }) }) };
    return { D, localStorage };
}

// ---------------------------------------------------------------------------

test('case 1: another teacher\'s stored session is not adopted at startup', async () => {
    const { D, localStorage } = withStored({ uid: 'teacher-B', teacherId: 'teacher-A' });
    await D._initClassSession();
    assert.equal(D.classSession, null, 'B must not see, watch or control A\'s session');
    assert.equal(localStorage.getItem('marsvet-active-session'), null,
        'the key is dropped as the hub drops it, so the attention rail cannot read it either');
});

test('case 2: nor on the cross-tab adopt path', () => {
    const { D } = withStored({ uid: 'teacher-B', teacherId: 'teacher-A' });
    D._adoptLocalSessionRecord();
    assert.equal(D.classSession, null);
});

test('case 3: the teacher\'s own record, an unknown stamp, and a pre-auth read are still adopted', async () => {
    for (const [uid, teacherId] of [['teacher-A', 'teacher-A'], ['teacher-A', 'unknown'],
                                    ['teacher-A', undefined], [null, 'teacher-A']]) {
        const { D } = withStored({ uid, teacherId });
        await D._initClassSession();
        assert.ok(D.classSession && D.classSession.sessionId === 'sess-stored',
            `uid=${uid} teacherId=${teacherId} must adopt as before`);
    }
});

test('case 4: the predicate is the hub\'s', () => {
    // hub.html loadActiveSession: set, not 'unknown', not the signed-in uid.
    assert.match(HUB, /s\.teacherId !== 'unknown' && s\.teacherId !== authedUid/);
    const at = DASH.indexOf('_loadLocalSessionRecord() {');
    assert.notEqual(at, -1);
    const fn = DASH.slice(at, DASH.indexOf('\n    },', at));
    assert.match(fn, /session\.teacherId !== 'unknown' &&\s*\n?\s*session\.teacherId !== uid/);
    assert.match(fn, /localStorage\.removeItem\('marsvet-active-session'\)/,
        'refuse AND drop, as hub.html loadActiveSession does');
});
