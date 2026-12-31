/**
 * A team with no finished run yet is pending on the teacher's board, not 0%
 * with a Warning.
 *
 * Codex QA of 18 Dec 2026, a new Tourism Week 2 class: all four learners
 * shared their card, with no writing and no completion yet. The teacher
 * leaderboard showed 0% Sharing and a Warning, through refreshes at 5, 20,
 * 45 and 75 seconds and after End. The completion gate keeps an open run out
 * of scoring (no scenario_completion or writing_submission in its log), but
 * the team was still listed with empty scores read as zero, and the health
 * check advised the teacher on them.
 *
 * Now the team is marked pending: its row reads "Pending" with no score,
 * trend or health verdict; it counts in no average, top score or health
 * count; no alert is raised for it; the Excel file leaves its score cells empty.
 * Scoring and the completion gate are unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';
import { linesOf } from './xlsx.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(resolve(here, '..', '..', rel), 'utf8');

function load() {
    const win = {};
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const ctx = {
        window: win,
        localStorage,
        sessionStorage: { getItem: () => null, setItem() {} },
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    win.localStorage = localStorage;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/leaderboard-system.js'), ctx);
    ctx.LeaderboardSystem = win.LeaderboardSystem;
    vm.runInContext(read('ar-app/js/leaderboard-ui.js'), ctx);
    const UI = win.LeaderboardUI || ctx.LeaderboardUI;
    UI._doc = ctx.document;
    return { LS: win.LeaderboardSystem, UI };
}

const scoredTeam = {
    id: 'T001', teamName: 'Falcons',
    sessions: { r1: { sessionId: 'r1', compositeScore: 72, timestamp: '2027-03-01T09:00:00Z',
        breakdown: { wordCount: 70, turnBalance: 80, turnBalanceRaw: 0.9, infoSharing: 75, infoSharingMeasurable: true } } },
};
const openTeam = { id: 'T002', teamName: 'Owls', sessions: {}, hasInProgressRun: true };

test('a team with no finished run is pending, and goes after every scored team', () => {
    const { LS } = load();
    const out = LS.processTeamsForLeaderboard([openTeam, scoredTeam]);
    assert.deepEqual(out.map((t) => [t.teamName, t.pending === true]), [['Falcons', false], ['Owls', true]]);
});

test('no alert is raised for a pending team', async () => {
    const { LS } = load();
    const teams = LS.processTeamsForLeaderboard([openTeam]);
    assert.equal(LS.assessTeamHealth(teams[0]) === 'healthy', false, 'scored as it stood, it would have been flagged');
    assert.equal((await LS.generateHealthAlerts(teams)).length, 0);
});

test('the teacher\'s table: "Pending" for the team, and the figures from scored teams only', async () => {
    const { LS, UI } = load();
    UI._t = (k, f) => f;
    const teams = LS.processTeamsForLeaderboard([openTeam, scoredTeam]);
    const alerts = await LS.generateHealthAlerts(teams);
    const html = UI._buildTeacherView(teams, alerts, false);
    const row = html.slice(html.indexOf('lb8-row--pending'));
    assert.match(row, /Owls/);
    assert.match(row, /lb8-health-badge--pending/);
    assert.match(row, /No result yet: the team is scored once it sends its first report or finishes the scenario\./);
    assert.ok(!/Owls[\s\S]{0,600}0%/.test(row.slice(0, row.indexOf('lb8-detail-row'))), 'no 0% in its row');
    assert.match(html, /<span class="lb8-qstat-num">72%<\/span>\s*<span class="lb8-qstat-label">Avg Score/);
    assert.match(html, /<span class="lb8-qstat-num">1<\/span>\s*<span class="lb8-qstat-label">Healthy/);
    assert.match(html, /<span class="lb8-qstat-num">0<\/span>\s*<span class="lb8-qstat-label">Warning/);
});

test('a team that needs attention is called so in the page\'s language, in its row and in its details', async () => {
    const { LS, UI } = load();
    UI._t = (k, f) => (k === 'leaderboard.stat.warning' ? 'Προσοχή' : k === 'leaderboard.stat.critical' ? 'Σοβαρό' : f);
    const low = (id, name, sharing) => ({ id, teamName: name, sessions: { r1: { sessionId: 'r1', compositeScore: 41, timestamp: '2027-03-01T09:00:00Z',
        breakdown: { wordCount: 62, turnBalance: 52, turnBalanceRaw: 0.76, infoSharing: sharing, infoSharingMeasurable: true } } } });
    const teams = LS.processTeamsForLeaderboard([low('T003', 'Terns', 25), low('T004', 'Rooks', 2)]);
    const alerts = await LS.generateHealthAlerts(teams);
    assert.deepEqual(Array.from(alerts, (x) => x.alertLevel).sort(), ['critical', 'warning']);
    const html = UI._buildTeacherView(teams, alerts, false);
    // The details were headed by the level's own name, "warning", in a Greek page too.
    const badges = [...html.matchAll(/<span class="lb8-detail-badge[^>]*>([^<]*)<\/span>/g)].map((x) => x[1]);
    assert.deepEqual(badges.sort(), ['Προσοχή', 'Σοβαρό']);
});

test('the file leaves a pending team\'s score cells empty', async () => {
    const { LS } = load();
    LS.getAllTeams = async () => LS.processTeamsForLeaderboard([openTeam, scoredTeam]);
    const lines = linesOf(await LS.exportRows());
    assert.match(lines[1], /^1,Falcons,72,/);
    assert.equal(lines[2], ',Owls,,,,,,,,,0,,,,,,');
});

test('a team whose lesson ended with its reports sent is told that the teacher publishes the standings', async () => {
    const { LS, UI } = load();
    const box = { innerHTML: '' };
    UI._t = (k) => k;
    const shown = async (truth) => {
        LS._teamTruth = new Map(truth);
        LS.getWeeklySnapshot = async () => ({ leaderboardData: { currentTeam: null }, achievements: [], snapshotAt: null });
        UI.renderStudentDashboard('board', { teamId: 'Owls', weeklySnapshot: true });
        await new Promise((done) => setImmediate(done));
        return box.innerHTML.match(/(?:leaderboard|progress)\.[\w.]+/)[0];
    };
    UI._doc.getElementById = () => box;
    assert.equal(await shown([['hvac-refrigeration-01', { locationsSubmitted: 2 }]]), 'leaderboard.notYetCounted');
    assert.equal(await shown([]), 'progress.empty.leaderboard', 'nothing sent: the way on is to finish a story');
    assert.equal(await shown([['week0-training', { locationsSubmitted: 1 }]]), 'progress.empty.leaderboard', 'the Training counts nowhere');
});

test('Pending is in both languages wherever the board is shown', () => {
    for (const f of ['ar-app/js/login-i18n.js', 'ar-app/js/hub-i18n.js']) {
        const src = read(f);
        for (const key of ['leaderboard.pending', 'leaderboard.pending.rec']) {
            const line = src.split('\n').find((l) => l.includes(`'${key}':`));
            assert.ok(line, f + ' ' + key);
            assert.match(line, /el: '[^']+'/);
        }
    }
});
