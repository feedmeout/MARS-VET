/**
 * A class that goes on with the same scenario in a later lesson.
 *
 * The end of a lesson hands the station's report in as it stands
 * (END-CAPTURE-ANY-PAGE). Until 23 Dec 2026 that report then counted as sent
 * for good: in the next lesson the Recorder could write on in it, and the page
 * said "Auto-saving as you type", but no teammate and no teacher saw the
 * typing, and when that lesson ended before Submit, what had been added was
 * not handed in (seen with two phones and the emulator, a half-written report
 * and two lessons of the same class). Now the writer's first edit there opens
 * the report again, and Submit or the end sends the whole of it once more; one
 * the team's record holds as sent, word for word, is not sent twice. A report
 * the team sent itself stays as it was sent: the server keeps a final one
 * unchanged, and opened again it was left in the team's record as a draft that
 * no end handed in (tried on the emulator before it went live).
 *
 * One report, handed in once, by whoever holds the Recorder's seat: a report
 * opened again and left for another station is handed in by the end as well; a
 * phone that may not know who holds the seat asks first (recorder-seat.test.mjs,
 * case 9f); and the standings and the teacher's figures count each station's
 * newest report, as the second one holds the whole of the first.
 *
 * With two phones and the emulator: emulator-flows.spec.mjs, "a class goes on
 * with the scenario in a second lesson" and "the second lesson on another
 * tablet". The report on another device: reopen-keeps-the-report.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadFn, loadMethod, methodBody, repoSource } from './source.mjs';

const APP = appSource();
const TIMER = repoSource('ar-app/js/session-timer.js');
const STANDINGS = repoSource('ar-app/js/leaderboard-system.js');
const DASHBOARD = repoSource('ar-app/js/pages/analytics-dashboard/controller.js');
const LOC0 = 'team_1__hvac-01__loc0';

/** The Recorder's phone, on Station 1 of the lesson; `store` outlives a reload. */
function phone(store, clock, over = {}) {
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    // `unread`: the app has not been told yet which reports the team sent itself.
    const window = { SessionLock: { pendingUnread: () => !!app.unread } };
    const scope = { localStorage, window, Date: { now: () => clock.at } };
    const app = {
        currentScenario: { id: 'hvac-01', locations: [{}, {}] },
        currentLocationIndex: 0,
        currentRole: 'recorder',
        navigation: 0,
        _tabId: 'a',
        _teamChannelKey: () => 'team_1',
        _refreshLocationNav() { this.navigation++; },
        _revisionReadOnly: () => false,
        _isScenarioCompleted: () => false,
        _outsideTheLesson: () => false,
        _writerNotInResearch: () => false,
        _hidePhaseNotice() {},
    };
    for (const m of ['_noteWritingInput', '_reopenReportFromEarlierLesson', '_forgetReportSent', '_stationReportSent',
        '_saveSubmissionReceipt', '_takeEndCapture', '_tabKey', '_teamDraftId', '_teamDraftIdFor',
        '_writingSubmitKey', '_writingSubmitKeyFor', '_reportReceipt', '_teamHasTheReport', '_noteTeamReportSent',
        '_reportSentHere', '_teamSentItself', '_markWritingAnalyticsCommitted', '_persistWritingCommitted']) {
        app[m] = loadMethod(APP, m, scope);
    }
    return Object.assign(app, over);
}

/** What a submission leaves on the phone (_submitWritingTaskInner). */
function sends(app) {
    app._submittedLocations = app._submittedLocations || new Set();
    app._submittedLocations.add(app._writingSubmitKey());
    app._saveSubmissionReceipt(app._teamDraftId());
}

/** The end of the lesson the phone is in: the capture, and the report if it was not sent yet. */
function lessonEnds(app, clock) {
    assert.equal(app._takeEndCapture(), true);
    clock.at += 40;
    if (!app._submittedLocations || !app._submittedLocations.has(app._writingSubmitKey())) sends(app);
}

