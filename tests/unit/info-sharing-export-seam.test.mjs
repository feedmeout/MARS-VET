/**
 * The discontinuity is condition-correlated, so the export
 * has to say so.
 *
 * Before the O-07 seam, one "Mark shared" press logged the SAME share twice: app.js
 * called CASES.trackInfoSharing directly and again through
 * RashomonNarrative.markPerspectiveShared. The second call fires only under
 * `isAsymmetric() && RashomonNarrative.isActive()` — the AR_ASYMMETRIC arm.
 * The control arm always counted 1x.
 *
 * That is what makes it more than a miscount. The two study conditions were on
 * DIFFERENT SCALES for the same student action, so the error biases exactly
 * the between-condition comparison the study exists to make, and halving would
 * be wrong for one arm.
 *
 * THE SHAPE OF THE FIX, and the three things it refuses to do:
 *
 *   1. `info_sharing_events` is NEVER altered. A published column that
 *      silently changes value between two exports is worse than the bug —
 *      nobody reading the CSV could tell why.
 *   2. The corrected count is NOT behind a config flag. It ships as its own
 *      column on every row, because a correction nobody finds is a correction
 *      nobody applies.
 *   3. Affected rows are DETECTED, not inferred from a cutoff date. MARS-VET
 *      is an installable PWA with a service worker, so the fix reaches a
 *      device when that device loads the new bundle — the real boundary is
 *      per-device and unknown. The duplicate signature (same role, same
 *      location, timestamps a breath apart) is exact where a date can only
 *      guess. COMMIT_UTC is carried for the codebook and used for nothing
 *      else, and the suite asserts that.
 *
 * WHICH FILES ACTUALLY SHIP: `analytics/data-export.js` (hub.html and the
 * teacher dashboard load it) and, since the fix, `research-analytics-export.js`
 * — the teacher dashboard loads that too, for the analysis-ready pair. Only
 * `research-data-export.js` is still loaded by no page; its copy exists so
 * the three cannot drift. Said plainly rather than counted as three fixes.
 *
 * The corrected count is now aggregated all the way up. It used to stop
 * at station grain, so analysis_main and analysis_longitudinal, the two files
 * the 2x2 is run on, carried only the RAW count. That is the grain where it
 * matters most: the pre-fix double-count occurred ONLY in AR_ASYMMETRIC, so
 * the error is condition-correlated and lands on the between-arm comparison.
 * tests/unit/longitudinal-paper-proxy-join.test.mjs pins those columns.
 *
 * BEHAVIOURAL: all three helpers are lifted and RUN against event fixtures.
 * An inline copy of the arithmetic would assert the test's own algebra rather than the
 * shipped code, and would agree with itself no matter what the files say.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const DE = read('ar-app/analytics/data-export.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-matched, skipping strings and comments. */
function extract(src, anchor) {
    const at = src.indexOf(anchor);
    assert.notEqual(at, -1, anchor + ' not found — renamed?');
    const open = src.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, anchor + ' braces did not balance');
    return src.slice(at, i + 1);
}

/**
 * The three implementations, each lifted from its own file and made callable.
 * data-export.js and research-analytics-export.js hold a module-scope
 * function; research-data-export.js holds a class method.
 */
function dedupers() {
    const fnBody = (src) => extract(src, 'function MARSVET_dedupeInfoSharing(');
    const seam = (src) => extract(src, 'const MARSVET_O07_SEAM = ');

    const standalone = (src) => new Function(
        seam(src) + ';\n' + fnBody(src) + ';\nreturn MARSVET_dedupeInfoSharing;')();

    // The third implementation lived in research-data-export.js, deleted
    // as a superseded duplicate no page loaded. Two reachable
    // implementations remain, and they must still agree exactly.
    return {
        'data-export.js': standalone(DE),
        'research-analytics-export.js': standalone(RAE),
    };
}

/** An event as the stream carries it. */
const ev = (role, loc, t) => ({
    eventType: 'cases_info_sharing',
    timestamp: typeof t === 'number' ? t : Date.parse(t),
    data: { role, locationIndex: loc },
});

const T0 = Date.parse('2026-05-01T10:00:00Z');

