/**
 * A student whom the teacher takes off a team waits for a team on Team Setup.
 *
 * The phone goes back to Team Setup with "Your teacher changed your team … wait
 * to be assigned". Under it the card of the old team still said "Team Achievers,
 * Verified, Members: 3/3", three roles were still "taken by a teammate", and
 * "Your teacher will add you to a team." stayed hidden, so the page looked ready
 * and Start could never be pressed.
 *
 * Found 25 Dec 2026. Fails against the unmodified tree: 1 of 1.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();

test('the old team\'s card and its taken roles go, and the wait for a team is back', () => {
    // Team Setup as showVerifiedTeamInfo leaves it once a student is on a team.
    const el = { 'team-info-panel': { style: { display: 'block' } }, 'team-entry-block': { style: { display: 'none' } } };
    const drawn = [];
    const app = {
        teamId: 'T002', _roleClaims: { navigator: 'S1', recorder: 'S2' }, _roleClaimsLoaded: true,
        showScreen(id) { drawn.push(id); }, updateStartButton() {}, _endHandedIn() {}, _clearLiveSessionEnded() {},
        _applyRoleAvailability() { drawn.push(Object.keys(this._roleClaims).length + ' roles taken'); },
    };
    const scope = {
        document: { getElementById: (id) => el[id] || null }, localStorage: { removeItem() {} },
        window: { i18nT: (_key, text) => text }, console: { warn() {} },
    };
    app._teardownRoleCoord = loadMethod(APP, '_teardownRoleCoord', scope);
    app._onTeamMembershipLost = loadMethod(APP, '_onTeamMembershipLost', scope);

    app._onTeamMembershipLost('removed-from-team');
    assert.equal(el['team-info-panel'].style.display, 'none');
    assert.equal(el['team-entry-block'].style.display, '');
    assert.deepEqual(drawn, ['0 roles taken', 'landing-screen']);
});
