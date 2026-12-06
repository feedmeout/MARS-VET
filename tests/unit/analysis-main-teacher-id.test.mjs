/**
 * analysis_main.teacher_id was empty on every row, and nothing said so.
 *
 * exportAnalysisMain emits the owning teacher of each student's latest
 * session. la-module stamps `teacherUid` with the owning teacher's Firebase
 * auth uid, and anonymizeId delegates to PseudonymisedIds.translate(), which
 * can only resolve a uid through `mappings.teachers`. The one writer of that
 * map is PseudonymisedIds.assignTeacherId — which had no caller anywhere in
 * ar-app. So translate() failed closed (translate-fails-closed.test.mjs pins
 * that) and the column was null for every participant, while the SPSS codebook
 * labelled it 'Pseudonymised teacher identifier' as though it were data.
 *
 * FIRST FIX: disclosure only. Minting TCH# ids at export time was rejected:
 * assignTeacherId writes to the exporting device's mapping store and its
 * numbering is per-device, so two teachers' exports would disagree about who
 * is TCH1. The source comment and the SPSS label said the column was empty.
 *
 * NOW (Paper 3: "A multi-level export hierarchy, from school down to student"):
 * the teacher level is filled, without the per-device collision:
 *
 *   - at a confirmed teacher's start the hub calls
 *     PseudonymisedIds.ensureTeacherId(uid, stamp) — the TCH# stamped on the
 *     teacher's own doc wins; else the local mapping; else the first free
 *     TCH# is RESERVED centrally (a transaction creating
 *     pseudonymised_ids/teacher_TCH#), so no two teachers share one — and
 *     records it locally through assignTeacherId(uid, id);
 *   - the hub stamps the number on teachers/{uid} as pseudonymousTeacherId;
 *   - the export reads the local map, then the stamps (an admin lists the
 *     teachers; a teacher reads her own doc), and the teachers table carries
 *     the same TCH# as its join key.
 *
 * The premise pins of the first fix ("nothing assigns a teacher pseudonym")
 * pinned the behaviour the manuscript replaces; they are replaced by the pins
 * below.
 *
 * The school level followed (owner decision: a School field on the teacher
 * profile). The teachers table appends school_id after teacher_id, and
 * analysis_main.school_id reads the SCH# stamp, so the three pins below that
 * held school_id empty (the teachers header, the `school_id: null` position
 * and the EMPTY codebook label) pinned the behaviour the decision replaces;
 * they now pin the filled column. observer-coding.test.mjs covers the school
 * reservation and the export of it.
 *
 * Fails against the unmodified tree: 10 of 10 (the first fix's version of
 * the file failed 2 of 4 against its own unmodified tree).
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
const IDS = read('ar-app/js/pseudonymised-ids.js');
const HUB = read('ar-app/hub.html');

/** A shared Firestore stand-in: docs by path, transactions applied in order. */
function fakeDb(existing = []) {
    const docs = new Map(existing.map((p) => [p, {}]));
    let transactions = 0;
    return {
        docs,
        get transactions() { return transactions; },
        collection: (c) => ({ doc: (id) => ({ path: `${c}/${id}` }) }),
        runTransaction: async (fn) => {
            transactions++;
            const writes = [];
            const tx = {
                get: async (ref) => ({ exists: docs.has(ref.path) }),
                set: (ref, data) => writes.push([ref.path, data]),
            };
            const out = await fn(tx);
            writes.forEach(([p, d]) => docs.set(p, d));
            return out;
        },
    };
}

/** One device: its own localStorage, the shared db. */
function device(db) {
    const store = new Map();
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    ctx.db = db;
    vm.createContext(ctx);
    vm.runInContext(IDS, ctx);
    return ctx;
}

