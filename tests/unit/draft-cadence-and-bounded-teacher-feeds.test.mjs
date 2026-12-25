/**
 * The student app's two biggest steady Firestore costs on the free plan (50k
 * reads / 20k writes a day, shared by every class) stay bounded:
 *
 *  1. The Recorder's live draft (app.js _publishDraft) goes to teamDrafts after a
 *     2.5 s pause in typing and at least every 10 s while typing continues. Every
 *     write is a read for each watching teammate and each open teacher hub
 *     (attention-queue.js listens to the class's drafts). It flushes at once
 *     wherever waiting could lose text: focus leaving the form, the page going
 *     hidden or away, leaving the writing screen, moving on from the station,
 *     Save Draft. Submit cancels it (the final write carries the text), and the
 *     send re-checks consent and refuses to file text under another station.
 *  2. The teacher -> team channels (hints, nudges, interventions) are bounded
 *     server-side to createdAt >= local midnight (an ISO string, the type every
 *     writer stamps; the bound is the same all day so a re-arm is the same
 *     query), with a composite index per collection and a fallback to the whole
 *     channel if that index is not built yet. Interventions replay their
 *     backlog, so they are bounded only while no scaffolding override is cached,
 *     the one case where no pre-today doc can change anything (case 12 checks
 *     that by replaying a backlog both ways).
 *
 * The teacher rail counts a draft's words once when the snapshot is cached and its
 * idle-writer card reads that count. pendingSubmissions is deliberately NOT
 * bounded (case 16 says why); neither are classSessions and teacherClasses, which
 * are not in this file.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = appSource();
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const LOCK = read('ar-app/js/session-lock.js');
const INDEXES = JSON.parse(read('firestore.indexes.json')).indexes;

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

/** Brace-match from `signature` (found from `from` on), string/comment aware. */
function liftAt(src, signature, from = 0) {
    const at = src.indexOf(signature, from);
    if (at === -1) return null;
    let i = src.indexOf('{', at + signature.length - 1);
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(at, i + 1);
}
/** A class method of app.js, or null when this tree has no such method. */
const method = (sig) => { const at = APP.indexOf('\n    ' + sig); return at === -1 ? null : liftAt(APP, sig, at); };
const must = (sig) => { const m = method(sig); assert.ok(m, `${sig} must exist`); return m; };
const staticNumber = (name) => {
    const m = APP.match(new RegExp('static get ' + name + '\\(\\) \\{ return (\\d+); \\}'));
    return m ? Number(m[1]) : undefined;
};

/** setTimeout/clearTimeout/Date on one fake clock. */
function fakeClock(startMs) {
    let now = startMs, seq = 0;
    const timers = new Map();
    const clock = {
        get now() { return now; },
        setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { at: now + Math.max(0, Number(ms) || 0), fn }); return id; },
        clearTimeout: (id) => { timers.delete(id); },
        advance(ms) {
            const until = now + ms;
            for (;;) {
                let next = null;
                for (const [id, t] of timers) {
                    if (t.at <= until && (!next || t.at < next[1].at)) next = [id, t];
                }
                if (!next) break;
                timers.delete(next[0]);
                now = next[1].at;
                next[1].fn();
            }
            now = until;
        },
        Date: class extends Date {
            constructor(...a) { if (a.length === 0) super(now); else super(...a); }
            static now() { return now; }
        },
    };
    return clock;
}

// ── the Recorder's broadcast, run for real against a fake clock and db ─────

const DRAFT_METHODS = [
    '_publishDraft() {', '_draftLocationKey() {', '_flushDraftPublish() {',
    '_cancelDraftPublish() {', '_sendDraftNow(opts = {}) {', '_ensureDraftInputWired() {',
    '_teamDraftId() {', '_teamDraftIdFor(scenarioId, locationIndex) {',
    '_formHoldsNoWork(fields, checks, text) {', '_formState() {',
    '_finalizeTeamDraft(finalText, wordCount, writingStats, integrationResult) {',
];

