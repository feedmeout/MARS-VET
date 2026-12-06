/**
 * Four ways the orchestration dashboard's group state
 * drifted from the class in front of the teacher. One file, because they are
 * all the same bookkeeping and three of them touch updateGroup's neighbours.
 *
 * group.sessions.push(sessionData) ran on 'added' AND 'modified', and
 * la-module re-saves each session doc every 60s. So the array held one copy
 * per HEARTBEAT, not one per member. The Speaking Distribution doughnut and
 * Turn Balance then counted those copies (session docs carry no
 * collaborationMetrics.turnTaking, so the chart falls to
 * `turnCounts[session.role] += 1`): a member connected 40 minutes contributed
 * ~40 to their slice while one who just joined contributed 1. A chart of who
 * has been connected longest, labelled as who is speaking — and an array that
 * grew for as long as the tab stayed open. memberCount at the render site
 * already deduped by id, which is the clearest sign the duplication was known
 * about and worked around rather than fixed.
 *
 * Membership was decided purely on time: `started >= cutoff`. The cutoff
 * is the teacher's clock; the student session's startTime is the student
 * device's. A tablet a few minutes behind — routine on school hardware that is
 * not NTP-synced — put a present student before the cutoff, so their card
 * never appeared and their events became unattributable. The teacher saw them
 * as absent. It cut the other way too: a purely temporal test happily includes
 * a second class the same teacher runs concurrently.
 *
 * _clearClassSession cleared the session and the cutoff but never
 * this.groups, so a tab reused across class periods kept the previous
 * period's cards on screen and in every KPI average.
 *
 * The alert dedup only blocked UNRESOLVED alerts, and the 30s loop
 * re-ran the same checks against unchanged state. Dismiss did not dismiss; it
 * postponed for one tick, and the panel refilled.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const DASH = readFileSync(resolve(repo, 'ar-app/teacher-dashboard/dashboard.js'), 'utf8');

// Code only — the fixes quote the old lines in their comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a method out of the object literal. */
function lift(signature) {
    // Anchored on the DEFINITION's own indentation. A bare indexOf finds the
    // first CALL SITE for any method that another method invokes on `this`
    // (`this._clearSessionAutoLock();` precedes its definition), and lifting
    // from there yields a fragment that will not parse.
    const at = DASH.indexOf('\n    ' + signature);
    const start = at === -1 ? DASH.indexOf(signature) : at + 5;
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = DASH.indexOf('{', start);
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return DASH.slice(start, i + 1);
}

/** Build a callable from one lifted method, bound to a given `this`. */
function method(signature, self) {
    // eslint-disable-next-line no-new-func
    const obj = new Function('Date', 'Math', 'Number', 'String', 'Set', 'Object',
        'clearTimeout', 'setTimeout',
        `return ({ ${lift(signature)} });`)(Date, Math, Number, String, Set, Object,
        clearTimeout, setTimeout);
    const name = signature.slice(0, signature.indexOf('('));
    return obj[name].bind(self);
}

// ── Heartbeat duplication ──────────────────────────────────────────────

/** Just the session-array bookkeeping from updateGroup, lifted. */
function pushSession(group, sessionData) {
    const start = DASH.indexOf('const _sessionKey = sessionData.id');
    assert.notEqual(start, -1, 'the dedupe must still exist');
    const end = DASH.indexOf('// "Active" signal', start);
    assert.notEqual(end, -1);
    // eslint-disable-next-line no-new-func
    new Function('group', 'sessionData', DASH.slice(start, end))(group, sessionData);
}

test('a heartbeat refreshes the member instead of adding a copy', () => {
    // The finding. Forty minutes of heartbeats is one member, not forty.
    const group = { sessions: [] };
    for (let i = 0; i < 40; i++) {
        pushSession(group, { id: 'sess-nav', role: 'navigator', beat: i });
    }
    assert.equal(group.sessions.length, 1);
    assert.equal(group.sessions[0].beat, 39, 'and it is the LATEST state');
});

test('the OLD push really did accumulate — demonstrated', () => {
    const sessions = [];
    for (let i = 0; i < 40; i++) sessions.push({ id: 'sess-nav', role: 'navigator' });
    const turnCounts = { navigator: 0, narrator: 0, recorder: 0, critic: 0 };
    sessions.forEach(s => { turnCounts[s.role] += 1; });
    assert.equal(turnCounts.navigator, 40,
        'the doughnut charted connection time as speaking');
});

