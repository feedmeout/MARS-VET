/**
 * The teacher demo tells one lesson's story.
 *
 * A partner trying the teacher side for three minutes on a video call must be able to
 * see a lesson:
 *
 *   - the live dashboard shows a team that needs help, not four simulated teams all
 *     making progress with "Needs attention 0";
 *   - ending the lesson does not empty the dashboard for good (the simulated teams
 *     carry on with the next session);
 *   - "Form teams" has students to place, not "0 not in a team yet";
 *   - the Tourism class's Teams panel does not read "11 students · 0 in the class"
 *     beside "16 joined": its simulated members have student records;
 *   - the HVAC class has something to grade, not "No writing submissions";
 *   - the QR code the teacher prints leads a phone to the demo, not the real student
 *     app.
 *
 * What delivers it:
 *   - js/demo-walkthrough.js: in the open demo Team C stalls at its station the way
 *     the rail reads a stuck team; the rail's real evaluator raises its card half a
 *     minute after the class is set up, and it is the only card (the Recorder keeps
 *     writing). Help addressed to Team C (a hint, a nudge, more support) reaches it,
 *     and it carries on half a minute later. The class's sixteen members get student
 *     records.
 *   - js/demo-mode.js: the ribbon on the teacher's pages restarts the demo (the
 *     namespace emptied and seeded again as "Enter as a teacher" seeds it); four
 *     sample students wait to be placed; Team Phoenix's station-1 report waits to be
 *     graded, written as the week's form so the Grading tab lines it up with the
 *     answer key.
 *   - hub.html: in a demonstration tab the QR code leads to demo.html.
 *   - js/demo-storage.js: the seed version changes with the sample, so a browser
 *     holding an earlier sample starts from the new one.
 *
 * The tests run the seeds, the simulator and the attention rail's own evaluators.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const WALK = read('ar-app/js/demo-walkthrough.js');
const DEMO = read('ar-app/js/demo-mode.js');
const HUB = hubSource();
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const STORAGE = read('ar-app/js/demo-storage.js');

const MIN = 60000;
const T0 = Date.parse('2026-12-02T09:00:00.000Z');
const plain = (x) => JSON.parse(JSON.stringify(x));
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');

function loadWalkthrough() {
    const sandbox = { console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(WALK, sandbox);
    return sandbox.MarsvetWalkthrough;
}
const W = loadWalkthrough();
const scenarios = (() => {
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/scenarios-tourism.js'), ctx);
    vm.runInContext(read('ar-app/scenarios-hvac.js'), ctx);
    return ctx.window.SCENARIOS_DATA;
})();
const sector = scenarios.tourism;
const vocabSpec = JSON.parse(read('ar-app/js/vocab-spec.json'));

/** The open demo's class at work, as "Enter as a teacher" sets it up at T0. */
function openClass(nowMs = T0) {
    const r = W.seedOpen({ nowMs, sector, vocabSpec, store: {}, classes: [], state: null });
    return { store: plain(r.store), state: plain(r.state), classes: plain(r.classes) };
}

// ─── The rail's own evaluators (teacher-dashboard/attention-queue.js) ──────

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

const IDLE_CONST = AQ.match(/var IDLE_WRITER_THRESHOLD_MIN = \d+;/);
const evaluators = new Function('caches', 'Date', 'Math', [
    'var window = {};',
    lift(AQ, 'function sessionIsLive(session) {'),
    lift(AQ, 'function timeRanOut(session, now) {'),
    lift(AQ, 'function sessionIsOpen(session, now) {'),
    lift(AQ, 'function isPaperArmTeam(team) {'),
    IDLE_CONST[0],
    lift(AQ, 'function evalTeamStuck(session, teams, now) {'),
    lift(AQ, 'function evalIdleWriter(session, teams, now) {'),
    'return { evalTeamStuck: evalTeamStuck, evalIdleWriter: evalIdleWriter };',
].join('\n'));
const eventsMapper = (() => {
    const start = AQ.indexOf('caches.recentEvents = [];');
    const end = AQ.indexOf('refresh();', start);
    return new Function('snap', 'caches', 'keepVisible', 'session', AQ.slice(start, end));
})();
const draftMapper = (() => {
    const at = AQ.indexOf("subscribeByTeam(db, 'teamDrafts'");
    return new Function('return (' + lift(AQ, 'function (doc) {', at) + ');')();
})();

