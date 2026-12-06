/**
 * The research archive without Firebase: what a study folder must hold, how
 * its files are checked, and the documents and hashes that
 * scripts/import-research-archive.mjs writes and reads back.
 * docs/RESEARCH_ARCHIVE.md describes the archive for people.
 *
 * A study folder lives outside the repository. It holds one
 * `<STUDY>_import_manifest.json` and the CSV files the manifest lists, each
 * with its table, primary key, columns, row count and SHA-256. A study can be
 * imported once it has an entry in STUDIES below: the tables it must have,
 * the subcollection and document id of each table's rows, which columns hold
 * whole numbers, the codebook tab that describes each table, and the study's
 * protocol checks.
 *
 * Layout written to Firestore:
 *   researchArchive/{studyId}                 manifest metadata, file hashes,
 *                                             schema version, import time
 *   researchArchive/{studyId}/{sub}/{docId}   one document per CSV row
 */

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

export const ARCHIVE_COLLECTION = 'researchArchive';
export const SCHEMA_VERSION = 1;
// Firestore commits at most 500 writes per batch.
export const MAX_BATCH = 500;
export const RESEARCH_PROJECT_ID = 'ar-vet';
export const EMULATOR_DEFAULT_PROJECT_ID = 'demo-ar-vet';

/** A check that stops the import before anything is written. Exit code 1. */
export class ArchiveError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ArchiveError';
        this.exitCode = 1;
    }
}

// ─── CSV ────────────────────────────────────────────────────────────────────

/**
 * RFC 4180 records with LF line ends, as the manifests declare: fields
 * separated by commas, a field in double quotes may hold commas, line breaks
 * and doubled quotes. A final LF ends the last record. Returns arrays of raw
 * strings; nothing is trimmed or converted.
 */
export function parseCsv(text) {
    const rows = [];
    const n = text.length;
    if (n === 0) return rows;
    let row = [];
    let i = 0;
    for (;;) {
        let field = '';
        if (text[i] === '"') {
            i++;
            for (;;) {
                if (i >= n) throw new ArchiveError(`record ${rows.length + 1}: a quoted field is never closed`);
                if (text[i] === '"') {
                    if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
                    i++;
                    break;
                }
                field += text[i++];
            }
            if (i < n && text[i] !== ',' && text[i] !== '\n') {
                throw new ArchiveError(`record ${rows.length + 1}: text after a closing quote`);
            }
        } else {
            while (i < n && text[i] !== ',' && text[i] !== '\n') {
                if (text[i] === '"') throw new ArchiveError(`record ${rows.length + 1}: a quote inside an unquoted field`);
                field += text[i++];
            }
        }
        row.push(field);
        if (i >= n) { rows.push(row); break; }
        if (text[i] === ',') { i++; continue; }
        rows.push(row);
        row = [];
        i++;
        if (i >= n) break;
    }
    return rows;
}

// ─── Hashes ─────────────────────────────────────────────────────────────────

