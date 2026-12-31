/**
 * Every table download ships the register of known dataset discontinuities.
 *
 * Paper 3 (Cross-cutting infrastructure): "Every export ships a
 * machine-readable register of known dataset discontinuities, so an analyst
 * inherits the record of the stream's gaps together with the stream itself."
 *
 * The JSON exports carry `knownDiscontinuities` in their metadata. A CSV has no
 * metadata block, so the hub's seven-file Admin export,
 * DataExport.exportAllTables('csv'), interaction_logs.csv, the analytics
 * dashboard's per-table CSVs and ResearchAnalyticsExport's multi-file downloads
 * each ship the register beside the stream. So do the two Excel files drawn from
 * it, the grade file and the leaderboard (MV.xlsx, js/shared/mv-xlsx.js).
 *
 * ONE helper, analytics/data-export.js marsvetDownloadDiscontinuityRegister
 * (window.MARSVET_downloadDiscontinuityRegister), saves
 * `known_discontinuities_<date>.json` beside every such download. The analysis pair
 * (exportAnalysisDataset) ships its own register, analysis_seams_<date>.json, built
 * from the same seams, and keeps it.
 *
 * The sweep below finds the download sites, CSV and Excel, by reading the code,
 * not from a list, so a new path that forgets the register fails here. Two
 * downloads are deliberately outside it, with the reason beside each.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { isInlinedPageScript, hubSource, repoSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => repoSource(rel);

const code = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

/** [start, end) of the brace-balanced body that starts at `sig` in `src`. */
function span(src, sig) {
    const i = src.indexOf(sig);
    assert.notEqual(i, -1, 'missing: ' + sig);
    let depth = 0;
    for (let j = src.indexOf('{', i + sig.length - 1); j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return [i, j + 1]; }
    }
    throw new Error('unbalanced: ' + sig);
}
const body = (src, sig) => { const [a, b] = span(src, sig); return src.slice(a, b); };

const CALLS_HELPER = /MARSVET_downloadDiscontinuityRegister\(|marsvetDownloadDiscontinuityRegister\(|this\.downloadDiscontinuityRegister\(/;

/**
 * Every CSV download site, and how it ships the register.
 * `via` names the call that does it when the site delegates.
 */
const SITES = [
    { file: 'ar-app/analytics/data-export.js', sig: "exportAllTables(format = 'json', injectedSessions = null, options = {}) {" },
    { file: 'ar-app/analytics/data-export.js', sig: 'async exportForResearchAnalysis(options = {}) {' },
    { file: 'ar-app/analytics/data-export.js', sig: 'downloadMultipleFiles(files) {' },
    { file: 'ar-app/hub.html', sig: 'async function exportDataCSV() {' },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'function exportTableCSV(tableName) {' },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'async function exportGrades() {' },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'function exportAllTablesCSV() {',
      // The records cut to the chosen study (analytics/study-windows.js).
      via: /window\.DataExport\.exportAllTables\('csv', SW \? SW\.cutRecords\(getExportSessions\(\), study\) : getExportSessions\(\), \{ study \}\)/ },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'async function exportAnalysisDataset(format) {',
      via: /ex\.exportSeams\(\), `analysis_seams_\$\{dateStr\}\.json`/ },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'async function exportManipulationCheckDataset(format) {' },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'async function exportObserverCodingDataset(format) {' },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'async function downloadAllResearchTables() {',
      via: /await ex\.downloadAllExports\(\{ format: 'csv' \}\)/ },
    { file: 'ar-app/js/leaderboard-system.js', sig: 'downloadTeams(filename, sheet) {' },
    { file: 'ar-app/analytics/research-analytics-export.js', sig: 'async downloadAllExports(options = {}) {' },
    { file: 'ar-app/analytics/research-analytics-export.js', sig: 'async downloadResearchExports(options = {}) {' },
    // The Admin tab's erasure record ships the register as its own sidecar
    // (erasure_record_seams_<date>.json), named for the record it travels with.
    { file: 'ar-app/js/erasure-requests.js', sig: 'function recordFiles(rows, nowMs) {',
      via: /const sidecar = seamsSidecar\(nowMs\)/ },
];

