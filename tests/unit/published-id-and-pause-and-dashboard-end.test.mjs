/**
 * Codex QA on 9a5aa64, three more:
 *   5. A Recorder whose final S### was reserved after the join (a slow
 *      reservation) published a provisional id in the team entry and the role
 *      claim; after a reload the app took the final id, every seat read as
 *      taken and Continue asked for a role.
 *   7. A reload during the teacher's pause showed "Session Complete".
 *   8. End from the live dashboard said "no team joined" when one had
 *      played: the session listener showed the summary and let the teams go
 *      while the End's write was on its way, and the End counted after.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, methodBody, repoSource, loadUmd } from './source.mjs';

const APP = appSource();
const DASH = repoSource('ar-app/teacher-dashboard/dashboard.js');

// ── 5. the id the team knows the device by ─────────────────────────────────

function ids(mappings) {
    const store = new Map([['marsvet_pseudonymised_ids', JSON.stringify(mappings)]]);
    const ctx = loadUmd('ar-app/js/pseudonymised-ids.js', {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
    });
    return ctx.PseudonymisedIds || ctx.window.PseudonymisedIds;
}

const PROV = 'S001-oppsxp71l';

test('5. the device\'s own provisional is read from the link its reservation recorded', () => {
    const P = ids({ students: {}, reverseStudents: { S004: PROV }, reservedStudentId: 'S004' });
    assert.ok(P.isProvisionalStudentId(PROV), 'the test id has the provisional shape');
    assert.equal(P.ownProvisionalFor('S004'), PROV);
    assert.equal(P.ownProvisionalFor('S002'), null, 'no link, no provisional');
    assert.equal(ids({ students: {}, reverseStudents: { S004: 'S004' } }).ownProvisionalFor('S004'), null);
});

function keeper({ studentId = 'S004', members, email = 'student1@example.test', own = PROV }) {
    const window = { PseudonymisedIds: { ownProvisionalFor: (id) => (id === 'S004' ? own : null) } };
    const app = { studentId, studentEmail: email };
    app.keep = loadMethod(APP, '_keepPublishedId', { window });
    return app;
}

test('5. the team holds the device\'s own provisional and not its final id: the device keeps the provisional for the team\'s records', () => {
    const app = keeper({ members: null });
    assert.equal(app.keep([{ id: PROV, email: 'student1@example.test', role: 'recorder' }, { id: 'S002', email: 'b@x' }]), true);
    assert.equal(app.studentId, PROV);
});

test('5. never another learner\'s seat: not their id, not their e-mail, not when the final id is on the team already', () => {
    const other = keeper({});
    assert.equal(other.keep([{ id: 'S001-zzzz', email: 'student1@example.test' }]), false, 'a provisional the device never minted');
    assert.equal(other.studentId, 'S004');
    const mail = keeper({});
    assert.equal(mail.keep([{ id: PROV, email: 'someone.else@example.test' }]), false);
    const both = keeper({});
    assert.equal(both.keep([{ id: PROV, email: 'student1@example.test' }, { id: 'S004', email: 'student1@example.test' }]), false);
    assert.equal(keeper({ own: null }).keep([{ id: PROV }]), false, 'no link recorded');
});

test('5. a reload keeps it before the claim and the pending submissions are read; the team watch keeps it too', () => {
    const load = methodBody(APP, 'loadSavedData');
    const keep = load.indexOf('this._keepPublishedId(data.teamMembers)');
    assert.ok(keep > 0 && keep < load.indexOf('this._initPendingSubmissionsListener();')
        && keep < load.indexOf('this._initRoleCoordination();'));
    assert.match(methodBody(APP, '_reconcileMemberRole'), /this\._keepPublishedId\(data\.members\)\) \{\s*this\._restoreOwnRoleClaim\(\);\s*this\._applyRoleAvailability\(\);\s*this\._settleRoleToRecord\(\);/);
});

// ── 7. the pause through a reload ──────────────────────────────────────────

function restoredLock({ marker, localEnded = false, spent = false, liveEnded = true }) {
    const store = new Map(marker ? [['marsvet-live-session-ended', JSON.stringify(marker)]] : []);
    const shown = [];
    const window = { SessionTimer: { showExpirationModal: (o) => shown.push(o) } };
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null) };
    const MV_LIVE_ENDED_KEY = /const MV_LIVE_ENDED_KEY = '([^']+)'/.exec(APP)[1];
    const app = {
        _localSessionEnded: () => localEnded,
        _liveWindowSpent: () => spent,
        _liveSessionEnded: () => liveEnded,
    };
    app._restoredLockIsPause = loadMethod(APP, '_restoredLockIsPause', { localStorage, MV_LIVE_ENDED_KEY });
    app.show = loadMethod(APP, '_showSessionEndedLock', { window });
    app.show();
    return shown[0];
}

test('7. a lock the device recorded as the teacher\'s pause comes back after a reload as the pause', () => {
    assert.deepEqual(restoredLock({ marker: { endedAt: Date.now(), midLesson: true } }), { midLesson: true });
});

test('7. an End, a lock at the deadline, a spent clock: "Session Complete", as before', () => {
    assert.deepEqual(restoredLock({ marker: { endedAt: Date.now(), midLesson: false } }), {});
    assert.deepEqual(restoredLock({ marker: { endedAt: Date.now(), midLesson: true }, spent: true }), {});
    assert.deepEqual(restoredLock({ marker: { endedAt: Date.now(), midLesson: true }, localEnded: true }), {});
    assert.deepEqual(restoredLock({ marker: null, spent: true, liveEnded: false }), {});
});

// ── 8. the dashboard's end summary ─────────────────────────────────────────

function dashboard() {
    const ctx = { calls: [] };
    const d = {
        _endSummary: null,
        groups: { team_1: {} },
        ENDED_RECORD_KEY: 'marsvet-ended-session',
        _paintEndSummary: (s) => ctx.calls.push(s.teams),
        renderGroups() {}, updateSessionLockUI() {},
    };
    const doc = { getElementById: () => ({ hidden: true }) };
    d.show = loadMethod(DASH, '_showEndSummary', { document: doc, localStorage: { setItem() {} }, window: {} });
    return { d, ctx };
}

test('8. the same lesson\'s summary shown twice: a count taken after the teams went never replaces the first', () => {
    const { d, ctx } = dashboard();
    d.show({ sessionId: 'sess-1', className: 'Flow', endedMs: 1, teams: 1 });
    d.show({ sessionId: 'sess-1', className: 'Flow', endedMs: 1, teams: 0 });
    assert.equal(d._endSummary.teams, 1);
    assert.deepEqual(ctx.calls, [1, 1]);
});

test('8. another lesson\'s summary is its own', () => {
    const { d } = dashboard();
    d.show({ sessionId: 'sess-1', className: 'Flow', endedMs: 1, teams: 3 });
    d.show({ sessionId: 'sess-2', className: 'Flow', endedMs: 2, teams: 0 });
    assert.equal(d._endSummary.teams, 0);
});

test('8. End counts the teams before its write, not after', () => {
    const at = DASH.indexOf('async endCurrentSession()');
    const body = DASH.slice(at, DASH.indexOf('\n    },', at));
    const counted = body.indexOf('const summary = this._endSummaryFor(session, endTime);');
    const write = body.indexOf("state: 'ended'");
    const cleared = body.indexOf('this._clearClassSession();');
    assert.ok(counted > 0 && counted < write && write < cleared);
});