test('distinct members are still distinct', () => {
    const group = { sessions: [] };
    pushSession(group, { id: 'a', role: 'navigator' });
    pushSession(group, { id: 'b', role: 'recorder' });
    pushSession(group, { id: 'a', role: 'navigator' });
    assert.equal(group.sessions.length, 2);
    assert.deepEqual(group.sessions.map(s => s.role), ['navigator', 'recorder']);
});

test('a session with no id at all is still recorded', () => {
    // Degrades to the old behaviour for that one doc rather than dropping it.
    const group = { sessions: [] };
    pushSession(group, { role: 'critic' });
    pushSession(group, { role: 'critic' });
    assert.equal(group.sessions.length, 2);
});

test('sessionId is accepted as the key too', () => {
    // getSessions spreads doc.data(), so both fields are present in practice
    // and either identifies the member.
    const group = { sessions: [] };
    pushSession(group, { sessionId: 'sess-1', role: 'narrator' });
    pushSession(group, { sessionId: 'sess-1', role: 'narrator' });
    assert.equal(group.sessions.length, 1);
});

// ── Membership ─────────────────────────────────────────────────────────

function belongs(sessionData, classSession, cutoffMs) {
    const self = {
        classSession,
        _classSessionCutoffMs: cutoffMs,
        CLASS_MEMBERSHIP_SKEW_MS: 10 * 60 * 1000,
    };
    return method('_sessionBelongsToCurrentClass(sessionData)', self)(sessionData);
}

const CUTOFF = new Date('2026-03-01T10:00:00Z').getTime();
const classSession = { classCode: 'MARS-ABCD', classId: 'C01',
                       startTime: '2026-03-01T10:00:00.000Z' };

test('a matching classCode wins, whatever the clock says', () => {
    // The finding: a student device five minutes behind is still in the room.
    assert.equal(belongs(
        { classCode: 'MARS-ABCD', startTime: '2026-03-01T09:55:00.000Z' },
        classSession, CUTOFF), true);
});

test('the OLD time-only test really did drop them — demonstrated', () => {
    const started = new Date('2026-03-01T09:55:00.000Z').getTime();
    assert.equal(started >= CUTOFF, false, 'a present student, filtered out');
});

test('a DIFFERENT class is excluded even though it started later', () => {
    // The other direction: a concurrent second class passed the temporal test.
    assert.equal(belongs(
        { classCode: 'MARS-WXYZ', startTime: '2026-03-01T10:30:00.000Z' },
        classSession, CUTOFF), false);
});

test('classId works as the identity too', () => {
    assert.equal(belongs({ classId: 'C01', startTime: '2026-03-01T09:50:00.000Z' },
        classSession, CUTOFF), true);
    assert.equal(belongs({ classId: 'C02', startTime: '2026-03-01T10:30:00.000Z' },
        classSession, CUTOFF), false);
});

test('with no identity on either side it falls back to time, with tolerance', () => {
    // A student who started outside any live class session, or a legacy doc.
    const bare = { startTime: '2026-03-01T09:55:00.000Z' };
    assert.equal(belongs(bare, { startTime: classSession.startTime }, CUTOFF), true,
        '5 minutes of skew is absorbed');
    assert.equal(belongs({ startTime: '2026-03-01T09:30:00.000Z' },
        { startTime: classSession.startTime }, CUTOFF), false,
        'half an hour is a previous class period, not skew');
});

test('no class session at all still shows everything', () => {
    assert.equal(belongs({ startTime: '2020-01-01T00:00:00.000Z' }, null, null), true);
});

test('the skew window is bounded and documented', () => {
    const body = code(DASH);
    assert.match(body, /CLASS_MEMBERSHIP_SKEW_MS: 10 \* 60 \* 1000,/);
    assert.ok(!/return started >= this\._classSessionCutoffMs;/.test(body),
        'the bare time test must not survive');
});

// ── Ghost groups ───────────────────────────────────────────────────────

test('ending a class session clears its groups and alerts', () => {
    const self = {
        classSession: { classCode: 'X' },
        groups: { 'Team Alpha': {}, 'Team Beta': {} },
        alerts: [{ id: 'a1', groupId: 'Team Alpha' }],
        _sessionTeam: { 's1': 'Team Alpha' },
        _classSessionUnsub: null,
        // The fix added a timer teardown to the end-session path. COMPOSED, not stubbed —
        // a stub here would let the real one break silently.
        _sessionAutoLockTimer: 42,
        renderGroups() {}, updateKPIs() {}, updateSpatialVisualization() {},
    };
    self._clearSessionAutoLock = method('_clearSessionAutoLock()', self);
    method('_clearClassSession()', self)();
    assert.equal(self._sessionAutoLockTimer, null, 'the auto-lock goes with the session');
    assert.deepEqual(self.groups, {}, 'no ghost cards into the next period');
    assert.deepEqual(self.alerts, [], 'and no alerts for teams that went home');
    assert.deepEqual(self._sessionTeam, {});
    assert.equal(self.classSession, null);
});