/** The teacher starts lesson `n` now. */
const starts = (n, clock) => ({ sessionId: 'lesson-' + n, liveStartTimeMs: clock.at });

const STATION = { scenarioId: 'hvac-01', locationIndex: 0 };

/**
 * A phone whose first lesson ended on a drafted report (or on one the team
 * had sent itself, `byHand`), a day later in the next lesson. The listener
 * tells the phone of a report the team sent, then and at every start of the app.
 */
function nextDay({ over, reloaded = false, lesson = true, byHand = false } = {}) {
    const store = new Map();
    const clock = { at: 1_000_000 };
    let app = phone(store, clock, { _liveSession: starts(1, clock) });
    clock.at += 600_000;
    if (byHand) { sends(app); clock.at += 300_000; }
    lessonEnds(app, clock);
    assert.equal(app._stationReportSent(), true, 'the end sent it');
    clock.at += 24 * 60 * 60 * 1000;
    if (reloaded) app = phone(store, clock);
    if (byHand) app._noteTeamReportSent(STATION, true);
    app._liveSession = lesson ? starts(2, clock) : null;
    clock.at += 60_000;
    Object.assign(app, over);
    app.navigation = 0;
    return { app, store, clock };
}

for (const [given, why] of [[{}, ''], [{ reloaded: true }, ', on a phone opened anew']]) {
    test('the first edit in the next lesson opens the report again' + why, () => {
        const { app, store } = nextDay(given);
        assert.equal(app._stationReportSent(), true, 'untouched, it stays sent');
        app._noteWritingInput();
        assert.equal(app._stationReportSent(), false, 'so the draft is shared, and Submit or the end sends it');
        assert.equal(store.has('marsvet-submitted-' + LOC0), false);
        assert.equal(app.navigation, 1, 'Next waits for the report again');
        app._noteWritingInput();
        assert.equal(app.navigation, 1, 'once');
    });
}

test('that lesson’s end hands it in, and the lesson after can go on with it too', () => {
    const { app, clock } = nextDay();
    app._noteWritingInput();
    clock.at += 60_000;
    lessonEnds(app, clock);
    assert.equal(app._stationReportSent(), true);
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), true, 'not within the lesson whose end sent it');
    clock.at += 60_000;
    app._liveSession = starts(3, clock);
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), false);
});

test('one the team sent itself stays as it was sent, in the next lesson too', () => {
    for (const reloaded of [false, true]) {
        const { app, store } = nextDay({ byHand: true, reloaded });
        app._noteWritingInput();
        assert.equal(app._stationReportSent(), true);
        assert.ok(store.has('marsvet-submitted-' + LOC0));
        assert.equal(app.navigation, 0, 'Next stays open');
    }
    // Every report of the team comes with the listener's first snapshot, a final one too.
    assert.match(methodBody(APP, '_onPendingSubmissionAppeared'), /_noteTeamReportSent\(data, true\)/);
    assert.match(methodBody(APP, '_onPendingSubmissionFinalized'), /_noteTeamReportSent\(data, true\)/);
    // Undo took it back, and the end handed in what stood there.
    const { app } = nextDay();
    app._noteTeamReportSent(STATION, true);
    app._noteTeamReportSent(STATION, false);
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), false);
});

test('until the app has been told which reports the team sent itself, typing opens none', () => {
    const { app } = nextDay({ reloaded: true, over: { unread: true } });
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), true, 'it may be the team\'s own');
    app.unread = false;
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), false, 'told: the next key opens it, or the page itself as soon as it knows (_recoverDraftFromTeam)');
});

test('opened again, it is marked for the lesson, and Submit reaches Grading once more', () => {
    const { app, store } = nextDay();
    store.set('marsvet-writing-committed', JSON.stringify(['hvac-01:0', 'hvac-01:1']));
    app._noteWritingInput();
    assert.equal(store.get('marsvet-reopened-' + LOC0), 'lesson-2');
    assert.deepEqual(JSON.parse(store.get('marsvet-writing-committed')), ['hvac-01:1']);
    assert.equal(app._markWritingAnalyticsCommitted('hvac-01:0'), true, 'its writing_submission is logged');
});