function recorder() {
    const clock = fakeClock(new Date(2026, 10, 19, 9, 0, 0).getTime());
    const writes = [];
    const db = {
        collection: (c) => ({ doc: (id) => ({ set: (payload) => {
            writes.push({ c, id, payload, at: clock.now });
            return Promise.resolve();
        } }) }),
    };
    const on = { wa: {}, doc: {}, win: {} };
    const add = (bag) => (type, fn) => { (bag[type] = bag[type] || []).push(fn); };
    const writingArea = { addEventListener: add(on.wa), contains: (el) => !!(el && el.insideForm) };
    const document_ = {
        visibilityState: 'visible',
        querySelector: (sel) => (sel === '.writing-area' ? writingArea : null),
        getElementById: () => null,
        addEventListener: add(on.doc),
    };
    const window_ = { addEventListener: add(on.win) };
    const state = { text: '', withdrawn: false };
    const MARSVETApp = {
        DRAFT_PUBLISH_DEBOUNCE_MS: staticNumber('DRAFT_PUBLISH_DEBOUNCE_MS'),
        DRAFT_PUBLISH_MAX_WAIT_MS: staticNumber('DRAFT_PUBLISH_MAX_WAIT_MS'),
    };
    const bodies = DRAFT_METHODS.map(method).filter(Boolean);
    // eslint-disable-next-line no-new-func
    const app = new Function('setTimeout', 'clearTimeout', 'Date', 'document', 'window', 'LA',
        'console', 'MARSVETApp', `return ({ ${bodies.join(',\n')} });`)(
        clock.setTimeout, clock.clearTimeout, clock.Date, document_, window_, undefined,
        { warn() {}, log() {} }, MARSVETApp);
    Object.assign(app, {
        currentScenario: { id: 'hvac-01' },
        currentLocationIndex: 0,
        _isDesignatedWriter: () => true,
        _collectionWithdrawn: () => state.withdrawn,
        _revisionReadOnly: () => false,
        _teamChannelKey: () => 'team_1',
        // In the lesson's own scenario (LESSON-SCENARIO-ONLY).
        _outsideTheLesson: () => false,
        _getDb: () => db,
        collectWritingResponse: () => state.text,
        _draftWriterUid: () => 'uid-recorder',
        // Nothing sent from this station yet (the submit receipt).
        _stationReportSent: () => false,
        // The student types into the form here (_noteWritingInput marks it).
        _editedSinceOpen: true,
        // The phone's own save, flushed with the broadcast (not counted here).
        _flushDraftAutosave() {},
    });
    const fire = (bag, type, ev) => (bag[type] || []).forEach((fn) => fn(ev || {}));
    const keystroke = (ch) => { state.text += ch; fire(on.wa, 'input'); };
    return { app, clock, writes, state, on, fire, document_, keystroke };
}

test('a queued draft and both of the next writer’s saves carry their station seat', () => {
    const r = recorder();
    let holder = 'recorder';
    r.app._seatHolder = () => holder;
    r.state.text = 'earlier offline';
    r.app._sendDraftNow();
    holder = 'narrator';
    r.app.currentRole = 'navigator';  // paired with Narrator
    r.state.text = 'shared work';
    r.app._sendDraftNow();
    r.app._finalizeTeamDraft('shared work', 2);
    assert.deepEqual(r.writes.map(w => w.payload.role), ['recorder', 'narrator', 'narrator']);
    assert.equal(r.writes[2].payload.submittedByRole, 'navigator');
    assert.equal(r.writes[2].payload.submitted, true);
});

/** A student typing steadily: 150 ms between keys, a 500 ms gap between words. */
function typeWords(r, n) {
    for (let w = 0; w < n; w++) {
        for (const ch of 'word ') { r.keystroke(ch); r.clock.advance(150); }
        r.clock.advance(500);
    }
}

