// The same class can see the hub table, its Excel file and a published weekly snapshot.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd, MV_CORE } from './source.mjs';
import { linesOf } from './xlsx.mjs';

function board() {
    const store = new Map();
    const box = {};
    const storage = {
        getItem: key => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    };
    const { LeaderboardSystem: lb, LeaderboardUI: ui } = loadUmd([
        MV_CORE, 'ar-app/js/leaderboard-system.js', 'ar-app/js/leaderboard-ui.js'
    ], {
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => box },
        localStorage: storage, sessionStorage: storage
    });
    return { lb, ui, box, storage };
}

const team = (name, ...scores) => ({
    id: name, teamName: name,
    sessions: scores.map((compositeScore, i) => ({ sessionId: i + 1, compositeScore, breakdown: {} }))
});

test('equal scores share their place in class and in the published comparison', async () => {
    const { lb } = board();
    const table = lb.processTeamsForLeaderboard([team('B', 80), team('C', 60), team('A', 80)]);
    assert.deepEqual(Array.from(table, t => t.rank), [1, 1, 3]);
    lb.fetchPublishedClassTeams = async () => ({
        teams: table.concat([
            { teamName: 'Paper', compositeScore: 60, breakdown: {} },
            { teamName: 'P1', compositeScore: 60, breakdown: {}, provisional: true },
            { teamName: 'P2', compositeScore: 60, breakdown: {}, provisional: true }
        ])
    });
    assert.deepEqual(Array.from(await lb.getAllTeams(), t => t.rank), [1, 1, 3, 3, 5, 5]);
    assert.deepEqual(linesOf(await lb.exportRows()).slice(1).map(row => Number(row.split(',')[0])),
        [1, 1, 3, 3, 5, 5]);
    const window = await lb.getAdjacentTeams('A');
    assert.equal(window.adjacentTeams.length, 2);
    assert.equal(window.totalTeams, 6);
});

