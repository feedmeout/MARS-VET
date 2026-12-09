/**
 * The attention rail's camera-permission cards came from the whole
 * deployment, not from the viewing teacher's students.
 *
 * subscribeAll attached
 *
 *     db.collection('client_errors').where('timestamp', '>=', sessionStart)
 *
 * with no teacher, class or team scope, and evalPermissionDenied carded
 * every NotAllowedError in it. A client_errors doc carries only the
 * anonymous LA session id (firestore.rules fixes its key set to message /
 * stack / url / userAgent / timestamp / sessionId / language / errorType /
 * appVersion), so the query CANNOT be scoped server-side — and nothing was
 * done client-side either. Observed in node:vm with the module loaded
 * against a fake Firestore: a NotAllowedError filed under a session id that
 * never appeared in the viewing teacher's events became a HIGH "camera permission
 * blocked" card on the teacher's rail, and its "Send fix steps" action, having no
 * team, fanned the camera hint out to every joined team in the class. Two
 * teachers running lessons at the same time each saw the other's denials.
 *
 * The events feed the module already subscribes to IS teacher-scoped
 * (`where('teacherUid', '==', scope.uid)`), and every event carries the same
 * LA `sessionId` error-reporting.js stamps on the report (both read
 * window.LA.sessionId), plus the team the student is on. So the events
 * handler now records sessionId -> teamId for every doc it receives
 * (caches.sessionTeams), and evalPermissionDenied cards a report only when
 * its session id is in that map — and, when the session's team is known,
 * only when that team is one of the CURRENT class's. The team is carried on the
 * card's meta so 'send-fix-link' addresses that one team, through the
 * `if (meta.teamId)` branch that already existed for it.
 *
 * Deliberately NOT changed: the client_errors query itself (there was no
 * field to scope it by; stamping one was a rules + error-reporting.js change
 * outside the fix, made since: a report now carries its class teacher's uid
 * and the query asks for it, error-report-page-address.test.mjs), the
 * NotAllowedError filter, the session-start time gate, and the whole-class
 * fallback for a card whose team is unknown.
 *
 * Fails against the unmodified tree: 4 of 6.
 * (Case 3 pins the team-less fallback and case 6 the action's existing
 * meta.teamId branch; both pass either way.)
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
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));

const MIN = 60 * 1000;
const NOW = Date.parse('2026-05-01T10:30:00.000Z');
const tick = () => new Promise((r) => setImmediate(r));

/**
 * Load the whole module in an isolated realm against a fake Firestore whose
 * collections answer with `docs`, the way attention-queue.test.mjs does.
 * The spec fetch succeeds so mount() reaches refresh().
 */
function loadQueue({ teams = [], docs = {}, scope = { uid: 't1', isAdmin: false } } = {}) {
    const session = {
        sessionId: 'session_test', className: 'Default Class', classCode: 'MARS-TEST',
        scenarioId: 'hvac-01', startTime: new Date(NOW - 20 * MIN).toISOString(),
        autoLockAfterMinutes: 40, durationMs: 40 * MIN, state: 'active',
    };
    const store = { 'marsvet-active-session': JSON.stringify(session) };
    const localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    function query(name) {
        const q = {
            where() { return q; },
            onSnapshot(cb) {
                const d = docs[name] || [];
                cb({ docs: d, forEach: (fn) => d.forEach(fn) });
                return () => {};
            },
        };
        return q;
    }
    const win = {
        TeamManager: { getAllTeams: () => teams },
        AppState: { getClassSpecId: (name) => (name ? 'C00' : null) },
        localStorage,
        location: { pathname: '/hub.html', href: '' },
        db: { collection: (name) => query(name) },
        MarsErasure: { keep: (d) => d },
        MARSVET_TEACHER_SCOPE: scope,
    };
    const doc = {
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null, getElementById: () => null,
        createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
        body: { appendChild() {} }, currentScript: null, activeElement: null,
    };
    const ctx = {
        window: win, document: doc, localStorage, navigator: {},
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(SPEC) }),
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(AQ, ctx);
    return { api: win.AttentionQueue, session };
}

