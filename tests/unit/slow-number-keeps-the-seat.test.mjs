/**
 * A join waits eight seconds for the student's number, then goes on under a
 * provisional id. A number that came later was stored without its link to that
 * id. After the next page load, such as the way back from the AR page, the
 * student's own seat read as a teammate's: the lesson closed with "Role
 * changed" and Start stayed off.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod, loadUmd } from './source.mjs';

const APP = appSource();

test('a number that arrives after the join went on keeps its link to the id the team knows', async () => {
    const store = new Map();
    const ctx = loadUmd('ar-app/js/pseudonymised-ids.js', {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
    });
    const P = ctx.PseudonymisedIds || ctx.window.PseudonymisedIds;
    let answer;
    P.reserveStudentId = () => new Promise((ok) => { answer = ok; });
    const reserving = P.ensureReservedStudentId();
    await new Promise((ok) => setImmediate(ok));
    const published = P.mintStudentId();
    assert.ok(P.isProvisionalStudentId(published));
    answer('S003');
    assert.equal(await reserving, 'S003');
    assert.equal(P.ownProvisionalFor('S003'), published);
    assert.equal(P.mintStudentId(), 'S003', 'the device has its number');
});

const PROV = 'S001-3j5sqor2y';

/** A phone back in the lesson with its final number, before the team record is read. */
function phone(team = null) {
    const window = {
        PseudonymisedIds: { ownProvisionalFor: (id) => (id === 'S003' ? PROV : null) },
        i18nT: (_key, fallback) => fallback,
    };
    const messages = [];
    const scope = { window, document: { getElementById: () => null }, mvAlert: (text) => messages.push(text) };
    const app = {
        studentId: 'S003', studentEmail: 'student2@example.test', currentRole: 'navigator', currentScenario: { id: 'tourism-03' },
        _lastTeamDocData: team, _lessonOnScreen: () => true, _leaveLesson() {}, updateStartButton() {}, getCurrentWeek: () => 1,
    };
    for (const name of ['_keepPublishedId', '_keepClaimedId', '_heldClaimRole', '_leaveLessonIfRoleMoved']) app[name] = loadMethod(APP, name, scope);
    return {
        app, messages,
        claims(roles) { app._roleClaims = roles; app._keepClaimedId(); app._leaveLessonIfRoleMoved(); },
    };
}

test('the claims arrive before the team record: the student stays in the lesson in their own seat', () => {
    const p = phone();
    p.claims({ recorder: 'S001', navigator: PROV });
    assert.deepEqual(p.messages, []);
    assert.equal(p.app.studentId, PROV);
    assert.equal(p.app.currentRole, 'navigator');
});

test('a seat a teammate holds still closes the lesson, and a final id the team knows stays', () => {
    const p = phone();
    p.claims({ navigator: 'S002' });
    assert.equal(p.messages.length, 1);
    assert.equal(p.app.studentId, 'S003');

    const known = phone({ members: [{ id: 'S003' }] });
    known.claims({ navigator: PROV });
    assert.equal(known.app.studentId, 'S003');
});

test('the claims listener looks for the own seat before it closes the lesson', () => {
    const listener = APP.slice(APP.indexOf('this._roleCoordUnsub = this._roleCoordRef.onSnapshot('));
    const keep = listener.indexOf('this._keepClaimedId()');
    assert.ok(keep > 0 && keep < listener.indexOf('this._noteRoleClaimRecord()'));
    assert.ok(keep < listener.indexOf('this._leaveLessonIfRoleMoved()'));
});
