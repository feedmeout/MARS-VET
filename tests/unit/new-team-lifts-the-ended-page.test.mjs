/**
 * A student moved to a new team is not held on the old lesson's last page.
 *
 * The lesson ended and the phones showed "Session Complete". The teacher then
 * formed new teams for the next lesson. Each phone said "Team changed", joined
 * its new team underneath and went on showing "Session Complete: please wait"
 * after the next lesson had started, until the student reloaded the page. The
 * mark that brings the page back was cleared; the page itself was not.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

function lost(SessionTimer, teamId = 'T001') {
    const steps = [];
    const nothing = () => {};
    const app = new Proxy({
        teamId,
        _clearLiveSessionEnded: () => steps.push('mark'),
        showScreen: (id) => steps.push(id)
    }, { get: (o, k) => (k in o ? o[k] : (/Unsub$|^_moveTeamReports$|^_clearActiveScenario$/.test(String(k)) ? undefined : nothing)) });
    loadMethod(appSource(), '_onTeamMembershipLost', {
        window: { SessionTimer: SessionTimer && { stop: nothing, clearExpirationModal: () => steps.push('page') }, i18nT: (k, d) => d },
        localStorage: { removeItem: nothing }, console: { warn: nothing },
        mvAlert: () => steps.push('Team changed'), firebase: {}
    }).call(app, 'removed-from-team');
    return steps;
}

test('the page goes with its mark, before the student is told of the change', () => {
    assert.deepEqual(lost(true), ['mark', 'page', 'Team changed', 'landing-screen']);
});

test('without a session timer, or a team to leave, nothing breaks', () => {
    assert.deepEqual(lost(false), ['mark', 'Team changed', 'landing-screen']);
    assert.deepEqual(lost(true, null), []);
});
