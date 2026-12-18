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
