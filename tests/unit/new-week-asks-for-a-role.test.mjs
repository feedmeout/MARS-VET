/**
 * A lesson of a new week opens on a role of that week, and a lesson that runs
 * keeps its roles when the teacher moves the class to the next week.
 *
 * Roles change every week. A phone still signed in from the week before and
 * opened with the lesson already running was let in on last week's role, and
 * the role was taken away a moment later, with the station open: everyone was
 * in the lesson with no role, so the whole team could write and send the
 * report, and no role was recorded for the week.
 *
 * And a teacher who moved the class on before the bell took the role from every
 * student who came back from the AR view, or loaded the page again, in the
 * lesson that still ran.
 *
 * Fails against the unmodified tree: 3 of 4. The fifth, the training lesson
 * (week 0), fails without its own fix: 0 was read as "no week", so the class's
 * move to Week 1 closed the running training lesson on every phone that came
 * back from the AR view.
 * The sixth fails without its own fix as well: a phone that had been offline
 * learned the week only after the lesson had opened, kept last week's role and
 * the lesson, and could be the team's second Recorder until its next page load.
 *
 * And a phone that was away when the teacher ended the lesson kept the lesson's
 * clock. The class moved on to week 2 before that clock ran out, and Team Setup
 * stayed on week 1: in the emulator a Recorder of week 1 picked the Critic there,
 * and week 1's record then named them as the Critic and nobody as the Recorder.
 * The last two cases; the first of them fails without that fix.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const wait = () => new Promise((r) => setTimeout(r, 5));

/** A phone whose student was last week's Recorder, in a class now in `week`. */
function phone({ week = 2, confirmed = true, claimed = 1, store = new Map() } = {}) {
    const calls = [];
    let screen = 'waiting-room-screen';
    const sel = { value: 'recorder' };
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
    };
    const document = {
        getElementById: (id) => (id === 'role-select' ? sel
            : { classList: { contains: () => screen === id } }),
    };
    const window = {};
    const db = { collection: () => ({
        doc: (id) => ({ id, onSnapshot: () => () => {} }),
        where: () => ({ get: async () => [] }),
    }) };
    const app = {
        teamId: 'T001', studentId: 'S001', currentRole: 'recorder', _roleClaimWeek: claimed,
        _classWeekConfirmed: confirmed, currentScenario: null,
        getCurrentWeek: () => week, _getDb: () => db, _roleWeekSettled: () => true,
        _weekHighwaterKey: () => 'hw', _claimRole: async () => { calls.push('claim'); },
        showScreen: (id) => { screen = id; },
        showRoleRequiredPrompt: () => calls.push('asked'),
        // What the lesson opens on: the station, or the question for a role.
        _dropIntoLiveScenario(live) {
            if (!this.currentRole) { this.showRoleRequiredPrompt(); return; }
            this.currentScenario = { id: live.scenarioId };
            screen = 'ar-screen';
        },
    };
    for (const name of ['refreshClassWeek', '_ensureAuth']) app[name] = async () => {};
    for (const name of ['_teardownRoleCoord', '_applyRoleAvailability', 'updateStartButton', '_flushDraftAutosave',
        '_endPhaseLog', '_teardownLiveSession', '_clearLiveSessionEnded', '_endHandedIn', '_clearStationClock']) app[name] = () => {};
    for (const name of ['_onLiveSessionSnapshot', '_cacheActiveSession', '_initRoleCoordination', '_roleWeek', '_lessonWeek',
        '_liveCacheStillActive', '_cachedLessonOver', '_onLinkedLessonEnded', '_runDeferredRoleRekey', '_roleCoordDocId', '_lessonOnScreen', '_leaveLesson']) {
        try { app[name] = loadMethod(APP, name, { window, document, localStorage }); } catch (e) { /* not in the unmodified tree */ }
    }
    const lesson = (sessionId, own) => app._onLiveSessionSnapshot([{ data: () => ({
        sessionId, ...(own === undefined ? {} : { week: own }), state: 'active', scenarioId: 'hvac-refrigeration-02', liveStartTimeMs: Date.now() - 60000, durationMs: 2700000,
    }) }]);
    return { app, calls, store, lesson, screen: () => screen, setWeek: (w) => { week = w; } };
}

test('last week\'s role does not open this week\'s lesson: the student is asked for one', () => {
    const p = phone();
    p.lesson('s2');
    assert.deepEqual(p.calls, ['asked']);
    assert.equal(p.app.currentRole, '');
    assert.notEqual(p.screen(), 'ar-screen');
});