const TEAM = { id: 'team_1', code: 'MARS-1234', name: 'Test Team (MARS-1234)',
    isConfigured: true, maxSize: 4, members: ['captain@example.com'] };
const TS = new Date(NOW - 5 * MIN).toISOString();

const errDoc = (id, sessionId) => ({
    id, data: () => ({ message: 'NotAllowedError: Permission denied', sessionId, timestamp: TS }),
});
const evtDoc = (id, sessionId, teamId) => ({
    id, data: () => ({ sessionId, teacherUid: 't1', teamId, eventType: 'ar_view_opened', timestamp: TS }),
});

/** Mount, let the listeners fire, and evaluate the permission-denied signal. */
async function cardsFor(opts) {
    const { api, session } = loadQueue(opts);
    const el = { innerHTML: '', addEventListener() {}, removeEventListener() {},
        contains: () => false, querySelector: () => null };
    api.mount(el);
    await tick(); await tick();
    return api._test.evalPermissionDenied(session, opts.teams || [], NOW);
}

test('case 1: a denial from a session this teacher never saw is not carded', async () => {
    const cards = await cardsFor({
        teams: [TEAM],
        docs: {
            client_errors: [errDoc('e_other', 'sess_other_teacher')],
            events: [evtDoc('ev1', 'sess_mine', 'team_1')],
        },
    });
    // Arrays cross the vm realm boundary, so compare shape, not prototype.
    assert.equal(cards.length, 0,
        'another teacher\'s student must not raise a HIGH card on this rail: ' +
        Array.from(cards, (c) => c.id).join(','));
});

test('case 2: a denial from one of this teacher\'s sessions is carded with its team', async () => {
    const cards = await cardsFor({
        teams: [TEAM],
        docs: {
            client_errors: [errDoc('e_mine', 'sess_mine')],
            events: [evtDoc('ev1', 'sess_mine', 'team_1')],
        },
    });
    assert.equal(cards.length, 1);
    assert.equal(cards[0].id, 'permission-denied:sess_mine');
    assert.equal(cards[0].meta.errorId, 'e_mine', 'the error id still rides on the card');
    assert.equal(cards[0].meta.teamId, 'team_1',
        'send-fix-link needs the team to address one team instead of the whole class');
});

test('case 3: an attributed session with no team yet still cards, without a team', async () => {
    const cards = await cardsFor({
        teams: [TEAM],
        docs: {
            client_errors: [errDoc('e_mine', 'sess_mine')],
            events: [evtDoc('ev1', 'sess_mine', null)],
        },
    });
    assert.equal(cards.length, 1, 'a student who has not joined a team is still this teacher\'s');
    assert.ok(!cards[0].meta.teamId, 'no team known: the action keeps its whole-class fallback');
});

test('case 4: a session on another class\'s team (same teacher) is not carded here', async () => {
    const cards = await cardsFor({
        teams: [TEAM],
        docs: {
            client_errors: [errDoc('e_b', 'sess_class_b')],
            events: [evtDoc('ev1', 'sess_class_b', 'team_of_class_b')],
        },
    });
    assert.equal(cards.length, 0, 'the teacher\'s OTHER class is not in this room either');
});

test('case 5: with no events at all nothing can be attributed, so nothing is carded', async () => {
    const cards = await cardsFor({
        teams: [TEAM],
        docs: {
            client_errors: [errDoc('e1', 'sess_a'), errDoc('e2', 'sess_b')],
            events: [],
        },
    });
    assert.equal(cards.length, 0, 'an unattributable report is dropped, not shown as HIGH');
});

test('case 6: send-fix-link still narrows to meta.teamId when the card carries one', () => {
    const at = AQ.indexOf("case 'send-fix-link':");
    assert.notEqual(at, -1, 'the action must still exist');
    const body = AQ.slice(at, AQ.indexOf('case ', at + 10));
    assert.match(body, /if \(meta\.teamId\) \{\s*\n\s*fixTargets = \[meta\.teamId\];/,
        'case 2 relies on this branch to stop the whole-class fan-out');
});
