/**
 * "Delete my data" leaves the page in the student's language.
 *
 * The sweep of the device took the chosen language with the student's data. A
 * student who read the question in Greek got the answer, Team Setup and the
 * tour in English, and lost the text size they had set. Both belong to the
 * device, and the sweep that runs when another student signs in keeps them.
 *
 * Fails against the unmodified tree: 1 of 1.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

test('the language and the text size stay; the student\'s own data goes', async () => {
    const localStorage = {
        marsvet_language: 'el', 'marsvet-font-scale': '1.15',
        'marsvet-participant-id': 'S001', 'marsvet-team': '{}', 'mvet:tapped:x': '1', la_session: '{}'
    };
    for (const [name, fn] of Object.entries({
        getItem: (k) => (Object.hasOwn(localStorage, k) ? localStorage[k] : null),
        setItem: (k, v) => { localStorage[k] = String(v); },
        removeItem: (k) => { delete localStorage[k]; }
    })) Object.defineProperty(localStorage, name, { value: fn });
    const revoke = loadMethod(appSource(), 'revokeConsent', {
        localStorage, sessionStorage: { clear() {} },
        window: { DataErasure: { fileRequest: async () => ({ requestId: 'r1' }) } }
    });
    const done = await revoke.call({
        GUEST_MODE_KEY: 'marsvet_guest_mode', STORAGE_KEY: 'marsvet_consent',
        getStoredConsent: () => null, _dropOwnEntriesFromSharedQueues: () => null
    }, true);
    assert.equal(done, true);
    assert.deepEqual(Object.keys(localStorage).sort(),
        ['marsvet-font-scale', 'marsvet_consent', 'marsvet_guest_mode', 'marsvet_language']);
    assert.equal(localStorage.marsvet_language, 'el');
});
