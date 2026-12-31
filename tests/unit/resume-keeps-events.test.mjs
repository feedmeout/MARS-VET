/**
 * Fails against the unmodified tree: 4 of 13.
 * Resuming a session keeps the previous page's events.
 *
 * startSession() reuses the sessionId from the tab's resume record so the AR round trip continues ONE
 * analytics session. It must therefore not do `this.events = []` on resume: the very next
 * logEvent('session_resume') writes `{ session, events: this.events }` to `la_session_<id>`, the SAME key
 * the previous page filled. With la-module.js in a VM over a fake localStorage/sessionStorage: page 1 logs
 * session_start, a writing_submission and a hint_usage (3 events in memory, 3 in the blob), and a second
 * instance resuming the same scenario has to hold all of them, not ONE event (session_resume), or
 * getHintsUsedForLocation(0) and getWordCountForLocation(0) would read 0 for work the student had just
 * done.
 *
 * Firestore is fine either way (each page's live writes carry the shared id: "one session document, one
 * row"). The LOCAL half of the session must be unified too: every metric computed from this.events on the
 * live instance (the leaderboard's live standings, getSessionSummary, session_end.totalEvents) must not
 * restart from zero after each navigation, every reader of la_session_ blobs must see the whole session, and
 * the replay high-water mark `la_synced_count_<id>` must not exceed the new blob's length, or slice(already)
 * silently skips every event the new page appends.
 *
 * So when resuming, this.events is seeded from the stored blob (through safeParseStored, so a corrupt blob
 * degrades to an empty array). The restored objects keep their `_synced` flags, so the replay stays
 * idempotent: nothing is re-pushed that already landed. A fresh (non-resumed) session starts empty, and the
 * replay's `la_synced_sessions` handling is untouched.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, loadMethod, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const LA = readFileSync(resolve(repo, 'ar-app/analytics/la-module.js'), 'utf8');

/** Comments quote the old behaviour; assertions must not read prose. */
const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

function store() {
    const m = new Map();
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
        key: (i) => [...m.keys()][i],
        get length() { return m.size; },
    };
}

/** One page load: a fresh VM (fresh LearningAnalytics) over SHARED storage. */
function pageLoad(localStorage, sessionStorage, app) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage, sessionStorage,
        setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
        Date, JSON, Math, Object, Array, String, Number, Promise, Map, Set, parseInt,
        CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
        navigator: { userAgent: 'test', language: 'en' },
        screen: { width: 1, height: 1 },
        document: { addEventListener() {}, visibilityState: 'visible' },
    };
    ctx.window = ctx;
    if (app) ctx.app = app;
    ctx.addEventListener = () => {};
    ctx.dispatchEvent = () => {};
    withMV(vm.createContext(ctx));
    vm.runInContext(`${LA}\nthis.__LA = LearningAnalytics;`, ctx);
    const la = new ctx.__LA();
    la.participantId = 'S001';
    la.ensurePseudonymisedId = () => { la.participantId = 'S001'; };
    return la;
}

const blobOf = (ls, id) => JSON.parse(ls.getItem(`la_session_${id}`));
/** Event types as a host-realm array (VM arrays fail deepEqual by prototype). */
const types = (events) => Array.from(events, (e) => e.eventType);

// Analytics counts completion by it: an administrator's hub does not hold a
// colleague's story, and nobody holds a deleted one.
test('a session says how many reports its story asks for, and nothing where the page does not hold the story', () => {
    const started = (app) => {
        const ls = store();
        ls.setItem('marsvet-team', JSON.stringify({ teamId: 'T' }));
        const la = pageLoad(ls, store(), app);
        la.startSession('Team A', 'recorder', 'custom-1');
        return la.events[0].data;
    };
    const story = (id, ...tasks) => ({ currentScenario: { id, locations: tasks.map((t) => (t ? { writingTask: {} } : {})) } });
    assert.equal(started(story('custom-1', 0, 1)).storyReports, 1);
    assert.equal(started(story('custom-1', 1, 1, 1)).storyReports, 3);
    for (const app of [undefined, { currentScenario: null }, story('another', 1), story('custom-1', 0)]) {
        assert.ok(!('storyReports' in started(app)));
    }
});

test('a different report version or student never inherits a delayed report session', () => {
    const ls = store(), ss = store();
    ls.setItem('marsvet-team', JSON.stringify({ teamId: 'T' }));
    const old = pageLoad(ls, ss);
    old.startSession('Team A', 'recorder', 'first');
    const data = { teamId: 'T', scenarioId: 'first', locationIndex: 0, version: 123 };
    old.reportSession(data, true);
    old.endSession();
    const other = pageLoad(ls, ss);
    other.startSession('Team A', 'recorder', 'second');
    assert.equal(other.reportSession({ ...data, version: 124 }), other);
    other.participantId = 'S002';
    assert.equal(other.reportSession(data), other);
});

