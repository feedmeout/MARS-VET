/**
 * A new account on a phone whose owner deleted their data starts clean.
 *
 * "Delete my data" cleared the phone and reloaded it. The student was still
 * signed in and on their team, so their pseudonym and the team's report came
 * back. The sweep had taken the mark that names the phone's owner, though, so
 * the next account to sign in there counted as nobody's successor and nothing
 * was cleared: once the erasure had removed the old account, a student who
 * registered again went on under the erased pseudonym, with the old report on
 * the phone. The mark stays now, and the new account clears the phone.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { appSource, loadMethod, readSource, REPO } from './source.mjs';

const CONFIG = readSource(resolve(REPO, 'ar-app/firebase-config.js'), 'utf8');

function storage(seed) {
    const map = new Map(Object.entries(seed));
    const s = {};
    for (const [name, value] of Object.entries({
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); s[k] = String(v); },
        removeItem: (k) => { map.delete(k); delete s[k]; },
        key: (i) => [...map.keys()][i] ?? null
    })) Object.defineProperty(s, name, { value });
    Object.defineProperty(s, 'length', { get: () => map.size });
    Object.assign(s, seed);
    return s;
}

/** The phone after "Delete my data" and the reload, still on the team. */
async function phoneAfterDeletion() {
    const localStorage = storage({
        'marsvet-owner-uid': 'uid-old', 'marsvet-participant-id': 'S001',
        'marsvet-responses': '{"hvac":"old report"}'
    });
    const revoke = loadMethod(appSource(), 'revokeConsent', {
        localStorage, sessionStorage: { clear() {} },
        window: { DataErasure: { fileRequest: async () => ({ requestId: 'r1' }) } }
    });
    assert.equal(await revoke.call({
        GUEST_MODE_KEY: 'marsvet_guest_mode', STORAGE_KEY: 'marsvet_research_consent',
        getStoredConsent: () => null, _dropOwnEntriesFromSharedQueues: () => null
    }, true), true);
    assert.equal(localStorage.getItem('marsvet-participant-id'), null, 'the sweep took the pseudonym');
    // The reload reads the team again.
    localStorage.setItem('marsvet-student-id', 'S001');
    localStorage.setItem('marsvet-participant-id', 'S001');
    localStorage.setItem('marsvet-responses-T001', '{"hvac":"old report"}');
    localStorage.setItem('marsvet_pseudonymised_ids', '{"students":{"S001":"S001"},"reservedStudentId":"S001"}');
    const window = {};
    vm.runInNewContext(CONFIG, {
        window, localStorage, console, location: { hostname: 'example.test' },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: { write() {}, addEventListener() {}, readyState: 'complete' }, setTimeout
    });
    return { localStorage, claim: window.MARSVET_claimDeviceFor };
}

test('another account clears the pseudonym, the report and the withdrawal', async () => {
    const { localStorage, claim } = await phoneAfterDeletion();
    assert.equal(claim({ uid: 'uid-new', isAnonymous: false }), true);
    for (const k of ['marsvet-student-id', 'marsvet-participant-id', 'marsvet-responses-T001',
        'marsvet_guest_mode', 'marsvet_research_consent']) assert.equal(localStorage.getItem(k), null, k);
    assert.equal(JSON.parse(localStorage.getItem('marsvet_pseudonymised_ids')).reservedStudentId, undefined);
});

test('the same account keeps its place in the team and its withdrawal', async () => {
    const { localStorage, claim } = await phoneAfterDeletion();
    assert.equal(claim({ uid: 'uid-old', isAnonymous: false }), false);
    assert.equal(localStorage.getItem('marsvet-student-id'), 'S001');
    assert.equal(localStorage.getItem('marsvet_guest_mode'), 'true');
});
