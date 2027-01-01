/**
 * Teacher orchestration dashboard: session-model consolidation and KPI logic.
 *
 * The dashboard manages the SAME classSessions doc and localStorage
 * 'marsvet-active-session' record the hub does (students join the hub's
 * `classSessions` MARS-XXXX docs via js/session-join.js). It must not run a SECOND
 * session system: a Start Session that wrote a 6-char code to `sessionControl`, a
 * collection no student flow joins, would create phantom, conflicting session state.
 * The tests pin that contract, the analytics-tile id fix (writes must target ids
 * that exist in index.html), and the shared ACTIVE_WINDOW_MS "active" definition.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { sessionBatch, lessonControls } from './session-start.mjs';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV, loadUmd } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '..', '..', 'ar-app', 'teacher-dashboard', 'dashboard.js');
const HTML = resolve(here, '..', '..', 'ar-app', 'teacher-dashboard', 'index.html');

const MIN = 60 * 1000;

function stubElement() {
    return {
        style: {},
        classList: { toggle() {}, add() {}, remove() {} },
        textContent: '',
        innerHTML: '',
        title: '',
        children: { length: 0 },
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        setAttribute() {},
        insertAdjacentHTML() {},
        removeChild() {},
        appendChild() {},
        remove() {},
    };
}

function fakeLocalStorage() {
    const store = new Map();
    return {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        _store: store,
    };
}

/**
 * Firestore stub: records writes, returns empty query results, and lets a
 * doc snapshot listener attach as a no-op.
 */
function fakeDb(ops) {
    function query() {
        return {
            where: query,
            orderBy: query,
            limit: query,
            get: async () => ({ empty: true, docs: [] }),
        };
    }
    return {
        batch: sessionBatch,
        collection(col) {
            return {
                where: (...a) => { void a; return query(); },
                orderBy: query,
                limit: query,
                get: async () => ({ empty: true, docs: [] }),
                doc(id) {
                    return {
                        set: async (data) => ops.push({ op: 'set', col, id, data }),
                        update: async (data) => ops.push({ op: 'update', col, id, data }),
                        onSnapshot: () => () => {},
                        get: async () => ({ exists: false }),
                    };
                },
                add: async (data) => ops.push({ op: 'add', col, data }),
            };
        },
    };
}

function loadDashboard({ requestedIds } = {}) {
    const code = readSource(SRC, 'utf8');
    const localStorage = fakeLocalStorage();
    const win = { localStorage, addEventListener() {}, dispatchEvent() {} };
    const ctx = {
        window: win,
        localStorage,
        document: {
            addEventListener() {},
            getElementById: (id) => {
                if (requestedIds) requestedIds.add(id);
                return stubElement();
            },
            querySelector: () => null,
            querySelectorAll: () => [],
            createElement: () => stubElement(),
            body: stubElement(),
        },
        console: { log() {}, info() {}, warn() {}, error() {} },
        // Compat-SDK sentinel used by unlockCurrentSession
        firebase: { firestore: { FieldValue: { delete: () => '__DELETE__', increment: (n) => ({ __increment: n }) } } },
        mvAlert: (msg) => { ctx._alerts.push(msg); },
        mvConfirm: async () => true,
        MutationObserver: function () { return { observe() {} }; },
        setInterval: () => 0,
        // The fix armed a real auto-lock timer inside startNewSession. Recorded
        // instead of executed, so a test can assert WHAT was scheduled
        // without waiting 45 minutes for it.
        setTimeout: (fn, ms) => { ctx._timers.push({ fn, ms }); return ctx._timers.length; },
        clearTimeout: (id) => { if (id) ctx._timers[id - 1] = null; },
        Date,
        JSON,
        Math,
        Number,
        Object,
        Array,
        Promise,
        _alerts: [],
        _timers: [],
    };
    win.AppState = lessonControls(localStorage);
    ctx.globalThis = ctx;
    vm.runInNewContext(code, withMV(ctx));
    return { D: win.Dashboard, win, ctx, localStorage };
}

// ─── M4: one session model (classSessions, MARS-XXXX) ─────────────────────

function seedClassState(win) {
    win.localStorage.setItem('marsvet-classes', JSON.stringify([
        { name: 'HVAC QA A', week: 3, track: 'hvac', specId: 'C01' },
        { name: 'Default Class', week: 1, isDefault: true },
    ]));
    win.localStorage.setItem('marsvet-selected-class', 'HVAC QA A');
    win.SCENARIOS_DATA = {
        'hvac-refrigeration': {
            name: 'HVAC & Refrigeration',
            scenarios: [
                { id: 'hvac-refrigeration-03', week: 3, locations: [
                    { id: 'a', order: 1, name: { en: 'The Technician\'s Perspective' } },
                    { id: 'b', order: 2, name: { en: 'The Customer\'s Perspective' } },
                ] },
            ],
        },
    };
}

test('startNewSession creates a hub-shaped classSessions doc (MARS code), no sessionControl writes', async () => {
    const { D, win, localStorage } = loadDashboard();
    const ops = [];
    D.db = fakeDb(ops);
    seedClassState(win);

    await D.startNewSession();

    const sets = ops.filter((o) => o.op === 'set');
    assert.equal(sets.length, 1, 'exactly one session doc created');
    const doc = sets[0];
    assert.equal(doc.col, 'classSessions', 'the HUB collection, not sessionControl');
    assert.match(doc.data.classCode, /^MARS-[A-Z0-9]{4}$/, 'same code format students join with');
    assert.equal(doc.data.className, 'HVAC QA A');
    assert.equal(doc.data.classId, 'C01');
    assert.equal(doc.data.scenarioId, 'hvac-refrigeration-03', 'scenario resolved from the class week/track');
    assert.equal(doc.data.state, 'active');
    assert.ok(ops.every((o) => o.col !== 'sessionControl'), 'legacy sessionControl path is gone');

    // The attention queue reads the stored record — the contract must hold.
    const stored = JSON.parse(localStorage.getItem('marsvet-active-session'));
    assert.equal(stored.sessionId, doc.id);
    assert.equal(stored.classCode, doc.data.classCode);
    assert.equal(stored.state, 'active');
    assert.ok(stored.startTime, 'startTime present for the session timer + cutoff');
});

