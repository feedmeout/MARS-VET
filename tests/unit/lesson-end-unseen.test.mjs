/**
 * The lesson's time runs out where the app does not see it: in the AR view, on
 * a phone that had closed the app, or in a teacher's pause that nobody ended.
 *
 * The end hands in the report that the Recorder had written and not sent, on
 * every device that follows the lesson at that moment. The AR page only put up
 * its overlay, and the app, opened from there, no longer knew that it had been
 * in the lesson; a phone that had closed the app did not either; and a paused
 * lesson's record is not written again when its time is up. Those reports
 * stayed on the phones, and the teacher saw nothing of them.
 *
 * Now the AR page goes back to the app by itself, as it does when the teacher
 * ends the lesson; the app reads the missed end off the live cache, which only
 * a lock takes away; and a pause is over with the lesson's time. A page opened
 * long after the lesson logs the report that it hands in, and nothing else.
 *
 * Nor does it matter when the app is opened. A page closed while the end was
 * still asking the server has it to do when the app is next opened, and an AR
 * page loaded again after the time goes back to the app as well; a teacher's
 * own story, which comes a moment after the class's record, is waited for; and
 * a page left on Team Setup sees by itself that the time is up.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, loadUmd, methodBody, repoSource } from './source.mjs';

const APP = appSource();
const TIMER = repoSource('ar-app/js/session-timer.js');
const OWED = 'marsvet-end-owed';
assert.ok(APP.includes(`const MV_END_OWED_KEY = '${OWED}';`));

const MIN = 60 * 1000;
const START = Date.parse('2026-12-21T08:00:00Z');
const LENGTH = 45 * MIN;
const ENDS = START + LENGTH;
const lesson = (state, more) => ({ sessionId: 'lesson-1', classId: 'C01', state, liveStartTimeMs: START, durationMs: LENGTH, ...more });
const locked = (at) => lesson('locked', { lockedAt: new Date(at).toISOString() });
const CACHE = { sessionId: 'lesson-1', classId: 'C01', liveStartTimeMs: START, durationMs: LENGTH, endMs: ENDS };

const storage = (entries) => {
    const store = new Map(Object.entries(entries).map(([k, v]) => [k, JSON.stringify(v)]));
    return { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
};

// ── The AR page ────────────────────────────────────────────────────────────

/** scene-viewer.html's guard, opened at a given moment. */
function arPage(at, windows) {
    const page = { at, went: [], overlays: 0 };
    const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
    let check = null;
    loadUmd('ar-app/js/ar-session-guard.js', {
        Date: { now: () => page.at },
        localStorage: storage(windows),
        location: { search: '?scenario=hvac-01', replace: (to) => page.went.push(to) },
        URLSearchParams,
        document: { body: { appendChild: () => { page.overlays++; } }, createElement: el },
        setInterval: (fn) => { check = fn; return 1; },
        clearInterval: () => { check = null; },
    });
    page.until = (t) => { page.at = t; if (check) check(); return page; };
    return page;
}

test('the time runs out in the AR view: the phone goes back to the app, once', () => {
    const page = arPage(START + 30 * MIN, { 'marsvet-live-cache': CACHE }).until(ENDS - 1000);
    assert.deepEqual([page.went, page.overlays], [[], 0], 'the lesson runs');
    page.until(ENDS + 2000).until(ENDS + 7000);
    assert.deepEqual([page.went, page.overlays], [['index.html'], 1]);
});

test('so does an AR page loaded again after the time, as long as the app has not closed the lesson', () => {
    const again = arPage(ENDS + MIN, { 'marsvet-live-cache': CACHE });
    assert.deepEqual([again.went, again.overlays], [['index.html'], 1]);
});

test('an AR page of a lesson the app has closed, of one hours ago, or on the device\'s own window, stays under its overlay', () => {
    const closed = arPage(ENDS + MIN, { 'marsvet-live-session-ended': { sessionId: 'lesson-1', endedAt: ENDS } });
    assert.deepEqual([closed.went, closed.overlays], [[], 1]);
    const after = arPage(ENDS + 121 * MIN, { 'marsvet-live-cache': CACHE });
    assert.deepEqual([after.went, after.overlays], [[], 1]);
    const alone = arPage(START, { 'marsvet-local-session-window': { startTime: START, durationMs: LENGTH } }).until(ENDS + 1000);
    assert.deepEqual([alone.went, alone.overlays], [[], 1]);
});

// ── The app ────────────────────────────────────────────────────────────────

