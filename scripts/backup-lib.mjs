/**
 * backup-lib.mjs — the parts of scripts/backup-firestore.mjs that need no
 * network: the file format, the encryption, the read plan with its budget and
 * cursor, the identity split, erasure re-application, retention and restore.
 *
 * Everything that touches Firestore goes through a `db` handed in by the
 * caller (the Admin SDK's, or a fake in tests/unit/backup-firestore.test.mjs),
 * and the Firestore value classes through `types`, so importing this module
 * reads, writes and connects nothing.
 *
 * ON DISK (all under a folder outside the repository):
 *
 *   backup.json                  plain: format, project, scrypt salt and a
 *                                check value; no data, no passphrase
 *   state.enc                    the cursor, the sets and the event chunks
 *   events/<seq>.jsonl.enc       shared event chunks, with account fields
 *                                in events/identity-<seq>.jsonl.enc
 *   sets/<id>/research/*.enc     every other collection, read in full per set
 *   sets/<id>/identity/*.enc     names, e-mails, account uids and the
 *                                pseudonym <-> account link (IDENTITY below),
 *                                under --identity-out when given
 *
 * Each .enc file is gzip'd JSONL, one document per line as {p: path, d: data},
 * sealed with AES-256-GCM under a key derived (scrypt) from the passphrase the
 * operator types; its own path is the additional authenticated data, so a file
 * moved or renamed inside the backup does not decrypt.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
    existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, rmSync, statSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { WRITER_FIELDS, isTeamReport, sessionOfReport, teamIdOf, teamReport, teamSession, teamSessionId } from './team-record.mjs';

export const FORMAT = 'marsvet-firestore-backup/1';
export const MAGIC = Buffer.from('MVBKUP01');
export const DEFAULT_BUDGET = 20000;
export const DEFAULT_KEEP_DAYS = 92;
export const MIN_PASSPHRASE = 12;
const CHECK_TEXT = 'marsvet-backup-passphrase-check';
// scrypt N=2^17, r=8, p=1 (OWASP's floor for scrypt): ~128 MiB, under a second.
export const KDF_DEFAULT = { name: 'scrypt', N: 2 ** 17, r: 8, p: 1 };
const PAGE = 300;

/** The append-only collection, read by server time after its first full read. */
export const EVENTS = 'events';
/**
 * Every writer stamps one of these with the server's time: firebase-service.js
 * `savedAt`, the hub's condition_assigned events `timestamp`, and `syncedAt`
 * (no code in ar-app/ writes it now). A Timestamp-typed range never matches the
 * ISO strings some events carry in `timestamp`, so the three queries together
 * reach every event the app writes; the count check after each pass says so.
 */
export const EVENT_TIME_FIELDS = ['savedAt', 'timestamp', 'syncedAt'];
/** How far behind the server's read time a pass starts the next one. */
export const OVERLAP_MS = 5 * 60 * 1000;

/**
 * Identity data, written to identity/ so it can be stored more tightly:
 * the minors' names and e-mails (students, deletedStudents, users, and the
 * teams' members/roster fields), the account <-> S### reservations
 * (studentIdClaims), the pseudonym registry (pseudonymised_ids, whose old
 * docs can carry typed names in internalId), the teachers' own names and
 * e-mails, the erasure records that pair a pseudonym with an account, and the
 * events an erasure holds back whole (erasureHeld).
 */
export const IDENTITY_COLLECTIONS = [
    'students', 'deletedStudents', 'users', 'studentIdClaims', 'teachers',
    'pseudonymised_ids', 'deletionRequests', 'erasureAudit', 'consentRecords', 'teacherConditions',
    'erasureHeld',
];
/** Collections split field by field: these fields go to identity/, the rest to research/. */
export const IDENTITY_FIELDS = {
    teams: ['members', 'roster'],
    sessions: ['userId'],
    events: ['userId', 'assignedBy'],
    teamDrafts: ['writerUid'],
    gradingDecisions: ['gradedBy'],
    classSessions: ['teacherEmail'],
};
/**
 * Not backed up. secureSettings holds the teacher-activation PIN's hash, a
 * secret a restore has no use for: set it again with set-teacher-pin.mjs.
 */
