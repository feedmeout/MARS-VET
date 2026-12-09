/**
 * The shipping exporter counts each event once.
 *
 * A real three-student lesson driven end to end against the emulator wrote
 * 47 event documents for 42 distinct eventIds. The duplicated ids were all events
 * logged in the instant before a page navigation (ar_view_opened, session_end),
 * each pair carrying the event's own identical timestamp: one event written twice.
 * logEvent stamps _synced on the event object once FirebaseService confirms the
 * live write, and syncLocalStorageToFirebase skips anything so stamped, but the
 * confirmation is a Promise and window.location.href unloads the page before it
 * resolves, so the stamp never reaches localStorage and the next page's replay
 * writes the event again under a new random id. Delivery is at-least-once by
 * construction; eventId is the idempotency key.
 *
 * research-analytics-export.js and the teacher dashboard dedupe by eventId, and so
 * does analytics/data-export.js, which hub.html and the teacher dashboard both
 * load and which counts events for total_events and the per-construct measures.
 * Duplicates concentrate on the events fired just before a navigation, so
 * inflation would be systematic, not noise. Its injected-record path is pinned in
 * tests/unit/export-dedupes-injected-events.test.mjs; this suite pins the
 * function and getEvents.
 *
 * Also pinned, repo-wide: no source file carries a LITERAL NUL byte. grep and
 * ripgrep classify such a file as binary and skip it, so the data-export.js
 * wave-duplicate composite key and the pseudonymised-ids.js salt separator are
 * written as an escape sequence, with identical runtime strings.
 *
 * BEHAVIOURAL: both exporters' real dedupe functions are lifted and run.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const DE = read('ar-app/analytics/data-export.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const FS_SVC = read('ar-app/analytics/firebase-service.js');

/** A class method, brace-matched from its definition, strings and comments aware. */
function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let depth = 0, i = src.indexOf('{', at), inStr = null, inLine = false, inBlock = false;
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

