/**
 * The hub does not show another account's classes to a teacher who has none.
 *
 * The page draws the classes kept in the browser before it knows who is signed
 * in. When they belong to another account (a shared computer, or an account
 * made again after the data was cleared) the hub dropped them from the
 * browser and left them on the screen, unless the new account had a list of
 * its own to draw. Pressing one opened a class that does not exist, ready for
 * teams.
 *
 * Fails against the unmodified tree: 1 of 2 (the second holds either way).
 * Passes with the fix: 2 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hubSource } from './source.mjs';

const HUB = hubSource();

// The real ownership check of the sign-in, with a page that shows `drawn`.
function signIn(uid, classes, owner) {
    const start = HUB.indexOf("const CLASSES_OWNER_KEY = 'marsvet-classes-owner-uid';");
    const end = HUB.indexOf('const localEmpty = localClasses.length === 0;', start);
    assert.ok(start !== -1 && end > start);
    const store = new Map([['marsvet-classes', JSON.stringify(classes)], ['marsvet-classes-owner-uid', owner]]);
    const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const names = () => JSON.parse(localStorage.getItem('marsvet-classes') || '[]').map((c) => c.name);
    let drawn = names();
    // eslint-disable-next-line no-new-func
    new Function('localStorage', 'user', 'console', 'mcRenderClassList', 'mcRenderSettingsSubtab', HUB.slice(start, end))(
        localStorage, { uid }, { warn() {} }, () => { drawn = names(); }, () => {});
    return drawn;
}

test('the classes of another account leave the screen', () => {
    assert.deepEqual(signIn('teacher-B', [{ name: 'Class 5A', ownerUid: 'teacher-A' }], 'teacher-A'), []);
});

test('the teacher\'s own classes stay', () => {
    assert.deepEqual(signIn('teacher-A', [{ name: 'Class 5A', ownerUid: 'teacher-A' }], 'teacher-A'), ['Class 5A']);
});
