/**
 * The LA dashboard's research tables were silently cut to a window.
 *
 * analytics/teacher-dashboard.html builds learning_analytics,
 * rashomon_sharing and session_log (Research Export > the three tables, and
 * Export All) from _lastMergedData. That is fed by subscribeToAllSessions and
 * getAllSessionsWithEvents, both ordered by startTime desc and limited to the
 * newest 500 sessions, each with its newest 500 events
 * (EVENTS_PER_SESSION_LIMIT in firebase-service.js). Past 500 session docs —
 * plausible for an admin over the study — the earliest weeks were missing
 * from the files and nothing on screen or in the file said so.
 *
 * FIXED (honesty, not paging — the fetch itself is unchanged): the dashboard
 * notes when the window it received is full, warns in the Research Export
 * panel and after each table export, and stamps exportMetadata.truncated in
 * the Export All JSON bundle (true or false, always present, so a file
 * without the key is one exported before the flag existed).
 *
 * NOT changed: which sessions and events are exported, every column, the
 * window size, and an export whose window is not full (no warning; the
 * flag reads false).
 *
 * Mutation: make noteRemoteWindow always set false and the two "full" tests
 * fail. Fails against the unmodified tree: 4 of 4 (the helpers do not exist).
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
const TD = readFileSync(resolve(repo, 'ar-app/analytics/teacher-dashboard.html'), 'utf8');

/** A function body, brace-matched from its signature, strings and comments aware. */
function fn(sig) {
    const at = TD.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < TD.length; i++) {
        const c = TD[i], n = TD[i + 1];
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
    return TD.slice(at, i + 1);
}

function dashboard() {
    const downloads = [];
    const alerts = [];
    // The page's discontinuity-register helper (analytics/data-export.js),
    // which every CSV download now calls; recorded, not saved.
    const registers = [];
    const src = [
        "const LA_SESSION_WINDOW = 500;",
        "const LA_EVENTS_WINDOW = 500;",
        "let _remoteWindowFull = false;",
        "let _lastMergedData = [];",
        fn('function noteRemoteWindow(remote) {'),
        fn('function warnIfWindowFull() {'),
        fn('function getExportSessions() {'),
        fn('function exportTableCSV(tableName) {'),
        fn('function exportAllTablesJSON() {'),
        'return { noteRemoteWindow, exportTableCSV, exportAllTablesJSON, '
            + 'set data(v) { _lastMergedData = v; } };',
    ].join('\n');
    const DataExport = {
        exportLearningAnalytics: () => 'csv',
        exportAllTables: () => JSON.stringify({ exportMetadata: { tables: ['learning_analytics'] }, learning_analytics: [] }),
    };
    // eslint-disable-next-line no-new-func
    const api = new Function('window', 'downloadFile', 'mvAlert', 'tdT', 'stripDemoSessions',
        'closeResearchExportPanel', src)(
        { DataExport, MARSVET_downloadDiscontinuityRegister: (opts) => registers.push(opts) },
        (data, name) => downloads.push({ data, name }),
        (msg) => alerts.push(msg),
        (k) => k,
        (r) => r,
        () => {},
    );
    return { api, downloads, alerts, registers };
}

const remote = (sessions, eventsEach = 3) => Array.from({ length: sessions }, (_, i) => ({
    session: { sessionId: 's' + i },
    events: Array.from({ length: eventsEach }, (__, j) => ({ eventId: `e${i}_${j}` })),
}));

test('a full session window is warned about and stamped in the bundle', () => {
    const { api, downloads, alerts } = dashboard();
    const r = remote(500);
    api.noteRemoteWindow(r);
    api.data = r;
    api.exportAllTablesJSON();
    const meta = JSON.parse(downloads[0].data).exportMetadata;
    assert.equal(meta.truncated, true);
    assert.equal(meta.sessionWindow, 500);
    assert.deepEqual(meta.tables, ['learning_analytics'], 'the existing metadata is kept');
    assert.deepEqual(alerts, ['td.research.truncated']);
});

test('a session at the per-session event cap counts as a full window', () => {
    const { api, alerts, registers } = dashboard();
    const r = remote(3);
    r[1].events = Array.from({ length: 500 }, (_, j) => ({ eventId: 'x' + j }));
    api.noteRemoteWindow(r);
    api.data = r;
    api.exportTableCSV('learning_analytics');
    assert.deepEqual(alerts, ['td.research.truncated']);
    assert.equal(registers.length, 1, 'the CSV ships the discontinuity register beside it');
});

test('below the window: no warning, and the flag reads false', () => {
    const { api, downloads, alerts } = dashboard();
    const r = remote(499);
    api.noteRemoteWindow(r);
    api.data = r;
    api.exportAllTablesJSON();
    api.exportTableCSV('learning_analytics');
    const meta = JSON.parse(downloads[0].data).exportMetadata;
    assert.equal(meta.truncated, false, 'stamped either way');
    assert.equal(meta.sessionWindow, 500);
    assert.deepEqual(alerts, []);
});

test('both fetch paths note the window, and the panel shows the warning', () => {
    const noteCalls = TD.match(/noteRemoteWindow\((remoteData|remote)\);/g) || [];
    assert.equal(noteCalls.length, 2, 'the realtime listener and the poll must both note it');
    assert.match(TD, /getAllSessionsWithEvents\(LA_SESSION_WINDOW\)/);
    assert.match(TD, /\$\{_remoteWindowFull \? `<p role="status"[^`]*\$\{tdT\('td\.research\.truncated'\)\}<\/p>` : ''\}/);
    assert.match(TD, /'td\.research\.truncated': 'Only the newest 500 sessions/);
    assert.match(TD, /'td\.research\.truncated': 'Εδώ φορτώνονται/);
});