/** A device that follows its class, on a clock of the test's. `did` is what it did with the lesson; `owed`, an end it was still handing in for; `story`, the teacher's own story its page waits for. */
function device({ at, cache = null, card = null, demo = false, owed = null, story = null }) {
    const d = { at, did: [], card, following: true };
    const watches = new Map();
    const scope = {
        Date: { now: () => d.at, parse: Date.parse },
        localStorage: storage({ ...(cache && { 'marsvet-live-cache': cache }), ...(owed && { [OWED]: owed }) }),
        MV_END_OWED_KEY: OWED,
        document: { getElementById: () => d.card && { getAttribute: () => d.card } },
        window: { SessionTimer: d.timer = {
            warnings: {}, stop() {}, handleExpiration() {},
            showExpirationModal: (o) => { d.card = o.midLesson ? 'paused' : 'ended'; },
            clearExpirationModal: () => { d.card = null; },
        } },
        setInterval: (fn, ms) => { assert.ok(ms <= 5000); watches.set(watches.size + 1, fn); return watches.size; },
        clearInterval: (id) => watches.delete(id),
        console: { log() {}, warn() {} },
    };
    const app = {
        _inLiveScenario: false, _liveSession: null, _liveSessionUnsub: () => {},
        _isDemoMode: () => demo, _isSessionActive: () => false, _courseComplete: () => false,
        _recordLiveSessionEnded() {}, _runDeferredRoleRekey() {}, _endPhaseLog() {}, _cacheActiveSession() {}, showScreen() {},
        _captureAtLessonEnd: (reason, doc) => { d.card = 'ended'; d.did.push('hands in ' + doc.sessionId + (reason ? ', ' + reason : '')); },
        _renderWaitingRoom: (state) => d.did.push('waits: ' + state),
        _dropIntoLiveScenario: () => d.did.push('goes on'),
        _readActiveScenario: () => story && { scenarioId: story },
        _whenScenarioHere: (id, go) => { d.did.push('waits for ' + id); d.storyIsHere = go; },
        _subscribeLiveSession: () => {}, _getDb: () => ({}),
    };
    for (const m of ['_onLiveSessionSnapshot', '_lockOutLiveSession', '_lessonEndMissed', '_endHandedIn', '_liveWindowSpent', '_isPausedLock', '_endedByItsClock', '_rearmLiveFollowAfterNavigation']) {
        app[m] = loadMethod(APP, m, scope);
    }
    d.app = app;
    d.kept = (key) => JSON.parse(scope.localStorage.getItem(key) || 'null');
    d.record = (doc) => { app._onLiveSessionSnapshot({ forEach: (fn) => fn({ id: doc.sessionId, data: () => ({ ...doc }) }) }); return d.did; };
    d.until = (t) => { d.at = t; for (const fn of [...watches.values()]) fn(); return d.did; };
    return d;
}

test('the app tells a lesson whose end it missed by the live cache, for two hours', () => {
    const missed = (at, cache = CACHE, demo = false) => device({ at, cache, demo }).app._lessonEndMissed();
    assert.equal(missed(ENDS - 1000), null, 'the lesson runs');
    assert.deepEqual(missed(ENDS + 1000), CACHE);
    assert.deepEqual(missed(ENDS + 119 * MIN), CACHE);
    assert.equal(missed(ENDS + 121 * MIN), null, 'another lesson\'s time by then');
    assert.equal(missed(ENDS + 1000, null), null, 'closed here already, by a lock');
    assert.equal(missed(ENDS + 1000, { ...CACHE, sessionId: null }), null);
    assert.equal(missed(ENDS + 1000, CACHE, true), null, 'the demo has no class');
});

test('back in the app after the time ran out: the lesson closes there, with its report', () => {
    assert.deepEqual(device({ at: ENDS + 3000, cache: CACHE }).record(locked(ENDS + 200)), ['hands in lesson-1']);
    assert.deepEqual(device({ at: ENDS + 30 * MIN, cache: CACHE }).record(lesson('active')), ['hands in lesson-1'], 'no teacher\'s page was open to lock it');
    assert.deepEqual(device({ at: ENDS + 30 * MIN, cache: CACHE }).record(lesson('ended', { endTime: new Date(ENDS + 9000).toISOString() })), ['hands in lesson-1']);
});

test('a device that was not in that lesson, or closed it already, waits as before', () => {
    assert.deepEqual(device({ at: ENDS + 3000 }).record(locked(ENDS + 200)), ['waits: waiting']);
    assert.deepEqual(device({ at: ENDS + 3000, cache: { ...CACHE, sessionId: 'lesson-0' } }).record(locked(ENDS + 200)), ['waits: waiting']);
    assert.deepEqual(device({ at: ENDS + 30 * MIN }).record(lesson('active')), ['waits: ended-stale']);
});