// The teacher can start another story before Undo runs out. The grading
// screen takes the story from the event's session, even on a later page.
for (const path of ['same tab', 'reload', 'local timeout']) {
    test('a delayed report stays in the lesson that sent it: ' + path, () => {
        const ls = store(), ss = store();
        const begin = (la, story, id) => {
            ls.setItem('marsvet-active-class-session', JSON.stringify({ sessionId: id, teacherUid: 'teacher' }));
            ls.setItem('marsvet-team', JSON.stringify({ teamId: 'T' }));
            return la.startSession('Team A', 'recorder', story);
        };
        const window = { LA: pageLoad(ls, ss), MarsStates: { renderUndoStrip() {} } };
        const app = { studentId: 'S001', teamId: 'T', _pendingDocIsForCurrentLocation: () => false };
        const scope = { window, localStorage: ls, setTimeout: () => 1, clearTimeout() {} };
        for (const name of ['_onPendingSubmissionAppeared', '_onPendingSubmissionFinalized',
            '_markWritingAnalyticsCommitted', '_persistWritingCommitted', '_localSubmitFallback']) {
            app[name] = loadMethod(appSource(), name, scope);
        }
        const data = { teamId: 'T', scenarioId: 'first', locationIndex: 0, version: 123,
            finalizedBy: 'S001', responseText: 'my report', wordCount: 2 };
        const doc = 'T__first__loc0';
        const first = begin(window.LA, 'first', 'class1');
        app._onPendingSubmissionAppeared(doc, data);
        window.LA.endSession();
        if (path === 'reload') window.LA = pageLoad(ls, ss);
        const next = begin(window.LA, 'second', 'class2');
        if (path === 'local timeout') {
            window.MarsStates.showUndoWindow = opts => opts.onExpire();
            app._localSubmitFallback({ ...data, key: 'first:0', response: data.responseText });
        } else {
            app._onPendingSubmissionFinalized(doc, data);
        }
        const old = blobOf(ls, first);
        assert.deepEqual(types(old.events).slice(-2), ['writing_submission', 'location_consensus']);
        assert.ok(old.events.every(e => e.sessionId === first && e.classSessionId === 'class1'));
        assert.ok(old.session.endTime);
        assert.equal(window.LA.sessionId, next);
        assert.equal(window.LA.isActive, true);
        assert.deepEqual(types(window.LA.events), ['session_start']);
        assert.deepEqual(types(blobOf(ls, next).events), ['session_start']);
    });
}

function walkPageOne(ls, ss) {
    const la = pageLoad(ls, ss);
    const id = la.startSession('Team A', 'recorder', 'hvac-refrigeration-01');
    la.logEvent('writing_submission', { locationIndex: 0, wordCount: 4, responseText: 'one two three four' });
    la.logEvent('hint_usage', { locationIndex: 0 });
    return { la, id };
}

test('the premise — page one stores its three events', () => {
    const ls = store(), ss = store();
    const { la, id } = walkPageOne(ls, ss);
    assert.equal(la.events.length, 3);
    assert.deepEqual(types(blobOf(ls, id).events),
        ['session_start', 'writing_submission', 'hint_usage']);
});

test('resuming continues from the stored events instead of wiping them', () => {
    const ls = store(), ss = store();
    const { id } = walkPageOne(ls, ss);
    const la2 = pageLoad(ls, ss);
    const id2 = la2.startSession('Team A', 'recorder', 'hvac-refrigeration-01');
    assert.equal(id2, id, 'same session');
    assert.deepEqual(types(la2.events),
        ['session_start', 'writing_submission', 'hint_usage', 'session_resume'],
        'the previous page\'s events must be in memory, then the resume');
    assert.deepEqual(types(blobOf(ls, id).events),
        ['session_start', 'writing_submission', 'hint_usage', 'session_resume'],
        'and the blob under the shared id must be the union, not the tail');
});

test('a different class session or teacher starts a new lesson, even in the same tab', () => {
    for (const change of [{ sessionId: 'lesson-2' }, { teacherUid: 'teacher-2' }]) {
        const ls = store(), ss = store();
        const link = { sessionId: 'lesson-1', teacherUid: 'teacher-1' };
        ls.setItem('marsvet-active-class-session', JSON.stringify(link));
        const { la, id } = walkPageOne(ls, ss);
        ls.setItem('marsvet-active-class-session', JSON.stringify({ ...link, ...change }));
        la._persistSessionDoc();
        assert.notEqual(pageLoad(ls, ss).startSession('Team A', 'recorder', 'hvac-refrigeration-01'), id);
    }
});