export const SKIP_COLLECTIONS = ['secureSettings'];
/** Collections whose documents have subcollections worth keeping. */
export const SUBCOLLECTION_PARENTS = ['researchArchive'];

// ---- erasure cascade: KEEP IN SYNC with scripts/process-deletion-requests.mjs
// (tests/unit/backup-firestore.test.mjs compares them).
export const CASCADE = [
    { collection: 'events',                 keyField: 'participantId' },
    { collection: 'sessions',               keyField: 'participantId' },
    { collection: 'consents',               keyField: 'pseudonym' },
    { collection: 'questionnaires',         keyField: 'studentId' },
    { collection: 'paper_micro_surveys',    keyField: 'studentId' },
    { collection: 'diagnosticResults',      keyField: 'pseudonym' },
    { collection: 'writingSubmissions',     keyField: 'pseudonym' },
    { collection: 'help-requests',          keyField: 'studentId' },
    { collection: 'erasureHeld',            keyField: 'participantId' },
    { collection: 'pseudonymised_ids',      keyField: 'pseudoId' },
];
export const UID_KEYED = ['users', 'students', 'studentIdClaims'];
export const TAGGED_COLLECTIONS = [...CASCADE.map((c) => c.collection), ...UID_KEYED];

export class BackupError extends Error {}

// ---- paths -----------------------------------------------------------------

/** A path relative to a root, always with forward slashes (it is the AAD). */
export function relPath(root, file) {
    return relative(root, file).split(sep).join('/');
}

/**
 * Folders that sync to a personal cloud drive. Only a warning: the place the
 * ethics approval names may be an institutional drive of the same make.
 */
export function cloudSyncWarning(p) {
    const m = /(Dropbox|Google ?Drive|My Drive|OneDrive|iCloud|Mobile Documents|Box Sync|pCloud|MEGA)/i.exec(p);
    return m ? `${p} looks like a cloud-synced folder (${m[1]}). Keep backups only where the ethics approval says, in the EU, never on a personal cloud drive.` : null;
}

// ---- encryption ------------------------------------------------------------

export function deriveKey(passphrase, kdf) {
    if (!kdf || kdf.name !== 'scrypt') throw new BackupError('unknown key derivation in backup.json');
    const salt = Buffer.from(kdf.salt, 'base64');
    return scryptSync(String(passphrase).normalize('NFC'), salt, 32,
        { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * kdf.N * kdf.r + 1024 * 1024 });
}

/** Seal bytes: MAGIC | iv(12) | tag(16) | ciphertext. `aad` is the file's relative path. */
export function seal(key, plain, aad) {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(aad, 'utf8'));
    const body = Buffer.concat([c.update(plain), c.final()]);
    return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

export function open(key, sealed, aad) {
    if (sealed.length < MAGIC.length + 28 || !timingSafeEqual(sealed.subarray(0, MAGIC.length), MAGIC)) {
        throw new BackupError(`${aad} is not a backup file`);
    }
    const iv = sealed.subarray(8, 20);
    const tag = sealed.subarray(20, 36);
    const d = createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(Buffer.from(aad, 'utf8'));
    d.setAuthTag(tag);
    try {
        return Buffer.concat([d.update(sealed.subarray(36)), d.final()]);
    } catch (e) {
        throw new BackupError(`${aad} does not decrypt: wrong passphrase, or the file was changed or moved`);
    }
}

/** Write atomically: a crash leaves the old file or the new one, never half. */
export function writeAtomic(file, bytes) {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    writeFileSync(tmp, bytes, { mode: 0o600 });
    renameSync(tmp, file);
}

