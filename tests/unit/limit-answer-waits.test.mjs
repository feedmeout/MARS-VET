/**
 * The database has a daily limit for writes and another for reads. At the
 * limit for writes, a team answer that waited for the record was tried again
 * at once, and every try reads the lesson, the role record, the seats and the
 * answer: measured, about 130 documents a minute on one Recorder's phone, and
 * more with what the rules read. A class of seven teams would use up the
 * limit for reads as well within half an hour. The next try now waits two
 * minutes. A lost connection keeps its short waits.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMethod, repoSource } from './source.mjs';

const DEC = repoSource('ar-app/js/decision-system.js');

/** Confirms one answer while the first `failures` transactions fail with `code`. */
async function confirm(code, failures) {
    const waits = [], saved = {};
    let left = failures, told = 0;
    const ref = { get: async () => ({ exists: false, data: () => null }) };
    const phone = {
        teamId: 'T001', scenarioId: 'hvac-refrigeration-01', locationIndex: 0, currentRole: 'recorder',
        _getDb: () => ({
            collection: () => ({ doc: () => ref }),
            async runTransaction(work) {
                if (left-- > 0) throw Object.assign(new Error(code), { code });
                return work({ get: ref.get, set: (_, answer) => Object.assign(saved, answer) });
            },
        }),
        _teamDecisionDocId: id => 'T001__' + id,
    };
    const claim = loadMethod(DEC, '_claimOfficialAnswer', {
        window: {}, DecisionSystem: { _liveLessonRef: () => null, _roleClaimRef: () => null },
        setTimeout: (go, ms) => { waits.push(ms); setImmediate(go); },
    });
    const out = await claim.call(phone, { id: 'opt1' }, { decision: { id: 'dp1' }, onWait: () => told++ });
    return { out, waits, told, saved };
}

test('at the daily limit the next try waits two minutes, and the answer still goes', async () => {
    const r = await confirm('resource-exhausted', 3);
    assert.deepEqual(r.waits, [120000, 120000, 120000]);
    assert.equal(r.told, 1);
    assert.equal(r.out.written, true);
    assert.equal(r.saved.optionId, 'opt1');
});

test('a lost connection is tried again within seconds', async () => {
    const r = await confirm('unavailable', 5);
    assert.ok(r.waits.every(ms => ms <= 3000), String(r.waits));
    assert.equal(r.out.written, true);
});