test('a lesson that opened before the class\'s week was known closes for the role to be chosen', async () => {
    const p = phone({ confirmed: false });
    p.lesson('s2');
    assert.equal(p.screen(), 'ar-screen');
    p.app._classWeekConfirmed = true;      // the class record is here
    await p.app._initRoleCoordination();
    assert.equal(p.screen(), 'landing-screen');
    assert.deepEqual(p.calls, ['asked']);
    assert.equal(p.app._inLiveScenario, false, 'so that Start opens the lesson again');
});

test('a role of this week opens the lesson as before', async () => {
    const p = phone({ claimed: 2 });
    p.lesson('s2');
    await p.app._initRoleCoordination();
    assert.equal(p.screen(), 'ar-screen');
    assert.equal(p.app.currentRole, 'recorder');
    assert.deepEqual(p.calls, []);
});

test('the class moved on before the bell: a page opened again in the lesson keeps the role, and drops it for the next', async () => {
    const before = phone({ week: 1 });
    before.lesson('s1');
    before.setWeek(2);
    before.lesson('s1');                   // the lesson's record changes: a pause, say
    const p = phone({ week: 2, store: before.store });
    await p.app._initRoleCoordination();
    await wait();
    assert.equal(p.app.currentRole, 'recorder');
    assert.equal(p.app._roleCoordRef.id, 'T001_w1', 'it follows the record its teammates hold');
    p.lesson('s1');
    assert.equal(p.screen(), 'ar-screen');
    p.lesson('s2');
    await wait();
    assert.deepEqual(p.calls, ['asked']);
    assert.equal(p.app._roleCoordRef.id, 'T001_w2');
});

test('the training lesson keeps its roles too when the class moves to Week 1 before the bell', async () => {
    const before = phone({ week: 0, claimed: 0 });
    before.lesson('s0');
    before.setWeek(1);
    before.lesson('s0');                   // the lesson's record changes: a pause, say
    const p = phone({ week: 1, claimed: 0, store: before.store });
    p.lesson('s0');                        // back from the AR view
    await p.app._initRoleCoordination();
    await wait();
    assert.equal(p.app.currentRole, 'recorder');
    assert.equal(p.screen(), 'ar-screen');
    assert.equal(p.app._roleCoordRef.id, 'T001_w0');
    assert.deepEqual(p.calls, []);
});

/** Opened without a connection: Week 1 in the device's copy, and the lesson's record comes before the class's. */
async function offlinePhone() {
    const p = phone({ confirmed: false });
    let week = 1;
    const store = new Map(p.store);
    const window = { TeamManager: { getTeamById: () => ({ classId: 'C01', createdBy: 't' }) } };
    const scope = { window, document: { getElementById: () => null },
        localStorage: { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k),
            setItem: (k, v) => { store.set(k, v); if (k === 'marsvet-current-week') week = Number(v); } } };
    for (const n of ['_applyClassWeek', '_roleWeekSettled', '_waitForRoleWeek']) p.app[n] = loadMethod(APP, n, scope);
    Object.assign(p.app, { getCurrentWeek: () => week, _applyClassTrack() {}, _applyClassSettings() {} });
    p.record = (w, fromCache) => p.app._applyClassWeek([{ specId: 'C01', name: 'A', week: w }], { fromCache });
    p.app.refreshClassWeek = async () => { if (!p.app._classWeekConfirmed) p.record(1, true); };
    await p.app._initRoleCoordination();
    assert.equal(p.app._roleCoordWaiting, true);
    return p;
}

test('the class record that reaches a phone in the lesson, back from a time offline, closes it too', async () => {
    const p = await offlinePhone();
    p.lesson('s2');
    assert.equal(p.screen(), 'ar-screen');
    p.record(2, false);
    await wait();
    assert.equal(p.screen(), 'landing-screen');
    assert.deepEqual(p.calls, ['asked']);
    assert.equal(p.app.currentRole, '');
});

test('a role the student picked while the class was out of reach stays, and is claimed after the lesson', async () => {
    const p = await offlinePhone();
    p.app._pendingRoleClaim = 'recorder';
    p.lesson('s2');
    p.record(2, false);
    await wait();
    assert.equal(p.screen(), 'ar-screen');
    assert.equal(p.app.currentRole, 'recorder');
    assert.equal(p.app._pendingRoleClaim, 'recorder', 'the pick still waits for its claim');
    assert.equal(p.app._deferredRoleRekey, true);
});