/**
 * The low-level writers: they receive a mime type from their callers (the
 * sites above) and are not download decisions of their own.
 */
const WRITERS = [
    { file: 'ar-app/analytics/data-export.js', sig: "downloadFile(content, filename, mimeType = 'text/plain') {" },
    { file: 'ar-app/analytics/teacher-dashboard.html', sig: 'function downloadFile(content, filename, type) {' },
    { file: 'ar-app/analytics/research-analytics-export.js', sig: 'downloadFile(content, filename) {' },
];

/** CSV downloads deliberately outside the register, and why. */
const OUTSIDE = [
    // The research archive's tables are records collected OUTSIDE the platform
    // (the programme's other studies), rebuilt byte for byte from the import.
    // The platform's register describes the platform's event stream; attaching
    // it would claim those discontinuities for data they do not touch.
    { file: 'ar-app/js/research-archive.js', sig: 'function download(file, entry) {' },
    // The Teams tab's roster list (name, code, arm, size, member count,
    // status) is class management, not a dataset drawn from the event stream.
    { file: 'ar-app/js/team-manager-ui.js', sig: 'exportTeams(classId) {' },
];

function appFiles() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (['node_modules', 'vendor'].includes(name)) continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(html|js)$/.test(name) && !isInlinedPageScript(p)) out.push(p.slice(repo.length + 1).replace(/\\/g, '/'));
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('every CSV download site ships the register', () => {
    for (const s of SITES) {
        const b = code(body(read(s.file), s.sig));
        assert.match(b, /\.csv|text\/csv|MV\.xlsx\.download|downloadFile|exportAllTables|format/, `${s.file} ${s.sig} is not a CSV site`);
        if (s.via) assert.match(b, s.via, `${s.file} ${s.sig} no longer ships its register via ${s.via}`);
        else assert.match(b, CALLS_HELPER, `${s.file} ${s.sig} downloads a CSV without the discontinuity register`);
    }
});