export function writeSealedJson(key, root, file, value) {
    writeAtomic(file, seal(key, gzipSync(JSON.stringify(value)), relPath(root, file)));
}
export function readSealedJson(key, root, file) {
    return JSON.parse(gunzipSync(open(key, readFileSync(file), relPath(root, file))).toString('utf8'));
}
export function writeRecords(key, root, file, records) {
    const text = records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '');
    writeAtomic(file, seal(key, gzipSync(text), relPath(root, file)));
}
export function readRecords(key, root, file) {
    const text = gunzipSync(open(key, readFileSync(file), relPath(root, file))).toString('utf8');
    return text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

// ---- backup.json: the passphrase check -------------------------------------

export function createConfig(passphrase, project, kdf = KDF_DEFAULT) {
    if (String(passphrase).length < MIN_PASSPHRASE) {
        throw new BackupError(`the passphrase must be at least ${MIN_PASSPHRASE} characters`);
    }
    const full = { ...kdf, salt: randomBytes(16).toString('base64') };
    const key = deriveKey(passphrase, full);
    const check = seal(key, Buffer.from(CHECK_TEXT), 'backup.json').toString('base64');
    return { config: { format: FORMAT, project, createdAt: new Date().toISOString(), kdf: full, check }, key };
}

export function unlock(config, passphrase) {
    if (!config || config.format !== FORMAT) throw new BackupError('backup.json is not a backup of this format');
    const key = deriveKey(passphrase, config.kdf);
    let text;
    try { text = open(key, Buffer.from(config.check, 'base64'), 'backup.json').toString(); } catch (e) {
        throw new BackupError('wrong passphrase for this backup folder');
    }
    if (text !== CHECK_TEXT) throw new BackupError('wrong passphrase for this backup folder');
    return key;
}

// ---- values: Firestore types <-> JSON --------------------------------------

/**
 * JSON for a Firestore value. Plain strings, numbers, booleans, null, arrays
 * and maps stay as they are, so erasure re-application reads the encoded form
 * directly; the other types become {"__t": kind, ...}, and a real map that
 * happens to have a "__t" key is wrapped so it cannot be mistaken for one.
 */
export function encodeValue(v, types) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? v : { __t: 'num', v: String(v) };
    if (Array.isArray(v)) return v.map((x) => encodeValue(x, types));
    if (types.Timestamp && v instanceof types.Timestamp) return { __t: 'ts', s: v.seconds, n: v.nanoseconds };
    if (types.GeoPoint && v instanceof types.GeoPoint) return { __t: 'geo', lat: v.latitude, lng: v.longitude };
    if (types.DocumentReference && v instanceof types.DocumentReference) return { __t: 'ref', p: v.path };
    if (v instanceof Uint8Array) return { __t: 'bytes', b64: Buffer.from(v).toString('base64') };
    if (typeof v === 'object') {
        const out = {};
        for (const [k, x] of Object.entries(v)) out[k] = encodeValue(x, types);
        return Object.prototype.hasOwnProperty.call(v, '__t') ? { __t: 'map', v: out } : out;
    }
    throw new BackupError(`cannot back up a value of type ${typeof v}`);
}

export function decodeValue(v, types, db) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map((x) => decodeValue(x, types, db));
    switch (v.__t) {
        case 'ts': return new types.Timestamp(v.s, v.n);
        case 'geo': return new types.GeoPoint(v.lat, v.lng);
        case 'ref': return db.doc(v.p);
        case 'bytes': return Buffer.from(v.b64, 'base64');
        case 'num': return Number(v.v);
        case 'map': {
            const out = {};
            for (const [k, x] of Object.entries(v.v)) out[k] = decodeValue(x, types, db);
            return out;
        }
        default: {
            const out = {};
            for (const [k, x] of Object.entries(v)) out[k] = decodeValue(x, types, db);
            return out;
        }
    }
}

/** Milliseconds of an encoded Timestamp, or null. */
export function tsMillis(v) {
    return v && v.__t === 'ts' ? v.s * 1000 + Math.floor(v.n / 1e6) : null;
}

// ---- identity split --------------------------------------------------------

export const collectionOf = (path) => String(path).split('/')[0];
export const docIdOf = (path) => String(path).split('/')[1];

