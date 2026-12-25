/**
 * The × beside a joined student's e-mail takes the whole student off the team.
 *
 * On a computer the team card lists a joined student twice: as a member and by
 * the e-mail the teacher placed. The × beside the e-mail took the roster entry
 * alone. The student's phone went back to Team Setup, while the seat and the
 * weekly role stayed taken: the team still read "Ready", the student still
 * "joined", and no one could be the Recorder in their place.
 *
 * Fails against the unmodified tree: 3 of 3. The last one fails without its own
 * fix: the question then opened inside the student's own row, beside the address.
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

test('the question stands under the list, not inside the student\'s row', () => {
    const placed = [];
    // The × in its row (.tm8-chip), in the e-mail list or among the members.
    const cross = (list) => ({
        closest: (selectors) => (selectors.split(',').some((s) => s.trim() === list) ? { after: () => placed.push(list) } : null),
        after: () => placed.push('in the row'),
    });
    const button = { addEventListener() {}, focus() {} };
    const document = {
        createElement: () => ({ setAttribute() {}, querySelector: () => button, remove() {} }),
        getElementById: () => null, addEventListener() {}, removeEventListener() {}, body: {},
    };
    const MV = { html: { opener: () => null, focusCard: () => () => {} } };
    const ui = { _t: (k, en) => en };
    const ask = loadMethod(UI, 'showConfirmDialog', { document, MV, window: {} });
    for (const list of ['.tm8-roster', '.tm8-card-members']) ask.call(ui, 'Remove?', '', () => {}, 'Remove', cross(list));
    assert.deepEqual(placed, ['.tm8-roster', '.tm8-card-members']);
});