test('the sweep — no CSV download anywhere in ar-app sits outside the known sites', () => {
    // Every place the code names the CSV mime type or saves a .csv file must
    // be inside a known site, a writer, or a documented exclusion. A new CSV
    // path lands here until it ships the register (or is argued out of it).
    const known = [...SITES, ...WRITERS, ...OUTSIDE];
    const stray = [];
    for (const rel of appFiles()) {
        const src = read(rel);
        const spans = known.filter((k) => k.file === rel).map((k) => span(src, k.sig));
        const re = /text\/csv|MV\.xlsx\.download\(|this\.downloadFile\(|downloadFile\([^)]*\.csv/g;
        let m;
        while ((m = re.exec(src))) {
            const at = m.index;
            const line = src.slice(src.lastIndexOf('\n', at) + 1, src.indexOf('\n', at));
            if (/^\s*(\/\/|\*)/.test(line)) continue;              // a comment
            if (spans.some(([a, b]) => at >= a && at < b)) continue;
            stray.push(`${rel}: ${line.trim()}`);
        }
    }
    assert.deepEqual(stray, [], 'CSV download outside every known site:\n' + stray.join('\n'));
});

test('the delegating sites delegate to a path that ships it', () => {
    // exportAllTables ships the register unless the caller says it ships one
    // itself; the hub's Admin export does, for all seven of its files.
    const all = code(body(read('ar-app/analytics/data-export.js'),
        "exportAllTables(format = 'json', injectedSessions = null, options = {}) {"));
    assert.match(all, /if \(options\.register !== false\) \{\s*marsvetDownloadDiscontinuityRegister\(/);
    const hub = code(body(hubSource(), 'async function exportDataCSV() {'));
    assert.match(hub, /exportAllTables\('csv', merged, \{ register: false \}\)/);
    for (const t of ['learning_analytics', 'rashomon_sharing', 'session_log', 'questionnaires',
        'paper_micro_surveys', 'paper_progress', 'id_crosswalk']) {
        assert.ok(hub.includes(`'${t}'`), `the hub register does not list ${t}`);
    }
    // The research module goes through the one helper, not a copy of it.
    const rae = code(body(read('ar-app/analytics/research-analytics-export.js'),
        'downloadDiscontinuityRegister(files, delayMs) {'));
    // It also names the study the files are cut to (analytics/study-windows.js).
    assert.match(rae, /window\.MARSVET_downloadDiscontinuityRegister\(\{ files, delayMs, study: this\._study \}\)/);
});

test('there is one helper, defined once', () => {
    const defs = appFiles().filter((rel) =>
        /function marsvetDownloadDiscontinuityRegister\(|MARSVET_downloadDiscontinuityRegister\s*=(?!=)/.test(code(read(rel))));
    assert.deepEqual(defs, ['ar-app/analytics/data-export.js']);
});

/** data-export.js (and optionally the seam module) in a realm that records downloads. */
function loadExport({ withSeams = true } = {}) {
    const saved = [];
    const blobs = new Map();
    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        document: {
            addEventListener() {}, querySelector: () => null,
            createElement: () => {
                const a = { style: {}, click() { saved.push({ name: a.download, body: blobs.get(a.href) }); } };
                return a;
            },
            body: { appendChild() {}, removeChild() {} },
        },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        navigator: { userAgent: 'test', onLine: true },
        // Run every staggered download now, in call order.
        setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve(),
        Blob: class { constructor(parts) { this.text = parts.join(''); } },
        URL: {
            createObjectURL: (blob) => { const u = 'blob:' + blobs.size; blobs.set(u, blob.text); return u; },
            revokeObjectURL() {},
        },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    if (withSeams) vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    vm.runInContext(read('ar-app/analytics/data-export.js'), ctx);
    return { ctx, saved };
}

test('exportAllTables(csv) saves the register beside the three tables', () => {
    const { ctx, saved } = loadExport();
    ctx.DataExport.exportAllTables('csv', []);
    const names = saved.map((s) => s.name);
    assert.equal(names.filter((n) => /\.csv$/.test(n)).length, 3, names.join(', '));
    const reg = saved.find((s) => /^known_discontinuities_\d{4}-\d{2}-\d{2}\.json$/.test(s.name));
    assert.ok(reg, 'no register among: ' + names.join(', '));
    const parsed = JSON.parse(reg.body);
    assert.ok(Array.isArray(parsed.knownDiscontinuities) && parsed.knownDiscontinuities.length > 0);
    assert.ok(parsed.knownDiscontinuities.some((d) => d.id === 'O-07'), 'the real register, not a placeholder');
    assert.ok(Array.isArray(parsed.knownGaps));
    assert.deepEqual([...parsed.appliesTo].map((f) => f.replace(/_\d{4}-\d{2}-\d{2}/, '')),
        ['learning_analytics.csv', 'rashomon_sharing.csv', 'session_log.csv']);
    // The register is the LAST download, after the tables it describes.
    assert.equal(names[names.length - 1], reg.name);
});

test('a caller that ships its own register can opt out, so it is never doubled', () => {
    const { ctx, saved } = loadExport();
    ctx.DataExport.exportAllTables('csv', [], { register: false });
    assert.ok(!saved.some((s) => /^known_discontinuities_/.test(s.name)));
});

test('the JSON path is unchanged — its metadata already carries the seams', () => {
    const { ctx, saved } = loadExport();
    const bundle = JSON.parse(ctx.DataExport.exportAllTables('json', []));
    assert.ok(Array.isArray(bundle.exportMetadata.knownDiscontinuities));
    assert.equal(saved.length, 0, 'the JSON path downloads nothing itself');
});

test('without the seam module the register says so, never ships empty', () => {
    const { ctx, saved } = loadExport({ withSeams: false });
    assert.equal(typeof ctx.MARSVET_exportSeams, 'undefined');
    ctx.MARSVET_downloadDiscontinuityRegister({ files: ['x.csv'] });
    const parsed = JSON.parse(saved[0].body);
    assert.equal(parsed.knownDiscontinuities[0].id, 'SEAMS-UNAVAILABLE');
});
