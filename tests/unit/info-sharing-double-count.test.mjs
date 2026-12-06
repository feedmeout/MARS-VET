/**
 * One "Mark shared with my team" click counted 2.
 *
 * NOTE ON THE CAUSE: the audit blamed the teammate listener (app.js:4272).
 * That is wrong — the self-echo is already handled correctly
 * (RashomonNarrative.applyRemoteShare records nothing in CASES, and
 * markInfoShared marks the role shared BEFORE publishing, so the echo
 * early-returns). The real double-count is entirely inside markInfoShared:
 *
 *   call 1  app.js       -> trackInfoSharing(role, 'described_it', 'exclusive_<role>', idx)
 *   call 2  app.js -> RashomonNarrative.markPerspectiveShared(role)
 *                        -> trackInfoSharing(role, method, 'narrative_perspective', idx)
 *
 * Both push to infoSharingEvents and both emit cases_info_sharing, inflating
 * summary.totalSharingEvents and the completion tile.
 *
 * ⚠ The worst part is that call 2 is CONDITIONAL — it only fires under
 * `ConditionSystem.isAsymmetric() && RashomonNarrative.isActive()`, i.e. only
 * the AR_ASYMMETRIC arm. The control arm counted 1x. The two study conditions
 * were on DIFFERENT SCALES, not uniformly doubled, so the metric could not be
 * corrected after the fact by halving.
 *
 * The dedupe key is (role, locationIndex), NOT infoId: the two calls pass
 * different infoIds by design, so an infoId-keyed guard would catch nothing.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

function loadCases() {
    const logged = [];
    const ctx = {
        window: {}, document: { addEventListener() {}, dispatchEvent() {} },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o); } },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise,
        setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/js/answer-match.js')}\n${read('ar-app/js/cases-framework.js')}\nthis.__C = window.CASES;`, ctx);
    const C = ctx.__C;
    // Capture the research rows that feed totalSharingEvents downstream.
    C.logResearchEvent = (type, data) => { logged.push({ type, data }); };
    C.emitEvent = () => {};
    C.initializeScenario('hvac-1', ['navigator', 'critic']);
    return { C, logged };
}

const sharingRows = (logged) => logged.filter(r => r.type === 'info_sharing');

test('one click logs ONE sharing event, not two', () => {
    // Exactly the AR_ASYMMETRIC sequence: the direct call, then the one that
    // arrives via RashomonNarrative.markPerspectiveShared.
    const { C, logged } = loadCases();
    C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);
    C.trackInfoSharing('navigator', 'described_it', 'narrative_perspective', 0);

    assert.equal(C.infoSharing.infoSharingEvents.length, 1,
        'one press of Mark shared is one sharing event');
    assert.equal(sharingRows(logged).length, 1,
        'and exactly one cases_info_sharing row reaches the research log');
});

test('the two study arms now count on the SAME scale', () => {
    // The control arm only ever made call 1. Before the fix AR_ASYMMETRIC
    // recorded 2 for the identical student action — so the arms could not be
    // compared, and halving would have been wrong for one of them.
    const control = loadCases();
    control.C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);

    const asymmetric = loadCases();
    asymmetric.C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);
    asymmetric.C.trackInfoSharing('navigator', 'described_it', 'narrative_perspective', 0);

    assert.equal(
        asymmetric.C.infoSharing.infoSharingEvents.length,
        control.C.infoSharing.infoSharingEvents.length,
        'the same student action must produce the same count in both conditions');
});

test('a DIFFERENT role sharing at the same location still counts', () => {
    // Combined roles mean one click can legitimately log several roles. The
    // guard must not collapse them — that would under-count.
    const { C } = loadCases();
    C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);
    C.trackInfoSharing('critic', 'described_it', 'exclusive_critic', 0);
    assert.equal(C.infoSharing.infoSharingEvents.length, 2,
        'two roles sharing is two events');
});

test('the same role sharing at a DIFFERENT location still counts', () => {
    const { C } = loadCases();
    C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);
    C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 1);
    assert.equal(C.infoSharing.infoSharingEvents.length, 2,
        'sharing at a new location is a new event');
});

test('dedupe keys on (role, locationIndex), not infoId', () => {
    // The two calls carry DIFFERENT infoIds, so an infoId-keyed guard would
    // have caught nothing and the bug would have survived the fix.
    const { C } = loadCases();
    C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);
    C.trackInfoSharing('navigator', 'a_different_method', 'narrative_perspective', 0);
    assert.equal(C.infoSharing.infoSharingEvents.length, 1,
        'differing infoId and method must not defeat the guard');
});

test('the role is still credited as having contributed', () => {
    // roleContributions is a fact about the role, not a count. It is set
    // before the dedupe so it can never be lost to it.
    const { C } = loadCases();
    C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);
    C.trackInfoSharing('navigator', 'described_it', 'narrative_perspective', 0);
    assert.equal(C.collaborationMetrics.roleContributions.navigator.infoShared, true);
});

test('interdependence is unchanged — it was always role-unique', () => {
    // getCollaborationSummary counts new Set(events.map(e => e.role)).size, so
    // it never saw the doubling. The fix must not move it either.
    const { C } = loadCases();
    C.trackInfoSharing('navigator', 'described_it', 'exclusive_navigator', 0);
    C.trackInfoSharing('navigator', 'described_it', 'narrative_perspective', 0);
    C.trackInfoSharing('critic', 'described_it', 'exclusive_critic', 0);
    const roles = new Set(C.infoSharing.infoSharingEvents.map(e => e.role)).size;
    assert.equal(roles, 2, 'two distinct roles shared');
});

test('the guard sits in trackInfoSharing, covering every caller', () => {
    // Deduping at one call site would leave the other, and any future caller,
    // free to double-count again.
    const src = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/cases-framework.js');
    const fn = src.slice(src.indexOf('trackInfoSharing(role, method, infoId, locationIndex) {'),
                         src.indexOf('Get role-differentiated AR content'));
    assert.ok(fn.length > 100, 'the extracted function must not be empty');
    assert.match(fn, /e\.role === role && e\.locationIndex === locationIndex/,
        'the guard must key on role + locationIndex');
    assert.ok(!/infoId ===/.test(fn), 'it must not key on infoId');
});
