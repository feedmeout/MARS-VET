/**
 * The student's team entry (members[].role) follows the role their claim
 * record holds.
 *
 * Codex QA on c93ea2d: in one class the Recorder had the right picker and
 * Start enabled, yet teams.members[].role was null for S001 at 8 s and read
 * Recorder only after Start; in another the Navigator's entry never showed
 * the role in 17 s although Start was enabled. _syncMemberRole updates an
 * entry already in the team record: a claim that landed before the device's
 * own join write found none, and the join then wrote the student with role
 * null. A claim restored on reload was never mirrored at all.
 *
 * Now the team watch reconciles: a settled claim that the entry does not
 * show is written again; a restored claim is mirrored too. The claim record
 * stays the authority; the entry is what the teacher's roster and the
 * completion card read.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, methodBody } from './source.mjs';

const APP = appSource();

function reconcile({ role = 'recorder', claims = { recorder: 'S001' }, pending = null, members }) {
    const synced = [];
    const self = {
        studentId: 'S001', currentRole: role, _claimPending: pending, _roleClaims: claims,
        _heldClaimRole: loadMethod(APP, '_heldClaimRole'),
        _syncMemberRole: (r) => synced.push(r),
    };
    loadMethod(APP, '_reconcileMemberRole').call(self, { members });
    return synced;
}

test('a settled claim the team entry does not show is written again', () => {
    assert.deepEqual(reconcile({ members: [{ id: 'S001', role: null }, { id: 'S002', role: 'critic' }] }), ['recorder']);
});

test('nothing to do when the entry agrees, the student is not in the list yet, or a claim is on its way', () => {
    assert.deepEqual(reconcile({ members: [{ id: 'S001', role: 'recorder' }] }), []);
    assert.deepEqual(reconcile({ members: [{ id: 'S002', role: null }] }), [], 'the join has not landed yet: the next copy will carry it');
    assert.deepEqual(reconcile({ pending: 'critic', members: [{ id: 'S001', role: null }] }), []);
});

test('nothing written for a role the record does not hold for the student', () => {
    assert.deepEqual(reconcile({ claims: { recorder: 'S004' }, members: [{ id: 'S001', role: null }] }), []);
    assert.deepEqual(reconcile({ role: '', members: [{ id: 'S001', role: 'critic' }] }), []);
});

test('the team watch reconciles every copy of the team record, and a restored claim is mirrored', () => {
    assert.match(methodBody(APP, '_initConditionWatch'), /this\._refreshTeamMembersCount\(data\);\s*this\._reconcileMemberRole\(data\);/);
    assert.match(methodBody(APP, '_restoreOwnRoleClaim'), /this\._syncMemberRole\(mine\);/);
});