test('a submitted report stays with the first roster team when the Recorder joins a second one', () => {
    const ls = store(), ss = store();
    ls.setItem('marsvet-active-class-session', '{"sessionId":"lesson","teacherUid":"teacher"}');
    ls.setItem('marsvet-team', '{"teamId":"T001"}');
    const { la, id } = walkPageOne(ls, ss);
    la.endSession();
    ls.setItem('marsvet-team', '{"teamId":"T002"}');
    const next = pageLoad(ls, ss);
    const second = next.startSession('Team B', 'recorder', 'hvac-refrigeration-01');
    // Grading and the station export read the team from the session.
    assert.equal(blobOf(ls, id).session.teamId, 'T001');
    assert.equal(blobOf(ls, second).session.teamId, 'T002');
    assert.notEqual(id, second);
    assert.equal(next.getWordCountForLocation(0), 0);
    assert.equal(pageLoad(ls, ss).startSession('Team B', 'navigator', 'hvac-refrigeration-01'), second);
});

test('the first save after resume retains scaffolding across team and role changes', () => {
    const ls = store(), ss = store();
    ls.setItem('marsvet-active-class-session', '{"sessionId":"lesson","teacherUid":"teacher"}');
    const { la, id } = walkPageOne(ls, ss);
    la.sessionData.scaffoldingIntensityDelivered = [{ level: 2 }];
    la.sessionData.scaffoldingLevelPerSession = 0;
    la.saveToLocalStorage();
    const next = pageLoad(ls, ss);
    assert.equal(next.startSession('Team B', 'critic', 'hvac-refrigeration-01'), id);
    const saved = blobOf(ls, id).session;
    assert.deepEqual(saved.scaffoldingIntensityDelivered, [{ level: 2 }]);
    assert.equal(saved.scaffoldingLevelPerSession, 0);
});

test('a retired session reopens with its previously uploaded events marked', () => {
    const ls = store(), ss = store();
    const { id } = walkPageOne(ls, ss);
    ls.setItem('la_synced_sessions', JSON.stringify([id]));
    pageLoad(ls, ss).startSession('Team A', 'recorder', 'hvac-refrigeration-01');
    assert.deepEqual(types(blobOf(ls, id).events.filter(e => !e._synced)), ['session_resume']);
});

test('live per-location metrics survive the navigation', () => {
    const ls = store(), ss = store();
    walkPageOne(ls, ss);
    const la2 = pageLoad(ls, ss);
    la2.startSession('Team A', 'recorder', 'hvac-refrigeration-01');
    assert.equal(la2.getHintsUsedForLocation(0), 1, 'the hint used before the AR view still counts');
    assert.equal(la2.getWordCountForLocation(0), 4, 'so do the words written');
});

test('the replay bookkeeping stays consistent — flags kept, mark not outrun', () => {
    const ls = store(), ss = store();
    const { la, id } = walkPageOne(ls, ss);
    // A confirmed live write and a replay that advanced past the blob.
    la.events[1]._synced = true;
    la.saveToLocalStorage();
    ls.setItem(`la_synced_count_${id}`, '3');

    const la2 = pageLoad(ls, ss);
    la2.startSession('Team A', 'recorder', 'hvac-refrigeration-01');
    la2.logEvent('hint_usage', { locationIndex: 1 });

    const events = blobOf(ls, id).events;
    assert.equal(events[1]._synced, true, 'the restored object keeps its _synced flag');
    const already = parseInt(ls.getItem(`la_synced_count_${id}`), 10);
    const fresh = types(events.slice(already).filter((e) => !(e && e._synced)));
    assert.deepEqual(fresh, ['session_resume', 'hint_usage'],
        'the next replay sees exactly what the new page appended');
});

test('a fresh session still starts empty, and a corrupt blob degrades to empty', () => {
    const ls = store(), ss = store();
    const la = pageLoad(ls, ss);
    la.startSession('Team A', 'recorder', 'hvac-refrigeration-01');
    assert.deepEqual(types(la.events), ['session_start']);

    // Same tab, same scenario, but the stored blob is garbage.
    const rec = JSON.parse(ss.getItem('marsvet-la-session'));
    ls.setItem(`la_session_${rec.sessionId}`, '{not json');
    const la2 = pageLoad(ls, ss);
    la2.startSession('Team A', 'recorder', 'hvac-refrigeration-01');
    assert.deepEqual(types(la2.events), ['session_resume'],
        'no throw, no inherited garbage');
});

test('the restore goes through safeParseStored and type-checks the array', () => {
    const body = code(LA);
    const at = body.indexOf('const resumed = this._resumableSession(scenarioId);');
    assert.notEqual(at, -1);
    const region = body.slice(at, at + 600);
    assert.match(region, /safeParseStored\(`la_session_\$\{this\.sessionId\}`, \{\}\)\.events/);
    assert.match(region, /this\.events = Array\.isArray\(storedEvents\) \? storedEvents : \[\];/);
    assert.ok(!/this\.events = \[\];\s*\n\s*const resolvedCondition/.test(region),
        'the unconditional wipe must be gone');
});
