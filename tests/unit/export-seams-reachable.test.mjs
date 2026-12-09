/**
 * The export seams reached no analyst.
 *
 * An earlier decision settled the principle: *a discontinuity recorded only in a repo
 * markdown file is a discontinuity nobody analysing the CSV will ever see.* So
 * seams ship in the export metadata, beside the data they describe.
 *
 * **The implementation broke that principle one level out.** The blocks were
 * written into `analytics/research-data-export.js`, and no page loads that file:
 *
 *     hub.html, analytics/teacher-dashboard.html  ->  analytics/data-export.js
 *     (nobody)                                    ->  analytics/research-data-export.js
 *     (nobody)                                    ->  analytics/research-analytics-export.js
 *
 * The third row is stale (teacher-dashboard.html had loaded that module
 * long before the fix) and, more to the point, load order was never the whole test.
 * research-analytics-export.js loaded on the page and still had no
 * marsvetExportSeams() and no metadata in either output format, so analysis_main
 * and analysis_longitudinal — the flagship files — shipped with no gaps and no
 * discontinuities, which by the rule above reads as "there are none".
 *
 * So the discontinuity and the Do-Not-Track gap were recorded in a
 * file nobody reads — the exact failure that principle exists to prevent,
 * moved up a level. Found while placing the paper-id namespace seam.
 *
 * WHY A SHARED FILE rather than moving the blocks. Moving fixes the instance; a
 * shared home fixes the class. `js/erasure-filter.js` exists for the same reason
 * and its tests assert the predicate is written exactly once.
 *
 * THE PAGE SET IS DERIVED, NOT LISTED. A stale list is precisely what went wrong
 * here, so the test below reads the pages and asks which of them load an export
 * module — rather than trusting anyone's note about which pages those are. A
 * first pass at the page set got it wrong twice: `grep -l research-analytics-export`
 * matched a COMMENT in paper-survey.html, and `analytics/teacher-dashboard.html`
 * loads the export module too and was missed.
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
const AR = resolve(repo, 'ar-app');
const SEAMS = read('ar-app/analytics/export-seams.js');
const DATA_EXPORT = read('ar-app/analytics/data-export.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Load the seam module in a bare realm.
 *
 * `o07` is FABRICATED here, and the first version of the suite did only that —
 * which hid the bug completely. `MARSVET_O07_SEAM` is a top-level `const` in a
 * classic script and is therefore NOT a property of `window`, so in the browser
 * the window read resolved to `undefined` and the codebook shipped "timestamps within
 * unknownms". The fixture supplied the global the writer never produced, and
 * every assertion passed. `loadForReal` below is the one that matters; `loadSeams`
 * stays only for the two edge cases that cannot be reached with real files.
 */
function loadSeams({ o07 = { COMMIT_UTC: '2026-07-25T16:04:59Z', DEDUPE_WINDOW_MS: 2000 } } = {}) {
    const ctx = {};
    ctx.window = ctx;
    if (o07) ctx.MARSVET_O07_SEAM = o07;
    vm.createContext(ctx);
    vm.runInContext(SEAMS, ctx);
    return ctx;
}

/**
 * Load the seam module and a real export module into one realm, in the order a
 * page loads them, with NOTHING fabricated. What an analyst receives is what
 * the loader produces.
 */
function loadForReal(exportModule = 'ar-app/analytics/data-export.js') {
    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        navigator: { userAgent: 'test', onLine: true },
        setTimeout, clearTimeout, setInterval, clearInterval, fetch: () => Promise.resolve(),
        Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL() {} },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SEAMS, ctx);
    vm.runInContext(read(exportModule), ctx);
    return ctx;
}

/** Every .html under ar-app/, as [relative path, source]. */
function pages() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (name.endsWith('.html')) out.push([full.replace(repo + '/', ''), readFileSync(full, 'utf8')]);
        }
    };
    walk(AR);
    return out;
}

/**
 * Where a real `<script src>` tag for `file` sits, or -1.
 *
 * The INDEX OF THE TAG, never of the bare filename: teacher-dashboard.html
 * names `data-export.js` in a comment 30 lines above the tag, and an
 * `indexOf(file)` ordering check therefore failed against correctly-ordered
 * markup. Same lesson as every other proximity assertion in the suite.
 */
