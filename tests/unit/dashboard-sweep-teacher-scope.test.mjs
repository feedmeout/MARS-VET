/**
 * The dashboard's Start still ran the sweep the hub was cured of:
 * `classSessions.where('classId','==',classId)` with no teacher scope, then
 * `update({state:'ended', endedReason:'superseded'})` on every ACTIVE doc.
 *
 * Class pseudo-ids are device-local (C01 for everyone's first class), so the
 * query returned colleagues' live sessions and issued updates against them.
 * firestore.rules now denies the cross-teacher write, so the damage is
 * bounded — but the legacy escape still lets a null-teacherId session be
 * ended, the first denial rejects the whole Promise.all (so the teacher's
 * OWN orphan may be left active), and every Start in a multi-teacher
 * deployment logs "Could not end prior active sessions". And the id-only
 * match missed the same class started from another browser, where it
 * resolves to a different C##.
 *
 * Observed in node:vm with teacherScope uid 'teacher-A': the recorded query
 * was [classSessions, classId == C01] and update() was issued against docs
 * owned by 'teacher-B' and by nobody.
 *
 * Fixed by mirroring hub.html startClassSession: query by teacherId alone
 * (the narrower side, no composite index), filter state / own id / class in
 * code — classId compared only when both sides are non-null, or className
 * equal — and skip the sweep entirely without a uid rather than end
 * sessions that cannot be attributed.
 *
 * Fails against the unmodified tree: 4 of 6.
 * (Case 2 — the same teacher's same-class orphan is still ended — is the
 *  behaviour the sweep exists for and passes either way; case 4 passed
 *  before only because the old code skipped the sweep entirely on a null
 *  classId, which is the gap case 3 closes.)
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

function stubElement() {
    return {
        style: {}, dataset: {}, textContent: '', innerHTML: '', title: '', value: '',
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        querySelector: () => null, querySelectorAll: () => [], children: { length: 0 },
        addEventListener() {}, insertAdjacentHTML() {}, appendChild() {}, remove() {},
    };
}

/**
 * Start a session with `uid` for a class whose id resolves to `classId`
 * (null = unresolvable), over a Firestore holding `docs`. The fake honours
 * equality where-clauses, so what comes back is what a real query returns.
 */
async function start({ uid = 'teacher-A', classId = 'C01', className = 'HVAC QA A', docs = [] } = {}) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage, addEventListener() {}, MarsErasure: { isErasing: () => false } };
    const ctx = {
        window: win, localStorage,
        document: { addEventListener() {}, getElementById: stubElement, querySelector: () => null,
            querySelectorAll: () => [], createElement: stubElement, body: stubElement() },
        console: { log() {}, info() {}, warn: (m) => ctx._warns.push(String(m)), error() {} },
        mvAlert() {}, mvConfirm: async () => true,
        MutationObserver: function () { return { observe() {} }; },
        setInterval: () => 0, setTimeout: () => 1, clearTimeout() {},
        Date, JSON, Math, Number, Object, Array, Promise, String, Set, Map, isFinite, parseInt,
        _warns: [],
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(DASH, ctx);
    const D = win.Dashboard;
    D.teacherScope = uid ? { uid, isAdmin: false } : null;
    localStorage.setItem('marsvet-classes', JSON.stringify([
        Object.assign({ name: className, week: 3, track: 'hvac' }, classId ? { specId: classId } : {}),
    ]));
    localStorage.setItem('marsvet-selected-class', className);
    win.SCENARIOS_DATA = { 'hvac-refrigeration': { scenarios: [{ id: 'hvac-refrigeration-03', week: 3, locations: [] }] } };

    const queries = [];
    const ended = [];
    const query = (col, clauses) => ({
        where: (...a) => query(col, clauses.concat([a])),
        orderBy: () => query(col, clauses), limit: () => query(col, clauses),
        get: async () => {
            queries.push([col, ...clauses]);
            const hits = docs.filter((d) => clauses.every(([f, , v]) => d.data[f] === v));
            return { empty: hits.length === 0, docs: hits.map((d) => ({
                id: d.id, data: () => d.data,
                ref: { update: async (patch) => { ended.push({ id: d.id, patch }); } },
            })) };
        },
        onSnapshot: () => () => {},
    });
    D.db = {
        collection: (col) => ({
            ...query(col, []),
            doc: () => ({ set: async () => {}, update: async () => {}, onSnapshot: () => () => {}, get: async () => ({ exists: false }) }),
        }),
    };
    await D.startNewSession();
    return { D, queries, ended, warns: ctx._warns, session: D.classSession };
}

