/**
 * A change of the class's arm reaches a phone that is in the AR view.
 *
 * The teacher corrected the arm in a running lesson, and the hub said that the
 * students see the change as soon as their devices sync. A phone at a station
 * followed, but one in the AR view kept the clues of the old arm, also after
 * the page was loaded again, until the student went back to the station. Only
 * a change to a paper arm was looked at there. The phone now returns to the
 * station, which takes the new arm.
 *
 * Fails against the unmodified tree: 1 of 3.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { repoSource } from './source.mjs';

const PAGE = repoSource('ar-app/js/pages/scene-viewer/controller.js');

function scene() {
    const store = new Map([
        ['marsvet-team', JSON.stringify({ teamId: 'T001' })],
        ['marsvet-condition', JSON.stringify({ condition: 'AR_SYMMETRIC' })],
        ['marsvet-live-cache', JSON.stringify({ sessionId: 's1', endMs: Date.now() + 60000 })]
    ]);
    const went = [];
    let update;
    const team = { onSnapshot(next) { update = next; return () => {}; } };
    const start = PAGE.indexOf('(function paperArmAuthoritativeCheck()');
    vm.runInNewContext(PAGE.slice(start, PAGE.indexOf('\n        })();', start)) + '\n})();', {
        window: { IS_FIREBASE_CONFIGURED: true, location: { replace: (url) => went.push(url) } },
        localStorage: { getItem: (k) => store.get(k), setItem: (k, v) => store.set(k, v) },
        firebase: {
            auth: () => ({ onAuthStateChanged: (cb) => cb({ uid: 'student', emailVerified: true }) }),
            firestore: () => ({ collection: () => ({ doc: () => team }) })
        },
        MV: { fb: { ensure() {} }, json: { parseStored: (key) => JSON.parse(store.get(key) || 'null') } },
        URLSearchParams, scenarioId: 'hvac-refrigeration-01', currentLocation: 1, currentLang: 'el', currentRole: 'recorder',
        leaveViewer: (url) => went.push(url)
    });
    return {
        went,
        arm: (condition) => update({ exists: true, data: () => ({ condition }) }),
        gone: () => update({ exists: false, data: () => undefined })
    };
}

test('another AR arm takes the phone back to the station it was at', () => {
    const s = scene();
    s.arm('AR_ASYMMETRIC');
    s.arm('AR_SYMMETRIC');
    assert.deepEqual(s.went, ['index.html?resume=ar&scenario=hvac-refrigeration-01&location=1&lang=el&role=recorder']);
});

test('an arm that only differs from the stored one never shuts the scene', () => {
    const s = scene();
    s.arm('AR_ASYMMETRIC');
    s.arm('AR_ASYMMETRIC');
    s.arm(null);
    assert.deepEqual(s.went, []);
});

// A lesson started before the class had an arm: the phone in the AR view kept
// the clues of a class without one, its events filed under the role-divided
// arm. Fails against the unmodified tree: 1 of 1.
test('the first arm of a team that had none takes the phone back too', () => {
    const s = scene();
    s.arm(undefined);
    assert.deepEqual(s.went, []);
    s.arm('AR_SYMMETRIC');
    assert.equal(s.went.length, 1);
    assert.match(s.went[0], /^index\.html\?resume=ar&/);
    // The record that the phone's copy does not hold yet is no team without an arm.
    const t = scene();
    t.gone();
    t.arm('AR_SYMMETRIC');
    assert.deepEqual(t.went, []);
});

test('a paper arm still opens the paper page', () => {
    const s = scene();
    s.arm('AR_ASYMMETRIC');
    s.arm('PAPER_ASYMMETRIC');
    assert.deepEqual(s.went, ['student-progress.html?tab=research&paper=1']);
});
