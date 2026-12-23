/**
 * The PX orientation station: every Demo session holds one completed station
 * (Team A's report for station 1), which the researcher opens from the hub's Grading tab
 * before the tasks. Two promises are checked here against the shipped code:
 *
 *   1. Its documents are the ones a real final submission leaves, in the real writers' shapes:
 *      the final pendingSubmissions doc (js/session-lock.js writePendingSubmission, then
 *      commitSubmission), the submitted teamDrafts doc (app.js _finalizeTeamDraft), and the commit
 *      winner's writing_submission and location_consensus events, whose data is compared with
 *      what the real la-module.js trackWritingSubmission logs for the same pending doc
 *      (vocabulary metrics included, against js/vocab-spec.json). The text is as long as the
 *      submit review recommends and every id sits outside the allocators' ranges.
 *   2. The real attention evaluators (all eight, brace-lifted out of
 *      ar-app/teacher-dashboard/attention-queue.js with the snapshot mappers that fill their
 *      caches) raise no card for a seeded lesson or a fresh `run` session that carries it, minute
 *      by minute, while the simulated teams work; the same report made too short does raise
 *      submission-flagged, so the evaluator really reads it. The simulated Team A never writes to
 *      the station again.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const imp = (rel) => import(pathToFileURL(resolve(repo, rel)).href);
const sim = await imp('scripts/px-sim.mjs');
const fx = await imp('scripts/px-fixtures.mjs');

const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const LOCK = read('ar-app/js/session-lock.js');
const APP = appSource();
const LA_SRC = read('ar-app/analytics/la-module.js');
const IDS = read('ar-app/js/pseudonymised-ids.js');

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Top-level keys of the object literal that opens at `marker`. */
function literalKeys(src, marker, from = 0) {
    const at = src.indexOf(marker, from);
    assert.notEqual(at, -1, `${marker} moved`);
    let i = src.indexOf('{', at), depth = 0;
    const start = i;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) break;
    }
    const body = stripComments(src.slice(start + 1, i));
    const keys = [];
    let d = 0;
    for (const line of body.split('\n')) {
        if (d === 0) {
            const m = /^\s*([A-Za-z_$][\w$]*)\s*(?::|,?\s*$)/.exec(line);
            if (m) keys.push(m[1]);
        }
        d += (line.match(/[{[(]/g) || []).length - (line.match(/[}\])]/g) || []).length;
    }
    return keys.sort();
}