/** One document -> its research record and/or its identity record. */
export function splitRecord(rec) {
    const coll = collectionOf(rec.p);
    if (IDENTITY_COLLECTIONS.includes(coll) || rec.p === 'settings/conditionAssignments') {
        return { identity: rec, research: null };
    }
    const fields = rec.p.split('/').length === 2 ? IDENTITY_FIELDS[coll] : null;
    if (!fields || !rec.d || typeof rec.d !== 'object') return { research: rec, identity: null };
    const research = {};
    const identity = {};
    for (const [k, v] of Object.entries(rec.d)) (fields.includes(k) ? identity : research)[k] = v;
    // Both halves need the same erasure keys when processed in separate files.
    if ((coll === 'sessions' || coll === EVENTS) && Object.keys(identity).length) {
        if (rec.d.participantId) identity.participantId = rec.d.participantId;
        if (rec.d._erasureRequestId) identity._erasureRequestId = rec.d._erasureRequestId;
    }
    return {
        research: { p: rec.p, d: research },
        identity: Object.keys(identity).length ? { p: rec.p, d: identity, merge: true } : null,
    };
}

// ---- erasure re-application ------------------------------------------------

/**
 * The erasures whose purge has run: erasureAudit docs in phase 'purged'.
 * A 'marked' erasure is still in its grace window and may be cancelled, so
 * backups keep its documents (tagged _erasurePending, as Firestore does).
 */
export function completedErasures(auditDocs) {
    return auditDocs
        .filter((a) => a && a.phase === 'purged')
        .map((a) => ({
            requestId: a.requestId || a.id, pseudonym: a.pseudonym || null, authUid: a.authUid || null,
            // A paper code comes from the class and the name, so what was
            // answered under it after the purge is not what was erased.
            ...(/^P_/.test(a.pseudonym) && a.purgedAt && a.purgedAt.toMillis ? { until: new Date(a.purgedAt.toMillis()).toISOString() } : {}),
        }));
}

/**
 * The team reports among the events of erased students, which stay as the
 * team's (team-record.mjs): session id -> the team's session that takes its
 * place, or null where that one is in the files already. The sessions and the
 * events of a backup lie in different files, and a pass that stopped half way
 * has changed some of them, so all of them are read first.
 *
 * A report that came in after the purge can have no session anywhere: the
 * team's is made from the report and its team, as the erasure job does
 * (keepTeamReport). It stands under its own id, and eraseRecords adds it.
 */
export function teamReportSessions(records, erasures) {
    const pseudos = new Set(erasures.map((e) => e.pseudonym).filter(Boolean));
    const sessions = new Map(), reports = new Map(), changed = new Set(), there = new Set();
    const teams = new Map(), kept = new Map();
    for (const { p, d, merge } of pseudos.size ? records : []) {
        const [coll, id, more] = p.split('/');
        if (merge || more || !d || typeof d !== 'object') continue;
        if (coll === 'teams') teams.set(id, d);
        else if (d.teamRecord === true) {
            if (coll === 'sessions') there.add(id);
            else { changed.add(d.sessionId); kept.set(d.sessionId, d); }
        } else if (!pseudos.has(d.participantId)) continue;
        else if (coll === 'sessions') sessions.set(id, d);
        else if (coll === EVENTS && isTeamReport(d)) {
            reports.set(d.sessionId, reports.get(d.sessionId) || teamIdOf(d));
            kept.set(teamSessionId(d.sessionId), d);
        }
    }
    const out = new Map();
    for (const [id, d] of sessions) {
        if (!reports.has(id) && !changed.has(teamSessionId(id))) continue;
        const team = teamSession(id, d, reports.get(id));
        if (team) out.set(id, team);
    }
    for (const id of reports.keys()) if (!out.has(id) && there.has(teamSessionId(id))) out.set(id, null);
    for (const team of out.values()) if (team) there.add(team.sessionId);
    for (const [id, d] of kept) {
        const teamId = teamIdOf(d);
        const team = there.has(id) ? null : teamSession(id, sessionOfReport(d, teams.get(teamId) || null), teamId);
        if (team) out.set(id, { ...team, sessionId: id });
    }
    return out;
}

