/**
 * A report the Recorder sent stays the team's, though a teammate took the
 * Recorder's seat while the sending phone had no connection. The whole story
 * runs on the emulators in tests/e2e/emulator-flows.spec.mjs ("a report sent
 * with no connection …", "the lesson ends before the phone …") and its rules
 * in tests/firestore-rules/. Here, two parts that the flows reach only by
 * chance or only as a whole:
 *   1. After the team's Undo, the phone that sent the report can send the
 *      same version once more (the server's answer was lost on a weak line):
 *      it is taken back again, quietly. A new version is shown as ever.
 *      The same for a report undone without a connection, whose page was
 *      closed before the line came back (until 2 January 2027 the report then
 *      went out, and the team had to take it back once more).
 *   2. Grading shows the report the team sent, with its own automatic check,
 *      and not the older draft that the end of the lesson handed in meanwhile.
 *
 * Fails against the unmodified tree: 4 of 4.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { appSource, hubSource, fn, loadMethod, loadUmd, withMV } from './source.mjs';

const ID = 'T001__hvac-refrigeration-01__loc0';

const report = (version) => ({ version, teamId: 'T001', scenarioId: 'hvac-refrigeration-01', locationIndex: 0, recordedAt: {}, submittedByRole: 'recorder', recorderStudentId: 'S1' });

test('a report that was taken back and comes in once more is taken back again, and a new one is shown', async () => {
    const shown = [], undone = [];
    const localStorage = { getItem: () => null, setItem() {} };
    const window = {
        SessionLock: {
            PENDING_WINDOW_MS: 30000,
            undoSubmission: async (...args) => { undone.push(args); return { undone: true }; },
        },
        MarsStates: { renderUndoStrip: (o) => o },
    };
    const phone = {
        currentRole: 'narrator', studentId: 'S2',
        _pendingDocIsForCurrentLocation: () => true, _noteTeamReportSent() {}, _hidePhaseNotice() {}, _saveSubmissionReceipt() {},
        _showPendingSubmission(p) { shown.push(p.version); p.strip = p.renderStrip(); },
        _reportsTakenBack: loadMethod(appSource(), '_reportsTakenBack', { localStorage }),
    };
    const appeared = loadMethod(appSource(), '_onPendingSubmissionAppeared', {
        window, document: { getElementById: () => null }, localStorage, clearTimeout() {}, setTimeout: () => 0, console,
    });
    appeared.call(phone, ID, report(7), {});
    phone._pendingSubmissions.get(ID).strip.onUndo();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(undone, [[ID, 'narrator', 7]]);
    phone._pendingSubmissions.delete(ID);

    appeared.call(phone, ID, report(7), {});
    assert.deepEqual(undone[1], [ID, 'narrator', 7, true], 'taken back once more');
    assert.deepEqual(shown, [7], 'and nothing is shown');
    appeared.call(phone, ID, report(8), {});
    assert.deepEqual(shown, [7, 8]);
    assert.equal(undone.length, 2);
});

test('undone without a connection and the page closed: the report that goes out with the next connection is taken back', () => {
    const store = {};
    const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
    const undone = [], shown = [];
    let strip = null;
    const window = {
        SessionLock: {
            PENDING_WINDOW_MS: 30000, db: {}, commitSubmission: async () => ({}),
            undoSubmission: async (...args) => { undone.push(args); return { undone: true }; },
        },
        MarsStates: { renderUndoStrip: (o) => o, showUndoWindow: (o) => { strip = o; return { dispose() {} }; } },
        LA: { logEvent() {} },
    };
    const scope = { window, document: { getElementById: () => null }, localStorage, clearTimeout() {}, setTimeout: () => 0, console };
    const page = () => ({
        teamId: 'T001', currentRole: 'recorder', studentId: 'S1', currentScenario: { id: 'hvac-refrigeration-01' },
        _pendingDocIsForCurrentLocation: () => true, _noteTeamReportSent() {}, _retractTeamSubmission() {},
        _showPendingSubmission(p) { shown.push(p.version); p.strip = p.renderStrip(); },
        _reportsTakenBack: loadMethod(appSource(), '_reportsTakenBack', scope),
        _onPendingSubmissionAppeared: loadMethod(appSource(), '_onPendingSubmissionAppeared', scope),
        _localSubmitFallback: loadMethod(appSource(), '_localSubmitFallback', scope),
    });
    // The send never settles: no connection. Undo, and the page is closed.
    page()._localSubmitFallback({ key: 'hvac-refrigeration-01:0', scenarioId: 'hvac-refrigeration-01', locationIndex: 0, version: 7, pendingWrite: new Promise(() => {}) });
    strip.onUndo();
    assert.deepEqual(undone, [], 'nothing to take back yet');
    // Opened again with a connection: the phone's queue sends the report.
    const later = page();
    later._onPendingSubmissionAppeared(ID, report(7), {});
    assert.deepEqual(undone, [[ID, 'recorder', 7, true]]);
    assert.deepEqual(shown, [], 'the team is not asked a second time');
    // The report written since is the team's.
    later._onPendingSubmissionAppeared(ID, report(8), {});
    assert.deepEqual([undone.length, shown], [1, [8]]);
    // The list is short, and unreadable storage never stops a report.
    for (let v = 100; v < 200; v++) later._reportsTakenBack(ID + v);
    assert.equal(JSON.parse(store['marsvet-reports-taken-back']).length, 50);
    store['marsvet-reports-taken-back'] = '{';
    assert.equal(page()._reportsTakenBack().size, 0);
});

test('the second time is not a second Undo in the record', async () => {
    const logged = [];
    const { SessionLock: lock } = loadUmd('ar-app/js/session-lock.js', {
        navigator: { onLine: true }, document: { addEventListener() {} }, console: { warn() {}, error() {} },
        LA: { logEvent: (type) => logged.push(type) }, addEventListener() {}, removeEventListener() {},
    });
    lock.db = {
        collection: () => ({ doc: (key) => key }),
        runTransaction: (work) => work({ get: async () => ({ exists: true, data: () => ({ status: 'pending', version: 7 }) }), delete() {} }),
    };
    assert.equal((await lock.undoSubmission(ID, 'narrator', 7)).undone, true);
    assert.equal((await lock.undoSubmission(ID, 'narrator', 7, true)).undone, true);
    assert.deepEqual(logged, ['writing_submission_undone_by_team']);
});

test('Grading shows the report the team sent and its own check, not the draft handed in later by the end of the lesson', async () => {
    const T = 'teacher-uid';
    const at = (iso) => ({ toMillis: () => Date.parse(iso), toDate: () => new Date(iso) });
    const session = (who) => ({ classCode: 'MARS-A', className: 'Class A', classId: 'C-A', teacherUid: T, teamId: 'T001', teamName: 'Team One',
        participantId: who, scenarioId: 'hvac-refrigeration-01', savedAt: at('2027-03-01T09:00:00Z') });
    const event = (eventType, who, timestamp, data) => ({ eventType, sessionId: 's-' + who, participantId: who, teacherUid: T, eventId: eventType + who, timestamp, data: { locationIndex: 0, ...data } });
    const store = {
        classSessions: { cs: { className: 'Class A', teacherId: T, classCode: 'MARS-A' } },
        sessions: { 's-S1': session('S1'), 's-S2': session('S2') },
        events: {
            sent: event('writing_submission', 'S1', '2027-03-01T08:40:00Z', { responseText: 'THE REPORT SENT', wordCount: 90, pendingSubmissionId: ID, recorderStudentId: 'S1' }),
            draft: event('writing_submission', 'S2', '2027-03-01T08:45:00Z', { responseText: 'THE OLDER DRAFT', wordCount: 5 }),
            sentCheck: event('cases_info_integration_validation', 'S1', '2027-03-01T08:40:00Z', { score: 0.91, graded: 'answers' }),
            draftCheck: event('cases_info_integration_validation', 'S2', '2027-03-01T08:45:00Z', { score: 0.13, graded: 'answers' }),
        },
        gradingDecisions: {},
    };
    const value = (v) => (v && v.toMillis ? v.toMillis() : v);
    const query = (name, filters = []) => ({
        where: (f, op, v) => query(name, [...filters, [f, op, v]]), orderBy: () => query(name, filters), limit: () => query(name, filters),
        get: async () => ({
            metadata: { fromCache: false },
            docs: Object.entries(store[name] || {}).filter(([, d]) => filters.every(([f, op, v]) =>
                op === '==' ? d[f] === v : op === '>=' ? value(d[f]) >= value(v) : v.includes(d[f])))
                .map(([id, d]) => ({ id, exists: true, data: () => ({ ...d }) })),
        }),
    });
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    const AppState = { getSelectedClassName: () => 'Class A', getSelectedClassSpecId: () => 'C-A' };
    const window = { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d } };
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, document: { getElementById: (id) => els[id] || null },
        AppState, db: { collection: (name) => query(name) }, firebase: { firestore: {} }, window,
        hubT: (k, f) => f, mcRenderAnswerMirror: (t) => t, mcScenarioDisplayName: (id) => id,
    };
    withMV(vm.createContext(ctx));
    const HUB = hubSource();
    vm.runInContext('let _mcGradingLoadGen = 0;\n'
        + HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {'))
        + HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0]
        + `\n${fn(HUB, 'mcLoadPendingSubmissions')}\nthis.run = mcLoadPendingSubmissions;`, ctx);
    await ctx.run();
    const page = els['mc-pending-submissions'].innerHTML;
    assert.match(page, /THE REPORT SENT/);
    assert.doesNotMatch(page, /THE OLDER DRAFT/);
    assert.match(page, / 91\/100/, 'its own check');
    assert.doesNotMatch(page, /\b13\b/);
    // A lesson that ended with no report sent still shows what was handed in.
    delete store.events.sent;
    ctx._forget = vm.runInContext('_mcGradingReads = null', ctx);
    await ctx.run();
    assert.match(els['mc-pending-submissions'].innerHTML, /THE OLDER DRAFT/);
});