/** The rail's cards for the store at `now`, as their ids. */
function cards(store, state, now) {
    const caches = { recentEvents: [], teamDrafts: [] };
    const since = new Date(now - 60 * MIN).toISOString();
    const docs = Object.entries(store.events).filter(([, d]) => d.timestamp >= since)
        .map(([id, d]) => ({ id, data: () => d, get: (k) => d[k] }));
    const session = { ...store.classSessions[state.sessionId], sessionId: state.sessionId };
    eventsMapper({ docs, forEach: (fn) => docs.forEach(fn) }, caches, (snap) => snap.docs, session);
    caches.teamDrafts = Object.entries(store.teamDrafts).map(([id, d]) => draftMapper({ id, data: () => d }));
    const ev = evaluators(caches, Date, Math);
    const teams = Object.values(store.teams).filter((t) => t.classId === W.SPEC_ID);
    return [...ev.evalTeamStuck(session, teams, now), ...ev.evalIdleWriter(session, teams, now)].map((c) => c.id).sort();
}

/** The class at work, as a teacher tab's pump runs it: every 5 s, a tick a minute. */
function run(store, state, from, until, onCheck) {
    for (let t = from; t <= until; t += 5000) {
        if (W.takeHelp) W.takeHelp(store, state, t);
        if (t - (state.lastTickAt || 0) >= W.TICK_MS) {
            W.tick(store, state, t);
            W.prune(store, t);
        }
        if (onCheck && (t - from) % 15000 === 0) onCheck(t, cards(store, state, t));
    }
}

const TEAM_C = W.teamId('C');
const STUCK = [`team-stuck:${TEAM_C}`];

// ─── A team that needs help ─────────────────────────────────────────────

test('from the first check, Team C needs attention: the stuck card, and only it', () => {
    // Re-test 3 Dec (R19): the card came up half a minute in, so the hub
    // read 0 beside the dashboard's 1. Team C has done nothing for seven
    // minutes when the class is set up.
    const { store, state } = openClass();
    assert.deepEqual(cards(store, state, T0), STUCK);
    assert.deepEqual(cards(store, state, T0 + 5000), STUCK);
});

test('every screen tells one story: who did what, who wrote what, and how far each team is', () => {
    // Re-test 3 Dec (R19): Team C read "Last active: now" while flagged,
    // every team "Drafting · 7 words", and one role 100% and three 0%.
    const { store, state } = openClass();
    const team = (l) => W.teamId(l);
    const events = (l) => Object.values(store.events).filter((e) => e.teamId === team(l));
    const last = (l) => Math.max(...events(l).map((e) => Date.parse(e.timestamp)));
    // Team C has done nothing for seven minutes; the others are at work.
    assert.equal(Math.round((T0 - last('C')) / MIN), W.OPEN_HISTORY_MIN - W.OPEN_STUCK_AFTER_MIN + 1);
    for (const l of ['A', 'B', 'D']) assert.ok(T0 - last(l) < 3 * MIN, l);
    // Its devices stay on, and it has no draft: no writing card beside the stuck one.
    const drafts = (l) => Object.values(store.teamDrafts).filter((d) => d.teamId === team(l) && !d.submitted);
    assert.deepEqual(drafts('C'), []);
    // The others' drafts differ; Team A's report is in, and it writes its second.
    const words = ['A', 'B', 'D'].map((l) => drafts(l)[0].text.split(/\s+/).length);
    assert.ok(words.every((n) => n > 7), words.join(', '));
    assert.equal(Object.values(store.teamDrafts).filter((d) => d.teamId === team('A') && d.submitted).length, 1);
    // Shares come from more than one role in every team.
    for (const l of ['A', 'B', 'C', 'D']) {
        const roles = new Set(events(l).filter((e) => e.eventType === 'cases_info_sharing').map((e) => e.data.role));
        assert.ok(roles.size >= 2, `${l}: ${[...roles].join(', ')}`);
    }
    // Progress is reports sent out of the stations: Team A's one report.
    const beat = (l) => Object.values(store.sessions).find((x) => x.teamName === 'Team ' + l);
    const stations = state.scenario.locations.length;
    assert.equal(beat('A').progressPercentage, Math.round(100 / stations));
    for (const l of ['B', 'C', 'D']) assert.equal(beat(l).progressPercentage, 0, l);
    // Nobody moves on without a report.
    run(store, state, T0 + 5000, T0 + 30 * MIN);
    for (const l of ['B', 'D']) assert.equal(state.teams[l].loc, 0, l);
});

