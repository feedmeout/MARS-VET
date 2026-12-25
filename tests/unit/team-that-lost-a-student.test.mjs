/**
 * A team that has lost a student for good reads all four pieces of the story.
 *
 * The teacher forms a team of four and later takes a student off it. The role
 * list then offers three places, the Navigator's "together with the Narrator
 * role", and the role history credits both. The student's card, the clues in
 * the scene and "Mark shared" counted the four the team was formed with, so
 * the student got the Navigator's piece alone and nobody could reach the
 * Narrator's. The teacher's live page showed the Narrator's place as empty,
 * and in every lesson a card said that the team was not complete.
 *
 * The size now follows the teacher's list (js/team-size.js, seats). A teammate
 * who is on the list and away still counts, and where the roles were given out
 * in the bigger team everybody keeps the piece they had.
 *
 * Found 25 Dec 2026. Fails against the unmodified tree: 7 of 7.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, repoSource, loadFn, loadMethod, loadUmd } from './source.mjs';

const APP = appSource();
const DASH = repoSource('ar-app/teacher-dashboard/dashboard.js');
const QUEUE = repoSource('ar-app/teacher-dashboard/attention-queue.js');
const norm = (x) => JSON.parse(JSON.stringify(x));
const PEOPLE = ['S1', 'S2', 'S3', 'S4'];

/** A page with the two size modules over a stored team; `stored` can be read and written. */
function page(team) {
    const store = { 'marsvet-team': JSON.stringify(team) };
    const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem() {} };
    const ctx = loadUmd(['ar-app/js/team-size.js', 'ar-app/js/team-composition.js'], {
        localStorage, document: { readyState: 'complete', addEventListener() {}, dispatchEvent() {} } });
    return { ctx, localStorage, stored: () => JSON.parse(store['marsvet-team']) };
}

/** A team formed as `declared`, with `listed` students on the teacher's list, all of them joined. */
const team = (declared, listed, over = {}) => ({ teamId: 'T1', teamMaxSize: declared, teamRosterSize: listed,
    teamMembers: PEOPLE.slice(0, listed ?? declared).map((id) => ({ id })), ...over });

const CASES = [
    // declared, on the list, the week's roles, places
    [4, 3, { navigator: 'S1', recorder: 'S2', critic: 'S3' }, 3, 'one student left for good'],
    [4, 3, {}, 3, 'before anyone has a role'],
    [4, 2, { narrator: 'S1', recorder: 'S2' }, 2, 'two students left for good'],
    [3, 2, { navigator: 'S1', recorder: 'S2' }, 2, 'a team of three that lost one'],
    [4, 4, { navigator: 'S1' }, 4, 'nobody left'],
    [3, 4, { navigator: 'S1' }, 3, 'one more on the list, who has not joined'],
    [4, 3, { navigator: 'S1', narrator: 'S2', critic: 'S3' }, 4, 'the Recorder left after the roles were given out'],
    [3, 2, { recorder: 'S1', critic: 'S2' }, 3, 'the Navigator left after the roles were given out'],
    [3, 2, { navigator: 'S1', critic: 'S2' }, 3, 'the Recorder left a team of three: the report stays shut for the Critic'],
    [4, 1, { navigator: 'S1' }, 4, 'a student alone'],
];

test('the places follow the teacher\'s list, and the declared size where the roles are older', () => {
    for (const [declared, listed, claims, want, what] of CASES) {
        assert.equal(page(team(declared, listed)).ctx.TeamSize.seats('T1', claims), want, what);
    }
    assert.equal(page(team(4, null, { teamMembers: [{ id: 'S1' }] })).ctx.TeamSize.seats('T1', { navigator: 'S1' }), 4,
        'no list from the teacher: the declared size');
});

test('a teammate who is on the list and away keeps the piece', () => {
    const p = page(team(4, 4, { teamMembers: [{ id: 'S1' }, { id: 'S2' }, { id: 'S3' }] }));
    assert.equal(p.ctx.TeamSize.seats('T1', { navigator: 'S1', recorder: 'S2', critic: 'S3' }), 4);
});

/** The app on the phone of S1, who holds `role`. */
function phone(p, role, claims) {
    const scope = { window: p.ctx, localStorage: p.localStorage };
    const app = { teamId: 'T1', currentRole: role, _roleClaimsLoaded: true, _roleClaims: claims, drawn: 0,
        currentScenario: {}, _lessonOnScreen: () => true, showRoleActions() { app.drawn++; app._briefingRoles = app._getEffectiveRoles().join(); } };
    for (const m of ['_getEffectiveRoles', '_teamSeats', '_noteTeamSeats']) app[m] = loadMethod(APP, m, scope);
    return app;
}

test('the card and "Mark shared" hold both roles of the place', () => {
    const p = page(team(4, 3));
    assert.deepEqual(norm(phone(p, 'navigator', { navigator: 'S1', recorder: 'S2', critic: 'S3' })._getEffectiveRoles()),
        ['navigator', 'narrator']);
    assert.deepEqual(norm(phone(p, 'recorder', { navigator: 'S1', recorder: 'S2', critic: 'S3' })._getEffectiveRoles()), ['recorder']);
});

