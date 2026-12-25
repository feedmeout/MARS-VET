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
 * Fails against the unmodified tree: 4 of 4. The last test, for the Information
 * setting of a class with no arm, was added on 25 Dec 2026 and fails without
 * that change: the AR view showed everybody's pieces at once, and the card on
 * the station beside it stayed "Only you can see your card".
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

test('a class with no arm: a change of "Information" reaches the open station too', () => {
    const kept = new Map();
    const localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
    const window = {
        ConditionSystem: { getCondition: () => null },
        TeamManager: { getTeamById: () => ({ id: 'T001', classId: 'C01', createdBy: 'teacher-1' }) },
        // The predicate's answer for a seat of one role: ARHotspots.isVisibleTo, run in visibility-predicate.test.mjs.
        ARHotspots: { isVisibleTo: (item, seat, visibility) => visibility === 'CLASS_SHARED' || seat.includes(item.roleVisibility[0]) }
    };
    let drawn = 0, ticks = 0;
    const app = {
        teamId: 'T001', teamName: 'Team A', currentRole: 'critic', currentScenario: {}, _briefingShared: false,
        _lessonOnScreen: () => true, _applyClassTrack() {},
        showRoleActions() { drawn++; ticks = 0; this._briefingShared = this._sharedInformation(null); },
        _applyRemoteTeamShares() { ticks++; }
    };
    for (const m of ['_applyClassWeek', '_applyClassSettings', '_sharedInformation', '_visibilityCondition', '_redrawForArm']) {
        app[m] = loadMethod(APP, m, { window, localStorage, console });
    }
    const arrives = (infoMode) => { app._applyClassWeek([{ name: 'Class A', specId: 'C01', ownerUid: 'teacher-1', infoMode }]); return drawn; };
    assert.equal(arrives('role'), 0, 'nothing has changed');
    assert.equal(arrives('shared'), 1);
    assert.equal(app._briefingShared, true);
    assert.equal(arrives('shared'), 1, 'the class saved again for another reason');
    assert.equal(arrives('role'), 2);
    // A page opened under shared information has stopped asking for the team's shares by now: a piece told
    // already said "Mark shared with my team" again.
    assert.equal(ticks, 1);
});
