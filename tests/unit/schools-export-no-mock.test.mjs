/**
 * The schools export substituted two invented schools for missing data.
 *
 * getSchools() returned getMockSchools() — `school_1 'VET School A'`,
 * `school_2 'VET School B'` — both when there was no Firestore handle and
 * inside the catch when the read failed. exportSchools then formatted those
 * rows exactly like real ones, so a batch export run offline, or by a teacher
 * whose read was denied, contained a structurally valid schools table of
 * institutions that do not exist. Observed in node:vm with no database:
 *
 *     id,school_name
 *     school_1,VET School A
 *     school_2,VET School B
 *
 * The neighbouring getters (getTeachers, getClasses) already returned [] on
 * the same conditions, and the module's own stance is that fabricated rows
 * never reach an export (it strips the Demo button's sessions for exactly
 * the same reason). Both branches now return [], which formatExport renders as
 * the honest "No schools data", and the mock generator is gone.
 *
 * A successful read was spread wholesale from the `schools` collection,
 * which nothing writes. The school level is now built from the SCH# each
 * teacher's doc carries (owner decision: a School field on the teacher
 * profile; only the SCH# pseudonym leaves the platform), so the last case,
 * which pinned the spread, pins the stamp-built table instead.
 *
 * Fails against the unmodified tree: 3 of 4
 * (the last case pins that a real read still comes through, which was
 *  already true).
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
    vm.createContext(ctx);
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