test('a page closed while the end was still handing in has it to do when the app is next opened, for two hours', () => {
    const began = START + 20 * MIN;                       // the teacher's End, long before the lesson's time was up
    const ended = lesson('ended', { endTime: new Date(began).toISOString() });
    const opens = (at, more) => device({ at, owed: { sessionId: 'lesson-1', at: began }, ...more });
    assert.deepEqual(opens(began + 4000).app._lessonEndMissed(), { sessionId: 'lesson-1', at: began });
    assert.deepEqual(opens(began + 4000).record(ended), ['hands in lesson-1, teacher-end']);
    assert.deepEqual(opens(began + 121 * MIN).app._lessonEndMissed(), null);
    assert.deepEqual(opens(began + 4000, { demo: true }).app._lessonEndMissed(), null);
    assert.deepEqual(opens(began + 4000, { owed: { sessionId: 'lesson-0', at: began } }).record(ended), ['waits: ended'], 'another lesson\'s');
    // Still at it: the record written again starts nothing anew.
    const busy = opens(began + 4000);
    busy.app._atTheEnd = {};
    assert.equal(busy.app._lessonEndMissed(), null);
});

test('it is done once the reports are in, or once another lesson has begun; the lesson\'s own record leaves it', () => {
    const after = (...running) => { const d = device({ at: ENDS, owed: { sessionId: 'lesson-1', at: ENDS } }); d.app._endHandedIn(...running); return d.kept(OWED); };
    assert.equal(after(), null);
    assert.equal(after('lesson-2'), null);
    assert.deepEqual(after('lesson-1'), { sessionId: 'lesson-1', at: ENDS });
    assert.match(methodBody(APP, '_cacheActiveSession'), /this\._endHandedIn\(live\.sessionId\);/);
    assert.match(methodBody(APP, '_onTeamMembershipLost'), /this\._endHandedIn\(\);/);
});

test('a teacher\'s own story comes a moment after the class\'s record: the lesson closes once it is here', () => {
    const d = device({ at: ENDS + 3000, cache: CACHE, story: 'custom-burner' });
    assert.deepEqual(d.record(locked(ENDS + 200)), ['waits for custom-burner']);
    d.storyIsHere();
    assert.deepEqual(d.did.slice(1), ['hands in lesson-1']);
    // The record written again meanwhile is the one that counts.
    const twice = device({ at: ENDS + 3 * MIN, cache: CACHE, story: 'custom-burner' });
    twice.record(lesson('active'));
    const first = twice.storyIsHere;
    twice.record(locked(ENDS + 200));
    first();
    assert.deepEqual(twice.did, ['waits for custom-burner', 'waits for custom-burner']);
    twice.storyIsHere();
    assert.deepEqual(twice.did.slice(2), ['hands in lesson-1']);
    // A running lesson takes the student in at once, and waits for its story by itself.
    assert.deepEqual(device({ at: START + MIN, story: 'custom-burner' }).record(lesson('active')), ['goes on']);
});

test('a page left on Team Setup closes the lesson by itself, a minute after its time, where no teacher\'s page is open', () => {
    const setup = (more) => { const d = device({ at: START + 20 * MIN, cache: CACHE, ...more }); d.app._liveSessionUnsub = null; d.app._rearmLiveFollowAfterNavigation(); d.app._liveSessionUnsub = () => {}; return d; };
    const d = setup();
    assert.deepEqual(d.record(lesson('active')), [], 'the lesson runs, and the student has not gone back into it');
    assert.deepEqual(d.until(ENDS + 59000), []);
    assert.deepEqual(d.until(ENDS + 61000), ['hands in lesson-1']);
    assert.deepEqual(d.until(ENDS + 70000), ['hands in lesson-1'], 'once');
    // Back in the scenario its clock runs, and sees the end.
    const on = setup();
    on.record(lesson('active'));
    on.timer.isRunning = true;
    assert.deepEqual(on.until(ENDS + 61000), []);
    // The teacher's page locked it at its time, as it does.
    const hub = setup();
    hub.record(lesson('active'));
    hub.at = ENDS + 1000;
    assert.deepEqual(hub.record(locked(ENDS + 200)), ['hands in lesson-1']);
    assert.deepEqual(hub.until(ENDS + 61000), ['hands in lesson-1']);
    // Offline since: there is no record to look at.
    assert.deepEqual(setup().until(ENDS + 61000), []);
});

