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

function reconcile({ role = 'recorder', claims = { recorder: 'S001' }, pending = null, loaded = true, members }) {
    const synced = [];
    const self = {
        studentId: 'S001', currentRole: role, _claimPending: pending, _roleClaims: claims, _roleClaimsLoaded: loaded,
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

// Rewritten on purpose (Codex QA on 81b3c3d, plainRelease): the entry follows
// the claim record, none included. All four cleared their picks, the record
// was empty, yet all four old roles stayed in members; S004 then took the
// Recorder and S001 and S004 both read Recorder there.
test('a cleared claim clears the entry too: no stale role beside a teammate who took it', () => {
    assert.deepEqual(reconcile({ role: '', claims: { recorder: 'S004' }, members: [{ id: 'S001', role: 'recorder' }] }), [null]);
    assert.deepEqual(reconcile({ role: '', claims: {}, members: [{ id: 'S001', role: 'critic' }] }), [null]);
});

test('the entry follows the record, not the device\'s own idea of the role', () => {
    assert.deepEqual(reconcile({ role: 'critic', claims: { recorder: 'S001' }, members: [{ id: 'S001', role: 'critic' }] }), ['recorder']);
    assert.deepEqual(reconcile({ claims: { recorder: 'S004' }, members: [{ id: 'S001', role: null }] }), []);
});

test('nothing before the record has been read', () => {
    assert.deepEqual(reconcile({ loaded: false, claims: {}, members: [{ id: 'S001', role: 'critic' }] }), []);
});

test('the team watch reconciles every copy of the team record, and a restored claim is mirrored', () => {
    // Kept as well (Codex QA on 81b3c3d): a pick or a release that settles
    // later checks the team entry against the record last seen.
    assert.match(methodBody(APP, '_initConditionWatch'),
        /this\._refreshTeamMembersCount\(data\);[\s\S]{0,240}this\._lastTeamDocData = data;[\s\S]{0,800}this\._reconcileMemberRole\(data\);/);
    assert.match(methodBody(APP, '_restoreOwnRoleClaim'), /this\._syncMemberRole\(mine\);/);
});

test('the team entry follows when a pick settles and when the claim record changes, not only on a team-record change', () => {
    // Four phones clearing at once: one team-entry write could fail after
    // its retries, and an old role stayed there with nothing to follow.
    const claim = methodBody(APP, '_claimRole');
    assert.match(claim, /if \(seq === this\._claimSeq\) \{[\s\S]*this\._reconcileMemberRole\(this\._lastTeamDocData\);/);
    const init = methodBody(APP, '_initRoleCoordination');
    assert.match(init, /this\._settleRoleToRecord\(\);\s*if \(typeof this\._reconcileMemberRole === 'function'\) this\._reconcileMemberRole\(this\._lastTeamDocData\);/);
    const sync = methodBody(APP, '_syncMemberRole');
    assert.match(sync, /if \(!opts\.retried\) \{[\s\S]*this\._syncMemberRole\(this\._heldClaimRole\(\) \|\| null, \{ retried: true \}\);/);
});