test('a teardown before the first render cannot throw', () => {
    // _clearClassSession runs on paths where the DOM may not be up yet.
    const self = {
        classSession: null, groups: {}, alerts: [], _sessionTeam: {},
        _classSessionUnsub: null, _sessionAutoLockTimer: null,
        renderGroups() { throw new Error('no DOM'); },
        updateKPIs() {}, updateSpatialVisualization() {},
    };
    self._clearSessionAutoLock = method('_clearSessionAutoLock()', self);
    assert.doesNotThrow(() => method('_clearClassSession()', self)());
});

// ── Re-firing alerts ───────────────────────────────────────────────────

function createAlert(self, alertData) {
    // The dedup decision only — the rest of createAlert touches the DOM.
    const start = DASH.indexOf('const now = Date.now();\n        const exists = this.alerts.some(');
    assert.notEqual(start, -1, 'the cooldown dedup must still exist');
    const end = DASH.indexOf('if (exists) return;', start) + 'if (exists) return;'.length;
    // eslint-disable-next-line no-new-func
    const fn = new Function('alertData', 'Date',
        `${DASH.slice(start, end)} return 'created';`);
    return fn.call(self, alertData, Date) || 'suppressed';
}

const withCooldown = (alerts) => ({
    alerts, ALERT_RESOLVED_COOLDOWN_MS: 15 * 60 * 1000,
});

test('a dismissed alert does not come straight back', () => {
    // The finding: the 30s loop re-created it against unchanged state.
    const self = withCooldown([{
        type: 'stuck', groupId: 'Team Alpha', resolved: true, resolvedAt: Date.now() - 30_000,
    }]);
    assert.equal(createAlert(self, { type: 'stuck', groupId: 'Team Alpha' }), 'suppressed');
});

test('the OLD dedup let it through — demonstrated', () => {
    const alerts = [{ type: 'stuck', groupId: 'Team Alpha', resolved: true }];
    const exists = alerts.some(a =>
        a.type === 'stuck' && a.groupId === 'Team Alpha' && !a.resolved);
    assert.equal(exists, false, 'so the identical alert was created again');
});

test('it CAN fire again once the cooldown passes', () => {
    // A team stuck again twenty minutes later is a new fact the teacher
    // needs. Silencing it permanently would be the opposite failure.
    const self = withCooldown([{
        type: 'stuck', groupId: 'Team Alpha', resolved: true,
        resolvedAt: Date.now() - 20 * 60 * 1000,
    }]);
    assert.equal(createAlert(self, { type: 'stuck', groupId: 'Team Alpha' }), 'created');
});

test('an unresolved alert still blocks a duplicate', () => {
    const self = withCooldown([{ type: 'stuck', groupId: 'Team Alpha', resolved: false }]);
    assert.equal(createAlert(self, { type: 'stuck', groupId: 'Team Alpha' }), 'suppressed');
});

test('the cooldown is per group and per type', () => {
    const self = withCooldown([{
        type: 'stuck', groupId: 'Team Alpha', resolved: true, resolvedAt: Date.now(),
    }]);
    assert.equal(createAlert(self, { type: 'stuck', groupId: 'Team Beta' }), 'created');
    assert.equal(createAlert(self, { type: 'low-collab', groupId: 'Team Alpha' }), 'created');
});

test('the cooldown measures from the DISMISSAL, not the creation', () => {
    // Without resolvedAt an old alert would be past its cooldown the instant
    // it was dismissed, and re-fire on the very next tick.
    const body = code(DASH);
    assert.match(body, /alert\.resolvedAt = Date\.now\(\);/);
    const dismissals = (body.match(/alert\.resolvedAt = Date\.now\(\);/g) || []).length;
    assert.equal(dismissals, 2, 'both the modal dismiss and the per-group resolve');
    assert.match(body, /\(now - \(a\.resolvedAt \|\| a\.timestamp \|\| 0\)\) < this\.ALERT_RESOLVED_COOLDOWN_MS/);
});

test('the cooldown is far longer than the check loop', () => {
    // 30s of cooldown would be indistinguishable from the bug.
    const body = code(DASH);
    assert.match(body, /ALERT_RESOLVED_COOLDOWN_MS: 15 \* 60 \* 1000,/);
    assert.match(body, /\}, 30000\);/, 'the 30s loop is what it has to outlast');
});
