/**
 * "Delete my data" tells the account before the device's Firestore closes.
 *
 * The withdrawal is written to the student's account, so that it stops
 * collection on their other devices. With "Delete my data" the page then
 * cleared Firestore's copy on the device, which ends Firestore for the page
 * and cut that write off. The account still said "consented" until the student
 * read the message, tapped OK and the page loaded again; a student who closed
 * the page instead stayed "consented" on every other device.
 *
 * The real handleRevokeConsent runs over stubs.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, fn } from './source.mjs';

const APP = appSource();

async function withdraw(account) {
    const steps = [];
    const ConsentManager = {
        acceptedAt: 0,
        revokeConsent: async () => { ConsentManager.accountTold = account(steps); return true; }
    };
    const scope = {
        ConsentManager,
        window: {
            i18nT: (k, f) => f, location: { reload: () => steps.push('reload') },
            MARSVET_clearFirestoreCache: async () => { steps.push('cleared'); }
        },
        sessionStorage: { setItem() {} }, setTimeout: (f) => setTimeout(() => { steps.push('waited'); f(); }, 30),
        mvConfirm: async () => true, mvAlert: async () => { steps.push('told'); }, updateConsentManagementUI() {}
    };
    const names = Object.keys(scope);
    await new Function(...names, `${fn(APP, 'handleRevokeConsent')}\nreturn handleRevokeConsent;`)(...names.map((n) => scope[n]))();
    return steps;
}

test('the account holds the withdrawal before the device\'s copy is cleared', async () => {
    const steps = await withdraw((s) => new Promise((r) => setTimeout(() => { s.push('account'); r('push'); }, 5)));
    assert.deepEqual(steps, ['account', 'cleared', 'told', 'reload']);
});

test('without internet the withdrawal goes on after a short wait', async () => {
    const steps = await withdraw(() => new Promise(() => {}));
    assert.deepEqual(steps.filter((s) => s !== 'waited'), ['cleared', 'told', 'reload']);
});
