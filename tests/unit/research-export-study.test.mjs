/**
 * The research export can be cut to one study by its days (MV-C-11).
 *
 * No learner takes part in two studies, and no platform record carries a study
 * id: a study is the days the admin set for it in the Research programme
 * (researchStages). The hub's Admin export and the analytics dashboard's
 * research export panel offer a study selector: "All dates" (the default, the
 * export as it was) or a study with days. A chosen study keeps only the records
 * dated on its days in every dated table, the questionnaire waves and the paper
 * micro-surveys included, and the waves are cut BEFORE the first-wins dedupe,
 * so a learner's answer from another study's days cannot be the one kept. The
 * export also lists every participant key (teacher and pseudonym) seen in two
 * studies' windows. No write and no rules change. Pinned here:
 *
 *   - analytics/study-windows.js: the windows, the day test, the overlap rule;
 *   - the research export (dashboard) cuts every dated table, keeps All dates
 *     as it was, and ships the overlap list with two or more studies;
 *   - the register says which study the files are cut to, and what is not cut;
 *   - the hub's Admin export cuts its tables and adds the overlap file, and its
 *     message counts the files it downloads;
 *   - both panels carry a labelled selector and load the module.
 *
 * BEHAVIOURAL: the real modules and the real page functions run in vm realms.
 *
 * Fails against the unmodified tree: 9 of 9.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV, hubSource, readSource, fn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SW_PATH = resolve(repo, 'ar-app/analytics/study-windows.js');
const SW_SRC = existsSync(SW_PATH) ? readFileSync(SW_PATH, 'utf8') : '';
const RAE = read('ar-app/analytics/research-analytics-export.js');
const DE = read('ar-app/analytics/data-export.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const ERASURE = read('ar-app/analytics/erasure-filter.js');
const CREDIT = read('ar-app/analytics/report-credit.js');
const HUB = hubSource();
const TD = readSource(resolve(repo, 'ar-app/analytics/teacher-dashboard.html'), 'utf8');

const plain = (v) => JSON.parse(JSON.stringify(v));

// Two studies, apart: a formative study in January and a classroom study in March.
const STAGES = [
    { id: 'classroom-evaluation-1', data: { kind: 'platform', label: 'Classroom evaluation 1', from: '2027-03-01', to: '2027-03-31', order: 2 } },
    { id: 'formative-evaluation', data: { kind: 'platform', label: 'Formative evaluation (experts and learners)', from: '2027-01-11', to: '2027-02-12', order: 1 } },
    { id: 'PX', data: { kind: 'archive', label: 'Teacher evaluation', order: 0 } },
    { id: 'stage-undated', data: { kind: 'platform', label: 'A pilot', order: 3 } },
];
const FORMATIVE = { id: 'formative-evaluation', label: 'Formative evaluation (experts and learners)', from: '2027-01-11', to: '2027-02-12' };
const CLASSROOM = { id: 'classroom-evaluation-1', label: 'Classroom evaluation 1', from: '2027-03-01', to: '2027-03-31' };
// Midday times, so the calendar day is the same in any time zone the suite runs in.
const JAN = '2027-01-20T10:00:00.000Z';
const MAR = '2027-03-10T10:00:00.000Z';

function studyWindows() {
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SW_SRC, ctx);
    return ctx.window.MARSVET_StudyWindows;
}

// ─── 1. The module ─────────────────────────────────────────────────────────

test('the studies are the platform studies with days, in the admin\'s order', () => {
    const SW = studyWindows();
    assert.ok(SW, 'analytics/study-windows.js must define MARSVET_StudyWindows');
    assert.deepEqual(plain(SW.windowsFromStages(STAGES)), [FORMATIVE, CLASSROOM]);
    // One day set is a one-day study, as its card reads.
    assert.deepEqual(plain(SW.windowsFromStages([{ id: 'stage-a', data: { kind: 'platform', label: 'x', from: '2027-05-05' } }])),
        [{ id: 'stage-a', label: 'x', from: '2027-05-05', to: '2027-05-05' }]);
    // Both days are in the window; an unreadable date is in no study; no window holds everything.
    assert.equal(SW.inWindow(FORMATIVE, '2027-01-11T10:00:00.000Z'), true);
    assert.equal(SW.inWindow(FORMATIVE, '2027-02-12T10:00:00.000Z'), true);
    assert.equal(SW.inWindow(FORMATIVE, '2027-02-13T10:00:00.000Z'), false);
    assert.equal(SW.inWindow(FORMATIVE, 'not a date'), false);
    assert.equal(SW.inWindow(null, 'not a date'), true);
    assert.equal(SW.dayOf({ toMillis: () => Date.parse(JAN) }), '2027-01-20');
});

test('a learner seen in two studies\' days is listed, per teacher; shared days are not two studies', () => {
    const SW = studyWindows();
    const rec = (teacherUid, participant, at) => ({ teacherUid, participant, at });
    const rows = plain(SW.overlaps([
        rec('tA', 'S001', JAN), rec('tA', 'S001', MAR),          // both studies: listed
        rec('tA', 'S002', JAN), rec('tA', 'S002', JAN),          // one study twice: not listed
        rec('tB', 'S001', MAR),                                   // the same code under another teacher: another learner
        rec('tA', 'S003', '2027-06-01T10:00:00.000Z'),            // outside every study
    ], [FORMATIVE, CLASSROOM]));
    assert.deepEqual(rows, [{ teacherUid: 'tA', participant: 'S001', studies: ['formative-evaluation', 'classroom-evaluation-1'],
        firstDay: '2027-01-20', lastDay: '2027-03-10' }]);
    // Two studies set to the same days are one data collection: nobody is listed.
    const twin = { ...CLASSROOM, id: 'classroom-evaluation-2' };
    assert.deepEqual(plain(SW.overlaps([rec('tA', 'S001', MAR)], [CLASSROOM, twin])), []);
    // Fewer than two studies: nothing to check.
    assert.deepEqual(plain(SW.overlaps([rec('tA', 'S001', JAN), rec('tA', 'S001', MAR)], [FORMATIVE])), []);
});

test('a refused researchStages read offers All dates alone', async () => {
    const SW = studyWindows();
    const denied = { collection: () => ({ get: async () => { throw Object.assign(new Error('denied'), { code: 'permission-denied' }); } }) };
    assert.deepEqual(plain(await SW.readWindows(denied)), []);
    const ok = { collection: (name) => ({ get: async () => ({ docs: (name === 'researchStages' ? STAGES : [])
        .map((s) => ({ id: s.id, data: () => s.data })) }) }) };
    assert.deepEqual(plain(await SW.readWindows(ok)), [FORMATIVE, CLASSROOM]);
});

// ─── 2. The research export ────────────────────────────────────────────────

function fakeDb(data) {
    const snap = (rows) => {
        const docs = rows.map((r) => ({ id: r.id, data: () => JSON.parse(JSON.stringify(r.data)), get: (f) => r.data[f] }));
        return { empty: docs.length === 0, size: docs.length, docs, forEach: (cb) => docs.forEach(cb) };
    };
    function query(name, filters) {
        const api = {
            where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
            orderBy: () => api, limit: () => api,
            startAfter: () => ({ get: async () => snap([]) }),
            doc: (id) => ({ get: async () => {
                const row = (data[name] || []).find((r) => r.id === id);
                return { id, exists: !!row, data: () => (row ? JSON.parse(JSON.stringify(row.data)) : undefined) };
            } }),
            get: async () => snap((data[name] || []).filter((r) => filters.every(([f, op, v]) =>
                (op === '==' ? r.data[f] === v : op === '>=' ? r.data[f] >= v : r.data[f] <= v)))),
        };
        return api;
    }
    return { collection: (name) => query(name, []) };
}

const session = (id, participantId, startTime, over = {}) => ({ id, data: {
    sessionId: id, participantId, teacherUid: 'teacherA', teamId: 'T001', classId: 'C01',
    condition: 'AR_ASYMMETRIC', weekNumber: 1, scenarioId: 'week-1', startTime, ...over } });
const event = (id, sessionId, participantId, timestamp, eventType, data = {}) => ({ id, data: {
    eventId: id, sessionId, participantId, teacherUid: 'teacherA', eventType, timestamp,
    data: { locationIndex: 0, ...data } } });
const wave = (id, studentId, timepoint, timestamp, over = {}) => ({ id, data: {
    studentId, timepoint, teacherUid: 'teacherA', classId: 'C01', timestamp,
    sflcas_1: 3, sflcas_2: 2, wtc_meaning_1: 4, wtc_form_1: 4, ...over } });

function DATA() {
    return {
        teachers: [{ id: 'teacherA', data: { pseudonymousTeacherId: 'TCH1', activated: true } }],
        sessions: [
            session('s_jan', 'S001', JAN),
            session('s_mar', 'S001', MAR, { scenarioId: 'week-2', weekNumber: 2 }),
            session('s_mar2', 'S002', MAR, { scenarioId: 'week-2', weekNumber: 2 }),
        ],
        events: [
            event('e_jan', 's_jan', 'S001', JAN, 'writing_submission', { wordCount: 11 }),
            event('e_mar', 's_mar', 'S001', MAR, 'writing_submission', { wordCount: 22 }),
            event('e_mar2', 's_mar2', 'S002', MAR, 'location_visit'),
        ],
        // S001 sat T1 in January (the formative study) and again in March.
        questionnaires: [
            wave('q_jan', 'S001', 'T1', JAN, { age: 15 }),
            wave('q_mar', 'S001', 'T1', MAR, { age: 16 }),
            wave('q_mar2', 'S002', 'T1', MAR, { age: 17 }),
        ],
        paper_micro_surveys: [
            { id: 'pm_jan', data: { studentId: 'P_1a2b3c4d', stationId: 'paper_C02_W1_S1', teacherUid: 'teacherA', timestamp: JAN, speakingAmount: 2 } },
            { id: 'pm_mar', data: { studentId: 'P_1a2b3c4d', stationId: 'paper_C02_W1_S1', teacherUid: 'teacherA', timestamp: MAR, speakingAmount: 4 } },
        ],
    };
}

function researchRealm(data = DATA()) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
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
    vm.runInContext(SW_SRC, ctx);
    vm.runInContext(CREDIT, ctx);
    vm.runInContext(RAE, ctx);
    const db = fakeDb(data);
    ctx.window.FirebaseService = {
        resolveTeacherScope: async () => ({ uid: 'admin1', isAdmin: true }),
        async _scopedCollection(name) { return db.collection(name); },
    };
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return { ex, ctx };
}

test('a chosen study cuts every dated table, and the waves before their dedupe', async () => {
    const { ex } = researchRealm();
    ex.setStudyScope({ study: CLASSROOM, studies: [FORMATIVE, CLASSROOM] });
    assert.deepEqual(plain((await ex.getSessions()).map((s) => s.sessionId)).sort(), ['s_mar', 's_mar2']);
    assert.deepEqual(plain((await ex.getEvents()).map((e) => e.eventId)).sort(), ['e_mar', 'e_mar2']);
    const t1 = await ex.getPretestSurveys();
    assert.deepEqual(plain(t1.map((r) => [r.studentId, r.age, r.duplicate_wave_count])).sort(),
        [['S001', 16, 1], ['S002', 17, 1]], 'the March answer is kept, not the January one, and is not a duplicate');
    assert.deepEqual(plain((await ex.getPaperMicroSurveys()).map((r) => r.id)), ['pm_mar']);
    const main = JSON.parse(await ex.exportAnalysisMain({ format: 'json' }));
    const s1 = main.find((r) => r.student_id === 'S001');
    assert.equal(s1.avg_word_count, 22);
    assert.equal(s1.age, 16);
    const stations = JSON.parse(await ex.exportStations({ format: 'json' }));
    assert.deepEqual(plain(stations.map((r) => r.session_id)).sort(), ['s_mar', 's_mar2']);
});

test('All dates keeps today\'s export, and the overlap list ships only with two or more studies', async () => {
    const all = researchRealm();
    const before = await all.ex.exportAllTables({ format: 'json' });
    assert.ok(!Object.keys(before).some((f) => /study_overlap/.test(f)), 'no studies, no overlap file');
    assert.equal(await all.ex.exportStudyOverlap({ format: 'csv' }), null);
    const t1 = await all.ex.getPretestSurveys();
    assert.equal(t1.find((r) => r.studentId === 'S001').age, 15, 'all dates: first answer wins, as before');
    assert.equal(t1.find((r) => r.studentId === 'S001').duplicate_wave_count, 2);

    const scoped = researchRealm();
    scoped.ex.setStudyScope({ study: null, studies: [FORMATIVE, CLASSROOM] });
    const files = await scoped.ex.exportAllTables({ format: 'json' });
    const name = Object.keys(files).find((f) => /^MARSVET_study_overlap_\d{4}-\d{2}-\d{2}\.json$/.test(f));
    assert.ok(name, 'the overlap list is one of the tables');
    for (const [file, body] of Object.entries(before)) {
        assert.equal(files[file], body, `${file} is unchanged by the overlap list`);
    }
    assert.deepEqual(JSON.parse(files[name]), [
        { teacher_id: 'TCH1', student_id: 'P_1a2b3c4d', studies: 'formative-evaluation;classroom-evaluation-1', first_day: '2027-01-20', last_day: '2027-03-10' },
        { teacher_id: 'TCH1', student_id: 'S001', studies: 'formative-evaluation;classroom-evaluation-1', first_day: '2027-01-20', last_day: '2027-03-10' },
    ]);
});

test('the register names the study the files are cut to, and what holds every date', () => {
    const saved = [];
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setTimeout: (f) => f(), clearTimeout() {},
        Blob: class { constructor(parts) { saved.push(JSON.parse(parts.join(''))); } },
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(DE, ctx);
    ctx.MARSVET_downloadDiscontinuityRegister({ files: ['a.csv'] });
    ctx.MARSVET_downloadDiscontinuityRegister({ files: ['a.csv'], study: CLASSROOM });
    assert.equal(saved[0].study, undefined, 'all dates: no study key');
    assert.equal(saved[1].study.id, 'classroom-evaluation-1');
    assert.equal(saved[1].study.from, '2027-03-01');
    assert.match(saved[1].study.cut, /paper_progress, observer_codes/);
});

// ─── 3. The hub's Admin export ─────────────────────────────────────────────

function hubRealm(windows) {
    const data = DATA();
    const db = fakeDb(data);
    const downloads = [];
    const registers = [];
    const alerts = [];
    const select = { value: '', options: [{}], ownerDocument: { createElement: () => ({}) }, appendChild() {} };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        db,
        firebase: { auth: () => ({ currentUser: { uid: 'admin1' } }) },
        setTimeout: (f) => f(), clearTimeout() {},
        mvAlert: (m) => alerts.push(m),
        hubT: (key, fallback) => fallback,
        document: { getElementById: (id) => (id === 'export-study' ? select : null), createElement: () => ({ click() {} }) },
        Blob: class { constructor(parts) { downloads.push(['bundle', JSON.parse(parts.join(''))]); } },
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.currentTeacher = { uid: 'admin1', isAdmin: true };
    withMV(vm.createContext(ctx));
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(ERASURE, ctx);
    vm.runInContext(SW_SRC, ctx);
    vm.runInContext(CREDIT, ctx);
    vm.runInContext(DE, ctx);
    ctx.DataExport.downloadFile = (content, name) => downloads.push([name, content]);
    const de = ctx.DataExport;
    const real = de.exportAllTables.bind(de);
    de.exportAllTables = (format, rows, options) => { downloads.push(['merged', rows]); return real(format, rows, options); };
    ctx.MARSVET_downloadDiscontinuityRegister = (opts) => registers.push(opts);
    ctx.FirebaseService = { constructor: { _isE2eProbe: () => false } };
    const consts = HUB.match(/const ADMIN_EXPORT_READ_TTL_MS = [^\n]+\n\s*const adminExportReads = new Map\(\);/);
    vm.runInContext([
        consts[0],
        HUB.slice(HUB.indexOf('function adminExportRead(query, read) {'), HUB.indexOf('async function exportDataCSV() {')),
        fn(HUB, 'scopeResearchQuery'), fn(HUB, 'fetchOwnedPaperProgress'), fn(HUB, 'fetchIdCrosswalk'),
        fn(HUB, 'buildMergedSessionsForExport'), fn(HUB, 'dropE2eProbesForExport'),
        fn(HUB, 'exportDataCSV'), fn(HUB, 'exportDataJSON'),
        'globalThis.exportDataCSV = exportDataCSV; globalThis.exportDataJSON = exportDataJSON;',
        'globalThis.loadExportStudies = loadExportStudies;',
    ].join('\n'), ctx);
    const stagesDb = { collection: () => ({ get: async () => ({ docs: windows.map((w, order) => ({ id: w.id,
        data: () => ({ kind: 'platform', label: w.label, from: w.from, to: w.to, order }) })) }) }) };
    return { ctx, select, downloads, registers, alerts, stagesDb };
}

test('the hub\'s Admin export cuts its tables to the chosen study and lists the learners seen in two', async () => {
    const h = hubRealm([FORMATIVE, CLASSROOM]);
    await h.ctx.MARSVET_StudyWindows.load(h.stagesDb);
    h.select.value = 'formative-evaluation';
    await h.ctx.exportDataCSV();
    const merged = h.downloads.find(([n]) => n === 'merged')[1];
    assert.deepEqual(plain(merged.map((r) => r.session.sessionId)), ['s_jan']);
    const csv = (prefix) => (h.downloads.find(([n]) => n.startsWith(prefix)) || [])[1];
    assert.match(csv('questionnaires_'), /\n/);
    assert.equal(csv('questionnaires_').split('\n').length, 2, 'the January answer alone');
    assert.match(csv('study_overlap_'), /^teacher_id,student_id,studies,first_day,last_day\n/);
    assert.match(csv('study_overlap_'), /S001,formative-evaluation;classroom-evaluation-1,2027-01-20,2027-03-10/);
    assert.equal(h.registers[0].study.id, 'formative-evaluation');
    assert.equal(h.registers[0].files.length, 8);
    assert.match(h.alerts[0], /CSV files: 8, plus the register/);

    await h.ctx.exportDataJSON();
    const bundle = h.downloads.filter(([n]) => n === 'bundle').pop()[1];
    assert.equal(bundle.exportMetadata.study.id, 'formative-evaluation');
    assert.equal(bundle.study_overlap.length, 2);
    assert.ok(bundle.exportMetadata.tables.includes('study_overlap'));
});

test('on All dates with no studies the hub exports as before: seven files, nothing cut', async () => {
    const h = hubRealm([]);
    await h.ctx.MARSVET_StudyWindows.load(h.stagesDb);
    await h.ctx.exportDataCSV();
    const merged = h.downloads.find(([n]) => n === 'merged')[1];
    assert.equal(merged.length, 3);
    assert.ok(!h.downloads.some(([n]) => /^study_overlap_/.test(n)));
    assert.equal(h.registers[0].files.length, 7);
    assert.equal(h.registers[0].study, null);
    assert.match(h.alerts[0], /CSV files: 7, plus the register/);
    await h.ctx.exportDataJSON();
    assert.equal(h.alerts.length, 2);
    for (const said of h.alerts) {
        assert.match(said, /\. The paper progress log \(paper_progress\) holds only the classes of your own account\./,
            'the administrator is told which table is not every teacher\'s');
    }
});

// ─── 4. The panels ─────────────────────────────────────────────────────────

test('both panels carry a labelled study selector and load the module before the exports', () => {
    const hubHtml = read('ar-app/hub.html');
    assert.match(hubHtml, /<label for="export-study"[^>]*data-i18n="hub\.admin\.export\.study\.label">Study<\/label>/);
    assert.match(hubHtml, /<select id="export-study" aria-describedby="export-study-hint"/);
    assert.match(hubHtml, /<option value="" data-i18n="hub\.admin\.export\.study\.all">All dates<\/option>/);
    assert.match(TD, /<label for="research-study"[^>]*>\$\{tdT\('td\.research\.study\.label'\)\}<\/label>/);
    assert.match(TD, /<select id="research-study" aria-describedby="research-study-hint"/);
    for (const [page, src] of [['hub.html', hubHtml], ['teacher-dashboard.html', read('ar-app/analytics/teacher-dashboard.html')]]) {
        const at = (name) => src.search(new RegExp(`<script src="[^"]*${name.replace('.', '\\.')}"`));
        assert.ok(at('study-windows.js') > -1, page);
        assert.ok(at('study-windows.js') < at('data-export.js'), page);
    }
    // The hub fills its selector when the Admin tab opens, for the designated
    // admin only: an admin the owner promoted reads none of researchStages.
    assert.match(HUB, /if \(typeof loadExportStudies === 'function' && window\.currentTeacher\?\.isDesignatedAdmin === true\) loadExportStudies\(\);/);
    // The dashboard asks the account's claim before it reads.
    assert.match(TD, /SW\.mayRead\(\)\.then\(\(ok\) => \(ok \? SW\.load\(db\) : \[\]\)\)/);
});
