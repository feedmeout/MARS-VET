/**
 * Data-export.js's generic export family is library code no page
 * calls, and its comments said otherwise.
 *
 * exportAll, quickExport, exportEvents, exportSessions, exportFor*,
 * setSessionFlags and the getEvents / getSessions / getInterventions /
 * getAggregates fetchers — with the anonymisation, summary-statistics and
 * job-queue code they feed — have no caller in ar-app, scripts, functions or
 * the e2e suite (grep). The entry points the hub and the LA dashboard use are
 * exportAllTables and the three table exporters, the instrument converters
 * and downloadFile. Yet the file header listed Parquet, the anonymisation
 * pipeline and the job queue as what the module does, and the note said
 * the exporter "counts events for total_events" — a column that exists only
 * in summaryToCSV on the unreachable path.
 *
 * The family was also defective where it would matter the day a control is
 * wired to it: anonymizeRecord recursed into arrays through anonymizeDataset,
 * which maps EVERY item through anonymizeRecord, and `{ ...'compressor' }`
 * is { 0: 'c', 1: 'o', ... }. OBSERVED in a vm: professionalTermsUsed
 * ['compressor', 'filter'] came back as two char-indexed objects, which
 * eventsToCSV would print as '[object Object];[object Object]'.
 *
 * FIXED: anonymizeRecord returns a primitive unchanged; the file header and
 * the note now say which entry points ship and which do not; the
 * architecture doc says the same.
 *
 * DELIBERATELY NOT CHANGED, per the project rule not to destroy
 * functionality: the family is kept, not deleted (roughly 700 lines, and a
 * library is not dead code as long as it is labelled as one). Its other
 * gaps — exportForWritingQuality's raw teamName as group_id, getEvents'
 * Date-vs-ISO-string range filter, getInterventions not being teacher-scoped
 * — are on the same unreachable path and are documented here rather than
 * reworked with no reachable caller to test against; they must be fixed before any button reaches them.
 *
 * Fails against the unmodified tree: cases 1, 2, 4 and 5 (4 of 7).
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
const DOC = read('docs/architecture/06-research-analytics.md');

function realm() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise,
        isFinite, parseInt, parseFloat,
        setTimeout: () => 0, clearTimeout: () => {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(DE, ctx);
    return ctx.window.DataExport;
}

/** Realm-boundary-safe comparison (the vm builds its own Array/Object). */
const plain = (v) => JSON.parse(JSON.stringify(v));

const FAMILY = [
    'exportAll', 'quickExport', 'exportEvents', 'exportSessions',
    'exportForResearchAnalysis', 'exportForParticipationEquity', 'exportForWritingQuality',
    'setSessionFlags', 'getEvents', 'getSessions', 'getInterventions', 'getAggregates',
];

test('case 1: anonymizeRecord leaves arrays of strings as strings', () => {
    const de = realm();
    const out = de.anonymizeRecord({
        participantId: 'S001',
        data: { professionalTermsUsed: ['compressor', 'filter'], dissenterRoles: ['critic'] },
    });
    assert.deepEqual(plain(out.data.professionalTermsUsed), ['compressor', 'filter']);
    assert.deepEqual(plain(out.data.dissenterRoles), ['critic']);
});

test('case 2: numbers, booleans and nulls inside arrays survive too', () => {
    const de = realm();
    const out = de.anonymizeDataset([{ data: { tapSequence: [3, 1, 2], flags: [true, null] } }]);
    assert.deepEqual(plain(out[0].data.tapSequence), [3, 1, 2]);
    assert.deepEqual(plain(out[0].data.flags), [true, null]);
    assert.equal(de.anonymizeRecord('plain'), 'plain');
    assert.equal(de.anonymizeRecord(null), null);
});

test('case 3: on objects it still strips, folds and recurses as before', () => {
    const de = realm();
    const out = de.anonymizeRecord({
        userEmail: 'a@b.c', ipAddress: '10.0.0.1', teamName: 'Team Alpha',
        nested: { deviceId: 'dev-1', userAgent: 'UA', keep: 1 },
        items: [{ ipAddress: '10.0.0.2', keep: 2 }],
    });
    assert.ok(!('userEmail' in out), 'folded into participantId');
    assert.ok(!('ipAddress' in out));
    assert.equal(out.participantId, null, 'fail-closed without PseudonymisedIds');
    assert.equal(out.teamName, null, 'fail-closed without PseudonymisedIds');
    assert.ok(!('deviceId' in out.nested) && !('userAgent' in out.nested));
    assert.equal(out.nested.keep, 1);
    assert.ok(!('ipAddress' in out.items[0]));
    assert.equal(out.items[0].keep, 2);
});

test('case 4: the file header names the wired entry points and the unwired family', () => {
    const head = DE.slice(0, DE.indexOf('class DataExportManager'));
    assert.match(head, /has no caller on any page or script/);
    for (const name of ['exportAll', 'quickExport', 'exportEvents', 'exportSessions', 'setSessionFlags', 'getEvents']) {
        assert.ok(head.includes(name), 'header must name ' + name);
    }
    for (const name of ['exportAllTables', 'exportLearningAnalytics', 'exportRashomonSharing', 'exportSessionLog', 'questionnairesToCSV']) {
        assert.ok(head.includes(name), 'header must name the shipping entry point ' + name);
    }
    // The note no longer credits a column the shipping tables do not have.
    assert.ok(!/counts events for total_events/.test(DE), 'total_events lives only on the unreachable path');
});

test('case 5: the architecture doc says the generic tables are not downloadable from the app', () => {
    const at = DOC.indexOf('**The generic tables**');
    assert.notEqual(at, -1);
    assert.match(DOC.slice(at, at + 900), /No page or script calls `exportAll`/);
});

test('case 6: and the claim is true — nothing outside the module calls the family', () => {
    // The header is a statement about the repo; keep it checkable. A caller
    // wired later must update the header (and fix the gaps the header lists)
    // rather than silently promote library code to a shipping export.
    const roots = ['ar-app', 'scripts', 'functions', 'tests/e2e'];
    const self = new Set([
        'ar-app/analytics/data-export.js',
        'ar-app/analytics/research-analytics-export.js',
    ]);
    const pattern = new RegExp('DataExport\\.(' + FAMILY.join('|') + ')\\(');
    const offenders = [];
    for (const root of roots) {
        const abs = resolve(repo, root);
        let st = null;
        try { st = statSync(abs); } catch (_) { continue; }
        if (!st.isDirectory()) continue;
        (function walk(dir) {
            for (const name of readdirSync(dir)) {
                if (name === 'node_modules' || name.startsWith('.')) continue;
                const full = join(dir, name);
                if (statSync(full).isDirectory()) { walk(full); continue; }
                if (!/\.(js|mjs|html)$/.test(name)) continue;
                const rel = full.slice(repo.length + 1);
                if (self.has(rel)) continue;
                if (pattern.test(readFileSync(full, 'utf8'))) offenders.push(rel);
            }
        })(abs);
    }
    assert.deepEqual(offenders, [], 'a caller appeared: update the header and fix the family first');
});

test('case 7: the shipping entry points are still there', () => {
    const de = realm();
    for (const name of ['exportAllTables', 'exportLearningAnalytics', 'exportRashomonSharing',
        'exportSessionLog', 'questionnairesToCSV', 'paperMicroSurveysToCSV', 'paperProgressToCSV',
        'idCrosswalkToCSV', 'downloadFile']) {
        assert.equal(typeof de[name], 'function', name);
    }
    // And the family is kept, not deleted — by design.
    for (const name of FAMILY) assert.equal(typeof de[name], 'function', name + ' must remain');
});
