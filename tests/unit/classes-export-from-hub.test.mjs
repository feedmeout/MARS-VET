/**
 * The research export's classes table is built from the classes the hub saves.
 *
 * ResearchAnalyticsExport.getClasses read a `classes` collection. Nothing in
 * the app writes one: the hub keeps each teacher's class list as the
 * `classes` array of teacherClasses/{teacherUid} (hub.html saveClasses), and
 * the class → research-arm pins in teacherConditions/{teacherUid}.assignments
 * (saveConditionAssignments). So MARSVET_classes_*.csv, the class level of
 * the study's school → teacher → class → team hierarchy, came out as
 * "No classes data" for every export.
 *
 * Here the hub's two real writers save a class list and a pin for two
 * teachers into a stand-in Firestore that applies the read rules of
 * firestore.rules, and the real exporter builds the table from it. Case 1 is
 * the one asked for: it fails on an empty table.
 *
 * The rows are selected columns only: class_id (the C## the team and session
 * docs carry), teacher_id and school_id (TCH#, SCH#), and the pinned
 * condition with its two factors. No class name, e-mail or uid leaves, and no
 * per-class setting (tests/unit/class-info-mode-seam.test.mjs case 14).
 *
 * Fails against the unmodified tree: cases 1, 2, 4, 5, 6 and 7 (6 of 7). Case 3
 * holds on an empty table too, and guards the rows the fix adds.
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
const HUB = read('ar-app/hub.html');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const ERASURE = read('ar-app/analytics/erasure-filter.js');

// Code only: the comments quote the old read.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-match a function out of the source, skipping strings and comments. */
function lift(src, signature) {
    const at = src.indexOf(signature);
    assert.notEqual(at, -1, `${signature} must still exist`);
    let i = src.indexOf('{', at + signature.length - 1);
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(at, i + 1);
}

// ─── A Firestore with the read rules that matter here ──────────────────────

const DELETE = Object.freeze({ __fieldValueDelete: true });
const refuse = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });

/**
 * Writes are taken as the hub makes them (set, set with merge and
 * FieldValue.delete()). Reads follow firestore.rules: teacherClasses is
 * world-readable; teacherConditions and teachers are owner-or-admin, so only
 * an admin may list them.
 */
function firestore(whoNow) {
    const cols = new Map();
    const col = (name) => { if (!cols.has(name)) cols.set(name, new Map()); return cols.get(name); };
    const merge = (into, from) => {
        for (const [k, v] of Object.entries(from)) {
            if (v === DELETE) { delete into[k]; continue; }
            if (v && typeof v === 'object' && !Array.isArray(v)) {
                if (!into[k] || typeof into[k] !== 'object' || Array.isArray(into[k])) into[k] = {};
                merge(into[k], v);
            } else {
                into[k] = v;
            }
        }
        return into;
    };
    const ownerOnly = new Set(['teacherConditions', 'teachers']);
    const reads = [];
    const docSnap = (id, data) => ({ id, exists: data !== undefined,
        data: () => (data === undefined ? undefined : JSON.parse(JSON.stringify(data))),
        get: (f) => (data ? data[f] : undefined) });
    function query(name, filters) {
        const q = {
            where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
            // The other tables of a batch page and order their reads; none of
            // them has documents here.
            orderBy: () => q,
            limit: () => q,
            startAfter: () => ({ get: async () => ({ empty: true, size: 0, docs: [], forEach() {} }) }),
            get: async () => {
                reads.push(name);
                const who = whoNow();
                if (ownerOnly.has(name) && !(who && who.isAdmin)) throw refuse();
                const docs = [...col(name)].filter(([, d]) => filters.every(([f, , v]) => d[f] === v))
                    .map(([id, d]) => docSnap(id, d));
                return { empty: docs.length === 0, size: docs.length, docs, forEach: (fn) => docs.forEach(fn) };
            },
            doc: (id) => ({
                set: async (data, opts) => {
                    const prev = col(name).get(id);
                    col(name).set(id, (opts && opts.merge) ? merge(prev || {}, data) : merge({}, data));
                },
                get: async () => {
                    reads.push(name + '/' + id);
                    const who = whoNow();
                    if (ownerOnly.has(name) && !(who && (who.isAdmin || who.uid === id))) throw refuse();
                    return docSnap(id, col(name).get(id));
                },
            }),
        };
        return q;
    }
    return { reads, size: (name) => col(name).size, collection: (name) => query(name, []) };
}

const flush = () => new Promise((r) => setImmediate(r));

