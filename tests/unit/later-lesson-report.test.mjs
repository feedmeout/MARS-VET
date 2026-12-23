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
 * written in and left unsent at another station is handed in by the end as
 * well; the Recorder's phone, in touch all along, hands in at once, and every
 * other device asks the team's record first (recorder-seat.test.mjs, case 9f,
 * and theEnd below); and the standings and the teacher's figures count each
 * station's newest report, as the second one holds the whole of the first.
 *
 * What was typed in a tab left open since the last lesson is that lesson's:
 * taken for the running one's, an untouched report opened by itself, and its
 * end sent it a second time.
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
        _formState: () => null,                             // a free text
    };
    for (const m of ['_sameAnswers', '_noteWritingInput', '_reopenReportFromEarlierLesson', '_forgetReportSent', '_stationReportSent',
        '_saveSubmissionReceipt', '_takeEndCapture', '_tabKey', '_teamDraftId', '_teamDraftIdFor',
        '_writingSubmitKey', '_writingSubmitKeyFor', '_reportReceipt', '_teamHasTheReport', '_noteTeamReportSent',
        '_reportSentHere', '_teamSentItself', '_reportClosed', '_markWritingAnalyticsCommitted', '_persistWritingCommitted']) {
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
    assert.match(methodBody(APP, '_onPendingSubmissionFinalized'), /_noteTeamReportSent\(data, true, true\)/);
    // Undo took it back, and the end handed in what stood there.
    const { app } = nextDay();
    app._noteTeamReportSent(STATION, true);
    app._noteTeamReportSent(STATION, false);
    app._noteWritingInput();
    assert.equal(app._stationReportSent(), false);
});

test('once its Undo has passed, it is closed for the writer too; one that a lesson’s end handed in is not', () => {
    const { app } = nextDay({ byHand: true, reloaded: true });
    assert.equal(app._reportClosed(), false, 'sent, and still within its Undo');
    app._noteTeamReportSent(STATION, true, true);
    assert.equal(app._reportClosed(), true);
    app.currentLocationIndex = 1;
    assert.equal(app._reportClosed(), false, 'another station');
    app.currentLocationIndex = 0;
    app._revisionReadOnly = () => true;
    assert.equal(app._reportClosed(), false, 'a finished week has its own page');
    app._revisionReadOnly = () => false;
    app._noteTeamReportSent(STATION, false);
    assert.equal(app._reportClosed(), false, 'taken back');
    assert.equal(nextDay().app._reportClosed(), false, 'the end handed it in, and the team goes on with it');
});

