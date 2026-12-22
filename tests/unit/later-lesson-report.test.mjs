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
 * the team's record holds as sent, word for word, is not sent twice.
 *
 * With two phones and the emulator: emulator-flows.spec.mjs, "a class goes on
 * with the scenario in a second lesson" and "the second lesson on another
 * tablet". The report on another device: reopen-keeps-the-report.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, methodBody, repoSource } from './source.mjs';

const APP = appSource();
const TIMER = repoSource('ar-app/js/session-timer.js');
const LOC0 = 'team_1__hvac-01__loc0';

/** The Recorder's phone, on Station 1 of the lesson; `store` outlives a reload. */
function phone(store, clock, over = {}) {
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const scope = { localStorage, window: {}, Date: { now: () => clock.at } };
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
    };
    for (const m of ['_noteWritingInput', '_reopenReportFromEarlierLesson', '_forgetReportSent', '_stationReportSent',
        '_saveSubmissionReceipt', '_takeEndCapture', '_tabKey', '_teamDraftId', '_teamDraftIdFor',
        '_writingSubmitKey', '_writingSubmitKeyFor', '_reportReceipt', '_teamHasTheReport']) {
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

/**
 * A phone whose first lesson ended on a drafted report (or on one the team
 * had sent itself, `byHand`), a day later in the next lesson.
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
    app._liveSession = lesson ? starts(2, clock) : null;
    clock.at += 60_000;
    Object.assign(app, over);
    app.navigation = 0;
    return { app, store, clock };
}

for (const [given, why] of [[{}, ''], [{ reloaded: true }, ', on a phone opened anew'], [{ byHand: true }, ', one the team had sent itself too']]) {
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

test('one the team sent itself in the running lesson stays sent until it presses Submit again', () => {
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
    assert.equal(APP.split('this._reopenReportFromEarlierLesson();').length - 1, 1);
    assert.match(methodBody(APP, '_noteWritingInput'), /this\._reopenReportFromEarlierLesson\(\);/);
});
