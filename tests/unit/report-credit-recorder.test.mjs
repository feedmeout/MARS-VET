/**
 * A team report counts in the research data as the Recorder's (MV-C-27).
 *
 * A report reaches `events` as one writing_submission, logged by the device
 * that wins the commit transaction when the 30-second undo window closes,
 * under its own participant id and session. Recorders leave for the AR view
 * inside the window, so a teammate's device often wins, and the station row
 * credited the team's text, word count and vocabulary to that teammate. The
 * event names the submitter in data.recorderStudentId; the exports now move
 * the report to that student's session for the same teacher and scenario
 * (analytics/report-credit.js), and a device whose student withdrew no longer
 * commits (js/session-lock.js commitSubmission), so the commit falls to a
 * consenting device, which records the report. Pinned here:
 *
 *   - the helper: which session a report goes to, and when it stays put;
 *   - the stations table and analysis_main credit the Recorder, end to end
 *     over a fake Firestore, and the teammate's row no longer carries the text;
 *   - once the student whose phone recorded it had their data deleted, the
 *     report stays the Recorder's; a Recorder's who left is no student's row;
 *   - the hub's and the dashboard's tables (DataExport over injected records);
 *   - without report-credit.js the exports say so and keep the old placement;
 *   - both pages load report-credit.js before the export modules;
 *   - a withdrawn device does not commit, a consenting one does;
 *   - the write is unchanged: the commit winner still logs the one
 *     writing_submission the hub grades.
 *
 * BEHAVIOURAL: the real modules run in a vm realm.
 *
 * Fails against the unmodified tree: 8 of 9 (the last pins that the write did not change).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV, appSource, method } from './source.mjs';
import { teamReport, teamSession } from '../../scripts/team-record.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const CREDIT_PATH = resolve(repo, 'ar-app/analytics/report-credit.js');
const CREDIT = existsSync(CREDIT_PATH) ? readFileSync(CREDIT_PATH, 'utf8') : '';
const RAE = read('ar-app/analytics/research-analytics-export.js');
const DE = read('ar-app/analytics/data-export.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const ERASURE = read('ar-app/analytics/erasure-filter.js');
const CONFIG = read('ar-app/js/research-config.js');
const LOCK = read('ar-app/js/session-lock.js');

const plain = (v) => JSON.parse(JSON.stringify(v));

// ─── The lesson: a Recorder (S001) and a Navigator (S002), one report ──────

const SCEN = 'hvac-refrigeration-02';
const session = (id, participantId, role, startTime, over = {}) => ({
    sessionId: id, participantId, role, teacherUid: 'teacherA', teamId: 'T001', teamName: 'Team A',
    classId: 'C01', condition: 'AR_ASYMMETRIC', weekNumber: 2, scenarioId: SCEN,
    startTime, endTime: null, ...over,
});
const SESSIONS = [
    session('sess_nav', 'S002', 'navigator', '2027-03-02T09:00:00.000Z'),
    // The Recorder's earlier session that day (a reload), and the one the report was written in.
    session('sess_rec_a', 'S001', 'recorder', '2027-03-02T08:50:00.000Z'),
    session('sess_rec_b', 'S001', 'recorder', '2027-03-02T09:05:00.000Z'),
    // A later session of the Recorder's, after the report: not the one it was written in.
    session('sess_rec_c', 'S001', 'recorder', '2027-03-02T10:30:00.000Z'),
];
const TEXT = 'The evaporator coil is iced and the fan has stopped';
const report = (over = {}, data = {}) => ({
    eventId: 'evt_report', eventType: 'writing_submission', sessionId: 'sess_nav', participantId: 'S002',
    teacherUid: 'teacherA', teamId: 'T001', timestamp: '2027-03-02T09:31:00.000Z',
    data: {
        locationIndex: 0, responseText: TEXT, wordCount: 10, userText: TEXT,
        professionalVocabCount: 2, professionalVocabRatio: 0.2, professionalTermsUsed: ['evaporator', 'coil'],
        pendingSubmissionId: `T001__${SCEN}__loc0`, finalizedVia: 'pending-window',
        recorderStudentId: 'S001', ...data,
    },
    ...over,
});
const visit = (id, sessionId, participantId, timestamp) => ({
    eventId: id, eventType: 'location_visit', sessionId, participantId, teacherUid: 'teacherA',
    timestamp, data: { locationIndex: 0 },
});
const EVENTS = [
    visit('evt_v1', 'sess_nav', 'S002', '2027-03-02T09:06:00.000Z'),
    visit('evt_v2', 'sess_rec_b', 'S001', '2027-03-02T09:07:00.000Z'),
    report(),
];

function creditRealm() {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CREDIT, ctx);
    return ctx.window.MARSVET_ReportCredit;
}

// ─── 1. The helper ─────────────────────────────────────────────────────────

test('a report a teammate\'s device committed goes to the Recorder\'s session it was written in', () => {
    const RC = creditRealm();
    assert.ok(RC, 'analytics/report-credit.js must define MARSVET_ReportCredit');
    const out = RC.creditTeamReports(EVENTS, SESSIONS);
    assert.equal(out.length, EVENTS.length);
    assert.equal(out[0], EVENTS[0], 'other events are the same objects');
    assert.equal(out[2].sessionId, 'sess_rec_b', 'the latest Recorder session started before the report');
    assert.equal(out[2].participantId, 'S001');
    assert.equal(out[2].data.responseText, TEXT);
    assert.equal(EVENTS[2].sessionId, 'sess_nav', 'the read events are not changed');
});

test('the Recorder sends 30 seconds after joining, the phone that commits runs three minutes slow', () => {
    const rc = creditRealm();
    const event = report({ timestamp: '2027-03-02T09:03:00Z' },
        { recorderSubmittedAtMs: Date.parse('2027-03-02T09:05:30Z') });
    const latest = [SESSIONS[0], SESSIONS[2]];
    for (const sessions of [latest, SESSIONS]) {
        const [credited] = rc.creditTeamReports([event], sessions);
        assert.equal(credited.sessionId, 'sess_rec_b');
        assert.equal(credited.participantId, 'S001');
        assert.equal(credited.timestamp, event.timestamp);
    }
});

test('a later session on the same story starts before the fast teammate logs the report', () => {
    const rc = creditRealm();
    const event = report({ timestamp: '2027-03-02T10:31:00Z' },
        { recorderSubmittedAtMs: Date.parse('2027-03-02T10:27:30Z') });
    const records = SESSIONS.map(session => ({ session, events: session === SESSIONS[0] ? [event] : [] }));
    const result = rc.creditTeamReportRecords(records);
    assert.equal(result.find(r => r.events.length).session.sessionId, 'sess_rec_b');
});

test('a report stays where it was logged when there is nothing to credit it to', () => {
    const RC = creditRealm();
    const stays = (ev, sessions = SESSIONS) => RC.creditTeamReports([ev], sessions)[0] === ev;
    assert.ok(stays(report({}, { recorderStudentId: undefined })), 'no submitter named (an older event)');
    assert.ok(stays(report({ sessionId: 'sess_rec_b', participantId: 'S001' })), 'the Recorder\'s own device committed it');
    assert.ok(stays(report({ teacherUid: 'teacherB' })), 'a Recorder under another teacher is another learner');
    assert.ok(stays(report({}, { pendingSubmissionId: 'T001__tourism-01__loc0' })), 'another scenario');
    assert.ok(stays(report({ timestamp: '2027-03-02T08:00:00.000Z' })), 'no Recorder session had started');
    assert.ok(stays(report(), SESSIONS.filter((s) => s.participantId !== 'S001')), 'the Recorder\'s sessions are not in the read');
    assert.ok(stays({ ...report(), eventType: 'writing_submission_undone' }), 'only the report itself moves');
    // With no pending id the committing session's scenario decides.
    const moved = RC.creditTeamReports([report({}, { pendingSubmissionId: undefined })], SESSIONS)[0];
    assert.equal(moved.sessionId, 'sess_rec_b');
    assert.equal(RC.scenarioOfPendingId('T__001__x-y__loc3'), 'x-y');
    assert.equal(RC.scenarioOfPendingId('not-a-pending-id'), '');
});

// ─── 2. The research export, end to end ────────────────────────────────────

function fakeDb(data) {
    const snap = (rows) => {
        const docs = rows.map((r) => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)), get: (f) => r.data[f] }));
        return { empty: docs.length === 0, size: docs.length, docs, forEach: (fn) => docs.forEach(fn) };
    };
    function query(name, filters) {
        const api = {
            where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
            orderBy: () => api, limit: () => api,
            startAfter: () => ({ get: async () => snap([]) }),
            doc: (id) => ({ get: async () => ({ id, exists: false, data: () => undefined }) }),
            get: async () => snap((data[name] || []).filter((r) => filters.every(([f, op, v]) =>
                (op === '==' ? r.data[f] === v : op === '>=' ? r.data[f] >= v : r.data[f] <= v)))),
        };
        return api;
    }
    return { collection: (name) => query(name, []) };
}

function researchRealm({ credit = true, sessions = SESSIONS, events = EVENTS } = {}) {
    const errors = [];
    const ctx = {
        console: { log() {}, warn() {}, error: (...a) => errors.push(a.join(' ')) },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        setTimeout: () => 0, clearTimeout() {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
        firebase: {
            firestore: { FieldPath: { documentId: () => '__name__' } },
            auth: () => ({ currentUser: { uid: 'admin1', isAnonymous: false } }),
        },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(ERASURE, ctx);
    if (credit) vm.runInContext(CREDIT, ctx);
    vm.runInContext(RAE, ctx);
    const db = fakeDb({
        sessions: sessions.map((s) => ({ id: s.sessionId, data: s })),
        events: events.map((e) => ({ id: e.eventId, data: e })),
        teachers: [{ id: 'teacherA', data: { pseudonymousTeacherId: 'TCH1', activated: true } }],
    });
    ctx.window.FirebaseService = {
        resolveTeacherScope: async () => ({ uid: 'admin1', isAdmin: true }),
        async _scopedCollection(name) { return db.collection(name); },
    };
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return { ex, errors };
}

test('the stations table credits the report to the Recorder\'s session, id and condition', async () => {
    const { ex } = researchRealm();
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    const row = (sid) => rows.find((r) => r.session_id === sid && r.station_number === 1);
    const rec = row('sess_rec_b');
    const nav = row('sess_nav');
    assert.ok(rec && nav, 'both students have a row at the station');
    assert.equal(rec.student_id, ex.anonymizeId('S001'));
    assert.equal(rec.condition, 'AR_ASYM');
    assert.equal(rec.written_output_text, TEXT);
    assert.equal(rec.word_count, 10);
    assert.equal(rec.professional_vocab_ratio, 0.2);
    assert.equal(nav.written_output_text, '', 'the teammate whose device committed it wrote none of it');
    assert.equal(nav.word_count, 0);
    assert.equal(rows.filter((r) => r.written_output_text === TEXT).length, 1, 'the report counts once');
});

test('analysis_main averages the report into the Recorder\'s row', async () => {
    const { ex } = researchRealm();
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    const byId = (pid) => rows.find((r) => r.student_id === ex.anonymizeId(pid));
    assert.equal(byId('S001').avg_word_count, 10);
    assert.equal(byId('S002').avg_word_count, 0);
});

test('without report-credit.js the export says so and keeps the committing session', async () => {
    const { ex, errors } = researchRealm({ credit: false });
    const events = await ex.getEvents();
    assert.equal(events.find((e) => e.eventType === 'writing_submission').sessionId, 'sess_nav');
    assert.ok(errors.some((m) => /report-credit\.js is not loaded/.test(m)), 'a missing helper is announced');
});

// ─── 3. The hub's and the dashboard's tables ───────────────────────────────

function dataExportRealm() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite, parseInt, parseFloat,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(CONFIG, ctx);
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(CREDIT, ctx);
    vm.runInContext(DE, ctx);
    return ctx.window.DataExport;
}

test('the hub and dashboard tables credit the report to the Recorder\'s record', () => {
    const de = dataExportRealm();
    // The hub's buildMergedSessionsForExport shape: one record per session, events as read.
    const records = SESSIONS.map((s) => ({ session: s, events: EVENTS.filter((e) => e.sessionId === s.sessionId) }));
    const la = plain(JSON.parse(de.exportLearningAnalytics('json', records)));
    const words = (pid) => {
        assert.ok(de.pseudonymiseId(pid), 'the learner has an export id');
        return la.filter((r) => r.student_id === de.pseudonymiseId(pid)).map((r) => r.word_count);
    };
    assert.deepEqual(words('S001'), [10]);
    assert.deepEqual(words('S002'), [0]);
    const resolved = de._resolveSessionRecords(records);
    assert.deepEqual(plain(resolved.map((r) => r.events.map((e) => e.eventId))),
        [['evt_v1'], [], ['evt_v2', 'evt_report'], []]);
    assert.equal(records[0].events.length, 2, 'the records handed in are not changed');
});

// ─── 3b. The phone's student had their data deleted (scripts/team-record.mjs) ──

/** What the erasure of `leaver` leaves of the lesson, or of these events. */
function afterErasureOf(leaver, events = EVENTS) {
    const old = events.find((e) => e.eventType === 'writing_submission');
    const team = teamSession(old.sessionId, SESSIONS.find((s) => s.sessionId === old.sessionId));
    return {
        sessions: SESSIONS.filter((s) => s.participantId !== leaver).concat([plain(team)]),
        events: events.filter((e) => e.participantId !== leaver).concat([plain(teamReport(old, new Set([leaver])))]),
    };
}