const doc = (id, data) => ({ id, data: Object.assign({ state: 'active', className: 'HVAC QA A' }, data) });

// ---------------------------------------------------------------------------

test('case 1: a colleague\'s C01 session is neither queried for nor ended', async () => {
    // The finding.
    const r = await start({ uid: 'teacher-A', classId: 'C01', docs: [
        doc('theirs', { classId: 'C01', teacherId: 'teacher-B' }),
        doc('legacy', { classId: 'C01', teacherId: null }),
    ] });
    assert.ok(r.session, 'the session itself still starts');
    assert.deepEqual(r.ended, [], 'no update may be issued against another teacher\'s live class');
    assert.deepEqual(r.queries, [['classSessions', ['teacherId', '==', 'teacher-A']]],
        'scoped by teacherId, not classId');
    assert.deepEqual(r.warns.filter((w) => /Could not end prior/.test(w)), [],
        'and no misleading failure is logged');
});

test('case 2: the same teacher\'s prior session for the SAME class is still ended', async () => {
    // What the sweep exists for: one active session per class, so an orphan
    // cannot keep admitting students.
    const r = await start({ docs: [doc('prior', { classId: 'C01', teacherId: 'teacher-A' })] });
    assert.deepEqual(r.ended.map((e) => e.id), ['prior']);
    // Spread across the realm boundary — the patch object was built in the vm.
    assert.deepEqual({ ...r.ended[0].patch }, { state: 'ended', endedReason: 'superseded' });
});

test('case 3: the same class from another browser (a different C##) is swept by name', async () => {
    // Pseudo-ids are per device, so the orphan the teacher most needs
    // ended carries a different classId. The query is already the signed-in
    // teacher's, so a name match can never end a colleague's class.
    const r = await start({ classId: 'C01', className: 'HVAC QA A', docs: [
        doc('other-browser', { classId: 'C03', teacherId: 'teacher-A', className: 'HVAC QA A' }),
        doc('other-class', { classId: 'C02', teacherId: 'teacher-A', className: 'Tourism B' }),
        doc('done', { classId: 'C01', teacherId: 'teacher-A', state: 'ended' }),
    ] });
    assert.deepEqual(r.ended.map((e) => e.id), ['other-browser']);
});

test('case 4: a null classId never matches another null', async () => {
    // Two of the teacher's own unresolvable classes must not end each other.
    const r = await start({ classId: null, className: 'HVAC QA A', docs: [
        doc('null-other', { classId: null, teacherId: 'teacher-A', className: 'Something else' }),
    ] });
    assert.equal(r.session.classId, null, 'precondition: the id really is unresolvable');
    assert.deepEqual(r.ended, []);
});

test('case 5: with no teacher uid the sweep is SKIPPED, not run unscoped', async () => {
    const r = await start({ uid: null, docs: [doc('someone', { classId: 'C01', teacherId: 'teacher-B' })] });
    assert.deepEqual(r.queries, [], 'nothing may be queried');
    assert.deepEqual(r.ended, []);
    assert.ok(r.warns.some((w) => /skipping the prior-session sweep/.test(w)), 'and it says why');
});

test('case 6: the classId equality query is gone from the dashboard too', () => {
    const body = code(DASH);
    assert.ok(!/\.where\('classId', '==', session\.classId\)/.test(body),
        'the unscoped sweep must not survive');
    assert.match(body, /\.where\('teacherId', '==', _ownerUid\)\.get\(\);/);
});