const tagAt = (src, file) =>
    src.search(new RegExp(`<script src="[^"]*${file.replace(/\./g, '\\.')}"`));
const loads = (src, file) => tagAt(src, file) !== -1;

// ---------------------------------------------------------------------------
// The seams reach the export a page actually produces.
// ---------------------------------------------------------------------------

test('every page that loads an export module loads the seams first', () => {
    // Derived from the pages, not from a list. The ordering matters less than
    // the presence (the accessor is called at export time), but a page that
    // loads neither is a page whose export publishes no seams at all.
    const offenders = [];
    for (const [rel, src] of pages()) {
        const exporter = ['data-export.js', 'research-analytics-export.js']
            .find((f) => loads(src, f));
        if (!exporter) continue;
        if (!loads(src, 'export-seams.js')) { offenders.push(`${rel} (loads ${exporter})`); continue; }
        assert.ok(tagAt(src, 'export-seams.js') < tagAt(src, exporter),
            `${rel}: the seams must be loaded before ${exporter}`);
    }
    assert.deepEqual(offenders, [],
        `these pages export without publishing the seams:\n  ${offenders.join('\n  ')}`);
});

test('the shipping export attaches the seams to every metadata block', () => {
    const body = code(DATA_EXPORT);
    const attached = (body.match(/\.\.\.marsvetExportSeams\(\)/g) || []).length;
    assert.equal(attached, 3,
        `expected the seams on every export metadata block, found ${attached}`);
    // Counted, not "at least": a metadata block that stopped spreading them
    // would leave one export silently seamless while the other two pass.
    const blocks = (body.match(/^\s*const metadata = \{/gm) || []).length;
    assert.ok(blocks <= attached,
        `${blocks} metadata blocks but only ${attached} carry the seams`);
    // And no block still carries a privately-defined seam.
    assert.ok(!/const MARSVET_PAPER_ID_SEAM = \{/.test(body),
        'a seam defined inside an export module is a seam that can be stranded again');
});

// ---------------------------------------------------------------------------
// What the seams say.
// ---------------------------------------------------------------------------

test('every seam is published, including the two that were stranded', () => {
    const s = loadForReal().MARSVET_exportSeams();
    // `.join()`, not deepEqual: the arrays are built in the VM realm, and
    // deepStrictEqual compares prototypes across realms.
    // The fix added the AR-only-process gap, and it is the largest one in the
    // study: the process measures come from a different instrument in each
    // medium (app telemetry for AR, self-reported micro-surveys for paper) and
    // each set is NULL for the other arm. The design had meant to close that
    // with a human observer coding the paper lessons; there is none, so the
    // gap is permanent and disclosure is the whole remedy.
    // Without it a paper row's empty turn_balance reads as a zero — "the team
    // never took turns" — which is a finding, not an absence.
    assert.equal(s.knownGaps.map((g) => g.id).join(','), 'R16-AR-ONLY-PROCESS,C1-DNT');
    // The fix added the PAPER_SYMMETRIC print-kit seam: the kit was the asymmetric
    // one for every paper class, so rows labelled mechanism=SYMMETRIC describe
    // a manipulation that did not happen. Undetectable from the data — the app
    // is not open in the paper arm — so disclosure is the whole remedy, which
    // is exactly what the discontinuities list is for.
    // CLASS-INFO-SHARED: a class with no research condition may be set to
    // Shared information, so shared content and an AR_ASYM hotspot tag can
    // now co-occur for not_assigned rows; the visibility field tells them apart.
    // INTERDEP-SHARE-BUTTON: the interdependence score's sharing component
    // follows the share button now, not the arm, which rescored not_assigned
    // role-divided rows and AR_ASYMMETRIC training-scenario rows.
    // CAMERA-AR-ON: the camera AR mode switched on, so AR rows before and after
    // it were collected in different views; ar_overlay_activated's view says which.
    // LIVELY-WEEK0: the training scenario's two stations come alive in the
    // camera view for students too; ar_overlay_activated's lively says where.
    // DEPTH-WEEK0: the same two stations are drawn as a 3D room in the camera
    // view; ar_overlay_activated's depth says where.
    // DEPTH-ALL: every station is drawn as a 3D room in the camera view (after
    // the two Week 0 stations of DEPTH-WEEK0); ar_overlay_activated's depth says where.
    // CAMERA-HOLD: once found, the card stays on the screen when the camera
    // loses it; ar_overlay_activated's hold says where.
    // LIVELY-ALL: every station's lively clues open to students (after the
    // two Week 0 stations of LIVELY-WEEK0); ar_overlay_activated's lively says where.
    // BRIEF-V3: the station page before the scene was redrawn;
    // station_content_delivered's brief says where.
    // CAMERA-AR-CHOICE: a student can turn the camera on or off in the AR
    // view (owner's request of 7 December 2026); ar_camera_choice marks each
    // press and ar_overlay_activated's view says which view each station ran in.
    // AR-VIEW-TIDY: the AR view lost its Next (the station page moves between
    // stations) and the guide's lines arrive folded (the same day);
    // guide_line_opened marks each line opened.
    // READING-LOAD: the reading at a station was cut (the same day): the
    // scene printed once, the writing prompt gone, one layer at a time in the
    // AR view, one line per character, the Decide card's suggestions as
    // badges; station_content_delivered's reading says where.
    // RECORDER-SEAT: the Recorder's seat passes to a teammate by itself when
    // the Recorder is away (the same day); recorder_seat_handover marks each.
    // SAID-ONCE, DECIDE-PAGE, REPORT-UNTIMED: the owner's second round the
    // same day. What the pages said twice is said once, Decide is a page of
    // its own with no countdown, and the report has no clock;
    // station_content_delivered's reading "cut2" dates all three.
    // GENERIC-JOBS-GONE, AR-VOCAB-GONE: the third round (8 December 2026).
    // No role's job repeats its card (every arm, the printed kit too), and
    // the AR view has no Vocabulary panel; reading "cut3" dates both in the
    // AR arms.
    // ONE-LAYER, JUSTIFIED-TEXT: the fourth round, the same day. One thing
    // at a time under the AR scene and nothing over it, and running text
    // fully justified; reading "cut4".
    // PAPER-KIT-LOUPE: the printed slips ask the AR loupe's judgement instead
    // of printing each clue's expected finding; the teacher's print date is
    // the boundary, as for R14-PAPER-SYM-KIT.
    // PRESCENE-TEXT-V2: the station texts of the fifteen built-in scenarios
    // cut to the owner's limits (9 December 2026); station rows carry text 2.
    assert.equal(s.knownDiscontinuities.map((d) => d.id).sort().join(','),
        '33b-paper-id-namespace,AR-VIEW-TIDY,AR-VOCAB-GONE,BRIEF-V3,CAMERA-AR-CHOICE,CAMERA-AR-ON,CAMERA-HOLD,CLASS-INFO-SHARED,DECIDE-PAGE,DEPTH-ALL,DEPTH-WEEK0,GENERIC-JOBS-GONE,INTERDEP-SHARE-BUTTON,JUSTIFIED-TEXT,LIVELY-ALL,LIVELY-WEEK0,O-07,ONE-LAYER,PAPER-KIT-LOUPE,PRESCENE-TEXT-V2,R14-PAPER-SYM-KIT,READING-LOAD,RECORDER-SEAT,REPORT-UNTIMED,SAID-ONCE');
});

test('a REAL load publishes the live O-07 constants, not "unknown"', () => {
    // THE TEST THAT WOULD HAVE CAUGHT THE "unknownms" BUG. The block quotes
    // MARSVET_O07_SEAM, which is a top-level `const` in the export module — and
    // a top-level const in a classic script is NOT a property of `window`. With
    // the seam module loaded exactly as a page loads it, and nothing supplied by
    // the fixture, the first version of the change published:
    //
    //     detection: "same role + same location_index, timestamps within unknownms"
    //
    // into the codebook of a live export. The export module now assigns the
    // constant to `window` explicitly.
    for (const mod of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const o07 = loadForReal(mod).MARSVET_exportSeams()
            .knownDiscontinuities.find((d) => d.id === 'O-07');
        assert.equal(o07.fixCommittedUtc, '2026-07-25T16:04:59Z', `${mod}: stale or unread`);
        assert.match(o07.detection, /within 2000ms/, `${mod}: the window is not the live one`);
        assert.ok(!/unknown/.test(JSON.stringify(o07)), `${mod}: published an unread constant`);
    }
});

test('and it quotes the window the export ACTUALLY dedupes with', () => {
    // Not a second copy of the number. Change the constant and the codebook
    // follows it; that is the whole reason the read is lazy rather than a
    // literal in the seam module.
    const ctx = loadForReal();
    const o07 = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'O-07');
    assert.match(o07.detection, new RegExp(`within ${ctx.MARSVET_O07_SEAM.DEDUPE_WINDOW_MS}ms`));
    assert.equal(o07.fixCommittedUtc, ctx.MARSVET_O07_SEAM.COMMIT_UTC);
});

test('the three copies of the O-07 constant still agree', () => {
    // Three export modules each own a copy, because the dedupe is runtime code
    // that must not stop working when a documentation file fails to load. Each
    // publishes onto the same global. Divergence would mean the codebook quotes
    // one window while the CSV was collapsed with another — the finding, in
    // the metadata rather than the metric.
    const seen = new Set();
    for (const mod of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const c = loadForReal(mod).MARSVET_O07_SEAM;
        seen.add(`${c.COMMIT_UTC}|${c.DEDUPE_WINDOW_MS}`);
    }
    assert.equal(seen.size, 1, `the copies disagree: ${[...seen].join('  vs  ')}`);
});

test('the lazy read is lazy — load order of the two files cannot matter', () => {
    const ctx = loadSeams({ o07: { COMMIT_UTC: '2026-01-01T00:00:00Z', DEDUPE_WINDOW_MS: 1234 } });
    const o07 = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'O-07');
    assert.equal(o07.fixCommittedUtc, '2026-01-01T00:00:00Z');
    assert.match(o07.detection, /1234ms/);
});

