/**
 * A team the teacher deleted in a lesson does not come back on the Teams tab.
 *
 * During a lesson the hub and the live page read the class's teams once a
 * minute (attention-queue.js) into the copy both share. A read that came back
 * while "Delete all teams" was still on its way put the teams in the copy
 * again: their cards stayed, their students read "joined", and "Form teams"
 * left those students out.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMethod, repoSource } from './source.mjs';

const TM = repoSource('ar-app/js/team-manager.js');

function hub(landed) {
    let kept = { teams: [{ id: 'T001' }, { id: 'T002' }] };
    const page = {
        getStoredData: () => JSON.parse(JSON.stringify(kept)),
        setStoredData: (d) => { kept = d; },
        _retireTeamIdIfPlayed: async () => true,
        // The minute's read lands before the delete does.
        deleteFromFirebase: async () => { kept = { teams: [{ id: 'T001' }, { id: 'T002' }] }; return landed; }
    };
    return { del: (id) => loadMethod(TM, 'deleteTeam', {}).call(page, id), ids: () => kept.teams.map((t) => t.id) };
}

test('the deleted team is out of the copy once the delete has landed', async () => {
    const h = hub(true);
    assert.equal(await h.del('T001'), true);
    assert.deepEqual(h.ids(), ['T002']);
});

test('a delete that did not land keeps the team the read brought back', async () => {
    const h = hub(false);
    assert.equal(await h.del('T001'), false);
    assert.deepEqual(h.ids(), ['T001', 'T002']);
});
