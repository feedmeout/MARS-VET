/**
 * A Recorder on the Decide page can lose team membership. The scene
 * follows the same roster read as the station until the student leaves.
 * The team refusing the read takes the student back to the app.
 * Fails against the unmodified tree: 1 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const page = repoSource('ar-app/js/pages/scene-viewer/controller.js');
function viewer(live = true) {
    const store = new Map([['marsvet-team', JSON.stringify({ teamId: 'T001' })]]);
    if (live) store.set('marsvet-live-cache', JSON.stringify({ sessionId: 's1', endMs: Date.now() + 60000 }));
    const localStorage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) };
    const paths = [];
    const user = { uid: 'student', emailVerified: true, email: 'student@example.test' };
    const window = { IS_FIREBASE_CONFIGURED: true, location: { replace: url => paths.push(url) } };
    let update, refused;
    const team = {
        get: () => Promise.resolve({ exists: true, data: () => ({ condition: 'AR_ASYMMETRIC' }) }),
        onSnapshot(next, error) { update = next; refused = error; return () => {}; }
    };
    const firebase = {
        auth: () => ({ onAuthStateChanged: cb => cb(user) }),
        firestore: () => ({ collection: () => ({ doc: () => team }) })
    };
    const start = page.indexOf('(function paperArmAuthoritativeCheck()');
    const check = page.slice(start, page.indexOf('\n        })();', start)) + '\n})();';
    const MV = { fb: { ensure() {} }, json: { parseStored: key => JSON.parse(store.get(key) || 'null') } };
    vm.runInNewContext(check, { window, localStorage, firebase, MV });
    return { window, paths, update, refused };
}

test('removal while Confirm is open closes the scene for work', () => {
    const v = viewer();
    assert.ok(v.update);
    v.update({ exists: true, data: () => ({ condition: 'AR_ASYMMETRIC' }) });
    assert.equal(v.paths.length, 0);
    v.refused({ code: 'permission-denied' });
    assert.equal(v.window.MARSVET_SESSION_OVER, true);
    assert.deepEqual(v.paths, ['index.html']);
});

test('a temporary outage leaves the scene available', () => {
    const v = viewer();
    v.refused?.({ code: 'unavailable' });
    assert.equal(v.paths.length, 0);
});

test('practice without a live class needs no team listener', () => {
    assert.equal(viewer(false).update, undefined);
});