/**
 * Apply every completed erasure to one record, the way the purge did to
 * Firestore (process-deletion-requests.mjs): drop what the cascade deletes,
 * strip what the redactors strip, keep a team's report without the student
 * (`reports` from teamReportSessions; a report that names its team needs none:
 * a late one is read from Firestore before the erasure job has seen it).
 * Returns the record (possibly changed) or null when it must go.
 */
export function eraseRecord(rec, erasures, reports = new Map()) {
    if (!erasures.length) return rec;
    const parts = rec.p.split('/');
    const coll = parts[0];
    const top = parts.length === 2;
    let d = rec.d;
    if (!top || !d || typeof d !== 'object') return rec;
    const ids = new Set(erasures.map((e) => e.requestId));
    const pseudos = new Set(erasures.filter((e) => !(e.until && d.timestamp > e.until)).map((e) => e.pseudonym).filter(Boolean));
    const uids = new Set(erasures.map((e) => e.authUid).filter(Boolean));

    if (TAGGED_COLLECTIONS.includes(coll) && ids.has(d._erasureRequestId)) return null;
    const cascade = CASCADE.find((c) => c.collection === coll);
    if (cascade && pseudos.has(d[cascade.keyField])) {
        // The identity half of a record (splitRecord) goes in any case.
        if (rec.merge) return null;
        if (coll === EVENTS && isTeamReport(d) && (reports.has(d.sessionId) || teamIdOf(d))) return { ...rec, d: teamReport(d, pseudos) };
        const team = coll === 'sessions' && reports.get(parts[1]);
        return team ? { ...rec, p: `sessions/${team.sessionId}`, d: team } : null;
    }
    if (UID_KEYED.includes(coll) && uids.has(parts[1])) return null;

    let changed = false;
    const copy = () => { if (!changed) { d = JSON.parse(JSON.stringify(d)); changed = true; } };

    if (coll === 'teams' && Array.isArray(d.members)) {
        const leaving = d.members.filter((m) => m && pseudos.has(m.id));
        if (leaving.length) {
            copy();
            const plain = (e) => String(e || '').trim().toLowerCase();
            const emails = leaving.map((m) => plain(m.email)).filter(Boolean);
            d.members = d.members.filter((m) => !(m && pseudos.has(m.id)));
            if (Array.isArray(d.roster)) d.roster = d.roster.filter((e) => !emails.includes(plain(e)));
        }
    }
    // The purge hands the captaincy on. A backup keeps the members apart from
    // the rest of the team (IDENTITY_FIELDS), so it cannot tell who is next:
    // the team keeps no captain, which the app reads as an ordinary team.
    if (coll === 'teams' && pseudos.has(d.captainId)) { copy(); d.captainId = null; }
    // The erasure's own records keep what shows it was done, not the pair
    // (unlinkFinishedErasures in process-deletion-requests.mjs). The backup
    // reads the pair from Firestore, never from its own copies.
    if ((coll === 'deletionRequests' || coll === 'erasureAudit') && ids.has(parts[1])) {
        if (d.pseudonym != null || d.authUid != null) {
            copy();
            if (typeof d.namedAccount !== 'boolean') d.namedAccount = !!d.authUid;
            delete d.pseudonym; delete d.authUid;
        }
        if (d.lastError || d.errorMessage || d.failures) {
            copy();
            delete d.lastError; delete d.errorMessage; delete d.failures;
        }
        for (const [k, v] of Object.entries(d.counts || {})) {
            if (typeof v === 'string') { copy(); delete d.counts[k]; }
        }
    }
    if (coll === 'questionnaires' && pseudos.has(d.paperStudentId)) { copy(); delete d.paperStudentId; }
    if (coll === 'paperProgress') {
        const holds = (s) => (s && typeof s === 'object') ? pseudos.has(s.id) : pseudos.has(s);
        if (Array.isArray(d.students) && d.students.some(holds)) { copy(); d.students = d.students.filter((s) => !holds(s)); }
        if (d.weeks && typeof d.weeks === 'object') {
            for (const w of Object.keys(d.weeks)) {
                const wk = d.weeks[w];
                if (!wk || typeof wk !== 'object') continue;
                for (const p of pseudos) if (Object.prototype.hasOwnProperty.call(wk, p)) { copy(); delete d.weeks[w][p]; }
            }
        }
    }
    if (coll === 'roleRotationHistory' && d.roles && typeof d.roles === 'object') {
        for (const r of Object.keys(d.roles)) if (pseudos.has(d.roles[r])) { copy(); delete d.roles[r]; }
    }
    if (coll === 'teamShares' && d.shares && typeof d.shares === 'object') {
        for (const r of Object.keys(d.shares)) if (d.shares[r] && pseudos.has(d.shares[r].by)) { copy(); delete d.shares[r]; }
    }
    if ((coll === 'sessions' || coll === EVENTS) && uids.has(d.userId)) { copy(); delete d.userId; }
    if (coll === EVENTS && d.data && pseudos.has(d.data.recorderStudentId)) {
        copy();
        d.data.recorderStudentId = 'erased';
        for (const field of WRITER_FIELDS) delete d.data[field];
    }
    if (coll === 'teamDrafts' && uids.has(d.writerUid)) { copy(); delete d.writerUid; }
    if (coll === 'pendingSubmissions') {
        for (const field of ['recorderStudentId', 'finalizedBy']) {
            if (pseudos.has(d[field]) || uids.has(d[field])) { copy(); delete d[field]; }
        }
        if (ids.has(d._erasureRequestId)) {
            copy();
            delete d._erasurePending; delete d._erasureRequestId; delete d._erasureMarkedAt;
        }
    }
    if (coll === 'deletedStudents' && uids.has(parts[1]) && ('name' in d || 'email' in d)) {
        copy(); delete d.name; delete d.email;
    }
    return changed ? { ...rec, d } : rec;
}