/** JSON with every object's keys sorted, so equal data gives equal text. */
export function canonicalJson(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    return '{' + Object.keys(value).sort()
        .map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

/** SHA-256 over a subcollection's documents in id order. */
export function collectionHash(docs) {
    const h = createHash('sha256');
    const sorted = [...docs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const d of sorted) h.update(`${d.id}\t${canonicalJson(d.data)}\n`);
    return h.digest('hex');
}

export function sha256Hex(bytes) {
    return createHash('sha256').update(bytes).digest('hex');
}

// ─── Studies ────────────────────────────────────────────────────────────────

const show = (v) => (v === null || v === undefined ? 'empty' : JSON.stringify(v));
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    && !Number.isNaN(Date.parse(v + 'T00:00:00Z'))
    && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const isTime = (v) => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

/** "PX01-PX18" -> ["PX01", ..., "PX18"]; null when the range is malformed. */
export function expandCodes(spec) {
    const m = /^([A-Za-z]+)(\d+)-([A-Za-z]+)(\d+)$/.exec(String(spec || ''));
    if (!m || m[1] !== m[3] || m[2].length !== m[4].length) return null;
    const from = Number(m[2]);
    const to = Number(m[4]);
    if (to < from) return null;
    const out = [];
    for (let k = from; k <= to; k++) out.push(m[1] + String(k).padStart(m[2].length, '0'));
    return out;
}

// PX: the teacher evaluation (MIPRO 2027). Caps are the protocol's, in seconds.
const PX_TASK_CAPS = { T1: 240, T2: 120, T3: 180, T4: 240, T5: 120, T6: 120 };
const PX_TASKS = Object.keys(PX_TASK_CAPS);
const PX_RATING = /^[GP]_B[15]_\d$/;
const PX_PARTICIPANT_INTS = /^(ar_familiarity|T[1-6]_(time_s|help)|T4_team_named_s|[GP]_B[15]_\d|dur_\w+_s)$/;

function validatePX({ tables, manifest, problem }) {
    const study = manifest.study;
    const codes = expandCodes(study.participant_codes);
    if (!codes) {
        problem(`manifest: participant_codes ${show(study.participant_codes)} is not a range such as PX01-PX18`);
        return;
    }
    if (codes.length !== study.participants) {
        problem(`manifest: participant_codes give ${codes.length} codes, but participants is ${show(study.participants)}`);
    }
    const sameList = (a, b) => a.length === b.length && a.every((x, k) => x === b[k]);
    const at = (table, r) => `${table} row ${r.row} (${r.id})`;

    for (const table of ['participants', 'open_responses', 'q1_coding']) {
        const got = tables[table].map((r) => r.data.pid).sort();
        if (!sameList(got, codes)) problem(`${table}: the codes are not exactly ${study.participant_codes}`);
    }
    const grid = codes.flatMap((p) => PX_TASKS.map((t) => `${p}_${t}`)).sort();
    for (const table of ['tasks', 'task_coding']) {
        const got = tables[table].map((r) => `${r.data.pid}_${r.data.task}`).sort();
        if (!sameList(got, grid)) problem(`${table}: not one row for each code and each task T1-T6`);
    }
    const taskRows = new Map(tables.tasks.map((r) => [`${r.data.pid}_${r.data.task}`, r]));
    const first = study.sessions && study.sessions.first;
    const last = study.sessions && study.sessions.last;

    for (const r of tables.participants) {
        const d = r.data;
        const where = at('participants', r);
        // One order for every teacher, with no counterbalancing: version G after
        // the background items, version P after the tasks.
        if (d.order !== 'GP') problem(`${where}: order is ${show(d.order)}, but every teacher takes GP`);
        if (!isDate(d.session_date)) problem(`${where}: session_date ${show(d.session_date)} is not a date (YYYY-MM-DD)`);
        else if ((first && d.session_date < first) || (last && d.session_date > last)) {
            problem(`${where}: session_date ${d.session_date} is outside ${first} to ${last}`);
        }
        if (!isTime(d.session_start)) problem(`${where}: session_start ${show(d.session_start)} is not a time (HH:MM)`);
        for (const [col, v] of Object.entries(d)) {
            if (PX_RATING.test(col) && v !== null && !(Number.isInteger(v) && v >= 1 && v <= 5)) {
                problem(`${where}: ${col} is ${show(v)}, not 1 to 5 or empty`);
            }
        }
        for (const t of PX_TASKS) {
            const tr = taskRows.get(`${d.pid}_${t}`);
            if (!tr) continue;
            for (const [wide, long] of [['code', 'code'], ['time_s', 'time_s'], ['help', 'help_requests']]) {
                if (d[`${t}_${wide}`] !== tr.data[long]) {
                    problem(`${where}: ${t}_${wide} is ${show(d[`${t}_${wide}`])}, but tasks has ${long} ${show(tr.data[long])}`);
                }
            }
        }
        const t4 = taskRows.get(`${d.pid}_T4`);
        if (t4 && d.T4_team_named_s !== t4.data.team_named_s) {
            problem(`${where}: T4_team_named_s is ${show(d.T4_team_named_s)}, but tasks has ${show(t4.data.team_named_s)}`);
        }
    }

    for (const r of tables.tasks) {
        const d = r.data;
        const where = at('tasks', r);
        const cap = PX_TASK_CAPS[d.task];
        if (cap === undefined) { problem(`${where}: task ${show(d.task)} is not one of T1-T6`); continue; }
        if (d.task !== 'T4' && d.team_named_s !== null) problem(`${where}: team_named_s is for T4 only`);
        if (d.code === null) {
            if (d.time_s !== null || d.help_requests !== null) {
                problem(`${where}: no code (not attempted), but time_s or help_requests is filled in`);
            }
            continue;
        }
        if (!['C0', 'C1', 'NC'].includes(d.code)) problem(`${where}: code ${show(d.code)} is not C0, C1, NC or empty`);
        if (!Number.isInteger(d.time_s)) problem(`${where}: time_s is empty, but the task has a code`);
        else if (d.time_s > cap) problem(`${where}: time_s ${d.time_s} is over the ${d.task} cap of ${cap} s`);
        if (d.code === 'NC' && d.time_s !== cap) problem(`${where}: NC, but time_s ${show(d.time_s)} is not the cap (${cap} s)`);
        if (!Number.isInteger(d.help_requests)) problem(`${where}: help_requests is empty, but the task has a code`);
        else if (d.code === 'C0' && d.help_requests !== 0) problem(`${where}: C0 with ${d.help_requests} help request(s)`);
        else if (d.code === 'C1' && d.help_requests < 1) problem(`${where}: C1 with no help request`);
    }

    for (const r of tables.task_coding) {
        const d = r.data;
        const where = at('task_coding', r);
        const tr = taskRows.get(`${d.pid}_${d.task}`);
        if (!tr) continue;
        const helped = Number.isInteger(tr.data.help_requests) && tr.data.help_requests > 0;
        if (helped !== (d.help_type !== null)) {
            problem(`${where}: help_type is ${show(d.help_type)}, but tasks has ${show(tr.data.help_requests)} help request(s)`);
        }
        if (d.first_place !== null && d.task !== 'T2' && d.task !== 'T5') problem(`${where}: first_place is for T2 and T5 only`);
        if (d.first_team_named !== null && d.task !== 'T4') problem(`${where}: first_team_named is for T4 only`);
        // The codebook's sensitivity recode: C0* is a protocol C1 whose only
        // help requests came after the task was done.
        const code = tr.data.code;
        const recode = code === null ? 'not attempted'
            : (code === 'C1' && d.done_before_first_help === 1 ? 'C0*' : code);
        if (d.code_if_status_help_ignored !== recode) {
            problem(`${where}: code_if_status_help_ignored is ${show(d.code_if_status_help_ignored)}, but code ${show(code)} ` +
                `with done_before_first_help ${show(d.done_before_first_help)} gives ${recode}`);
        }
    }

    // Open question 1's final codes, where the folder has them: one for every
    // teacher, and the coders' code wherever the two coders agreed (only
    // their disagreements were settled by discussion).
    for (const r of tables.q1_coding) {
        const d = r.data;
        const where = at('q1_coding', r);
        for (const kind of ['theme', 'stance']) {
            if (!(`${kind}_final` in d)) continue;
            const a = d[`${kind}_coder_A`];
            const b = d[`${kind}_coder_B`];
            const final = d[`${kind}_final`];
            if (final === null) problem(`${where}: ${kind}_final is empty`);
            else if (a !== null && a === b && final !== a) {
                problem(`${where}: ${kind}_final is ${show(final)}, but both coders gave ${show(a)}`);
            }
        }
    }
}

/**
 * The studies the import knows. `tables` maps each manifest table to its
 * subcollection, its document id (key columns joined with "_", or "row" for
 * the 1-based row number padded to three digits), its whole-number columns
 * and the codebook tab that describes it (null for the codebook itself).
 * `codebookTable` names the table whose rows describe the others.
 */
export const STUDIES = {
    PX: {
        codebookTable: 'codebook',
        tables: {
            participants: { sub: 'participants', id: ['pid'], tab: 'Participants', int: (c) => PX_PARTICIPANT_INTS.test(c) },
            tasks: { sub: 'tasks', id: ['pid', 'task'], tab: 'Tasks', int: (c) => ['time_s', 'help_requests', 'team_named_s'].includes(c) },
            open_responses: { sub: 'openResponses', id: ['pid'], tab: 'Open_responses', int: () => false },
            task_coding: { sub: 'taskCoding', id: ['pid', 'task'], tab: 'Task_coding', int: (c) => c === 'done_before_first_help' },
            q1_coding: { sub: 'q1Coding', id: ['pid'], tab: 'Q1_coding', int: (c) => c === 'phone_rule_mentioned' || c === 'phone_rule_main_concern' },
            codebook: { sub: 'codebook', id: 'row', tab: null, int: () => false },
        },
        validate: validatePX,
    },
};

// ─── Reading a study folder ─────────────────────────────────────────────────

/** The folder's one `*_import_manifest.json`. */
export function findManifest(folder) {
    const found = readdirSync(folder).filter((f) => /_import_manifest\.json$/.test(f));
    if (found.length !== 1) {
        throw new ArchiveError(found.length
            ? `the folder holds ${found.length} import manifests (${found.join(', ')}); keep one`
            : 'the folder holds no *_import_manifest.json');
    }
    return join(folder, found[0]);
}

function checkManifest(m) {
    if (!m || typeof m !== 'object') throw new ArchiveError('the manifest is not a JSON object');
    if (m.manifest_version !== 1) throw new ArchiveError(`manifest_version is ${show(m.manifest_version)}; this import reads version 1`);
    const id = m.study && m.study.id;
    if (typeof id !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(id)) {
        throw new ArchiveError(`study.id ${show(id)} must be 1 to 32 letters or digits`);
    }
    const cfg = STUDIES[id];
    if (!cfg) {
        throw new ArchiveError(`no import rules for study ${id} yet: add an entry to STUDIES in scripts/research-archive-lib.mjs (docs/RESEARCH_ARCHIVE.md)`);
    }
    if (!Array.isArray(m.files)) throw new ArchiveError('the manifest has no files list');
    const seen = new Set();
    for (const f of m.files) {
        const label = f && f.path ? f.path : 'a files entry';
        if (!f || typeof f.path !== 'string' || !f.path) throw new ArchiveError(`${label}: path is missing`);
        if (!cfg.tables[f.table]) throw new ArchiveError(`${label}: table ${show(f.table)} is not one study ${id} has`);
        if (seen.has(f.table)) throw new ArchiveError(`${label}: table ${f.table} is listed twice`);
        seen.add(f.table);
        if (!Number.isInteger(f.rows) || f.rows < 0) throw new ArchiveError(`${label}: rows is ${show(f.rows)}`);
        if (!/^[0-9a-f]{64}$/.test(String(f.sha256))) throw new ArchiveError(`${label}: sha256 is not 64 hex digits`);
        if (!Array.isArray(f.columns) || !f.columns.length || f.columns.some((c) => typeof c !== 'string' || !c)
            || new Set(f.columns).size !== f.columns.length) {
            throw new ArchiveError(`${label}: columns must be a list of distinct names`);
        }
        if (!Array.isArray(f.primary_key) || !f.primary_key.length || f.primary_key.some((c) => !f.columns.includes(c))) {
            throw new ArchiveError(`${label}: primary_key must name columns of the file`);
        }
        const idCols = cfg.tables[f.table].id;
        if (idCols !== 'row' && idCols.join(',') !== f.primary_key.join(',')) {
            throw new ArchiveError(`${label}: primary_key is ${f.primary_key.join(', ')}, but study ${id} keys ${f.table} by ${idCols.join(', ')}`);
        }
    }
    const missing = Object.keys(cfg.tables).filter((t) => !seen.has(t));
    if (missing.length) throw new ArchiveError(`the manifest lists no file for ${missing.join(', ')}`);
    return cfg;
}

/**
 * Read one file the manifest lists and check it against its entry. Throws at
 * the first mismatch, so a changed file never gets as far as validation.
 * Returns the rows as objects of raw strings.
 */
export function readTableFile(folder, file) {
    const abs = resolve(folder, file.path);
    const rel = relative(resolve(folder), abs);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new ArchiveError(`${file.path}: outside the study folder`);
    let raw;
    try { raw = readFileSync(abs); } catch (e) { throw new ArchiveError(`${file.path}: cannot be read (${e.code || e.message})`); }
    const sha = sha256Hex(raw);
    if (sha !== file.sha256) throw new ArchiveError(`${file.path}: SHA-256 is ${sha}, but the manifest says ${file.sha256}`);
    if (raw.length >= 3 && raw[0] === 0xEF && raw[1] === 0xBB && raw[2] === 0xBF) {
        throw new ArchiveError(`${file.path}: starts with a byte-order mark; the format is UTF-8 without one`);
    }
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch (e) {
        throw new ArchiveError(`${file.path}: is not valid UTF-8`);
    }
    if (text.includes('\r')) throw new ArchiveError(`${file.path}: has CR line ends; the format is LF`);
    const [header, ...records] = parseCsv(text);
    if (!header || header.join('\u0000') !== file.columns.join('\u0000')) {
        throw new ArchiveError(`${file.path}: the header is not the manifest's columns`);
    }
    if (records.length !== file.rows) {
        throw new ArchiveError(`${file.path}: ${records.length} rows, but the manifest says ${file.rows}`);
    }
    records.forEach((r, k) => {
        if (r.length !== header.length) {
            throw new ArchiveError(`${file.path}: row ${k + 1} has ${r.length} fields, the header ${header.length}`);
        }
    });
    return records.map((r) => Object.fromEntries(header.map((h, j) => [h, r[j]])));
}

/**
 * Read a study folder: the manifest, then every file it lists, stopping at
 * the first mismatch of hash, row count or columns.
 */
export function loadStudy(folder) {
    const manifestPath = findManifest(folder);
    let manifest;
    try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')); } catch (e) {
        throw new ArchiveError(`${manifestPath}: is not valid JSON (${e.message})`);
    }
    const cfg = checkManifest(manifest);
    const raw = {};
    for (const f of manifest.files) raw[f.table] = readTableFile(folder, f);
    return { manifest, manifestPath, cfg, raw };
}