test('lock / unlock / end drive the SAME classSessions doc and keep the local record in step', async () => {
    const { D, win, localStorage } = loadDashboard();
    const ops = [];
    D.db = fakeDb(ops);
    seedClassState(win);
    await D.startNewSession();
    const sessionId = D.classSession.sessionId;
    ops.length = 0;

    await D.lockCurrentSession();
    let update = ops.find((o) => o.op === 'update');
    assert.equal(update.col, 'classSessions');
    assert.equal(update.id, sessionId);
    assert.equal(update.data.state, 'locked');
    assert.ok(update.data.lockedAt, 'lockedAt stamped (hub/attention-queue field)');
    assert.equal(JSON.parse(localStorage.getItem('marsvet-active-session')).state, 'locked');

    ops.length = 0;
    await D.unlockCurrentSession();
    update = ops.find((o) => o.op === 'update');
    assert.equal(update.id, sessionId);
    assert.equal(update.data.state, 'active');
    assert.equal(JSON.parse(localStorage.getItem('marsvet-active-session')).state, 'active');

    ops.length = 0;
    await D.endCurrentSession();
    update = ops.find((o) => o.op === 'update');
    assert.equal(update.id, sessionId);
    assert.equal(update.data.state, 'ended');
    assert.ok(update.data.endTime, 'endTime stamped like the hub End Session');
    assert.equal(localStorage.getItem('marsvet-active-session'), null, 'ended session cleared locally');
    assert.equal(D.classSession, null);
});

test('startNewSession refuses (with guidance) when no scenario is resolvable', async () => {
    const { D, ctx } = loadDashboard();
    const ops = [];
    D.db = fakeDb(ops);
    // no marsvet-classes / SCENARIOS_DATA seeded
    await D.startNewSession();
    assert.equal(ops.length, 0, 'nothing written');
    assert.equal(D.classSession, null);
    assert.equal(ctx._alerts.length, 1, 'teacher told to start from the hub');
});

// ─── M5: analytics tiles write only ids that exist in index.html ──────────

test('updateCollaborationChart touches only element ids defined in index.html', () => {
    const requestedIds = new Set();
    const { D } = loadDashboard({ requestedIds });
    D.speakingChart = { data: { datasets: [{ data: [] }] }, update() {} };
    requestedIds.clear();

    D.updateCollaborationChart({
        id: 'Team X',
        sessions: [{ role: 'navigator' }],
        collaborationScore: 40,
    });

    const html = readSource(HTML, 'utf8');
    const definedIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const id of requestedIds) {
        assert.ok(definedIds.has(id), `dashboard.js writes #${id} but index.html does not define it`);
    }
    // The tiles the sweep found dead/broken must now be live targets.
    assert.ok(requestedIds.has('info-integration-value'), 'integration tile wired');
    assert.ok(requestedIds.has('word-count-value'), 'word-count tile wired');
    assert.ok(requestedIds.has('hints-used-value'), 'hints tile wired');
});

test('word / hint tiles aggregate real events for the group (via teamName or sessionId)', () => {
    const { D } = loadDashboard();
    D._sessionTeam['ssn1'] = 'Team Krios';
    D._recordTeamEvent({ sessionId: 'ssn1', eventType: 'writing_submission', timestamp: new Date().toISOString(), data: { wordCount: 42 } });
    D._recordTeamEvent({ teamName: 'Team Krios', eventType: 'writing_submission', timestamp: new Date().toISOString(), data: { wordCount: 58 } });
    D._recordTeamEvent({ teamName: 'Team Krios', eventType: 'hint_usage', timestamp: new Date().toISOString(), data: { hintType: 'scaffold_hint' } });
    D._recordTeamEvent({ teamName: 'Team Helios', eventType: 'hint_usage', timestamp: new Date().toISOString(), data: {} });

    const stats = D._teamEventStats('Team Krios');
    assert.equal(stats.wordsSubmitted, 100);
    assert.equal(stats.hintsUsed, 1);
});

// ─── m9: one documented definition of "active" ─────────────────────────────

test('a group is active only with a signal inside ACTIVE_WINDOW_MS', () => {
    const { D } = loadDashboard();
    assert.equal(D.ACTIVE_WINDOW_MS, 10 * MIN, 'shared with analytics/teacher-dashboard.html');
    assert.equal(D._isGroupActive({ status: 'active', lastSignalMs: Date.now() - 2 * MIN }), true);
    assert.equal(D._isGroupActive({ status: 'active', lastSignalMs: Date.now() - 11 * MIN }), false, 'silent groups age out');
    assert.equal(D._isGroupActive({ status: 'active', lastSignalMs: 0 }), false, 'no signal, not active');
    assert.equal(D._isGroupActive({ status: 'completed', lastSignalMs: Date.now() }), false);
});

test('updateGroup: doc timestamps set the signal; live changes refresh it; events bump it', () => {
    const { D } = loadDashboard();
    const oldStart = new Date(Date.now() - 30 * MIN).toISOString();

    // Initial snapshot replay of an old doc → not active.
    D.updateGroup({ id: 's1', teamName: 'Team Old', startTime: oldStart, currentLocationIndex: 0 });
    assert.equal(D._isGroupActive(D.groups['Team Old']), false);

    // A live 'modified' change → active now.
    D.updateGroup({ id: 's1', teamName: 'Team Old', startTime: oldStart, currentLocationIndex: 1 }, true);
    assert.equal(D._isGroupActive(D.groups['Team Old']), true);

    // Fresh event for another old group bumps it via the session map.
    D.updateGroup({ id: 's2', teamName: 'Team Evt', startTime: oldStart, currentLocationIndex: 0 });
    assert.equal(D._isGroupActive(D.groups['Team Evt']), false);
    D._recordTeamEvent({ sessionId: 's2', eventType: 'location_visit', timestamp: new Date().toISOString(), data: {} });
    assert.equal(D._isGroupActive(D.groups['Team Evt']), true);
});

