/**
 * The Leaderboard's and the LA dashboard's sample data name the demo's own
 * classes, and the health badge agrees with the score beside it.
 *
 * WHAT WAS WRONG (user test of the demo, 2 Dec 2026; FINDINGS.md A5 and B9,
 * decision 23 of the demo review; p1, p6):
 *
 *   - the Leaderboard ranked eight invented teams in no class ("Frost Force",
 *     "Chill Masters", "HVAC Heroes"…) beside a hub whose classes hold Team
 *     A-D, Team Demo, Phoenix and Odyssey, and the student's ranking marked
 *     "Arctic Explorers (You)" under a profile that said "Team Demo";
 *   - the LA dashboard showed Team Alpha to Delta in a scenario that does not
 *     exist ("tourism_w1_missing_valuables"), two of them "3/2 submitted";
 *   - the Health column contradicted the score: the top team at 75% read
 *     "Warning" (|trend| under 5 over two lessons counted as stagnant, at any
 *     score) and a team at 38% read "Healthy" (the score was never read).
 *
 * HOW IT WAS OBSERVED: the user-test driver on the hub's Analytics tab
 * (sessions p1 and p6, shots 021-025 and 053-057), and here by running the
 * generators and the health rule.
 *
 * THE FIX:
 *   - js/demo-mode.js seedSample sets the two sample classes' teams, with
 *     fixed figures, and js/leaderboard-system.js builds the platform demo's
 *     board from them (elsewhere its random sample is unchanged);
 *     js/leaderboard-ui.js marks the student's own team when the sample holds
 *     it;
 *   - analytics/teacher-dashboard.html builds the open demo's sample from the
 *     HVAC class's week-1 lesson (Team Demo, Team Odyssey, hvac-refrigeration-01),
 *     and no sample team hands in more stations than a scenario has;
 *   - the health rule reads the score (every class: the teacher's leaderboard
 *     only, nothing recorded): a team holding steady in the green band (70+)
 *     is not stagnant, and a score in the red band (under 50) is at least a
 *     Warning, "Low score", with its own advice.
 *
 * Fails against the unmodified tree: 7 of 9.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const LBSRC = read('ar-app/js/leaderboard-system.js');
const LBUI = read('ar-app/js/leaderboard-ui.js');
const DEMO = read('ar-app/js/demo-mode.js');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const plain = (x) => JSON.parse(JSON.stringify(x));

/** Brace-match a function out of the source, skipping strings and comments. */
function lift(src, signature, from = 0) {
    const start = src.indexOf(signature, from);
    assert.notEqual(start, -1, `${signature} must exist`);
    const open = src.indexOf('{', start + signature.length - 1);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** The platform demo's sample, as demo-mode.js seedSample sets it on the page. */
function demoSample() {
    const at = DEMO.indexOf('    function seedSample() {');
    const tryAt = DEMO.indexOf('    try {', at);
    let depth = 0, i = DEMO.indexOf('{', tryAt);
    for (; i < DEMO.length; i++) { if (DEMO[i] === '{') depth++; else if (DEMO[i] === '}') { depth--; if (depth === 0) break; } }
    const block = DEMO.slice(tryAt, DEMO.indexOf('}', DEMO.indexOf('catch', i)) + 1);
    const consts = (DEMO.slice(DEMO.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');
    const cells = {};
    const localStorage = { getItem: (k) => (k in cells ? cells[k] : null), setItem: (k, v) => { cells[k] = String(v); }, removeItem: (k) => { delete cells[k]; } };
    const win = { MARSVET_DEMO_STORAGE: { isolated: true, prefix: 'demo-open:' } };
    new Function('localStorage', 'window', consts + '\n' + block)(localStorage, win);
    return { sample: win.MARSVET_DEMO_LEADERBOARD, store: JSON.parse(cells.__fakefs || '{}') };
}

function loadLeaderboard({ demoTab = true, sample } = {}) {
    const win = {};
    if (sample) win.MARSVET_DEMO_LEADERBOARD = sample;
    const store = new Map();
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    const sessionStorage = { getItem: (k) => (demoTab && k === 'marsvet-demo-mode' ? '1' : null) };
    const ctx = {
        window: win, localStorage, sessionStorage,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    win.localStorage = localStorage;
    win.sessionStorage = sessionStorage;
    ctx.globalThis = ctx;
    vm.runInNewContext(LBSRC, ctx);
    return win.LeaderboardSystem;
}

const INVENTED = /Innovators|Tech Titans|HVAC Heroes|Cool Crew|Chill Masters|Arctic Explorers|Thermal Team|Frost Force/;

test('in the platform demo the board ranks the demo classes’ own teams', async () => {
    const { sample, store } = demoSample();
    const LB = loadLeaderboard({ sample });
    LB.loadMockData(8);
    const teams = await LB.getAllTeams();
    assert.deepEqual(plain(teams.map((t) => t.teamName).sort()),
        ['Team A', 'Team B', 'Team C', 'Team D', 'Team Demo', 'Team Odyssey']);
    assert.doesNotMatch(JSON.stringify(teams), INVENTED);
    // Every one is a team the hub shows: the sample class's (seedSample) or
    // the Tourism class's (js/demo-walkthrough.js, demo-team-A to D).
    const known = new Set([...Object.keys(store.teams), 'demo-team-A', 'demo-team-B', 'demo-team-C', 'demo-team-D']);
    assert.ok(teams.every((t) => known.has(t.teamId)), teams.map((t) => t.teamId).join(', '));
    // Week 4 for Tourism (weeks 1-3 done), week 1 for HVAC.
    for (const t of teams) assert.equal(t.sessionCount, /^Team [A-D]$/.test(t.teamName) ? 3 : 1, t.teamName);
});

test('its health column makes sense: the one team that shares little is the one Warning', async () => {
    const { sample } = demoSample();
    const LB = loadLeaderboard({ sample });
    LB.loadMockData(8);
    const teams = await LB.getAllTeams();
    const alerts = await LB.generateHealthAlerts(teams);
    assert.deepEqual(plain(alerts.map((a) => [a.teamName, a.alertLevel])), [['Team C', 'warning']]);
    const c = teams.find((t) => t.teamName === 'Team C');
    assert.ok(c.compositeScore < 50);
    const tags = plain(LB.getAlertMetrics(c).map((m) => m.key).sort());
    assert.deepEqual(tags, ['leaderboard.alert.infoSharing.warning', 'leaderboard.alert.lowScore']);
    assert.equal(LB.getRecommendation(c, 'warning').key, 'leaderboard.rec.sharing');
    for (const t of teams.filter((x) => x.teamName !== 'Team C')) assert.ok(t.compositeScore >= 50, t.teamName);
});

test('outside a demonstration tab the panel’s own Demo keeps its random sample', () => {
    const { sample } = demoSample();
    const LB = loadLeaderboard({ demoTab: false, sample });
    const teams = LB.generateMockTeams(8);
    assert.equal(teams.length, 8);
    assert.match(teams.map((t) => t.teamName).join(','), INVENTED);
});

// ─── The health rule ─────────────────────────────────────────────────────

/** A team as processTeamsForLeaderboard hands it to the health rule. */
function team(LB, { score, delta, sessions, balance = 0.9, shares = 6 }) {
    const breakdown = LB.calculateScoreBreakdown({ wordCount: 100, turnBalance: balance, infoSharingEvents: shares, consensusReached: true });
    return { compositeScore: score, progressDelta: delta, sessionCount: sessions, breakdown };
}

test('a top team holding steady is Healthy, not "stagnant" (the 75% "Warning")', () => {
    const LB = loadLeaderboard({ demoTab: false });
    const top = team(LB, { score: 75, delta: 4, sessions: 3 });
    assert.equal(LB.assessTeamHealth(top), 'healthy');
    assert.ok(!LB.getAlertMetrics(top).some((m) => m.key === 'leaderboard.alert.stagnant'));
    assert.notEqual(LB.getRecommendation(top, 'healthy').key, 'leaderboard.rec.plateau');
    // A middling team holding steady still is.
    assert.equal(LB.assessTeamHealth(team(LB, { score: 60, delta: 2, sessions: 3 })), 'warning');
});

test('a score in the red band is never "Healthy" (the 38% "Healthy"), and says why', () => {
    const LB = loadLeaderboard({ demoTab: false });
    const low = team(LB, { score: 38, delta: 6, sessions: 3 });
    assert.equal(LB.assessTeamHealth(low), 'warning');
    assert.ok(LB.getAlertMetrics(low).some((m) => m.key === 'leaderboard.alert.lowScore'));
    assert.equal(LB.getRecommendation(low, 'warning').key, 'leaderboard.rec.lowScore');
    for (let score = 0; score < 50; score += 7) {
        for (const delta of [-3, 0, 4, 12]) {
            assert.notEqual(LB.assessTeamHealth(team(LB, { score, delta, sessions: 3 })), 'healthy', `${score}% ${delta}`);
        }
    }
});

test('a team with no score of its own (a breakdown alone) is judged as before', () => {
    const LB = loadLeaderboard({ demoTab: false });
    const breakdown = LB.calculateScoreBreakdown({ wordCount: 100, turnBalance: 0.9, infoSharingEvents: 6, consensusReached: true });
    assert.equal(LB.assessTeamHealth({ breakdown, progressDelta: 0, sessionCount: 1 }), 'healthy');
    assert.equal(LB.assessTeamHealth({ breakdown, progressDelta: 2, sessionCount: 2 }), 'warning', 'the stagnant rule, unchanged');
});

test('the new words are in both tables, in both languages, and the student sees their own team', () => {
    for (const file of ['ar-app/js/hub-i18n.js', 'ar-app/js/login-i18n.js']) {
        const src = read(file);
        for (const key of ['leaderboard.alert.lowScore', 'leaderboard.rec.lowScore']) {
            const at = src.indexOf("'" + key + "':");
            assert.notEqual(at, -1, `${key} in ${file}`);
            const entry = src.slice(at, src.indexOf('\n', at));
            assert.match(entry, /en: '/);
            assert.match(entry, /el: '/);
        }
    }
    const pick = lift(LBUI, 'renderStudentDashboard(containerId, options = {}) {');
    assert.match(pick, /stored\.teams\[id\]\.teamName === teamId/);
    assert.match(pick, /teamId = own \|\| teamIds\[Math\.min\(2, teamIds\.length - 1\)\];/);
});

// ─── The LA dashboard's sample ────────────────────────────────────────────

function laSample({ openDemo }) {
    const vocabAt = TD.indexOf('const LA_DEMO_PROF_VOCAB = new Set([');
    const vocab = TD.slice(vocabAt, TD.indexOf(']);', vocabAt) + 3);
    const body = [
        vocab,
        lift(TD, 'function analyzeDemoVocab(text) {'),
        lift(TD, 'function stationsPerScenario() {'),
        lift(TD, 'function buildLADemoSessions() {'),
        TD.includes('function isOpenDemoTab() {') ? lift(TD, 'function isOpenDemoTab() {') : 'function isOpenDemoTab() { return false; }',
        TD.includes('function buildOpenDemoLASessions() {') ? lift(TD, 'function buildOpenDemoLASessions() {') : '',
        'return buildLADemoSessions();',
    ].join('\n');
    const window = { ResearchConfig: { STATIONS_PER_SESSION: 2 }, MARSVET_DEMO_STORAGE: openDemo ? { prefix: 'demo-open:' } : undefined };
    const sessionStorage = { getItem: (k) => (openDemo && k === 'marsvet-demo-mode' ? '1' : null) };
    return new Function('window', 'sessionStorage', body)(window, sessionStorage);
}

/** Per team: the distinct stations it handed a report in for (the team table's "n/2 submitted"). */
function submitted(records) {
    const byTeam = {};
    for (const r of records) {
        const set = byTeam[r.session.teamName] = byTeam[r.session.teamName] || new Set();
        r.events.filter((e) => e.eventType === 'writing_submission').forEach((e) => set.add(e.data.locationIndex));
    }
    return Object.fromEntries(Object.entries(byTeam).map(([k, v]) => [k, v.size]));
}

test('in the open demo the LA dashboard’s sample is the HVAC class’s week-1 lesson', () => {
    const records = laSample({ openDemo: true });
    assert.deepEqual([...new Set(records.map((r) => r.session.teamName))], ['Team Demo', 'Team Odyssey']);
    assert.ok(records.every((r) => r.session.className === 'Demo · HVAC & Refrigeration' && r.session.classId === 'C00'));
    assert.ok(records.every((r) => r.session.scenarioId === 'hvac-refrigeration-01'));
    assert.ok(records.every((r) => /^demo_/.test(r.session.sessionId)), 'kept out of the gradebook and the exports');
    assert.deepEqual(submitted(records), { 'Team Demo': 2, 'Team Odyssey': 2 });
    const words = records.flatMap((r) => r.events).filter((e) => e.eventType === 'writing_submission');
    assert.ok(words.every((e) => e.data.professionalVocabCount > 0), 'the analyzer reads the HVAC terms');
});

test('no sample team hands in more stations than a scenario has (the "3/2 submitted")', () => {
    for (const openDemo of [false, true]) {
        const counts = submitted(laSample({ openDemo }));
        for (const [name, n] of Object.entries(counts)) assert.ok(n <= 2, `${name}: ${n}/2`);
    }
});