/** Brace-match a function out of the source, skipping strings and comments. */
function lift(src, signature, from = 0) {
    const start = src.indexOf(signature, from);
    assert.notEqual(start, -1, `${signature} must still exist`);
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

const MIN = 60000;
const T0 = Date.parse('2026-05-01T10:00:00.000Z');
const s = fx.slot(3);
const scenario = fx.loadScenario(repo);
const TEAM_A = fx.simTeamId(s, fx.ORIENTATION_TEAM);
const stamp = (ms) => ({ ms, toMillis: () => ms });

/** A Firestore stand-in that keeps what the simulator writes. */
function store() {
    const docs = new Map();
    let n = 0;
    const ctx = {
        db: {
            collection: (c) => ({
                doc: (id) => ({ path: `${c}/${id}`, id }),
                where: (field, op, value) => ({
                    async get() {
                        const out = [...docs.entries()]
                            .filter(([p, d]) => p.startsWith(`${c}/`) && op === '==' && d[field] === value)
                            .map(([p, d]) => ({ id: p.split('/')[1], ref: { path: p }, data: () => d }));
                        return { docs: out };
                    },
                }),
            }),
        },
        FieldValue: { serverTimestamp: () => '__server__' },
        Timestamp: { fromMillis: stamp },
    };
    const plan = {
        add(collection, data) { docs.set(`${collection}/auto${++n}`, { ...data }); },
        set(ref, data, opts) { docs.set(ref.path, opts && opts.merge ? { ...(docs.get(ref.path) || {}), ...data } : { ...data }); },
        update() {},
        delete(ref) { docs.delete(ref.path); },
    };
    const inCollection = (c) => [...docs.entries()].filter(([p]) => p.startsWith(`${c}/`))
        .map(([p, d]) => ({ id: p.split('/')[1], d }));
    return { ctx, plan, docs, inCollection };
}

async function orientation(st, session, atMs) {
    await sim.orientationWrites(st.ctx, st.plan, { s, scenario, session, atMs });
}

// ─── 1. The real writers' shapes ────────────────────────────────────────────

test('the orientation pending doc has writePendingSubmission\'s keys plus commitSubmission\'s, and status final', async () => {
    const st = store();
    await orientation(st, fx.demoSessionDoc(s, T0, 'MARS-TEST'), T0);
    const pendingId = fx.pendingSubmissionId(TEAM_A, scenario.id, fx.ORIENTATION_LOCATION);
    assert.match(LOCK, /return `\$\{teamId\}__\$\{scenarioId\}__loc\$\{locationIndex\}`;/, 'session-lock.js _pendingDocIdFor');
    const doc = st.docs.get(`pendingSubmissions/${pendingId}`);
    assert.ok(doc, 'the pending doc is written under the deterministic id');

    const written = literalKeys(LOCK, 'const doc = {', LOCK.indexOf('async writePendingSubmission(data) {'));
    const committed = literalKeys(LOCK, 'tx.update(ref, {', LOCK.indexOf('async commitSubmission(docId, expectedVersion) {'));
    assert.deepEqual(committed, ['finalizedAt', 'finalizedBy', 'status']);
    assert.deepEqual(Object.keys(doc).sort(), [...new Set(written.concat(committed))].sort());
    assert.equal(doc.status, 'final');
    assert.equal(doc.teamId, TEAM_A);
    assert.equal(doc.scenarioId, 'tourism-04');
    assert.equal(doc.locationIndex, fx.ORIENTATION_LOCATION);
    assert.equal(doc.responseText, fx.ORIENTATION_TEXT);
    assert.equal(doc.userText, fx.ORIENTATION_TEXT, 'free text at low scaffolding: the user text is the response');
    assert.equal(doc.wordCount, fx.wordCount(fx.ORIENTATION_TEXT));
    assert.equal(doc.submittedByRole, 'recorder');
    assert.equal(doc.finalizedBy, doc.recorderStudentId, 'the Recorder\'s device won the commit');
    assert.equal(doc.finalizedAt.toMillis(), T0);
    assert.equal(doc.recordedAt.toMillis() + 30000, doc.finalizedAt.toMillis(), 'committed once the undo window passed');
    assert.match(LOCK, /PENDING_WINDOW_MS: 30000/, 'the undo window is still 30 s');
    assert.equal(doc.pendingUntilMs, doc.finalizedAt.toMillis());
    // vocabUsed: the location's terms found in the text, as app.js matches them.
    assert.ok(doc.vocabUsed.length > 0 && doc.vocabUsed.every((t) => scenario.locations[0].vocabulary.includes(t)));
    assert.match(APP, /const vocab = \(loc\?\.content\?\.vocabulary \|\| loc\?\.vocabulary \|\| \[\]\)/);
});

test('the orientation draft is _finalizeTeamDraft\'s submitted doc with the same text', async () => {
    const st = store();
    await orientation(st, fx.demoSessionDoc(s, T0, 'MARS-TEST'), T0);
    const draft = st.docs.get(`teamDrafts/${fx.draftId(TEAM_A, scenario.id, fx.ORIENTATION_LOCATION)}`);
    const payload = literalKeys(APP, 'const payload = {', APP.indexOf('_finalizeTeamDraft(finalText, wordCount, writingStats, integrationResult) {'));
    assert.deepEqual(Object.keys(draft).sort(), payload, 'teamMetrics is added only when CASES mirrors tiles');
    assert.equal(draft.submitted, true);
    assert.equal(draft.text, fx.ORIENTATION_TEXT);
    assert.equal(draft.wordCount, fx.wordCount(fx.ORIENTATION_TEXT));
    assert.equal(draft.submittedAt, T0 - 30000, 'submitted when the Recorder pressed Submit, before the commit');
});

/** la-module.js in a sandbox, with the vocabulary spec app.js loads on boot. */
function loadLA() {
    const store = new Map();
    const api = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); },
        get length() { return store.size; },
        key: (i) => [...store.keys()][i],
    };
    const win = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, localStorage: api };
    const ctx = {
        window: win,
        localStorage: api,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null, referrer: '', title: '' },
        navigator: { userAgent: 'test', language: 'en', onLine: true },
        location: { href: 'http://localhost/', pathname: '/' },
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, Error, RegExp,
        CustomEvent: class { constructor(n, o) { this.type = n; Object.assign(this, o || {}); } },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(LA_SRC, ctx);
    win.__vocabSpec = fx.loadVocabSpec(repo);
    const LA = win.LA;
    LA.isActive = true;
    LA.sessionData = { sessionId: 'sess_test', specialization: 'tourism' };
    const logged = [];
    LA.logEvent = (eventType, data) => { logged.push({ eventType, data: JSON.parse(JSON.stringify(data)) }); };
    return { LA, logged };
}