test('a pause that nobody ended is the end once the lesson\'s time is up', () => {
    const d = device({ at: START + 20 * MIN, card: 'paused' });
    d.record(locked(START + 20 * MIN));
    d.did.length = 0;
    assert.deepEqual(d.until(ENDS - 1000), [], 'Unlock still takes the class back');
    assert.equal(d.card, 'paused');
    assert.deepEqual(d.until(ENDS + 4000).slice(0, 1), ['hands in lesson-1']);
    assert.equal(d.card, 'ended');
    d.did.length = 0;
    assert.deepEqual(d.until(ENDS + 60000), [], 'once');
});

test('after an Unlock, or for a device that no longer follows the class, the pause ends nothing', () => {
    const d = device({ at: START + 20 * MIN, card: 'paused' });
    d.record(locked(START + 20 * MIN));
    d.at = START + 22 * MIN;
    d.did.length = 0;
    assert.deepEqual(d.record(lesson('active')), ['goes on']);
    d.app._inLiveScenario = false;
    assert.deepEqual(d.until(ENDS + 4000), ['goes on']);
    const left = device({ at: START + 20 * MIN, card: 'paused' });
    left.record(locked(START + 20 * MIN));
    left.app._liveSessionUnsub = null;
    left.did.length = 0;
    assert.deepEqual(left.until(ENDS + 4000), []);
});

// ── What is logged ─────────────────────────────────────────────────────────

test('a page opened after the lesson logs a report that it hands in, and nothing else', () => {
    const opens = (openedAt, draft, record = lesson('locked')) => {
        const did = [];
        const app = {
            _openedAt: openedAt, _liveSession: record,
            currentScenario: { id: 'hvac-01', locations: [{ writingTask: {} }] }, currentLocationIndex: 0,
            responses: draft ? { 'hvac-01': { 'hvac-01-loc0': 'the coil is iced' } } : {},
            _openedAfterTheLesson: loadMethod(APP, '_openedAfterTheLesson'),
            _restoreStationForCapture: (sends = true) => { did.push(sends ? 'logs' : 'looks'); return true; },
            _revisionReadOnly: () => false, _isScenarioCompleted: () => false, _isDesignatedWriter: () => true,
            _writerNotInResearch: () => false, _hasRealWrittenContent: () => true, _stationReportSent: () => false,
            showWritingTask: () => did.push('opens the report'),
        };
        loadMethod(APP, '_openSavedReportForCapture', { document: { getElementById: () => null } }).call(app);
        return did;
    };
    assert.deepEqual(opens(ENDS + 20 * MIN, true), ['looks', 'logs', 'opens the report']);
    assert.deepEqual(opens(ENDS + 20 * MIN, false), ['looks'], 'the student\'s session is not made an hour longer');
    assert.deepEqual(opens(ENDS + 5000, false), ['logs'], 'back from the AR view at the end, the student was there');
    assert.deepEqual(opens(START + MIN, false), ['logs']);
    // The teacher's End is the end, long before the lesson's time is up; a pause is not.
    const stopped = { lockedAt: new Date(START + 10 * MIN).toISOString(), endTime: new Date(START + 12 * MIN).toISOString() };
    assert.deepEqual(opens(START + 14 * MIN, false, lesson('ended', stopped)), ['looks']);
    assert.deepEqual(opens(START + 11 * MIN, false, lesson('ended', stopped)), ['logs'], 'there in the pause that the End followed');
    assert.deepEqual(opens(START + 14 * MIN, false, lesson('locked', stopped)), ['logs']);
});

test('the end is logged once, also on a page that asks for the team\'s record first', async () => {
    const ends = async ({ running, handsIn, late = false }) => {
        const logged = [];
        const LA = { isActive: running, logEvent: (type, data) => logged.push(type + ', ' + data.reason) };
        let answer;
        const app = { _handInAtTheEnd: (capture) => new Promise((r) => { answer = r; }).then(capture), _openedAfterTheLesson: () => late };
        const timer = { warnings: {}, stop() {}, showExpirationModal() {}, autoSubmitWriting: () => { if (handsIn) { LA.isActive = true; logged.push('the report'); } } };
        loadMethod(TIMER, 'handleExpiration', { window: { app, LA } }).call(timer, 'teacher-end');
        logged.push('answered');
        answer();
        await new Promise((r) => setImmediate(r));
        return logged;
    };
    assert.deepEqual(await ends({ running: true, handsIn: true }), ['session_expired, teacher-end', 'answered', 'the report']);
    assert.deepEqual(await ends({ running: false, handsIn: true }), ['answered', 'the report', 'session_expired, teacher-end'], 'the hand-in starts the log');
    assert.deepEqual(await ends({ running: false, handsIn: false }), ['answered']);
    assert.deepEqual(await ends({ running: false, handsIn: true, late: true }), ['answered', 'the report'], 'opened long after the lesson');
});
