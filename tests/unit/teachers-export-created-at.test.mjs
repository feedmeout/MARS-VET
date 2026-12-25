/**
 * The teachers table gives a registration date as a date.
 *
 * The registration stores createdAt as a server time, so the teachers CSV
 * printed "Timestamp(seconds=1798147270, nanoseconds=924000000)" in that
 * column and the JSON an object of seconds, where every other time in the
 * export is ISO text. A date that is already text (the teams' own writer)
 * stays as it is, and a missing one stays empty.
 *
 * BEHAVIOURAL: the real analytics/research-analytics-export.js runs in a vm
 * realm over documents as the pages write them.
 *
 * Fails against the unmodified tree: 2 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

/** A Firestore Timestamp as the SDK hands it back. */
const stamp = (iso) => ({
    seconds: Date.parse(iso) / 1000,
    nanoseconds: 0,
    toDate: () => new Date(iso),
    toString() { return `Timestamp(seconds=${this.seconds}, nanoseconds=0)`; },
});

function exporter(collections) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(read('ar-app/analytics/research-analytics-export.js'), ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = {
        collection: (name) => ({
            get: async () => {
                const docs = (collections[name] || []).map((d) => ({ id: d.id, data: () => d.data }));
                return { empty: !docs.length, docs, forEach: (f) => docs.forEach(f) };
            },
            where: () => ({ get: async () => ({ empty: true, docs: [], forEach() {} }) }),
        }),
    };
    return ex;
}

const TEACHERS = { teachers: [
    { id: 't1', data: { activated: true, createdAt: stamp('2026-09-14T08:30:00.000Z') } },
    { id: 't2', data: { activated: false } },
] };

test('the teachers CSV holds the date of a registration, not the storage object', async () => {
    const csv = await exporter(TEACHERS).exportTeachers({ format: 'csv' });
    assert.ok(!csv.includes('Timestamp('), csv);
    const [header, first, second] = csv.replace(/^\uFEFF/, '').trim().split('\n').map((l) => l.trim().split(','));
    const at = header.indexOf('createdAt');
    assert.equal(first[at], '2026-09-14T08:30:00.000Z');
    assert.equal(second[at], '', 'no date stays empty');
});

test('the JSON holds the same text', async () => {
    const rows = JSON.parse(await exporter(TEACHERS).exportTeachers({ format: 'json' }));
    assert.deepEqual(rows.map((r) => r.createdAt), ['2026-09-14T08:30:00.000Z', null]);
});

test('a team\'s date, stored as text, is left as it is', async () => {
    const ex = exporter({ teams: [{ id: 'T001', data: { name: 'Alpha', createdAt: '2026-10-01T07:00:00.000Z' } }] });
    const [row] = JSON.parse(await ex.exportTeams({ format: 'json' }));
    assert.equal(row.createdAt, '2026-10-01T07:00:00.000Z');
});