test('the orientation events carry what the commit winner\'s real trackWritingSubmission and trackLocationConsensus log', async () => {
    const st = store();
    const session = fx.demoSessionDoc(s, T0, 'MARS-TEST');
    await orientation(st, session, T0);
    const pendingId = fx.pendingSubmissionId(TEAM_A, scenario.id, fx.ORIENTATION_LOCATION);
    const pending = st.docs.get(`pendingSubmissions/${pendingId}`);
    const events = st.inCollection('events').map((x) => x.d);
    assert.deepEqual(events.map((e) => e.eventType).sort(), ['location_consensus', 'writing_submission']);

    // _onPendingSubmissionFinalized: the metrics it passes, read from app.js.
    const finalizeAt = APP.indexOf('_onPendingSubmissionFinalized(docId, data) {');
    assert.deepEqual(literalKeys(APP, 'const metrics = {', finalizeAt),
        ['finalizedVia', 'pendingSubmissionId', 'recorderStudentId', 'teamId']);
    assert.match(APP.slice(finalizeAt), /finalizedVia: 'pending-window',/);
    assert.match(APP.slice(finalizeAt), /if \(typeof data\.userText === 'string'\) metrics\.userText = data\.userText;/);
    const { LA, logged } = loadLA();
    LA.trackWritingSubmission(pending.locationIndex, pending.responseText || '', pending.wordCount || 0,
        pending.timeSpentSec || 0, {
            pendingSubmissionId: pendingId,
            finalizedVia: 'pending-window',
            recorderStudentId: pending.recorderStudentId || null,
            teamId: pending.teamId || null,
            userText: pending.userText,
        });
    LA.trackLocationConsensus(pending.locationIndex, true);

    const ws = events.find((e) => e.eventType === 'writing_submission');
    assert.deepEqual(ws.data, logged[0].data, 'writing_submission data, vocabulary metrics included');
    assert.ok(ws.data.professionalVocabCount > 0, 'the tourism wordlist was used, not the generic fallback');
    const lc = events.find((e) => e.eventType === 'location_consensus');
    assert.deepEqual(Object.keys(lc.data).sort(), Object.keys(logged[1].data).sort());
    assert.equal(lc.data.consensus_reached, true);
    assert.equal(lc.data.timestamp, new Date(T0).toISOString());

    // The envelope: the Recorder's device, in the Demo session.
    for (const e of events) {
        assert.equal(e.sessionId, fx.simLaSessionId(s, 'A', fx.ORIENTATION_MEMBER));
        assert.equal(e.participantId, pending.recorderStudentId);
        assert.equal(e.teamId, TEAM_A);
        assert.equal(e.teacherUid, s.uid);
        assert.equal(e.classSessionId, session.sessionId);
        assert.equal(e.timestamp, new Date(T0).toISOString());
        assert.equal(e.savedAt, '__server__');
    }
});

