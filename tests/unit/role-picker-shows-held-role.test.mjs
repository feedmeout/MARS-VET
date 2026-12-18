/**
 * The role picker shows the role the device holds.
 *
 * Codex QA on ff6500c, two classes with near-simultaneous role picks: after
 * eight seconds the Critic (one class) or the Narrator (the other) read
 * "Choose Role" beside an enabled Start, while app.currentRole and the claim
 * record agreed on their role. The class week's confirmation re-keyed the
 * coordination from the unconfirmed record ({teamId}_wpending) to the
 * week's, and the re-init cleared the picker; the claim on its way then
 * landed (claimed once more where the team now is) and set currentRole,
 * with the select still blank.
 *
 * updateStartButton, which every claim path calls, now puts the held role
 * into a blank select; it never overwrites a different pick still being
 * claimed.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();

function page(value) {
    const sel = { value, options: ['', 'navigator', 'narrator', 'recorder', 'critic'].map((v) => ({ value: v })) };
    const btn = { disabled: true };
    const document = { getElementById: (id) => (id === 'role-select' ? sel : id === 'start-btn' ? btn : null) };
    const fn = loadMethod(APP, 'updateStartButton', { document, hasStudentAccount: () => true });
    return { sel, btn, run: (self) => fn.call(Object.assign({
        currentSpecialization: 'tourism', teamVerified: true, teamName: 'Falcons', _isGuestSolo: () => false,
    }, self)) };
}

test('a held role fills a blank picker, and Start agrees with it', () => {
    const p = page('');
    p.run({ currentRole: 'critic' });
    assert.equal(p.sel.value, 'critic');
    assert.equal(p.btn.disabled, false);
});

test('a different pick still being claimed is left as it is, and Start waits for it', () => {
    const p = page('narrator');
    p.run({ currentRole: 'critic', _claimPending: 'narrator' });
    assert.equal(p.sel.value, 'narrator');
    assert.equal(p.btn.disabled, true, 'no Start under the old role while the new one is on its way');
});

test('settled, a different role on show gives way to the role held (Codex QA on c93ea2d)', () => {
    // The device showed Narrator with Start enabled while its claim, its team
    // entry and currentRole said Critic; Start entered it as the Critic.
    const p = page('narrator');
    p.run({ currentRole: 'critic', _claimPending: null });
    assert.equal(p.sel.value, 'critic');
    assert.equal(p.btn.disabled, false);
});

test('settled with no role held, a refused pick leaves the picker blank', () => {
    const p = page('narrator');
    p.run({ currentRole: '', _claimPending: null });
    assert.equal(p.sel.value, '');
    assert.equal(p.btn.disabled, true);
});

test('no role held: the picker stays blank and Start stays off', () => {
    const p = page('');
    p.run({ currentRole: '' });
    assert.equal(p.sel.value, '');
    assert.equal(p.btn.disabled, true);
});

// ── the record decides on Team Setup (Codex QA on 81b3c3d) ────────────────────

function settle({ held, current, pending = null, provisional = null, landing = true, loaded = true }) {
    const sel = { value: current || '' };
    const document = { getElementById: (id) => (id === 'landing-screen' ? { classList: { contains: () => landing } } : id === 'role-select' ? sel : null) };
    const self = {
        studentId: 'A', currentRole: current, _roleCoordRef: { id: 'T001_w2' }, _roleClaimsLoaded: loaded,
        _roleClaims: held ? { [held]: 'A' } : {}, _claimPending: pending, _pendingRoleClaim: provisional,
        getCurrentWeek: () => 2, updateStartButton() {},
    };
    self._heldClaimRole = loadMethod(APP, '_heldClaimRole').bind(self);
    self._backToHeldRole = loadMethod(APP, '_backToHeldRole').bind(self);
    loadMethod(APP, '_settleRoleToRecord', { document }).call(self);
    return { role: self.currentRole, shown: sel.value };
}

test('the loser of a contested seat sees and holds the role still held, not a blank picker', () => {
    assert.deepEqual(settle({ held: 'narrator', current: '' }), { role: 'narrator', shown: 'narrator' });
});

test('a cleared pick with nothing in the record: no role, nothing shown (Start off)', () => {
    assert.deepEqual(settle({ held: null, current: 'critic' }), { role: '', shown: '' });
});

test('a second tab still on a role the student has left follows the record', () => {
    assert.deepEqual(settle({ held: 'navigator', current: 'recorder' }), { role: 'navigator', shown: 'navigator' });
});

test('nothing changes while a claim is on its way, for a pick kept after a failed save, off Team Setup, or before the record is read', () => {
    assert.equal(settle({ held: 'navigator', current: 'recorder', pending: 'recorder' }).role, 'recorder');
    assert.equal(settle({ held: 'navigator', current: 'recorder', provisional: 'recorder' }).role, 'recorder');
    assert.equal(settle({ held: 'navigator', current: 'recorder', landing: false }).role, 'recorder', 'never under a student in a lesson');
    assert.equal(settle({ held: 'navigator', current: 'recorder', loaded: false }).role, 'recorder');
});

test('the claim listener settles on every copy; the restore waits for a release on its way', () => {
    const at = APP.indexOf('this._roleCoordUnsub = this._roleCoordRef.onSnapshot(');
    const listener = APP.slice(at, APP.indexOf('}, (e) => console.warn', at));
    assert.match(listener, /this\._roleClaimsLoaded = true;/);
    assert.match(listener, /this\._applyRoleAvailability\(\);[\s\S]*this\._settleRoleToRecord\(\);/);
    const restore = APP.slice(APP.indexOf('\n    _restoreOwnRoleClaim() {'), APP.indexOf('\n    _restoreOwnRoleClaim() {') + 900);
    assert.match(restore, /if \(this\._claimPending !== null && this\._claimPending !== undefined\) return;/);
});