test('the closed page shows the report as the team’s record has it; an open one keeps what is being written', () => {
    const shown = (closed) => {
        const inputs = [{ value: 'typed since' }, { value: '' }];
        const structured = { style: { display: 'block' }, querySelectorAll: (sel) => (sel === 'input.template-field' ? inputs : []) };
        const document = { getElementById: (id) => (id === 'structured-response' ? structured : null) };
        loadMethod(APP, '_applyDraftToReadOnlyForm', { document }).call({
            currentScenario: { id: 'hvac-01' }, currentLocationIndex: 0,
            _isDesignatedWriter: () => true, _reportClosed: () => closed, _announceWatchUpdate() {},
        }, { scenarioId: 'hvac-01', locationIndex: 0, text: 'A: worn B: torn', fields: ['worn', 'torn'], submitted: true });
        return inputs.map((i) => i.value);
    };
    assert.deepEqual(shown(true), ['worn', 'torn']);
    assert.deepEqual(shown(false), ['typed since', '']);
    // The same in free text; and a record that is not there, or is empty,
    // takes nothing off the writer's page.
    const box = (closed, data) => {
        const text = { value: 'the phone’s copy' };
        const document = { getElementById: (id) => (id === 'team-response' ? text : id === 'guided-freeform' ? { style: {} } : null) };
        loadMethod(APP, '_applyDraftToReadOnlyForm', { document }).call({
            currentScenario: { id: 'hvac-01' }, currentLocationIndex: 0,
            _isDesignatedWriter: () => true, _reportClosed: () => closed, _announceWatchUpdate() {},
        }, data && { scenarioId: 'hvac-01', locationIndex: 0, ...data });
        return text.value;
    };
    assert.equal(box(true, { text: 'as it was sent' }), 'as it was sent');
    assert.equal(box(false, { text: 'as it was sent' }), 'the phone’s copy');
    for (const none of [null, { text: '' }, { text: ' ' }]) assert.equal(box(true, none), 'the phone’s copy');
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
        if (record !== undefined) app._teamReports = new Map([[LOC0, { text: record }]]);
        return app;
    };
    assert.deepEqual(ends(page('A: worn and torn', 'A: worn and torn')), [], 'opened and left as it was');
    assert.deepEqual(ends(page('A: worn and torn', undefined)), ['saved', 'sent'], 'the record was not read: it goes again, so nothing is lost');
    assert.deepEqual(ends(page('A: worn, torn and iced', 'A: worn and torn')), ['saved', 'sent'], 'what was typed after Submit, then a reload');
    const edited = page('A: worn and torn', 'A: worn and torn');
    edited._noteWritingInput();
    assert.deepEqual(ends(edited), ['saved', 'sent'], 'opened again: the team’s record is a draft until it is sent');
    // A slip sent from a phone in Greek, on a tablet in English: the same blanks.
    const slip = (fields, checks = [true]) => {
        const app = page('PART: ' + fields.join(' '), undefined);
        app._teamReports = new Map([[LOC0, { text: 'ΕΞΑΡΤΗΜΑ: fan worn', fields: ['fan', 'worn'], checks: [true] }]]);
        app._formState = () => ({ fields, checks, fieldCount: 2, checkCount: 1 });
        return app;
    };
    assert.deepEqual(ends(slip(['fan', 'worn'])), []);
    assert.deepEqual(ends(slip(['fan', 'torn'])), ['saved', 'sent']);
    assert.deepEqual(ends(slip(['fan', 'worn'], [false])), ['saved', 'sent']);
});

test('nor one the team sent itself, whatever has been typed in it since', () => {
    const { app } = nextDay({ byHand: true });
    app.collectWritingResponse = () => 'A: worn, torn and iced';
    app._noteWritingInput();
    assert.deepEqual(ends(app), []);
});

// ── The reports of other stations written in in the lesson ─────────────────

/** The writer at station `here` of the second lesson as it ends, with `left`: stations opened again and left, and `saved`: when the others were last written in (the lesson began at 1000). */
function endsAway({ here = 1, left = [0], saved = {}, screen = 'ar-screen', lesson = 'lesson-2', sent = [], held = [], elsewhere = [], byAnother = [] } = {}) {
    const store = new Map(left.map((n) => ['marsvet-reopened-team_1__hvac-01__loc' + n, 'lesson-2']));
    store.set('marsvet-response-times', JSON.stringify({ 'hvac-01': Object.fromEntries(Object.entries(saved).map(([n, at]) => ['hvac-01-loc' + n, at])) }));
    const did = [];
    const app = {
        _liveSession: lesson ? { sessionId: lesson, liveStartTimeMs: 1000 } : null,
        currentScenario: { id: 'hvac-01', locations: [{}, {}, {}] },
        currentLocationIndex: here,
        _restoreStationForCapture: () => true,
        _teamDraftIdFor: (scen, n) => 'team_1__' + scen + '__loc' + n,
        _flushDraftPublish: () => did.push('shared'),
        _otherTabWritingHere() { return elsewhere.includes(this.currentLocationIndex); },
        _stationReportSent: (n) => sent.includes(n),
        _endCaptureTakenElsewhere() { return byAnother.includes(this.currentLocationIndex); },
        _openSavedReportForCapture() { return !held.includes(this.currentLocationIndex); },
        _takeEndCapture: () => true,
        async _submitWritingTaskInner(auto) { did.push('sent ' + this.currentLocationIndex + (auto === true ? '' : ' by hand')); },
        showWritingTask() { did.push('report ' + this.currentLocationIndex + (this._openingForCapture ? '' : ' aloud')); },
        showScreen: (s) => did.push(s),
        _enterSeat: (listen) => did.push('seat ' + listen),
    };
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null) };
    const document = { querySelector: (s) => (s === '.screen.active' ? { id: screen } : null) };
    for (const m of ['_openedAgainHere', '_responseSavedAt', '_writtenInTheLesson', '_reportsLeftOpen']) app[m] = loadMethod(APP, m, { localStorage });
    loadMethod(APP, '_handInReportsLeftOpen', { document, console: { warn() {} } }).call(app);
    assert.equal(app.currentLocationIndex, here, 'the student stays at their station');
    return did;
}

