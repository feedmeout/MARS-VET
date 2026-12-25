/**
 * A student who holds two roles marks both as shared, also when one of them is
 * already on the team's record.
 *
 * The rules never let a student change a recorded share, and they refuse the
 * whole write that tries. The Narrator who took over the Navigator's place
 * after the Navigator had shared sent both roles in one write, so the
 * Narrator's own share never reached the team.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

/** The teamShares record, with the rule: a share on it is never changed. */
function record(shares) {
    const doc = { shares: { ...shares } };
    return {
        doc,
        set: async (d, opts) => {
            assert.equal(opts.merge, true);
            for (const [role, share] of Object.entries(d.shares)) {
                if (doc.shares[role] && JSON.stringify(doc.shares[role]) !== JSON.stringify(share)) {
                    throw Object.assign(new Error('refused'), { code: 'permission-denied' });
                }
            }
            Object.assign(doc.shares, d.shares);
        }
    };
}

async function press(ref, roles) {
    await loadMethod(appSource(), '_publishTeamShares', { console: { warn() {} } }).call({
        teamId: 'T001', studentId: 'S002', currentScenario: { id: 'hvac-refrigeration-01' }, currentLocationIndex: 0,
        _teamShareDocRef: () => ref, _ensureAuth: async () => {}, _collectionWithdrawn: () => false
    }, roles);
    await new Promise((r) => setImmediate(r));
}

test('the share of the second role reaches the team beside the recorded one', async () => {
    const first = { method: 'described_it', at: '2026-12-01T09:00:00.000Z', by: 'S001' };
    const ref = record({ navigator: first });
    await press(ref, ['navigator', 'narrator']);
    assert.equal(ref.doc.shares.narrator && ref.doc.shares.narrator.by, 'S002');
    assert.deepEqual(ref.doc.shares.navigator, first, 'the recorded share stays as it was');
});

test('two roles that nobody has shared yet are both recorded, as before', async () => {
    const ref = record({});
    await press(ref, ['navigator', 'narrator']);
    assert.deepEqual(Object.keys(ref.doc.shares).sort(), ['narrator', 'navigator']);
});
