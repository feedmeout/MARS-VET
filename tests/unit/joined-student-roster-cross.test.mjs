/**
 * The × beside a joined student's e-mail takes the whole student off the team.
 *
 * On a computer the team card lists a joined student twice: as a member and by
 * the e-mail the teacher placed. The × beside the e-mail took the roster entry
 * alone. The student's phone went back to Team Setup, while the seat and the
 * weekly role stayed taken: the team still read "Ready", the student still
 * "joined", and no one could be the Recorder in their place.
 *
 * Fails against the unmodified tree: 3 of 3.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMethod, repoSource } from './source.mjs';

const UI = repoSource('ar-app/js/team-manager-ui.js');
const team = (members) => ({ id: 'T001', code: 'MARS-AAAA', classId: 'C01', roster: ['s1@school.gr', 's2@school.gr'], members });
const seat = { id: 'S005', name: 'Student S005', email: 'S1@school.gr' };

function hub(cached, cloud = cached) {
    const calls = [];
    let teams = [cached];
    const TeamManager = {
        getAllTeams: () => teams,
        refreshClassTeamsFromCloud: async (id) => { calls.push('read ' + id); teams = [cloud]; },
        removeFromRoster: (code, email) => { calls.push('roster only ' + email); return { success: true, synced: Promise.resolve(true) }; }
    };
    const ui = { confirmRemoveMember: (id, email) => calls.push(`ask ${id} ${email}`), _rerenderLast() {}, _t: (k, en) => en };
    const press = loadMethod(UI, 'removeRoster', { TeamManager, mvAlert() {}, setTimeout, Promise });
    return { calls, press: (email) => press.call(ui, 'MARS-AAAA', email) };
}

test('a joined student: the same question and the same removal as the × beside the name', async () => {
    const h = hub(team([seat]));
    await h.press('s1@school.gr');
    assert.deepEqual(h.calls, ['ask T001 s1@school.gr']);
});

test('a student who joined after the card was drawn', async () => {
    const h = hub(team([]), team([seat]));
    await h.press('s1@school.gr');
    assert.deepEqual(h.calls, ['read C01', 'ask T001 s1@school.gr']);
});

test('a student who has not joined leaves the list at once', async () => {
    const h = hub(team([seat]));
    await h.press('s2@school.gr');
    assert.deepEqual(h.calls, ['read C01', 'roster only s2@school.gr']);
});
