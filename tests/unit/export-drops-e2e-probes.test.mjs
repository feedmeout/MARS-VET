/**
 * The hub's Admin research export shipped the e2e suite's probe
 * fixtures as research rows.
 *
 * The automated end-to-end suite drives the real pages against the real
 * project, so its probe sessions land in the production database under
 * reserved names ('E2E Gate Team', 'e2e-team', className 'E2E Class').
 * FirebaseService._isE2eProbe drops them inside _visibleDocs, the choke
 * point every SERVICE read goes through — and the pin for it names research
 * exports among the surfaces it protects. But exportDataCSV / exportDataJSON
 * in hub.html query 'sessions' and 'events' directly, apply only the
 * erasure filter, and hand the result to DataExport, which applies no probe
 * filter of its own. A non-admin's teacherUid-scoped query excluded probes
 * by accident (they are stamped teacherUid null); an admin's unscoped
 * export included every probe session and its events as
 * learning_analytics / session_log / rashomon rows, mixed with real
 * participants' pseudonymised rows.
 *
 * OBSERVED by lifting buildMergedSessionsForExport: a session with teamName
 * 'E2E Gate Team' came through as a merged export row; grep found no
 * _isE2eProbe anywhere in hub.html.
 *
 * FIXED: dropE2eProbesForExport applies FirebaseService._isE2eProbe — the
 * one place the reserved names are written — to the sessions, and drops an
 * event with its probe session (by sessionId) or by its own reserved name,
 * before the merge, on both export paths.
 *
 * Fails against the unmodified tree: 5 of 5 (the lift itself fails where the
 * helper does not exist, so the two "unchanged" checks fail with it).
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
const HUB = read('ar-app/hub.html');
const FS = read('ar-app/analytics/firebase-service.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A function body, brace-matched from its signature (no regex literals inside). */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** The real predicate, as a class with the static the hub looks up. */
function serviceClass() {
    const at = FS.indexOf('static _isE2eProbe(v) {');
    assert.notEqual(at, -1, '_isE2eProbe must exist');
    const end = FS.indexOf('\n    }', at);
    const src = FS.slice(at + 'static _isE2eProbe(v) {'.length, end);
    // eslint-disable-next-line no-new-func
    return { _isE2eProbe: new Function('v', src) };
}

/** Both export paths' pre-merge pipeline, lifted and run. */
function exportRows(sessions, events, { service = serviceClass() } = {}) {
    const merge = body(HUB, 'function buildMergedSessionsForExport(sessions, events) {');
    const drop = body(HUB, 'function dropE2eProbesForExport(sessions, events) {');
    // eslint-disable-next-line no-new-func
    const run = new Function('FirebaseService', 'window', 'console', 'sessions', 'events',
        `function buildMergedSessionsForExport(sessions, events) ${merge}
         function dropE2eProbesForExport(sessions, events) ${drop}
         const visible = dropE2eProbesForExport(sessions, events);
         return buildMergedSessionsForExport(visible.sessions, visible.events);`);
    // In the browser the bare identifier is the class (a script-level class
    // declaration) and window.FirebaseService is the instance; the hub
    // accepts either, so exercise the instance-only shape too.
    const win = { FirebaseService: Object.create(service ? { constructor: service } : {}) };
    return run(service, win, { warn() {} }, sessions, events);
}

const SESSIONS = [
    { id: 'p1', sessionId: 'p1', teamName: 'E2E Gate Team', className: 'E2E Class' },
    { id: 'p2', sessionId: 'p2', teamName: 'e2e-team' },
    { id: 'r1', sessionId: 'r1', teamName: 'Team Alpha', className: 'B2 English' },
    { id: 'r2', sessionId: 'r2', teamName: 'THE2EAGLES' },
];
const EVENTS = [
    { id: 'e1', sessionId: 'p1', teamName: 'E2E Gate Team', type: 'submit_writing' },
    { id: 'e2', sessionId: 'p1', type: 'type_response' },          // probe by session only
    { id: 'e3', sessionId: 'orphan', teamName: 'E2E Gate Team' },  // probe by name, no session doc
    { id: 'e4', sessionId: 'r1', type: 'submit_writing' },
    { id: 'e5', sessionId: 'r2', teamName: 'THE2EAGLES' },
];

test('probe sessions and their events never reach the merged export', () => {
    const rows = exportRows(SESSIONS, EVENTS);
    const ids = rows.map((r) => r.session.sessionId).sort();
    assert.deepEqual(ids, ['r1', 'r2'], 'only the real sessions');
    const eventIds = rows.flatMap((r) => r.events.map((e) => e.id)).sort();
    assert.deepEqual(eventIds, ['e4', 'e5'],
        'an event goes with its probe session, or by its own reserved name');
});

test('names that merely contain the letters are not mistaken for probes', () => {
    const rows = exportRows(SESSIONS, EVENTS);
    assert.ok(rows.some((r) => r.session.teamName === 'THE2EAGLES'));
});

test('both export paths filter before they merge', () => {
    for (const name of ['async function exportDataCSV()', 'async function exportDataJSON()']) {
        const at = HUB.indexOf(name);
        assert.notEqual(at, -1, name + ' missing');
        const fn = code(HUB.slice(at, HUB.indexOf('buildMergedSessionsForExport(', at) + 120));
        assert.match(fn, /dropE2eProbesForExport\(sessions, events\)/, name + ' does not drop probes');
        assert.match(fn, /buildMergedSessionsForExport\(visible\.sessions, visible\.events\)/,
            name + ' merges the unfiltered rows');
    }
});

test('the predicate is FirebaseService\'s, written in one place', () => {
    // hub.html must look the reserved names up, not repeat them — a second
    // copy is what drifts when a spec mints a new reserved form.
    assert.ok(!/indexOf\('E2E '\)/.test(code(HUB)), 'the reserved prefix is duplicated in hub.html');
    assert.match(code(HUB), /_isE2eProbe/);
    assert.match(HUB, /<script src="analytics\/firebase-service\.js"><\/script>/,
        'the page must load the service the predicate lives on');
});

test('the erasure filter still runs first, unchanged', () => {
    for (const name of ['async function exportDataCSV()', 'async function exportDataJSON()']) {
        const at = HUB.indexOf(name);
        const fn = code(HUB.slice(at, HUB.indexOf('buildMergedSessionsForExport(', at)));
        assert.match(fn, /window\.MarsErasure\.keep\(sessionsSnap\.docs\)/);
        assert.match(fn, /window\.MarsErasure\.keep\(eventsSnap\.docs\)/);
        assert.ok(fn.indexOf('MarsErasure.keep(eventsSnap.docs)') < fn.indexOf('dropE2eProbesForExport('));
    }
});