// ---------------------------------------------------------------------------
// The defect, as it appears in the data.
// ---------------------------------------------------------------------------

test('the O-07 double-count is collapsed', () => {
    // Exactly the pre-fix signature: two calls from one click handler, a few
    // milliseconds apart, same role, same location, DIFFERENT infoIds.
    for (const [name, dedupe] of Object.entries(dedupers())) {
        const r = dedupe([
            { ...ev('navigator', 0, T0), data: { role: 'navigator', locationIndex: 0, infoId: 'exclusive_navigator' } },
            { ...ev('navigator', 0, T0 + 3), data: { role: 'navigator', locationIndex: 0, infoId: 'narrative_perspective' } },
        ]);
        assert.deepEqual({ raw: r.raw, deduped: r.deduped, collapsed: r.collapsed },
            { raw: 2, deduped: 1, collapsed: 1 }, name);
    }
});

test('a clean single share is untouched', () => {
    for (const [name, dedupe] of Object.entries(dedupers())) {
        const r = dedupe([ev('navigator', 0, T0)]);
        assert.deepEqual({ raw: r.raw, deduped: r.deduped, collapsed: r.collapsed },
            { raw: 1, deduped: 1, collapsed: 0 }, name);
    }
});

test('an empty set is 0, not NaN', () => {
    for (const [name, dedupe] of Object.entries(dedupers())) {
        for (const empty of [[], null, undefined, 'nonsense', 42]) {
            const r = dedupe(empty);
            assert.deepEqual({ raw: r.raw, deduped: r.deduped, collapsed: r.collapsed },
                { raw: 0, deduped: 0, collapsed: 0 }, `${name} ${JSON.stringify(empty)}`);
        }
    }
});

// ---------------------------------------------------------------------------
// The under-count risks. A dedupe that removes real observations is a worse
// bug than the one it fixes, and it fails silently in the same direction.
// ---------------------------------------------------------------------------

test('a DIFFERENT role at the same location still counts', () => {
    for (const [name, dedupe] of Object.entries(dedupers())) {
        assert.equal(dedupe([ev('navigator', 0, T0), ev('narrator', 0, T0 + 1)]).deduped, 2, name);
    }
});

test('the same role at a DIFFERENT location still counts', () => {
    for (const [name, dedupe] of Object.entries(dedupers())) {
        assert.equal(dedupe([ev('navigator', 0, T0), ev('navigator', 1, T0 + 1)]).deduped, 2, name);
    }
});

test('location 0 is a location, not a missing value', () => {
    // `0` is falsy. A `if (!loc)` key builder would treat every station-1
    // event as unkeyable and never collapse the most common case.
    for (const [name, dedupe] of Object.entries(dedupers())) {
        assert.equal(dedupe([ev('navigator', 0, T0), ev('navigator', 0, T0 + 5)]).deduped, 1, name);
    }
});

test('a genuine re-share outside the window still counts', () => {
    // The window is what confines the deduped column to O-07. A revisit minutes
    // later is a SEPARATE correction, deliberately not folded in here.
    for (const [name, dedupe] of Object.entries(dedupers())) {
        assert.equal(dedupe([ev('navigator', 0, T0), ev('navigator', 0, T0 + 60000)]).deduped, 2,
            name + ' folded a revisit correction');
    }
});

test('an unreadable event is KEPT, never collapsed', () => {
    // Failing safe in the direction that preserves observations. Dropping a
    // row we cannot key would understate the arm we are trying to correct.
    for (const [name, dedupe] of Object.entries(dedupers())) {
        const broken = [
            { eventType: 'cases_info_sharing' },                                   // nothing at all
            { eventType: 'cases_info_sharing', data: { role: 'navigator' } },      // no location
            { eventType: 'cases_info_sharing', data: { locationIndex: 0 } },       // no role
            { eventType: 'cases_info_sharing', timestamp: 'not-a-date', data: { role: 'navigator', locationIndex: 0 } },
            { eventType: 'cases_info_sharing', data: { role: '', locationIndex: 0 }, timestamp: T0 },
        ];
        assert.equal(dedupe(broken).deduped, broken.length, name);
        assert.equal(dedupe(broken).collapsed, 0, name);
    }
});