// ─── Building the documents ────────────────────────────────────────────────

const WHOLE = /^(0|[1-9][0-9]*)$/;

function docIdProblem(id) {
    if (!id) return 'is empty';
    if (id.includes('/')) return 'contains "/"';
    if (id === '.' || id === '..') return 'is "." or ".."';
    if (/^__.*__$/.test(id)) return 'is reserved (__…__)';
    if (Buffer.byteLength(id, 'utf8') > 1500) return 'is longer than 1500 bytes';
    return null;
}

/** "a; b = text; c" -> ["a", "b", "c"]; null when the spec is not a list. */
function allowedValues(spec) {
    if (typeof spec !== 'string' || !spec.includes(';')) return null;
    return spec.split(';').map((p) => p.trim()).map((p) => {
        const eq = p.indexOf(' = ');
        return eq === -1 ? p : p.slice(0, eq);
    });
}

/**
 * Type every row, build every document, and collect every violation of the
 * codebook and the study's protocol. Writes nothing; the caller writes only
 * when `violations` is empty.
 */
export function buildArchive({ manifest, cfg, raw }) {
    const violations = [];
    const problem = (msg) => violations.push(msg);
    const tables = {};

    for (const f of manifest.files) {
        const t = cfg.tables[f.table];
        const ids = new Set();
        const keys = new Set();
        if (t.id === 'row' && f.columns.includes('row')) problem(`${f.table}: a column named "row" would clash with the row number`);
        tables[f.table] = raw[f.table].map((strings, k) => {
            const row = k + 1;
            const data = {};
            for (const col of f.columns) {
                const v = strings[col];
                if (v === '') data[col] = null;
                else if (t.int(col)) {
                    if (WHOLE.test(v)) data[col] = Number(v);
                    else { data[col] = v; problem(`${f.table} row ${row}: ${col} is ${show(v)}, not a whole number or empty`); }
                } else data[col] = v;
            }
            const id = t.id === 'row' ? String(row).padStart(3, '0') : t.id.map((c) => strings[c]).join('_');
            const bad = docIdProblem(id);
            if (bad) problem(`${f.table} row ${row}: document id ${show(id)} ${bad}`);
            if (ids.has(id)) problem(`${f.table} row ${row}: document id ${id} appears twice`);
            ids.add(id);
            const key = f.primary_key.map((c) => strings[c]).join('\u0000');
            if (keys.has(key)) problem(`${f.table} row ${row}: the key (${f.primary_key.join(', ')}) appears twice`);
            keys.add(key);
            if (t.id === 'row') data.row = row;
            return { row, id, data };
        });
    }

    // Every column of every described table has a codebook entry, and a value
    // in a column whose codebook entry lists its values is one of them.
    const book = tables[cfg.codebookTable] || [];
    const entries = new Map();
    for (const { data } of book) {
        for (const variable of String(data.variable || '').split(',').map((s) => s.trim()).filter(Boolean)) {
            const key = `${data.tab}\u0000${variable}`;
            if (!entries.has(key)) entries.set(key, data);
        }
    }
    for (const f of manifest.files) {
        const t = cfg.tables[f.table];
        if (!t.tab) continue;
        for (const col of f.columns) {
            const entry = entries.get(`${t.tab}\u0000${col}`) || entries.get(`all tabs\u0000${col}`);
            if (!entry) { problem(`codebook: no entry describes ${f.table}.${col} (tab ${t.tab})`); continue; }
            const allowed = allowedValues(entry.values);
            if (!allowed) continue;
            for (const r of tables[f.table]) {
                const v = r.data[col];
                if (v !== null && !allowed.includes(String(v))) {
                    problem(`${f.table} row ${r.row} (${r.id}): ${col} is ${show(v)}, not one of ${allowed.join(', ')}`);
                }
            }
        }
    }

    cfg.validate({ tables, manifest, problem });

    const docs = {};
    const hashes = {};
    for (const f of manifest.files) {
        const sub = cfg.tables[f.table].sub;
        docs[sub] = tables[f.table].map(({ id, data }) => ({ id, data }));
        hashes[sub] = { documents: docs[sub].length, sha256: collectionHash(docs[sub]) };
    }
    return { studyId: manifest.study.id, violations, docs, hashes, studyDoc: studyDocument(manifest, cfg, hashes) };
}

