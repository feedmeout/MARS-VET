/**
 * A teacher has two classes. Both have a Team 1 and both play the same story.
 * Trace the numbers on the dashboard and in its downloads to their sessions.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, hubSource, fn, loadFn, loadUmd } from './source.mjs';
import { loadXlsxMV, linesOf } from './xlsx.mjs';

const src = repoSource('ar-app/analytics/teacher-dashboard.html');

function dashboard(rows, decisions = []) {
    const cells = {};
    const get = id => (cells[id] || (cells[id] = { style: {} }));
    const db = { collection: () => ({ get: async () => ({ docs: decisions.map(d => ({ id: d.id, data: () => d })) }) }) };
    const ctx = vm.createContext({
        console, ACTIVE_WINDOW_MS: 600000, window: { MARSVET_downloadDiscontinuityRegister() {} },
        document: { getElementById: get }, get, isLADemoModeEnabled: () => false,
        firebase: { apps: [{}], firestore: () => db, auth: () => ({ currentUser: { uid: 'teacher' } }) },
        MV: loadXlsxMV(file => { ctx.gradeFile = linesOf(file.rows).join('\n'); }), tdT: k => k, tdNumber: String, tdRoleName: String, tdStoriesHtml: () => '',
        escapeHtml: String, gatherAllSessionData: async () => rows,
    });
    const functions = ['isPracticeSession', 'scoredSessions', 'isFixtureTeam', 'realSessions', 'sessionLeft',
        'sessionLastActivityMs', 'isSessionLive', 'groupByTeam', 'wordCountForSubmission', 'newestReports',
        'stationsPerScenario', 'isStudentAction', 'calculateGreekGrade', 'computeTeamGradeMetrics',
        'getGradeLabel', 'getGradeClass', 'updateStats', 'updateTeamTable', 'updateGradesTable',
        'fetchManualTeamGrades', 'exportGrades', 'updateStorytellingMetrics',
        'updateWritingQualityIndicator', 'updateLanguageLearningMetrics', 'updateCharts', 'tdStationLabels',
        'updateScaffolding', 'updateCollaborativeMetrics'];
    if (src.includes('function dashboardTeamKey(')) functions.push('dashboardTeamKey', 'teamCodeWhereNeeded');
    vm.runInContext(functions.map(name => fn(src, name)).join('\n'), ctx);
    return ctx;
}

const now = new Date().toISOString();
const report = (locationIndex, wordCount = 150, data = {}, timestamp = now) => ({
    eventType: 'writing_submission', timestamp, data: { locationIndex, wordCount, ...data }
});
const session = (teamId, className, events = [], extra = {}) => ({
    session: { teamName: 'Team 1', teamId, className, participantId: 'S' + className, scenarioId: 'hvac-01',
        startTime: now, teacherUid: 'teacher', ...extra }, events
});
const paired = [
    session('T001', 'B2', [report(0), report(1), { eventType: 'scenario_completion', timestamp: now }]),
    session('T002', 'B9', [report(0, 30)]),
];
const mark = (teamId, grade) => ({ teacherUid: 'teacher', team: 'Team 1', teamId, grade, scenarioId: 'hvac-01', locationIndex: 0 });

test('same-named teams have independent completion, live rows and grades', () => {
    for (const data of [paired, paired.map(d => ({ ...d, session: { ...d.session, teamId: null } }))]) {
        const d = dashboard(data);
        d.updateStats(data);
        assert.equal(d.get('stat-active-teams').textContent, 2);
        assert.equal(d.get('stat-completion').textContent, '50%');
        assert.equal(d.get('stat-words-written').textContent, '330');
        d.updateTeamTable(data);
        d.updateGradesTable(data);
        for (const table of ['team-table-body', 'grades-table-body']) {
            const html = d.get(table).innerHTML;
            assert.equal(html.split('<tr>').length - 1, 2);
            assert.match(html, /B2/);
            assert.match(html, /B9/);
        }
        const metrics = d.computeTeamGradeMetrics(data);
        assert.deepEqual(Array.from(metrics, m => [m.completionPct, m.writingScore, m.grade]), [[100, 100, 15], [50, 20, 6]]);
    }
});

test('the class identifies a team on its own and matching labels still distinguish two teams', () => {
    const first = session('demo-team-A', 'B2', [report(0)]);
    const second = session('demo-team-B', 'B2', [report(1)]);
    const d = dashboard([]);
    for (const data of [[first], [first, second]]) {
        d.updateTeamTable(data);
        d.updateGradesTable(data);
        for (const table of ['team-table-body', 'grades-table-body']) {
            const html = d.get(table).innerHTML;
            assert.match(html, /B2/);
            if (data.length === 1) assert.doesNotMatch(html, /demo-team-/);
            else {
                assert.match(html, /demo-team-A/);
                assert.match(html, /demo-team-B/);
            }
        }
    }
});

test('two grades on the same station follow their team ids in the gradebook', async () => {
    for (const data of [paired, [...paired].reverse()]) {
        const d = dashboard(data, [mark('T001', '17/20'), mark('T002', '12/20')]);
        await d.exportGrades();
        const lines = d.gradeFile.trim().split('\n');
        assert.equal(lines.length, 3);
        assert.match(lines.find(s => s.includes('B2')), /,2,100,100,0,15,.*,17\/20,teacher,/);
        assert.match(lines.find(s => s.includes('B9')), /,1,50,20,0,6,.*,12\/20,teacher,/);
    }
});

test('a grade keyed only by name needs a single match', async () => {
    const teacher = [mark(null, '13/20')];
    const both = dashboard(paired, teacher);
    await both.exportGrades();
    assert.doesNotMatch(both.gradeFile, /13\/20/);
    const one = dashboard([paired[0]], teacher);
    await one.exportGrades();
    assert.match(one.gradeFile, /13\/20/);
    const other = dashboard([paired[0]], [mark('T002', '12/20')]);
    await other.exportGrades();
    assert.doesNotMatch(other.gradeFile, /12\/20/);
});

test('progress covers all the stories named on the row, once each, including a new start', () => {
    const next = events => session('T001', 'B2', events, { scenarioId: 'hvac-02' });
    const data = [paired[0], next([])];
    const d = dashboard(data);
    const render = () => {
        d.updateTeamTable(data);
        return d.get('team-table-body').innerHTML;
    };
    assert.match(render(), /50% \(2\/4 /);
    assert.doesNotMatch(render(), /td.status.completed/);
    data.push(next([report(0)]), next([report(0)]));
    assert.match(render(), /75% \(3\/4 /);
    data.push(next([report(1), { eventType: 'scenario_completion' }]));
    assert.match(render(), /100% \(4\/4 /);
    assert.match(render(), /td.status.completed/);
});

test('the open session itself needs a recent signal for a team to be online', () => {
    const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
    const earlier = session('T001', 'B2', [], { startTime: ago(40), lastActivityAt: ago(35) });
    const recent = session('T001', 'B2', [{ eventType: 'session_end', timestamp: ago(1) }],
        { startTime: ago(25), endTime: ago(1) });
    const d = dashboard([]);
    const count = () => {
        d.updateStats([earlier, recent]);
        return d.get('stat-active-teams').textContent;
    };
    assert.equal(count(), 0);
    earlier.session.lastActivityAt = ago(3);
    assert.equal(count(), 1);
    recent.session.endTime = null;
    recent.events = [];
    assert.equal(count(), 1);
});

test('the story arc has one finish per team and story, even when four phones finish', () => {
    const data = [paired[0], ...['navigator', 'critic', 'narrator'].map(role =>
        session('T001', 'B2', [{ eventType: 'scenario_completion' }], { role }))];
    const d = dashboard(data);
    d.updateStorytellingMetrics(data);
    const bar = n => d.get('narrative-bar-' + n).style.height;
    assert.equal(bar(1), '70px');
    assert.equal(bar(2), '70px');
    assert.equal(bar(4), '70px');
    d.updateStorytellingMetrics([...data, paired[1]]);
    assert.equal(bar(1), '70px');
    assert.equal(bar(4), '35px');
});

test('a later hand-in replaces the earlier vocabulary, including terms no longer used', () => {
    const first = session('T001', 'B2', [report(0, 40, {
        professionalVocabCount: 4, professionalVocabRatio: 0.1, typeTokenRatio: 0.8,
        professionalTermsUsed: ['valve', 'motor']
    }, '2026-10-19T10:00:00Z')]);
    const second = session('T001', 'B2', [report(0, 60, {
        professionalVocabCount: 3, professionalVocabRatio: 0.05, typeTokenRatio: 0.4,
        professionalTermsUsed: ['valve', 'gauge']
    }, '2026-10-26T10:00:00Z')]);
    for (const data of [[first, second], [second, first]]) {
        const d = dashboard(data);
        d.updateLanguageLearningMetrics(data);
        assert.equal(d.get('stat-prof-vocab-count').textContent, 3);
        assert.equal(d.get('stat-prof-vocab-ratio').textContent, '5%');
        assert.equal(d.get('stat-type-token-ratio').textContent, '0.40');
        assert.equal(d.get('stat-unique-prof-terms').textContent, 2);
        assert.doesNotMatch(d.get('prof-vocab-terms').innerHTML, /motor/);
    }
});

test('the submission still shows the hub grade after a replay changes the first document', async () => {
    const original = { ...report(0), eventId: 'ev_7', id: 'z7' };
    const replay = { ...original, id: 'a7' };
    const teacher = { ...mark('T001', '17/20'), id: 'z7' };
    const row = events => session('T001', 'B2', events, { sessionId: 'run' });
    for (const local of [[], [row([{ ...original, id: undefined }])]]) {
        const d = dashboard([], [teacher]);
        d.window.FirebaseService = { getAllSessionsWithEvents: async () => [row([replay, original])] };
        d.readLocalSessionData = () => local;
        d.stripDemoSessions = v => v;
        d.renderSubmissions = data => { d.submissions = data; };
        for (const name of ['mergeEventArrays', 'gatherAllSessionData', 'loadSubmissions']) {
            vm.runInContext(fn(src, name), d);
        }
        await d.loadSubmissions();
        assert.equal(d.submissions.length, 1);
        assert.equal(d.submissions[0].teacherGrade, '17/20');
    }
});

// Fails against the unmodified tree: the test below.
test('a team that has sent every report is complete, whoever ended the lesson', () => {
    // End, or the clock, records no scenario_completion; the reports can come from two phones.
    const ended = [session('T001', 'B2', [report(0)], { role: 'recorder' }), session('T001', 'B2', [report(1)], { role: 'critic' })];
    const rate = (data) => { const d = dashboard(data); d.updateStats(data); return d.get('stat-completion').textContent; };
    assert.equal(rate(ended), '100%');
    assert.equal(rate([...ended, paired[1]]), '50%', 'one report of two is not all of them');
    const twice = [session('T001', 'B2', [report(0), report(0)]), session('T001', 'B2', [report(1)], { scenarioId: 'hvac-02' })];
    assert.equal(rate(twice), '0%', 'neither one station twice nor one station of each story');
});

// Fails against the unmodified tree: the test below.
test('vocabulary variety has a decimal comma on the Greek page, and two decimals in both languages', () => {
    const data = [session('T001', 'B2', [report(0, 40, { typeTokenRatio: 0.8 })])];
    const shown = (TD_LANG) => {
        const d = dashboard(data);
        Object.assign(d, { TD_LANG, Date });
        d.window.MarsI18n = { locale: () => 'en', formatNumber: (n, extra) => Number(n).toLocaleString('el-GR', extra) };
        vm.runInContext(['tdLocale', 'tdNumber'].map(n => fn(src, n)).join('\n'), d);
        d.updateLanguageLearningMetrics(data);
        return d.get('stat-type-token-ratio').textContent;
    };
    assert.equal(shown('el'), '0,80');
    assert.equal(shown('en'), '0.80');
});

// Fails against the unmodified tree: the test below.
test('the Support column gives the level the team had at the station', async () => {
    const chose = (level, locationIndex, timestamp) => ({ eventType: 'scaffolding_selection', timestamp, data: { level, locationIndex } });
    const rows = [
        session('T001', 'B2', [report(0, 90, {}, '2026-12-01T09:20:00Z'), report(1, 90, {}, '2026-12-01T09:40:00Z')]),
        // Every device of the team logs it; "Add scaffolding" raised station 2 before the report, station 1 after it.
        session('T001', 'B2', [chose('low', 0, '2026-12-01T09:10:00Z'), chose('low', 1, '2026-12-01T09:25:00Z'),
            chose('high', 1, '2026-12-01T09:30:00Z'), chose('high', 0, '2026-12-01T09:50:00Z')], { role: 'critic' }),
        session('T002', 'B9', [report(0, 90, {}, '2026-12-01T09:15:00Z')]),
        session('T002', 'B9', [chose('high', 0, '2026-12-01T09:00:00Z')], { scenarioId: 'hvac-02' }),
    ];
    const d = dashboard(rows);
    d.renderSubmissions = data => { d.submissions = data; };
    vm.runInContext(fn(src, 'loadSubmissions'), d);
    await d.loadSubmissions();
    const level = Object.fromEntries(d.submissions.map(s => [s.timestamp.slice(11, 16), s.scaffoldingLevel]));
    assert.deepEqual(level, { '09:20': 'low', '09:40': 'high', '09:15': 'unknown' }, 'another story of a team says nothing of the report');
});

// Without the credit in loadSubmissions the role reads 'narrator': the phone
// that logged the report, not the Recorder who sent it.
test('the submissions list names the role of the student who sent the report', async () => {
    const sent = { ...report(0, 90, { recorderStudentId: 'S001', pendingSubmissionId: 'T001__hvac-01__loc0' },
        '2026-12-01T09:20:00Z'), sessionId: 'theirs', participantId: 'S003' };
    const at = { startTime: '2026-12-01T09:00:00Z', scenarioId: 'hvac-01' };
    const rows = [
        session('T001', 'B2', [sent], { ...at, sessionId: 'theirs', participantId: 'S003', role: 'narrator' }),
        session('T001', 'B2', [], { ...at, sessionId: 'own', participantId: 'S001', role: 'recorder' }),
    ];
    const d = dashboard(rows);
    d.window.MARSVET_ReportCredit = loadUmd('ar-app/analytics/report-credit.js').MARSVET_ReportCredit;
    d.renderSubmissions = data => { d.submissions = data; };
    vm.runInContext(fn(src, 'loadSubmissions'), d);
    await d.loadSubmissions();
    assert.deepEqual(Array.from(d.submissions, s => s.role + ' ' + s.wordCount), ['recorder 90']);
});

test('unread activity is not a failing grade on screen or in a fresh file', async () => {
    const unloaded = { ...session('T001', 'B2', [], { sessionId: 'old', scenarioId: 'hvac-02' }), eventsComplete: false };
    const rows = [unloaded, { ...paired[1], session: { ...paired[1].session, sessionId: 'other' } }];
    const d = dashboard(rows, [mark('T001', '17/20')]);
    d.window.FirebaseService = { getAllSessionsWithEvents: async () => rows };
    d.readLocalSessionData = () => [];
    d.stripDemoSessions = v => v;
    for (const name of ['mergeEventArrays', 'gatherAllSessionData']) vm.runInContext(fn(src, name), d);
    await d.exportGrades();
    const lines = d.gradeFile.trim().split('\n');
    assert.match(lines[1], /,1,1,,,,,,.*,17\/20,teacher,/);
    assert.match(lines[2], /,1,1,1,50,20,0,6,/);
    d.updateGradesTable(rows);
    d.updateTeamTable(rows);
    d.updateStats(rows);
    assert.doesNotMatch(d.get('grades-table-body').innerHTML, />1\/20</);
    assert.match(d.get('grades-table-body').innerHTML, /td\.grade\.incomplete/);
    assert.match(d.get('team-table-body').innerHTML, /td\.grade\.incomplete/);
    assert.equal(d.get('stat-completion').textContent, '—');
    assert.equal(d.get('activity-limits').hidden, false);
    assert.equal(d.computeTeamGradeMetrics([paired[0], unloaded])[0].grade, null);
    unloaded.eventsComplete = true;
    d.updateStats(rows);
    assert.equal(d.get('activity-limits').hidden, true);
    assert.equal(d.get('stat-completion').textContent, '0%');
    await d.exportGrades();
    assert.match(d.gradeFile, /,1,1,0,0,0,0,1,/);
});

test('no observations leave a rate empty, observed zeros still count', () => {
    const d = dashboard([]);
    d.writingChart = { data: { datasets: [{}, {}] }, update() {} };
    d.roleChart = { data: { datasets: [{}] }, update() {} };
    d.updateStats([]);
    d.updateLanguageLearningMetrics([]);
    d.updateScaffolding([]);
    d.updateCollaborativeMetrics([]);
    for (const id of ['stat-avg-time', 'stat-completion', 'stat-prof-vocab-ratio', 'stat-type-token-ratio',
        'scaffold-high', 'role-access-navigator-pct']) assert.equal(d.get(id).textContent, '—', id);
    const rows = [session('T001', 'B2', [
        report(0, 60, { timeSpentSeconds: 240, professionalVocabRatio: 0, typeTokenRatio: 0.6 }),
        { eventType: 'scaffolding_selection', data: { level: 'low' } },
        { eventType: 'cases_exclusive_info_viewed', data: { role: 'critic' } }
    ]), session('T002', 'B9', [report(0, 90)])];
    d.updateLanguageLearningMetrics(rows);
    d.updateScaffolding(rows);
    d.updateCollaborativeMetrics(rows);
    for (const id of ['stat-prof-vocab-ratio', 'scaffold-high', 'role-access-navigator-pct']) {
        assert.equal(d.get(id).textContent, '0%', id);
    }
    d.updateCharts(rows);
    assert.deepEqual([...d.writingChart.data.datasets[1].data], [4, null]);
    rows[1].events[0].data.timeSpentSeconds = 0;
    d.updateCharts(rows);
    assert.deepEqual([...d.writingChart.data.datasets[1].data], [2, null]);
});

test('average station time combines repeated visits before averaging', () => {
    const duration = (locationIndex, durationSeconds, minute) => ({
        eventType: 'location_duration', data: { locationIndex, durationSeconds },
        timestamp: new Date(Date.parse(now) + minute * 60000).toISOString()
    });
    const data = [session('T001', 'B2', [duration(0, 240, 4), duration(1, 180, 7), duration(0, 120, 9)])];
    const d = dashboard(data);
    d.window.ResearchAnalyticsExport = loadUmd('ar-app/analytics/research-analytics-export.js').ResearchAnalyticsExport;
    d.tdT = k => k === 'td.kpi.avgTimeFmt' ? '{n}m' : k;
    d.updateStats(data);
    assert.equal(d.get('stat-avg-time').textContent, '5m');
});

test('a demo-only dashboard keeps sample rows out of both the bundle and the study cut', () => {
    const d = dashboard([]);
    const store = new Map();
    const localStorage = { getItem: key => store.get(key) || null };
    const exportWin = loadUmd(['ar-app/js/shared/mv-core.js', 'ar-app/js/pseudonymised-ids.js',
        'ar-app/analytics/study-windows.js', 'ar-app/analytics/report-credit.js', 'ar-app/analytics/data-export.js'],
    { localStorage, console: { log() {}, warn() {}, error() {} } });
    d.localStorage = localStorage;
    d.safeParseStored = exportWin.safeParseStored;
    d.LA_DEMO_IDS_KEY = 'la_demo_session_ids';
    const sample = session('T001', '001', [report(0)], { sessionId: 'demo_1', startTime: now });
    const real = session('T002', '002', [report(1)], { sessionId: 'real', startTime: '2026-03-10T09:00:00Z' });
    store.set(d.LA_DEMO_IDS_KEY, '["demo_1"]');
    store.set('la_session_demo_1', JSON.stringify(sample));
    store.set('la_session_real', JSON.stringify(real));
    store.set('la_sessions', '["demo_1"]');
    for (const name of ['visibleLocalSessionIds', 'readLocalSessionData', 'stripDemoSessions', 'getExportSessions']) {
        vm.runInContext(fn(src, name), d);
    }
    const bundle = study => JSON.parse(exportWin.DataExport.exportAllTables('json',
        exportWin.MARSVET_StudyWindows.cutRecords(d.getExportSessions(), study)));
    for (const merged of [[], [sample]]) {
        d._lastMergedData = merged;
        assert.equal(bundle().session_log.length, 0);
        assert.equal(bundle().learning_analytics.length, 0);
    }
    d._lastMergedData = [];
    store.set('la_sessions', '["demo_1","real"]');
    assert.equal(bundle().session_log.length, 1);
    assert.equal(bundle({ from: '2026-04-01', to: '2026-04-02' }).session_log.length, 0);
});

// Fails against the unmodified tree: the test below.
test('Demo lists the sample reports with the level of each, and the gradebook leaves them out', async () => {
    const d = dashboard([]);
    d.LA_DEMO_IDS_KEY = 'la_demo_session_ids';
    d.localStorage = { getItem: () => '["demo_1"]' };
    d.readLocalSessionData = () => [session('T001', 'B2',
        [{ eventType: 'scaffolding_selection', timestamp: now, data: { level: 'high', locationIndex: 0 } }, report(0)], { sessionId: 'demo_1' })];
    d.renderSubmissions = data => { d.submissions = data; };
    for (const name of ['stripDemoSessions', 'mergeEventArrays', 'gatherAllSessionData', 'loadSubmissions']) vm.runInContext(fn(src, name), d);
    for (const remote of [undefined, { getAllSessionsWithEvents: async () => [session('T002', 'B9', [report(1)], { sessionId: 'real' })] }]) {
        d.window.FirebaseService = remote;
        await d.loadSubmissions();
        assert.equal(d.submissions.length, remote ? 2 : 1);
        assert.equal(d.submissions.find(s => s.sessionId === 'demo_1').scaffoldingLevel, 'high');
        await d.exportGrades();
        assert.equal(d.gradeFile.trim().split('\n').length, remote ? 2 : 1, 'no sample team among the grades');
    }
});

test('sharing once leaves the two roles that opened their own evidence at one view apiece', () => {
    const d = dashboard([]);
    const read = role => ({ eventId: role, eventType: 'cases_exclusive_info_viewed', data: { role, locationIndex: 0 } });
    const shared = { eventId: 'share', eventType: 'cases_info_sharing', data: { role: 'navigator', locationIndex: 0 } };
    const story = { eventId: 'story', eventType: 'rashomon_sharing', data: { role_shared: 'navigator', location_index: 0 } };
    d.updateCollaborativeMetrics([session('T001', 'B2', [read('navigator'), shared, story, { ...shared }]),
        session('T001', 'B2', [read('critic')])]);
    assert.equal(d.get('role-access-navigator-pct').textContent, '50%');
    assert.equal(d.get('role-access-critic-pct').textContent, '50%');
    assert.equal(d.get('stat-info-shares').textContent, 1);
    d.updateCollaborativeMetrics([session('T001', 'B2', [shared, story])]);
    assert.equal(d.get('role-access-navigator-pct').textContent, '—');
    assert.equal(d.get('stat-info-shares').textContent, 1);
});

test('the lesson the window cuts part way is in no grade, and the merges keep its mark', async () => {
    const whole = session('T001', 'B2', [report(0), report(1), { eventType: 'scenario_completion', timestamp: now }]);
    // Station 1 of this story was reported in a session outside the window.
    const rest = { ...session('T001', 'B2', [report(1, 30)], { scenarioId: 'hvac-02' }), cut: true };
    const d = dashboard([whole, rest]);
    const grade = (rows) => Array.from(d.computeTeamGradeMetrics(d.scoredSessions(rows)), (m) => [m.completionPct, m.grade]);
    assert.deepEqual(grade([whole, rest]), grade([whole]));
    assert.equal(grade([whole, rest])[0][0], 100);
    d.updateTeamTable([whole, rest]);
    assert.match(d.get('team-table-body').innerHTML, /2\/2/);
    d.updateStats([whole, rest]);
    assert.equal(d.get('stat-words-written').textContent, '300');
    // The table has no row for the lesson, so the figure above it counts it no more.
    assert.equal(d.get('stat-total-sessions').textContent, 1);

    const ctx = vm.createContext({ console, readLocalSessionData: () => [], stripDemoSessions: (x) => x,
        localStorage: { getItem: () => null, removeItem() {} },
        window: { FirebaseService: { getAllSessionsWithEvents: async () => [{ session: { sessionId: 'a' }, events: [], cut: true }] } } });
    vm.runInContext(['mergeEventArrays', 'gatherAllSessionData', 'mergeLocalAndRemote'].map((n) => fn(src, n)).join('\n'), ctx);
    assert.equal((await ctx.gatherAllSessionData())[0].cut, true, 'the gradebook file');
    assert.equal(ctx.mergeLocalAndRemote([], [{ session: { sessionId: 'a' }, events: [], cut: true }])[0].cut, true, 'the page');
});

// The gradebook left out a team whose only lesson in the window is the one cut
// part way, and with it the grade its teacher gave by hand. Fails against the
// unmodified tree: the file has the row of T001 alone.
test('a grade given by hand is in the gradebook of a team whose only lesson the window cuts', async () => {
    const cut = (...args) => ({ ...session(...args), cut: true });
    const rows = [
        session('T001', 'B2', [report(0), report(1)]),
        cut('T001', 'B2', [report(1, 30)], { scenarioId: 'hvac-02' }),
        cut('T002', 'B9', [report(1, 30)]),
        cut('T003', 'B7', [report(1, 30)]),
        cut('T004', 'B5', [report(1, 30)], { scenarioId: 'week0-training' }),
    ];
    const d = dashboard(rows, [mark('T001', '18'), mark('T002', '17'), mark('T004', '16')]);
    await d.exportGrades();
    const lines = d.gradeFile.trim().split('\n').slice(1);
    assert.equal(lines.length, 2, 'no row for a team without a grade, nor for the training lesson');
    assert.match(lines[0], /^Team 1 · B2,1,1,2,100,100,\d+,[\d.]+,[^,]+,18,teacher,/, 'the cut lesson adds nothing to a team with a whole one');
    assert.match(lines[1], /^Team 1 · B9,,,,,,,,td\.grade\.incomplete,17,teacher,/);
});

// An older grade carries the team's name and no code. Two teams of that name
// are still two when the window cuts the only lesson of one of them.
test('a grade by name alone goes to neither of two teams, also where the window cuts the lesson of one', async () => {
    const rows = [session('T001', 'B2', [report(0)]), { ...session('T002', 'B9', [report(0)]), cut: true }];
    const d = dashboard(rows, [mark(null, '17')]);
    await d.exportGrades();
    assert.equal(d.gradeFile.trim().split('\n').length, 2);
    assert.ok(!d.gradeFile.includes(',17,'));
});

// The badge above the table counted a team whose only lesson in the window is
// the one cut part way, and the table had no row for it. Fails against the
// unmodified tree: 1 of 1.
test('the teams of the header are the rows of the table, also where the window cuts a lesson', () => {
    const rows = [session('T001', 'B2', [report(0)]), { ...session('T002', 'B9', [report(1)], { startTime: '2026-11-02T08:00:00.000Z' }), cut: true }];
    const d = dashboard(rows);
    d.updateStats(rows);
    d.updateTeamTable(rows);
    assert.equal(d.get('team-table-body').innerHTML.split('<tr>').length - 1, 1);
    assert.equal(d.get('teams-online-2').textContent, '1 td.team.teamOnline');
});

// A story from the hub's wizard has two stations and one report, at the last.
// Analytics expected two, so a team that had sent everything stood at 50% and
// lost 4 of the 20 points of its calculated grade. With the page's old code the
// first test fails and the second passes (25 Dec 2026).
const { SCENARIOS_DATA } = loadUmd(['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']);
const hub = (own = []) => {
    const scope = { SCENARIOS_DATA: { ...SCENARIOS_DATA, 'subj-lab': { scenarios: own } } };
    scope.sbFindScenario = loadFn(hubSource(), 'sbFindScenario', scope);
    return { hubStoryReports: loadFn(hubSource(), 'hubStoryReports', scope) };
};
async function figures(data, parent) {
    const d = dashboard(data);
    d.window.parent = parent;
    d.updateStats(data);
    d.updateTeamTable(data);
    d.updateGradesTable(data);
    await d.exportGrades();
    return { done: d.get('stat-completion').textContent, table: d.get('team-table-body').innerHTML,
        grades: d.get('grades-table-body').innerHTML, file: d.gradeFile, marks: Array.from(d.computeTeamGradeMetrics(data), m => [m.completionPct, m.grade]) };
}

test('a team that sent the one report of its teacher’s story has finished, on the page and in the gradebook', async () => {
    const lab = { id: 'custom-lab', locations: [{ id: 'a' }, { id: 'b', writingTask: {} }] };
    const played = (scenarioId, ...stations) => session('T001', 'B2', stations.map(n => report(n)), { scenarioId });
    const own = await figures([played('custom-lab', 1)], hub([lab]));
    assert.equal(own.done, '100%');
    assert.match(own.table, /100% \(1\/1 /);
    assert.deepEqual(own.marks, [[100, 15]]);
    assert.match(own.file, /,1,100,100,0,15,/);
    const both = await figures([played('custom-lab', 1), played('hvac-refrigeration-01', 0)], hub([lab]));
    assert.match(both.table, /67% \(2\/3 /, 'one report of the lab and two of the ready story');
    assert.deepEqual(both.marks, [[67, 13]]);
    const deleted = await figures([played('custom-lab', 1)], hub());
    assert.deepEqual([deleted.done, deleted.marks], ['0%', [[50, 11]]], 'a story the hub no longer holds counts as before');
});

// An administrator's hub holds neither a colleague's own story nor one that was
// deleted since: both counted two reports whatever the story asks for. The
// session says it now (la-module.js _storyReports).
test('a colleague’s story and a deleted one count the reports that the lesson’s own record names', async () => {
    const asks = (n, stations, extra) => session('T001', 'B2',
        [{ eventType: 'session_start', timestamp: now, data: { storyReports: n } }, ...stations.map(s => report(s))],
        { scenarioId: 'custom-far', ...extra });
    const pcts = async (rows, own) => { const f = await figures(rows, own); return [f.done, f.marks.map(m => m[0])]; };
    for (const [n, sent] of [[1, [1]], [2, [0, 1]], [3, [0, 1, 2]]]) {
        assert.deepEqual(await pcts([asks(n, sent)], hub()), ['100%', [100]], n + ' asked, ' + n + ' sent');
        assert.deepEqual((await pcts([asks(n, sent.slice(1))], hub()))[1], [Math.round((n - 1) / n * 100)], 'one is missing');
        const page = await figures([asks(n, sent)], hub());
        assert.match(page.table, new RegExp(`100% \\(${n}/${n} `));
        assert.ok(page.marks.every(m => Number.isInteger(m[1]) && m[1] >= 1), 'the calculated grade is there');
    }
    // Each phone of the team has a session, and not every one knows (the AR page).
    const silent = session('T001', 'B2', [report(1)], { scenarioId: 'custom-far', participantId: 'S9' });
    assert.deepEqual(await pcts([silent, asks(1, [])], hub()), ['100%', [100]]);
    // Edited after the lesson: the lesson counts as it was played, the last time.
    const later = { id: 'custom-far', locations: [{ id: 'a', writingTask: {} }, { id: 'b', writingTask: {} }] };
    assert.deepEqual(await pcts([asks(1, [1])], hub([later])), ['100%', [100]]);
    const old = { startTime: '2026-10-01T08:00:00.000Z' };
    assert.deepEqual((await pcts([asks(1, [1], old), asks(2, [1])], hub()))[1], [50]);
});

test('no figure of a ready story depends on who answers', async () => {
    const ids = [...new Set(Object.values(SCENARIOS_DATA).flatMap(b => b.scenarios.map(s => s.id)))];
    assert.equal(ids.length, 15);
    const rows = ids.flatMap((scenarioId, i) => [[], [0], [1], [0, 1]].map((sent, k) =>
        session('T' + i + k, 'B2', sent.map(n => report(n, 40 + 30 * n)), { scenarioId, teamName: 'Team ' + i + k })));
    const oneTeam = ids.map((scenarioId, i) => session('T001', 'B2', [report(0), ...(i % 2 ? [report(1)] : [])], { scenarioId }));
    for (const data of [...rows.map(r => [r]), rows, oneTeam]) {
        const before = await figures(data, undefined);
        assert.deepEqual(await figures(data, hub()), before, data[0].session.scenarioId);
        assert.ok(before.marks.length);
    }
    assert.deepEqual((await figures(rows.slice(0, 4), hub())).marks.map(m => m[0]).sort(), [0, 100, 50, 50]);
});