test('a role put back from the running lesson\'s record is a role of that week, not of the next', async () => {
    const before = phone({ week: 1 });
    before.lesson('s1');
    // The class is on Week 2 already, and the page comes back with no role: the
    // picker had emptied it (a team down to two), and the record still holds it.
    const p = phone({ week: 2, store: before.store });
    Object.assign(p.app, { currentRole: '', _roleClaimWeek: null, _syncMemberRole() {} });
    p.lesson('s1');
    await p.app._initRoleCoordination();
    assert.equal(p.app._roleCoordRef.id, 'T001_w1');
    p.app._roleClaims = { recorder: 'S001' };
    loadMethod(APP, '_restoreOwnRoleClaim', { document: { getElementById: () => null } }).call(p.app);
    assert.equal(p.app.currentRole, 'recorder');
    p.store.delete('marsvet-live-cache');  // the bell
    p.app._inLiveScenario = false;
    p.calls.length = 0;
    p.lesson('s2');
    assert.deepEqual(p.calls, ['asked']);
    assert.equal(p.app.currentRole, '');
});

test('without a connection, Start opens the lesson again on its own role after the class has moved on', async () => {
    const start = async (claimed) => {
        const before = phone({ week: 1 });
        before.lesson('s1');
        const p = phone({ week: 2, confirmed: false, claimed, store: before.store });   // the page, loaded again
        const said = [];
        Object.assign(p.app, { _roleToast: (m) => said.push(m), _roleWeekSettled: () => false });
        for (const n of ['_finalizeRoleClaim', '_waitForRoleWeek']) p.app[n] = loadMethod(APP, n, { window: { i18nT: (k) => k } });
        return [await p.app._finalizeRoleClaim(), said.length];
    };
    assert.deepEqual(await start(1), [true, 0]);
    assert.deepEqual(await start(0), [false, 1], 'a role of another week still waits for the class');
});

test('a student who joins after the class has moved on takes a role of the running lesson\'s week', async () => {
    const p = phone({ week: 2, claimed: 2 });      // the class's week, and a role of it
    p.lesson('s1', 1);
    assert.deepEqual(p.calls, ['asked']);
    await p.app._initRoleCoordination();
    assert.equal(p.app._roleCoordRef.id, 'T001_w1', 'the record the team is in');
});

test('a lesson that reaches a phone before the class\'s new week says the week itself', async () => {
    const p = phone({ week: 1, claimed: 1 });
    p.lesson('s2', 2);
    assert.deepEqual(p.calls, ['asked']);
    await p.app._initRoleCoordination();
    assert.equal(p.app._roleCoordRef.id, 'T001_w2');
    const training = phone({ week: 1, claimed: 1 });
    training.lesson('s0', 0);
    assert.equal(training.app._roleWeek(), 0);
});

test('the teacher ended the lesson with the phone away and moved the class on: the role is asked for in the new week\'s record', async () => {
    const before = phone({ week: 1 });
    before.lesson('s1');                   // the clock of s1 is kept, and the phone is put away
    const p = phone({ week: 2, store: before.store });
    await p.app._initRoleCoordination();
    assert.equal(p.app._roleCoordRef.id, 'T001_w1', 'as far as the phone knows, the lesson still runs');
    p.app._onLinkedLessonEnded?.('s1');    // its record is here: ended
    await wait();
    assert.equal(p.app._roleCoordRef.id, 'T001_w2', 'a role picked now would replace the one played in week 1');
    assert.equal(p.app.currentRole, '', 'last week\'s role is not this week\'s');
    assert.ok(!p.calls.includes('claim'));
});

test('the end of a lesson leaves the role alone in the lesson itself, and after it in the same week', async () => {
    const inLesson = phone({ week: 1 });
    inLesson.lesson('s1');
    await inLesson.app._initRoleCoordination();
    inLesson.setWeek(2);
    inLesson.app._onLinkedLessonEnded?.('s1');
    await wait();
    assert.equal(inLesson.app._roleCoordRef.id, 'T001_w1', 'the report still goes out on the lesson\'s role');
    assert.equal(inLesson.app.currentRole, 'recorder');
    const later = phone({ week: 1, store: inLesson.store });
    await later.app._initRoleCoordination();
    later.app._onLinkedLessonEnded?.('s1');
    await wait();
    assert.equal(later.app.currentRole, 'recorder');
    assert.equal(later.app._roleCoordRef.id, 'T001_w1');
});

/**
 * A phone in the lesson `s1` of Week 1, with its pause and its end. The pause drops the note of the running lesson,
 * and with it went the lesson's week: a class moved on in the pause took the role from every phone. Unlock then asked
 * the whole class for a role, and an End in the pause handed the reports in with no Recorder. (Old code: 3 of 3 fail.)
 */