/** Erase within one record list. Returns { records, dropped, changed }. */
export function eraseRecords(records, erasures, reports) {
    let dropped = 0, changed = 0;
    const out = [];
    for (const r of records) {
        const e = eraseRecord(r, erasures, reports);
        if (e === null) { dropped++; continue; }
        if (e !== r) changed++;
        out.push(e);
        // The session that teamReportSessions made for a late report, once.
        const made = reports && e.p.startsWith(EVENTS + '/') && e.d && e.d.teamRecord === true && reports.get(e.d.sessionId);
        if (made) { out.push({ p: `sessions/${made.sessionId}`, d: made }); reports.delete(made.sessionId); changed++; }
    }
    return { records: out, dropped, changed };
}

// ---- state -----------------------------------------------------------------

export function emptyState(project) {
    return {
        format: FORMAT, project,
        current: null,           // the set being read
        sets: [],                // finished sets, oldest first
        events: { fullDone: false, full: null, highWater: null, pass: null, chunks: [], nextSeq: 1 },
        lastErasurePass: null,
        identitySeparate: false,
    };
}

export function newSetId(now = new Date()) {
    return now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

// ---- reading, within the budget ---------------------------------------------

/** Counts reads the way Firestore bills them: one per document, one for an empty query. */
export class Budget {
    constructor(limit) { this.limit = limit; this.used = 0; }
    get left() { return Math.max(0, this.limit - this.used); }
    charge(docs) { this.used += Math.max(1, docs); }
    page() { return Math.min(PAGE, this.left); }
}

function toRecord(doc, types) {
    return { p: doc.ref.path, d: encodeValue(doc.data(), types) };
}

/**
 * Read one collection by document id from `cursor` on, as far as the budget
 * goes. Returns { records, cursor, done, readTime } (the server's time of the
 * first page, in ms). Subcollections of
 * SUBCOLLECTION_PARENTS are read in full with their parent.
 */
export async function readCollectionPage(db, deps, name, cursor, budget) {
    const { FieldPath, types } = deps;
    const records = [];
    let done = false;
    let readTime = null;
    while (budget.left > 0) {
        const limit = budget.page();
        let q = db.collection(name).orderBy(FieldPath.documentId()).limit(limit);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        budget.charge(snap.docs.length);
        if (readTime == null && snap.readTime) readTime = snap.readTime.toMillis();
        for (const doc of snap.docs) {
            records.push(toRecord(doc, types));
            if (SUBCOLLECTION_PARENTS.includes(name)) records.push(...await readSubtree(doc.ref, types, budget));
            cursor = doc.id;
        }
        if (snap.docs.length < limit) { done = true; break; }
    }
    return { records, cursor, done, readTime };
}

async function readSubtree(ref, types, budget) {
    const out = [];
    const subs = await ref.listCollections();
    budget.charge(0);
    for (const sub of subs) {
        const snap = await sub.get();
        budget.charge(snap.docs.length);
        for (const doc of snap.docs) {
            out.push(toRecord(doc, types));
            out.push(...await readSubtree(doc.ref, types, budget));
        }
    }
    return out;
}

/**
 * Events after their first full read: every document whose server-time field
 * is later than `pass.since`, field by field, resuming from `pass.cursors`.
 * Returns { records, done } and advances pass in place.
 */
export async function readEventsIncrement(db, deps, pass, budget) {
    const { FieldPath, types } = deps;
    const records = [];
    const since = new types.Timestamp(Math.floor(pass.since / 1000), (pass.since % 1000) * 1e6);
    for (const field of EVENT_TIME_FIELDS) {
        if (pass.doneFields.includes(field)) continue;
        for (;;) {
            if (budget.left <= 0) return { records, done: false };
            const limit = budget.page();
            let q = db.collection(EVENTS).where(field, '>', since)
                .orderBy(field).orderBy(FieldPath.documentId()).limit(limit);
            const c = pass.cursors[field];
            if (c) q = q.startAfter(new types.Timestamp(c.s, c.n), c.id);
            const snap = await q.get();
            budget.charge(snap.docs.length);
            if (pass.startedAt == null && snap.readTime) pass.startedAt = snap.readTime.toMillis();
            for (const doc of snap.docs) {
                const rec = toRecord(doc, types);
                records.push(rec);
                const t = rec.d[field];
                pass.cursors[field] = { s: t.s, n: t.n, id: doc.id };
            }
            if (snap.docs.length < limit) { pass.doneFields.push(field); break; }
        }
    }
    return { records, done: true };
}

// ---- retention -------------------------------------------------------------

/** Finished sets older than keepDays, never the newest one. */
export function setsToPrune(sets, keepDays, now = Date.now()) {
    const done = sets.filter((s) => s.completedAt);
    if (done.length <= 1) return [];
    const newest = done[done.length - 1];
    return done.filter((s) => s !== newest && now - Date.parse(s.completedAt) > keepDays * 86400000);
}

// ---- walking the files a backup holds --------------------------------------

// Check every set, including one paused at the read limit.
export function requireIdentityFiles(state, out, identityRoot) {
    if (state.identitySeparate && !identityRoot) {
        throw new BackupError('Pass --identity-out for this backup. Δώστε τον φάκελο στοιχείων ταυτότητας με --identity-out.');
    }
    const roots = identityRoot ? [out, identityRoot] : [out];
    const parts = [...state.sets, state.current].filter(Boolean).flatMap((set) => set.files.identity);
    for (const chunk of state.events.chunks) if (chunk.identityFile) parts.push(chunk.identityFile);
    for (const part of parts) {
        if (!roots.some((root) => existsSync(join(root, part)) && statSync(join(root, part)).isFile())) {
            throw new BackupError(`Missing identity file ${part}. Check --identity-out. Λείπει αρχείο στοιχείων ταυτότητας. Ελέγξτε τον φάκελο --identity-out.`);
        }
    }
}

/** Every sealed data file: [{ root, file }], events and both trees of every set. */
export function dataFiles(out, identityRoot) {
    const files = [];
    const walk = (root, dir) => {
        if (!existsSync(dir)) return;
        for (const name of readdirSync(dir)) {
            const f = join(dir, name);
            if (statSync(f).isDirectory()) walk(root, f);
            else if (name.endsWith('.jsonl.enc')) files.push({ root, file: f });
        }
    };
    walk(out, join(out, 'events'));
    walk(out, join(out, 'sets'));
    if (identityRoot !== out) {
        walk(identityRoot, join(identityRoot, 'sets'));
        walk(identityRoot, join(identityRoot, 'events'));
    }
    return files;
}

/**
 * Re-apply every completed erasure to every file the backup keeps. A file is
 * rewritten only when something in it changed. Returns per-run totals.
 */
export function applyErasuresToFiles(key, files, erasures) {
    let dropped = 0, changed = 0, rewritten = 0;
    const reports = teamReportSessions((function* () {
        if (!erasures.some((e) => e.pseudonym)) return;
        for (const { root, file } of files) yield* readRecords(key, root, file);
    })(), erasures);
    for (const { root, file } of files) {
        const recs = readRecords(key, root, file);
        const r = eraseRecords(recs, erasures, reports);
        if (r.dropped || r.changed) {
            writeRecords(key, root, file, r.records);
            dropped += r.dropped; changed += r.changed; rewritten++;
        }
    }
    return { files: files.length, rewritten, dropped, changed };
}

export function removeSetFolders(out, identityRoot, setId) {
    for (const root of new Set([out, identityRoot])) {
        const dir = join(root, 'sets', setId);
        if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    }
}

// ---- restore ---------------------------------------------------------------

/**
 * The documents of one set, as they stood when it finished: the set's own
 * files plus the event chunks written up to then. Later lines win, so a
 * document read twice (a resumed page, an overlapping event pass) appears once.
 */
export function collectSet(key, out, identityRoot, set, state, { identity = true } = {}) {
    const docs = new Map();
    const merges = new Map();
    const take = (root, file) => {
        for (const row of readRecords(key, root, file)) {
            const r = identity ? row : splitRecord(row).research;
            if (!r) continue;
            if (r.merge) merges.set(r.p, { ...(merges.get(r.p) || {}), ...r.d });
            else docs.set(r.p, r.d);
        }
    };
    const takeIdentity = (f) => {
        const root = existsSync(join(identityRoot, f)) ? identityRoot : out;
        if (!existsSync(join(root, f))) throw new BackupError(`identity file ${f} is missing under ${identityRoot}`);
        take(root, join(root, f));
    };
    for (const c of state.events.chunks.filter((c) => c.seq <= set.eventsThroughSeq)) {
        take(out, join(out, c.file));
        if (identity && c.identityFile) takeIdentity(c.identityFile);
    }
    for (const f of set.files.research) take(out, join(out, f));
    if (identity) {
        for (const f of set.files.identity) takeIdentity(f);
        for (const [p, d] of merges) if (docs.has(p)) docs.set(p, { ...docs.get(p), ...d });
    }
    return docs;
}

/** True only for a target a restore may write: the emulator, as a demo- project. */
export function restoreTargetOk(projectId, env) {
    if (!/^demo-[a-z0-9-]+$/.test(projectId || '')) {
        return { ok: false, reason: `a restore writes only to a demo- project on the emulator; "${projectId}" is not one` };
    }
    if (!env.FIRESTORE_EMULATOR_HOST) {
        return { ok: false, reason: 'a restore writes only to the Firestore emulator: set FIRESTORE_EMULATOR_HOST' };
    }
    if (!/^(127\.0\.0\.1|localhost|\[::1\]|::1)(:\d+)?$/.test(env.FIRESTORE_EMULATOR_HOST)) {
        return { ok: false, reason: `FIRESTORE_EMULATOR_HOST must be this computer (127.0.0.1:<port>), not ${env.FIRESTORE_EMULATOR_HOST}` };
    }
    return { ok: true };
}
