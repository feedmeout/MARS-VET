/**
 * On a shared staff-room machine the dashboard adopted another
 * teacher's live session from localStorage.
 *
 * _initClassSession read 'marsvet-active-session' and took whatever it
 * found; the Firestore recovery only REPLACED it when the signed-in teacher's own
 * newest session was newer. hub.html handleLogout does not clear that key,
 * and hub loadActiveSession explicitly drops a record whose teacherId is not
 * the signed-in uid. So teacher B, opening the dashboard after A had signed
 * out, saw A's MARS code and Active badge, watched A's doc, and B's
 * Lock/Unlock/End writes were denied by rules (classSessions is
 * owner-scoped).
 *
 * Observed in node:vm: a stored record with teacherId 'teacher-A' and a
 * scope uid of 'teacher-B' — _initClassSession left classSession.sessionId
 * equal to A's.
 *
 * Fixed in _loadLocalSessionRecord (both the startup read and the cross-tab
 * adopt go through it) with the hub's predicate: a record whose teacherId
 * is set, is not 'unknown', and is not the signed-in uid is refused.
 *
 * Rewritten in an earlier fix. The pin first said the key itself was left alone —
 * "it belongs to its owner's tab, and this teacher's next persist
 * overwrites it". Neither half held: auth persistence is LOCAL
 * (teacher-login.html), so every tab of the origin is the same signed-in
 * teacher and no owner tab can exist alongside B; and with no live session
 * of B's own nothing ever persisted over the key. Meanwhile
 * attention-queue.js on the same page reads the raw key with no owner
 * check, so the rail kept subscribing to A's class while the header showed
 * Start. The key is now dropped, exactly as hub.html loadActiveSession
 * drops it — see tests/unit/dashboard-foreign-record-dropped.test.mjs.
 *
 * Deliberately NOT changed: the teacher's own record, an 'unknown'-stamped
 * record, and any record read before the scope resolves are adopted exactly
 * as before.
 *
 * Fails against the unmodified tree: 3 of 4 (pre-fix); 2 of 4 against the
 * intermediate tree that refused the record but kept the key (cases 1 and 4).
 * (Case 3 pins the adoption paths the fix had to keep and passes either way.)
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
    // A Firestore with nothing to recover, so what the dashboard shows is
    // decided by the stored record alone.
    const query = () => ({ where: query, orderBy: query, limit: query,
        get: async () => ({ empty: true, docs: [] }), onSnapshot: () => () => {} });
    D.db = { collection: () => ({ ...query(), doc: () => ({ onSnapshot: () => () => {} }) }) };
    return { D, localStorage };
}

// ---------------------------------------------------------------------------

test('case 1: another teacher\'s stored session is not adopted at startup', async () => {
    // The finding.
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