function inLesson({ says = 1, store } = {}) {
    const p = phone({ week: 1, store });
    const { app } = p;
    let week = store ? 2 : 1;
    let shown = null;
    const began = Date.now() - 60000;
    const localStorage = { getItem: (k) => p.store.get(k) ?? null, removeItem: (k) => p.store.delete(k), setItem: (k, v) => {
        p.store.set(k, String(v)); if (k === 'marsvet-current-week') week = Number(v); } };
    const document = { getElementById: (id) => (id === 'session-expired-modal' ? shown && { getAttribute: () => shown }
        : { value: '', classList: { contains: () => p.screen() === id } }) };
    p.handedInAs = [];
    const window = {
        TeamManager: { getTeamById: () => ({ classId: 'C01', createdBy: 't' }) },
        SessionTimer: { warnings: {}, stop() {}, clearExpirationModal() { shown = null; },
            showExpirationModal: (o) => { shown = o.midLesson ? 'paused' : 'ended'; }, handleExpiration: () => p.handedInAs.push(app.currentRole) },
    };
    const scope = { window, document, localStorage, MV_LIVE_ENDED_KEY: 'marsvet-live-session-ended', setInterval: () => 0, clearInterval() {} };
    for (const n of ['_onLiveSessionSnapshot', '_lockOutLiveSession', '_isPausedLock', '_recordLiveSessionEnded', '_endedByItsClock',
        '_captureAtLessonEnd', '_runDeferredRoleRekey', '_applyClassWeek', '_cacheActiveSession', '_initRoleCoordination', '_lessonWeek',
        '_liveCacheStillActive', '_clearLiveSessionEnded', '_cachedLessonOver', '_restoredLockIsPause', '_liveSessionEnded', '_liveWindowSpent',
        '_localSessionEnded', '_readActiveScenario', '_rearmLiveFollowAfterNavigation']) {
        app[n] = loadMethod(APP, n, { ...scope, MV_LIVE_ENDED_MAX_AGE_MS: 6 * 60 * 60 * 1000 });
    }
    Object.assign(app, { getCurrentWeek: () => week, _liveClassId: 'C01', _isDemoMode: () => false, _courseComplete: () => false, _lessonEndMissed: () => null,
        _isSessionActive: () => false, _whenScenarioHere: (id, go) => go(), _subscribeLiveSession() { this._liveSessionUnsub = () => {}; },
        _applyClassTrack() {}, _applyClassSettings() {}, _renderWaitingRoom() {} });
    p.atStation = () => p.store.set('marsvet-active-scenario', JSON.stringify({ scenarioId: 'hvac-refrigeration-02', locationIndex: 1 }));
    p.record = (state, more) => app._onLiveSessionSnapshot([{ data: () => ({ sessionId: 's1', ...(says === null ? {} : { week: says }), state,
        scenarioId: 'hvac-refrigeration-02', liveStartTimeMs: began, durationMs: 2700000, ...more }) }]);
    p.pause = () => p.record('locked', { lockedAt: new Date().toISOString() });
    p.classMovesOn = async () => { app._applyClassWeek([{ specId: 'C01', week: 2 }], {}); await wait(); };
    return p;
}

test('a class moved on in the pause keeps the lesson\'s roles for Unlock', async () => {
    for (const says of [1, null]) {        // null: a hub page from before a lesson said its week
        for (const movedFirst of [false, true]) {
            const p = inLesson({ says });
            await p.app._initRoleCoordination();
            p.record('active');
            if (movedFirst) await p.classMovesOn();
            p.pause();
            await wait();
            if (!movedFirst) await p.classMovesOn();
            assert.equal(p.app.currentRole, 'recorder');
            p.record('active');            // Unlock
            await wait();
            assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id, p.screen()], ['recorder', 'T001_w1', 'ar-screen']);
            assert.ok(!p.calls.includes('asked'));
        }
    }
});

test('an End in that pause hands in as the Recorder, and the new week\'s roles come after it', async () => {
    const p = inLesson();
    await p.app._initRoleCoordination();
    p.record('active');
    p.pause();
    await p.classMovesOn();
    p.record('ended', { endTime: new Date().toISOString() });
    assert.deepEqual(p.handedInAs, ['recorder']);
    await wait();
    assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], ['', 'T001_w2']);
});

test('a page loaded again in that pause keeps the role too, but not for another lesson', async () => {
    const before = inLesson();
    await before.app._initRoleCoordination();
    before.record('active');
    before.pause();
    const p = inLesson({ store: before.store });
    await p.app._initRoleCoordination();
    assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], ['recorder', 'T001_w1']);
    p.record('active');                    // Unlock
    await wait();
    assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id, p.screen()], ['recorder', 'T001_w1', 'ar-screen']);
    p.record('active', { sessionId: 's2', week: 2 });
    await wait();
    assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], ['', 'T001_w2']);
    assert.ok(p.calls.includes('asked'));
});

