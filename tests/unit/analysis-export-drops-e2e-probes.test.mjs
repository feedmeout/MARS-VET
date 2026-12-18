/**
 * The Analysis Dataset leaves out the e2e suite's probe fixtures.
 *
 * export-drops-e2e-probes.test.mjs pins the hub's Admin export. Its sibling,
 * research-analytics-export.js (the only producer of analysis_main and
 * analysis_longitudinal), reads `sessions` and `events` through
 * _readResearchCollection, which pages the collections itself and so never
 * passes through FirebaseService._visibleDocs, the one place the probe
 * predicate runs. For an admin the read is unscoped, so without its own check
 * a probe session ('E2E Gate Team', 'e2e-team') would mint a roster row for its
 * participantId and the 2x2 file would carry a fabricated participant with
 * station metrics.
 *
 * getSessions skips a probe session and remembers its id; getEvents drops an
 * event that is a probe by its own name or belongs to a probe session (known
 * from getSessions, or from the probe's own session_start, the one event that
 * carries the team name), so the order the two reads run in does not matter
 * (several exports read events first). The erasure filter, the demo_ filter,
 * the dedupe, scoping, the local (current-browser) rows and every column are
 * unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const FS = read('ar-app/analytics/firebase-service.js');

/** A class method, brace-matched from its definition, strings and comments aware. */
function method(src, sig, { optional = false } = {}) {
    const at = src.indexOf('\n    ' + sig);
    if (at === -1 && optional) return null;
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    // The signature's own last '{' (a default like `= {}` comes first).
    let depth = 0, i = at + 4 + sig.length, inStr = null, inLine = false, inBlock = false;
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

/** The real predicate, as the class whose static the exporter looks up. */
function serviceClass() {
    const sig = 'static _isE2eProbe(v) {';
    const at = FS.indexOf(sig);
    assert.notEqual(at, -1, '_isE2eProbe must exist');
    const end = FS.indexOf('\n    }', at);
    // eslint-disable-next-line no-new-func
    return { _isE2eProbe: new Function('v', FS.slice(at + sig.length, end)) };
}

const PARTS = [
    method(RAE, '_isE2eProbe(v) {', { optional: true }),
    method(RAE, '_isDemoSessionId(id) {'),
    method(RAE, '_dedupeByEventId(events) {'),
    method(RAE, 'async getSessions(options = {}) {'),
    method(RAE, 'async getEvents(dateRange = null) {'),
    // getEvents hands its events to the study cut and the team-report credit
    // (REPORT-CREDIT-RECORDER); getSessions to the study cut.
    method(RAE, '_cutToStudy(rows, field) {'),
    method(RAE, 'async _creditTeamReports(events, dateRange) {'),
].filter(Boolean);

const doc = (id, data) => ({ id, data: () => data });

const SESSIONS = [
    doc('p1', { teamName: 'E2E Gate Team', className: 'E2E Class', participantId: 'P_probe' }),
    doc('p2', { teamName: 'e2e-team', participantId: 'P_probe2' }),
    doc('r1', { teamName: 'Team Alpha', className: 'B2 English', participantId: 'S001' }),
    doc('r2', { teamName: 'THE2EAGLES', participantId: 'S002' }),
];
const EVENTS = [
    doc('e1', { eventId: 'e1', sessionId: 'p1', eventType: 'session_start', teamName: 'E2E Gate Team' }),
    doc('e2', { eventId: 'e2', sessionId: 'p1', eventType: 'hotspot_view' }),
    doc('e3', { eventId: 'e3', sessionId: 'p2', eventType: 'decision_vote' }),
    doc('e4', { eventId: 'e4', sessionId: 'r1', eventType: 'session_start', teamName: 'Team Alpha' }),
    doc('e5', { eventId: 'e5', sessionId: 'r2', eventType: 'decision_vote' }),
];

/** An exporter on an admin's (unscoped) read of the two collections. */
function exporter() {
    const window = {
        FirebaseService: Object.create({ constructor: serviceClass() }),
        MarsErasure: { keep: (docs) => docs },
    };
    window.FirebaseService._scopedCollection = async (name) => ({ name });
    const store = {};
    const localStorage = { getItem: (k) => (k in store ? store[k] : null) };
    // eslint-disable-next-line no-new-func
    const make = new Function('window', 'localStorage', 'console',
        `return ({ ${PARTS.join(',\n')} });`);
    const obj = make(window, localStorage, { warn() {}, log() {} });
    obj.db = {};
    obj._readResearchCollection = async (name) => (name === 'sessions' ? SESSIONS : EVENTS);
    return obj;
}

const ids = (rows, k) => rows.map((r) => r[k]).sort();

test('probe sessions never reach the analysis export', async () => {
    const x = exporter();
    const sessions = await x.getSessions({});
    assert.deepEqual(ids(sessions, 'sessionId'), ['r1', 'r2']);
});

test('sessions first: every event of a probe session is dropped', async () => {
    const x = exporter();
    await x.getSessions({});
    const events = await x.getEvents(null);
    assert.deepEqual(ids(events, 'eventId'), ['e4', 'e5']);
});

test('events first: the probe\'s own session_start carries it', async () => {
    const x = exporter();
    const events = await x.getEvents(null);
    assert.ok(!events.some((e) => e.sessionId === 'p1'),
        'the p1 probe events must go even when getEvents runs before getSessions');
    assert.ok(events.some((e) => e.eventId === 'e4') && events.some((e) => e.eventId === 'e5'));
});

test('names that merely contain the letters are kept', async () => {
    const x = exporter();
    const sessions = await x.getSessions({});
    assert.ok(sessions.some((s) => s.teamName === 'THE2EAGLES'));
});