test('one opened again and left for another station is handed in by the end too, and the student stays where they were', () => {
    assert.deepEqual(endsAway(), ['shared', 'sent 0', 'seat false', 'ar-screen']);
    assert.deepEqual(endsAway({ here: 2, left: [0, 1] }), ['shared', 'sent 0', 'sent 1', 'seat false', 'ar-screen']);
    assert.deepEqual(endsAway({ screen: 'writing-screen' }), ['shared', 'sent 0', 'report 1']);
    // Never sent before: the Recorder wrote at Station 2 and went back to Station 1's page.
    assert.deepEqual(endsAway({ here: 0, left: [], saved: { 1: 1500 } }), ['shared', 'sent 1', 'seat false', 'ar-screen']);
    for (const [why, given] of Object.entries({
        'written in before the lesson': { left: [], saved: { 0: 900 } },
        'written in and sent': { left: [], saved: { 0: 1500 }, sent: [0] },
        'sent since': { sent: [0] },
        'the station on screen is the capture\'s': { here: 0 },
        'opened in another lesson': { lesson: 'lesson-3' },
        'no lesson': { lesson: null },
        'none was left open': { left: [] },
    })) assert.deepEqual(endsAway(given), [], why);
    for (const [why, given] of Object.entries({
        'a teammate holds that station\'s seat': { held: [0] },
        'another tab is writing in it': { elsewhere: [0] },
        'the team\'s record has it as sent, by another device': { byAnother: [0] },
    })) assert.ok(!endsAway(given).some((d) => d.startsWith('sent')), why);
});

test('End finds a report left at station 2 even when the writer’s phone is three minutes slow', () => {
    const store = new Map();
    const localStorage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) };
    const open = (id, start) => {
        const app = {
            currentScenario: { id: 'hvac-01', locations: [{}, {}] }, currentLocationIndex: 0,
            _liveSession: { sessionId: id, liveStartTimeMs: start },
            _teamDraftIdFor: () => LOC0, _openedAgainHere: () => false, _stationReportSent: () => false
        };
        for (const m of ['_responseSavedAt', '_noteResponseSaved', '_writtenInTheLesson', '_reportsLeftOpen']) {
            app[m] = loadMethod(APP, m, { localStorage });
        }
        return app;
    };
    const start = 1000000;
    const writer = open('today', start);
    writer._noteResponseSaved('hvac-01', 'hvac-01-loc1', start + 60000 - 180000);
    assert.deepEqual(open('today', start)._reportsLeftOpen(), [1]);
    writer._noteResponseSaved('hvac-01', 'hvac-01-loc1', start + 60000 + 180000);
    assert.deepEqual(open('next', start + 120000)._reportsLeftOpen(), []);
});

test('the end hands the station\'s report to the app, which knows whether to ask first', () => {
    const did = [];
    const app = { _endPhaseLog: () => did.push('phases') };
    const timer = { warnings: {}, stop() {}, autoSubmitWriting: () => did.push('on screen'), showExpirationModal: () => did.push('card') };
    const end = loadMethod(TIMER, 'handleExpiration', { window: { app } });
    end.call(timer);
    assert.deepEqual(did, ['on screen', 'phases', 'card']);
    did.length = 0;
    app._handInAtTheEnd = (capture) => { did.push('asks'); app.later = capture; };
    end.call(timer);
    assert.deepEqual(did, ['asks', 'phases', 'card']);
    app.later();
    assert.deepEqual(did.slice(3), ['on screen']);
});

