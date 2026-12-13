/**
 * The schools export never substitutes invented schools for missing data.
 *
 * getSchools() returns [] when there is no Firestore handle and when the read fails, as getTeachers and getClasses do, and
 * formatExport renders that as the honest "No schools data". A mock table of `school_1 'VET School A'` and
 * `school_2 'VET School B'` would be a structurally valid export of institutions that do not exist; the module's stance is that
 * fabricated rows never reach an export (it strips the Demo button's sessions for the same reason).
 *
 * The school level is built from the SCH# each teacher's doc carries (a School field on the teacher profile; only the SCH#
 * pseudonym leaves the platform), and the last case pins that stamp-built table.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');

function loadExporter(db = null) {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return ex;
}

test('no database means no schools, not two invented ones', async () => {
    const csv = await loadExporter(null).exportSchools({});
    assert.equal(csv, 'No schools data');
    assert.ok(!/VET School/.test(csv));
    const json = await loadExporter(null).exportSchools({ format: 'json' });
    assert.deepEqual(JSON.parse(json), []);
});

test('a denied read means no schools, not two invented ones', async () => {
    const denied = { collection: () => ({ get: async () => { throw new Error('Missing or insufficient permissions.'); } }) };
    const csv = await loadExporter(denied).exportSchools({});
    assert.equal(csv, 'No schools data');
});

test('the mock rows are gone from the module, not merely unreachable', () => {
    assert.ok(!/getMockSchools/.test(RAE), 'getMockSchools must be deleted');
    assert.ok(!/VET School [AB]/.test(RAE), 'and the invented names with it');
});

test('a real read still comes through — the schools the teachers set, as SCH# only', async () => {
    const teachers = [
        { id: 'uid-A', data: { school: '1st EPAL Athens', pseudonymousSchoolId: 'SCH2' } },
        { id: 'uid-B', data: { school: '1o EPAL Athinon', pseudonymousSchoolId: 'SCH2' } },
        { id: 'uid-C', data: { school: 'Real School', pseudonymousSchoolId: 'SCH1' } },
        { id: 'uid-D', data: { school: 'No number yet' } },
        { id: 'uid-E', data: { pseudonymousSchoolId: 'Real School' } },
    ];
    const read = [];
    const db = {
        collection: (name) => ({
            get: async () => {
                read.push(name);
                return { empty: false, docs: teachers.map((t) => ({ id: t.id, data: () => t.data })), forEach() {} };
            },
        }),
    };
    const csv = await loadExporter(db).exportSchools({});
    assert.equal(csv, 'school_id,teacher_count\nSCH1,1\nSCH2,2');
    assert.ok(!/EPAL|Real School|No number/.test(csv), 'no school name leaves the platform');
    assert.deepEqual([...read], ['teachers'], 'built from the teacher docs, not the legacy collection');
});
