/**
 * The scenario list that a student comes back to after the lesson's time is up
 * still follows the class.
 *
 * Back from the AR view or the leaderboard, to a story already finished or by
 * the AR view's "Scenario" button, the page opens the list and goes on
 * following the lesson. With the lesson's time up there was nothing to go on
 * with, and nothing else was followed: the lesson did not close on the phone,
 * and the teacher's next Start did not reach it until the page was loaded again.
 *
 * Fails against the unmodified tree: 2 of 3.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const MIN = 60000;

/** The page opened again, `over` minutes after the end of its lesson (45 minutes long). */
async function back({ view = null, over, role = 'recorder' }) {
    const did = [];
    let screen = 'landing-screen', tell = null;
    const start = Date.now() - (45 + over) * MIN, durationMs = 45 * MIN;
    const store = new Map(Object.entries({
        'marsvet-live-cache': JSON.stringify({ classId: 'C01', sessionId: 's1', liveStartTimeMs: start, durationMs, endMs: start + durationMs }),
        'marsvet-completed-scenarios': JSON.stringify(['one']),
    }));
    const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const query = { where: () => query, onSnapshot: (cb) => { tell = cb; return () => {}; } };
    const noop = () => {};
    const app = {
        teamId: 'T001', currentRole: role, teamVerified: true, _pendingView: view,
        pendingScenario: view ? null : { resume: 'ar', scenarioId: 'one', locationIndex: 2 },
        _isDemoMode: () => false, _isGuestSolo: () => false, _isSandboxTeam: () => false, _isSessionActive: () => false,
        _isPausedLock: () => false, _courseComplete: () => false, _readActiveScenario: () => null,
        _getDb: () => ({ collection: () => query }), _getTeamClassId: () => 'C01', _liveSessionOwner: () => 't', _ensureAuth: async () => {},
        _teardownLiveSession() { this._liveSessionUnsub = null; }, showScreen: (id) => { screen = id; },
        _lockOutLiveSession: () => did.push('closed'), _dropIntoLiveScenario: () => did.push('opened'),
        _renderWaitingRoom: noop, _renderWaitingDiag: noop, _clearActiveScenario: noop, _cacheActiveSession: noop,
        _flushDraftPublish: noop, _endPhaseLog: noop, _clearStationClock: noop,
    };
    const scope = { localStorage, sessionStorage: { getItem: () => null, removeItem: noop }, document: { getElementById: () => null }, window: {},
        MV_LIVE_ENDED_KEY: 'marsvet-live-session-ended', MV_END_OWED_KEY: 'marsvet-end-owed', MV_LIVE_ENDED_MAX_AGE_MS: 360 * MIN,
        setInterval: () => 0, clearInterval: noop };
    for (const n of ['maybeResumeARScene', '_rearmLiveFollowAfterNavigation', '_followClassAfterLockout', '_subscribeLiveSession', '_liveWindowSpent',
        '_lessonEndMissed', '_liveSessionEnded', '_liveCacheStillActive', '_mayRunScenario', '_onLiveSessionSnapshot']) app[n] = loadMethod(APP, n, scope);
    app.maybeResumeARScene();
    await new Promise((r) => setTimeout(r, 5));
    const hears = (sessionId, state, liveStartTimeMs) => tell && tell([{ id: sessionId, data: () => ({ sessionId, classId: 'C01', state, liveStartTimeMs, durationMs }) }]);
    return { did, screen: () => screen, follows: () => !!tell, old: () => hears('s1', 'locked', start),
        next: () => { app._inLiveScenario = false; hears('s2', 'active', Date.now() - 1000); } };
}

for (const [name, view] of [['back to a finished story', null], ['by the "Scenario" button of the AR view', 'scenarios']]) {
    test(`${name}, after the lesson's time: the lesson closes, and the next one opens`, async () => {
        const page = await back({ view, over: 5 });
        assert.equal(page.screen(), 'scenario-screen');
        assert.equal(page.follows(), true);
        page.old();
        assert.deepEqual(page.did, ['closed']);
        page.next();
        assert.deepEqual(page.did, ['closed', 'opened']);
    });
}

test('in a lesson that still runs the list goes on following it, as before', async () => {
    const page = await back({ over: -5 });
    assert.equal(page.screen(), 'scenario-screen');
    assert.equal(page.follows(), true);
    page.next();
    assert.deepEqual(page.did, ['opened']);
});