/** The study document, apart from importedAt, which the writer stamps. */
export function studyDocument(manifest, cfg, hashes) {
    return {
        schemaVersion: SCHEMA_VERSION,
        manifestVersion: manifest.manifest_version,
        prepared: manifest.prepared ?? null,
        study: manifest.study,
        format: manifest.format ?? null,
        corrections: manifest.corrections ?? [],
        knownFlags: manifest.known_flags ?? [],
        notIncluded: manifest.not_included ?? [],
        updates: manifest.updates ?? [],
        files: manifest.files.map((f) => ({
            path: f.path,
            table: f.table,
            subcollection: cfg.tables[f.table].sub,
            primaryKey: f.primary_key,
            rows: f.rows,
            columns: f.columns,
            sha256: f.sha256,
        })),
        subcollections: hashes,
    };
}

// ─── Writing and reading back ───────────────────────────────────────────────

/** Split writes into batches Firestore accepts. */
export function chunk(items, size = MAX_BATCH) {
    const out = [];
    for (let k = 0; k < items.length; k += size) out.push(items.slice(k, k + size));
    return out;
}

/**
 * Write a built archive with set() on deterministic ids, in batches of at
 * most MAX_BATCH: the rows first, the study document last, so a study
 * document is only there once its rows are. A second run with the same
 * folder overwrites every document with the same data. Returns the number
 * of documents written.
 */