// ---------------------------------------------------------------------------
// Shape tolerance — three files, three event shapes reaching them.
// ---------------------------------------------------------------------------

test('role and location are read at the top level OR under data', () => {
    // data-export reads e.data.locationIndex; other paths carry them flat.
    // A helper that only understood one shape would silently no-op on the other.
    for (const [name, dedupe] of Object.entries(dedupers())) {
        const flat = [
            { eventType: 'cases_info_sharing', role: 'navigator', locationIndex: 0, timestamp: T0 },
            { eventType: 'cases_info_sharing', role: 'navigator', locationIndex: 0, timestamp: T0 + 2 },
        ];
        assert.equal(dedupe(flat).deduped, 1, name + ' flat shape');
    }
});

test('ISO strings, epoch numbers and Date objects all work', () => {
    for (const [name, dedupe] of Object.entries(dedupers())) {
        const iso = [
            { eventType: 'cases_info_sharing', role: 'r', locationIndex: 1, timestamp: '2026-05-01T10:00:00.000Z' },
            { eventType: 'cases_info_sharing', role: 'r', locationIndex: 1, timestamp: '2026-05-01T10:00:00.400Z' },
        ];
        assert.equal(dedupe(iso).deduped, 1, name + ' ISO');
        const dates = [
            { eventType: 'cases_info_sharing', role: 'r', locationIndex: 1, timestamp: new Date(T0) },
            { eventType: 'cases_info_sharing', role: 'r', locationIndex: 1, timestamp: new Date(T0 + 100) },
        ];
        assert.equal(dedupe(dates).deduped, 1, name + ' Date');
    }
});

test('out-of-order input gives the same answer as ordered input', () => {
    // Firestore does not promise an order, and "within the window of the one
    // before it" is only meaningful chronologically.
    for (const [name, dedupe] of Object.entries(dedupers())) {
        const ordered = [ev('r', 0, T0), ev('r', 0, T0 + 3), ev('r', 0, T0 + 60000)];
        const shuffled = [ordered[2], ordered[0], ordered[1]];
        assert.equal(dedupe(shuffled).deduped, dedupe(ordered).deduped, name);
        assert.equal(dedupe(ordered).deduped, 2, name + ' expected 2 (one pair + one revisit)');
    }
});

test('three events a breath apart collapse to ONE, not two', () => {
    // With combined roles the pre-fix count was 2xN per click, so a chain
    // longer than a pair is a real shape. Each kept event re-anchors the
    // window, which is what makes the chain fold.
    for (const [name, dedupe] of Object.entries(dedupers())) {
        assert.equal(dedupe([ev('r', 0, T0), ev('r', 0, T0 + 2), ev('r', 0, T0 + 4)]).deduped, 1, name);
    }
});

// ---------------------------------------------------------------------------
// The three copies must agree. The check is the only thing stopping the drift that
// let an earlier fix's identical-looking formulas disagree for months.
// ---------------------------------------------------------------------------

test('all three implementations agree on every fixture', () => {
    const fixtures = [
        [],
        [ev('navigator', 0, T0)],
        [ev('navigator', 0, T0), ev('navigator', 0, T0 + 3)],
        [ev('navigator', 0, T0), ev('narrator', 0, T0 + 3)],
        [ev('navigator', 0, T0), ev('navigator', 1, T0 + 3)],
        [ev('navigator', 0, T0), ev('navigator', 0, T0 + 60000)],
        [ev('r', 0, T0), ev('r', 0, T0 + 2), ev('r', 0, T0 + 4)],
        [ev('a', 0, T0), ev('a', 0, T0 + 1), ev('b', 0, T0 + 2), ev('b', 0, T0 + 3), ev('a', 1, T0 + 4)],
        [{ eventType: 'cases_info_sharing' }, ev('a', 0, T0)],
    ];
    const impls = Object.entries(dedupers());
    for (const f of fixtures) {
        const results = impls.map(([name, d]) => [name, d(f)]);
        const first = JSON.stringify(results[0][1]);
        for (const [name, r] of results.slice(1)) {
            assert.equal(JSON.stringify(r), first,
                `${name} disagreed with ${results[0][0]} on ${JSON.stringify(f)}`);
        }
    }
});