test('the hub reserves the pseudonym at a confirmed teacher\'s start and stamps it on the doc', () => {
    const at = HUB.indexOf('function gateEnsureTeacherPseudonym(uid, teacherData) {');
    assert.notEqual(at, -1, 'the gate helper is missing');
    const fn = HUB.slice(at, HUB.indexOf('\n                }\n', at));
    assert.match(fn, /P\.ensureTeacherId\(uid, stamped\)/);
    assert.match(fn, /db\.collection\('teachers'\)\.doc\(uid\)\.set\(\{ pseudonymousTeacherId: tch \}, \{ merge: true \}\)/);
    assert.match(fn, /if \(stamped === tch\) return null;/, 'no rewrite when the stamp already holds it');
    // Called once, in the confirmed (activated) branch, after the scope exists
    // — never in the degraded branch, which has no doc to read a stamp from.
    const calls = HUB.split('gateEnsureTeacherPseudonym(user.uid, doc.data());').length - 1;
    assert.equal(calls, 1);
    const scopeAt = HUB.indexOf('window.MARSVET_TEACHER_SCOPE = { uid: user.uid, isAdmin };');
    const callAt = HUB.indexOf('gateEnsureTeacherPseudonym(user.uid, doc.data());');
    assert.ok(scopeAt !== -1 && callAt > scopeAt && callAt - scopeAt < 400);
});

test('a stamp on the teacher\'s doc wins, and is recorded without a reservation', async () => {
    const db = fakeDb();
    const d = device(db);
    const id = await d.PseudonymisedIds.ensureTeacherId('uid-A', 'TCH4');
    assert.equal(id, 'TCH4');
    assert.equal(db.transactions, 0, 'nothing reserved');
    assert.equal(d.PseudonymisedIds.translate('uid-A'), 'TCH4', 'the export can now translate the uid');
    // The local counter moved past it, so a legacy assignTeacherId cannot mint it again.
    assert.equal(JSON.parse(d.localStorage.getItem('marsvet_pseudonymised_ids')).nextTeacherNum, 5);
    // A malformed stamp is not adopted.
    assert.equal(d.PseudonymisedIds.assignTeacherId('uid-B', 'TCH-1; drop'), null);
});

test('without a stamp the first free number is reserved centrally, once per teacher', async () => {
    const db = fakeDb(['pseudonymised_ids/teacher_TCH1']);   // someone holds TCH1
    const a = device(db);
    const id = await a.PseudonymisedIds.ensureTeacherId('uid-A');
    assert.equal(id, 'TCH2');
    const doc = db.docs.get('pseudonymised_ids/teacher_TCH2');
    assert.equal(doc.entityType, 'teacher');
    assert.equal(doc.internalId, 'TCH2', 'the shared doc never carries the uid');
    assert.equal(doc.pseudoId, 'TCH2');
    assert.deepEqual(Object.keys(doc).sort(), ['assignedAt', 'entityType', 'internalId', 'pseudoId'],
        'exactly the keys the rules allow');
    const before = db.transactions;
    assert.equal(await a.PseudonymisedIds.ensureTeacherId('uid-A'), 'TCH2', 'the device remembers it');
    assert.equal(db.transactions, before, 'no second reservation');
});

test('two teachers on two devices get two numbers — the per-device collision is gone', async () => {
    const db = fakeDb();
    const a = await device(db).PseudonymisedIds.ensureTeacherId('uid-A');
    const b = await device(db).PseudonymisedIds.ensureTeacherId('uid-B');
    assert.equal(a, 'TCH1');
    assert.equal(b, 'TCH2');
    // The legacy per-device path, replaced here: two fresh devices
    // each minting locally would both say TCH1.
    assert.equal(device(null).PseudonymisedIds.assignTeacherId('uid-A'),
        device(null).PseudonymisedIds.assignTeacherId('uid-B'));
});

test('offline, nothing is minted locally — an empty column, not a collision', async () => {
    const d = device(null);
    assert.equal(await d.PseudonymisedIds.ensureTeacherId('uid-A'), null);
    assert.equal(d.PseudonymisedIds.translate('uid-A'), null);
    // And when every number is taken, null rather than a wrapped or reused one.
    const full = fakeDb(Array.from({ length: 9 }, (_, i) => `pseudonymised_ids/teacher_TCH${i + 1}`));
    assert.equal(await device(full).PseudonymisedIds.ensureTeacherId('uid-Z'), null);
    assert.match(IDS, /MAX_TEACHERS: 9,/, 'the format\'s own bound, TCH1–TCH9');
});

