/**
 * Another teacher's session record was refused by the dashboard
 * header but left in localStorage, where the attention rail on the same
 * page kept reading it.
 *
 * The fix taught _loadLocalSessionRecord to return null for a record stamped
 * with a different teacher's uid, but — unlike hub.html loadActiveSession,
 * which removeItem()s it — deliberately left the key "for its owner's tab".
 * There is no such tab: the case is a shared staff-room machine after the
 * previous teacher signed out (hub handleLogout does not clear the key),
 * and auth persistence is LOCAL (teacher-login.html), so every tab of the
 * origin is the same signed-in user. Meanwhile attention-queue.js, loaded
 * on the same page, reads 'marsvet-active-session' directly in
 * getCurrentSession() with no owner check (the dashboard never sets
 * window.currentSession) and drives its help-request subscription, the Live
 * pip, "Copy class code" and the not-unlocked card from it. And with no
 * live session of teacher B's own, nothing ever persisted over the key.
 *
 * Observed in node:vm: after _initClassSession with scope uid 'teacher-B'
 * over a record stamped 'teacher-A', classSession was null while
 * attention-queue's getCurrentSession() (lifted verbatim) still returned
 * A's record.
 *
 * Fixed by dropping the foreign key in _loadLocalSessionRecord, as the hub
 * does, so every reader on the page agrees. Both the startup read and the
 * cross-tab adopt path go through it. tests/unit/
 * dashboard-foreign-session-record.test.mjs is rewritten accordingly.
 *
 * Deliberately NOT changed: the teacher's own record, an 'unknown'-stamped
 * record, and a record read before the scope resolves are kept and adopted
 * exactly as before.
 *
 * Fails against the unmodified tree: 3 of 4.
 * (Case 3 pins the records the fix had to keep and passes either way.)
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
const HUB = read('ar-app/hub.html');
const QUEUE = read('ar-app/teacher-dashboard/attention-queue.js');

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
    vm.runInNewContext(DASH, ctx);
    const D = win.Dashboard;
    D.teacherScope = uid ? { uid, isAdmin: false } : null;
    // A Firestore with nothing to recover, so what the page shows is
    // decided by the stored record alone.
    const query = () => ({ where: query, orderBy: query, limit: query,
        get: async () => ({ empty: true, docs: [] }), onSnapshot: () => () => {} });
    D.db = { collection: () => ({ ...query(), doc: () => ({ onSnapshot: () => () => {} }) }) };
    return { D, win, localStorage };
}

/** attention-queue.js getCurrentSession, lifted verbatim, over the same window. */
function railSession(win, localStorage) {
    const at = QUEUE.indexOf('function getCurrentSession() {');
    assert.notEqual(at, -1, 'attention-queue getCurrentSession not found — renamed?');
    const src = QUEUE.slice(at, QUEUE.indexOf('\n    }', at) + 6);
    return new Function('window', 'localStorage', src + '\nreturn getCurrentSession();')(win, localStorage);
}

// ---------------------------------------------------------------------------

test('case 1: at startup a foreign record is dropped, so the rail agrees with the header', async () => {
    // The finding.
    const { D, win, localStorage } = withStored({ uid: 'teacher-B', teacherId: 'teacher-A' });
    await D._initClassSession();
    assert.equal(D.classSession, null, 'the header shows no session');
    assert.equal(localStorage.getItem('marsvet-active-session'), null, 'the key is gone');
    assert.equal(railSession(win, localStorage), null,
        'attention-queue reads the raw key — it must see what the header sees');
});

test('case 2: the cross-tab adopt path drops it too', () => {
    const { D, localStorage } = withStored({ uid: 'teacher-B', teacherId: 'teacher-A' });
    D._adoptLocalSessionRecord();
    assert.equal(D.classSession, null);
    assert.equal(localStorage.getItem('marsvet-active-session'), null);
});

test('case 3: the teacher\'s own record, an unknown stamp, and a pre-auth read are kept and adopted', async () => {
    for (const [uid, teacherId] of [['teacher-A', 'teacher-A'], ['teacher-A', 'unknown'],
                                    ['teacher-A', undefined], [null, 'teacher-A']]) {
        const { D, win, localStorage } = withStored({ uid, teacherId });
        await D._initClassSession();
        assert.ok(D.classSession && D.classSession.sessionId === 'sess-stored',
            `uid=${uid} teacherId=${teacherId} must adopt as before`);
        assert.ok(localStorage.getItem('marsvet-active-session'),
            `uid=${uid} teacherId=${teacherId} must keep the key`);
        assert.equal(railSession(win, localStorage).sessionId, 'sess-stored');
    }
});

test('case 4: the foreign branch removes the key, as hub.html loadActiveSession does', () => {
    assert.match(HUB, /dropping it'\);\s*\n\s*try \{ localStorage\.removeItem\('marsvet-active-session'\); \} catch \(_\) \{\}/);
    const at = DASH.indexOf('_loadLocalSessionRecord() {');
    assert.notEqual(at, -1);
    const fn = DASH.slice(at, DASH.indexOf('\n    },', at));
    assert.match(fn, /session\.teacherId !== uid\) \{[\s\S]*?localStorage\.removeItem\('marsvet-active-session'\)[\s\S]*?return null;/,
        'the different-teacher branch must drop the key before refusing');
});