// ── Whose report it is ─────────────────────────────────────────────────────

const START = 1000;                                       // the running lesson's
const OWN = { text: 'A: worn', fields: ['worn', ''] };    // what the device holds, saved in the lesson unless `own.at` says otherwise
const NEWER = { text: 'A: worn B: iced', fields: ['worn', 'iced'] };

/**
 * A device as the lesson ends, at Station 1 of two: its roles, whom each
 * station's seat names, and the team's record of each on the server. Time is
 * virtual. Says what the device did, and when, in seconds after the end.
 */
async function theEnd({ roles = ['recorder'], holders = ['recorder', 'recorder'], unsure = false, own = OWN, records = [null, null], left = [], openedAgain = [],
    byHand = [], words = null, station = true, seat = true, withdrawn = false, online = 0, goesOn = Infinity, reads = null, marks = {}, screen = 'ar-screen' } = {}) {
    let now = 0;
    const timers = [];
    const setTimeout = (fn, ms) => { timers.push({ at: now + ms, fn }); return timers.length; };
    const did = [];
    const say = (what) => did.push(what + ' ' + now / 1000);
    const id = (n) => 'team_1__hvac-01__loc' + n;
    const store = new Map(openedAgain.map((n) => ['marsvet-reopened-' + id(n), 'lesson-2']));
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const receipts = new Map();
    const owed = () => (store.has('marsvet-end-owed') ? JSON.parse(store.get('marsvet-end-owed')).sessionId : null);
    const copy = (n) => ({ ['hvac-01-loc' + n]: own.text, ['hvac-01-loc' + n + '__structured']: { fields: own.fields, checks: [] } });
    const app = {
        _liveSession: { sessionId: 'lesson-2', liveStartTimeMs: START },
        _endingLessonScenarioId: 'hvac-01',
        currentScenario: { id: 'hvac-01', locations: [{}, {}] },
        currentLocationIndex: 0,
        currentRole: roles[0],
        responses: { 'hvac-01': own ? { ...copy(0), ...copy(1) } : {} },
        _teamDraftComing: words && { words: true, over: new Promise((r) => setTimeout(r, words * 1000)) },
        _restoreStationForCapture: (sends) => { assert.equal(sends, false, 'it only asks where the device is'); return station; },
        _reportsLeftOpen: () => left,
        _collectionWithdrawn: () => withdrawn,
        _getEffectiveRoles: () => roles,
        _teamChannelKey: () => 'team_1',
        _seatHolder: (n = 0) => holders[n],
        _teamSentItself: (key) => byHand.includes(key),
        _writingSubmitKeyFor: (scen, n) => n,
        _teamDraftIdFor: (scen, n) => id(n),
        _teamDraftId() { return id(this.currentLocationIndex); },
        _responseSavedAt: () => (own ? own.at || START + 500 : 0),
        _reportReceipt: (key) => receipts.get(key) || 0,
        _noteReportSentElsewhere: (key, at) => receipts.set(key, at),
        _readTeamDraft: (scen, n, fresh) => {
            assert.equal(fresh, true, 'from the server, as it is now');
            if (now / 1000 < online) return Promise.reject(new Error('offline'));
            say('read ' + n);
            return Promise.resolve(typeof records[n] === 'function' ? records[n](now) : records[n]);
        },
        _recoverDraftFromTeam: async (opts) => { assert.equal(opts.intoForm, true); say('takes ' + opts.loc); },
        // `marks`: the tab that a station's mark speaks of, open or gone.
        _otherTabWritingHere: (n = app.currentLocationIndex) => !!marks[n],
        _askOtherTabs: () => { say('asks the tabs'); return new Promise((go) => setTimeout(go, 2000)).then(() => { for (const n in marks) if (marks[n] === 'gone') delete marks[n]; }); },
        _deferredRoleRekey: true, teamId: 'team_1', studentId: 'S001',
        _initRoleCoordination: () => { roles = say('new roles'); },
    };
    for (const m of ['_runDeferredRoleRekey', '_isDesignatedWriter', '_readReportAtTheEnd', '_sameAnswers', '_writtenInTheLesson', '_openedAgainHere', '_endCaptureTakenElsewhere', '_endHandedIn', '_handInAtTheEnd']) {
        app[m] = loadMethod(APP, m, { window: { MARSVET_RecorderSeat: seat && { unsure: () => unsure, whenRead: () => reads || Promise.resolve() } }, localStorage, setTimeout, console: { warn() {} }, MV_END_OWED_KEY: 'marsvet-end-owed',
            document: { querySelector: (q) => { assert.equal(q, '.screen.active'); return { id: screen }; } } });
    }
    const handsIn = (n) => {
        assert.equal(app._endingLessonScenarioId, 'hvac-01', 'of the lesson that ended');
        app.currentLocationIndex = n;
        if (!(marks[n] && !(n === 0 && screen === 'writing-screen')) && !app._endCaptureTakenElsewhere() && app._isDesignatedWriter()) say('sends ' + n);
        app.currentLocationIndex = 0;
    };
    app._handInReportsLeftOpen = () => left.forEach(handsIn);
    app._handInAtTheEnd(() => handsIn(0));
    app._endingLessonScenarioId = null;                   // _captureAtLessonEnd is done
    app._runDeferredRoleRekey();                          // as _lockOutLiveSession goes on
    did.push('card');
    // A page closed from here on finds, when it is opened again, that this
    // lesson's end is still to be handed in; one that waits for nothing has done it.
    assert.equal(owed(), app._atTheEnd ? 'lesson-2' : null);
    const settle = () => new Promise((r) => setImmediate(r));
    await settle();
    for (;;) {
        const next = timers.filter((t) => !t.off).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        now = next.at;
        next.off = true;
        if (now / 1000 >= goesOn) app._liveSession = { sessionId: 'lesson-3', liveStartTimeMs: 9000 };
        next.fn();
        await settle();
    }
    assert.equal(app._endingLessonScenarioId, null);
    assert.ok(!app._atTheEnd, 'and nothing of it stays');
    assert.equal(owed(), null);
    // The class may have moved to its next week during the lesson: whoever
    // wrote hands in, and takes the new role after that.
    const roled = did.findIndex((d) => d.startsWith('new roles'));
    assert.ok(roled !== -1 && !did.slice(roled).some((d) => /^(read|takes|sends)/.test(d)), did.join(', '));
    return { did: did.filter((d) => !d.startsWith('new roles')), receipt: receipts.get(id(0)) };
}
const sentAt = (at, answers = OWN) => ({ ...answers, checks: [], submitted: true, submittedAt: at });
const draft = (answers) => ({ ...answers, checks: [], updatedAt: START + 600 });