test('the text is a realistic report of the recommended length, and every id stays clear of the allocators', () => {
    const target = Number((APP.match(/const targetWords = (\d+);/) || [])[1]);
    assert.ok(target > 0, 'the submit review\'s recommended length moved');
    const flagged = lift(AQ, 'function evalSubmissionFlagged(session, teams, now) {');
    const min = Number(flagged.match(/var MIN_WORDS = (\d+);/)[1]);
    const max = Number(flagged.match(/var MAX_WORDS = (\d+);/)[1]);
    const words = fx.wordCount(fx.ORIENTATION_TEXT);
    assert.ok(words >= target && words >= min && words <= max, `${words} words, recommended ${target}, expected ${min}..${max}`);
    assert.doesNotMatch(fx.ORIENTATION_TEXT, /[^\x20-\x7e]/, 'plain English');
    // Facts from the station's own panel.
    for (const fact of ['45 guests', '18 October', '30 people', 'November', 'reservation system', 'loyalty programme']) {
        assert.ok(fx.ORIENTATION_TEXT.includes(fact), fact);
    }
    const cap = Number(IDS.match(/MAX_STUDENTS: (\d+),/)[1]);
    const recorder = fx.simParticipantId(0, fx.ORIENTATION_MEMBER);
    assert.match(recorder, /^S9\d{2}$/);
    assert.ok(Number(recorder.slice(1)) > cap, 'above the student counter\'s cap');
    assert.equal(fx.SIM_ROLES[fx.ORIENTATION_MEMBER], 'recorder');
});

// ─── 2. The rail stays quiet ────────────────────────────────────────────────

const constant = (name) => {
    const m = AQ.match(new RegExp(`var ${name} = [^;]+;`));
    assert.ok(m, `${name} moved`);
    return m[0];
};
const evaluators = new Function('caches', 'window', 'Date', 'Math', [
    constant('SESSION_START_GRACE_MIN'),
    constant('IDLE_WRITER_THRESHOLD_MIN'),
    constant('NOT_UNLOCKED_THRESHOLD_MIN'),
    constant('ROLE_NAMES'),
    lift(AQ, 'function L(obj) {'),
    lift(AQ, 'function currentLang() {'),
    lift(AQ, 'function contentText(v) {'),
    lift(AQ, 'function sessionIsLive(session) {'),
    lift(AQ, 'function timeRanOut(session, now) {'),
    lift(AQ, 'function sessionIsOpen(session, now) {'),
    lift(AQ, 'function isPaperArmTeam(team) {'),
    lift(AQ, 'function evalNotJoined(session, teams, now) {'),
    lift(AQ, 'function evalTeamStuck(session, teams, now) {'),
    lift(AQ, 'function evalIdleWriter(session, teams, now) {'),
    lift(AQ, 'function evalCollabDropping(session, teams, now) {'),
    lift(AQ, 'function evalPermissionDenied(session, teams, now) {'),
    lift(AQ, 'function evalHelpRequested(session, teams, now) {'),
    lift(AQ, 'function evalSubmissionFlagged(session, teams, now) {'),
    lift(AQ, 'function evalNotUnlocked(session, teams, now) {'),
    'return [evalNotJoined, evalTeamStuck, evalIdleWriter, evalCollabDropping, evalPermissionDenied, evalHelpRequested, evalSubmissionFlagged, evalNotUnlocked];',
].join('\n'));
const shipped = AQ.slice(AQ.indexOf('var EVALUATORS = ['), AQ.indexOf('];', AQ.indexOf('var EVALUATORS = [')));
assert.equal((shipped.match(/eval[A-Za-z]+/g) || []).length, 8, 'the rail has a new evaluator; lift it here too');
// collab-dropping reads its rule from window.MARSVET_CollabTrend; an empty
// window would make that evaluator trivially quiet, so the rail gets the
// shipped rule, loaded as the page loads it.
const railWindow = (() => {
    const w = {};
    w.window = w;
    vm.createContext(w);
    vm.runInContext(read('ar-app/js/contribution-types.js'), w);
    vm.runInContext(read('ar-app/js/collab-trend.js'), w);
    assert.equal(typeof w.MARSVET_CollabTrend.assess, 'function');
    return w;
})();

