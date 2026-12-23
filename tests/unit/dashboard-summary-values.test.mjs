/**
 * A teacher has two classes. Both have a Team 1 and both play the same story.
 * Trace the numbers on the dashboard and in its downloads to their sessions.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, fn, loadMV } from './source.mjs';

const src = repoSource('ar-app/analytics/teacher-dashboard.html');

function dashboard(rows, decisions = []) {
    const cells = {};
    const get = id => (cells[id] || (cells[id] = { style: {} }));
    const db = { collection: () => ({ get: async () => ({ docs: decisions.map(d => ({ id: d.id, data: () => d })) }) }) };
    const ctx = vm.createContext({
        console, ACTIVE_WINDOW_MS: 600000, window: { MARSVET_downloadDiscontinuityRegister() {} },
        document: { getElementById: get }, get, isLADemoModeEnabled: () => false,
        firebase: { apps: [{}], firestore: () => db, auth: () => ({ currentUser: { uid: 'teacher' } }) },
        MV: loadMV(), tdT: k => k, tdNumber: String, tdRoleName: String, tdStoriesHtml: () => '',
        escapeHtml: String, gatherAllSessionData: async () => rows,
        downloadFile: csv => { ctx.csv = csv; },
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

test('two grades on the same station follow their team ids in the gradebook', async () => {
    for (const data of [paired, [...paired].reverse()]) {
        const d = dashboard(data, [mark('T001', '17/20'), mark('T002', '12/20')]);
        await d.exportGrades();
        const lines = d.csv.trim().split('\n');
        assert.equal(lines.length, 3);
        assert.match(lines.find(s => s.includes('B2')), /,2,100,100,0,15,.*,"17\/20",teacher,/);
        assert.match(lines.find(s => s.includes('B9')), /,1,50,20,0,6,.*,"12\/20",teacher,/);
    }
});

test('a grade keyed only by name needs a single match', async () => {
    const teacher = [mark(null, '13/20')];
    const both = dashboard(paired, teacher);
    await both.exportGrades();
    assert.doesNotMatch(both.csv, /13\/20/);
    const one = dashboard([paired[0]], teacher);
    await one.exportGrades();
    assert.match(one.csv, /13\/20/);
    const other = dashboard([paired[0]], [mark('T002', '12/20')]);
    await other.exportGrades();
    assert.doesNotMatch(other.csv, /12\/20/);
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

test('unread activity is not a failing grade on screen or in a fresh CSV', async () => {
    const unloaded = { ...session('T001', 'B2', [], { sessionId: 'old', scenarioId: 'hvac-02' }), eventsComplete: false };
    const rows = [unloaded, { ...paired[1], session: { ...paired[1].session, sessionId: 'other' } }];
    const d = dashboard(rows, [mark('T001', '17/20')]);
    d.window.FirebaseService = { getAllSessionsWithEvents: async () => rows };
    d.readLocalSessionData = () => [];
    d.stripDemoSessions = v => v;
    for (const name of ['mergeEventArrays', 'gatherAllSessionData']) vm.runInContext(fn(src, name), d);
    await d.exportGrades();
    const lines = d.csv.trim().split('\n');
    assert.match(lines[1], /,1,1,,,,,,.*,"17\/20",teacher,/);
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
    assert.match(d.csv, /,1,1,0,0,0,0,1,/);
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
        { eventType: 'cases_info_sharing', data: { role: 'critic' } }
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
