/**
 * scripts/backup-firestore.mjs and scripts/backup-lib.mjs: the monthly,
 * encrypted, budgeted backup of the Firestore database.
 *
 * The Spark plan cannot run managed exports, so a wipe or a loss would be
 * permanent without these scripts. Pinned here, against an in-memory fake of
 * the Admin SDK surface the script uses:
 *   - files are AES-256-GCM sealed, hold no plaintext, refuse a wrong
 *     passphrase and refuse being moved inside the backup;
 *   - Firestore values (timestamps, references, bytes, NaN, a "__t" key)
 *     survive the JSONL round trip;
 *   - a run stays within its read budget, and the next run carries on from
 *     the saved cursor until the backup is whole, each document once;
 *   - events are read once in full, then by server time, and the count
 *     check catches an event no time query can reach;
 *   - identity (students, users, claims, deletedStudents, teams' members
 *     and roster, ...) is written apart from the research data;
 *   - finished erasures (erasureAudit phase 'purged') are re-applied to the
 *     backups kept, the way the purge applied them to Firestore, and a
 *     marked (cancellable) one is not;
 *   - the erasure cascade is the same list as process-deletion-requests.mjs;
 *   - the folder may not be inside the repository, a restore writes only to
 *     the emulator as a demo- project, and retention never drops the newest
 *     backup.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { after, test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, readFileSync, readdirSync, statSync, renameSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const L = await import(pathToFileURL(resolve(repo, 'scripts/backup-lib.mjs')).href);
const S = await import(pathToFileURL(resolve(repo, 'scripts/backup-firestore.mjs')).href);

// ---- a fake of the Admin SDK surface the script uses ----------------------

class Timestamp {
    constructor(seconds, nanoseconds) { this.seconds = seconds; this.nanoseconds = nanoseconds; }
    static fromMillis(ms) { return new Timestamp(Math.floor(ms / 1000), (ms % 1000) * 1e6); }
    toMillis() { return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6); }
}
class GeoPoint { constructor(lat, lng) { this.latitude = lat; this.longitude = lng; } }
class DocumentReference { constructor(db, path) { this._db = db; this.path = path; this.id = path.split('/').pop(); } }
DocumentReference.prototype.listCollections = async function () {
    const prefix = this.path + '/';
    const names = new Set();
    for (const p of this._db.docs.keys()) {
        if (p.startsWith(prefix)) { const rest = p.slice(prefix.length).split('/'); if (rest.length === 2) names.add(rest[0]); }
    }
    return [...names].map((n) => this._db.collection(`${this.path}/${n}`));
};
const DOC_ID = { docId: true };
// structuredClone drops class prototypes; the SDK hands back real instances.
const clone = (v) => (v === null || typeof v !== 'object' || v instanceof Timestamp || v instanceof GeoPoint ||
    v instanceof DocumentReference || v instanceof Uint8Array) ? v
    : Array.isArray(v) ? v.map(clone) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
const FieldPath = { documentId: () => DOC_ID };
const types = { Timestamp, GeoPoint, DocumentReference };

class Query {
    constructor(db, coll, spec = {}) { this.db = db; this.coll = coll; this.spec = { order: [], ...spec }; }
    _with(x) { return new Query(this.db, this.coll, { ...this.spec, ...x }); }
    orderBy(f) { return this._with({ order: [...this.spec.order, f] }); }
    where(f, op, v) { assert.equal(op, '>'); return this._with({ where: { f, v } }); }
    limit(n) { assert.ok(n > 0, 'never a limit of 0'); return this._with({ limit: n }); }
    startAfter(...vals) { return this._with({ after: vals }); }
    count() { return { get: async () => { this.db.reads += 1; const n = this._match().length; return { data: () => ({ count: n }) }; } }; }
    _match() {
        const depth = this.coll.split('/').length + 1;
        let rows = [...this.db.docs.entries()]
            .filter(([p]) => p.startsWith(this.coll + '/') && p.split('/').length === depth)
            .map(([p, d]) => ({ p, id: p.split('/').pop(), d }));
        const w = this.spec.where;
        if (w) rows = rows.filter((r) => r.d[w.f] instanceof Timestamp && r.d[w.f].toMillis() > w.v.toMillis());
        const key = (r) => this.spec.order.map((f) => (f === DOC_ID ? r.id : r.d[f].toMillis()));
        const cmp = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return 0; };
        rows.sort((a, b) => cmp(key(a), key(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
        if (this.spec.after) {
            const after = this.spec.after.map((v) => (v instanceof Timestamp ? v.toMillis() : v));
            rows = rows.filter((r) => cmp(key(r), after) > 0);
        }
        return rows;
    }
    async get() {
        let rows = this._match();
        if (this.spec.limit) rows = rows.slice(0, this.spec.limit);
        this.db.reads += Math.max(1, rows.length);
        return {
            readTime: Timestamp.fromMillis(this.db.now),
            docs: rows.map((r) => ({ id: r.id, ref: new DocumentReference(this.db, r.p), data: () => clone(r.d) })),
        };
    }
}
class FakeDb {
    constructor(seed = {}) { this.docs = new Map(Object.entries(seed)); this.reads = 0; this.now = Date.parse('2026-11-20T15:00:00Z'); }
    collection(name) { return new Query(this, name); }
    doc(p) { return new DocumentReference(this, p); }
    async listCollections() {
        return [...new Set([...this.docs.keys()].map((p) => p.split('/')[0]))].map((id) => ({ id }));
    }
    batch() {
        const ops = [];
        return { set: (ref, data) => ops.push([ref.path, data]), commit: async () => { for (const [p, d] of ops) this.docs.set(p, d); } };
    }
}
const ts = (iso) => Timestamp.fromMillis(Date.parse(iso));
const FAST_KDF = { name: 'scrypt', N: 1024, r: 8, p: 1 };
const PASS = 'correct horse battery staple';

function seed() {
    const s = {
        'students/u1': { name: 'Eleni Example', email: 'eleni@example.org', uid: 'u1', role: 'student' },
        'students/u2': { name: 'Nikos Example', email: 'nikos@example.org', uid: 'u2', role: 'student' },
        'users/u1': { role: 'student' },
        'studentIdClaims/u1': { studentId: 'S001' },
        'deletedStudents/u1': { uid: 'u1', name: 'Eleni Example', email: 'eleni@example.org' },
        'teams/T001': { name: 'Team A', createdBy: 't1', captainId: 'S001',
            members: [{ id: 'S001', name: 'Eleni Example', email: 'eleni@example.org' }, { id: 'S002', name: 'Nikos Example', email: 'nikos@example.org' }],
            roster: ['eleni@example.org', 'nikos@example.org'] },
        'roleRotationHistory/T001_w1': { roles: { navigator: 'S001', recorder: 'S002' } },
        'teamShares/T001_hvac_loc0': { teamId: 'T001', shares: { navigator: { by: 'S001', method: 'described_it' }, recorder: { by: 'S002' } } },
        'paperProgress/C01': { students: ['S001', 'S002'], weeks: { W1: { S001: { att: 1 }, S002: { att: 1 } } } },
        'pendingSubmissions/p1': { recorderStudentId: 'S002', finalizedBy: 'S001', text: 'ours' },
        'questionnaires/q1': { studentId: 'S001', timepoint: 'T1', answers: { a: 3 } },
        'questionnaires/q2': { studentId: 'S002', timepoint: 'T1', answers: { a: 4 } },
        'secureSettings/teacherPin': { hash: 'not-backed-up' },
        'researchArchive/PX': { title: 'PX' },
        'researchArchive/PX/tasks/t1': { n: 1 },
        'settings/app': { at: ts('2026-11-01T00:00:00Z'), where: new GeoPoint(37.9, 23.7), nan: NaN, odd: { __t: 'mine' } },
    };
    for (let i = 0; i < 40; i++) {
        const id = `e${String(i).padStart(3, '0')}`;
        s[`events/${id}`] = { eventType: 'tap', participantId: i % 2 ? 'S002' : 'S001', savedAt: ts(`2026-11-1${i % 10}T09:00:00Z`), timestamp: '2026-11-10T09:00:00.000Z' };
    }
    s['events/hub1'] = { eventType: 'condition_assigned', timestamp: ts('2026-11-12T09:00:00Z') };
    return s;
}

const folders = [];
after(() => { for (const d of folders) rmSync(d, { recursive: true, force: true }); });
function folder() {
    const d = mkdtempSync(join(tmpdir(), 'mv-backup-'));
    folders.push(d);
    return join(d, 'backup');
}
function io(db, extra = {}) {
    return { prompt: async () => PASS, kdf: FAST_KDF, connect: async () => ({ db, deps: { FieldPath, types }, close: async () => {} }), ...extra };
}
async function quiet(fn) {
    const { log, warn, error } = console;
    const lines = [];
    console.log = (...a) => lines.push(a.join(' ')); console.warn = console.log; console.error = console.log;
    try { return { code: await fn(), lines }; } finally { Object.assign(console, { log, warn, error }); }
}
const run = (args, db, extra) => quiet(() => S.main(args, {}, io(db, extra)));
function allBytes(dir) {
    const out = [];
    const walk = (d) => { for (const n of readdirSync(d)) { const f = join(d, n); statSync(f).isDirectory() ? walk(f) : out.push([f, readFileSync(f)]); } };
    walk(dir);
    return out;
}
function setDocs(out, identityRoot = out) {
    const config = JSON.parse(readFileSync(join(out, 'backup.json'), 'utf8'));
    const key = L.unlock(config, PASS);
    const state = L.readSealedJson(key, out, join(out, 'state.enc'));
    const set = state.sets[state.sets.length - 1];
    return { key, state, set, docs: L.collectSet(key, out, identityRoot, set, state) };
}

// ---- cases ----------------------------------------------------------------

test('sealed files decrypt only with the passphrase, only where they were written', () => {
    const { config, key } = L.createConfig(PASS, 'ar-vet', FAST_KDF);
    assert.throws(() => L.unlock(config, 'wrong passphrase!!'), /wrong passphrase/);
    assert.ok(L.unlock(config, PASS).equals(key));
    assert.throws(() => L.createConfig('short', 'ar-vet', FAST_KDF), /at least 12/);
    const sealed = L.seal(key, Buffer.from('Eleni Example'), 'sets/x/identity/students.000001.jsonl.enc');
    assert.ok(!sealed.includes(Buffer.from('Eleni')), 'no plaintext');
    assert.equal(L.open(key, sealed, 'sets/x/identity/students.000001.jsonl.enc').toString(), 'Eleni Example');
    assert.throws(() => L.open(key, sealed, 'sets/x/research/students.000001.jsonl.enc'), /does not decrypt/, 'a moved file does not open');
    assert.equal(L.KDF_DEFAULT.N, 2 ** 17, 'the real KDF cost');
});

test('Firestore values survive the JSONL round trip', () => {
    const db = new FakeDb();
    const v = { t: ts('2026-11-19T10:00:00.123Z'), g: new GeoPoint(1, 2), r: new DocumentReference(db, 'teams/T1'),
        b: new Uint8Array([1, 2, 3]), n: NaN, inf: -Infinity, m: { __t: 'x', y: [1, { z: null }] }, s: 'plain', a: [true, 2] };
    const enc = JSON.parse(JSON.stringify(L.encodeValue(v, types)));
    const dec = L.decodeValue(enc, types, db);
    assert.equal(dec.t.toMillis(), v.t.toMillis());
    assert.deepEqual([dec.g.latitude, dec.g.longitude], [1, 2]);
    assert.equal(dec.r.path, 'teams/T1');
    assert.deepEqual([...dec.b], [1, 2, 3]);
    assert.ok(Number.isNaN(dec.n)); assert.equal(dec.inf, -Infinity);
    assert.deepEqual(dec.m, { __t: 'x', y: [1, { z: null }] }, 'a real "__t" key is not a type tag');
    assert.equal(dec.s, 'plain'); assert.deepEqual(dec.a, [true, 2]);
});

test('a run stays within its budget, and the next run carries on until the backup is whole', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    const runs = [];
    for (let i = 0; i < 20; i++) {
        const before = db.reads;
        const r = await run(['--project', 'ar-vet', '--out', out, '--budget', '50'], db);
        runs.push({ code: r.code, reads: db.reads - before });
        if (r.code === 0) break;
    }
    assert.ok(runs.length > 1, 'a 50-read budget cannot hold the whole database');
    assert.ok(runs.slice(0, -1).every((r) => r.code === 3), 'an unfinished run says so (exit 3)');
    assert.equal(runs[runs.length - 1].code, 0);
    for (const r of runs) assert.ok(r.reads <= 50 + 2, `a run used ${r.reads} reads on a budget of 50`);
    const { docs, set } = setDocs(out);
    const want = [...db.docs.keys()].filter((p) => !p.startsWith('secureSettings/')).sort();
    assert.deepEqual([...docs.keys()].sort(), want, 'every document once, secureSettings left out');
    assert.ok(set.completedAt);
    assert.equal(docs.get('researchArchive/PX/tasks/t1').n, 1, 'research-archive subcollections come along');
});

test('backup files hold no plaintext, and never the PIN hash', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 0);
    for (const [f, bytes] of allBytes(out)) {
        for (const s of ['Eleni', 'eleni@example.org', 'S001', 'not-backed-up', 'condition_assigned']) {
            assert.ok(!bytes.includes(Buffer.from(s)), `${f} holds "${s}" in the clear`);
        }
    }
    const cfg = JSON.parse(readFileSync(join(out, 'backup.json'), 'utf8'));
    assert.deepEqual(Object.keys(cfg).sort(), ['check', 'createdAt', 'format', 'kdf', 'project']);
});

test('identity data is written apart from the research data', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    const ident = folder();
    assert.equal((await run(['--project', 'ar-vet', '--out', out, '--identity-out', ident], db)).code, 0);
    const { key, set, docs } = setDocs(out, ident);
    assert.ok(set.files.identity.length > 0);
    for (const f of set.files.research) {
        assert.ok(existsSync(join(out, f)) && !existsSync(join(ident, f)));
        for (const r of L.readRecords(key, out, join(out, f))) {
            const c = L.collectionOf(r.p);
            assert.ok(!L.IDENTITY_COLLECTIONS.includes(c), `${r.p} is identity data in a research file`);
            assert.ok(!JSON.stringify(r.d).includes('@example.org'), `${r.p} carries an e-mail in a research file`);
        }
    }
    for (const f of set.files.identity) assert.ok(existsSync(join(ident, f)) && !existsSync(join(out, f)));
    const team = docs.get('teams/T001');
    assert.equal(team.name, 'Team A');
    assert.equal(team.members.length, 2, 'a restore merges the identity fields back');
    const noIdent = L.collectSet(key, out, ident, set, setDocs(out, ident).state, { identity: false });
    assert.equal(noIdent.get('teams/T001').members, undefined);
    assert.equal(noIdent.has('students/u1'), false);
});

test('research files keep the work apart from student accounts and teacher e-mails', async () => {
    const userId = 'student-account';
    const pins = { updatedBy: 'teacher@example.org', assignments: {
        Room: { condition: 'AR_SYMMETRIC', assignedBy: 'teacher@example.org' },
    } };
    const db = new FakeDb({
        'teacherConditions/owner': pins,
        'settings/conditionAssignments': pins,
        'consentRecords/student-account': { status: 'consented' },
        'teamDrafts/draft': { text: 'Our report', writerUid: userId },
        'sessions/s': { participantId: 'S001', userId, teamId: 'T001' },
        'events/e': { participantId: 'S001', userId, eventType: 'tap', savedAt: ts('2026-11-01T00:00:00Z') },
    });
    const out = folder();
    const ident = folder();
    const args = ['--project', 'demo-backup', '--out', out, '--identity-out', ident];
    const clock = { now: () => new Date(db.now) };
    assert.equal((await run(args, db, clock)).code, 0);
    db.now += 86400000;
    db.docs.set('events/new', { participantId: 'S001', userId, eventType: 'tap', savedAt: Timestamp.fromMillis(db.now) });
    assert.equal((await run(args, db, clock)).code, 0);
    const { key, state, set, docs } = setDocs(out, ident);
    for (const [path, data] of db.docs) assert.deepEqual(docs.get(path), L.encodeValue(data, types), path);
    const research = L.collectSet(key, out, ident, set, state, { identity: false });
    assert.equal(research.get('teamDrafts/draft').text, 'Our report');
    for (const p of ['sessions/s', 'events/e', 'events/new']) assert.equal(research.get(p).participantId, 'S001');
    assert.doesNotMatch(JSON.stringify([...research]), /student-account|@example/);
    for (const f of L.dataFiles(out, out)) {
        assert.doesNotMatch(JSON.stringify(L.readRecords(key, f.root, f.file)), /student-account|@example/);
    }

    db.docs.set('erasureAudit/done', { requestId: 'done', phase: 'purged', pseudonym: 'S001', authUid: userId });
    assert.equal((await run([...args, '--apply-erasures'], db)).code, 0);
    const restored = setDocs(out, ident).docs;
    assert.deepEqual(restored.get('teamDrafts/draft'), { text: 'Our report' });
    assert.ok(restored.has('consentRecords/student-account'));
    for (const p of ['sessions/s', 'events/e', 'events/new']) assert.ok(!restored.has(p), p);
    for (const f of L.dataFiles(out, ident)) {
        const rows = L.readRecords(key, f.root, f.file).filter((r) => !r.p.startsWith('consentRecords/'));
        assert.doesNotMatch(JSON.stringify(rows), /student-account|S001/);
    }
});

test('a research restore filters older records without converting the original files', async () => {
    const db = new FakeDb({
        'events/e': { participantId: 'S001', eventType: 'tap', savedAt: ts('2026-11-01T00:00:00Z') },
        'sessions/s': { participantId: 'S001' },
        'settings/other': { enabled: true },
    });
    const out = folder();
    const ident = folder();
    const args = ['--project', 'demo-backup', '--out', out, '--identity-out', ident];
    const clock = { now: () => new Date(db.now) };
    assert.equal((await run(args, db, clock)).code, 0);
    const { key, state, set } = setDocs(out, ident);
    const userId = 'student-account';
    const settings = { p: 'settings/conditionAssignments', d: { updatedBy: 'teacher@example.org' } };
    for (const f of L.dataFiles(out, out)) {
        const rows = L.readRecords(key, f.root, f.file);
        if (rows[0].p === 'settings/other') rows.push(settings);
        else rows[0].d.userId = userId;
        L.writeRecords(key, f.root, f.file, rows);
    }
    delete state.accountFieldsSeparate;
    L.writeSealedJson(key, out, join(out, 'state.enc'), state);
    const originals = allBytes(out).filter(([file]) => file !== join(out, 'state.enc'));
    const target = new FakeDb();
    const restore = await quiet(() => S.main(['--out', out, '--restore', set.id, '--no-identity'],
        { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }, io(target)));
    assert.equal(restore.code, 0);
    assert.equal(target.docs.get('events/e').participantId, 'S001');
    assert.equal(target.docs.get('sessions/s').participantId, 'S001');
    assert.doesNotMatch(JSON.stringify([...target.docs]), /student-account|@example/);

    db.now += 86400000;
    for (const command of [[...args, '--apply-erasures'], args]) {
        assert.equal((await run(command, db, clock)).code, 0);
        for (const [file, bytes] of originals) assert.ok(readFileSync(file).equals(bytes), file);
        assert.equal(L.dataFiles(ident, ident).length, 0);
    }
    const restored = L.collectSet(key, out, ident, set, state);
    assert.equal(restored.get('sessions/s').userId, userId);
    assert.equal(restored.get('events/e').userId, userId);
    assert.deepEqual(restored.get(settings.p), settings.d);
    assert.equal(restored.get('settings/other').enabled, true);
});

test('erasure and backup both require every identity file in a split backup', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    const ident = folder();
    const args = ['--project', 'demo-backup', '--out', out];
    const both = [...args, '--identity-out', ident];
    assert.equal((await run(both, db)).code, 0);
    const { state, set } = setDocs(out, ident);
    db.docs.set('erasureAudit/rq1', { requestId: 'rq1', pseudonym: 'S001', authUid: 'u1', phase: 'purged' });
    for (const command of [['--apply-erasures'], ['--prune']]) {
        await assert.rejects(run([...args, ...command], db), /--identity-out/);
    }
    const part = join(ident, set.files.identity.find((f) => f.includes('/students.')));
    renameSync(part, part + '.away');
    await assert.rejects(run([...both, '--apply-erasures'], db), /identity file/);
    renameSync(part + '.away', part);
    const before = setDocs(out, ident);
    assert.deepEqual(before.state, state);
    assert.ok(before.docs.has('students/u1'));
    assert.equal((await run([...both, '--apply-erasures'], db)).code, 0);
    const { docs } = setDocs(out, ident);
    assert.ok(!docs.has('students/u1') && docs.has('students/u2'));
    assert.deepEqual(docs.get('teams/T001').roster, ['nikos@example.org']);
});

test('a split backup checks its unfinished set before it resumes', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    const ident = folder();
    const args = ['--project', 'demo-backup', '--out', out, '--identity-out', ident];
    assert.equal((await run([...args, '--budget', '50'], db)).code, 3);
    const key = L.unlock(JSON.parse(readFileSync(join(out, 'backup.json'), 'utf8')), PASS);
    const state = L.readSealedJson(key, out, join(out, 'state.enc'));
    const part = join(ident, state.current.files.identity[0]);
    renameSync(part, part + '.away');
    await assert.rejects(run(args, db), /identity file/);
    renameSync(part + '.away', part);
    assert.equal((await run(args, db)).code, 0);
    assert.ok(setDocs(out, ident).docs.has('students/u1'));
});

test('events: one full read, then only what is newer by server time', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 0);
    db.now += 30 * 86400000;
    db.docs.set('events/new1', { eventType: 'tap', participantId: 'S002', savedAt: Timestamp.fromMillis(db.now - 86400000) });
    db.docs.set('events/new2', { eventType: 'condition_assigned', timestamp: Timestamp.fromMillis(db.now - 3600000) });
    const before = db.reads;
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 0);
    const eventReads = db.reads - before;
    const { docs, state } = setDocs(out);
    assert.ok(docs.has('events/new1') && docs.has('events/new2'));
    assert.equal(state.sets.length, 2);
    assert.ok(state.events.chunks.filter((c) => c.kind === 'full').length >= 1);
    const second = state.events.chunks.filter((c) => c.kind === 'since').pop();
    assert.ok(second.count <= 4, `the second month re-read ${second.count} events; only the new ones (and an overlap) are due`);
    assert.ok(eventReads < db.docs.size, 'the second backup did not re-read every event');
});

test('the count check catches an event no server-time query reaches', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 0);
    db.now += 86400000;
    db.docs.set('events/orphan', { eventType: 'tap', timestamp: '2026-12-01T09:00:00Z' });
    const r = await run(['--project', 'ar-vet', '--out', out], db);
    assert.equal(r.code, 1);
    assert.ok(r.lines.some((l) => /EVENTS MISSING/.test(l)));
    const r2 = await run(['--project', 'ar-vet', '--out', out, '--full-events'], db);
    assert.equal(r2.code, 0, r2.lines.join('\n'));
    assert.ok(setDocs(out).docs.has('events/orphan'));
});

test('finished erasures are re-applied to every backup kept; a cancellable one is not', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    // Backed up during the grace window, the erasure's records still hold the pair.
    db.docs.set('deletionRequests/rq1', { pseudonym: 'S001', authUid: 'u1', status: 'marked' });
    db.docs.set('erasureAudit/rq1', { requestId: 'rq1', pseudonym: 'S001', authUid: 'u1', phase: 'marked' });
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 0);
    db.docs.set('erasureAudit/rq1', { requestId: 'rq1', pseudonym: 'S001', authUid: 'u1', phase: 'purged' });
    db.docs.set('erasureAudit/rq2', { requestId: 'rq2', pseudonym: 'S002', authUid: 'u2', phase: 'marked' });
    const r = await run(['--project', 'ar-vet', '--out', out, '--apply-erasures'], db);
    assert.equal(r.code, 0, r.lines.join('\n'));
    const { docs } = setDocs(out);
    const all = JSON.stringify([...docs]);
    assert.ok(!all.includes('Eleni') && !all.includes('eleni@example.org'), 'the erased learner\'s identity is gone');
    for (const [p, d] of docs) {
        if (p.startsWith('events/') || p.startsWith('questionnaires/')) assert.notEqual(d.participantId ?? d.studentId, 'S001', p);
    }
    assert.ok(!docs.has('students/u1') && !docs.has('users/u1') && !docs.has('studentIdClaims/u1'));
    assert.ok(docs.has('deletedStudents/u1'), 'the tombstone stays, scrubbed');
    assert.equal(docs.get('deletedStudents/u1').email, undefined);
    assert.deepEqual(docs.get('teams/T001').members.map((m) => m.id), ['S002']);
    assert.deepEqual(docs.get('teams/T001').roster, ['nikos@example.org']);
    assert.equal(docs.get('teams/T001').captainId, null, 'the captaincy goes with the pupil');
    assert.deepEqual(docs.get('deletionRequests/rq1'), { status: 'marked', namedAccount: true });
    assert.deepEqual(docs.get('erasureAudit/rq1'), { requestId: 'rq1', phase: 'marked', namedAccount: true },
        'the erasure\'s records stay, without the pair');
    assert.ok(!all.includes('"S001"'), 'no trace of the pseudonym is left');
    assert.deepEqual(docs.get('roleRotationHistory/T001_w1').roles, { recorder: 'S002' });
    assert.deepEqual(Object.keys(docs.get('teamShares/T001_hvac_loc0').shares), ['recorder']);
    assert.deepEqual(docs.get('paperProgress/C01').students, ['S002']);
    assert.deepEqual(Object.keys(docs.get('paperProgress/C01').weeks.W1), ['S002']);
    assert.equal(docs.get('pendingSubmissions/p1').finalizedBy, undefined);
    assert.ok(docs.has('students/u2') && docs.has('questionnaires/q2'), 'the marked (cancellable) erasure is not applied');
    // A document the purge tagged before it was backed up goes by its tag, too.
    const tagged = L.eraseRecord({ p: 'sessions/x', d: { participantId: 'S009', _erasureRequestId: 'rq1' } },
        L.completedErasures([{ requestId: 'rq1', pseudonym: 'S001', phase: 'purged' }]));
    assert.equal(tagged, null);
});

test('an erasure\'s own records keep what shows it was done, and lose the pair', () => {
    const done = L.completedErasures([
        { requestId: 'rq1', pseudonym: 'S001', authUid: 'u1', phase: 'purged' },
        { requestId: 'rq2', pseudonym: 'S002', authUid: 'u2', phase: 'marked' },
    ]);
    const req = L.eraseRecord({ p: 'deletionRequests/rq1', d: { pseudonym: 'S001', authUid: 'u1', status: 'done', source: 'consent-withdrawal' } }, done);
    assert.deepEqual(req.d, { status: 'done', source: 'consent-withdrawal', namedAccount: true });
    const audit = L.eraseRecord({ p: 'erasureAudit/rq1', d: { requestId: 'rq1', pseudonym: 'S001', authUid: null, phase: 'purged', purgeCounts: { events: 3 } } }, done);
    assert.deepEqual(audit.d, { requestId: 'rq1', phase: 'purged', purgeCounts: { events: 3 }, namedAccount: false });
    const flagged = L.eraseRecord({ p: 'erasureAudit/rq1', d: { requestId: 'rq1', pseudonym: 'S001', namedAccount: true } }, done);
    assert.equal(flagged.d.namedAccount, true, 'a flag the processor recorded is kept');
    const bare = { p: 'erasureAudit/rq1', d: { requestId: 'rq1', phase: 'purged', namedAccount: true } };
    assert.equal(L.eraseRecord(bare, done), bare, 'a record already without the pair is left as it is');
    const pending = { p: 'deletionRequests/rq2', d: { pseudonym: 'S002', authUid: 'u2', status: 'marked' } };
    assert.equal(L.eraseRecord(pending, done), pending, 'a cancellable erasure keeps its pair');
    assert.deepEqual(L.eraseRecord({ p: 'teams/T002', d: { name: 'Team B', captainId: 'S001' } }, done).d,
        { name: 'Team B', captainId: null });
    const other = { p: 'teams/T003', d: { captainId: 'S002' } };
    assert.equal(L.eraseRecord(other, done), other, 'another pupil\'s captaincy is kept');
});

test('no erased learner is written by a later backup either', async () => {
    const s = seed();
    s['erasureAudit/rq1'] = { requestId: 'rq1', pseudonym: 'S001', authUid: 'u1', phase: 'purged' };
    const db = new FakeDb(s);
    const out = folder();
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 1,
        'Firestore still holds S001\'s events here, so the count check differs');
    for (const [, bytes] of allBytes(out)) assert.ok(!bytes.includes(Buffer.from('Eleni')));
    const { docs } = setDocs(out);
    assert.ok(!JSON.stringify([...docs]).includes('Eleni'));
});

test('the erasure cascade is the one the purge uses', () => {
    const list = (src, name) => {
        const m = src.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
        assert.ok(m, `${name} moved`);
        return m[1];
    };
    const pairs = (body) => [...body.matchAll(/collection:\s*'([^']+)',\s*keyField:\s*'([^']+)'/g)].map((x) => `${x[1]}:${x[2]}`);
    const quoted = (body) => [...body.matchAll(/'([^']+)'/g)].map((x) => x[1]);
    const mine = L.CASCADE.map((c) => `${c.collection}:${c.keyField}`);
    const f = 'scripts/process-deletion-requests.mjs';
    const src = read(f);
    assert.deepEqual(pairs(list(src, 'CASCADE')), mine, `${f} CASCADE`);
    assert.deepEqual(quoted(list(src, 'UID_KEYED')), L.UID_KEYED, `${f} UID_KEYED`);
});

test('a restore writes only to the emulator, as a demo- project, and reads back what it wrote', async () => {
    const db = new FakeDb(seed());
    const out = folder();
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 0);
    const env = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' };
    const target = new FakeDb();
    const restore = (args, e) => quiet(() => S.main(args, e, io(target)));
    await assert.rejects(restore(['--out', out, '--restore', 'latest', '--project', 'ar-vet'], env), /demo- project/);
    await assert.rejects(restore(['--out', out, '--restore', 'latest'], {}), /emulator/);
    await assert.rejects(restore(['--out', out, '--restore', 'latest'], { FIRESTORE_EMULATOR_HOST: 'firestore.googleapis.com:443' }), /this computer/);
    const r = await restore(['--out', out, '--restore', 'latest'], env);
    assert.equal(r.code, 0, r.lines.join('\n'));
    assert.equal(target.docs.size, db.docs.size - 1, 'everything but secureSettings');
    assert.equal(target.docs.get('settings/app').at.toMillis(), Date.parse('2026-11-01T00:00:00Z'));
    assert.equal(target.docs.get('teams/T001').members.length, 2);
    await assert.rejects(restore(['--out', out, '--restore', 'latest'], env), /already holds/, 'never into a used emulator');
});

test('the backup folder is refused inside the repository, and the project is always named', async () => {
    const db = new FakeDb(seed());
    await assert.rejects(run(['--project', 'ar-vet', '--out', resolve(repo, 'backups')], db), /inside the repository/);
    await assert.rejects(run(['--project', 'ar-vet', '--out', folder(), '--identity-out', resolve(repo, 'tests', 'x')], db), /inside the repository/);
    await assert.rejects(run(['--out', folder()], db), /Name the project/);
    const out = folder();
    assert.equal((await run(['--project', 'ar-vet', '--out', out], db)).code, 0);
    await assert.rejects(run(['--project', 'ar-vet-px', '--out', out], db), /backs up "ar-vet"/);
    await assert.rejects(run(['--project', 'ar-vet', '--out', out], db, { prompt: async () => 'not the passphrase' }), /wrong passphrase/);
    assert.match(L.cloudSyncWarning('/Users/x/Library/Mobile Documents/backup') || '', /cloud-synced/);
    // The live read refuses the emulator unless the project is a demo- one.
    await assert.rejects(S.main(['--project', 'ar-vet', '--out', folder()], { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' },
        { prompt: async () => PASS, kdf: FAST_KDF }), /would read the emulator/);
});

test('retention keeps about three months, and never the newest backup', () => {
    const day = 86400000;
    const now = Date.parse('2026-12-01T00:00:00Z');
    const at = (d) => new Date(now - d * day).toISOString();
    const sets = [{ id: 'a', completedAt: at(200) }, { id: 'b', completedAt: at(100) }, { id: 'c', completedAt: at(10) }, { id: 'd' }];
    assert.deepEqual(L.setsToPrune(sets, 92, now).map((s) => s.id), ['a', 'b']);
    assert.deepEqual(L.setsToPrune([{ id: 'only', completedAt: at(400) }], 92, now), []);
    assert.equal(L.DEFAULT_KEEP_DAYS, 92);
});

test('backups never go to GitHub: no workflow runs the script, and git ignores its files', () => {
    const dir = resolve(repo, '.github/workflows');
    for (const f of readdirSync(dir)) assert.ok(!read(`.github/workflows/${f}`).includes('backup-firestore'), `${f} runs the backup`);
    const ignore = read('.gitignore');
    for (const p of ['*.jsonl.enc', 'state.enc', 'manifest.enc']) assert.ok(ignore.includes(p), `.gitignore lacks ${p}`);
    const deploy = read('docs/DEPLOY.md');
    const sec = deploy.slice(deploy.indexOf('## Monthly backup'));
    assert.ok(deploy.includes('## Monthly backup'), 'DEPLOY.md has the section');
    assert.match(sec, /10:00/); assert.match(sec, /ethics approval/); assert.match(sec, /three months/);
    assert.match(sec, /not GitHub/i);
});