test('the Recorder\'s phone, in touch all along, hands in at once; so does a device with no part in it', async () => {
    assert.deepEqual((await theEnd()).did, ['sends 0 0', 'card']);
    assert.deepEqual((await theEnd({ left: [1] })).did, ['sends 0 0', 'sends 1 0', 'card'], 'the station on screen first');
    assert.deepEqual((await theEnd({ roles: ['narrator'] })).did, ['card'], 'a teammate: nothing is theirs to send, and nothing is read');
    for (const given of [{ station: false, unsure: true }, { seat: null }]) {
        assert.deepEqual((await theEnd(given)).did, ['sends 0 0', 'card'], JSON.stringify(given));
    }
});

test('a phone that may not know who holds the seat asks the team\'s record: sent by another device, it stays as it was sent', async () => {
    assert.deepEqual((await theEnd({ unsure: true, records: [draft(NEWER)] })).did, ['card', 'read 0 0', 'takes 0 0', 'sends 0 0'], 'not sent: the newer of the two copies');
    const woken = await theEnd({ unsure: true, records: [sentAt(START + 900, NEWER)] });
    assert.deepEqual(woken.did, ['card', 'read 0 0'], 'the tablet\'s report, and not the older copy over it');
    assert.equal(woken.receipt, START + 900, 'and it counts as sent here');
    assert.deepEqual((await theEnd({ unsure: true, records: [draft(NEWER)], byHand: [0] })).did, ['card', 'read 0 0'], 'the team pressed Submit');
    const earlier = [sentAt(START - 500)];
    assert.deepEqual((await theEnd({ unsure: true, records: earlier })).did, ['card', 'read 0 0'], 'sent in an earlier lesson, and untouched since');
    assert.deepEqual((await theEnd({ unsure: true, records: earlier, openedAgain: [0] })).did, ['card', 'read 0 0', 'takes 0 0', 'sends 0 0']);
});