test('one sent in the running lesson stays sent', () => {
    const { app, clock } = nextDay();
    app._noteWritingInput();
    clock.at += 60_000;
    sends(app);
    clock.at += 60_000;
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), true);
});

test('the class started again straight after the end: by the lesson the end took it in, whatever the phone’s clock says', () => {
    const store = new Map();
    const clock = { at: 1_000_000 };
    const app = phone(store, clock, { _liveSession: starts(1, clock) });
    clock.at += 600_000;
    lessonEnds(app, clock);
    // The phone's clock is five minutes ahead of the teacher's.
    app._liveSession = { sessionId: 'lesson-2', liveStartTimeMs: clock.at + 30_000 - 300_000 };
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), false);
});

test('a receipt kept without its time stays', () => {
    const { app, store } = nextDay({ reloaded: true, byHand: true });
    store.set('marsvet-submitted-' + LOC0, '1');
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), true);
});

test('only the station on screen', () => {
    const { app, store } = nextDay();
    app.currentLocationIndex = 1;
    sends(app);
    app.currentLocationIndex = 0;
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), false);
    app.currentLocationIndex = 1;
    assert.equal(app._stationReportSent(), true);
    assert.ok(store.has('marsvet-submitted-team_1__hvac-01__loc1'));
});

test('only where the report can be sent again', () => {
    for (const [why, given] of Object.entries({
        'no lesson is running': { lesson: false },
        'the scenario is finished': { over: { _isScenarioCompleted: () => true } },
        'it is another week’s form': { over: { _outsideTheLesson: () => true } },
        'a finished week is being revised': { over: { _revisionReadOnly: () => true } },
        'the writer is not in the research': { over: { _writerNotInResearch: () => true } },
    })) {
        const { app } = nextDay(given);
        app._noteWritingInput();
        assert.equal(app._stationReportSent(), true, why);
    }
});

// ── The lesson's end and a report already in the team's record ─────────────

/** The real SessionTimer.autoSubmitWriting on the writing page: what it sent, saved and logged. */
function ends(app) {
    const did = [];
    const window = {
        app: Object.assign(app, {
            _getWritingResponseStats: () => ({ filledFields: 1, checkedChecks: 0 }),
            saveDraft: () => did.push('saved'),
            submitWritingTask: () => { did.push('sent'); return Promise.resolve(); },
        }),
        LA: { isActive: true, logEvent: (name) => did.push(name) },
    };
    const document = { getElementById: (id) => (id === 'writing-screen' ? { classList: { contains: () => true } } : null) };
    loadMethod(TIMER, 'autoSubmitWriting', { window, document, console: { warn() {} } })();
    return did;
}

test('a report the team’s record holds as sent, word for word, is not handed in a second time', () => {
    const page = (text, record) => {
        const { app } = nextDay({ reloaded: true });
        app.collectWritingResponse = () => text;
        if (record !== undefined) app._teamReports = new Map([[LOC0, record]]);
        return app;
    };
    assert.deepEqual(ends(page('A: worn and torn', 'A: worn and torn')), [], 'opened and left as it was');
    assert.deepEqual(ends(page('A: worn and torn', undefined)), ['saved', 'sent'], 'the record was not read: it goes again, so nothing is lost');
    assert.deepEqual(ends(page('A: worn, torn and iced', 'A: worn and torn')), ['saved', 'sent'], 'what was typed after Submit, then a reload');
    const edited = page('A: worn and torn', 'A: worn and torn');
    edited._noteWritingInput();
    assert.deepEqual(ends(edited), ['saved', 'sent'], 'opened again: the team’s record is a draft until it is sent');
});

test('nor one the team sent itself, whatever has been typed in it since', () => {
    const { app } = nextDay({ byHand: true });
    app.collectWritingResponse = () => 'A: worn, torn and iced';
    app._noteWritingInput();
    assert.deepEqual(ends(app), []);
});

// ── The reports of other stations written on in the lesson ─────────────────