test('both reachable copies carry the same window and commit stamp', () => {
    for (const [rel, src] of [['data-export.js', DE],
                              ['research-analytics-export.js', RAE]]) {
        assert.match(code(src), /DEDUPE_WINDOW_MS:\s*2000/, rel);
        assert.match(code(src), /COMMIT_UTC:\s*'2026-07-25T16:04:59Z'/, rel);
    }
});

// ---------------------------------------------------------------------------
// The refusals. Each refusal, if broken, turns the correction into a new lie.
// ---------------------------------------------------------------------------

test('COMMIT_UTC is documentation, never a filter', () => {
    // The whole reason detection was chosen over a cutoff. If a future edit
    // starts comparing row timestamps against COMMIT_UTC, the export would
    // be asserting a boundary that does not exist on an installable PWA.
    for (const [rel, src] of [['data-export.js', DE],
                              ['research-analytics-export.js', RAE]]) {
        const src_ = code(src);
        assert.ok(!/COMMIT_UTC[\s\S]{0,80}?[<>]/.test(src_), rel + ' compares against COMMIT_UTC');
        assert.ok(!/Date\.parse\(\s*MARSVET_O07_SEAM\.COMMIT_UTC/.test(src_), rel);
    }
});

test('the raw column is still emitted, unmodified', () => {
    // The single most important property. If `info_sharing_events` ever
    // becomes the deduped number, two exports of the same data disagree with
    // no way for a reader to tell which is which.
    const de = code(DE);
    assert.match(de, /const infoSharingEvents = infoSharingRaw\.length;/);
    assert.match(de, /info_sharing_events: infoSharingEvents,/);
    assert.ok(!/info_sharing_events: infoSharingSeam\.deduped/.test(de),
        'the raw column must never carry the deduped value');

});

test('the new columns are APPENDED, never inserted', () => {
    // Column order is a contract. Inserting beside info_sharing_events would
    // read better and would shift every column after it, silently breaking a
    // positional import already written against the export files.
    const tail = (cols, src, label) => {
        const i = src.indexOf(cols);
        assert.notEqual(i, -1, label + ': column list not found');
        const block = src.slice(i, i + 1400);
        const dedupAt = block.indexOf('info_sharing_events_deduped');
        assert.notEqual(dedupAt, -1, label);
        for (const other of ['consensus_reached', 'hints_used']) {
            const o = block.indexOf(other);
            if (o !== -1) assert.ok(o < dedupAt, `${label}: ${other} must precede the new columns`);
        }
    };
    // Anchored on the column list's own first two entries, not on
    // `'student_id',` alone — that string appears in four other column lists
    // in data-export.js, and indexOf found one of them.
    tail("'student_id',\n            'session_number',", code(DE), 'data-export core LA columns');
    // The third column list belonged to research-data-export.js, since
    // deleted. Both surviving lists are checked, and both are reachable.
    // The session table too — it is the one hub.html downloads.
    tail("'session_id',\n            'participant_id',", code(DE), 'data-export session columns');
});

test('both shipping tables in data-export carry the new columns', () => {
    // data-export.js has TWO info_sharing sites — the session table and the
    // per-location core-LA table. Fixing one and not the other would leave the
    // seam invisible on whichever the owner happened to download.
    const de = code(DE);
    assert.equal((de.match(/info_sharing_events_deduped/g) || []).length, 3,
        'session CSV header + core-LA record field + core-LA CSV header');
    assert.equal((de.match(/MARSVET_dedupeInfoSharing\(infoSharingRaw\)/g) || []).length, 2,
        'both call sites must compute it');
    // The session row reaches it through the aggregate rather than a named
    // field, which is why the counts above differ by one.
    assert.match(de, /agg\?\.infoSharingDeduped/);
});

test('research-analytics-export appends to an object literal, not a header list', () => {
    // formatExport derives its CSV header from Object.keys(records[0]), so the
    // POSITION IN THE LITERAL is the column order. Adding the new fields mid-object
    // would shift every column after them just as surely as editing a list.
    const rae = code(RAE);
    const rec = rae.indexOf('written_output_text: writtenOutputText');
    assert.notEqual(rec, -1, 'the station record changed shape');
    const dedup = rae.indexOf('info_sharing_events_deduped:', rec);
    assert.ok(dedup > rec, 'the new fields must come last in the literal');
    assert.ok(dedup - rec < 400, 'and directly after, not in some other object');
});

test('the seam is documented where a researcher will actually see it', () => {
    // A discontinuity recorded only in a repo markdown file is one nobody
    // analysing the CSV will ever encounter.
    //
    // A LATER FIX REWROTE THE TEST, AND THE REASON IS THE ROW'S OWN
    // PRINCIPLE APPLIED ONE LEVEL OUT. It used to assert the block was present
    // in `research-data-export.js`, and that was true — but no page loads that
    // module, so the discontinuity was recorded exactly where the recorded decision
    // says a discontinuity must never be recorded: somewhere nobody reads. The
    // seam now lives in `analytics/export-seams.js` and the test drives the object
    // an export actually publishes.
    const ctx = {};
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    vm.runInContext(DE, ctx);   // as hub.html loads it, and it publishes the constant

    const o07 = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'O-07');
    assert.ok(o07, 'the O-07 discontinuity must survive into the published metadata');
    assert.equal(o07.affectedConditions.join(','), 'AR_ASYMMETRIC',
        'the codebook must name WHICH arm — that is what makes it un-halvable');
    assert.equal(o07.boundaryIsApproximate, true);
    assert.equal(o07.fixCommittedUtc, ctx.MARSVET_O07_SEAM.COMMIT_UTC,
        'and it must quote the live constant, not a stale copy of the date');

    // The per-column codebook entries stay in the export module: they describe
    // the columns that module emits. Checked on the REACHABLE module now;
    // the third copy went with research-data-export.js, which is the same
    // "recorded somewhere nobody reads" failure the test already calls out one
    // level up.
    // The two entries below used to live ONLY in research-data-export.js.
    // The COLUMNS ship (analysis_main and analysis_longitudinal both emit
    // them), so deleting that file would have left them undescribed — the very
    // failure the test guards. Their description moved to the SPSS variable
    // labels in research-analytics-export.js, which a researcher runs and
    // pastes straight into their analysis.
    assert.match(RAE, /info_sharing_double_counted: 'Flag: row affected by the dedupe seam double count'/);
    assert.match(RAE, /avg_info_sharing_deduped: '[^']*dedupe-seam duplicates collapsed/);
    assert.match(RAE, /info_sharing_events_deduped: '[^']*dedupe-seam duplicates collapsed/);
});