test('the teammate in the seat asks too: their phone may hold no copy, or wake after the Recorder\'s handed it in for them', async () => {
    const heir = { roles: ['critic'], holders: ['critic', 'recorder'] };
    assert.deepEqual((await theEnd({ ...heir, own: null, records: [draft(NEWER)] })).did, ['card', 'read 0 0', 'takes 0 0', 'sends 0 0']);
    assert.deepEqual((await theEnd({ ...heir, records: [sentAt(START + 900)] })).did, ['card', 'read 0 0'], 'the same answers go in once');
    assert.deepEqual((await theEnd({ ...heir, own: NEWER, records: [sentAt(START + 900)] })).did, ['card', 'read 0 0', 'sends 0 0'], 'what they wrote since, as it is on their phone');
    assert.deepEqual((await theEnd({ ...heir, own: { ...NEWER, at: START - 1 }, records: [sentAt(START + 900)] })).did, ['card', 'read 0 0'], 'a copy from an earlier lesson is none');
});

test('the Recorder whose seat passed leaves the teammate 8 s, and then hands in for them', async () => {
    const passed = { holders: ['critic', 'recorder'] };
    const sent = await theEnd({ ...passed, records: [(now) => (now >= 400 ? sentAt(START + 900, NEWER) : draft(NEWER))] });
    assert.deepEqual(sent.did, ['card', 'read 0 8']);
    assert.equal(sent.receipt, START + 900);
    assert.deepEqual((await theEnd({ ...passed, records: [draft(NEWER)] })).did, ['card', 'read 0 8', 'takes 0 8', 'sends 0 8'], 'the teammate\'s phone died');
    assert.deepEqual((await theEnd({ ...passed, withdrawn: true, records: [draft(NEWER)] })).did, ['card'], 'not in the research: nothing goes from here');
    // The station on screen does not wait for the one left open.
    assert.deepEqual((await theEnd({ holders: ['recorder', 'critic'], left: [1], records: [null, draft(NEWER)] })).did,
        ['sends 0 0', 'card', 'read 1 8', 'takes 1 8', 'sends 1 8']);
});

test('a phone just woken has its network a moment later; without one, the writer\'s own copy goes after 10 s', async () => {
    const woken = { unsure: true, records: [draft(NEWER)] };
    assert.deepEqual((await theEnd({ ...woken, online: 2.5 })).did, ['card', 'read 0 3', 'takes 0 3', 'sends 0 3']);
    assert.deepEqual((await theEnd({ ...woken, online: Infinity })).did, ['card', 'sends 0 10']);
    assert.deepEqual((await theEnd({ holders: ['critic', 'recorder'], records: [draft(NEWER)], online: Infinity })).did, ['card'], 'nor does the Recorder\'s go over the teammate\'s');
    assert.deepEqual((await theEnd({ ...woken, reads: new Promise(() => {}) })).did, ['card', 'sends 0 10'], 'the seat\'s record never came');
});