/** The writer at station `here` of the second lesson as it ends, with `left`: stations opened again and left. */
function endsAway({ here = 1, left = [0], screen = 'ar-screen', lesson = 'lesson-2', sent = [], held = [], elsewhere = [] } = {}) {
    const store = new Map(left.map((n) => ['marsvet-reopened-team_1__hvac-01__loc' + n, 'lesson-2']));
    const did = [];
    const app = {
        _liveSession: lesson ? { sessionId: lesson } : null,
        currentScenario: { id: 'hvac-01', locations: [{}, {}, {}] },
        currentLocationIndex: here,
        _restoreStationForCapture: () => true,
        _teamDraftIdFor: (scen, n) => 'team_1__' + scen + '__loc' + n,
        _flushDraftPublish: () => did.push('shared'),
        _otherTabWritingHere() { return elsewhere.includes(this.currentLocationIndex); },
        _openSavedReportForCapture() { return !sent.includes(this.currentLocationIndex) && !held.includes(this.currentLocationIndex); },
        _takeEndCapture: () => true,
        async _submitWritingTaskInner(auto) { did.push('sent ' + this.currentLocationIndex + (auto === true ? '' : ' by hand')); },
        showWritingTask() { did.push('report ' + this.currentLocationIndex + (this._openingForCapture ? '' : ' aloud')); },
        showScreen: (s) => did.push(s),
        _enterSeat: (listen) => did.push('seat ' + listen),
    };
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null) };
    const document = { querySelector: (s) => (s === '.screen.active' ? { id: screen } : null) };
    app._openedAgainHere = loadMethod(APP, '_openedAgainHere', { localStorage });
    loadMethod(APP, '_handInReportsLeftOpen', { document, console: { warn() {} } }).call(app);
    assert.equal(app.currentLocationIndex, here, 'the student stays at their station');
    return did;
}

test('one opened again and left for another station is handed in by the end too, and the student stays where they were', () => {
    assert.deepEqual(endsAway(), ['shared', 'sent 0', 'seat false', 'ar-screen']);
    assert.deepEqual(endsAway({ here: 2, left: [0, 1] }), ['shared', 'sent 0', 'sent 1', 'seat false', 'ar-screen']);
    assert.deepEqual(endsAway({ screen: 'writing-screen' }), ['shared', 'sent 0', 'report 1']);
    for (const [why, given] of Object.entries({
        'the station on screen is the capture\'s': { here: 0 },
        'opened in another lesson': { lesson: 'lesson-3' },
        'no lesson': { lesson: null },
        'none was left open': { left: [] },
    })) assert.deepEqual(endsAway(given), [], why);
    for (const [why, given] of Object.entries({
        'sent since': { sent: [0] },
        'a teammate holds that station\'s seat': { held: [0] },
        'another tab is writing in it': { elsewhere: [0] },
    })) assert.ok(!endsAway(given).some((d) => d.startsWith('sent')), why);
});

test('the end hands in the station on screen first, then the ones left open', () => {
    const did = [];
    const app = { _handInReportsLeftOpen: () => did.push('left open'), _endPhaseLog: () => did.push('phases') };
    const timer = { warnings: {}, stop() {}, autoSubmitWriting: () => did.push('on screen'), showExpirationModal: () => did.push('card') };
    const window = { app };
    const end = loadMethod(TIMER, 'handleExpiration', { window });
    end.call(timer);
    assert.deepEqual(did, ['on screen', 'left open', 'phases', 'card']);
    did.length = 0;
    app._handInAtTheEnd = (handIn) => { did.push('asks'); app.later = handIn; };
    end.call(timer);
    assert.deepEqual(did, ['asks', 'phases', 'card']);
    app.later();
    assert.deepEqual(did.slice(3), ['on screen', 'left open']);
});

// ── Whose report it is, on a phone that was dark or has only just opened ───