test('a missing O-07 constant says "unknown" rather than publishing undefined', () => {
    const ctx = loadSeams({ o07: null });
    const o07 = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'O-07');
    assert.equal(o07.fixCommittedUtc, 'unknown');
    assert.ok(!/undefined/.test(JSON.stringify(o07)),
        'a published seam must never contain the word undefined');
});

// ---------------------------------------------------------------------------
// Absence is announced, never silent.
// ---------------------------------------------------------------------------

test('if the seam module never loads, the export SAYS so', () => {
    // An absent `knownDiscontinuities` key reads as "there are none", which is
    // a confident claim of continuity — worse than the bug the row fixes.
    //
    // The marker CANNOT live in the seam module: the case it covers is that
    // module not having loaded. So it is the export module's fallback, and the test
    // loads the export module ALONE, exactly as a page with a broken script tag
    // would. The first version of the test reached for the marker inside the
    // seam module and could never have found it there.
    for (const mod of ['ar-app/analytics/data-export.js']) {
        const ctx = {
            console: { warn() {}, error() {}, log() {} },
            document: { addEventListener() {}, querySelector: () => null, createElement: () => ({ style: {} }) },
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
            navigator: { userAgent: 'test', onLine: true },
            setTimeout, clearTimeout, setInterval, clearInterval, fetch: () => Promise.resolve(),
            Blob: class {}, URL: { createObjectURL: () => '', revokeObjectURL() {} },
        };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext(read(mod), ctx);        // the seam module is NOT loaded
        assert.equal(typeof ctx.MARSVET_exportSeams, 'undefined',
            `${mod}: the seam module must genuinely be absent for this test to mean anything`);

        const s = vm.runInContext('marsvetExportSeams()', ctx);
        assert.equal(s.knownGaps[0].id, 'SEAMS-UNAVAILABLE', mod);
        assert.equal(s.knownDiscontinuities[0].id, 'SEAMS-UNAVAILABLE', mod);
        assert.match(s.knownGaps[0].summary, /Do not read their absence as continuity/);
    }
});