test('an End in the pause that comes by the lesson\'s own record first still hands in as the Recorder', async () => {
    // js/session-lock.js follows the same record on its own listener, and either may be the first to hear of the End.
    const p = inLesson();
    await p.app._initRoleCoordination();
    p.record('active');
    p.pause();
    await p.classMovesOn();
    p.atStation();                         // which is what puts the paused screen over a page loaded again (_restoreSessionEndedLock)
    p.app._lessonOnScreen = () => false;   // the page was loaded again in the pause: Team Setup, under the paused screen
    p.app._onLinkedLessonEnded('s1');
    await wait();
    assert.equal(p.app.currentRole, 'recorder');
    p.record('ended', { endTime: new Date().toISOString() });
    assert.deepEqual(p.handedInAs, ['recorder']);
    await wait();
    assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], ['', 'T001_w2']);
});

test('a phone back from the AR view at the End hands in as the Recorder, whichever listener hears of it first', async () => {
    // The class was moved on before the bell. The AR page sends the student back to the app at the End, and the app
    // follows the class again only once the team's record has answered: the lesson's own record is often here before.
    for (const ownRecordFirst of [true, false]) {
        const before = inLesson();
        before.atStation();
        await before.app._initRoleCoordination();
        before.record('active');
        await before.classMovesOn();
        const p = inLesson({ store: before.store });
        const own = () => p.app._onLinkedLessonEnded('s1');
        if (ownRecordFirst) own();
        await p.app._initRoleCoordination();
        assert.equal(p.app.currentRole, 'recorder');
        p.app._rearmLiveFollowAfterNavigation();
        p.record('ended', { endTime: new Date().toISOString() });
        if (!ownRecordFirst) own();
        assert.deepEqual(p.handedInAs, ['recorder']);
        await wait();
        assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], ['', 'T001_w2']);
    }
});

test('a phone that left the lesson for Team Setup hears of the End, although its station is kept', async () => {
    // Its role changed in another window, or it went back from the waiting room to change it. The page follows the
    // class again only with Start, so the lesson's own record is the only word of the End until then.
    const where = { where: () => where, onSnapshot: () => () => {} };
    for (const leave of ['_leaveLesson', '_leaveWaitingToChangeRole']) {
        for (const startAgain of [false, true]) {
            const p = inLesson();
            for (const n of ['_leaveWaitingToChangeRole', '_subscribeLiveSession']) p.app[n] = loadMethod(APP, n, {});
            Object.assign(p.app, { _isSandboxTeam: () => false, _liveSessionOwner: () => 't', _renderWaitingDiag() {} });
            p.atStation();
            await p.app._initRoleCoordination();
            p.record('active');
            await p.classMovesOn();
            p.app[leave]();
            if (startAgain) await p.app._subscribeLiveSession('C01', { collection: () => where });
            p.app._onLinkedLessonEnded('s1');
            await wait();
            assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], startAgain ? ['recorder', 'T001_w1'] : ['', 'T001_w2'],
                leave + (startAgain ? ', Start pressed again' : ''));
        }
    }
});

test('a page loaded again in the pause with no station open goes on with the new week at the End', async () => {
    const before = inLesson();
    await before.app._initRoleCoordination();
    before.record('active');
    before.pause();
    const p = inLesson({ store: before.store });
    await p.app._initRoleCoordination();
    assert.equal(p.app._roleCoordRef.id, 'T001_w1', 'the pause may still end in an Unlock');
    p.app._onLinkedLessonEnded('s1');      // the only word of the End: nothing on such a page follows the class
    await wait();
    assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], ['', 'T001_w2']);
});

test('the word of the End that comes while the old week\'s record is still being read is not lost', async () => {
    const before = phone({ week: 1 });
    before.lesson('s1');
    const p = phone({ week: 2, store: before.store });
    const db = p.app._getDb();
    let answer;
    const slow = new Promise((go) => { answer = go; });
    p.app._getDb = () => ({ collection: () => ({ ...db.collection(), where: () => ({ get: () => slow }) }) });
    p.app._initRoleCoordination();
    await wait();
    assert.equal(p.app._roleCoordRef.id, 'T001_w1');
    p.app._onLinkedLessonEnded('s1');
    answer([]);
    await wait();
    assert.deepEqual([p.app.currentRole, p.app._roleCoordRef.id], ['', 'T001_w2']);
});