const eventsMapper = (() => {
    const start = AQ.indexOf('caches.recentEvents = [];');
    const end = AQ.indexOf('refresh();', start);
    assert.ok(start !== -1 && end > start, 'the events listener mapping moved');
    return new Function('snap', 'caches', 'keepVisible', 'session', AQ.slice(start, end));
})();
const mapperFor = (collection) => {
    const at = AQ.indexOf(`subscribeByTeam(db, '${collection}'`);
    assert.notEqual(at, -1, `the ${collection} subscription moved`);
    return new Function('return (' + lift(AQ, 'function (doc) {', at) + ');')();
};
const pendingMapper = mapperFor('pendingSubmissions');
const draftMapper = mapperFor('teamDrafts');

const teams = fx.SIM_TEAM_LETTERS.map((l) => fx.simTeamDoc(s, l, '2026-05-01T09:40:00.000Z'));

function cards(st, session, now) {
    const caches = { recentEvents: [], teamDrafts: [], submissions: [], helpRequests: [], permissionErrors: [], sessionTeams: {} };
    const docs = st.inCollection('events').map(({ id, d }) => ({ id, data: () => d, get: (k) => d[k] }));
    eventsMapper({ docs, forEach: (fn) => docs.forEach(fn) }, caches, (snap) => snap.docs, session);
    caches.teamDrafts = st.inCollection('teamDrafts').map(({ id, d }) => draftMapper({ id, data: () => d }));
    caches.submissions = st.inCollection('pendingSubmissions').map(({ id, d }) => pendingMapper({ id, data: () => d }));
    return evaluators(caches, railWindow, Date, Math).flatMap((fn) => fn(session, teams, now)).map((c) => c.id).sort();
}

/**
 * A lesson as the simulator plays it: the seed (or `run`'s fresh session)
 * with its orientation station, then a tick a minute; the rail is evaluated
 * every 15 s. Returns every card raised and the station's docs at the end.
 */
async function lesson({ fresh, minutes = 45, text } = {}) {
    const st = store();
    const startMs = fresh ? T0 : T0 - sim.SEED_SESSION_AGE_MIN * MIN;
    const session = fx.demoSessionDoc(s, startMs, 'MARS-TEST');
    const state = {};
    fx.SIM_TEAM_LETTERS.forEach((letter, index) => {
        state[letter] = sim.initialTeamState(T0, index);
        if (!fresh) sim.teamTick(st.ctx, st.plan, { s, letter, index, ts: state[letter], tick: 0, warm: true, scenario, session, nowMs: T0 });
    });
    await orientation(st, session, fresh ? T0 : T0 - 2 * MIN);
    if (text) {
        const id = `pendingSubmissions/${fx.pendingSubmissionId(TEAM_A, scenario.id, fx.ORIENTATION_LOCATION)}`;
        st.docs.set(id, { ...st.docs.get(id), wordCount: fx.wordCount(text) });
    }
    const raised = new Set();
    let tick = 0;
    let nextTick = T0 + 30000;
    for (let t = T0; t <= T0 + minutes * MIN; t += 15000) {
        while (nextTick <= t) {
            fx.SIM_TEAM_LETTERS.forEach((letter, index) => {
                sim.teamTick(st.ctx, st.plan, { s, letter, index, ts: state[letter], tick, warm: fresh && tick === 0, scenario, session, nowMs: nextTick });
            });
            tick++;
            nextTick += 60000;
        }
        cards(st, session, t).forEach((c) => raised.add(c));
    }
    return { raised: [...raised].sort(), st, state };
}