/** The hub's two writers, signed in as `teacher`, writing into `db`. */
function hubAs(db, teacher) {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        JSON, Object, Array, Date, Promise,
        db,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        firebase: { firestore: { FieldValue: { delete: () => DELETE } } },
        // The settings guard and the id minting are not under test: every
        // class below is in range and already carries its C##.
        mcSanitiseClassSettings: (c) => c,
        mcBumpClassIds: () => {},
    };
    ctx.window = { currentTeacher: teacher };
    vm.createContext(ctx);
    const keyDecl = HUB.match(/const CONDITION_STORAGE_KEY = '[^']+';/);
    assert.ok(keyDecl, 'the pin map key must still be declared');
    vm.runInContext([
        keyDecl[0],
        lift(HUB, 'function saveClasses(classes) {'),
        lift(HUB, 'function saveConditionAssignments(assignments, changed) {'),
        'globalThis.saveClasses = saveClasses; globalThis.saveConditionAssignments = saveConditionAssignments;',
    ].join('\n'), ctx);
    return ctx;
}

const TEACHER_A = { uid: 'uid-teacher-a', email: 'teacher.a@school.example', isAdmin: false };
const TEACHER_B = { uid: 'uid-teacher-b', email: 'teacher.b@school.example', isAdmin: false };
const ADMIN = { uid: 'uid-admin', email: 'admin@uni.example', isAdmin: true };

const pin = (condition, by) => ({ condition, assignedAt: '2026-02-01T09:00:00.000Z', assignedBy: by });

/** Two teachers' class lists and pins, saved through the hub as a teacher saves them. */
async function study(whoNow) {
    const db = firestore(whoNow);
    const a = hubAs(db, TEACHER_A);
    a.saveClasses([
        { name: 'EPAL Kalamata 2B HVAC', week: 2, specId: 'C01' },
        { name: 'EPAL Kalamata 2C', week: 2, specId: 'C02' },
    ]);
    a.saveConditionAssignments({ 'EPAL Kalamata 2B HVAC': pin('AR_ASYMMETRIC', TEACHER_A.email) },
        ['EPAL Kalamata 2B HVAC']);
    const b = hubAs(db, TEACHER_B);
    b.saveClasses([
        { name: 'Default Class', isDefault: true, week: 1, specId: 'C00' },
        { name: 'Τμήμα Γ1 Τουρισμού', week: 4, specId: 'C03' },
    ]);
    b.saveConditionAssignments({ 'Τμήμα Γ1 Τουρισμού': pin('PAPER_SYMMETRIC', TEACHER_B.email) },
        ['Τμήμα Γ1 Τουρισμού']);
    await flush();
    // The teacher docs carry the TCH#/SCH# stamps the hub reserves at sign-in.
    await db.collection('teachers').doc(TEACHER_A.uid).set({ pseudonymousTeacherId: 'TCH1', pseudonymousSchoolId: 'SCH1' });
    await db.collection('teachers').doc(TEACHER_B.uid).set({ pseudonymousTeacherId: 'TCH2', pseudonymousSchoolId: 'SCH2' });
    await db.collection('teachers').doc(ADMIN.uid).set({ isAdmin: true });
    return db;
}

/** The real exporter over `db`, signed in as `who.current`. */
function exporter(db, who) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        setTimeout: () => 0, clearTimeout() {},
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        module: undefined,
        firebase: {
            firestore: { FieldPath: { documentId: () => '__name__' } },
            auth: () => ({ currentUser: who.current ? { uid: who.current.uid, isAnonymous: false } : null }),
        },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(PSEUDO, ctx);
    vm.runInContext(ERASURE, ctx);
    vm.runInContext(RAE, ctx);
    // Scoped as firebase-service.js scopes the research reads.
    ctx.window.FirebaseService = {
        resolveTeacherScope: async () => (who.current
            ? { uid: who.current.uid, isAdmin: who.current.isAdmin === true } : null),
        async _scopedCollection(name) {
            const scope = await this.resolveTeacherScope();
            let q = db.collection(name);
            if (scope && !scope.isAdmin) q = q.where('teacherUid', '==', scope.uid);
            return q;
        },
    };
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return ex;
}

const HEADER = 'class_id,teacher_id,school_id,condition,medium,mechanism';

test('case 1: the classes table is not empty: one row per class the hub saved', async () => {
    const who = { current: ADMIN };
    const db = await study(() => who.current);
    assert.equal(db.size('classes'), 0, 'nothing writes a classes collection, as in the live project');
    const csv = await exporter(db, who).exportClasses({ format: 'csv' });
    assert.notEqual(csv, 'No classes data', 'the classes table is empty');
    const lines = csv.split('\n');
    assert.equal(lines[0], HEADER);
    assert.equal(lines.length - 1, 4, 'four classes saved, four rows: ' + csv);
});

