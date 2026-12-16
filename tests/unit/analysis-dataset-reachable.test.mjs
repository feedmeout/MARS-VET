/**
 * The analysis-ready dataset can be produced from the app.
 *
 * `analytics/research-analytics-export.js` builds analysis_main (one row per
 * student, with the 2x2 factor columns, the questionnaire waves and the
 * attendance join) and analysis_longitudinal (one row per student-week).
 * Those are the files the study's statistics are run on, so a page must load
 * the module. The three tables the dashboard's Research Export panel offers
 * are per-session activity logs, none of them the analysis file.
 *
 * Two things go with making it reachable, both pinned below:
 *
 *   1. The module binds Firestore ONCE in its constructor, and it constructs
 *      itself at the bottom of the file. Whether `db` is set would otherwise
 *      depend on script order against firebase-config.js; losing that race
 *      makes every fetch take its "no database" branch and the export
 *      silently empty.
 *
 *   2. The dashboard's Demo button seeds fabricated sessions into the same
 *      localStorage the module reads. The other export entry point strips
 *      them; the analysis export strips them too, so one press of Demo cannot
 *      put an invented team and invented students into the analysis file.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { loadFn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/analytics/research-analytics-export.js');
const DASH = read('ar-app/analytics/teacher-dashboard.html');

/** The module in a realm, with a Map-backed localStorage and no firebase. */
function realm(seed = {}, { firebase = null } = {}) {
    const store = new Map(Object.entries(seed));
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite, parseInt,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    if (firebase) ctx.firebase = firebase;
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    return { ex: ctx.window.ResearchAnalyticsExport, ctx, store };
}

/** A session as la-module stores one in localStorage. */
const stored = (id, events = []) => JSON.stringify({
    session: { sessionId: id, participantId: 'S001', condition: 'AR_ASYMMETRIC', weekNumber: 1 },
    events,
});

test('the teacher dashboard loads the analysis export module', () => {
    // Anchored on the dashboard instead of on a list of
    // pages, because a stale list is what let the missing script tag go unnoticed.
    assert.match(DASH, /<script src="research-analytics-export\.js"><\/script>/,
        'the analysis dataset must be producible from a real page');
});

test('MV-C-06: the public demo refuses both the research hash and the panel button', () => {
    const window = { __LA_PUBLIC_DEMO: true, location: { hash: '#research-export' } };
    const panels = [];
    const show = loadFn(DASH, 'showResearchExportPanel', {
        window, tdT: (k) => k, _remoteWindowFull: false,
        document: { getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, focus() {}, scrollIntoView() {} }),
            querySelector: () => ({ prepend: (p) => panels.push(p.id) }) },
    });
    const open = loadFn(DASH, 'openResearchExportFromHash', {
        window, showResearchExportPanel: () => panels.push('hash'),
    });
    open();
    show();
    assert.deepEqual(panels, []);
    window.__LA_PUBLIC_DEMO = false;
    open();
    show();
    assert.deepEqual(panels, ['hash', 'research-export-panel']);
});

test('the seams module still loads before it', () => {
    // export-seams.js documents the discontinuities every export publishes;
    // an export module that loads first publishes a codebook without them.
    const seamsAt = DASH.indexOf('<script src="export-seams.js">');
    const exportAt = DASH.indexOf('<script src="research-analytics-export.js">');
    assert.ok(seamsAt !== -1 && exportAt !== -1);
    assert.ok(seamsAt < exportAt, 'seams first, then the export module');
});

test('the dashboard has a control that calls it', () => {
    // Loading the file is not reachability. There has to be a way in.
    assert.match(DASH, /data-on-click="exportAnalysisDataset\('csv'\)"/);
    assert.match(DASH, /data-on-click="exportAnalysisDataset\('json'\)"/);
    const fnAt = DASH.indexOf('async function exportAnalysisDataset(');
    assert.notEqual(fnAt, -1, 'and the handler must exist');
    const body = DASH.slice(fnAt, fnAt + 2000);
    assert.match(body, /exportAnalysisMain/, 'it must produce analysis_main');
    assert.match(body, /exportAnalysisLongitudinal/, 'and analysis_longitudinal');
});