test('the week 4 teams write with "a little help", so Analytics shows both kinds and not "full help 100%"', () => {
    // Until 2 January 2027 no team of the class logged its help, and the panel read the sample class's alone.
    const { store, state } = openClass();
    const help = (s) => Object.values(s.events).filter((e) => e.eventType === 'scaffolding_selection');
    const of = (l) => help(store).filter((e) => e.teamId === W.teamId(l)).map((e) => [e.data.level, e.data.locationIndex]);
    assert.equal(state.stalled.C.open, true);
    assert.deepEqual(['A', 'B', 'C', 'D'].map(of), [[['low', 0], ['low', 1]], [['low', 0]], [], [['low', 0]]],
        'one record a form, the Recorder\u2019s; Team C has not opened its form');
    for (const e of help(store)) assert.equal(store.sessions[e.sessionId].role, 'recorder');
    // Team A's finished report names the help it was written with: shown before it was sent, after the lesson began.
    const [first] = help(store).filter((e) => e.teamId === W.teamId('A') && e.data.locationIndex === 0);
    const sent = Object.values(store.events).find((e) => e.eventType === 'writing_submission');
    assert.ok(Date.parse(first.timestamp) < Date.parse(sent.timestamp) - 5 * MIN);
    assert.ok(Date.parse(first.timestamp) > state.sessionStartMs);
    // Once a form, however long the class works; Team C's comes with its report, once help reaches it.
    store.hints = { h: { teamId: TEAM_C, createdAt: new Date(T0 + MIN).toISOString() } };
    run(store, state, T0, T0 + 30 * MIN);
    assert.deepEqual(['A', 'B', 'C', 'D'].map(of), [[['low', 0], ['low', 1]], [['low', 0]], [['low', 0]], [['low', 0]]]);
    // The evaluation's walkthrough stays as its scripts are: no such record.
    const built = W.seed({ nowMs: T0, sector, vocabSpec });
    const store2 = plain(built.store);
    run(store2, plain(built.state), T0, T0 + 10 * MIN);
    assert.deepEqual(help(store2), []);
});

test('the card stays while the class works on; Team C writes nothing, so it is the one card', () => {
    const { store, state } = openClass();
    let checks = 0;
    run(store, state, T0 + 60000, T0 + 25 * MIN, (t, c) => {
        checks++;
        assert.deepEqual(c, STUCK, `at +${(t - T0) / MIN} min: ${c.join(', ')}`);
    });
    assert.ok(checks > 90);
});

test('a hint to Team C reaches it: it carries on half a minute later, and the class stays clear', () => {
    const { store, state } = openClass();
    run(store, state, T0, T0 + 3 * MIN);
    const sentAt = T0 + 3 * MIN + 2000;
    store.hints = { [TEAM_C + '__' + sentAt]: { teamId: TEAM_C, text: 'Teacher hint', kind: 'location', createdAt: new Date(sentAt).toISOString() } };
    assert.equal(W.takeHelp(store, state, sentAt + 3000), 'noted');
    assert.deepEqual(cards(store, state, sentAt + 20000), STUCK, 'the team reads the hint first');
    assert.equal(W.takeHelp(store, state, sentAt + W.OPEN_HELP_TAKES_MS + 1000), 'carried');
    assert.deepEqual(state.stalled, {});
    run(store, state, sentAt + W.OPEN_HELP_TAKES_MS + 5000, sentAt + 35 * MIN, (t, c) => {
        assert.deepEqual(c, [], `card(s) at +${((t - T0) / MIN).toFixed(1)} min: ${c.join(', ')}`);
    });
});