test('a first run still in progress has no score, place or class average', async () => {
    const { lb, ui, box } = board();
    const feed = [{ session: { teamName: 'Red', scenarioId: 'tourism-02' },
        events: [{ eventType: 'cases_info_sharing', data: { role: 'navigator' } }] }];
    const table = lb.processTeamsForLeaderboard(lb._aggregateTeamsFromSessions(feed));
    assert.equal(table[0].pending, true);
    const teacher = ui._buildTeacherView(table, [], false);
    assert.doesNotMatch(teacher, /lb8-qstat-num">0%/);
    const currentTeam = table[0];
    const student = ui._buildStudentView({ currentTeam, adjacentTeams: [], totalTeams: 1,
        visibleRange: { start: 1, end: 1 } }, [], { showLeaderboard: true }, {});
    assert.doesNotMatch(student, /lb8-ring-num|lb8-trend|>0%|>#1</);
    assert.match(student, /Pending/);
    lb.getAllTeams = async () => table;
    await ui.renderClassStandings('here', { teamName: 'Red' });
    assert.doesNotMatch(box.innerHTML, />0%|>#1</);
    assert.match(box.innerHTML, /Pending/);
    const started = lb.processTeamsForLeaderboard([team('Blue', 0), team('Red')]);
    assert.deepEqual(Array.from(started, t => t.rank), [1, null]);
    assert.match(ui._buildTeacherView(started, [], false), /lb8-qstat-num">0%/);
});

test('a change needs two results and the first can be a genuine zero', async () => {
    const { lb, ui } = board();
    const [first, flat, up] = ['first', 'flat', 'up'].map((name, i) =>
        lb.processTeamsForLeaderboard([team(name, ...[[45], [45, 45], [0, 45]][i])])[0]);
    const view = currentTeam => ui._buildStudentView({ currentTeam }, [], {}, { showAchievements: false });
    assert.doesNotMatch(view(first), /from last session|Consistent performance/);
    assert.match(view(flat), /\+0% from last session/);
    assert.equal(up.previousScore, 0);
    assert.match(view(up), /\+45% from last session/);
    const teacher = ui._buildTeacherView([first, flat, up], [], false);
    assert.equal((teacher.match(/\+0%/g) || []).length, 1);
    lb.getAllTeams = async () => [first, flat, up];
    const csv = linesOf(await lb.exportRows()).slice(1);
    assert.deepEqual(csv.map(r => r.split(',')[9]), ['', '0', '45']);
});

test('the shared brief never displays a zero for a button the class did not have', async () => {
    const { lb, ui } = board();
    const feed = ['AR_SYMMETRIC', 'AR_ASYMMETRIC'].map(condition => ({
        session: { teamName: condition, condition, scenarioId: 'tourism-02' },
        events: [{ eventType: 'writing_submission', data: { locationIndex: 0, wordCount: 150 } }]
    }));
    const rows = lb.processTeamsForLeaderboard(lb._aggregateTeamsFromSessions(feed));
    const sym = rows.find(row => row.teamName === 'AR_SYMMETRIC');
    const card = ui._buildStudentView({ currentTeam: sym }, [], {}, { showAchievements: false });
    assert.match(card, /49\.58%/);
    assert.match(card, /35\.42%/);
    assert.match(card, /Not scored/);
    const teacher = ui._buildTeacherView(rows, [], false);
    assert.equal((teacher.match(/lb8-mini-fill--purple/g) || []).length, 1);
    lb.getAllTeams = async () => rows;
    const csv = linesOf(await lb.exportRows()).slice(1).map(row => row.split(','));
    assert.equal(csv[0][5], '');
    assert.equal(csv[1][5], '0');
    assert.deepEqual(csv[0].slice(12, 16), ['49.58', '35.42', '0', '15']);
    assert.deepEqual(csv[1].slice(12, 16), ['35', '25', '25', '15']);
    assert.equal(sym.compositeScore, 65);
});

test('the team breakdown includes the mean recorded time to first input', () => {
    const { lb, ui } = board();
    const session = { teamName: 'Red', scenarioId: 'tourism-02' };
    const first = { eventId: 'a', eventType: 'time_to_first_input', data: { locationIndex: 0, timeToFirstInputMs: 12000 } };
    const next = { eventId: 'b', eventType: 'time_to_first_input', data: { locationIndex: 1, timeToFirstInputSec: 8 } };
    const done = { eventType: 'scenario_completion', data: {} };
    const read = events => lb.processTeamsForLeaderboard(lb._aggregateTeamsFromSessions([
        { session, events: events.concat(done) }
    ]))[0];
    const currentTeam = read([first, first, next, { eventType: 'time_to_first_input', data: {} }]);
    assert.equal(currentTeam.breakdown.timeToFirstInput, 10);
    assert.match(ui._buildStudentView({ currentTeam }, [], {}, { showAchievements: false }), />10s</);
    assert.equal(read([]).breakdown.timeToFirstInput, null);
    assert.equal(read([]).compositeScore, currentTeam.compositeScore);
});

async function paperTeam(lb, grades) {
    const members = grades.map((_, i) => ({ id: 'S00' + (i + 1) }));
    const rows = Object.fromEntries(members.map((member, i) => [member.id, {
        att: true, s1: true, s2: false, grade: grades[i]
    }]));
    const db = {
        collection(name) {
            const data = name === 'paperProgress'
                ? { teacherUid: 'owner', classId: 'C1', className: 'A', weeks: { W1: rows } }
                : { name: 'Paper', createdBy: 'owner', condition: 'PAPER_ASYMMETRIC', members };
            return { where() { return this; }, get: async () => ({ docs: [{ id: 'one', data: () => data }] }) };
        }
    };
    return (await lb._fetchPaperTeamEntries(db, 'owner')).get('A')[0];
}

test('the paper grid example and other explicit grade scales are percentages on the board', async () => {
    const { lb } = board();
    assert.equal((await paperTeam(lb, ['8/10'])).compositeScore, 80);
    assert.equal((await paperTeam(lb, ['16,5 / 20', '7.5/10', '82/100', '90%'])).compositeScore, 82);
    assert.equal((await paperTeam(lb, ['70', '0/10', '', 'absent'])).compositeScore, 35);
    const ungraded = await paperTeam(lb, ['8/0', '21/20', '12abc', '—']);
    assert.equal(ungraded.provisional, true);
    assert.equal(ungraded.compositeScore, 67);
});

test('paper participation is separate from writing grades and app-only health signals', async () => {
    const { lb, ui, box } = board();
    const paper = { ...await paperTeam(lb, ['42']), rank: 1 };
    const waiting = { ...await paperTeam(lb, ['']), teamName: 'Waiting', teamId: 'two', rank: 2 };
    const teams = [paper, waiting];
    lb.getAllTeams = async () => teams;
    const alerts = await lb.generateHealthAlerts(teams);
    const teacher = ui._buildTeacherView(teams, alerts, false);
    assert.equal((teacher.match(/lb8-qstat-num">42%/g) || []).length, 2);
    assert.equal(alerts.length, 0);
    assert.doesNotMatch(teacher, /lb8-mini-fill|performing well|Consistent performance|word count 35/);
    assert.match(teacher, /Participation/);
    await ui.renderClassStandings('here', { teamName: 'Waiting' });
    assert.match(box.innerHTML, /Participation 67%/);
    assert.match(box.innerHTML, /Writing 42%/);
    const rows = linesOf(await lb.exportRows()).map(r => r.split(','));
    assert.equal(rows[0][16], 'Score Basis');
    assert.deepEqual(rows[1].slice(3, 16), Array(13).fill(''));
    assert.equal(rows[1][16], 'Writing grade');
    assert.equal(rows[2][16], 'Participation');
});

test('the file labels normalised scores and single-run percentage units', async () => {
    const { lb } = board();
    const events = [
        { eventType: 'writing_submission', data: { locationIndex: 0, wordCount: 85, professionalVocabRatio: 0.2 } },
        { eventType: 'cases_info_sharing', data: { role: 'critic' } },
        { eventType: 'cases_info_sharing', data: { role: 'navigator' } }
    ];
    const records = lb._aggregateTeamsFromSessions([{ session: { teamName: 'Red', scenarioId: 'tourism-02' }, events }]);
    lb.getAllTeams = async () => lb.processTeamsForLeaderboard(records);
    const [header, data] = linesOf(await lb.exportRows()).map(r => r.split(','));
    assert.equal(header.length, data.length);
    assert.deepEqual(header.slice(3, 6), ['Word Count Score (%)', 'Turn Balance Score (%)', 'Info Sharing Score (%)']);
    assert.equal(data[3], '50');
    assert.equal(data[5], '25');
    assert.equal(header[8], 'Mean Professional Vocabulary (%)');
    assert.equal(data[8], '20');
});

test('a report without a vocabulary measurement cannot lower the measured mean', async () => {
    const { lb } = board();
    const session = { teamName: 'Red', scenarioId: 'tourism-02' };
    const done = { eventType: 'scenario_completion', data: {} };
    const read = async (...ratios) => {
        const events = ratios.map((professionalVocabRatio, locationIndex) => ({
            eventType: 'writing_submission', data: { locationIndex, wordCount: 30, professionalVocabRatio }
        }));
        lb.getAllTeams = async () => lb.processTeamsForLeaderboard(
            lb._aggregateTeamsFromSessions([{ session, events: events.concat(done) }]));
        return linesOf(await lb.exportRows())[1].split(',')[8];
    };
    assert.equal(await read(), '');
    assert.equal(await read(0.2, null), '20');
    assert.equal(await read(0.2, 0), '10');
    assert.equal(await read(0), '0');
});

test('the same student can change to another Team 1 without carrying over the weekly result', async () => {
    const { lb, storage } = board();
    let published;
    const join = (className, teamId) => {
        storage.setItem('marsvet-active-class-session', JSON.stringify({ teacherUid: 'owner', className }));
        storage.setItem('marsvet-team', JSON.stringify({ teamName: 'Team 1', teamId, classId: className }));
        lb.init({ teamId: 'Team 1' });
    };
    lb.fetchPublishedClassTeams = async () => published;
    const snapshot = async () => (await lb.getWeeklySnapshot('Team 1')).leaderboardData.currentTeam;
    join('A', 't1');
    published = { updatedAt: '2026-03-17T09:00:00Z', teams: [
        { teamName: 'Team 1', teamId: 'Team 1', compositeScore: 90 },
        { teamName: 'Team 2', teamId: 'Team 2', compositeScore: 80 }
    ] };
    assert.equal((await snapshot()).compositeScore, 90);
    published = null;
    assert.equal((await snapshot()).compositeScore, 90, 'the current class still works offline');
    join('B', 't3');
    assert.equal(await snapshot(), null);
});

// Published on Monday and looked at; a second story in the same week. The profile above the board
// said two scenarios, the kept board "1 experience completed", and nothing said why.
test('a story finished after the weekly board was kept is named as not counted yet', async () => {
    const { lb, storage } = board();
    const finish = (scenarioId) => {
        const ids = JSON.parse(storage.getItem('la_sessions') || '[]');
        storage.setItem('la_sessions', JSON.stringify([...ids, scenarioId]));
        storage.setItem('la_session_' + scenarioId, JSON.stringify({
            session: { sessionId: scenarioId, teamName: 'Team 1', scenarioId },
            events: [{ eventType: 'scenario_completion', data: {} }]
        }));
    };
    lb.init({ teamId: 'Team 1' });
    lb.fetchPublishedClassTeams = async () => ({ updatedAt: '2026-03-16T09:00:00Z', teams: [
        { teamName: 'Team 1', teamId: 'Team 1', compositeScore: 90, sessionCount: 1 },
        { teamName: 'Team 2', teamId: 'Team 2', compositeScore: 80, sessionCount: 1 }
    ] });
    const own = async () => (await lb.getWeeklySnapshot('Team 1')).leaderboardData.currentTeam;
    finish('tourism-01');
    assert.equal(!!(await own()).localAhead, false);
    assert.equal(!!(await own()).localAhead, false, 'the kept board, nothing new');
    finish('tourism-02');
    const now = await own();
    assert.equal(now.localAhead, true);
    assert.deepEqual([now.rank, now.compositeScore, now.sessionCount], [1, 90, 1], 'the place and the score hold still');
});

test('Growth and the local board count only the current team when two classes reuse its name', async () => {
    const { lb, storage } = board();
    storage.setItem('marsvet-active-class-session', JSON.stringify({ teacherUid: 'owner', className: 'B' }));
    storage.setItem('marsvet-team', JSON.stringify({ teamId: 't3', classId: 'C2', teamName: 'Team 1' }));
    storage.setItem('la_sessions', JSON.stringify(['a', 'b']));
    for (const [sessionId, teamId, classId, className, scenarioId, wordCount] of [
        ['a', 't1', 'C1', 'A', 'tourism-01', 80], ['b', 't3', 'C2', 'B', 'tourism-02', 40]
    ]) {
        storage.setItem('la_session_' + sessionId, JSON.stringify({
            session: { sessionId, teacherUid: 'owner', teamName: 'Team 1', teamId, classId, className, scenarioId },
            events: [{ eventType: 'writing_submission', data: { locationIndex: 0, wordCount } },
                { eventType: 'scenario_completion', data: {} }]
        }));
    }
    lb.init({ teamId: 'Team 1' });
    assert.deepEqual(Array.from(lb.getLocalSessionMetrics('Team 1'), r => r.wordCount), [40]);
    assert.equal((await lb.getAllTeams())[0].sessionCount, 1);
    assert.ok(storage.getItem('la_session_a'));
});

test('the class breakdown and the file count requested vocabulary help in hints used', async () => {
    const { lb } = board();
    const session = { teamName: 'Red', scenarioId: 'tourism-02', condition: 'AR_SYMMETRIC' };
    const requests = ['tap', 'audio_play', 'view', 'definition_expand', 'close'].map(action => ({
        eventId: action, eventType: 'vocabulary_interaction', data: { locationIndex: 0, action }
    }));
    const events = [
        { eventType: 'scenario_completion', data: {} },
        { eventType: 'hint_usage', data: { locationIndex: 0, hintType: 'sentence_starter' } },
        { eventType: 'checklist_tick', data: { locationIndex: 0 } }
    ];
    const read = actions => lb.processTeamsForLeaderboard(lb._aggregateTeamsFromSessions([
        { session, events: events.concat(actions) }
    ]));
    const teams = read([...requests, requests[0]]);
    assert.equal(teams[0].breakdown.hintsUsed, 5);
    assert.equal(teams[0].compositeScore, read([])[0].compositeScore);
    lb.getAllTeams = async () => teams;
    assert.equal(linesOf(await lb.exportRows())[1].split(',')[7], '5');
});