test('a station whose report another tab has open is that tab\'s, once the tab has said that it is there', async () => {
    assert.deepEqual((await theEnd({ marks: { 0: 'open' } })).did, ['asks the tabs 0', 'card']);
    assert.deepEqual((await theEnd({ marks: { 0: 'gone' }, records: [draft(NEWER)] })).did, ['asks the tabs 0', 'card', 'read 0 2', 'takes 0 2', 'sends 0 2'], 'the browser was killed on the report');
    assert.deepEqual((await theEnd({ marks: { 1: 'gone' }, left: [1], records: [null, draft(NEWER)] })).did,
        ['asks the tabs 0', 'sends 0 0', 'card', 'read 1 2', 'takes 1 2', 'sends 1 2'], 'the station on screen does not wait for it');
    assert.deepEqual((await theEnd({ marks: { 1: 'open' }, left: [1] })).did, ['asks the tabs 0', 'sends 0 0', 'card']);
    assert.deepEqual((await theEnd({ marks: { 1: 'open' } })).did, ['sends 0 0', 'card'], 'nothing of that station is left open here');
    // On its writing page a tab hands the station in itself, whatever another has open.
    assert.deepEqual((await theEnd({ marks: { 0: 'open' }, screen: 'writing-screen' })).did, ['sends 0 0', 'card']);
    assert.deepEqual((await theEnd({ marks: { 0: 'open' }, screen: 'writing-screen', unsure: true, records: [draft(NEWER)] })).did, ['card', 'read 0 0', 'takes 0 0', 'sends 0 0']);
});

test('words typed while the team\'s draft is being read go in with it', async () => {
    assert.deepEqual((await theEnd({ words: 2, records: [draft(NEWER)] })).did, ['card', 'read 0 2', 'takes 0 2', 'sends 0 2']);
});

test('the class that goes on meanwhile has its own end', async () => {
    assert.deepEqual((await theEnd({ holders: ['critic', 'recorder'], records: [draft(NEWER)], goesOn: 5 })).did.filter((d) => d.startsWith('sends')), []);
});

test('until the end has handed in, the page, the seat and the role stay as they are', () => {
    // The class's record again, seconds after the end or as it follows a pause.
    const arrives = (app) => {
        const did = [];
        const doc = { state: 'ended', liveStartTimeMs: Date.now() - 60000, durationMs: 2700000 };
        loadMethod(APP, '_onLiveSessionSnapshot', { window: {}, document: { getElementById: () => null } }).call({
            _renderWaitingRoom: () => {}, showScreen: (id) => did.push(id), _lockOutLiveSession: () => did.push('lockout'), _courseComplete: () => false, _readActiveScenario: () => null, ...app,
        }, { forEach: (fn) => fn({ id: 'lesson-2', data: () => doc }) });
        return did;
    };
    assert.deepEqual(arrives({}), ['waiting-room-screen']);
    assert.deepEqual(arrives({ _atTheEnd: {} }), [], 'the waiting room would leave the seat, and the teammate in it handed nothing in');
    assert.deepEqual(arrives({ _atTheEnd: {}, _inLiveScenario: true }), ['lockout'], 'the phone\'s own clock was first: the lesson still closes');
    const locks = methodBody(APP, '_lockOutLiveSession');
    assert.ok(locks.indexOf('this._captureAtLessonEnd(') < locks.indexOf('this._runDeferredRoleRekey()'), 'the role that wrote hands in');
    assert.equal(methodBody(APP, '_applyClassWeek').split('this._inLiveScenario === true || this._atTheEnd').length, 3, 'a week changed in those seconds waits too');
});

test('a page loaded again in the pause hands in as well: the lesson is the one in the class\'s record', () => {
    const doc = { sessionId: 'lesson-2', scenarioId: 'hvac-01', liveStartTimeMs: START };
    const ends = (live, record) => {
        const app = { _liveSession: live };
        const timer = { warnings: {}, handleExpiration: () => { app.known = app._liveSession; } };
        loadMethod(APP, '_captureAtLessonEnd', { window: { SessionTimer: timer } }).call(app, 'teacher-end', record);
        return app.known;
    };
    assert.equal(ends(null, doc), doc);
    assert.equal(ends({ sessionId: 'lesson-2' }, doc), doc, 'and says when it ended');
    const other = { sessionId: 'lesson-3' };
    assert.equal(ends(other, doc), other);
    assert.equal(ends(null, null), null);
});