test('a station that is open is drawn again when a student leaves the team, once', () => {
    const p = page(team(4, 4));
    const claims = { navigator: 'S1', narrator: 'S4', recorder: 'S2', critic: 'S3' };
    const app = phone(p, 'navigator', claims);
    app.showRoleActions();
    app._noteTeamSeats();
    assert.equal(app.drawn, 1, 'nothing changed');
    p.localStorage.setItem('marsvet-team', JSON.stringify(team(4, 3)));
    delete claims.narrator;
    app._noteTeamSeats();
    app._noteTeamSeats();
    assert.equal(app.drawn, 2);
    assert.equal(app._briefingRoles, 'navigator,narrator');
    assert.equal(p.stored().teamSeats, 3, 'kept for the scene page');
});

// Fails against the unmodified tree: the Narrator's tile read "Told with a paired role".
test('the pieces under the scene: a share does not tick the piece that a teammate holds', () => {
    const covered = (claims, by, listed = 3) => {
        const p = page(team(4, listed));
        let pieces = null;
        const window = Object.assign(p.ctx, {
            MarsBriefingV3: { renderStrip: (_app, _location, x) => { pieces = x; }, clearStrip() {} },
            ConditionSystem: { getCondition: () => 'AR_ASYMMETRIC', shouldShowTimelineAssembly: () => true },
            RashomonNarrative: { isActive: () => true, assemblePerspectives: () => ({ timeline: [{ role: by }] }) },
            MARSVET_BriefModel: { order: () => ['navigator', 'narrator', 'recorder', 'critic'] },
        });
        const app = { teamId: 'T1', currentRole: by, currentLocationIndex: 0, currentScenario: { locations: [{}] },
            _sharedInformation: () => false, _rosterMembers: () => PEOPLE.slice(0, listed), _roleClaimsLoaded: !!claims, _roleClaims: claims };
        for (const m of ['renderTimelineAssembly', '_getEffectiveRoles', '_teamSeats']) app[m] = loadMethod(APP, m, { window, localStorage: p.localStorage });
        app.renderTimelineAssembly();
        return norm(pieces.covered);
    };
    // The Recorder left after the roles were given out: Navigator and Narrator are two students.
    assert.deepEqual(covered({ navigator: 'S1', narrator: 'S2', critic: 'S3' }, 'navigator'), []);
    assert.deepEqual(covered({ navigator: 'S1', narrator: 'S2', critic: 'S3' }, 'narrator'), []);
    // One student on both roles, and before the week's roles are read: as before.
    assert.deepEqual(covered({ navigator: 'S1', recorder: 'S2', critic: 'S3' }, 'navigator'), ['narrator']);
    assert.deepEqual(covered({ navigator: 'S1', narrator: 'S1', recorder: 'S2', critic: 'S3' }, 'navigator'), ['narrator']);
    assert.deepEqual(covered(null, 'navigator'), ['narrator']);
});

test('the scene page and the decisions read the size the app has stored', () => {
    const p = page(team(4, 3, { teamSeats: 3 }));
    const seatRolesFor = loadFn(repoSource('ar-app/js/pages/scene-viewer/controller.js'), 'seatRolesFor', { window: p.ctx });
    assert.deepEqual(norm(seatRolesFor('navigator')), ['navigator', 'narrator']);
    const size = loadMethod(repoSource('ar-app/js/decision-system.js'), '_teamSizeForRoles', { window: p.ctx, localStorage: p.localStorage });
    assert.equal(size.call({ teamId: 'T1' }), 3);
    assert.equal(size.call({ teamId: 'T2' }), 4, 'another team\'s answer is not taken');
});

test('the live page lights the same roles as the students\' cards', () => {
    const D = { _teamSizeForGroup: loadMethod(DASH, '_teamSizeForGroup') };
    const places = loadMethod(DASH, '_seatSizeForGroup');
    for (const [declared, listed, claims, want, what] of CASES) {
        const members = PEOPLE.slice(0, listed).map((id) => ({ id, role: Object.keys(claims).find((r) => claims[r] === id) || null }));
        assert.equal(places.call(D, { teamData: { maxSize: declared, roster: PEOPLE.slice(0, listed), members } }), want, what);
    }
    assert.equal(places.call(D, { teamData: { maxSize: 4, members: [{ id: 'S1' }] } }), 4);
    assert.equal(places.call(D, {}), 4);
});

test('"Needs attention" counts who is missing from the teacher\'s list', () => {
    const now = Date.parse('2027-01-12T09:30:00Z');
    const session = { state: 'active', startTime: '2027-01-12T09:00:00Z' };
    const scope = { SESSION_START_GRACE_MIN: 8, IDLE_MIN: 10, NEVER_STARTED_MIN: 15, sessionIsOpen: () => true, sessionIsLive: () => true,
        teamsAtWork: (s, t) => t, isPaperArmTeam: () => false, timeRanOut: () => false, caches: { recentEvents: [] },
        window: {}, hasFinished: () => false, isTeamKey: () => false };
    const cards = (name, t) => loadFn(QUEUE, name, scope)(session, [t], now).length;
    const lostOne = { id: 'T1', code: 'A', name: 'Nova', isConfigured: true, maxSize: 4, roster: PEOPLE.slice(0, 3), members: PEOPLE.slice(0, 3) };
    assert.equal(cards('evalNotJoined', lostOne), 0, 'a team of three that is all here is complete');
    assert.equal(cards('evalTeamStuck', lostOne), 1, 'and it is reported when it has done nothing');
    const oneAway = { ...lostOne, roster: PEOPLE };
    assert.equal(cards('evalNotJoined', oneAway), 1, 'a student on the list who has not joined');
    assert.equal(cards('evalTeamStuck', oneAway), 0);
    assert.equal(cards('evalNotJoined', { ...lostOne, roster: [] }), 1, 'a team without a list: the declared size');
});
