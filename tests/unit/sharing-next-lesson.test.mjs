/**
 * A Recorder marks a clue shared. The next story and a new team each have
 * their own clue to mark, even in the same tab or after a reload.
 *
 * Fails against the unmodified tree: 6 of 7.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadFn, loadMethod, loadUmd, MV_CORE, repoSource } from './source.mjs';

function phone(store = new Map()) {
    const shared = [];
    const window = loadUmd([MV_CORE, 'ar-app/js/role-marker.js', 'ar-app/js/brief-model.js',
        'ar-app/js/briefing-v3.js', 'ar-app/js/cases-framework.js', 'ar-app/js/rashomon-narrative.js'], {
        console: { log() {}, warn() {}, error() {}, debug() {} },
        document: { addEventListener() {}, dispatchEvent() {}, getElementById() {} },
        CustomEvent: class {}, dispatchEvent() {},
        ConditionSystem: { isAsymmetric: () => true },
        localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) },
        LA: { logEvent(type, data) { if (type === 'rashomon_sharing') shared.push(data.team_id); } }
    });
    const app = {
        currentRole: 'recorder', currentLocationIndex: 0, currentLanguage: 'en', casesEnabled: true,
        _isGuestSolo: () => false, _getEffectiveRoles: () => ['recorder'], _getTeamSize: () => 4,
        getCurrentWeek: () => 1, extractRequiredInfoElements: () => ({}), _publishTeamShares() {}
    };
    for (const name of ['_initCasesForScenario', '_rashomonOptions', 'markInfoShared', '_teamShareDocRef']) {
        app[name] = loadMethod(appSource(), name, { window, event: { target: { style: {} } } });
    }
    window.i18nT = (_, fallback) => fallback;
    const cases = [];
    window.CASES.logResearchEvent = type => { if (type === 'info_sharing') cases.push(app.teamId); };
    function open(teamId, id, week = 1) {
        const location = { content: { roleExclusiveInfo: { recorder: { en: 'The fan has stopped.' } } } };
        app.teamId = teamId;
        app._roleClaimWeek = week;
        app.getCurrentWeek = () => week;
        app.currentScenario = { id, week: 1, locations: [location] };
        app._initCasesForScenario(app.currentScenario);
        window.MarsBriefingV3.roleCard(app, location);
        return window.RashomonNarrative.isPerspectiveShared('recorder');
    }
    return { open, share: () => app.markInfoShared(), shared, cases, app, window };
}

test('a different story in the same tab starts with its Share button enabled', () => {
    const p = phone();
    p.open('A', 'one');
    p.share();
    assert.equal(p.open('A', 'two'), false);
    p.share();
    assert.deepEqual(p.shared, ['A', 'A']);
});

test('the teacher moves the Recorder to another team working on the same station', () => {
    const p = phone();
    p.open('A', 'one');
    p.share();
    assert.equal(p.open('B', 'one'), false);
    p.share();
    assert.deepEqual(p.shared, ['A', 'B']);
    assert.deepEqual(p.cases, ['A', 'B']);
});

test('after a reload the old team’s local record cannot suppress the new team’s share', () => {
    const store = new Map();
    const a = phone(store);
    a.open('A', 'one');
    a.share();
    const b = phone(store);
    b.open('B', 'one');
    b.share();
    assert.deepEqual(b.shared, ['B']);
});

test('returning to the same team and story keeps the mark and counts one share', () => {
    const p = phone();
    p.open('A', 'one');
    p.share();
    assert.equal(p.open('A', 'one'), true);
    p.share();
    assert.deepEqual(p.shared, ['A']);
    assert.deepEqual(p.cases, ['A']);
});

test('a different week of the same story also starts fresh in a tab that stays open', () => {
    const p = phone();
    p.open('A', 'one');
    p.share();
    assert.equal(p.open('A', 'one', 2), false);
    p.share();
    assert.deepEqual(p.shared, ['A', 'A']);
    assert.deepEqual(p.cases, ['A', 'A']);
});

function shareIds(week) {
    const { app, open, window } = phone();
    open('A', 'one', week);
    let scene;
    const db = { collection: () => ({ doc: id => ({ id, onSnapshot() { scene = id; } }) }) };
    app._getDb = () => db;
    const station = app._teamShareDocRef().id;
    const controller = repoSource('ar-app/js/pages/scene-viewer/controller.js');
    loadFn(controller, 'armTeamShareSync', {
        window, shareTeamId: app.teamId, currentScenario: app.currentScenario, currentLocation: 0,
        teamShareUnsub: null, firebase: { apps: [{}], firestore: () => db }
    })();
    return { station, scene };
}

test('the station and scene follow the same add-only record and leave last week’s roles there', () => {
    const first = shareIds(1);
    const next = shareIds(2);
    assert.deepEqual(first, { station: 'A__one__loc0', scene: 'A__one__loc0' });
    assert.notEqual(next.station, first.station);
    assert.equal(next.station, next.scene);
    assert.equal(next.station.split('__').length, 3);
});

test('changing the class week while the student still holds this week’s role keeps this week’s record', () => {
    const { app, open } = phone();
    open('A', 'one');
    app.getCurrentWeek = () => 2;
    assert.equal(app._rashomonOptions().sessionNumber, 1);
});