for (const fresh of [false, true]) {
    test(`${fresh ? 'a fresh `run` session' : 'the seeded lesson'} with the orientation station raises no card for 45 minutes`, async () => {
        const { raised, st, state } = await lesson({ fresh });
        assert.deepEqual(raised, []);
        // The station is still the completed report: Team A never went back.
        const draft = st.docs.get(`teamDrafts/${fx.draftId(TEAM_A, scenario.id, fx.ORIENTATION_LOCATION)}`);
        assert.equal(draft.submitted, true);
        assert.equal(draft.text, fx.ORIENTATION_TEXT);
        assert.notEqual(state.A.loc, fx.ORIENTATION_LOCATION);
        const reports = st.inCollection('events').filter(({ d }) => d.eventType === 'writing_submission');
        assert.equal(reports.length, 1, 'the simulator logs no other report');
    });
}

test('the same report made too short would be flagged, so the quiet rail is the evaluator reading it', async () => {
    const { raised } = await lesson({ fresh: true, minutes: 1, text: 'Too short to pass.' });
    const pendingId = fx.pendingSubmissionId(TEAM_A, scenario.id, fx.ORIENTATION_LOCATION);
    assert.deepEqual(raised, [`submission-flagged:${pendingId}`]);
});

test('a fresh session replaces the earlier session\'s orientation events, so Grading lists one report', async () => {
    const st = store();
    await orientation(st, fx.demoSessionDoc(s, T0, 'MARS-ONE'), T0);
    await orientation(st, fx.demoSessionDoc(s, T0 + 60 * MIN, 'MARS-TWO'), T0 + 60 * MIN);
    const events = st.inCollection('events').map((x) => x.d);
    assert.deepEqual(events.map((e) => e.eventType).sort(), ['location_consensus', 'writing_submission']);
    assert.ok(events.every((e) => e.classSessionId === `session_${T0 + 60 * MIN}`));
    assert.deepEqual(sim.ORIENTATION_EVENT_TYPES.sort(), ['location_consensus', 'writing_submission']);
});

test('`run --resume` gives a session without the report its station, and leaves one that has it alone', async () => {
    const st = store();
    const control = { sessionId: `session_${T0}` };
    const args = { s, scenario, control, atMs: T0 + 5 * MIN };
    assert.equal(await sim.orientationOnResume(st.ctx, st.plan, args), true, 'a slot seeded before the station existed');
    const events = st.inCollection('events').map((x) => x.d);
    assert.deepEqual(events.map((e) => e.eventType).sort(), ['location_consensus', 'writing_submission']);
    assert.ok(events.every((e) => e.classSessionId === control.sessionId));
    assert.equal(st.inCollection('pendingSubmissions').length, 1);
    const before = JSON.stringify([...st.docs.entries()]);
    assert.equal(await sim.orientationOnResume(st.ctx, st.plan, { ...args, atMs: T0 + 9 * MIN }), false);
    assert.equal(JSON.stringify([...st.docs.entries()]), before, 'nothing rewritten');
    assert.equal(await sim.orientationOnResume(st.ctx, st.plan, { ...args, control: { sessionId: `session_${T0 + 60 * MIN}` } }), true,
        'a report logged in another session does not count');
    assert.ok(st.inCollection('events').every((x) => x.d.classSessionId === `session_${T0 + 60 * MIN}`));
});

test('a state that still has Team A at the orientation station moves it on, and it never returns', () => {
    const st = store();
    const session = fx.demoSessionDoc(s, T0, 'MARS-TEST');
    const ts = sim.initialTeamState(T0, 0);
    assert.equal(ts.loc, fx.ORIENTATION_LOCATION, 'a slot seeded before the station existed');
    for (let tick = 0; tick < 40; tick++) {
        sim.teamTick(st.ctx, st.plan, { s, letter: 'A', index: 0, ts, tick, warm: tick === 0, scenario, session, nowMs: T0 + tick * MIN });
        assert.notEqual(ts.loc, fx.ORIENTATION_LOCATION, `tick ${tick}`);
    }
    assert.equal(st.docs.has(`teamDrafts/${fx.draftId(TEAM_A, scenario.id, fx.ORIENTATION_LOCATION)}`), false);
    assert.equal(sim.stationAfter('A', 1, 2), 1, 'with two stations it revisits its other one');
    assert.equal(sim.stationAfter('B', 1, 2), 0, 'the other teams still alternate');
});