/** The real _dedupeByEventId out of a given exporter, as a callable. */
function dedupeOf(src, name) {
    const ctx = { Set, Array, Object, console: { warn() {}, log() {} } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var obj = { ' + method(src, '_dedupeByEventId(events) {') + ' };', ctx);
    assert.equal(typeof ctx.obj._dedupeByEventId, 'function', name + ' must expose it');
    return (events) => ctx.obj._dedupeByEventId(events);
}

const shipping = dedupeOf(DE, 'data-export.js');
const analysis = dedupeOf(RAE, 'research-analytics-export.js');

/**
 * The lifted functions build their arrays with the vm realm's Array, and
 * assert.strict.deepEqual compares constructors — "same structure but not
 * reference-equal". Compare the values, which is what the assertions are
 * about.
 */
const plain = (v) => JSON.parse(JSON.stringify(v));

// The shape the lesson actually produced: one pre-navigation event written
// twice, everything else once.
const LESSON = [
    { eventId: 'evt_1_a', eventType: 'session_start', timestamp: 1 },
    { eventId: 'evt_2_b', eventType: 'hotspot_location_start', timestamp: 2 },
    { eventId: 'evt_3_c', eventType: 'ar_view_opened', timestamp: 3 },
    { eventId: 'evt_3_c', eventType: 'ar_view_opened', timestamp: 3 },   // the duplicate
    { eventId: 'evt_4_d', eventType: 'decision_vote', timestamp: 4 },
];

// ── the duplicate count ──────────────────────────────────────────────────────────────

test('the shipping exporter no longer counts one event twice', () => {
    const out = shipping(LESSON);
    assert.equal(out.length, 4, '5 documents, 4 events');
    assert.deepEqual(plain(out.map((e) => e.eventId)), ['evt_1_a', 'evt_2_b', 'evt_3_c', 'evt_4_d']);
});

test('first occurrence wins, and order is preserved', () => {
    // Both copies are written from the same event object, so which survives
    // cannot matter — but a reordering would, since the exports group by
    // session and station in sequence.
    const out = shipping([
        { eventId: 'x', n: 1 }, { eventId: 'y', n: 2 }, { eventId: 'x', n: 3 },
    ]);
    assert.deepEqual(plain(out.map((e) => e.n)), [1, 2]);
});

test('a record with no eventId is passed through, never collapsed', () => {
    // Those come from builds before the field existed. Merging them on some
    // other guess would lose real rows.
    const out = shipping([
        { eventType: 'a' }, { eventType: 'b' }, { eventId: 'k' }, { eventId: 'k' },
    ]);
    assert.equal(out.length, 3);
    assert.deepEqual(plain(out.map((e) => e.eventType || e.eventId)), ['a', 'b', 'k']);
});

test('nothing to collapse is a no-op', () => {
    assert.deepEqual(plain(shipping([])), []);
    const clean = [{ eventId: 'a' }, { eventId: 'b' }, { eventId: 'c' }];
    assert.deepEqual(plain(shipping(clean).map((e) => e.eventId)), ['a', 'b', 'c']);
});

// ── the two exporters must not drift ─────────────────────────────────────────

test('both exporters collapse identically', () => {
    // They are read by the same analyst and are supposed to agree. If one
    // changes its rule, the numbers in two files stop matching and nothing
    // else would say so.
    const cases = [
        LESSON,
        [],
        [{ eventId: 'a' }, { eventId: 'a' }, { eventId: 'a' }],
        [{ eventType: 'no-id' }, { eventId: 'z' }, { eventType: 'no-id' }, { eventId: 'z' }],
    ];
    for (const input of cases) {
        assert.deepEqual(plain(shipping(input)), plain(analysis(input)),
            'divergent on ' + JSON.stringify(input));
    }
});

test('and the shipping exporter applies it at its one fetch point', () => {
    // getEvents is the only place data-export reads the collection itself,
    // so deduping on the way out covers every consumer of THAT fetch. The
    // injected-records path the pages use is pinned by
    // export-dedupes-injected-events.test.mjs.
    const body = method(DE, 'async getEvents(dateRange = null, groupIds = null) {');
    assert.match(body, /return this\._dedupeByEventId\(events\);/);
    assert.match(body, /this\.db\.collection\('events'\)/);
});

// ── the premise: events are the only collection that can duplicate ───────────

test('events get random document ids, so a re-write duplicates', () => {
    assert.match(method(FS_SVC, 'async saveEvent(event) {'),
        /this\.db\.collection\('events'\)\.add\(/,
        'if this ever becomes .doc(eventId).set() the duplicate stops at the source');
});

test('sessions are keyed by their own id, so they cannot', () => {
    // Which is why the same lesson produced exactly three session documents
    // for three students while the events duplicated.
    assert.match(method(FS_SVC, 'async saveSession(sessionData) {'),
        /collection\('sessions'\)\.doc\(sessionData\.sessionId\)\.set\(/);
});

test('and the _synced stamp is still the first line of defence', () => {
    // The dedupe is the belt. Losing the stamp would put the duplication back
    // on every event instead of only the ones racing a navigation.
    assert.match(read('ar-app/analytics/la-module.js'), /event\._synced = true;/);
    assert.match(method(FS_SVC, 'async syncLocalStorageToFirebase() {'),
        /\.filter\(\(e\) => !\(e && e\._synced\)\)/);
});

// ── no source file may be binary to grep ─────────────────────────────────────

test('no shipped source carries a raw NUL byte', () => {
    // A literal NUL in the source (as in a composite key) makes the file binary to search tools.
    // grep and ripgrep classify such a file as binary and skip it silently, so
    // 119KB of shipping export code was invisible to every content search over
    // the repo, including the ones used to audit it.
    const offenders = [];
    (function walk(dir) {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|mjs|html|css|json|rules)$/.test(name)) continue;
            if (readFileSync(full).includes(0)) offenders.push(full.replace(repo + '/', ''));
        }
    })(resolve(repo, 'ar-app'));
    assert.deepEqual(offenders, [], 'write control characters as escapes');
});

test('the wave-duplicate key still separates on U+0000', () => {
    // The escape must not have been "fixed" into a printable separator: a
    // student id or timepoint containing that separator would then collide.
    assert.match(DE, /const key = sid \+ '\\u0000' \+ wave;/);
});