test('no export module falls back to a silent {}', () => {
    // The shape that started the finding: `...(window.X ? window.X() : {})` publishes
    // an export with no knownDiscontinuities key at all, which is exactly the
    // confident claim of continuity the marker exists to refuse.
    // The fix added the third module. It is the ONLY producer of analysis_main and
    // analysis_longitudinal — the flagship files — and it had no accessor at
    // all, so those two shipped with no gaps and no discontinuities. The page
    // loaded export-seams.js, which is what the reachability test above checks;
    // loading it is not the same as attaching it.
    for (const rel of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const body = code(read(rel));
        assert.ok(!/MARSVET_exportSeams\(\)\s*:\s*\{\s*\}/.test(body),
            `${rel}: an empty-object fallback publishes silence as continuity`);
        assert.match(body, /function marsvetExportSeams\(\)/,
            `${rel}: spreads the seams but has no announcing fallback`);
    }
});

test('the analysis datasets actually carry the seams to the analyst', () => {
    // The module is IIFE-wrapped (deliberately — data-export.js declares the
    // same top-level const), so the accessor is not a global and the VM loop
    // above cannot reach it. Pin the seam-bearing method and its wiring
    // instead, which is the part that decides whether an analyst ever sees it.
    const body = code(read('ar-app/analytics/research-analytics-export.js'));
    assert.match(body, /exportSeams\(\) \{/, 'a seam-bearing entry point exists');
    assert.match(body, /appliesTo: \['analysis_main', 'analysis_longitudinal'\]/);
    assert.match(body, /\.\.\.marsvetExportSeams\(\),/);
    // NOT folded into formatExport: that is the shared serialiser for ~15
    // tables and two suites parse its current array shape directly.
    const fe = body.indexOf('formatExport(tableName, records, format)');
    assert.ok(fe > 0);
    assert.match(body.slice(fe, fe + 200), /return JSON\.stringify\(records, null, 2\);/);
});

test('the dashboard downloads the seam companion beside the datasets', () => {
    // Loading the seam module on the page was never the test — nothing called
    // the accessor, so the seams reached the page and not the analyst.
    const dash = read('ar-app/analytics/teacher-dashboard.html');
    const at = dash.indexOf('async function exportAnalysisDataset(format)');
    assert.ok(at > 0);
    const fn = dash.slice(at, at + 2600);
    assert.match(fn, /ex\.exportSeams\(\), `analysis_seams_\$\{dateStr\}\.json`, 'application\/json'/);
    // Both formats — the JSON path was as bare as the CSV one — and after the
    // empty-study guard, so an empty study still short-circuits.
    const guard = fn.indexOf("indexOf('No analysis_main')");
    assert.ok(guard > 0 && fn.indexOf('exportSeams') > guard);
});

test('the seams are written down in exactly one place', () => {
    // The whole point of a shared home: a block written into an export module
    // can be stranded in one nobody loads, which is how the row happened.
    // Keyed on the seam IDS, not on the array literal's punctuation: the point
    // is that a given seam is written down once, and a reformat must not be
    // able to slip a second copy past the check.
    const IDS = ['C1-DNT', 'O-07', '33b-paper-id-namespace'];
    const offenders = [];
    for (const rel of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const body = code(read(rel));
        for (const id of IDS) {
            if (new RegExp(`id:\\s*'${id}'`).test(body)) offenders.push(`${rel} defines ${id}`);
        }
    }
    assert.deepEqual(offenders, [],
        `a seam is defined inside an export module again:\n  ${offenders.join('\n  ')}`);
    // And each is defined exactly once in the module that owns them.
    const seamBody = code(SEAMS);
    for (const id of IDS) {
        const n = (seamBody.match(new RegExp(`id:\\s*'${id}'`, 'g')) || []).length;
        assert.equal(n, 1, `${id} is written down ${n} times in export-seams.js`);
    }
});
