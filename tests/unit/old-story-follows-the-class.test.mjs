/**
 * A page back from the AR view with no lesson of its own to go on with follows
 * the class for its next Start.
 *
 * Last week's story, or the training that a student plays before the teacher's
 * Start, came back from the AR view and followed nothing: the lesson that began
 * did not reach the phone until its own 45 minutes were over. The same where
 * the phone did not know its class yet, as the team's record came later.
 *
 * Fails against the unmodified tree: 4 of 5.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const MIN = 60000;
const settle = () => new Promise((r) => setTimeout(r, 5));

/** The page opened again from the AR view, with last week's story in its address. */
async function back({ classKnown = true, view = null, done = [], review = false } = {}) {
    const did = [];
    let screen = 'landing-screen', tell = null, teamDoc = null, asked = 0;
    const store = new Map(Object.entries({ 'marsvet-completed-scenarios': JSON.stringify(done) }));
    const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const query = { where: () => query, onSnapshot: (cb) => { asked++; tell = cb; return () => {}; } };
    const teams = classKnown ? [{ id: 'T001', name: 'Phoenix', classId: 'C01', createdBy: 't' }] : [];
    const TeamManager = {
        getStoredData: () => ({ teams: JSON.parse(JSON.stringify(teams)) }),
        setStoredData: (d) => teams.splice(0, teams.length, ...d.teams),
        getTeamById: (id) => teams.find((t) => t.id === id) || null,
    };
    const window = { TeamManager };
    const firebase = {
        auth: () => ({ currentUser: { email: 'a@b.c' } }),
        firestore: () => ({ collection: () => ({ doc: () => ({ onSnapshot: (cb) => { teamDoc = cb; return () => {}; } }) }) }),
    };
    const noop = () => {};
    const app = {
        teamId: 'T001', currentRole: 'recorder', teamVerified: true, _pendingView: view, _revisionMode: review,
        pendingScenario: view ? null : { resume: 'ar', scenarioId: 'old', locationIndex: 1 },
        _isDemoMode: () => false, _isGuestSolo: () => false, _isSandboxTeam: () => false, _isSessionActive: () => false,
        _isPausedLock: () => false, _courseComplete: () => false, _readActiveScenario: () => null,
        _getDb: () => ({ collection: () => query }), _liveSessionOwner: () => 't', _ensureAuth: async () => {},
        _teardownLiveSession() { this._liveSessionUnsub = null; }, showScreen: (id) => { screen = id; },
        _whenScenarioHere: (id, open) => open(), loadScenarioById: () => { screen = 'ar-screen'; },
        _dropIntoLiveScenario: (live) => did.push('opened ' + live.scenarioId), _lockOutLiveSession: () => did.push('closed'),
        _renderWaitingRoom: noop, _renderWaitingDiag: noop, _clearActiveScenario: noop, _cacheActiveSession: noop,
        _flushDraftPublish: noop, _endPhaseLog: noop, _clearStationClock: noop, _membershipGone: () => false,
        _refreshTeamMirrorFromDoc: noop, _refreshTeamMembersCount: noop, _reconcileMemberRole: noop, _onTeamMembershipLost: () => did.push('lost'),
    };
    const scope = { localStorage, sessionStorage: { getItem: () => null, removeItem: noop }, document: { getElementById: () => null }, window, TeamManager, firebase,
        MV_LIVE_ENDED_KEY: 'marsvet-live-session-ended', MV_END_OWED_KEY: 'marsvet-end-owed', MV_LIVE_ENDED_MAX_AGE_MS: 360 * MIN,
        setInterval: () => 0, clearInterval: noop, URLSearchParams };
    for (const n of ['maybeResumeARScene', '_enterResumedScene', '_rearmLiveFollowAfterNavigation', '_followClassAfterLockout', '_followForTheNextStart',
        '_keepTeamForTheClass', '_subscribeLiveSession', '_liveWindowSpent', '_lessonEndMissed', '_liveSessionEnded', '_liveCacheStillActive', '_mayRunScenario',
        '_onLiveSessionSnapshot', '_getTeamClassId', '_initConditionWatch']) {
        try { app[n] = loadMethod(APP, n, scope); } catch (e) { /* not in the old code */ }
    }
    app._initConditionWatch();
    app.maybeResumeARScene();
    await settle();
    const hears = (...docs) => tell && tell(docs.map((d) => ({ id: d.sessionId, data: () => ({ classId: 'C01', durationMs: 45 * MIN, ...d }) })));
    return { app, did, screen: () => screen, asked: () => asked, hears,
        start: () => hears({ sessionId: 's2', scenarioId: 'new', state: 'active', liveStartTimeMs: Date.now() - 1000 }),
        team: async (more = {}) => { teamDoc({ exists: true, data: () => ({ id: 'T001', name: 'Phoenix', classId: 'C01', createdBy: 't', ...more }) }); await settle(); } };
}

test('last week\'s story stays open while no lesson runs, and the class\'s Start takes over', async () => {
    const page = await back();
    assert.equal(page.asked(), 1);
    page.hears();
    page.hears({ sessionId: 's1', scenarioId: 'old', state: 'ended', liveStartTimeMs: Date.now() - 7 * 24 * 60 * MIN });
    assert.equal(page.screen(), 'ar-screen', 'no waiting room over the story');
    page.start();
    assert.deepEqual(page.did, ['opened new']);
});

test('the class is not known yet: the team\'s record brings it, once', async () => {
    const page = await back({ classKnown: false });
    assert.equal(page.asked(), 0);
    await page.team();
    await page.team({ maxSize: 4 });
    assert.equal(page.asked(), 1);
    assert.equal(page.screen(), 'ar-screen');
    page.start();
    assert.deepEqual(page.did, ['opened new']);
});

for (const [name, given] of [['a finished story', { done: ['old'] }], ['the "Scenario" button', { view: 'scenarios' }]]) {
    test(`back by ${name}: the list follows the class too`, async () => {
        const page = await back(given);
        page.hears();
        assert.equal(page.screen(), 'scenario-screen');
        page.start();
        assert.deepEqual(page.did, ['opened new']);
    });
}

test('a look back after the course follows nothing, as before', async () => {
    assert.equal((await back({ review: true })).asked(), 0);
});