test('case 2: each row carries the ids the other tables join on, and its pinned arm', async () => {
    const who = { current: ADMIN };
    const db = await study(() => who.current);
    const rows = await exporter(db, who).getClasses({});
    const byClass = Object.fromEntries(Array.from(rows, (r) => [r.class_id, { ...r }]));
    assert.deepEqual(byClass.C01, { class_id: 'C01', teacher_id: 'TCH1', school_id: 'SCH1',
        condition: 'AR_ASYM', medium: 'AR', mechanism: 'ASYMMETRIC' });
    assert.deepEqual(byClass.C03, { class_id: 'C03', teacher_id: 'TCH2', school_id: 'SCH2',
        condition: 'PAPER_SYM', medium: 'PAPER', mechanism: 'SYMMETRIC' });
    // No pin: no arm, and never a factor level.
    for (const id of ['C02', 'C00']) {
        assert.equal(byClass[id].condition, 'not_assigned', id);
        assert.equal(byClass[id].medium, 'UNKNOWN', id);
        assert.equal(byClass[id].mechanism, 'UNKNOWN', id);
    }
});

test('case 3: no class name, e-mail or account uid leaves the platform', async () => {
    const who = { current: ADMIN };
    const db = await study(() => who.current);
    const ex = exporter(db, who);
    const out = [await ex.exportClasses({ format: 'csv' }), await ex.exportClasses({ format: 'json' })].join('\n');
    for (const secret of ['Kalamata', 'Τμήμα', 'Default Class', '@', 'uid-teacher', 'assignedBy', 'week']) {
        assert.ok(!out.includes(secret), `the classes export carries "${secret}"`);
    }
});

test('case 4: a teacher\'s export holds her own classes, read from her own two documents', async () => {
    // teacherClasses is world-readable, so the rules would hand her every
    // teacher's class list; the export must not.
    const who = { current: TEACHER_A };
    const db = await study(() => who.current);
    const rows = Array.from(await exporter(db, who).getClasses({}), (r) => r.class_id);
    assert.deepEqual(rows.sort(), ['C01', 'C02']);
    assert.ok(db.reads.includes('teacherClasses/' + TEACHER_A.uid));
    assert.ok(db.reads.includes('teacherConditions/' + TEACHER_A.uid));
    assert.ok(!db.reads.includes('teacherClasses'), 'a teacher\'s export listed every teacher\'s classes');
});

test('case 5: the condition filter keeps the rows of that arm', async () => {
    const who = { current: ADMIN };
    const db = await study(() => who.current);
    const ex = exporter(db, who);
    assert.deepEqual(Array.from(await ex.getClasses({ conditionFilter: 'AR_ASYM' }), (r) => r.class_id), ['C01']);
    assert.deepEqual(Array.from(await ex.getClasses({ conditionFilter: 'PAPER_SYM' }), (r) => r.class_id), ['C03']);
    assert.equal((await ex.getClasses({ conditionFilter: 'ALL' })).length, 4);
});

test('case 6: the export reads the collections the hub writes, and the hub writes no classes collection', () => {
    assert.ok(!/collection\('classes'\)/.test(code(RAE)), 'the export still reads the classes collection');
    assert.match(code(lift(RAE, 'async _classRecords() {')), /collection\('teacherClasses'\)/);
    assert.match(code(lift(RAE, 'async _classRecords() {')), /collection\('teacherConditions'\)/);
    assert.ok(!/collection\('classes'\)/.test(code(HUB)), 'the hub now writes a classes collection: re-check the export');
    assert.match(code(lift(HUB, 'function saveClasses(classes) {')), /collection\('teacherClasses'\)/);
});

test('case 7: Download all tables ships the rows, in CSV and JSON', async () => {
    const who = { current: ADMIN };
    const db = await study(() => who.current);
    const ex = exporter(db, who);
    const csv = Object.entries(await ex.exportAllTables({ format: 'csv' }))
        .find(([file]) => /^MARSVET_classes_/.test(file))[1];
    assert.equal(csv.split('\n').length - 1, 4);
    const json = Object.entries(await ex.exportAllTables({ format: 'json' }))
        .find(([file]) => /^MARSVET_classes_/.test(file))[1];
    assert.equal(JSON.parse(json).length, 4);
});