export async function writeArchive(db, built, importedAt) {
    const study = db.collection(ARCHIVE_COLLECTION).doc(built.studyId);
    const writes = [];
    for (const [sub, docs] of Object.entries(built.docs)) {
        for (const d of docs) writes.push([study.collection(sub).doc(d.id), d.data]);
    }
    writes.push([study, { ...built.studyDoc, importedAt }]);
    for (const part of chunk(writes)) {
        const batch = db.batch();
        for (const [ref, data] of part) batch.set(ref, data);
        await batch.commit();
    }
    return writes.length;
}

/**
 * What the archive holds for the study now: whether the study document
 * exists, and each subcollection's document count, its hash, and the ids it
 * holds that the built archive does not.
 */
export async function readArchive(db, built) {
    const study = db.collection(ARCHIVE_COLLECTION).doc(built.studyId);
    const snap = await study.get();
    const subs = {};
    for (const [sub, expected] of Object.entries(built.docs)) {
        const got = await study.collection(sub).get();
        const docs = got.docs.map((d) => ({ id: d.id, data: d.data() }));
        const want = new Set(expected.map((d) => d.id));
        subs[sub] = {
            documents: docs.length,
            sha256: collectionHash(docs),
            extra: docs.map((d) => d.id).filter((id) => !want.has(id)).sort(),
        };
    }
    return { exists: snap.exists, studyDoc: snap.exists ? snap.data() : null, subcollections: subs };
}