test('the Recorder keeps their report when the student whose phone sent it had their data deleted', async () => {
    const left = afterErasureOf('S002');
    const de = dataExportRealm();
    const la = plain(JSON.parse(de.exportLearningAnalytics('json',
        left.sessions.map((s) => ({ session: s, events: left.events.filter((e) => e.sessionId === s.sessionId) })))));
    assert.deepEqual(la.map((r) => [r.student_id, r.word_count]), [[de.pseudonymiseId('S001'), 10]]);
    const { ex } = researchRealm(left);
    const rows = JSON.parse(await ex.exportStations({ format: 'json' }));
    assert.deepEqual([...new Set(rows.map((r) => r.student_id))], [ex.anonymizeId('S001')]);
    assert.equal(rows.filter((r) => r.written_output_text === TEXT).length, 1);
});

test('the report of a Recorder whose data was deleted is no student\'s row in the research files', async () => {
    const own = EVENTS.slice(0, 2).concat([report({ sessionId: 'sess_rec_b', participantId: 'S001' })]);
    const left = afterErasureOf('S001', own);
    const de = dataExportRealm();
    const records = left.sessions.map((s) => ({ session: s, events: left.events.filter((e) => e.sessionId === s.sessionId) }));
    for (const table of ['exportLearningAnalytics', 'exportSessionLog']) {
        const rows = plain(JSON.parse(de[table]('json', records)));
        assert.deepEqual([...new Set(rows.map((r) => r.student_id))], [de.pseudonymiseId('S002')], table);
    }
    const { ex } = researchRealm(left);
    assert.deepEqual(plain((await ex.getSessions()).map((s) => s.participantId)), ['S002']);
    assert.ok(!JSON.stringify(await ex.getEvents()).includes(TEXT));
    const rows = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    assert.deepEqual(rows.map((r) => r.student_id), [ex.anonymizeId('S002')]);
});

