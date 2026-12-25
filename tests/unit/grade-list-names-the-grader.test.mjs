/**
 * "Graded By" in the grade list names the teacher who gave the grade.
 *
 * The hub stores the teacher's uid with a grade and no name, and the file read
 * only a stored name: the column was empty beside every grade given by hand.
 *
 * Fails against the unmodified tree: 1 of 3 (the others hold either way).
 * Passes with the fix: 3 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFn, repoSource } from './source.mjs';

const PAGE = repoSource('ar-app/js/pages/analytics-dashboard/controller.js');
const HUB_GRADE = { graded: true, grade: '72/100', feedback: 'Clear', team: 'Team Pioneer', teamId: 'T002',
    scenarioId: 'hvac-refrigeration-01', locationIndex: 1, teacherUid: 't1' };

const UNREADABLE = Symbol('no profile can be read');

function grades(decisions, profile) {
    const firebase = {
        apps: [{}],
        auth: () => ({ currentUser: { uid: 't1' } }),
        firestore: () => ({ collection: (name) => (name === 'teachers'
            ? (profile === UNREADABLE ? {} : { doc: (id) => ({ get: async () => ({ data: () => (id === 't1' ? profile : undefined) }) }) })
            : { get: async () => ({ docs: decisions.map((d) => ({ data: () => d })) }) }) })
    };
    return loadFn(PAGE, 'fetchManualTeamGrades', { firebase, window: {}, console: { warn() {} } })();
}

test('a grade given in the hub carries the name of the teacher', async () => {
    const byTeam = await grades([HUB_GRADE], { name: 'Maria Teacher' });
    assert.equal(byTeam.get('id:T002').gradedBy, 'Maria Teacher');
});

test('without a profile the grade still comes out', async () => {
    const byTeam = await grades([HUB_GRADE], undefined);
    assert.equal(byTeam.get('id:T002').grade, '72/100');
    assert.equal(byTeam.get('id:T002').gradedBy, '');
});

test('a profile that cannot be read costs the name only, never the grade', async () => {
    const byTeam = await grades([HUB_GRADE], UNREADABLE);
    assert.equal(byTeam.get('id:T002').grade, '72/100');
});
