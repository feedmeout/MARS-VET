/**
 * The LA dashboard's research tables say when they were cut to a window.
 *
 * analytics/teacher-dashboard.html builds learning_analytics, rashomon_sharing
 * and session_log (Research Export and Export All) from _lastMergedData, which
 * holds the newest 500 sessions, each with its newest 500 events
 * (EVENTS_PER_SESSION_LIMIT in firebase-service.js). Past 500 session docs the
 * earliest weeks are absent, so the dashboard notes when the window it received
 * is full, warns in the Research Export panel and after each table export, and
 * stamps exportMetadata.truncated in the Export All JSON bundle (always present,
 * true or false).
 *
 * The fetch, the exported sessions and events, every column and the window size
 * are unchanged, and a window that is not full gets no warning (the flag reads
 * false).
 *
 * Mutation: make noteRemoteWindow always set false and the two "full" tests fail.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, fn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const TD = readSource(resolve(repo, 'ar-app/analytics/teacher-dashboard.html'), 'utf8');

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
        fn(TD, 'noteRemoteWindow'),
        fn(TD, 'warnIfWindowFull'),
        fn(TD, 'getExportSessions'),
        fn(TD, 'exportTableCSV'),
        fn(TD, 'exportAllTablesJSON'),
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