test('case 1: a minute of steady typing is ~6 draft writes, not one per word', () => {
    const r = recorder();
    r.app._ensureDraftInputWired();
    const start = r.clock.now;
    typeWords(r, 48);                               // 48 words in ~60 s
    const elapsed = r.clock.now - start;
    assert.ok(elapsed >= 60000 && elapsed < 62000, 'the fixture types for a minute');
    assert.ok(r.writes.length <= 7,
        `${r.writes.length} teamDrafts writes for one minute of typing (each fans out to every watcher)`);
    // …and the team still sees it grow: never more than the ceiling apart.
    assert.ok(r.writes.length >= 5, 'a broadcast at least every ~10 s while typing continues');
    const gaps = r.writes.map((w, i) => (i ? w.at - r.writes[i - 1].at : w.at - start));
    assert.ok(Math.max(...gaps) <= 10000 + 650, `longest gap ${Math.max(...gaps)} ms`);
    // Every write carries the text as it stood, never an older copy.
    for (const w of r.writes) assert.ok(w.payload.text.length > 0);
});

test('case 2: a burst then silence is one write, after the 2.5 s pause, with the latest text', () => {
    const r = recorder();
    r.app._ensureDraftInputWired();
    for (const ch of 'The condenser') { r.keystroke(ch); r.clock.advance(120); }
    r.clock.advance(2000);
    assert.equal(r.writes.length, 0, 'not yet: the student may only be thinking');
    r.clock.advance(600);
    assert.equal(r.writes.length, 1);
    assert.equal(r.writes[0].payload.text, 'The condenser');
    assert.equal(r.writes[0].c, 'teamDrafts');
    assert.equal(r.writes[0].id, 'team_1__hvac-01__loc0');
    r.clock.advance(60000);
    assert.equal(r.writes.length, 1, 'silence sends nothing more');
});

test('case 3: a flush sends the queued text at once, exactly once; with nothing queued it is a no-op', () => {
    const r = recorder();
    assert.equal(typeof r.app._flushDraftPublish, 'function', '_flushDraftPublish must exist');
    assert.equal(r.app._flushDraftPublish(), false);
    assert.equal(r.writes.length, 0, 'nothing queued, nothing written');
    r.state.text = 'Rust on the coil';
    r.app._publishDraft();
    assert.equal(r.app._flushDraftPublish(), true);
    assert.equal(r.writes.length, 1, 'sent now, not after the debounce');
    assert.equal(r.writes[0].payload.text, 'Rust on the coil');
    r.clock.advance(30000);
    assert.equal(r.writes.length, 1, 'the timer it replaced does not send a second copy');
    // The submit path cancels instead: the final write carries the text.
    r.state.text += ' and the fan';
    r.app._publishDraft();
    r.app._cancelDraftPublish();
    r.clock.advance(30000);
    assert.equal(r.writes.length, 1, 'a cancelled broadcast never lands after the submitted doc');
});

test('case 4: a queued broadcast is never filed under the next station', () => {
    const r = recorder();
    r.state.text = 'Station one notes';
    r.app._publishDraft();
    // The station moves before the queue drains (a path that forgot to flush).
    r.app.currentLocationIndex = 1;
    r.clock.advance(15000);
    assert.deepEqual(r.writes.map((w) => w.id), [],
        'station one\'s text must not overwrite station two\'s draft doc');
});

test('case 5: a withdrawal inside the queue wins over text typed before it', () => {
    const r = recorder();
    r.state.text = 'typed before withdrawing';
    r.app._publishDraft();
    r.state.withdrawn = true;
    r.clock.advance(15000);
    assert.equal(r.writes.length, 0, 'the send asks again: "no data will be collected"');
});

test('case 6: focus leaving the form, the page hiding or unloading flush; moving between fields does not', () => {
    const r = recorder();
    r.app._ensureDraftInputWired();
    r.keystroke('a');
    r.fire(r.on.wa, 'focusout', { relatedTarget: { insideForm: true } });
    assert.equal(r.writes.length, 0, 'tabbing to the next template field is still typing');
    r.fire(r.on.wa, 'focusout', { relatedTarget: null });
    assert.equal(r.writes.length, 1, 'focus left the form: sent now');

    r.keystroke('b');
    r.document_.visibilityState = 'hidden';
    r.fire(r.on.doc, 'visibilitychange');
    assert.equal(r.writes.length, 2, 'phone locked / tab switched: sent now');

    r.document_.visibilityState = 'visible';
    r.keystroke('c');
    r.fire(r.on.win, 'pagehide');
    assert.equal(r.writes.length, 3, 'navigating away (the AR round trip): sent now');
    assert.equal(r.writes[2].payload.text, 'abc');
    r.clock.advance(30000);
    assert.equal(r.writes.length, 3);
});

