/**
 * Resuming a session wiped the previous page's events.
 *
 * The fix made the AR round trip continue ONE analytics session: startSession()
 * reuses the sessionId from the tab's resume record. But it still did
 * `this.events = []`, and the very next logEvent('session_resume') wrote
 * `{ session, events: this.events }` to `la_session_<id>` — the SAME key the
 * previous page had filled. Measured with la-module.js in a VM over a fake
 * localStorage/sessionStorage: page 1 logged session_start, a
 * writing_submission and a hint_usage (3 events in memory, 3 in the blob);
 * a second instance resuming the same scenario then held ONE event
 * (session_resume), the blob held one, getHintsUsedForLocation(0) read 0
 * and getWordCountForLocation(0) read 0 — work the student had just done.
 *
 * Firestore was fine (each page's live writes carry the shared id), which is
 * why an earlier fix's "one session document, one row" held. The LOCAL half of the
 * session was not unified: every metric computed from this.events on the
 * live instance (the leaderboard's live standings, getSessionSummary,
 * session_end.totalEvents) restarted from zero after each navigation, every
 * reader of la_session_ blobs saw only the tail of the session, and the
 * replay high-water mark `la_synced_count_<id>` — left at the OLD blob's
 * length — now exceeded the new blob's length, so slice(already) silently
 * skipped every event the new page appended.
 *
 * The fix: when resuming, seed this.events from the stored blob (through
 * safeParseStored, so a corrupt blob degrades to an empty array). The
 * restored objects keep their `_synced` flags, so the replay stays
 * idempotent: nothing is re-pushed that already landed.
 *
 * Deliberately NOT changed: a fresh (non-resumed) session still starts
 * empty, and the replay's `la_synced_sessions` handling is untouched.
 *
 * Fails against the unmodified tree: 4 of 6.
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
function pageLoad(localStorage, sessionStorage) {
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
    ctx.addEventListener = () => {};
    ctx.dispatchEvent = () => {};
    vm.createContext(ctx);
    vm.runInContext(`${LA}\nthis.__LA = LearningAnalytics;`, ctx);
    const la = new ctx.__LA();
    la.participantId = 'S001';
    la.ensurePseudonymisedId = () => { la.participantId = 'S001'; };
    return la;
}

const blobOf = (ls, id) => JSON.parse(ls.getItem(`la_session_${id}`));
/** Event types as a host-realm array (VM arrays fail deepEqual by prototype). */
const types = (events) => Array.from(events, (e) => e.eventType);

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
