/**
 * Three Spark-plan savings: a refresh reads its data once, and the 2.5 MB scenario
 * source is not deployed.
 *
 * The plan allows 50,000 Firestore reads a day (once spent, every class is locked out until 10:00
 * Athens time) and 360 MB of Hosting transfer. Pinned:
 *   1. the leaderboard's teacher view reads the class once per refresh: it must not run getAllTeams()
 *      and generateHealthAlerts() side by side, since the second would read the class's 500 sessions
 *      with their events again;
 *   2. after a grade, the Grading tab re-reads gradingDecisions only and re-renders from the sessions
 *      and events of the load before (a grade changes nothing else), while a plain load still reads
 *      everything;
 *   3. ar-app/scenarios-data.js, which no page loads (the build splits it into three files) and the
 *      service worker never caches, is left out of the deploy, the worker still caches the three it
 *      does load, and the drift audit does not report the ignored file as missing; hub.html (1.1 MB)
 *      revalidates instead of being re-sent on every load.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    // The signature ends with its body's `{` (a default like `= {}` comes before it).
    let depth = 0, i = start + signature.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(start, i + 1);
}

test('the leaderboard\'s teacher view reads the class once per refresh', async () => {
    const UI = read('ar-app/js/leaderboard-ui.js');
    const SYS = read('ar-app/js/leaderboard-system.js');
    let reads = 0;
    const LeaderboardSystem = {
        isDemoModeEnabled: () => false,
        getAllTeams: async () => { reads++; return [{ teamId: 't1', teamName: 'A' }]; },
        assessTeamHealth: () => 'healthy',
    };
    // eslint-disable-next-line no-new-func
    LeaderboardSystem.generateHealthAlerts = new Function(`return (${lift(SYS, 'async generateHealthAlerts(teams) {')
        .replace('async generateHealthAlerts(teams) {', 'async function (teams) {')});`)().bind(LeaderboardSystem);
    const container = { innerHTML: '' };
    const ui = {
        _renderLoading: () => '', _renderEmpty: () => '', _t: (k, f) => f,
        _buildTeacherView: (teams, alerts) => `teams:${teams.length} alerts:${alerts.length}`,
    };
    // eslint-disable-next-line no-new-func
    const render = new Function('document', 'LeaderboardSystem', 'console',
        `return (${lift(UI, 'renderTeacherDashboard(containerId, options = {}) {')
            .replace('renderTeacherDashboard(containerId, options = {}) {', 'function (containerId, options = {}) {')});`)(
        { getElementById: () => container }, LeaderboardSystem, console);
    render.call(ui, 'x');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(container.innerHTML, 'teams:1 alerts:0');
    assert.equal(reads, 1, 'one read of the class, not two');
});

// The Grading tab, against a fake Firestore that records every query.
const DOC_ID = Object.freeze({ fieldPath: '__name__' });
function fakeDb(store) {
    const reads = [];
    const query = (name, filters) => ({
        where: (field, op, value) => query(name, [...filters, { field, op, value }]),
        get: async () => {
            reads.push(name);
            const rows = Object.entries(store[name] || {}).filter(([, d]) => filters.every((f) =>
                f.op === '==' ? d[f.field] === f.value : f.value.includes(d[f.field])));
            return { docs: rows.map(([id, d]) => ({ id, exists: true, data: () => d })) };
        },
    });
    return { reads, collection: (name) => query(name, []) };
}

test('after a grade the Grading tab re-reads the decisions only', async () => {
    const HUB = read('ar-app/hub.html');
    const T = 'teacher-uid';
    const ev = (sid) => ({ eventType: 'writing_submission', sessionId: sid, teacherUid: T, eventId: 'id-' + sid,
        timestamp: '2026-11-20T09:00:00Z', data: { locationIndex: 0, responseText: 'Report', wordCount: 1 } });
    const db = fakeDb({
        classSessions: { cs1: { className: 'Class A', teacherId: T, classCode: 'MARS-1' } },
        sessions: { s1: { classCode: 'MARS-1', teacherUid: T, teamId: 'team_1', teamName: 'Team 1', scenarioId: 'hvac-refrigeration-01' } },
        events: { e1: ev('s1') },
        gradingDecisions: {},
    });
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    const AppState = { getSelectedClassName: () => 'Class A', getSelectedClassSpecId: () => 'C01' };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { getElementById: (id) => els[id] || null },
        AppState, db,
        firebase: { firestore: { FieldPath: { documentId: () => DOC_ID } } },
        hubT: (k, f) => f,
        mcRenderAnswerMirror: (t) => t,
        mcScenarioDisplayName: (id) => id,   // "Week N · Title" on the page (hub.html)
        window: { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d } },
    };
    vm.createContext(ctx);
    const decl = HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {'));
    // The cards carry each group id in a data attribute, escaped by the
    // page's mcV2Escape (cut by its indentation: its regex literals hold quotes).
    const escapeFn = HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0];
    vm.runInContext(`let _mcGradingLoadGen = 0;\n${decl}\n${escapeFn}\n${lift(HUB, 'async function mcLoadPendingSubmissions() {')}\nthis.run = mcLoadPendingSubmissions;`, ctx);

    await ctx.run();
    const first = db.reads.splice(0);
    for (const c of ['classSessions', 'sessions', 'events', 'gradingDecisions']) assert.ok(first.includes(c), `a load reads ${c}`);
    assert.match(els['mc-pending-submissions'].innerHTML, /Team 1/);

    await ctx.run({ reuseReads: true });
    assert.deepEqual(db.reads.splice(0), ['gradingDecisions'], 'the reload after a grade reads the decisions only');
    assert.match(els['mc-pending-submissions'].innerHTML, /Team 1/, 'and renders the same list');

    await ctx.run();
    assert.ok(db.reads.includes('sessions') && db.reads.includes('events'), 'any other load reads fresh');
    assert.match(HUB, /mcLoadPendingSubmissions\(\{ reuseReads: true \}\);/, 'the grade path asks for the reuse');
});

test('the 2.5 MB scenario source is not deployed, and hub.html revalidates', () => {
    const fb = JSON.parse(read('firebase.json'));
    assert.ok(fb.hosting.ignore.includes('scenarios-data.js'));
    const SW = read('ar-app/sw.js');
    const list = SW.slice(SW.indexOf('const CACHE_FILES = ['), SW.indexOf('];', SW.indexOf('const CACHE_FILES = [')));
    assert.ok(!/'\/scenarios-data\.js'/.test(list), 'precaching an undeployed file would fail the worker install');
    for (const f of ['/scenarios-shared.js', '/scenarios-hvac.js', '/scenarios-tourism.js']) assert.ok(list.includes(`'${f}'`));
    for (const page of ['index.html', 'hub.html', 'scene-viewer.html', 'student-progress.html', 'demo.html']) {
        assert.ok(!/<script[^>]+src="[^"]*scenarios-data\.js/.test(read(`ar-app/${page}`)), `${page} loads the source`);
    }
    assert.match(read('tests/audit-deployment-drift.mjs'), /HOSTING_IGNORED\.has\(p\.replace\(/);
    assert.ok(!fb.hosting.headers.some((h) => h.source === '/hub.html'), 'hub.html takes **/*.html\'s no-cache');
    const html = fb.hosting.headers.find((h) => h.source === '**/*.html');
    assert.equal(html.headers.find((x) => x.key === 'Cache-Control').value, 'no-cache, must-revalidate');
});
