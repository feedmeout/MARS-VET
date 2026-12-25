/**
 * The role picker follows the team's size while a student is choosing.
 *
 * In a team of two the Recorder and the Critic are one seat. With the Critic
 * taken, a student on Team Setup saw both greyed out. The teacher then put a
 * third student on the team, which makes them two seats, and the picker kept
 * "taken by a teammate" beside the free Recorder until the page was reloaded.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();

function device(team) {
    const calls = [];
    let blob = JSON.stringify({ teamId: 'T001', teamMembers: ['a', 'b'], teamRosterSize: 2, teamMaxSize: 3 });
    const localStorage = { getItem: () => blob, setItem: (k, v) => { blob = v; } };
    const refresh = loadMethod(APP, '_refreshTeamMirrorFromDoc', { localStorage, window: {} });
    refresh.call({
        teamId: 'T001', updateStartButton: () => calls.push('start'),
        // The picker has to read the new size, so the mirror is written first.
        _applyRoleAvailability: () => calls.push('picker for ' + JSON.parse(blob).teamRosterSize),
        _settleRoleToRecord: () => calls.push('settle')
    }, team);
    return calls;
}

test('a third student on the team draws the picker again, at the new size', () => {
    assert.deepEqual(device({ members: ['a', 'b'], roster: ['a', 'b', 'c'], maxSize: 3 }),
        ['picker for 3', 'settle', 'start']);
});

test('a team record that changes no size draws nothing', () => {
    assert.deepEqual(device({ members: ['a', 'b'], roster: ['a', 'b'], maxSize: 3 }), []);
});