/** Compare what was read back with what was built. Returns a list of mismatches. */
export function compareReadBack(built, found) {
    const out = [];
    if (!found.exists) out.push(`${ARCHIVE_COLLECTION}/${built.studyId} is missing`);
    else {
        const { importedAt, ...rest } = found.studyDoc;
        if (canonicalJson(rest) !== canonicalJson(built.studyDoc)) out.push(`${ARCHIVE_COLLECTION}/${built.studyId}: the study document differs`);
        if (importedAt === undefined || importedAt === null) out.push(`${ARCHIVE_COLLECTION}/${built.studyId}: importedAt is missing`);
    }
    for (const [sub, want] of Object.entries(built.hashes)) {
        const got = found.subcollections[sub];
        if (got.documents !== want.documents) out.push(`${sub}: ${got.documents} documents, expected ${want.documents}`);
        if (got.sha256 !== want.sha256) out.push(`${sub}: hash ${got.sha256} differs from the folder's ${want.sha256}`);
        if (got.extra.length) out.push(`${sub}: holds ${got.extra.length} document(s) not in this folder (${got.extra.slice(0, 5).join(', ')}${got.extra.length > 5 ? ', …' : ''})`);
    }
    return out;
}

// ─── Target ─────────────────────────────────────────────────────────────────

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function loopbackHost(value) {
    const m = /^(\[[^\]]+\]|[^:]+):(\d{1,5})$/.exec(String(value || '').trim());
    return !!m && LOOPBACK.has(m[1].toLowerCase()) && Number(m[2]) > 0 && Number(m[2]) < 65536;
}