test('a tab left open on the report since the last lesson: what was typed there is that lesson\'s', () => {
    const admits = methodBody(APP, '_onLiveSessionSnapshot');
    assert.match(admits, /if \(!this\._liveSession \|\| this\._liveSession\.sessionId !== liveNow\.sessionId\) \{\s*try \{ this\._flushDraftPublish\(\); \}[^\n]*\n\s*this\._editedSinceOpen = false;\s*this\._lateDrafts = null;\s*\}\s*this\._liveSession = liveNow;/);
});

test('back at the station the device was at, the seat is asked for too', () => {
    let sessions = 0;
    const window = { LA: { isActive: false, trackSessionStart: () => { sessions++; } } };
    let holder = 'recorder';
    const at = (inMemory, ...sends) => {
        let entered = 0;
        const app = {
            currentScenario: inMemory ? { id: 'hvac-01', locations: [{}] } : null, currentRole: 'navigator', teamName: 'Team 1',
            _readActiveScenario: () => ({ scenarioId: 'hvac-01', locationIndex: 0, role: 'navigator' }),
            _scenarioDataById: (id) => ({ id, locations: [{}] }),
            _seatHolder: () => holder,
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
    holder = null;
    assert.equal(at(true, false), 1, 'and again where the waiting room, up in a pause, had left the seat');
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
    const newest = loadFn(DASHBOARD, 'newestReports', { dashboardTeamKey: loadFn(DASHBOARD, 'dashboardTeamKey') });
    const session = (over, ...events) => ({ session: { teamName: 'Team 1', className: 'A1', teamId: 'T1', scenarioId: 'hvac-01', ...over }, events });
    const words = (all) => [...newest(all)].map((e) => e.data.wordCount).sort((a, b) => a - b);
    const old = handedIn(0, 40, '2026-12-01T09:40:00Z');
    const now = handedIn(0, 55, '2026-12-08T09:40:00Z');
    assert.deepEqual(words([session({}, old), session({}, now, handedIn(1, 30, '2026-12-08T09:41:00Z'))]), [30, 55]);
    assert.deepEqual(words([session({}, now), session({}, old)]), [55]);
    assert.deepEqual(words([session({}, old), session({ scenarioId: 'hvac-02' }, now)]), [40, 55], 'another scenario');
    assert.deepEqual(words([session({}, old), session({ teamId: 'T2', className: 'A2' }, now)]), [40, 55], 'another class\'s Team 1');
    assert.deepEqual(words([session({ teamId: null }, old), session({ teamId: null, className: 'A2' }, now)]), [40, 55]);
    // Words written, both charts, vocabulary and the grade read it.
    assert.equal(DASHBOARD.split('newestReports(').length - 1, 6);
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

test('Continue takes a teammate to the next station, and the writer of a report that is closed; the end does not', async () => {
    const inner = loadMethod(APP, '_submitWritingTaskInner', { window: { i18nT: (k, f) => f }, mvAlert: () => {} });
    const moved = async (atTheEnd, writer) => {
        let went = 0;
        await inner.call({
            _revisionReadOnly: () => false,
            _writingSubmitKey: () => null,
            _submittedLocations: new Set(),
            currentScenario: { id: 'hvac-01' },
            _isScenarioCompleted: () => false,
            _outsideTheLesson: () => false,
            _isDesignatedWriter: () => writer,
            _reportClosed: () => writer,
            proceedAfterWriting: () => { went++; },
        }, atTheEnd);
        return went;
    };
    for (const writer of [false, true]) {
        assert.equal(await moved(false, writer), 1);
        assert.equal(await moved(true, writer), 0);
    }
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
    assert.match(methodBody(APP, '_recoverDraftFromTeam'), /if \(typed\(\) && onScreen\(\) && this\._reopenReportFromEarlierLesson\(\)\) this\._publishDraft\(\);/);
});
