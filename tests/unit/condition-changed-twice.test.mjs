/**
 * A research condition changed twice in a row ends on the second choice.
 *
 * A teacher picks a condition in the class's Settings by mistake and corrects
 * it a moment later. Each pick stamps the class's teams, then reads them from
 * the cloud and stamps them once more. That second stamp used the condition of
 * its own pick, so a slow read of the first pick landed after the correction
 * and put the teams back: Settings showed the second condition, the team
 * documents (the copy the phones read) held the first, and nothing was said.
 *
 * MEASURED on the emulators, a class AR_SYMMETRIC -> AR_ASYMMETRIC ->
 * AR_SYMMETRIC in a live lesson: the setting read AR_SYMMETRIC and the phones
 * showed role cards and "Mark shared with my team" when they came back from
 * the AR view.
 *
 * Found 25 Dec 2026. The first two cases fail without the change and pass with
 * it; the third passes both ways.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, loadFn } from './source.mjs';

const HUB = hubSource();
const LABELS = { AR_ASYMMETRIC: 'AR + Asymmetric', AR_SYMMETRIC: 'AR + Symmetric' };

function hub() {
    const pins = {}; const teams = { condition: 'AR_SYMMETRIC' }; const reads = [];
    const AppState = { getSelectedClassName: () => 'S7', getClassSpecId: () => 'C02' };
    const TeamManager = {
        getAllTeams: () => [{ id: 'T1', condition: teams.condition }],
        setClassCondition(cls, value) {
            const changed = teams.condition === value ? 0 : 1;
            teams.condition = value;
            return { changed, synced: Promise.resolve(true) };
        },
        // The cloud answers when the case says so.
        refreshClassTeamsFromCloud: () => new Promise((done) => reads.push(done)),
    };
    const pinned = loadFn(HUB, 'mcClassPinnedCondition', { getConditionAssignments: () => pins, CONDITION_LABELS: LABELS });
    const pick = loadFn(HUB, 'mcSettingsAssignCondition', {
        window: { AppState, TeamManager }, AppState, TeamManager,
        CONDITION_LABELS: LABELS, mcConditionLabel: (code) => LABELS[code], mcClassPinnedCondition: pinned,
        SESSION_STATES: { ACTIVE: 'active' }, currentSession: null, mcActiveSubtab: 'settings',
        getConditionAssignments: () => ({ ...pins }),
        saveConditionAssignments: (all, changed) => changed.forEach((c) => { if (all[c]) pins[c] = all[c]; else delete pins[c]; }),
        hubT: (key, english) => english, mvConfirm: async () => true,
        mcRenderSettingsSubtab() {}, mcSettingsShowStatus() {}, db: null,
    });
    return { pins, teams, reads, pick };
}
const settle = () => new Promise((done) => setTimeout(done, 5));

test('a slow first read does not put the teams back', async () => {
    const h = hub();
    await h.pick('AR_ASYMMETRIC');
    await h.pick('AR_SYMMETRIC');
    h.reads[1](); await settle();
    h.reads[0](); await settle();
    assert.equal(h.pins.S7.condition, 'AR_SYMMETRIC');
    assert.equal(h.teams.condition, 'AR_SYMMETRIC');
});

test('a condition cleared while the teams are read is not stamped again', async () => {
    const h = hub();
    await h.pick('AR_ASYMMETRIC');
    await h.pick('');
    h.teams.condition = undefined;      // the teams as the cloud returned them
    h.reads[0](); await settle();
    assert.equal(h.teams.condition, undefined);
});

test('one pick still reaches the teams the cloud returned with the old condition', async () => {
    const h = hub();
    await h.pick('AR_ASYMMETRIC');
    h.teams.condition = 'AR_SYMMETRIC';
    h.reads[0](); await settle();
    assert.equal(h.teams.condition, 'AR_ASYMMETRIC');
});
