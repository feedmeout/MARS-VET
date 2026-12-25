/**
 * A double tap on "I Agree & Continue" gives consent and nothing else.
 *
 * On a phone the Team Setup screen puts "Withdraw consent" where the "I Agree"
 * button was. The second tap of a double tap opened the withdrawal, whose two
 * answers ("Keep my data", "Delete my data") both end the student's part in
 * the study. A withdrawal within 0.7 s of the agreement is now taken as that
 * second tap.
 *
 * The real acceptConsent and handleRevokeConsent run over stubs.
 *
 * Fails against the unmodified tree: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, fn } from './source.mjs';

const APP = appSource();

function page() {
    const seen = { stored: 0, screens: [], asked: 0, revoked: 0, now: 1_000_000 };
    const ConsentManager = {
        storeConsent: () => { seen.stored++; },
        revokeConsent: async () => { seen.revoked++; return true; },
    };
    const window = {
        i18nT: (k, f) => f,
        app: { showScreen: (id) => seen.screens.push(id), refreshGuestLandingState() {} },
        location: { reload() {} },
    };
    const scope = {
        window, ConsentManager,
        document: { getElementById: () => ({ checked: true }) },
        Date: { now: () => seen.now },
        mvConfirm: async () => { seen.asked++; return false; },
        mvAlert: async () => {}, updateConsentManagementUI() {}, maybeStartTour() {},
    };
    const names = Object.keys(scope);
    const make = new Function(...names, `${fn(APP, 'acceptConsent')}\n${fn(APP, 'handleRevokeConsent')}\nreturn { acceptConsent, handleRevokeConsent };`);
    return { seen, ...make(...names.map((n) => scope[n])) };
}

test('the second tap of a double tap does not open the withdrawal', async () => {
    const { seen, acceptConsent, handleRevokeConsent } = page();
    acceptConsent();
    seen.now += 250;
    await handleRevokeConsent();
    assert.deepEqual(seen.screens, ['landing-screen']);
    assert.equal(seen.stored, 1);
    assert.equal(seen.asked, 0);
    assert.equal(seen.revoked, 0);
});

test('a withdrawal works a moment later, and on a visit that began with consent', async () => {
    const later = page();
    later.acceptConsent();
    later.seen.now += 1500;
    await later.handleRevokeConsent();
    assert.equal(later.seen.revoked, 1);
    const back = page();
    await back.handleRevokeConsent();
    assert.equal(back.seen.revoked, 1);
});