test('a nudge or more support counts as help; help for another team, or from before the stall, does not', () => {
    const at = (ms) => new Date(ms).toISOString();
    const other = openClass();
    other.store.hints = { a: { teamId: W.teamId('B'), createdAt: at(T0 + MIN) } };
    assert.equal(W.takeHelp(other.store, other.state, T0 + 2 * MIN), '', 'another team\u2019s hint');
    const early = openClass();
    early.store.hints = { a: { teamId: TEAM_C, createdAt: at(T0 - (W.OPEN_HISTORY_MIN - W.OPEN_STUCK_AFTER_MIN + 2) * MIN) } };
    assert.equal(W.takeHelp(early.store, early.state, T0 + 2 * MIN), '', 'sent before the team stalled');
    for (const collection of ['nudges', 'interventions']) {
        const c = openClass();
        c.store[collection] = { a: { teamId: TEAM_C, createdAt: at(T0 + MIN) } };
        assert.equal(W.takeHelp(c.store, c.state, T0 + MIN + 5000), 'noted', collection);
    }
});

test('the walkthrough keeps its own alert: its class has no team stalled until its button', () => {
    const built = W.seed({ nowMs: T0, sector, vocabSpec });
    assert.deepEqual(plain(built.state.stalled), {});
    assert.equal(W.takeHelp(plain(built.store), plain(built.state), T0 + MIN), '');
});

test('the teacher tab takes help at every check, and rewrites the store only when the team carries on', () => {
    const pump = code(lift(WALK, 'function pump() {'));
    const helpAt = pump.indexOf('takeHelp(');
    const minuteGate = pump.indexOf('nowMs - (state.lastTickAt || 0) < TICK_MS - 5000');
    assert.ok(helpAt !== -1 && minuteGate > helpAt, 'before the once-a-minute gate');
    assert.match(pump, /if \(due\) db\.mutate\(function \(store\) \{ step = takeHelp\(store, state, nowMs\); \}\);/);
    assert.match(pump, /else step = takeHelp\(db\.read\(\), state, nowMs\);/);
});

// ─── The Tourism class's members are students ─────────────────────────────

test('the class\u2019s sixteen members have student records under the demonstration account', () => {
    const { store } = openClass();
    const members = Object.values(store.teams).filter((t) => t.classId === W.SPEC_ID).flatMap((t) => t.members);
    assert.equal(members.length, 16);
    const byEmail = new Map(Object.values(store.students).map((s) => [s.email, s]));
    for (const m of members) {
        const s = byEmail.get(m.email);
        assert.ok(s, m.email + ' has a student record');
        assert.equal(s.name, m.name);
        assert.deepEqual(s.teacherUids, [W.TEACHER_UID], 'visible to the demo teacher (MCStudentQuery)');
    }
});

// ─── The sample class: students to place, a report to grade ──────────────

