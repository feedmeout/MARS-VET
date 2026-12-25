/**
 * Analytics asks once whether the teacher is an administrator.
 *
 * The "Clear Data" button shows for an administrator only, and the page looked
 * for the answer in the teacher's record at every return to the window: one
 * read of the day's 50,000 each time. In the hub the page sits in a frame, so
 * every click into it from the page around it was such a return. The record's
 * answer now holds for as long as the page is open: a read that failed is asked
 * again, and so is another account.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, loadFn } from './source.mjs';

const PAGE = readSource(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ar-app/js/pages/analytics-dashboard/controller.js'), 'utf8');

/** The page's own function over a database that counts what it is asked. */
function page() {
    const p = { uid: 't1', admins: [], reads: 0, online: true, stored: {}, button: { style: { display: 'none' } } };
    const firebase = {
        auth: () => ({ currentUser: p.uid && { uid: p.uid } }),
        firestore: () => ({ collection: () => ({ doc: (uid) => ({ get: async () => {
            p.reads++;
            if (!p.online) throw new Error('unavailable');
            return { exists: true, data: () => ({ isAdmin: p.admins.includes(uid) }) };
        } }) }) }),
    };
    p.focus = loadFn(PAGE, 'gateClearDataButton', {
        firebase, _adminAnswered: null, setTimeout() {}, console: { warn() {} },
        document: { getElementById: () => p.button },
        localStorage: { getItem: (k) => p.stored[k] ?? null, setItem: (k, v) => { p.stored[k] = v; } },
    });
    return p;
}

test('twenty returns to the window cost one read', async () => {
    const p = page();
    for (let i = 0; i < 20; i++) await p.focus();
    assert.equal(p.reads, 1);
    assert.equal(p.button.style.display, 'none');
});

test('a failed read, another account and an administrator are still asked about', async () => {
    const p = page();
    p.uid = null;
    await p.focus();
    assert.equal(p.reads, 0, 'nobody is signed in yet');
    p.uid = 't1';
    p.online = false;
    await p.focus();
    p.online = true;
    await p.focus();
    assert.equal(p.reads, 2, 'no answer is no answer');
    p.uid = 't2';
    p.admins = ['t2'];
    await p.focus();
    assert.equal(p.reads, 3);
    assert.equal(p.button.style.display, '');
    assert.equal(p.stored['marsvet-admin'], '1');
});
