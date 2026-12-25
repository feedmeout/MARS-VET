/**
 * A change of the class's arm reaches the station that is open.
 *
 * The teacher changed the arm in a running lesson, and the hub said that the
 * students see the change as soon as their devices sync. A phone at a station
 * took the new arm for its records and went on showing the old page: "Only you
 * see your card", in a class that now shares everything, until the next
 * station. The same after the AR view, where the page is drawn a moment before
 * the team's arm is read.
 *
 * Fails against the unmodified tree: 4 of 4.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod, method } from './source.mjs';

const APP = appSource();

/** How often the station is drawn again on the way from one arm to another. */
function redraws({ drawn, now, scenario = {}, inLesson = true }) {
    let times = 0;
    const shared = (arm) => arm === 'AR_SYMMETRIC';
    loadMethod(APP, '_redrawForArm', { window: { ConditionSystem: { getCondition: () => now } } }).call({
        currentScenario: scenario, _briefingShared: shared(drawn), _sharedInformation: shared,
        _lessonOnScreen: () => inLesson, showRoleActions: () => { times++; }
    });
    return times;
}

test('the open station is drawn again when the new arm shares it differently', () => {
    assert.equal(redraws({ drawn: null, now: 'AR_SYMMETRIC' }), 1);
    assert.equal(redraws({ drawn: 'AR_SYMMETRIC', now: 'AR_ASYMMETRIC' }), 1);
});

test('the arm set again, or one that shows the same page, draws nothing', () => {
    assert.equal(redraws({ drawn: 'AR_SYMMETRIC', now: 'AR_SYMMETRIC' }), 0);
    assert.equal(redraws({ drawn: null, now: 'AR_ASYMMETRIC' }), 0);
});

test('outside a lesson nothing is drawn', () => {
    assert.equal(redraws({ drawn: null, now: 'AR_SYMMETRIC', scenario: null }), 0);
    assert.equal(redraws({ drawn: null, now: 'AR_SYMMETRIC', inLesson: false }), 0);
});

test('the change of arm asks for it, and the page remembers how it was drawn', () => {
    const at = APP.indexOf("window.addEventListener('condition-changed', () => {");
    assert.match(APP.slice(at, at + 260), /_routeToPaperLanding\(\);\s+else this\._redrawForArm\(\);/);
    assert.match(method(APP, 'showRoleActions'), /this\._briefingShared = isSymmetricCondition;/);
});