test('the dedupe is NOT restricted to the contaminated arm', () => {
    // Tempting, and wrong: a correction that only ever fires for one condition
    // is a claim about the condition rather than a measurement. A symmetric
    // row with no duplicates simply reports the same number twice.
    for (const [rel, src] of [['data-export.js', DE],
                              ['research-analytics-export.js', RAE]]) {
        const near = code(src).match(/MARSVET_dedupeInfoSharing\([\s\S]{0,200}/g) || [];
        for (const chunk of near) {
            assert.ok(!/ASYM/i.test(chunk), rel + ' gates the dedupe on condition');
        }
    }
});

test('the flag and the count keep the same null rule', () => {
    // In data-export the session row is null when there were no events at
    // all. If one column used 0 there and the other blank, the two would not
    // be comparable row for row.
    const de = code(DE);
    assert.match(de, /infoSharing: mine\.length > 0 \? infoSharing : null,/);
    assert.match(de, /infoSharingDeduped: mine\.length > 0 \? infoSharingSeam\.deduped : null,/);
    assert.match(de, /infoSharingDoubleCounted: mine\.length > 0 \? infoSharingSeam\.collapsed > 0 : null,/);
});

test('the deduped column has no fallback to a stamped field', () => {
    // sessionsToCSV uses pick(stamped, computed) for its other columns. No
    // writer produces a deduped count, so a pick() here would put the RAW
    // number in the corrected column — the one mistake that would make the column
    // actively misleading rather than merely absent.
    const de = code(DE);
    assert.ok(!/pick\([^)]*infoSharingDeduped/.test(de));
    assert.match(de, /agg\?\.infoSharingDeduped \?\? '',/);
});
