/**
 * LA Dashboard — Clear Data admin gate.
 *
 * The Clear Data button clears the dashboard's copy on the device (the
 * event stream is append-only, so it deletes nothing in the database); it
 * stays hidden for regular teachers and reveals itself for admins.
 * Admin is the teachers-doc isAdmin flag (an admin grants it; the hub stamps
 * it onto the designated admin's own doc). The page no longer recognises the
 * designated admin by a copy of their address, so an account carrying some
 * address but no flag stays hidden.
 *
 * Uses the fake-Firebase fixture: auth delivers an activated, NON-admin
 * teacher (teacher@test.local), and the Firestore store lives in
 * localStorage '__fakefs', so each path can be exercised deterministically.
 */

import { test, expect } from '../fixtures.mjs';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FAKE_FIREBASE = readFileSync(resolve(here, 'fixtures', 'fake-firebase.js'), 'utf8');

async function installFakeFirebase(context) {
    await context.route('**/firebase-config.js', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: FAKE_FIREBASE,
    }));
    await context.route('https://www.gstatic.com/firebasejs/**', (route) => route.fulfill({
        contentType: 'application/javascript',
        body: '/* stubbed by clear-data-gate.spec */',
    }));
}

test('Clear Data stays hidden for regular teachers and reveals for the isAdmin doc flag', async ({ context, page }) => {
    await installFakeFirebase(context);
    await page.goto('/analytics/teacher-dashboard.html', { waitUntil: 'load' });

    const btn = page.locator('#clear-data-btn');

    // 1. Regular activated teacher (no isAdmin, non-admin email) → hidden.
    await page.evaluate(() => window.gateClearDataButton());
    await expect(btn).toBeHidden();

    // 2. teachers-doc isAdmin flag → visible.
    await page.evaluate((uid) => {
        const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
        store.teachers = store.teachers || {};
        store.teachers[uid] = Object.assign({}, store.teachers[uid], { activated: true, isAdmin: true });
        localStorage.setItem('__fakefs', JSON.stringify(store));
        return window.gateClearDataButton();
    }, 'fake-teacher-uid');
    await expect(btn).toBeVisible();

    // 3. No isAdmin flag and no earlier admin sign-in on this device: hidden,
    //    whatever address the account carries. (Step 2 persisted
    //    marsvet-admin, the fast path for a confirmed admin, so clear it.)
    await page.evaluate(() => {
        const store = JSON.parse(localStorage.getItem('__fakefs') || '{}');
        if (store.teachers) delete store.teachers['fake-teacher-uid'].isAdmin;
        localStorage.setItem('__fakefs', JSON.stringify(store));
        localStorage.removeItem('marsvet-admin');
        document.getElementById('clear-data-btn').style.display = 'none';
        firebase.auth().currentUser.email = 'founder@example.org';
        firebase.auth().currentUser.emailVerified = true;
        return window.gateClearDataButton();
    });
    await expect(btn).toBeHidden();
});