/** The exporter over a device that has (or has not) seen the teacher's hub. */
function exporter({ mapped = {}, teacherDocs = [], listDenied = false, scopeUid = null } = {}) {
    const ctx = device(null);
    for (const [uid, tch] of Object.entries(mapped)) ctx.PseudonymisedIds.assignTeacherId(uid, tch);
    if (scopeUid) ctx.MARSVET_TEACHER_SCOPE = { uid: scopeUid, isAdmin: false };
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    const byId = new Map(teacherDocs.map((d) => [d.id, d.data]));
    ex.db = {
        collection: () => ({
            get: async () => {
                if (listDenied) throw new Error('permission-denied');
                return { docs: teacherDocs.map((d) => ({ id: d.id, data: () => d.data })) };
            },
            doc: (id) => ({ get: async () => ({ exists: byId.has(id), data: () => byId.get(id) }) }),
        }),
    };
    return ex;
}

test('the column reads the local map first, then the stamps; never the uid', async () => {
    const ex = exporter({
        mapped: { 'uid-A': 'TCH1' },
        teacherDocs: [
            { id: 'uid-A', data: { pseudonymousTeacherId: 'TCH1' } },
            { id: 'uid-B', data: { pseudonymousTeacherId: 'TCH2', email: 'b@school.gr' } },
            { id: 'uid-C', data: {} },
            { id: 'uid-D', data: { pseudonymousTeacherId: 'Ms Teacher' } },
        ],
    });
    const stamps = await ex._teacherPseudonymsByUid();
    assert.equal(ex.teacherIdOf('uid-A', stamps), 'TCH1', 'the local map');
    assert.equal(ex.teacherIdOf('uid-B', stamps), 'TCH2', 'an admin export reads the other teachers\' stamps');
    assert.equal(ex.teacherIdOf('uid-C', stamps), null, 'a teacher who has not signed in since');
    assert.equal(ex.teacherIdOf('uid-D', stamps), null, 'a stamp that is not a TCH# is not taken');
    assert.equal(ex.teacherIdOf(null, stamps), null);
});

test('a teacher whose list read is denied still finds her own stamp', async () => {
    const ex = exporter({ listDenied: true, scopeUid: 'uid-B',
        teacherDocs: [{ id: 'uid-B', data: { pseudonymousTeacherId: 'TCH2' } }] });
    const stamps = await ex._teacherPseudonymsByUid();
    assert.equal(ex.teacherIdOf('uid-B', stamps), 'TCH2');
});

test('the teachers table carries the same TCH# as its join key, appended', async () => {
    const ex = exporter({ teacherDocs: [{ id: 'uid-B', data: { pseudonymousTeacherId: 'TCH2', activated: true } }] });
    const csv = await ex.exportTeachers({ format: 'csv' });
    const [header, row] = csv.split('\n');
    // school_id appended after teacher_id: empty here, no school stamped.
    assert.equal(header, 'id,role,activated,isAdmin,createdAt,teacher_id,school_id');
    assert.ok(row.endsWith(',TCH2,'));
});

test('analysis_main keeps the column in its pinned position and reads the stamps', () => {
    const at = RAE.indexOf('async exportAnalysisMain(options = {}) {');
    assert.notEqual(at, -1);
    const body = RAE.slice(at, RAE.indexOf("this.formatExport('analysis_main'", at));
    assert.match(body, /const teacherStamps = await this\._teacherPseudonymsByUid\(\);/);
    const col = body.indexOf('teacher_id: this.teacherIdOf(latest?.teacherUid, teacherStamps)');
    assert.notEqual(col, -1, 'the column reads the local map, then the stamps');
    // Position: between class_id and school_id, as analysis-main-t3 pins.
    assert.ok(body.indexOf('class_id: this.anonymizeId(') < col &&
        col < body.indexOf('school_id: this.schoolIdOf(latest?.teacherUid, schoolStamps),'));
});

test('the SPSS codebook describes the column as filled, not EMPTY', () => {
    assert.match(RAE, /teacher_id: 'Pseudonymised teacher identifier \(TCH#, reserved at the teacher\\'s first hub sign-in;/);
    assert.ok(!/teacher_id: 'Pseudonymised teacher identifier — EMPTY/.test(RAE));
    // school_id is filled from the teacher profile now, and says so.
    assert.match(RAE, /school_id: 'Pseudonymised school identifier \(SCH#, from the school the owning teacher set on her hub profile;/);
    assert.ok(!/school_id: 'Pseudonymised school identifier — EMPTY/.test(RAE));
});