test('a phone that may not know who holds the seat asks first; every other one hands in at once', async () => {
    const atTheEnd = async ({ unsure = true, station = true, seat = true, next = false } = {}) => {
        const did = [];
        const app = {
            _liveSession: { sessionId: 'lesson-2' },
            _endingLessonScenarioId: 'hvac-01',
            _restoreStationForCapture: (sends) => { assert.equal(sends, false, 'it only asks'); return station; },
        };
        let read;
        const MARSVET_RecorderSeat = seat && { unsure: () => unsure, whenRead: (wait) => { did.push('asks for ' + wait / 1000 + ' s'); return new Promise((r) => { read = r; }); } };
        loadMethod(APP, '_handInAtTheEnd', { window: { MARSVET_RecorderSeat }, console: { warn() {} } })
            .call(app, () => did.push('hands in, of ' + app._endingLessonScenarioId));
        app._endingLessonScenarioId = null;               // _captureAtLessonEnd is done
        if (next) app._liveSession = { sessionId: 'lesson-3' };
        did.push('on');
        if (read) read();
        await new Promise((r) => setTimeout(r, 0));
        assert.equal(app._endingLessonScenarioId, null);
        return did;
    };
    assert.deepEqual(await atTheEnd(), ['asks for 8 s', 'on', 'hands in, of hvac-01']);
    assert.deepEqual(await atTheEnd({ next: true }), ['asks for 8 s', 'on'], 'the class went on meanwhile');
    for (const given of [{ unsure: false }, { station: false }, { seat: null }]) {
        assert.deepEqual(await atTheEnd(given), ['hands in, of hvac-01', 'on'], JSON.stringify(given));
    }
});

test('back at the station the device was at, the seat is asked for too', () => {
    let sessions = 0;
    const window = { LA: { isActive: false, trackSessionStart: () => { sessions++; } } };
    const at = (inMemory, ...sends) => {
        let entered = 0;
        const app = {
            currentScenario: inMemory ? { id: 'hvac-01', locations: [{}] } : null, currentRole: 'navigator', teamName: 'Team 1',
            _readActiveScenario: () => ({ scenarioId: 'hvac-01', locationIndex: 0, role: 'navigator' }),
            _scenarioDataById: (id) => ({ id, locations: [{}] }),
            _enterSeat(listen) { assert.equal(listen, false); assert.ok(this.currentScenario && this.currentRole); entered++; },
        };
        assert.equal(loadMethod(APP, '_restoreStationForCapture', { window }).call(app, ...sends), true);
        return entered;
    };
    assert.equal(at(false), 1, 'a teammate in the seat, back from the AR view, hands the report in');
    assert.equal(at(true), 0, 'on the station it was asked for as the page opened');
    assert.equal(sessions, 2, 'the report is recorded in the student\'s session, begun for it if none runs');
    assert.equal(at(false, false), 1);
    assert.equal(sessions, 2, 'asking where the device is begins none (a second tab, on Team Setup)');
});

// ── What is counted ────────────────────────────────────────────────────────

const handedIn = (locationIndex, wordCount, timestamp, more) =>
    ({ eventType: 'writing_submission', timestamp, data: { locationIndex, wordCount, professionalVocabRatio: wordCount / 1000, ...more } });

test('the standings count each station\'s newest report, and its own score', () => {
    const metrics = (events) => loadMethod(STANDINGS, '_deriveSessionMetrics', { window: {} }).call({
        _newestPerStation: loadMethod(STANDINGS, '_newestPerStation'), _giniTurnBalance: () => 1, _shareButtonShown: () => true,
    }, {}, events);
    const scored = (locationIndex, score, timestamp) => ({ eventType: 'cases_info_integration_validation', timestamp, data: { locationIndex, score } });
    const first = [handedIn(0, 40, '2026-12-01T09:40:00Z', { pendingSubmissionId: 'a' }), scored(0, 0.2, '2026-12-01T09:40:00Z')];
    const second = [handedIn(0, 55, '2026-12-08T09:40:00Z'), scored(0, 0.9, '2026-12-08T09:40:00Z'), handedIn(1, 30, '2026-12-08T09:41:00Z')];
    for (const events of [[...first, ...second], [...second, ...first]]) {
        const m = metrics(events);
        assert.equal(m.wordCount, 85, 'the first 40 words are in the 55');
        assert.equal(m.integrationScore, 90);
        assert.ok(Math.abs(m.professionalVocabRatio - 0.0425) < 1e-9);
    }
    assert.equal(metrics([10, 12].map((n) => ({ ...handedIn(undefined, n, ''), eventId: 'e' + n }))).wordCount, 22, 'events that name no station, as before');
});

