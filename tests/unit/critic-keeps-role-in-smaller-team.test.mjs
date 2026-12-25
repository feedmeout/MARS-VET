/**
 * A Critic at a station keeps the role when a teammate is taken off the team.
 *
 * A team of two has no Critic of its own, so the role picker empties a Critic's
 * pick when the team gets that small. It did so inside a lesson too: the
 * teacher took the Recorder off a team of three, and the Critic, at the
 * station, had no role from then on. The team's form opened for them beside
 * the next Recorder's. The picker now empties a pick on Team Setup only.
 *
 * Fails against the unmodified tree: 1 of 2. The last one fails without its own
 * fix: a page coming back from the AR view emptied the pick before the team's
 * claim record was read, and a station that opened in between had no role.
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

test('nor on the way back from the AR view, before the claim record is read', () => {
    let screen = 'landing-screen';
    const options = ['', 'recorder', 'critic'].map((value) => ({
        value, disabled: false, textContent: value, getAttribute: () => null, setAttribute() {} }));
    const document = { getElementById: (id) => (id === 'role-select' ? { options, value: 'critic' }
        : { classList: { contains: (c) => c === 'active' && id === screen } }) };
    const window = { i18nT: (k, d) => d };
    const app = {
        currentRole: 'critic', _roleClaimWeek: 1, studentId: 'S1', _roleClaims: {}, _roleClaimsLoaded: false,
        _roleCoordRef: { id: 'T001_w1' }, _roleCoordWeek: 1, getCurrentWeek: () => 1,
        _teamSizeForGating: () => 2, _effectiveMarkedOutRoles: () => [], _usesStandaloneCritic: () => false,
        updateStartButton() {}, _syncMemberRole() {},
    };
    for (const n of ['_lessonOnScreen', '_applyRoleAvailability', '_restoreOwnRoleClaim', '_settleRoleToRecord',
        '_heldClaimRole', '_backToHeldRole']) app[n] = loadMethod(APP, n, { document, window });
    app._applyRoleAvailability();          // the team's record, down to two
    assert.equal(app.currentRole, 'critic');
    screen = 'ar-screen';                  // the station opens
    app._roleClaims = { critic: 'S1' };
    app._roleClaimsLoaded = true;
    app._restoreOwnRoleClaim();
    app._applyRoleAvailability();
    assert.equal(app.currentRole, 'critic');
    // On Team Setup a pick that the record does not hold empties, as before.
    screen = 'landing-screen';
    app._roleClaims = {};
    app._applyRoleAvailability();
    assert.equal(app.currentRole, '');
});