// Every phone of a team reports its own station once a minute, and the card
// followed the last one to report: a team on its way to the second station read
// "Station 1/2", "Station 2/2", "Station 1/2" by turns, and its trail showed
// moves that nobody made. Found 25 Dec 2026; fails without the change.
test('a team stands where most of its phones are, whichever of them reported last', () => {
    const { D } = loadDashboard();
    const startTime = new Date(Date.now() - 10 * MIN).toISOString();
    let clock = Date.now() - 5 * MIN;
    const beat = (who, loc, id = who) => {
        D.updateGroup({ id, userId: who, teamName: 'Team Ida', startTime, lastActivityAt: new Date(clock += 1000).toISOString(),
            ...(loc === undefined ? {} : { currentLocationIndex: loc, progressPercentage: 50 * (loc + 1) }) }, true);
        const g = D.groups['Team Ida'];
        return [g.currentLocation, g.progress];
    };
    beat('a', 0); beat('b', 0); beat('c', 0);
    assert.deepEqual(beat('d', 1), [0, 50], 'one phone went ahead');
    assert.deepEqual(beat('a', 0), [0, 50]);
    assert.deepEqual(beat('b', 1), [1, 100], 'two and two: the station they go to');
    assert.deepEqual(beat('a', 0), [1, 100]);
    assert.deepEqual(Array.from(D.groups['Team Ida'].locationHistory), [0, 1], 'one move, once');
    // A phone that has just signed in has no station yet, and a page opened
    // again leaves the student's older session behind.
    assert.deepEqual(beat('e'), [1, 100]);
    assert.deepEqual(beat('a', 1, 'a-again'), [1, 100]);
    assert.deepEqual(beat('c', 0), [1, 100]);
});

// A page that waited through the break took its next lesson, with the summary of
// the last one gone, and went on saying "The session has ended. Teams appear here
// when the next session starts." until the first team joined. Found 25 Dec 2026;
// fails without the change.
test('the next lesson: the teams list stops saying that the lesson has ended', () => {
    const { D, ctx } = loadDashboard();
    const els = {};
    ctx.document.getElementById = (id) => (els[id] ||= stubElement());
    D._showEndSummary({ sessionId: 'one', className: 'Class A', endedMs: Date.now(), teams: 2 }, { quiet: true });
    assert.match(els['groups-grid'].innerHTML, /The session has ended/);
    D.classSession = { sessionId: 'two', className: 'Class A', state: 'active', startTime: new Date().toISOString() };
    D.updateSessionLockUI();
    assert.match(els['groups-grid'].innerHTML, /Waiting for teams/);
});

// A class of students who take no part waited for its teams for ever, and the teacher
// looked for a fault. Fails against the unmodified tree.
test('while it waits, the teams list says who will not come up, in both languages', () => {
    const { D, ctx } = loadDashboard();
    const grid = stubElement();
    ctx.document.getElementById = () => grid;
    D.renderGroups();
    const words = /Students who take no part in the research are not shown here, because the app saves nothing from them\./;
    assert.match(grid.innerHTML, words);
    assert.match(readSource(HTML, 'utf8'), words, 'and before the script has drawn it');
    const table = readSource(resolve(here, '..', '..', 'ar-app/teacher-dashboard/dashboard-i18n.js'), 'utf8');
    assert.match(table, words);
    assert.match(table, /Όσοι δεν συμμετέχουν στην έρευνα δεν φαίνονται εδώ/);
});

// ─── m5: spatial labels come from the active scenario ─────────────────────