/**
 * Decide where the import goes, from the environment and --project alone.
 * Two targets: the master platform (ar-vet, credentials from
 * GOOGLE_APPLICATION_CREDENTIALS when the run connects), or the Firestore
 * emulator (FIRESTORE_EMULATOR_HOST on a loopback host, a "demo-" project, no
 * key). Research records belong in the master platform, so no other real
 * project is accepted.
 */
export function resolveArchiveTarget(env = {}, projectArg = null) {
    const emu = env.FIRESTORE_EMULATOR_HOST || '';
    const creds = env.GOOGLE_APPLICATION_CREDENTIALS || '';
    let target;
    if (emu) {
        if (!loopbackHost(emu)) return { ok: false, reason: `FIRESTORE_EMULATOR_HOST is "${emu}"; the emulator must be on a loopback host` };
        const projectId = projectArg || EMULATOR_DEFAULT_PROJECT_ID;
        if (!projectId.startsWith('demo-')) return { ok: false, reason: `an emulator run needs a demo- project (got "${projectId}")` };
        if (creds) return { ok: false, reason: 'GOOGLE_APPLICATION_CREDENTIALS is set during an emulator run: unset it so a real key is never paired with it' };
        target = { ok: true, mode: 'emulator', projectId, credentialsPath: null, emulatorHost: emu };
    } else {
        const projectId = projectArg || RESEARCH_PROJECT_ID;
        if (projectId !== RESEARCH_PROJECT_ID) {
            return { ok: false, reason: `the research archive lives in the master platform, "${RESEARCH_PROJECT_ID}", not "${projectId}" (use the Firestore emulator to try it elsewhere)` };
        }
        target = { ok: true, mode: 'research', projectId, credentialsPath: creds || null, emulatorHost: null };
    }
    // Settings an earlier window may have left behind, such as the PX
    // sandbox's FIREBASE_PROJECT_ID=ar-vet-px, must agree or be absent.
    for (const name of ['FIREBASE_PROJECT_ID', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT']) {
        if (env[name] && env[name] !== target.projectId) {
            return { ok: false, reason: `${name} is "${env[name]}" but this import targets "${target.projectId}": open a new window, or clear it (set ${name}=)` };
        }
    }
    if (env.FIREBASE_CONFIG) {
        let cfg = null;
        try { cfg = JSON.parse(env.FIREBASE_CONFIG); } catch (e) { cfg = null; }
        if (!cfg || typeof cfg !== 'object' || (cfg.projectId && cfg.projectId !== target.projectId)) {
            return { ok: false, reason: `FIREBASE_CONFIG does not name "${target.projectId}"; unset it` };
        }
    }
    return target;
}

/** The key must be a service account of the target project. */
export function checkKey(target, read = (p) => readFileSync(p, 'utf8')) {
    let json;
    try { json = JSON.parse(read(target.credentialsPath)); } catch (e) {
        return { ok: false, reason: `cannot read the key at GOOGLE_APPLICATION_CREDENTIALS (${e.code || e.message})` };
    }
    if (!json || json.type !== 'service_account') return { ok: false, reason: 'GOOGLE_APPLICATION_CREDENTIALS is not a service-account key' };
    if (json.project_id !== target.projectId) {
        return { ok: false, reason: `the key belongs to project "${json.project_id}", not "${target.projectId}"` };
    }
    return { ok: true, serviceAccount: json };
}

/** The phrase that turns a dry run into a write, e.g. archive-px. */
export function confirmPhrase(studyId) {
    return `archive-${String(studyId).toLowerCase()}`;
}
