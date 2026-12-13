/**
 * docs/OPERATIONS.md states exactly which surfaces filter the e2e probe prefix.
 *
 * The test-rig section describes the reserved "E2E " name prefixes of the e2e
 * probes. The only predicate in the code is FirebaseService._isE2eProbe
 * (analytics/firebase-service.js), applied in _visibleDocs on every service read
 * and, via dropE2eProbesForExport, in the hub's Admin export. The hub's other
 * direct `.collection()` reads and teacher-dashboard/dashboard.js carry no E2E
 * guard. A non-admin teacher sees no probes only because those reads are scoped
 * `where('teacherUid','==',uid)` (dashboard.js setupRealtimeListeners, hub.html
 * scopeResearchQuery) and the probes that reach the real project are seeded
 * student-side with no class joined (functional-flows.spec.mjs seeds
 * `marsvet-team` only), so firebase-service.js stamps their session/events with
 * `teacherUid: null` and the scoped query never matches. An admin's reads are
 * unscoped (`if (scope && !scope.isAdmin)`; scopeResearchQuery returns the bare
 * query) and do return the probes, which is why dropE2eProbesForExport exists. The
 * 'fake-teacher-uid' stamps come from in-page Firebase stand-ins only:
 * tests/e2e/fixtures/fake-firebase.js (served in place of firebase-config.js by
 * route interception) and the shipped demo mode's ar-app/js/demo-mode.js, which
 * shares its ancestry; both are localStorage-backed and nothing either writes
 * reaches the project. That is scoping, not filtering, and it does not hold for a
 * probe that lands in a publicly-read collection.
 *
 * So the doc must not claim "every teacher surface" filters. The cases check the
 * doc against the code: the filter it names exists and is applied where it says, and
 * the blanket claim is absent. The reads themselves are unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const OPS = read('docs/OPERATIONS.md');
const SERVICE = read('ar-app/analytics/firebase-service.js');
const HUB = read('ar-app/hub.html');
const DASHBOARD = read('ar-app/teacher-dashboard/dashboard.js');

const rig = () => OPS.slice(OPS.indexOf('## Test rig'), OPS.indexOf('## CI suites'));

test('case 1: the doc names the one filter that exists and where it is applied', () => {
    assert.match(SERVICE, /static _isE2eProbe\(v\)/, 'the predicate still lives on FirebaseService');
    assert.match(SERVICE, /\.filter\(\(d\) => !FirebaseService\._isE2eProbe\(d\.data && d\.data\(\)\)\)/,
        'and _visibleDocs still applies it');
    assert.match(HUB, /function dropE2eProbesForExport\(sessions, events\)/, 'the hub export still drops probes');
    assert.match(rig(), /FirebaseService\._isE2eProbe/, 'OPERATIONS.md must name the predicate');
    assert.match(rig(), /Admin export/, 'and the hub export that reuses it');
});

test('case 2: the blanket "every teacher surface filters" claim is gone, and the scoping reason is stated', () => {
    assert.ok(!/E2E_PREFIX|_isE2eProbe/.test(DASHBOARD), 'dashboard.js has no probe filter — the premise');
    assert.ok(!/which every teacher surface\s+filters out/.test(rig()),
        'OPERATIONS.md must not claim every teacher surface filters the probes');
    assert.match(DASHBOARD, /if \(scope && !scope\.isAdmin\)/, 'dashboard.js still waives the scope for admins — the premise');
    assert.match(HUB, /function scopeResearchQuery\(query\)/, 'and the hub still scopes its research reads the same way');
    assert.match(rig(), /carry no owning `teacherUid`/, 'the doc must say why the scoped reads see none');
    assert.match(rig(), /admin's unscoped\s+reads/, 'and that an admin\'s reads are not scoped');
    assert.match(rig(), /`fixtures\/fake-firebase\.js` stub/, 'and that the fake-teacher-uid stamps never reach the project');
});