test('renderSpatialMarkers labels stations from the active scenario, generic fallback otherwise', async () => {
    const { D, win, ctx } = loadDashboard();
    seedClassState(win);
    let markersEl = null;
    ctx.document.getElementById = (id) => {
        const el = stubElement();
        if (id === 'spatial-markers') { markersEl = el; }
        return el;
    };

    // Active class session pins the scenario.
    D.classSession = { state: 'active', scenarioId: 'hvac-refrigeration-03' };
    await D.renderSpatialMarkers();
    assert.match(markersEl.innerHTML, /The Technician&#39;s Perspective|The Technician's Perspective/);
    assert.match(markersEl.innerHTML, /The Customer/);
    assert.ok(!/Outdoor Unit|Thermostat/.test(markersEl.innerHTML), 'no wrong-domain AC labels');

    // No scenario resolvable → neutral Station N labels.
    D.classSession = null;
    win.localStorage.removeItem('marsvet-classes');
    win.localStorage.removeItem('marsvet-selected-class');
    win.SCENARIOS_DATA = undefined;
    await D.renderSpatialMarkers();
    assert.match(markersEl.innerHTML, /Station 1/);
    assert.ok(!/Outdoor Unit/.test(markersEl.innerHTML));
});

test('the live page names the stations as the teacher’s own copy of the scenario does, and asks for it once', async () => {
    const { D, win, ctx } = loadDashboard();
    seedClassState(win);
    const place = (id, en) => ({ id, locations: [{ name: { en } }] });
    win.SCENARIOS_DATA['hvac-refrigeration'].scenarios.push(place('hvac-refrigeration-01', 'Walk-in Cooler Interior'));
    let markersEl = null, teamsEl = null;
    ctx.document.getElementById = (id) => {
        const el = stubElement();
        if (id === 'spatial-markers') markersEl = el;
        if (id === 'group-positions') teamsEl = el;
        return el;
    };
    D.groups = { 'Team 1': { id: 'Team 1', currentLocation: 0, hasProgress: true, color: '#11657D' } };
    const asked = [], answer = {};
    D.db = { collection: (name) => ({ doc: (id) => ({ get: () => { asked.push(name + '/' + id); return new Promise((ok, no) => { answer[id] = { ok, no }; }); } }) }) };
    const lands = async (id, story) => { answer[id].ok({ exists: !!story, data: () => story }); await new Promise((r) => setImmediate(r)); };
    const lesson = (scenarioId) => { D.classSession = { state: 'active', teacherId: 'teacher', scenarioId }; D.renderSpatialMarkers(); };

    lesson('hvac-refrigeration-03');
    D.renderSpatialMarkers();
    assert.deepEqual(asked, ['customScenarios/teacher__hvac-refrigeration-03']);
    assert.match(markersEl.innerHTML, /The Customer/, 'the ready story’s names until the answer');
    await lands('teacher__hvac-refrigeration-03', place('hvac-refrigeration-03', 'Our own cooler'));
    assert.match(markersEl.innerHTML, /Our own cooler/);
    assert.doesNotMatch(markersEl.innerHTML, /The Customer/);
    assert.match(teamsEl.innerHTML, /title="Team 1 — Our own cooler"/);

    // The next lesson: a late answer about another story does not take its place.
    lesson('custom-late');
    lesson('hvac-refrigeration-01');
    await lands('teacher__hvac-refrigeration-01', place('hvac-refrigeration-01', 'Our own freezer'));
    await lands('teacher__custom-late', place('custom-late', 'Too late'));
    D.renderSpatialMarkers();
    assert.match(markersEl.innerHTML, /Our own freezer/);

    // A story they did not change.
    lesson('hvac-refrigeration-03');
    await lands('teacher__hvac-refrigeration-03', null);
    assert.match(markersEl.innerHTML, /The Customer/);
    assert.doesNotMatch(markersEl.innerHTML, /Our own/);

    // An answer that never came is asked for again when the map is next drawn.
    lesson('custom-late');
    answer['teacher__custom-late'].no(new Error('offline'));
    await new Promise((r) => setImmediate(r));
    D.renderSpatialMarkers();
    assert.equal(asked.filter((a) => a.endsWith('custom-late')).length, 3);
});

test('the live answer sheet follows the saved copy, study class, reset and end, even with late replies', () => {
    const { D, win, ctx } = loadDashboard();
    seedClassState(win);
    win.MARSVET_DecisionText = loadUmd('ar-app/js/decision-text.js').MARSVET_DecisionText;
    const story = win.SCENARIOS_DATA['hvac-refrigeration'].scenarios[0];
    const q = { id: 'check', location: 'a', prompt: { en: 'Which?' }, correctAnswer: 'a',
        options: [{ id: 'a', label: { en: 'Six' } }, { id: 'b', label: { en: 'Eight' } }],
        feedbackByOptionId: { a: { en: 'Take six.' }, b: { en: 'Check the number.' } } };
    story.decisionPoints = [q];
    const own = structuredClone(story);
    own.locations[0].name.en = 'My station';
    own.decisionPoints[0].correctAnswer = 'b';
    own.decisionPoints[0].feedbackByOptionId = { b: { en: 'Use <8> & compare.', el: 'Δες την ένδειξη.' } };
    const els = {};
    ctx.document.getElementById = id => (els[id] ||= stubElement());
    const key = ctx.document.getElementById('lesson-answer-list');
    const panel = ctx.document.getElementById('lesson-answers');
    const doc = (data, metadata) => ({ exists: !!data, data: () => data, metadata });
    const reads = [];
    D.db = { collection: () => ({ doc: () => ({
        get: () => { throw new Error('an open lesson follows changes'); },
        onSnapshot(...args) {
            const watch = { emit: args.find(f => typeof f === 'function') };
            reads.push(watch);
            return () => { watch.closed = true; };
        }
    }) }) };
    function lesson(sessionId, readyOnly = false) {
        D.classSession = { teacherId: 'teacher', sessionId, scenarioId: story.id, state: 'active', readyOnly };
        D.renderSpatialMarkers();
    }
    lesson('first');
    assert.doesNotMatch(key.textContent, /Take six/);
    assert.equal(reads.length, 1);
    reads[0].emit(doc(null, { fromCache: true }));
    assert.doesNotMatch(key.textContent, /Take six/);
    reads[0].emit(doc(own));
    assert.equal(panel.hidden, false);
    assert.match(key.textContent, /My station[\s\S]*Six\nTake six\.[\s\S]*Eight.*Correct answer\nUse <8> & compare/);
    assert.equal(key.innerHTML, '');
    win.MarsI18n = { lang: () => 'el' };
    D.renderSpatialMarkers();
    assert.match(key.textContent, /Δες την ένδειξη/);
    panel.open = true;
    lesson('study', true);
    assert.equal(panel.open, false, 'keep answers private on a class change');
    assert.ok(reads[0].closed);
    reads[0].emit(doc(own));
    D.renderSpatialMarkers();
    assert.equal(reads.length, 1);
    assert.match(key.textContent, /Six.*Correct answer\nTake six/);
    assert.doesNotMatch(els['spatial-markers'].innerHTML, /My station/);
    lesson('second');
    assert.equal(reads.length, 2);
    reads[1].emit(doc(own));
    reads[0].emit(doc(null));
    assert.match(key.textContent, /Δες την ένδειξη/);
    reads[1].emit(doc(null));
    assert.match(key.textContent, /Six.*Correct answer\nTake six/);
    D._clearClassSession();
    assert.ok(reads[1].closed);
    assert.ok(panel.hidden);
    assert.equal(key.textContent, '');
});

function liveCards() {
    const { D, ctx, win, localStorage } = loadDashboard();
    const seen = {}, fields = {};
    const field = id => fields[id] || (fields[id] = stubElement());
    ctx.document.getElementById = field;
    win.MarsErasure = { isErasing: doc => doc.data()._erasurePending };
    D.teacherScope = { uid: 'teacher' };
    D.db = {
        collection(name) {
            return {
                where() { return this; }, orderBy() { return this; }, limit() { return this; },
                doc() { return this; },
                onSnapshot(...args) {
                    const watch = { emit: args.find(a => typeof a === 'function') };
                    seen[name] = watch;
                    return () => { watch.closed = true; };
                }
            };
        }
    };
    D.checkGroupAlerts = D.renderGroupCard = D.renderGroups = D.updateSpatialVisualization = () => {};
    D._showTeamPanel = D.renderSpatialMarkers = D.updateSessionLockUI = D.renderActivityFeed = () => {};
    D.addActivityItem = event => D.activityLog.push(event);
    D.classSession = { sessionId: 'live', teacherId: 'teacher', state: 'active', classCode: 'MARS-NEW1',
        classId: 'C01', className: 'Class A', startTime: new Date().toISOString(), durationMs: 45 * MIN };
    D.setupRealtimeListeners();
    const send = (target, id, fields, type = 'added') => {
        const feed = typeof target === 'string' ? seen[target] : target;
        feed.emit({ docChanges: () => [{ type, doc: { id, data: () => fields } }] });
    };
    const student = { teamName: 'Team Unity', teamId: 'T001', classId: 'C01', teacherUid: 'teacher',
        classCode: 'MARS-NEW1', startTime: D.classSession.startTime, currentLocationIndex: 0, progressPercentage: 50 };
    return { D, win, ctx, field, seen, localStorage, send, student };
}

test('the previous lesson in the same class cannot fill the new lesson with old cards and scores', () => {
    const { D, field, send, student } = liveCards();
    const earlier = { ...student, classCode: 'MARS-OLD1', progressPercentage: 100 };
    send('sessions', 'earlier', earlier);
    assert.deepEqual(Object.keys(D.groups), []);
    assert.equal(field('kpi-avg-progress').textContent, '—');
    send('sessions', 'here', student);
    send('sessions', 'earlier', earlier, 'modified');
    assert.equal(field('kpi-avg-progress').textContent, '50%');
    assert.equal(D.groups[student.teamName].sessions.length, 1);
    send('sessions', 'earlier', earlier, 'removed');
    assert.equal(field('kpi-active-groups').textContent, 1);
});

// Fails against the unmodified tree: nothing asks again.
test('a listener the database refused is asked for again, and what closed meanwhile goes', () => {
    const { D, win, field, send, student } = liveCards();
    const opened = [];
    win.MARSVET_Connection = { feed() {}, listen: (query, next, how) => {
        opened.push({ news: how.news, next });
        return () => {};
    } };
    D.setupRealtimeListeners();
    D._watchClassSessionDoc();
    D._watchForNextLesson();
    assert.deepEqual(opened.map((o) => String(o.news)), ['sessions', 'events', 'teams', 'teams', 'lesson', 'null']);
    const sessions = { emit: opened[0].next };
    send(sessions, 'stays', { ...student, userId: 'u1' });
    send(sessions, 'closed', { ...student, userId: 'u2' });
    const doc = { id: 'stays', data: () => ({ ...student, userId: 'u1' }) };
    opened[0].next({ docs: [doc], docChanges: () => [{ type: 'added', doc }] }, true);
    assert.deepEqual(Array.from(D.groups[student.teamName].sessions, s => s.id), ['stays']);
    assert.equal(field('kpi-active-groups').textContent, 1);
});

test('a session from a different class never removes the team with the same name', () => {
    const { D, field, send, student } = liveCards();
    send('sessions', 'here', student);
    D.selectedGroupId = student.teamName;
    for (const change of ['added', 'modified', 'removed']) {
        send('sessions', 'elsewhere', { ...student, classCode: 'MARS-ELSE', classId: 'C02', teamId: 'T002' }, change);
        assert.equal(D.selectedGroupId, student.teamName);
        assert.equal(field('kpi-active-groups').textContent, 1);
        assert.equal(D.groups[student.teamName].sessions[0].id, 'here');
    }
});

// Fails against the unmodified tree: the card stays, with the deleted session.
test('a session marked for deletion while it is on the page is counted no more', () => {
    const { D, field, send, student } = liveCards();
    send('sessions', 'stays', { ...student, userId: 'u1' });
    send('sessions', 'goes', { ...student, userId: 'u2' });
    send('sessions', 'alone', { ...student, teamName: 'Team Two', teamId: 'T002', userId: 'u3' });
    assert.equal(field('kpi-active-groups').textContent, 2);
    for (const [id, extra] of [['goes', { userId: 'u2' }], ['alone', { teamName: 'Team Two', teamId: 'T002', userId: 'u3' }]]) {
        send('sessions', id, { ...student, ...extra, _erasurePending: true }, 'modified');
    }
    assert.deepEqual(Array.from(D.groups[student.teamName].sessions, s => s.id), ['stays']);
    assert.deepEqual(Object.keys(D.groups), [student.teamName]);
    assert.equal(field('kpi-active-groups').textContent, 1);
    send('sessions', 'never', { ...student, teamName: 'Team Three', _erasurePending: true });
    assert.deepEqual(Object.keys(D.groups), [student.teamName], 'one that comes marked is never shown');
});

test('in a live lesson, the wider admin feed cannot mix in another teacher’s C01', () => {
    const { D, send, student } = liveCards();
    D.teacherScope.isAdmin = true;
    D.setupRealtimeListeners();
    send('sessions', 'other', { ...student, teacherUid: 'colleague', classCode: null });
    assert.deepEqual(Object.keys(D.groups), []);
    send('sessions', 'legacy', { ...student, classCode: null });
    assert.equal(D.groups[student.teamName].sessions.length, 1);
});

// Fails against the unmodified tree: one card, with the words of both. An
// administrator's page with no lesson of its own shows every teacher's teams.
test('two teachers\u2019 teams with one name have a card each, with their own words, hints and phones', () => {
    const { D, send, student } = liveCards();
    D.classSession = null;
    D.teacherScope = { uid: 'admin', isAdmin: true };
    D.setupRealtimeListeners();
    const mine = { ...student, className: 'A1', userId: 'u1' };
    const theirs = { ...mine, teamId: 'T002', teacherUid: 'colleague', className: 'B1', userId: 'u2' };
    const words = (id, sessionId, teamId, wordCount) => send('events', id, { eventId: id, sessionId, teamId, teamName: student.teamName,
        timestamp: Date.now(), eventType: 'writing_submission', data: { wordCount, locationIndex: 0 } });
    send('sessions', 'mine', mine);
    words('late', 'closed', 'T002', 11);          // read before its session
    send('sessions', 'theirs', theirs);
    send('sessions', 'theirs-too', { ...theirs, teamId: null, userId: 'u3' });   // a phone with no roster
    const [a, b] = ['Team Unity', 'Team Unity \u00b7 B1'];
    assert.deepEqual(Object.keys(D.groups), [a, b]);
    assert.deepEqual([a, b].map(id => D._memberCount(D.groups[id])), [1, 2]);
    assert.deepEqual([a, b].map(id => D._realTeamId(id)), ['T001', 'T002']);
    words('one', 'mine', 'T001', 40);
    assert.deepEqual([a, b].map(id => D._teamEventStats(id).wordsSubmitted), [40, 11]);
    assert.equal(D._groupIdForTeamId('T002'), b, 'the hint, the help request and the draft of the second go to it');
    send('teams', 'T002', { name: student.teamName, classId: 'C01', createdBy: 'colleague', maxSize: 3 });
    send('teams', 'T001', { name: student.teamName, classId: 'C01', createdBy: 'teacher', maxSize: 2 });
    assert.deepEqual([a, b].map(id => D._teamSizeForGroup(D.groups[id])), [2, 4], 'a team another teacher formed is not read');

    D.removeSession({ id: 'mine', ...mine });
    assert.deepEqual(Object.keys(D.groups), [b], 'the first one left, not its namesake');
    send('sessions', 'back', { ...mine, userId: 'u4' });
    assert.deepEqual(Object.keys(D.groups).sort(), [a, b], 'and comes back as itself');
    assert.equal(D._teamEventStats(a).wordsSubmitted, 40);
});

test('two teams of one class with one name are told apart by their code', () => {
    const { D, send, student } = liveCards();
    send('sessions', 'one', { ...student, className: 'A1' });
    send('sessions', 'two', { ...student, className: 'A1', teamId: 'T002' });
    send('sessions', 'one-again', { ...student, className: 'A1' });
    assert.deepEqual(Object.keys(D.groups), ['Team Unity', 'Team Unity \u00b7 T002']);
    assert.equal(D.groups['Team Unity'].sessions.length, 2);
    // A phone that sent no team id took the first team of its name; its
    // teammate's phone then says which one it is.
    const other = liveCards();
    other.send('sessions', 'no-roster', { ...student, teamId: null });
    other.send('teams', 'T001', { name: student.teamName, classId: 'C01', createdBy: 'teacher' });
    assert.equal(other.D._realTeamId('Team Unity'), 'T001');
    other.send('sessions', 'two', { ...student, teamId: 'T002' });
    assert.equal(other.D._realTeamId('Team Unity'), 'T002', 'so the messages go to that one');
});

test('adopting a different lesson clears the selection, cards, reports and activity, including another turn of the same class', () => {
    for (const classId of ['C01', 'C02']) {
        const { D, field, localStorage, send, student } = liveCards();
        send('sessions', 'here', student);
        send('events', 'report', { sessionId: 'here', classSessionId: 'live', timestamp: Date.now(),
            eventType: 'writing_submission', data: { wordCount: 34, role: 'recorder' } });
        D.selectedGroupId = student.teamName;
        D.alerts.push({ groupId: student.teamName, resolved: false });
        D._hintsSent[student.teamName] = 2;
        assert.equal(D._teamEventStats(student.teamName).wordsSubmitted, 34);
        const pause = { ...D.classSession, state: 'locked' };
        localStorage.setItem('marsvet-active-session', JSON.stringify(pause));
        D._adoptLocalSessionRecord();
        assert.equal(D.selectedGroupId, student.teamName, 'a pause keeps the lesson');
        const next = { ...D.classSession, classId, state: 'active', sessionId: 'later', classCode: 'MARS-NEW2' };
        localStorage.setItem('marsvet-active-session', JSON.stringify(next));
        D._adoptLocalSessionRecord();
        assert.deepEqual(Object.keys(D.groups), []);
        assert.equal(D.selectedGroupId, null);
        assert.equal(D.alerts.length, 0);
        assert.equal(D.activityLog.length, 0);
        assert.equal(D._teamEvents.length, 0);
        assert.equal(D._teamEventStats(student.teamName).wordsSubmitted, 0);
        assert.equal(D._hintsSent[student.teamName], undefined);
        assert.equal(field('kpi-active-groups').textContent, 0);
        assert.equal(JSON.parse(localStorage.getItem('marsvet-active-session')).sessionId, 'later');
    }
});

test('the new live feeds replay members already in the second lesson and ignore late callbacks', () => {
    const { D, seen, localStorage, send, student } = liveCards();
    const earlier = { ...seen };
    const next = { ...D.classSession, classId: 'C02', sessionId: 'later', classCode: 'MARS-NEW2' };
    const joined = { ...student, classId: next.classId, classCode: next.classCode };
    send('sessions', 'joined', joined);
    assert.deepEqual(Object.keys(D.groups), []);
    localStorage.setItem('marsvet-active-session', JSON.stringify(next));
    D._adoptLocalSessionRecord();
    assert.ok(earlier.sessions.closed && earlier.events.closed && earlier.teams.closed);
    send('sessions', 'joined', joined);
    send('events', 'report', { sessionId: 'joined', classSessionId: 'later', timestamp: Date.now(),
        eventType: 'writing_submission', data: { wordCount: 19 } });
    send(earlier.teams, 'old', { name: student.teamName, createdBy: 'teacher', classId: 'C01' });
    send(earlier.sessions, 'joined', joined, 'removed');
    send(earlier.events, 'late', { sessionId: 'joined', timestamp: Date.now(),
        eventType: 'writing_submission', data: { wordCount: 45 } });
    const team = D.groups[student.teamName];
    assert.equal(team.sessions.length, 1);
    assert.equal(team.teamData, undefined);
    assert.equal(D._teamEventStats(student.teamName).wordsSubmitted, 19);
});

// A page opened in the middle of a lesson: the events listener may answer before
// the sessions listener. The card then read "idle", Active Teams read 0 and the
// words and hints of those events were never counted (fails against the
// unmodified tree, with the events first).
for (const order of ['events first', 'sessions first']) {
    test(`opened half an hour into a lesson, a team at work is active and its words are counted (${order})`, () => {
        const { D, field, send, student } = liveCards();
        D.classSession.startTime = new Date(Date.now() - 30 * MIN).toISOString();
        const mate = { ...student, startTime: D.classSession.startTime };
        const events = () => {
            for (const [id, eventType, data] of [['e1', 'writing_submission', { wordCount: 34, role: 'recorder' }],
                ['e2', 'hint_usage', { hintType: 'scaffold' }]]) {
                send('events', id, { eventId: id, sessionId: 'here', teamId: 'T001', classSessionId: 'live',
                    timestamp: new Date(Date.now() - 20000).toISOString(), eventType, data });
            }
        };
        const sessions = () => send('sessions', 'here', mate);
        if (order === 'events first') { events(); sessions(); } else { sessions(); events(); }
        send('sessions', 'here', mate, 'added');   // the same document again counts nothing twice
        assert.equal(D._isGroupActive(D.groups[student.teamName]), true);
        assert.equal(field('kpi-active-groups').textContent, 1);
        assert.deepEqual({ ...D._teamEventStats(student.teamName) }, { wordsSubmitted: 34, hintsUsed: 1 });
    });
}

// Late in a lesson the first answer holds thousands of events, and this page
// keeps the class's last 500: with the events first, the reports and hints
// before those were dropped uncounted, and every team that had written read 0
// words (fails against the unmodified tree, with the events first).
for (const order of ['events first', 'sessions first']) {
    test(`a report from early in the lesson is counted on a page opened late in it (${order})`, () => {
        const { D, seen, send, student } = liveCards();
        D.classSession.startTime = new Date(Date.now() - 40 * MIN).toISOString();
        const event = (n, eventType, data) => ({ type: 'added', doc: { id: 'd' + n, data: () => ({ eventId: 'e' + n, sessionId: 'here',
            teamId: 'T001', classSessionId: 'live', timestamp: new Date(Date.now() - 30 * MIN + n * 1000).toISOString(), eventType, data }) } });
        const docs = [event(0, 'writing_submission', { wordCount: 34, role: 'recorder' }), event(1, 'hint_usage', { hintType: 'scaffold' })];
        for (let n = 2; n < 1200; n++) docs.push(event(n, 'hotspot_tap', { role: 'critic' }));
        const events = () => seen.events.emit({ docChanges: () => docs });
        const sessions = () => send('sessions', 'here', { ...student, startTime: D.classSession.startTime });
        if (order === 'events first') { events(); sessions(); } else { sessions(); events(); }
        assert.deepEqual({ ...D._teamEventStats(student.teamName) }, { wordsSubmitted: 34, hintsUsed: 1 });
        send('events', 'last', { eventId: 'last', sessionId: 'here', teamId: 'T001', classSessionId: 'live',
            timestamp: new Date().toISOString(), eventType: 'hotspot_tap', data: {} });
        assert.equal(D._teamEvents.length, 500, 'nothing waits once the team is known');
    });
}

// The page is told of open sessions only. A Recorder who had sent the report
// and closed the app before the page was opened, or reloaded, left the team at
// 0 words; the event names its team as well (fails against the unmodified tree).
test('the report of a student who has closed the app counts for the team on a page opened after that', () => {
    const { D, send, student } = liveCards();
    const report = (id, teamId, wordCount) => send('events', id, { eventId: id, sessionId: 'closed-' + id, teamId, classSessionId: 'live',
        timestamp: new Date().toISOString(), eventType: 'writing_submission', data: { wordCount, role: 'recorder' } });
    report('before', 'T001', 60);
    send('sessions', 'here', student);
    report('after', 'T001', 40);
    report('elsewhere', 'T002', 999);
    assert.deepEqual({ ...D._teamEventStats(student.teamName) }, { wordsSubmitted: 100, hintsUsed: 0 });
});

// A phone that is unsure of an answer sends the event again, as a second
// document. The words were counted once, and the feed read "Submitted report
// (34 words) ×2" (fails against the unmodified tree).
test('an event that arrives as two documents is one row in the feed', () => {
    const { D, send, student } = liveCards();
    send('sessions', 'here', student);
    const report = { eventId: 'e1', sessionId: 'here', teamId: 'T001', classSessionId: 'live',
        timestamp: new Date().toISOString(), eventType: 'writing_submission', data: { wordCount: 34, role: 'recorder' } };
    const rows = () => D.activityLog.filter((e) => e.eventType === 'writing_submission').length;
    send('events', 'first', report);
    send('events', 'again', report);
    assert.equal(rows(), 1);
    send('events', 'next', { ...report, eventId: 'e2' });
    assert.equal(rows(), 2, 'another report is another row');
    assert.equal(D._teamEventStats(student.teamName).wordsSubmitted, 68);
});

// After a send that got no answer in time, the writer's phone logs the report,
// and so does the teammate's phone that makes it final: "Words Submitted" read
// 128 for a report of 64, and Analytics, which counts the newest report of a
// station, 64 (fails against the unmodified tree).
for (const order of ['in order', 'out of order', 'before their session']) {
    test(`a station's report logged by two phones counts once, the newest (${order})`, () => {
        const { D, send, student } = liveCards();
        const report = (id, second, locationIndex, wordCount, over) => send('events', id, { eventId: id, sessionId: 'here', teamId: 'T001', classSessionId: 'live',
            timestamp: new Date(Date.now() - 60000 + second * 1000).toISOString(), eventType: 'writing_submission',
            data: { wordCount, role: 'recorder', locationIndex }, ...over });
        const calls = [() => report('e1', 1, 0, 60), () => report('e2', 9, 0, 64), () => report('e3', 20, 1, 30)];
        if (order === 'out of order') calls.reverse();
        if (order !== 'before their session') send('sessions', 'here', student);
        calls.forEach((call) => call());
        send('sessions', 'here', student);
        assert.equal(D._teamEventStats(student.teamName).wordsSubmitted, 94);
    });
}

/** The timer of a session that closed for good. */
const minuteLater = (ctx) => ctx._timers.forEach((t, i) => {
    if (t && t.ms === 60 * 1000) { ctx._timers[i] = null; t.fn(); }
});

// Every page change closes a phone's session and the next page opens it again.
// With all of a team's phones on the way to the AR view, the page let the team
// go: the teacher's chosen team was dropped, with the words being written to
// it, and its alert was ticked off, for 15 minutes at least (fails against the
// unmodified tree).
test('a team on its way to the AR view keeps its card, its alert and its place as the chosen team', () => {
    const { D, ctx, field, send, student } = liveCards();
    const phone = { ...student, userId: 'S001' };
    send('sessions', 'a1', phone);
    field('group-message').value = field('modal-group-message').value = '';
    D.selectGroup('Team Unity');
    field('group-message').value = 'Look at the lower';
    D.createAlert({ type: 'stuck_group', groupId: 'Team Unity', message: 'stuck' });
    const card = D.groups['Team Unity'];

    send('sessions', 'a1', phone, 'removed');
    const same = (when) => {
        assert.equal(D.groups['Team Unity'], card, when);
        assert.equal(D.selectedGroupId, 'Team Unity', when);
        assert.equal(field('group-message').value, 'Look at the lower', when);
        assert.equal(D.alerts[0].resolved, false, when);
        assert.equal(D._memberCount(card), 1, when);
    };
    same('between the two pages');
    send('sessions', 'a1', phone);
    minuteLater(ctx);
    same('in the AR view');

    send('sessions', 'a1', phone, 'removed');           // the app is closed
    let onMap = null;
    D.updateSpatialVisualization = () => { onMap = Object.keys(D.groups); };
    minuteLater(ctx);
    assert.equal(D.groups['Team Unity'], undefined);
    assert.deepEqual(onMap, [], 'its dot leaves the map with it, with no other news from the lesson');
    assert.equal(D.selectedGroupId, null);
    assert.equal(D.alerts[0].resolved, true);
});

test('a student who goes on in another team does not hold the old one for a minute', () => {
    const { D, send, student } = liveCards();
    const phone = { ...student, userId: 'S001' };
    send('sessions', 'a1', phone);
    send('sessions', 'a1', phone, 'removed');
    send('sessions', 'a2', { ...phone, teamId: 'T002', teamName: 'Team Nova' });
    assert.equal(Object.keys(D.groups).join(), 'Team Nova');
    // A new session in the same team is the same student, once.
    send('sessions', 'a2', { ...phone, teamId: 'T002', teamName: 'Team Nova' }, 'removed');
    send('sessions', 'a3', { ...phone, teamId: 'T002', teamName: 'Team Nova' });
    assert.equal(D.groups['Team Nova'].sessions.map((s) => s.id).join(), 'a3');
});

// It was away for longer: the feed said "joined the session"
// again after every AR trip of a pair, and the team came back in the colour of
// another on the map (fails against the unmodified tree).
test('a team whose phones all go to the AR view and back is the team it was', () => {
    const { D, ctx, send, student } = liveCards();
    const other = { ...student, teamId: 'T002', teamName: 'Team Nova' };
    send('sessions', 'a1', student);
    send('sessions', 'b1', other);
    const colour = D.groups['Team Unity'].color;
    send('sessions', 'a1', student, 'removed');
    minuteLater(ctx);
    assert.equal(D.groups['Team Unity'], undefined);
    send('sessions', 'a2', student);
    assert.equal(D.groups['Team Unity'].color, colour);
    assert.notEqual(D.groups['Team Unity'].color, D.groups['Team Nova'].color);
    const joined = () => D.activityLog.filter((e) => e.type === 'group_joined').map((e) => e.groupId).join(', ');
    assert.equal(joined(), 'Team Unity, Team Nova');
    D.setupRealtimeListeners();             // the next lesson
    send('sessions', 'a3', student);
    assert.equal(joined(), 'Team Unity');
});

test('a team silent for half an hour stays idle, whichever listener answers first', () => {
    const { D, field, send, student } = liveCards();
    D.classSession.startTime = new Date(Date.now() - 40 * MIN).toISOString();
    send('events', 'old', { eventId: 'old', sessionId: 'here', classSessionId: 'live', eventType: 'location_visit',
        timestamp: new Date(Date.now() - 30 * MIN).toISOString(), data: {} });
    send('sessions', 'here', { ...student, startTime: D.classSession.startTime });
    assert.equal(D._isGroupActive(D.groups[student.teamName]), false);
    assert.equal(field('kpi-active-groups').textContent, 0);
});

test('sending the only report in a one-station story gives 100% as soon as the story arrives', () => {
    const { D, win, field, seen, send, student } = liveCards();
    const id = 'custom-plant-room';
    D.classSession.scenarioId = id;
    const draft = { teamKey: student.teamId, scenarioId: id, locationIndex: 0, submitted: true, updatedAtMs: Date.now() };
    win.AttentionQueue = { getTeamDrafts: () => ({ teamKeys: [student.teamId], drafts: [draft] }) };
    D._askOwnStory(id);
    send('sessions', 'here', student);
    let card;
    D.renderGroupCard = name => { card = D.createGroupCardHTML(name); };
    seen.customScenarios.emit({ exists: true, data: () => ({ id, locations: [{ id: 'loc_2', order: 1 }] }) });
    assert.equal(field('kpi-avg-progress').textContent, '100%');
    assert.match(card, /Station 1\/1/);
    assert.match(card, /100%/);
    D.updateGroupDetails(student.teamName);
    assert.match(field('group-details-body').innerHTML, /Station 1\/1/);
    seen.customScenarios.emit({ exists: true, data: () => ({ id, locations: [{ id: 'a' }, { id: 'b' }] }) });
    assert.equal(field('kpi-avg-progress').textContent, '50%');
    assert.match(card, /Station 1\/2/);
    // A story from the hub's wizard: two stations, and one report at the last.
    // The team that had sent it stayed at 50% (fails without the change, 25 Dec 2026).
    seen.customScenarios.emit({ exists: true, data: () => ({ id, locations: [{ id: 'a' }, { id: 'b', writingTask: {} }] }) });
    assert.equal(field('kpi-avg-progress').textContent, '100%');
    assert.match(card, /Station 1\/2/);
    assert.match(card, /100%/);
});