// ─── 4. The pages ──────────────────────────────────────────────────────────

test('every page that loads an export module loads report-credit.js first', () => {
    for (const page of ['ar-app/hub.html', 'ar-app/analytics/teacher-dashboard.html']) {
        const src = read(page);
        const at = (name) => src.search(new RegExp(`<script src="[^"]*${name.replace('.', '\\.')}"`));
        assert.ok(at('report-credit.js') > -1, `${page} loads report-credit.js`);
        for (const mod of ['data-export.js', 'research-analytics-export.js']) {
            if (at(mod) > -1) assert.ok(at('report-credit.js') < at(mod), `${page}: before ${mod}`);
        }
    }
});

// ─── 5. A withdrawn device does not commit ─────────────────────────────────

function lockRealm(consent, kept = {}) {
    const store = new Map(Object.entries(kept));
    if (consent) store.set('marsvet_research_consent', JSON.stringify(consent));
    const ran = [];
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem() {} },
        document: { addEventListener() {} },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'ts' } } },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(LOCK, ctx);
    const lock = ctx.window.SessionLock;
    lock._pendingListenerCtx = { studentId: 'S003' };
    lock.db = {
        collection: () => ({ doc: (id) => ({ id }) }),
        runTransaction: async (fn) => {
            ran.push(1);
            return fn({
                get: async () => ({ exists: true, data: () => ({ status: 'pending', version: 7 }) }),
                update: () => {},
            });
        },
    };
    return { lock, ran, store };
}

