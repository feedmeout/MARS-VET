/**
 * Exports never excluded docs mid-erasure.
 *
 * The right-to-erasure processor MARKs matching docs with
 * `_erasurePending: true` and PURGEs them after a 7-day grace window. Between
 * those two phases the docs are still in Firestore, and every export helper
 * issued a bare collection query — so an export taken during the window
 * shipped the rows of a participant who had already withdrawn consent.
 *
 * The trap the suite guards is the obvious fix. A Firestore
 *
 *     where('_erasurePending', '!=', true)
 *
 * query matches only docs where the field EXISTS and differs. Normal docs
 * never carry the field, so that query returns nothing — an empty export that
 * looks like "no data" rather than an error. The filter must run post-fetch,
 * and the three-way fixture below (tagged / explicitly false / field absent)
 * is what distinguishes a correct filter from that one.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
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

// The three states a doc can be in. `absent` is the ordinary case and the one
// a `!=` query would wrongly drop.
const makeSnapshotDoc = (id, fields) => ({
    id,
    get: (k) => fields[k],
    data: () => fields,
});
const DOCS = [
    makeSnapshotDoc('tagged', { _erasurePending: true, participantId: 'P-erasing' }),
    makeSnapshotDoc('explicit-false', { _erasurePending: false, participantId: 'P-two' }),
    makeSnapshotDoc('absent', { participantId: 'P-three' }),
];

test('the filter drops only the tagged doc', () => {
    const kept = loadFilter().keep(DOCS);
    const ids = kept.map((d) => d.id);
    assert.deepEqual(ids, ['explicit-false', 'absent'],
        'a doc with the field absent or false is a normal doc and must be exported');
});

test('docs with no _erasurePending field survive — the != trap', () => {
    // If the test ever fails, someone has replaced the post-fetch filter with a
    // Firestore != query and every export is now empty.
    const filter = loadFilter();
    assert.equal(filter.isErasing(makeSnapshotDoc('x', {})), false);
    assert.equal(filter.isErasing(makeSnapshotDoc('x', { _erasurePending: false })), false);
    assert.equal(filter.isErasing(makeSnapshotDoc('x', { _erasurePending: null })), false);
    assert.equal(filter.isErasing(makeSnapshotDoc('x', { _erasurePending: true })), true);
    // Only a strict true counts — a truthy string must not erase a live doc.
    assert.equal(filter.isErasing(makeSnapshotDoc('x', { _erasurePending: 'yes' })), false);
});

test('the filter works on plain objects as well as snapshots', () => {
    // Some callers filter after mapping; both shapes must behave the same.
    const filter = loadFilter();
    assert.equal(filter.isErasing({ _erasurePending: true }), true);
    assert.equal(filter.isErasing({ participantId: 'P-1' }), false);
    assert.equal(filter.keep([{ _erasurePending: true }, { a: 1 }]).length, 1);
    assert.equal(filter.keep(null).length, 0, 'a non-array must not throw');
});

test('the reachable export path filters events, sessions and interventions', async () => {
    // data-export.js is the module actually loaded by hub.html and
    // teacher-dashboard.html, so its export is the path a teacher can trigger today.
    const src = read('ar-app/analytics/data-export.js');
    for (const table of ['events', 'sessions', 'interventions']) {
        const re = new RegExp(`let ${table} = window\\.MarsErasure\\.keep\\(snapshot\\.docs\\)`);
        assert.match(src, re, `${table} must be filtered before mapping`);
    }
    assert.ok(!/snapshot\.docs\.map/.test(src),
        'no read in data-export.js may map snapshot.docs directly');
});

test('no export helper reads snapshot.docs unfiltered', () => {
    for (const rel of ['ar-app/analytics/data-export.js',
                       'ar-app/analytics/research-analytics-export.js']) {
        const src = read(rel);
        assert.ok(!/(?<!MarsErasure\.keep\()snapshot\.docs\.(map|forEach)/.test(src),
            `${rel} still reads snapshot.docs without the filter`);
        assert.ok(!/snap\.docs\.(map|forEach)/.test(src),
            `${rel} still reads snap.docs without the filter`);
    }
});

test('the predicate is written in exactly one place', () => {
    // Two modules need it and neither can import the other, so the risk is a
    // second copy drifting. Count real implementations, not calls.
    const files = [];
    const walk = (dir) => {
        for (const entry of readdirSync(resolve(repo, dir), { withFileTypes: true })) {
            if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
            const rel = join(dir, entry.name);
            if (entry.isDirectory()) walk(rel);
            else if (/\.(js|mjs|html)$/.test(entry.name)) files.push(rel.replace(/\\/g, '/'));
        }
    };
    walk('ar-app');
    // Any file that names the field at all is either the implementation or a
    // second copy of it — call sites go through MarsErasure and never mention
    // it. That also catches the dangerous variant: a where('_erasurePending',
    // '!=', true) query added somewhere would name the field and fail here.
    const implementations = files.filter((f) => read(f).includes('_erasurePending'));
    assert.deepEqual(implementations, ['ar-app/analytics/erasure-filter.js'],
        `the predicate must live in one file only, found: ${implementations.join(', ')}`);
});

test('both pages that export load the shared filter first', () => {
    // A missing script tag would make window.MarsErasure undefined and throw
    // inside the export rather than silently skipping the filter — but the
    // ordering is what makes that impossible in the first place.
    const pages = [
        ['ar-app/hub.html', 'analytics/erasure-filter.js', 'analytics/data-export.js'],
        ['ar-app/analytics/teacher-dashboard.html', 'erasure-filter.js', 'data-export.js'],
    ];
    for (const [page, filterSrc, exportSrc] of pages) {
        const src = read(page);
        const filterAt = src.indexOf(`<script src="${filterSrc}"></script>`);
        const exportAt = src.indexOf(`<script src="${exportSrc}"></script>`);
        assert.ok(filterAt !== -1, `${page} must load ${filterSrc}`);
        assert.ok(exportAt !== -1, `${page} must load ${exportSrc}`);
        assert.ok(filterAt < exportAt,
            `${page} must load the filter BEFORE the export module`);
    }
});
