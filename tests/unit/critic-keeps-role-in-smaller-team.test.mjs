/**
 * A Critic at a station keeps the role when a teammate is taken off the team.
 *
 * A team of two has no Critic of its own, so the role picker empties a Critic's
 * pick when the team gets that small. It did so inside a lesson too: the
 * teacher took the Recorder off a team of three, and the Critic, at the
 * station, had no role from then on. The team's form opened for them beside
 * the next Recorder's. The picker now empties a pick on Team Setup only.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();

/** The Critic S1, whose team has just come down to two, on the given screen. */
function critic(onScreen) {
    const options = ['', 'navigator', 'narrator', 'recorder', 'critic'].map((value) => ({
        value, disabled: false, textContent: value, getAttribute: () => null, setAttribute() {} }));
    const sel = { options, value: 'critic' };
    const document = { getElementById: (id) => (id === 'role-select' ? sel
        : { classList: { contains: (c) => c === 'active' && id === onScreen } }) };
    const window = { i18nT: (k, d) => d };
    const app = {
        currentRole: 'critic', _roleClaimWeek: 1, studentId: 'S1', _roleClaims: { critic: 'S1' },
        _teamSizeForGating: () => 2, _effectiveMarkedOutRoles: () => [], _usesStandaloneCritic: () => false,
        updateStartButton() {}, _lessonOnScreen: loadMethod(APP, '_lessonOnScreen', { document, window })
    };
    loadMethod(APP, '_applyRoleAvailability', { document, window }).call(app);
    return app.currentRole;
}

test('at the station and on the writing page the role stays', () => {
    assert.equal(critic('ar-screen'), 'critic');
    assert.equal(critic('writing-screen'), 'critic');
});

test('on Team Setup the pick empties, as before', () => {
    assert.equal(critic('landing-screen'), '');
});