const BOOT_CONSTS = (DEMO.slice(DEMO.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');

function seedBlock() {
    const at = DEMO.indexOf('    function seedSample() {');
    const tryAt = DEMO.indexOf('    try {', at);
    let depth = 0, i = DEMO.indexOf('{', tryAt);
    for (; i < DEMO.length; i++) { if (DEMO[i] === '{') depth++; else if (DEMO[i] === '}') { depth--; if (depth === 0) break; } }
    return DEMO.slice(tryAt, DEMO.indexOf('}', DEMO.indexOf('catch', i)) + 1);
}

/** demo-mode.js seedSample, run on a fake storage; returns the cells and the window it set. */
function seedSample(cells = {}) {
    const localStorage = {
        getItem: (k) => (k in cells ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; },
    };
    const win = { MARSVET_DEMO_STORAGE: { isolated: true, prefix: 'demo-open:' } };
    new Function('localStorage', 'window', BOOT_CONSTS + '\n' + seedBlock())(localStorage, win);
    return { cells, store: JSON.parse(cells.__fakefs || '{}'), win };
}

test('four sample students wait to be placed in the sample class, so "Form teams" can be tried at once', () => {
    const { store, cells } = seedSample();
    const rostered = new Set(Object.values(store.teams).flatMap((t) => t.roster));
    const waiting = Object.values(store.students).filter((s) => !rostered.has(s.email));
    assert.deepEqual(waiting.map((s) => s.email).sort(),
        ['studentl@classroom.local', 'studentm@classroom.local', 'studentn@classroom.local', 'studento@classroom.local']);
    assert.ok(waiting.every((s) => s.teacherUids.includes('fake-teacher-uid')), 'claimed: they show under "Not in a team yet"');
    const cls = JSON.parse(cells['marsvet-classes'])[0];
    assert.ok(waiting.every((s) => cls.students.some((c) => c.email === s.email)), 'on the class\u2019s own list');
});

/** The Grading tab's three reads for a class (hub.html mcLoadPendingSubmissions), on the store. */
function gradingEvents(store, { className, classId, uid }) {
    const sessions = Object.entries(store.sessions || {}).filter(([, s]) => s.teacherUid === uid
        && (s.className === className || s.classId === classId)).map(([id]) => id);
    return Object.values(store.events || {}).filter((e) => e.teacherUid === uid
        && sessions.includes(e.sessionId) && e.eventType === 'writing_submission');
}

test('the sample class has a report to grade, found the way its Grading tab finds one', () => {
    const { store } = seedSample();
    const className = (BOOT_CONSTS.match(/var DEMO_CLASS_NAME = '([^']*)';/) || [])[1];
    const found = gradingEvents(store, { className, classId: 'C00', uid: 'fake-teacher-uid' });
    assert.equal(found.length, 1);
    const session = store.sessions[found[0].sessionId];
    assert.equal(session.teamName, 'Team Phoenix');
    assert.equal(session.teamId, 'T002');
    assert.equal(session.scenarioId, 'hvac-refrigeration-01');
    assert.ok(session.endTime, 'an earlier lesson: never a live team on the dashboard');
    assert.doesNotMatch(found[0].sessionId, /^demo_/, 'the analytics views drop demo_ sessions');
    const pending = store.pendingSubmissions['T002__hvac-refrigeration-01__loc0'];
    assert.equal(pending.status, 'final');
    assert.equal(pending.responseText, found[0].data.responseText);
});

test('the report is the week\u2019s form filled in: the Grading tab lines it up with the answer key, every checked answer right', () => {
    const { store } = seedSample();
    const ev = Object.values(store.events).find((e) => e.eventType === 'writing_submission');
    const ctx = { window: {}, console };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/answer-match.js'), ctx);
    vm.runInContext(read('ar-app/js/answer-key.js'), ctx);
    const AK = ctx.window.AnswerKey || ctx.AnswerKey;
    const scenario = scenarios['hvac-refrigeration'].scenarios.find((s) => s.id === 'hvac-refrigeration-01');
    const location = scenario.locations[ev.data.locationIndex];
    const blanks = AK.reconstructBlanks(location.writingTask.scaffolding.high.template, ev.data.responseText);
    assert.ok(Array.isArray(blanks), 'the report lines up with the template');
    assert.equal(blanks.length, location.writingTask.scaffolding.high.answers.length);
    const mirror = AK.buildMirror(location, ev.data.responseText, 'en');
    assert.equal(mirror.aligned, true);
    assert.equal(mirror.counts.factual, 5);
    assert.deepEqual(plain(mirror.counts), { correct: 5, wrong: 0, empty: 0, open: 7, factual: 5 },
        JSON.stringify(mirror.rows.map((r) => [r.label, r.status])));
    assert.equal(ev.data.wordCount, ev.data.responseText.trim().split(/\s+/).length);
});

test('the sample report names the help it was written with, as the class of week 1 logs it', () => {
    // Until 2 January 2027 Analytics had a dash there, beside two reports that name theirs.
    const { store } = seedSample();
    const ev = Object.values(store.events).find((e) => e.eventType === 'writing_submission');
    const help = Object.values(store.events).filter((e) => e.eventType === 'scaffolding_selection' && e.sessionId === ev.sessionId);
    assert.deepEqual(help.map((e) => [e.teamId, e.data.level, e.data.locationIndex]), [['T002', 'high', ev.data.locationIndex]]);
    const opened = Date.parse(help[0].timestamp);
    assert.ok(opened < Date.parse(ev.timestamp) - ev.data.timeSpentSeconds * 1000, 'the form opened before the team wrote');
    assert.ok(opened > Date.parse(store.sessions[ev.sessionId].startTime));
});

test('seeding again on every page adds nothing and resets nothing', () => {
    const first = seedSample();
    const again = seedSample(first.cells);
    assert.deepEqual(Object.keys(again.store.events), Object.keys(first.store.events));
    assert.deepEqual(again.store.sessions, first.store.sessions);
    assert.equal(Object.keys(again.store.students).length, 15);
});

// ─── Restart the demo ───────────────────────────────────────────────────

function restartRun({ before }) {
    const cells = new Map(Object.entries(before));
    const localStorage = {
        getItem: (k) => (cells.has(k) ? cells.get(k) : null),
        setItem: (k, v) => cells.set(k, String(v)),
        removeItem: (k) => cells.delete(k),
    };
    const window = {
        MarsvetWalkthrough: W,
        SCENARIOS_DATA: { tourism: sector },
        MARSVET_DEMO_STORAGE: { isolated: true, prefix: 'demo-open:', SEED_VERSION: 'v-test', wipe: () => cells.clear() },
    };
    const seedSampleFn = 'function seedSample() {\n' + seedBlock() + '\n}';
    const body = [
        BOOT_CONSTS,
        "var RESTART_KEY = (" + JSON.stringify((DEMO.match(/var RESTART_KEY = '([^']+)';/) || [])[1]) + ");",
        seedSampleFn,
        lift(DEMO, 'function loadOnce(src, present) {'),
        lift(DEMO, 'function restartDemo() {'),
        'return restartDemo();',
    ].join('\n');
    const fetch = async () => ({ ok: true, json: async () => vocabSpec });
    // eslint-disable-next-line no-new-func
    return new Function('window', 'localStorage', 'fetch', 'document', body)(window, localStorage, fetch, {})
        .then(() => cells);
}

test('"Restart the demo" empties the open demo and seeds it again as "Enter as a teacher" does: the lesson runs, the teams come back', async () => {
    // The state a visitor leaves behind: the lesson ended, a grade given, Greek chosen.
    const before = {
        'marsvet_language': 'el',
        'marsvet-active-session': JSON.stringify({ sessionId: 'old', state: 'ended' }),
        '__fakefs': JSON.stringify({ classSessions: { old: { className: W.OPEN_CLASS_NAME, state: 'ended' } }, gradingDecisions: { x: { grade: '15' } } }),
        'demo-seed-version': 'v-old',
    };
    const cells = await restartRun({ before });
    const store = JSON.parse(cells.get('__fakefs'));
    const sessions = Object.values(store.classSessions);
    assert.deepEqual(sessions.map((s) => [s.className, s.state]), [[W.OPEN_CLASS_NAME, 'active']], 'one running lesson, a new one');
    assert.equal(Object.values(store.teams).filter((t) => t.classId === W.SPEC_ID).length, 4, 'its four teams');
    assert.equal(store.gradingDecisions, undefined, 'what the visitor changed is undone');
    assert.equal(cells.get('marsvet-active-session'), undefined);
    assert.deepEqual(JSON.parse(cells.get('marsvet-classes')).map((c) => c.name), ['Demo · HVAC & Refrigeration', W.OPEN_CLASS_NAME]);
    assert.deepEqual(store.teacherClasses['fake-teacher-uid'].classes.map((c) => c.name), ['Demo · HVAC & Refrigeration', W.OPEN_CLASS_NAME]);
    const state = JSON.parse(cells.get(W.STATE_KEY));
    assert.equal(state.open, true);
    assert.ok(state.stalled[W.OPEN_STUCK_TEAM] && state.stalled[W.OPEN_STUCK_TEAM].open, 'and a team will need help again');
    assert.equal(cells.get('marsvet_language'), 'el', 'the visitor\u2019s language is kept');
    assert.equal(cells.get('demo-seed-version'), 'v-test', 'so the reload does not empty the namespace again');
    assert.ok(cells.get('marsvet-demo-restart'), 'other open-demo tabs are told');
});

test('the ribbon offers the restart on the open demo\u2019s teacher pages only, and other open-demo tabs follow it', () => {
    const fnSrc = lift(DEMO, 'function demoRestartable() {');
    const restartable = (path, { isolated = true, walkthrough = null, prefix = 'demo-open:' } = {}) =>
        new Function('isolated', 'walkthrough', 'window', fnSrc + '\nreturn demoRestartable();')(
            isolated, walkthrough, { location: { pathname: path }, MARSVET_DEMO_STORAGE: { prefix } });
    for (const p of ['/hub.html', '/teacher-dashboard/index.html', '/teacher-dashboard/', '/analytics/teacher-dashboard.html']) {
        assert.equal(restartable(p), true, p);
    }
    for (const p of ['/index.html', '/scene-viewer.html', '/student-progress.html', '/demo.html']) assert.equal(restartable(p), false, p);
    assert.equal(restartable('/hub.html', { walkthrough: 'teacher-evaluation' }), false, 'the walkthrough has its own Start again');
    assert.equal(restartable('/hub.html', { prefix: 'demo-cam:' }), false, 'the camera demo has its own');
    assert.equal(restartable('/hub.html', { isolated: false }), false, 'never on shared storage');
    const ribbon = DEMO.slice(DEMO.indexOf('function ribbon() {'), DEMO.indexOf('\n    }', DEMO.indexOf('function ribbon() {')));
    assert.match(ribbon, /var restartable = demoRestartable\(\);/);
    // In the DEMO bar's actions beside "Exit" (a bar in the page's flow, so no
    // pointer-events juggling: tests/unit/demo-ribbon-taps).
    assert.match(ribbon, /<span class="mv-demo-bar-actions">'\s*\+ \(restartable\s*\? '<a href="#" id="marsvet-demo-restart"/);
    assert.match(ribbon, /restartDemo\(\)\.then\(function \(\) \{\s*window\.hubLeaving = true;[^\n]*\n\s*window\.location\.reload\(\);/);
    assert.match(code(DEMO), /if \(e\.key !== RESTART_KEY \|\| !e\.newValue\) return;\s*window\.hubLeaving = true;\s*window\.location\.reload\(\);/);
});

// ─── The QR code stays in the demo ─────────────────────────────────────────

test('in a demonstration tab the QR code leads to the demo\u2019s student entry; a real tab keeps the app\u2019s address', () => {
    const at = HUB.indexOf("const baseUrlInput = document.getElementById('base-url');");
    assert.notEqual(at, -1);
    const block = lift(HUB, 'if (baseUrlInput) {', at);
    const isDemo = lift(HUB, 'function hubIsDemoTab() {');
    const field = (demo) => {
        const input = { value: '', addEventListener() {} };
        new Function('baseUrlInput', 'window', 'localStorage', 'sessionStorage', isDemo + '\n' + block)(
            input, { location: { href: 'https://ar-vet.web.app/hub.html' } },
            { getItem: () => null, setItem() {}, removeItem() {} },
            { getItem: (k) => (demo && k === 'marsvet-demo-mode' ? '1' : null) });
        return input.value;
    };
    assert.equal(field(true), 'https://ar-vet.web.app/demo.html');
    assert.equal(field(false), 'https://ar-vet.web.app/');
    const qr = lift(HUB, 'async function generateQRs() {');
    assert.match(qr, /const demoQr = hubIsDemoTab\(\);/);
    assert.match(qr, /'Scan to open the MARS-VET demo'/);
    assert.match(qr, /On the phone, choose “Enter as a student”\./);
});

test('the open demo\u2019s seed version moved on, so a browser holding the earlier sample starts from the new one', () => {
    const v = (STORAGE.match(/var DEMO_SEED_VERSION = '([^']+)';/) || [])[1];
    assert.ok(v);
    assert.notEqual(v, '2026-12-02d', 'the version main shipped the earlier sample with');
});