test('so do the teacher\'s figures, team by team', () => {
    const newest = loadFn(DASHBOARD, 'newestReports');
    const session = (over, ...events) => ({ session: { teamName: 'Team 1', className: 'A1', teamId: 'T1', scenarioId: 'hvac-01', ...over }, events });
    const words = (all) => [...newest(all)].map((e) => e.data.wordCount).sort((a, b) => a - b);
    const old = handedIn(0, 40, '2026-12-01T09:40:00Z');
    const now = handedIn(0, 55, '2026-12-08T09:40:00Z');
    assert.deepEqual(words([session({}, old), session({}, now, handedIn(1, 30, '2026-12-08T09:41:00Z'))]), [30, 55]);
    assert.deepEqual(words([session({}, now), session({}, old)]), [55]);
    assert.deepEqual(words([session({}, old), session({ scenarioId: 'hvac-02' }, now)]), [40, 55], 'another scenario');
    assert.deepEqual(words([session({}, old), session({ teamId: 'T2', className: 'A2' }, now)]), [40, 55], 'another class\'s Team 1');
    assert.deepEqual(words([session({ teamId: null }, old), session({ teamId: null, className: 'A2' }, now)]), [40, 55]);
    // Words written, the two charts and the grade read it.
    assert.equal(DASHBOARD.split('newestReports(').length - 1, 5);
});

// ── The lesson's end moves nobody on ───────────────────────────────────────

test('the end on a teammate’s writing page: their screen stays, and the Recorder’s text is neither saved nor sent as theirs', () => {
    const watcher = nextDay().app;
    watcher._isDesignatedWriter = () => false;
    assert.deepEqual(ends(watcher), []);
    const writer = nextDay({ reloaded: true }).app;
    writer._isDesignatedWriter = () => true;
    assert.deepEqual(ends(writer), ['saved', 'sent']);
});

test('Continue takes a teammate to the next station, and the end does not', async () => {
    const inner = loadMethod(APP, '_submitWritingTaskInner', { window: { i18nT: (k, f) => f }, mvAlert: () => {} });
    const moved = async (atTheEnd) => {
        let went = 0;
        await inner.call({
            _revisionReadOnly: () => false,
            _writingSubmitKey: () => null,
            _submittedLocations: new Set(),
            currentScenario: { id: 'hvac-01' },
            _isScenarioCompleted: () => false,
            _outsideTheLesson: () => false,
            _isDesignatedWriter: () => false,
            proceedAfterWriting: () => { went++; },
        }, atTheEnd);
        return went;
    };
    assert.equal(await moved(false), 1);
    assert.equal(await moved(true), 0);
});

test('nor does it take the writer on, once the report is handed in', () => {
    const calls = methodBody(APP, '_submitWritingTaskInner').split('\n').filter((l) => l.includes('this.proceedAfterWriting()'));
    assert.ok(calls.length >= 2);
    // The feedback card's own Continue is a tap; the two others ask first.
    for (const line of calls) assert.match(line, /if \(!isAutoSubmit\)|=> /, line.trim());
});

test('opening the report is no edit: typing alone opens it again', () => {
    assert.equal(APP.split('this._reopenReportFromEarlierLesson()').length - 1, 2);
    assert.match(methodBody(APP, '_noteWritingInput'), /this\._reopenReportFromEarlierLesson\(\);/);
    assert.match(methodBody(APP, '_recoverDraftFromTeam'), /if \(typed\(\) && this\._reopenReportFromEarlierLesson\(\)\) this\._publishDraft\(\);/);
});