test('a device whose student has withdrawn does not commit; a consenting one does', async () => {
    const withdrawn = lockRealm({ declined: true, dataCollection: false });
    assert.deepEqual(plain(await withdrawn.lock.commitSubmission('T001__s__loc0', 7)),
        { committed: false, reason: 'consent-withdrawn' });
    assert.equal(withdrawn.ran.length, 0, 'no transaction is run');
    const consenting = lockRealm({ dataCollection: true });
    const result = await consenting.lock.commitSubmission('T001__s__loc0', 7);
    assert.equal(result.committed, true);
    assert.equal(consenting.ran.length, 1);
});

test('a device knows which reports it made final, after a reload too; another device of the same student does not', async () => {
    const yes = { dataCollection: true };
    const phone = lockRealm(yes);
    assert.equal(phone.lock.finalizedHere('T001__s__loc0', 7), false, 'not yet');
    let during;
    const run = phone.lock.db.runTransaction;
    phone.lock.db.runTransaction = (fn) => { during = phone.store.get('marsvet-finalizing'); return run(fn); };
    await phone.lock.commitSubmission('T001__s__loc0', 7);
    assert.equal(during, '["T001__s__loc0@7"]', 'kept before the database is asked: a page closed right after still records it on its next load');
    assert.equal(phone.lock.finalizedHere('T001__s__loc0', 7), true);
    assert.equal(phone.lock.finalizedHere('T001__s__loc0', 8), false, 'the same station, sent again after an Undo');
    const reloaded = lockRealm(yes, { 'marsvet-finalizing': phone.store.get('marsvet-finalizing') });
    assert.equal(reloaded.lock.finalizedHere('T001__s__loc0', 7), true);
    for (const kept of ['not json', '{"a":1}']) {
        const odd = lockRealm(yes, { 'marsvet-finalizing': kept });
        assert.equal(odd.lock.finalizedHere('T001__s__loc0', 7), false);
        await odd.lock.commitSubmission('T001__s__loc0', 7);
        assert.equal(odd.lock.finalizedHere('T001__s__loc0', 7), true);
    }
    assert.equal(lockRealm(yes).lock.finalizedHere('T001__s__loc0', 7), false, 'the tablet of the next lesson');
    const withdrawn = lockRealm({ declined: true, dataCollection: false });
    await withdrawn.lock.commitSubmission('T001__s__loc0', 7);
    assert.equal(withdrawn.lock.finalizedHere('T001__s__loc0', 7), false);
});

test('the write is unchanged: the commit winner logs the one report the hub grades', () => {
    // The exports move the report; the event is still logged once, by the
    // winner, with the submitter named in it, so the hub's grading reads one
    // writing_submission per report as before.
    const fin = method(appSource(), '_onPendingSubmissionFinalized');
    assert.match(fin, /winnerStudentId === this\.studentId/);
    assert.match(fin, /recorderStudentId: data\.recorderStudentId \|\| null,/);
    assert.equal((fin.match(/trackWritingSubmission\(/g) || []).length, 1);
});