test('case 7: leaving the screen or the station and Save Draft flush; submit cancels', () => {
    const show = code(must('showScreen(screenId) {'));
    assert.match(show, /if \(screenId !== 'writing-screen'\) \{\s*try \{ this\._flushDraftPublish\(\); \}/,
        'every way off the writing screen goes through showScreen');
    const proceed = code(must('async proceedAfterWriting() {'));
    const iFlush = proceed.indexOf('this._flushDraftPublish()');
    assert.ok(iFlush !== -1 && iFlush < proceed.indexOf('this.currentLocationIndex++'),
        'flushed while the station is still the one the text was typed for');
    const save = code(must('saveDraft(silent = false, draftKey = `${this.currentScenario.id}-loc${this.currentLocationIndex}`) {'));
    assert.match(save, /if \(!silent\) \{\s*try \{ this\._flushDraftPublish\(\); \}/,
        'an explicit Save Draft, not the 1 s silent autosave');
    const fin = code(must('_finalizeTeamDraft(finalText, wordCount, writingStats, integrationResult) {'));
    const iCancel = fin.indexOf('this._cancelDraftPublish();');
    assert.ok(iCancel !== -1 && iCancel < fin.indexOf(".collection('teamDrafts')"),
        'a queued keystroke broadcast landing after the final write would strip submitted:true');
});

// ── the teacher -> team channels ──────────────────────────────────────────

/** A recording Firestore: every listen with its where clauses and callbacks. */
function channelDb(docs = {}) {
    const listens = [];
    const matches = (wheres, d) => wheres.every(([f, op, v]) =>
        (op === '==' ? d[f] === v : op === '>=' ? (typeof d[f] === typeof v && d[f] >= v) : false));
    return {
        listens,
        collection: (c) => {
            const q = {
                wheres: [],
                where(f, op, v) { q.wheres.push([f, op, v]); return q; },
                onSnapshot(options, cb, err) {
                    const l = { c, wheres: q.wheres.slice(), cb, err, detached: false };
                    listens.push(l);
                    // The server's answer: only the docs the query matches.
                    const hit = (docs[c] || []).filter((d) => matches(l.wheres, d.data));
                    if (hit.length) cb({ docChanges: () => hit.map((d) => ({ type: 'added', doc: { id: d.id, data: () => d.data } })) });
                    return () => { l.detached = true; };
                },
            };
            return q;
        },
    };
}

function hintsDevice({ nowMs, docs } = {}) {
    const clock = fakeClock(nowMs);
    const db = channelDb(docs);
    const shown = [];
    const firebase_ = {
        firestore: () => db,
        auth: () => ({ currentUser: { uid: 'stu-1' }, onAuthStateChanged() { return () => {}; } }),
    };
    const bodies = ['_initTeacherHintsListener() {', '_teardownTeacherHintsListener() {',
        '_teacherChannelSinceIso(nowMs) {',
        '_listenTeacherChannel(db, collection, teamId, sinceIso, onSnap, onErr) {'].map(method).filter(Boolean);
    // eslint-disable-next-line no-new-func
    const app = new Function('firebase', 'Date', 'console', `return ({ ${bodies.join(',\n')} });`)(
        firebase_, clock.Date, { warn() {}, log() {} });
    Object.assign(app, {
        teamId: 'team_1', currentLanguage: 'en',
        _showTeacherHint: (t) => shown.push(t), _playAttentionChime() {},
    });
    return { app, db, clock, shown };
}
const localMidnightIso = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString(); };
const MORNING = new Date(2026, 10, 19, 9, 0, 0).getTime();

test('case 8: hints and nudges are asked for from local midnight, and still arrive', () => {
    const at = (h, m) => new Date(2026, 10, 19, h, m, 0).toISOString();
    const docs = {
        hints: [
            { id: 'old', data: { teamId: 'team_1', text: 'last week', createdAt: '2026-11-12T09:00:00.000Z' } },
            { id: 'early', data: { teamId: 'team_1', text: 'before this page', createdAt: at(8, 30) } },
        ],
    };
    const d = hintsDevice({ nowMs: MORNING, docs });
    d.app._initTeacherHintsListener();
    const byColl = (c) => d.db.listens.filter((l) => l.c === c);
    for (const c of ['hints', 'nudges']) {
        assert.equal(byColl(c).length, 1, `one ${c} listener`);
        assert.deepEqual(byColl(c)[0].wheres, [['teamId', '==', 'team_1'], ['createdAt', '>=', localMidnightIso(MORNING)]],
            `${c}: the team's whole history was read on every arm`);
    }
    assert.deepEqual(d.shown, [], 'earlier today is still backlog (the client filter stays)');
    // A hint the teacher sends now reaches the student.
    byColl('hints')[0].cb({ docChanges: () => [{ type: 'added', doc: { id: 'new', data: () => ({ teamId: 'team_1', text: 'Look again at the fan', createdAt: at(9, 1) }) } }] });
    assert.deepEqual(d.shown, ['Look again at the fan']);
});

test('case 9: the bound is the same on every arm that day, so a re-arm is the same query', () => {
    const d = hintsDevice({ nowMs: MORNING });
    d.app._initTeacherHintsListener();
    d.clock.advance(2.5 * 3600 * 1000);            // an AR round trip later in the lesson
    d.app._initTeacherHintsListener();
    const hints = d.db.listens.filter((l) => l.c === 'hints');
    assert.equal(hints.length, 2);
    assert.equal(hints[0].detached, true, 'the first listener was torn down by the re-arm');
    const bound = (l) => (l.wheres.find(([f]) => f === 'createdAt') || [])[2];
    assert.equal(typeof bound(hints[0]), 'string', 'a string range: the writers stamp ISO strings');
    assert.equal(bound(hints[1]), bound(hints[0]));
});

test('case 10: a missing index falls back once to the whole channel; other errors do not re-arm', () => {
    const d = hintsDevice({ nowMs: MORNING });
    d.app._initTeacherHintsListener();
    const first = d.db.listens.find((l) => l.c === 'hints');
    first.err({ code: 'failed-precondition', message: 'The query requires an index.' });
    const hints = d.db.listens.filter((l) => l.c === 'hints');
    assert.equal(hints.length, 2, 'Firestore cancelled the bounded listener; a teacher\'s messages must not go silent');
    assert.deepEqual(hints[1].wheres, [['teamId', '==', 'team_1']]);
    d.db.listens.find((l) => l.c === 'nudges').err({ code: 'permission-denied' });
    assert.equal(d.db.listens.filter((l) => l.c === 'nudges').length, 1, 'only a missing index re-arms');
    hints[1].err({ code: 'failed-precondition' });
    assert.equal(d.db.listens.filter((l) => l.c === 'hints').length, 2, 'the fallback is the last resort, not a loop');
    d.app._teardownTeacherHintsListener();
    assert.equal(hints[1].detached, true, 'teardown detaches whichever query ended up attached');
});

const INTERVENTION_METHODS = [
    '_initTeacherInterventionsListener() {', '_teardownTeacherInterventionsListener() {',
    '_orderInterventions(changes) {', '_isCurrentLessonDay(createdAt) {', '_scaffoldOverrideKey() {',
    '_hasScaffoldOverrideState() {', '_teacherChannelSinceIso(nowMs) {',
    '_listenTeacherChannel(db, collection, teamId, sinceIso, onSnap, onErr) {',
    '_getScaffoldOverride() {', '_writeScaffoldOverride(level, week) {',
    '_clearScaffoldingBump(live) {', '_applyScaffoldingBump(live) {',
];

function interventionsDevice({ nowMs, stored = null, docs = {}, server = true } = {}) {
    const clock = fakeClock(nowMs);
    const db = channelDb(docs);
    const store = new Map();
    if (stored !== null) store.set('marsvet-scaffold-override-team_1', stored);
    const ls = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const shown = [];
    // `server: false` answers every listen with the whole channel — what the
    // unbounded query returned — to compare outcomes.
    const dbFor = server ? db : { listens: db.listens, collection: (c) => {
        const q = db.collection(c); const w = q.where;
        q.where = (f, op, v) => { w(f, op, v); if (f === 'createdAt') q.wheres.pop(); return q; };
        return q;
    } };
    const firebase_ = { firestore: () => dbFor };
    const bodies = INTERVENTION_METHODS.map(method).filter(Boolean);
    // eslint-disable-next-line no-new-func
    const app = new Function('firebase', 'Date', 'console', 'localStorage', 'document', 'window', 'JSON',
        `return ({ ${bodies.join(',\n')} });`)(
        firebase_, clock.Date, { warn() {}, log() {} }, ls, { getElementById: () => null }, {}, JSON);
    Object.assign(app, {
        teamId: 'team_1', currentLanguage: 'en', currentScaffolding: null, currentScenario: { week: 3 },
        _scaffoldOverride: null, getCurrentWeek: () => 3, _showTeacherHint: (t) => shown.push(t),
    });
    return { app, db, store, shown, stored: () => store.get('marsvet-scaffold-override-team_1') || null };
}

test('case 11: interventions are bounded while no override is cached, and replayed whole while one is', () => {
    const plain = interventionsDevice({ nowMs: MORNING });
    plain.app._initTeacherInterventionsListener();
    assert.deepEqual(plain.db.listens.map((l) => l.wheres),
        [[['teamId', '==', 'team_1'], ['createdAt', '>=', localMidnightIso(MORNING)]]],
        'with nothing cached, no pre-today doc can change anything');
    const bumped = interventionsDevice({ nowMs: MORNING, stored: JSON.stringify({ level: 'high', week: 3, at: MORNING - 86400000 }) });
    bumped.app._initTeacherInterventionsListener();
    assert.deepEqual(bumped.db.listens.map((l) => l.wheres), [[['teamId', '==', 'team_1']]],
        'an earlier reset may be what takes a cached override off');
});

test('case 12: with no override cached, the bound changes no outcome of the replay', () => {
    const at = (day, h) => new Date(2026, 10, day, h, 0, 0).toISOString();
    const backlog = [
        { id: 'a', data: { teamId: 'team_1', kind: 'scaffolding-bump', createdAt: at(5, 10) } },
        { id: 'b', data: { teamId: 'team_1', kind: 'scaffolding-reset', createdAt: at(5, 11) } },
        { id: 'c', data: { teamId: 'team_1', kind: 'scaffolding-bump', createdAt: at(12, 10) } },
        { id: 'd', data: { teamId: 'team_1', kind: 'scaffolding-bump', createdAt: at(19, 8) } },  // this lesson
        { id: 'e', data: { teamId: 'team_1', kind: 'scaffolding-reset', createdAt: at(18, 9) } },
    ];
    const outcome = (server) => {
        const dev = interventionsDevice({ nowMs: MORNING, docs: { interventions: backlog }, server });
        dev.app._initTeacherInterventionsListener();
        const o = dev.stored();
        return { level: o ? JSON.parse(o).level : null, shown: dev.shown };
    };
    assert.deepEqual(outcome(true), outcome(false));
    assert.equal(outcome(true).level, 'high', 'this lesson\'s bump is still replayed');
});

test('case 13: each bounded channel has its (teamId, createdAt) index', () => {
    for (const c of ['hints', 'nudges', 'interventions']) {
        const ok = INDEXES.some((ix) => ix.collectionGroup === c && ix.queryScope === 'COLLECTION' &&
            JSON.stringify(ix.fields.filter((f) => f.fieldPath !== '__name__')) ===
            JSON.stringify([{ fieldPath: 'teamId', order: 'ASCENDING' }, { fieldPath: 'createdAt', order: 'ASCENDING' }]));
        assert.ok(ok, `firestore.indexes.json: ${c} (teamId ASC, createdAt ASC) — equality plus a range needs it`);
    }
});

test('case 14: every writer stamps createdAt as an ISO string, the type the range compares', () => {
    const ISO = 'createdAt: new Date\\(\\)\\.toISOString\\(\\)';
    assert.match(liftAt(AQ, 'function writeHintDoc(teamId, payload) {'), new RegExp(ISO));
    const block = (from, to) => AQ.slice(AQ.indexOf(from), AQ.indexOf(to, AQ.indexOf(from)));
    assert.match(block("case 'send-nudge':", "case 'nudge-turns':"), new RegExp("collection\\('nudges'\\)\\.add\\(\\{[\\s\\S]{0,300}?" + ISO));
    // The idle-writer card's "Add scaffolding" (was `lower-scaffolding`).
    assert.match(block("case 'add-scaffolding':", "case 'send-fix-link':"), new RegExp("collection\\('interventions'\\)\\.add\\(\\{[\\s\\S]{0,300}?" + ISO));
    assert.match(DASH, new RegExp("collection\\('interventions'\\)\\.add\\(\\{[\\s\\S]{0,300}?" + ISO));
    assert.match(DASH, new RegExp("collection\\('hints'\\)\\.doc\\(docId\\)\\.set\\(\\{[\\s\\S]{0,700}?" + ISO));
});

// ── the teacher rail ─────────────────────────────────────────────────────

test('case 15: the rail counts a draft\'s words when it caches it, and the idle-writer card reads that', () => {
    const at = AQ.indexOf("subscribeByTeam(db, 'teamDrafts'");
    assert.notEqual(at, -1);
    // eslint-disable-next-line no-new-func
    const mapper = new Function('return (' + liftAt(AQ, 'function (doc) {', at) + ');')();
    const row = mapper({ id: 'team_1__hvac-01__loc0', data: () => ({ teamId: 'team_1', text: ' The coil  is rusted ', updatedAt: 5 }) });
    assert.equal(row.words, 4);

    const MIN = 60000, now = Date.now();
    const ctx = {
        window: { TeamManager: { getAllTeams: () => [] }, AppState: { getClassSpecId: () => 'C00' }, location: { pathname: '/hub.html', href: '' } },
        document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, remove() {} }), body: { appendChild() {} } },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        navigator: {}, console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: false }),
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(AQ, ctx);
    const api = ctx.window.AttentionQueue;
    const session = { sessionId: 's', className: 'Default Class', classCode: 'MARS-TEST', startTime: new Date(now - 20 * MIN).toISOString(), autoLockAfterMinutes: 40, durationMs: 40 * MIN, state: 'active' };
    const team = { id: 'team_1', code: 'MARS-1234', name: 'Team 1', isConfigured: true, maxSize: 4, members: [] };
    api._caches.teamDrafts.push({ id: 'd1', teamKey: 'team_1', scenarioId: 'hvac-01', words: 7, text: 'x', submitted: false, updatedAtMs: now - 6 * MIN });
    const out = api._test.evalIdleWriter(session, [team], now);
    assert.equal(out.length, 1);
    assert.equal(out[0].tokens.wordCount, '7', 'the evaluator reads the cached count, not the text');
});

// ── deliberately unchanged ───────────────────────────────────────────────

test('case 16: the pendingSubmissions listener stays team-wide (rescue and final replay need the history)', () => {
    const fn = code(liftAt(LOCK, 'initPendingSubmissionsListener(ctx) {'));
    assert.match(fn, /\.where\('teamId', '==', ctx\.teamId\)\s*\.onSnapshot\(/,
        'a recency bound would strand a lesson-end pending doc and skip the stash/analytics replay');
    assert.match(fn, /if \(isInitial && remainingMs === 0\) \{\s*this\.commitSubmission\(docId, data\.version\)/,
        'the close-tab rescue is what the history is for');
});
