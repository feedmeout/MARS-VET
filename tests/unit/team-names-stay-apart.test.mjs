/**
 * No two of a teacher's teams share a name.
 *
 * There are 32 ready names; a teacher of five classes of thirty needs more, and the
 * rest are numbered. The number was the count of teams plus one, so once a numbered
 * team was deleted, the next new team took the name of one still there: two cards and
 * two lines of the "Move to" menu read "Team 36", and nothing told them apart.
 *
 * The real getRandomTeamName runs over the teams this device holds.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd } from './source.mjs';

const store = new Map();
const { TeamManager } = loadUmd('ar-app/js/team-manager.js', {
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
});

/** `teams` as the page holds them, and the name the next team gets. */
const nextName = (teams) => TeamManager.getRandomTeamName.call({ TEAM_NAMES: TeamManager.TEAM_NAMES, getAllTeams: () => teams });

test('a numbered team made after another was deleted gets a name of its own', () => {
    let teams = [];
    for (let i = 0; i < 40; i++) teams.push({ name: nextName(teams) });
    assert.equal(new Set(teams.map((t) => t.name)).size, 40);
    teams = teams.filter((t) => t.name !== 'Team 35');
    for (let i = 0; i < 3; i++) {
        const name = nextName(teams);
        assert.ok(!teams.some((t) => t.name === name), `"${name}" is taken`);
        teams.push({ name });
    }
});

test('the ready names come first', () => {
    const teams = TeamManager.TEAM_NAMES.slice(1).map((name) => ({ name }));
    assert.equal(nextName(teams), TeamManager.TEAM_NAMES[0]);
});