test('an empty result is reported, not downloaded as an empty file', () => {
    // formatExport returns the string "No analysis_main data" instead of a
    // header row. Saving that as a .csv looks like a successful export of a
    // study with no participants.
    const fnAt = DASH.indexOf('async function exportAnalysisDataset(');
    const body = DASH.slice(fnAt, fnAt + 2000);
    assert.match(body, /indexOf\('No analysis_main'\) === 0/);
    assert.match(body, /td\.alert\.analysisExportEmpty/);
});

test('both new alert strings are translated', () => {
    for (const key of ['td.alert.analysisExportMissing', 'td.alert.analysisExportEmpty',
                       'td.alert.analysisExportFailed', 'td.research.analysis.name',
                       'td.research.analysis.desc']) {
        const hits = DASH.split(`'${key}':`).length - 1;
        assert.equal(hits, 2, `${key} needs an EN and an EL entry`);
    }
});

test('Firestore is resolved on first use, not bound once at construction', () => {
    // The module instantiates itself at the bottom of its own file, so a
    // constructor-time bind is a race against firebase-config.js.
    const late = { apps: [], firestore: () => ({ tag: 'live-db' }) };
    const { ex } = realm({}, { firebase: late });
    assert.equal(ex.db, null, 'nothing to bind yet');
    late.apps = [{}];                       // firebase-config.js runs
    assert.deepEqual(ex.db, { tag: 'live-db' }, 'the next read must pick it up');
});

test('an injected db still wins — the setter is not decorative', () => {
    const { ex } = realm();
    ex.db = { tag: 'injected' };
    assert.deepEqual(ex.db, { tag: 'injected' });
});

test('demo sessions never reach the export', () => {
    // One press of the dashboard Demo button seeds the demo sessions.
    return (async () => {
        const { ex } = realm({
            la_sessions: JSON.stringify(['demo_1', 'sess_real', 'seeded_2']),
            la_demo_session_ids: JSON.stringify(['seeded_2']),
            la_session_demo_1: stored('demo_1'),
            la_session_sess_real: stored('sess_real'),
            la_session_seeded_2: stored('seeded_2'),
        });
        const out = await ex.getSessions();
        // Joined, not deepEqual: the array comes back from a vm realm, so it
        // has a different Array prototype and never passes a strict compare.
        assert.equal([...out].map(s => s.sessionId).join(','), 'sess_real',
            'the demo_ prefix AND the registry must both be honoured');
    })();
});

test('their events do not survive either', () => {
    // Events carry the metrics; leaving them behind while dropping the
    // session would put fabricated writing and hint counts in the averages.
    return (async () => {
        const { ex } = realm({
            la_sessions: JSON.stringify(['demo_1', 'sess_real']),
            la_session_demo_1: stored('demo_1', [{ eventType: 'writing_submission', sessionId: 'demo_1' }]),
            la_session_sess_real: stored('sess_real', [{ eventType: 'writing_submission', sessionId: 'sess_real' }]),
        });
        const out = await ex.getEvents();
        assert.equal([...out].map(e => e.sessionId).join(','), 'sess_real');
    })();
});

test('a corrupt demo registry does not take the whole export down', () => {
    // It is read on every id; a JSON.parse throw there would empty the file.
    return (async () => {
        const { ex } = realm({
            la_sessions: JSON.stringify(['sess_real']),
            la_demo_session_ids: '{not json',
            la_session_sess_real: stored('sess_real'),
        });
        const out = await ex.getSessions();
        assert.equal(out.length, 1, 'a real session still exports');
    })();
});

test('the Firestore side is filtered too, not just localStorage', () => {
    // Demo sessions are local-only today, but the filter must not be written
    // as though that is guaranteed.
    const at = SRC.indexOf('async getSessions(');
    const body = SRC.slice(at, SRC.indexOf('async getEvents(', at));
    const guards = body.match(/_isDemoSessionId/g) || [];
    assert.equal(guards.length, 2, 'both the local and the Firestore read are guarded');
});
