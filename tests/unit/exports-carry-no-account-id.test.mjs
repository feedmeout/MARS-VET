/**
 * The files Export saves on the live page and on the analytics page name
 * students by pseudonym alone.
 *
 * Both wrote every session and event with `userId`, the student's Firebase
 * account id, beside the pseudonym, and the live page's file held each team's
 * members with their e-mail addresses. Either of them tells who a pseudonym
 * is, and no other export carries them. They are left out now.
 *
 * Fails against the unmodified tree: 2 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoSource, loadMethod, loadFn } from './source.mjs';

const RECORDS = [{ session: { participantId: 'S004', userId: 'account-4' }, events: [{ participantId: 'S004', userId: 'account-4' }] }];

function scope(saved) {
    return {
        Blob: class { constructor(parts) { saved.push(parts.join('')); } },
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
        document: { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } },
        downloadBlob() {}
    };
}

test('the live page', () => {
    const saved = [];
    loadMethod(repoSource('ar-app/teacher-dashboard/dashboard.js'), 'exportSession', scope(saved)).call({
        classSession: { sessionId: 's1', startTime: '2026-12-01T09:00:00.000Z' }, pageOpenedAt: 0,
        groups: { T001: { sessions: RECORDS, teamData: { members: [{ id: 'S004', email: 'pupil@example.test' }], roster: ['pupil@example.test'] } } }, alerts: [], activityLog: RECORDS
    });
    assert.doesNotMatch(saved[0], /userId|account-4|@example/);
    const team = JSON.parse(saved[0]).groups.T001;
    assert.equal(team.sessions[0].session.participantId, 'S004');
    assert.deepEqual(team.teamData.members, [{ id: 'S004' }]);
});

test('the analytics page', () => {
    const saved = [];
    loadFn(repoSource('ar-app/js/pages/analytics-dashboard/controller.js'), 'downloadJSON', scope(saved))({ sessions: RECORDS }, 'x.json');
    assert.doesNotMatch(saved[0], /userId|account-4/);
    assert.equal(JSON.parse(saved[0]).sessions[0].events[0].participantId, 'S004');
});
