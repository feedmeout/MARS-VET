/**
 * The erasure filter must reach the DOWNSTREAM consumers, not just
 * exports.
 *
 * The fix built the shared predicate and wired the export modules. But during the
 * 7-day grace window a learner who has asked to be erased still appeared in
 * the live teacher dashboard, the grading view and the leaderboard — every one
 * of those issued a bare collection query.
 *
 * Unlike the export modules (research-analytics-export.js and
 * research-data-export.js are dead code — no page loads them), all of the
 * following consumers ARE loaded:
 *
 *   teacher-dashboard/dashboard.js  -> teacher-dashboard/index.html
 *   js/leaderboard-system.js        -> student-progress.html, hub.html,
 *                                      analytics/teacher-dashboard.html
 *   hub.html                        -> its own inline export + grading reads
 *
 * hub.html's inline exportDataCSV is in fact the REACHABLE research export —
 * the one a teacher can actually click.
 *
 * Coverage here is structural (the reads route through the helper, and every
 * page loads it first). The predicate's behaviour — including the `!=` footgun
 * and the absent-field case — is tested against the real module in
 * export-erasure-filter.test.mjs.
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

function loadFilter() {
    const ctx = { window: {}, module: undefined, console };
    vm.createContext(ctx);
    vm.runInContext(`${read('ar-app/analytics/erasure-filter.js')}\nthis.__f = window.MarsErasure;`, ctx);
    return ctx.__f;
}

test('the live dashboard listeners skip docs mid-erasure', () => {
    // All three are onSnapshot + docChanges(), so the guard is per-change on
    // change.doc rather than a filter over snapshot.docs.
    const src = read('ar-app/teacher-dashboard/dashboard.js');
    const guards = src.match(/window\.MarsErasure\.isErasing\(change\.doc\)/g) || [];
    assert.equal(guards.length, 3,
        `expected the sessions, events and teams listeners to guard, found ${guards.length}`);
    // Every docChanges loop must carry one.
    const loops = src.match(/docChanges\(\)\.forEach\(change => \{/g) || [];
    assert.equal(loops.length, guards.length,
        'every docChanges loop must guard against erasing docs');
});

test('a change.doc snapshot is understood by the predicate', () => {
    // docChanges() hands back DocumentSnapshots, which expose .get() — the
    // same shape the filter already handles for snapshot.docs.
    const filter = loadFilter();
    const change = { type: 'added', doc: { id: 'x', get: (k) => ({ _erasurePending: true }[k]) } };
    assert.equal(filter.isErasing(change.doc), true);
    const normal = { type: 'added', doc: { id: 'y', get: () => undefined } };
    assert.equal(filter.isErasing(normal.doc), false);
});

test('the leaderboard reads are filtered', () => {
    const src = read('ar-app/js/leaderboard-system.js');
    assert.match(src, /window\.MarsErasure\.keep\(snap\.docs\)\s*\n?\s*\.map\(doc => doc\.data\(\)/,
        'the classLeaderboards read must be filtered');
    assert.match(src, /for \(const doc of window\.MarsErasure\.keep\(snap\.docs\)\)/,
        'the teamDrafts read must be filtered');
});

test('hub.html filters its export and grading reads', () => {
    // hub.html's inline exportDataCSV is the export a teacher can actually
    // trigger; the grading view reads sessions and events, both of which the
    // erasure cascade tags.
    const src = read('ar-app/hub.html');
    for (const snap of ['sessionsSnap', 'eventsSnap', 'qSnap', 'pmSnap', 'ppSnap']) {
        assert.ok(src.includes(`window.MarsErasure.keep(${snap}.docs)`),
            `${snap} must be filtered before mapping`);
        assert.ok(!new RegExp(`(?<!keep\\()${snap}\\.docs\\.map`).test(src),
            `${snap}.docs is still mapped unfiltered somewhere`);
    }
    assert.ok(src.includes('window.MarsErasure.keep(snap.docs).forEach(d => {'),
        'the grading sessions read must be filtered');
    assert.ok(src.includes('window.MarsErasure.keep(snap.docs).forEach(doc => {'),
        'the grading events read must be filtered');
});

test('every page loading a filtered consumer loads the filter first', () => {
    // A missing or late tag would leave window.MarsErasure undefined at call
    // time and throw inside the dashboard, so ordering is the guard.
    const pages = [
        ['ar-app/hub.html', 'analytics/erasure-filter.js',
         ['js/leaderboard-system.js', 'analytics/data-export.js', 'teacher-dashboard/attention-queue.js']],
        ['ar-app/teacher-dashboard/index.html', '../analytics/erasure-filter.js',
         ['dashboard.js', 'attention-queue.js']],
        ['ar-app/student-progress.html', 'analytics/erasure-filter.js',
         ['js/leaderboard-system.js']],
        ['ar-app/analytics/teacher-dashboard.html', 'erasure-filter.js',
         ['../js/leaderboard-system.js', 'data-export.js']],
    ];
    for (const [page, filterSrc, consumers] of pages) {
        const src = read(page);
        const filterAt = src.indexOf(`<script src="${filterSrc}"></script>`);
        assert.ok(filterAt !== -1, `${page} must load ${filterSrc}`);
        for (const consumer of consumers) {
            const at = src.indexOf(`<script src="${consumer}"`);
            assert.ok(at !== -1, `${page} must load ${consumer}`);
            assert.ok(filterAt < at,
                `${page} must load the filter before ${consumer}`);
        }
    }
});

test('the predicate still lives in exactly one file', () => {
    // Re-asserted here because the fix touches four more files: the risk is
    // someone inlining `d._erasurePending !== true` at a new call site
    // instead of calling the helper.
    const src = read('ar-app/analytics/erasure-filter.js');
    assert.ok(src.includes('_erasurePending'), 'the helper must name the field');
    for (const rel of ['ar-app/hub.html', 'ar-app/teacher-dashboard/dashboard.js',
                       'ar-app/teacher-dashboard/attention-queue.js',
                       'ar-app/js/leaderboard-system.js', 'ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        assert.ok(!read(rel).includes('_erasurePending'),
            `${rel} must go through MarsErasure, not name the field itself`);
    }
});
