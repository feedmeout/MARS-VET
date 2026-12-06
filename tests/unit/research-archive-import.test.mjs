/**
 * scripts/import-research-archive.mjs and scripts/research-archive-lib.mjs:
 * a finished study's folder goes into researchArchive/{study} only when every
 * file matches its manifest and every row passes the codebook and the
 * study's protocol, and what was written is read back and compared.
 *
 * Every folder here is synthetic: built in a temporary directory with the
 * PX tables' columns and the clearly fake codes TEST01 to TEST04. No study
 * data are read or committed.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const lib = await import(pathToFileURL(resolve(repo, 'scripts/research-archive-lib.mjs')).href);
const SCRIPT = resolve(repo, 'scripts/import-research-archive.mjs');

// ─── A synthetic study folder ───────────────────────────────────────────────

const CODES = ['TEST01', 'TEST02', 'TEST03', 'TEST04'];
const TASKS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
const CAP = { T1: 240, T2: 120, T3: 180, T4: 240, T5: 120, T6: 120 };
const RATINGS = ['G_B1_1', 'G_B1_2', 'G_B1_3', 'G_B1_4', 'G_B5_1', 'G_B5_2', 'G_B5_3',
    'P_B1_1', 'P_B1_2', 'P_B1_3', 'P_B1_4', 'P_B5_1', 'P_B5_2', 'P_B5_3'];
const PARTICIPANT_COLUMNS = ['pid', 'session_date', 'session_start', 'order', 'gender', 'age_group',
    'teach_exp', 'vet_setting', 'ar_familiarity',
    ...TASKS.flatMap((t) => [`${t}_code`, `${t}_time_s`, `${t}_help`, ...(t === 'T4' ? ['T4_team_named_s'] : [])]),
    ...RATINGS, 'dur_bg_s', 'dur_G_s', 'dur_P_s'];
const COLUMNS = {
    participants: PARTICIPANT_COLUMNS,
    tasks: ['pid', 'task', 'code', 'time_s', 'help_requests', 'team_named_s', 'observer_notes'],
    open_responses: ['pid', 'Q1_concerns', 'Q2_hardest'],
    task_coding: ['pid', 'task', 'help_type', 'first_place', 'first_team_named', 'done_before_first_help', 'code_if_status_help_ignored'],
    q1_coding: ['pid', 'theme_coder_A', 'theme_coder_B', 'stance_coder_A', 'stance_coder_B', 'phone_rule_mentioned', 'phone_rule_main_concern'],
    codebook: ['tab', 'variable', 'label', 'values', 'notes'],
};
const KEYS = {
    participants: ['pid'], tasks: ['pid', 'task'], open_responses: ['pid'],
    task_coding: ['pid', 'task'], q1_coding: ['pid'], codebook: ['tab', 'variable'],
};
const FILES = {
    participants: 'data/participants.csv', tasks: 'data/tasks.csv', open_responses: 'data/open.csv',
    task_coding: 'data/task_coding.csv', q1_coding: 'data/q1_coding.csv', codebook: 'data/codebook.csv',
};
const FIVE = '1 = a; 2 = b; 3 = c; 4 = d; 5 = e';
const YESNO = '1 = yes; 0 = no';

function codebookRows() {
    const rows = [['all tabs', 'pid', 'Code', 'TEST01-TEST04', '']];
    const spec = {
        session_date: 'YYYY-MM-DD', session_start: 'HH:MM', order: 'GP = version G after the background items, version P after the tasks',
        gender: 'Female; Male', age_group: '22-29; 30-39; 40-49; 50-59; 60 or older',
        teach_exp: '1-3; 4-6; 7-10; 11-14; 15-20; 21 or more', vet_setting: 'EPAL; IEK/SAEK',
        ar_familiarity: FIVE, dur_bg_s: 'seconds', dur_G_s: 'seconds', dur_P_s: 'seconds',
        T4_team_named_s: 'seconds',
    };
    for (const c of PARTICIPANT_COLUMNS.slice(1)) {
        let values = spec[c];
        if (!values && /_code$/.test(c)) values = 'C0 = done; C1 = done with help; NC = not done';
        if (!values && /_time_s$/.test(c)) values = `0-${CAP[c.slice(0, 2)]}`;
        if (!values && /_help$/.test(c)) values = 'count';
        if (!values && RATINGS.includes(c)) values = FIVE;
        rows.push(['Participants', c, 'synthetic', values, '']);
    }
    rows.push(['Tasks', 'task', 'Task', 'T1-T6', ''], ['Tasks', 'code', 'Outcome', 'C0; C1; NC', ''],
        ['Tasks', 'time_s', 'Time', '0 to the cap', ''], ['Tasks', 'help_requests', 'Help', 'count', ''],
        ['Tasks', 'team_named_s', 'T4 only', 'seconds', ''], ['Tasks', 'observer_notes', 'Notes', 'free text', ''],
        ['Open_responses', 'Q1_concerns', 'Q1', 'free text', ''], ['Open_responses', 'Q2_hardest', 'Q2', 'free text', ''],
        ['Task_coding', 'pid, task', 'Keys', '', ''],
        ['Task_coding', 'help_type', 'Help kind', 'INTER = a; LOC = b; STAT = c; TERM = d; WRONG = e', ''],
        ['Task_coding', 'first_place', 'First place', 'class settings; class page/other; session/dashboard; demo class settings', ''],
        ['Task_coding', 'first_team_named', 'First team', 'A; C', ''],
        ['Task_coding', 'done_before_first_help', 'Done first', YESNO, ''],
        ['Task_coding', 'code_if_status_help_ignored', 'Recode', 'C0; C0*; C1; NC; not attempted', ''],
        ['Q1_coding', 'pid', 'Code', 'TEST01-TEST04', ''],
        ['Q1_coding', 'theme_coder_A', 'Theme A', 'infrastructure; time; confidence; relevance; management; other', ''],
        ['Q1_coding', 'theme_coder_B', 'Theme B', 'infrastructure; time; confidence; relevance; management; other', ''],
        ['Q1_coding', 'stance_coder_A', 'Stance A', 'positive; conditional; negative', ''],
        ['Q1_coding', 'stance_coder_B', 'Stance B', 'positive; conditional; negative', ''],
        ['Q1_coding', 'phone_rule_mentioned', 'Phone rule', YESNO, ''],
        ['Q1_coding', 'phone_rule_main_concern', 'Phone rule main', YESNO, '']);
    return rows.map((r) => Object.fromEntries(COLUMNS.codebook.map((c, k) => [c, r[k]])));
}

/** Every table of a study that passes, as rows of strings. */
function cleanTables() {
    const tasks = [];
    const coding = [];
    for (const pid of CODES) {
        for (const t of TASKS) {
            let row = { pid, task: t, code: 'C0', time_s: '60', help_requests: '0', team_named_s: '', observer_notes: 'synthetic note' };
            let code = { pid, task: t, help_type: '', first_place: '', first_team_named: '', done_before_first_help: '0', code_if_status_help_ignored: 'C0' };
            if (pid === 'TEST01' && t === 'T1') {
                row = { ...row, code: 'C1', time_s: '150', help_requests: '2', observer_notes: 'looked "here", then\nthere' };
                code = { ...code, help_type: 'LOC', code_if_status_help_ignored: 'C1' };
            }
            if (pid === 'TEST02' && t === 'T3') {
                row = { ...row, code: 'NC', time_s: String(CAP.T3), help_requests: '1' };
                code = { ...code, help_type: 'INTER', code_if_status_help_ignored: 'NC' };
            }
            if (pid === 'TEST03' && t === 'T5') {
                row = { ...row, code: 'C1', help_requests: '1' };
                code = { ...code, help_type: 'STAT', done_before_first_help: '1', code_if_status_help_ignored: 'C0*' };
            }
            if (pid === 'TEST04' && t === 'T6') {
                row = { ...row, code: '', time_s: '', help_requests: '' };
                code = { ...code, code_if_status_help_ignored: 'not attempted' };
            }
            if (t === 'T4') { row.team_named_s = '40'; code.first_team_named = 'C'; }
            if (t === 'T2' || t === 'T5') code.first_place = 'class settings';
            tasks.push(row);
            coding.push(code);
        }
    }
    const participants = CODES.map((pid, k) => {
        const p = {
            pid, session_date: `2026-01-1${k}`, session_start: '17:30', order: 'GP',
            gender: k % 2 ? 'Male' : 'Female', age_group: '30-39', teach_exp: '1-3', vet_setting: 'EPAL', ar_familiarity: '3',
            dur_bg_s: '41', dur_G_s: '50', dur_P_s: '45',
        };
        for (const t of TASKS) {
            const tr = tasks.find((x) => x.pid === pid && x.task === t);
            p[`${t}_code`] = tr.code;
            p[`${t}_time_s`] = tr.time_s;
            p[`${t}_help`] = tr.help_requests;
            if (t === 'T4') p.T4_team_named_s = tr.team_named_s;
        }
        for (const r of RATINGS) p[r] = '4';
        return p;
    });
    participants[3].G_B1_4 = '';   // a skipped item stays missing
    return {
        participants,
        tasks,
        open_responses: CODES.map((pid) => ({ pid, Q1_concerns: 'synthetic, with a comma', Q2_hardest: pid === 'TEST02' ? '' : 'synthetic' })),
        task_coding: coding,
        q1_coding: CODES.map((pid) => ({ pid, theme_coder_A: 'time', theme_coder_B: 'time', stance_coder_A: 'conditional', stance_coder_B: 'conditional', phone_rule_mentioned: '0', phone_rule_main_concern: '0' })),
        codebook: codebookRows(),
    };
}

const field = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const csvOf = (columns, rows) => [columns.join(','), ...rows.map((r) => columns.map((c) => field(r[c] ?? '')).join(','))].join('\n') + '\n';

/**
 * Write a study folder. `edit(tables)` may change rows before writing;
 * `afterManifest(dir, manifest)` may tamper with what was written.
 */
function makeStudy({ edit, afterManifest, manifestEdit, columns = {} } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'research-archive-'));
    mkdirSync(join(dir, 'data'));
    const tables = cleanTables();
    if (edit) edit(tables);
    const files = [];
    for (const [table, rows] of Object.entries(tables)) {
        const cols = columns[table] || COLUMNS[table];
        const text = csvOf(cols, rows);
        writeFileSync(join(dir, FILES[table]), text);
        files.push({
            path: FILES[table], table, primary_key: KEYS[table], rows: rows.length, columns: cols,
            sha256: createHash('sha256').update(text).digest('hex'),
        });
    }
    const manifest = {
        manifest_version: 1, prepared: '2026-01-20',
        study: {
            id: 'PX', title: 'Synthetic fixture', participants: CODES.length, participant_codes: 'TEST01-TEST04',
            sessions: { first: '2026-01-10', last: '2026-01-13' },
        },
        files, format: 'UTF-8, LF, RFC 4180', corrections: [], known_flags: ['TEST04 skipped G_B1_4'], not_included: [],
    };
    if (manifestEdit) manifestEdit(manifest);
    writeFileSync(join(dir, 'SYNTH_import_manifest.json'), JSON.stringify(manifest, null, 2));
    if (afterManifest) afterManifest(dir, manifest);
    return dir;
}

const build = (dir) => lib.buildArchive(lib.loadStudy(dir));

// ─── An in-memory Firestore with the calls the writer and reader use ────────

function fakeDb() {
    const store = new Map();
    const batches = [];
    const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
    const col = (path) => ({
        doc: (id) => ref(`${path}/${id}`),
        get: async () => ({
            docs: [...store.keys()].sort()
                .filter((k) => k.startsWith(`${path}/`) && !k.slice(path.length + 1).includes('/'))
                .map((k) => ({ id: k.split('/').pop(), data: () => clone(store.get(k)) })),
        }),
    });
    const ref = (path) => ({
        path,
        collection: (sub) => col(`${path}/${sub}`),
        get: async () => ({ exists: store.has(path), data: () => clone(store.get(path)) }),
    });
    return {
        store, batches,
        collection: (name) => col(name),
        batch() {
            const ops = [];
            return {
                set: (r, data) => ops.push([r.path, data]),
                commit: async () => { batches.push(ops.map(([p]) => p)); for (const [p, d] of ops) store.set(p, clone(d)); },
            };
        },
    };
}

// ─── CSV ────────────────────────────────────────────────────────────────────

test('parseCsv reads RFC 4180 quoting and leaves every value as written', () => {
    assert.deepEqual(lib.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
    assert.deepEqual(lib.parseCsv('a,b\n"x, ""y""\nz",2'), [['a', 'b'], ['x, "y"\nz', '2']]);
    assert.deepEqual(lib.parseCsv('a\n 1-3 \n'), [['a'], [' 1-3 ']]);
    assert.throws(() => lib.parseCsv('a\n"open'), /never closed/);
    assert.throws(() => lib.parseCsv('a\n"x"y'), /after a closing quote/);
    assert.throws(() => lib.parseCsv('a\nx"y'), /quote inside an unquoted field/);
});

// ─── A study that passes ───────────────────────────────────────────────────

test('a clean folder builds one typed document per row, with no violations', () => {
    const dir = makeStudy();
    try {
        const built = build(dir);
        assert.deepEqual(built.violations, []);
        assert.equal(built.studyId, 'PX');
        const counts = Object.fromEntries(Object.entries(built.docs).map(([s, d]) => [s, d.length]));
        assert.deepEqual(counts, {
            participants: 4, tasks: 24, openResponses: 4, taskCoding: 24, q1Coding: 4, codebook: cleanTables().codebook.length,
        });
        const p1 = built.docs.participants.find((d) => d.id === 'TEST01').data;
        assert.equal(p1.ar_familiarity, 3);
        assert.equal(p1.T1_time_s, 150);
        assert.equal(p1.teach_exp, '1-3', 'a range stays text');
        assert.equal(p1.session_start, '17:30');
        assert.equal(built.docs.participants.find((d) => d.id === 'TEST04').data.G_B1_4, null, 'missing is null, never 0 or ""');
        const t = built.docs.tasks.find((d) => d.id === 'TEST01_T1').data;
        assert.equal(t.observer_notes, 'looked "here", then\nthere');
        assert.equal(built.docs.tasks.find((d) => d.id === 'TEST04_T6').data.code, null);
        assert.equal(built.docs.openResponses.find((d) => d.id === 'TEST02').data.Q2_hardest, null);
        const cb = built.docs.codebook.find((d) => d.id === '001');
        assert.deepEqual(cb.data, { tab: 'all tabs', variable: 'pid', label: 'Code', values: 'TEST01-TEST04', notes: null, row: 1 });
        assert.equal(built.docs.taskCoding.find((d) => d.id === 'TEST03_T5').data.done_before_first_help, 1);
        // The study document carries the manifest and the hashes, not the time.
        assert.equal(built.studyDoc.schemaVersion, 1);
        assert.equal(built.studyDoc.study.participant_codes, 'TEST01-TEST04');
        assert.equal(built.studyDoc.files.length, 6);
        assert.equal(built.studyDoc.subcollections.tasks.documents, 24);
        assert.ok(!('importedAt' in built.studyDoc));
        // Deterministic: the same folder always gives the same hashes.
        assert.deepEqual(build(dir).hashes, built.hashes);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─── File checks stop at the first mismatch ────────────────────────────────

test('a file that changed after the manifest stops the import', () => {
    const dir = makeStudy({ afterManifest: (d) => writeFileSync(join(d, FILES.tasks), readFileSync(join(d, FILES.tasks), 'utf8').replace('C1,150', 'C1,151')) });
    try { assert.throws(() => lib.loadStudy(dir), (e) => e instanceof lib.ArchiveError && /data\/tasks\.csv: SHA-256 is/.test(e.message)); }
    finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a row count, header, encoding or line-end mismatch stops the import', () => {
    const cases = [
        [(m) => { m.files[0].rows += 1; }, /rows, but the manifest says/],
        [(m) => { m.files[1].columns = [...m.files[1].columns].reverse(); }, /header is not the manifest's columns/],
        [(m) => { m.files.pop(); }, /lists no file for codebook/],
        [(m) => { m.study.id = 'ZZ'; }, /no import rules for study ZZ/],
        [(m) => { m.manifest_version = 2; }, /manifest_version is 2/],
        [(m) => { m.files[1].primary_key = ['task']; }, /keys tasks by pid, task/],
    ];
    for (const [manifestEdit, pattern] of cases) {
        const dir = makeStudy({ manifestEdit });
        try { assert.throws(() => lib.loadStudy(dir), pattern); }
        finally { rmSync(dir, { recursive: true, force: true }); }
    }
    for (const [mangle, pattern] of [[(t) => '﻿' + t, /byte-order mark/], [(t) => t.replace(/\n/g, '\r\n'), /CR line ends/]]) {
        const dir = makeStudy({
            afterManifest: (d, m) => {
                const text = mangle(readFileSync(join(d, FILES.q1_coding), 'utf8'));
                writeFileSync(join(d, FILES.q1_coding), text);
                m.files.find((f) => f.table === 'q1_coding').sha256 = createHash('sha256').update(text).digest('hex');
                writeFileSync(join(d, 'SYNTH_import_manifest.json'), JSON.stringify(m));
            },
        });
        try { assert.throws(() => lib.loadStudy(dir), pattern); }
        finally { rmSync(dir, { recursive: true, force: true }); }
    }
    const two = makeStudy({ afterManifest: (d) => writeFileSync(join(d, 'OTHER_import_manifest.json'), '{}') });
    try { assert.throws(() => lib.loadStudy(two), /holds 2 import manifests/); }
    finally { rmSync(two, { recursive: true, force: true }); }
});

// ─── Validation lists every violation ──────────────────────────────────────

test('every protocol and codebook violation is listed, and the folder is not importable', () => {
    const dir = makeStudy({
        edit: (t) => {
            const task = (pid, id) => t.tasks.find((r) => r.pid === pid && r.task === id);
            const code = (pid, id) => t.task_coding.find((r) => r.pid === pid && r.task === id);
            const part = (pid) => t.participants.find((r) => r.pid === pid);
            task('TEST02', 'T1').help_requests = '1';                    // C0 with help
            part('TEST02').T1_help = '1';
            code('TEST02', 'T1').help_type = 'LOC';
            task('TEST02', 'T3').time_s = '170';                         // NC below the cap
            part('TEST02').T3_time_s = '170';
            task('TEST01', 'T2').time_s = '130';                         // over the T2 cap
            part('TEST01').T2_time_s = '130';
            part('TEST03').order = 'PG';                                 // not the one order
            part('TEST04').session_date = '2026-02-30';                  // not a date
            part('TEST03').session_date = '2026-03-01';                  // outside the sessions
            part('TEST01').T5_code = 'C1';                               // wide and long disagree
            task('TEST01', 'T2').team_named_s = '12';                    // team_named_s outside T4
            code('TEST01', 'T1').first_place = 'class settings';         // first_place outside T2/T5
            code('TEST03', 'T5').code_if_status_help_ignored = 'C1';     // recode ignores the rule
            part('TEST02').gender = 'Other';                             // not in the codebook list
            part('TEST03').P_B5_3 = '6';                                 // rating out of range
            part('TEST04').dur_bg_s = '12.5';                            // not a whole number
            t.q1_coding.push({ ...t.q1_coding[0] });                     // a key twice
        },
    });
    try {
        const { violations } = build(dir);
        const expect = [
            /tasks row \d+ \(TEST02_T1\): C0 with 1 help request/,
            /tasks row \d+ \(TEST02_T3\): NC, but time_s 170 is not the cap \(180 s\)/,
            /tasks row \d+ \(TEST01_T2\): time_s 130 is over the T2 cap of 120 s/,
            /participants row 3 \(TEST03\): order is "PG", but every teacher takes GP/,
            /participants row 4 \(TEST04\): session_date "2026-02-30" is not a date/,
            /participants row 3 \(TEST03\): session_date 2026-03-01 is outside 2026-01-10 to 2026-01-13/,
            /participants row 1 \(TEST01\): T5_code is "C1", but tasks has code "C0"/,
            /tasks row \d+ \(TEST01_T2\): team_named_s is for T4 only/,
            /task_coding row \d+ \(TEST01_T1\): first_place is for T2 and T5 only/,
            /task_coding row \d+ \(TEST03_T5\): code_if_status_help_ignored is "C1", .* gives C0\*/,
            /participants row 2 \(TEST02\): gender is "Other", not one of Female, Male/,
            /participants row 3 \(TEST03\): P_B5_3 is 6, not 1 to 5 or empty/,
            /participants row 4: dur_bg_s is "12.5", not a whole number or empty/,
            /q1_coding row 5: document id TEST01 appears twice/,
            /q1_coding: the codes are not exactly TEST01-TEST04/,
        ];
        for (const pattern of expect) {
            assert.ok(violations.some((v) => pattern.test(v)), `missing: ${pattern}\n${violations.join('\n')}`);
        }
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Open question 1's final codes, as the updated PX folder has them: the
// coders' code where they agreed, a settled code where they did not.
const Q1_WITH_FINALS = { q1_coding: [...COLUMNS.q1_coding, 'theme_final', 'stance_final'] };
function withFinals(t) {
    t.codebook.push(
        { tab: 'Q1_coding', variable: 'theme_final', label: 'Final theme', values: 'infrastructure; time; confidence; relevance; management; other', notes: '' },
        { tab: 'Q1_coding', variable: 'stance_final', label: 'Final stance', values: 'positive; conditional; negative', notes: '' });
    t.q1_coding[1].theme_coder_B = 'relevance';   // TEST02: the coders disagree on the theme
    for (const r of t.q1_coding) { r.theme_final = r.theme_coder_A; r.stance_final = r.stance_coder_A; }
}

test('the final codes of open question 1 are checked when the folder has them', () => {
    const clean = makeStudy({ columns: Q1_WITH_FINALS, edit: withFinals });
    const bad = makeStudy({
        columns: Q1_WITH_FINALS,
        edit: (t) => {
            withFinals(t);
            t.q1_coding[0].theme_final = 'confidence';   // both coders said time
            t.q1_coding[2].stance_final = '';            // no final stance
            t.q1_coding[1].theme_final = 'relevance';    // a disagreement settled on coder B: fine
        },
    });
    try {
        const ok = build(clean);
        assert.deepEqual(ok.violations, []);
        assert.equal(ok.docs.q1Coding.find((d) => d.id === 'TEST02').data.theme_final, 'time');
        const { violations } = build(bad);
        assert.ok(violations.some((v) => /q1_coding row 1 \(TEST01\): theme_final is "confidence", but both coders gave "time"/.test(v)), violations.join('\n'));
        assert.ok(violations.some((v) => /q1_coding row 3 \(TEST03\): stance_final is empty/.test(v)));
        assert.equal(violations.length, 2, violations.join('\n'));
    } finally {
        rmSync(clean, { recursive: true, force: true });
        rmSync(bad, { recursive: true, force: true });
    }
});

test("the manifest's updates are kept in the study document", () => {
    const update = { date: '2026-01-21', what: 'synthetic: final codes added' };
    const withUpdate = makeStudy({ manifestEdit: (m) => { m.updates = [update]; } });
    const without = makeStudy();
    try {
        assert.deepEqual(build(withUpdate).studyDoc.updates, [update]);
        assert.deepEqual(build(without).studyDoc.updates, []);
    } finally {
        rmSync(withUpdate, { recursive: true, force: true });
        rmSync(without, { recursive: true, force: true });
    }
});

test('every teacher answered the questionnaires in one order, GP: no counterbalancing', () => {
    // Correction of 30 October 2026: version G came after the background items,
    // before the orientation and the tasks, and version P after the tasks, for
    // every teacher. The planned order by code parity (GP for odd codes, PG
    // for even) was not used. Fails against the old rule: an even code with GP
    // was reported as needing PG.
    const allGp = makeStudy();
    const evenPg = makeStudy({ edit: (t) => { t.participants.find((p) => p.pid === 'TEST02').order = 'PG'; } });
    try {
        assert.deepEqual(build(allGp).violations.filter((v) => /order/.test(v)), [],
            'GP is right for odd and even codes alike');
        assert.deepEqual(build(evenPg).violations.filter((v) => /order/.test(v)),
            ['participants row 2 (TEST02): order is "PG", but every teacher takes GP']);
    } finally {
        rmSync(allGp, { recursive: true, force: true });
        rmSync(evenPg, { recursive: true, force: true });
    }
});

test('a column the codebook does not describe is a violation', () => {
    const dir = makeStudy({ edit: (t) => { t.codebook = t.codebook.filter((r) => r.variable !== 'Q2_hardest'); } });
    try { assert.ok(build(dir).violations.some((v) => /no entry describes open_responses\.Q2_hardest/.test(v))); }
    finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─── Writing and reading back ──────────────────────────────────────────────

test('the writer uses deterministic ids, batches of at most 500 and the study document last', async () => {
    // Enough codebook rows to need several batches.
    const dir = makeStudy({
        edit: (t) => { for (let k = 0; k < 1100; k++) t.codebook.push({ tab: 'Extra', variable: `x${k}`, label: 'synthetic', values: 'free text', notes: '' }); },
    });
    try {
        const built = build(dir);
        assert.deepEqual(built.violations, []);
        const db = fakeDb();
        const total = Object.values(built.docs).reduce((n, d) => n + d.length, 0) + 1;
        assert.equal(await lib.writeArchive(db, built, 'T1'), total);
        assert.ok(db.batches.length >= 3);
        assert.ok(db.batches.every((b) => b.length <= lib.MAX_BATCH));
        assert.equal(db.batches.at(-1).at(-1), 'researchArchive/PX', 'the study document goes last');
        assert.ok(db.store.has('researchArchive/PX/tasks/TEST01_T1'));
        assert.ok(db.store.has('researchArchive/PX/codebook/001'));
        assert.equal(db.store.get('researchArchive/PX').importedAt, 'T1');
        // A second run overwrites the same documents with the same data.
        const before = new Map([...db.store].filter(([k]) => k !== 'researchArchive/PX'));
        await lib.writeArchive(db, built, 'T2');
        assert.equal(db.store.size, before.size + 1);
        for (const [k, v] of before) assert.deepEqual(db.store.get(k), v, k);
        assert.deepEqual(lib.compareReadBack(built, await lib.readArchive(db, built)), []);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the read-back catches a changed value, a document the folder lacks and a missing study document', async () => {
    const dir = makeStudy();
    try {
        const built = build(dir);
        const db = fakeDb();
        assert.deepEqual(lib.compareReadBack(built, await lib.readArchive(db, built)).length > 0, true);
        await lib.writeArchive(db, built, 'T1');
        db.store.set('researchArchive/PX/tasks/TEST01_T1', { ...db.store.get('researchArchive/PX/tasks/TEST01_T1'), time_s: 151 });
        db.store.set('researchArchive/PX/openResponses/TEST99', { pid: 'TEST99' });
        let diff = lib.compareReadBack(built, await lib.readArchive(db, built));
        assert.ok(diff.some((m) => /^tasks: hash .* differs/.test(m)), diff.join('\n'));
        assert.ok(diff.some((m) => /^openResponses: 5 documents, expected 4/.test(m)));
        assert.ok(diff.some((m) => /^openResponses: holds 1 document\(s\) not in this folder \(TEST99\)/.test(m)));
        db.store.delete('researchArchive/PX');
        diff = lib.compareReadBack(built, await lib.readArchive(db, built));
        assert.ok(diff.includes('researchArchive/PX is missing'));
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ─── Where it may write ─────────────────────────────────────────────────────

test('the import targets only ar-vet, or the emulator under a demo- project', () => {
    const t = lib.resolveArchiveTarget;
    assert.deepEqual(t({}), { ok: true, mode: 'research', projectId: 'ar-vet', credentialsPath: null, emulatorHost: null });
    assert.equal(t({ GOOGLE_APPLICATION_CREDENTIALS: '/k.json' }).credentialsPath, '/k.json');
    assert.match(t({}, 'ar-vet-px').reason, /lives in the master platform, "ar-vet", not "ar-vet-px"/);
    assert.match(t({ FIREBASE_PROJECT_ID: 'ar-vet-px' }).reason, /FIREBASE_PROJECT_ID is "ar-vet-px"/);
    assert.match(t({ GOOGLE_CLOUD_PROJECT: 'other' }).reason, /GOOGLE_CLOUD_PROJECT is "other"/);
    assert.match(t({ FIREBASE_CONFIG: '{"projectId":"other"}' }).reason, /FIREBASE_CONFIG/);
    assert.equal(t({ FIREBASE_PROJECT_ID: 'ar-vet' }).ok, true);
    const emu = { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' };
    assert.equal(t(emu).projectId, 'demo-ar-vet');
    assert.equal(t(emu).mode, 'emulator');
    assert.match(t(emu, 'ar-vet').reason, /needs a demo- project/);
    assert.match(t({ FIRESTORE_EMULATOR_HOST: '10.0.0.5:8080' }).reason, /loopback/);
    assert.match(t({ ...emu, GOOGLE_APPLICATION_CREDENTIALS: '/k.json' }).reason, /emulator run/);
});

test('the key must be a service account of ar-vet, and the confirm phrase names the study', () => {
    const target = { projectId: 'ar-vet', credentialsPath: '/k.json' };
    assert.match(lib.checkKey(target, () => JSON.stringify({ type: 'service_account', project_id: 'ar-vet-px' })).reason,
        /belongs to project "ar-vet-px", not "ar-vet"/);
    assert.match(lib.checkKey(target, () => JSON.stringify({ type: 'authorized_user' })).reason, /not a service-account key/);
    assert.match(lib.checkKey(target, () => { throw Object.assign(new Error('x'), { code: 'ENOENT' }); }).reason, /cannot read the key/);
    assert.equal(lib.checkKey(target, () => JSON.stringify({ type: 'service_account', project_id: 'ar-vet' })).ok, true);
    assert.equal(lib.confirmPhrase('PX'), 'archive-px');
});

// ─── The command line, without connecting ──────────────────────────────────

function run(args, env = {}) {
    return spawnSync(process.execPath, [SCRIPT, ...args], {
        encoding: 'utf8', cwd: repo, env: { PATH: process.env.PATH, HOME: tmpdir(), ...env },
    });
}

test('the command line checks a folder without credentials and never writes without them', () => {
    const dir = makeStudy();
    try {
        const dry = run([dir]);
        assert.equal(dry.status, 0, dry.stderr);
        assert.match(dry.stdout, /dry run: nothing is written/);
        assert.match(dry.stdout, /every row passes the codebook and the protocol/);
        assert.match(dry.stdout, /tasks\s+24 documents\s+sha256 [0-9a-f]{64}/);
        assert.match(dry.stdout, /Not connected/);
        assert.match(dry.stdout, /--confirm=archive-px/);
        const write = run([dir, '--confirm=archive-px']);
        assert.equal(write.status, 2);
        assert.match(write.stderr, /set GOOGLE_APPLICATION_CREDENTIALS/);
        const phrase = run([dir, '--confirm=yes']);
        assert.equal(phrase.status, 2);
        assert.match(phrase.stderr, /--confirm must be archive-px/);
        const other = run([dir, '--project', 'ar-vet-px']);
        assert.equal(other.status, 2);
        assert.match(other.stderr, /master platform/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the command line runs when reached through a symlinked folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'archive-link-'));
    try {
        // A junction on Windows, which needs neither admin rights nor Developer Mode.
        symlinkSync(resolve(repo, 'scripts'), join(dir, 'scripts'), process.platform === 'win32' ? 'junction' : 'dir');
        const r = spawnSync(process.execPath, [join(dir, 'scripts', 'import-research-archive.mjs')], {
            encoding: 'utf8', env: { PATH: process.env.PATH, HOME: tmpdir() },
        });
        assert.equal(r.status, 2, 'a URL comparison of the entry point would have exited 0 having done nothing');
        assert.match(r.stderr, /give one argument, the study folder/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the command line refuses a folder inside the repository and stops on a bad folder', () => {
    const inside = run([resolve(repo, 'docs')]);
    assert.equal(inside.status, 2);
    assert.match(inside.stderr, /inside the repository/);
    const bad = makeStudy({ edit: (t) => { t.participants[0].order = 'PG'; } });
    const changed = makeStudy({ afterManifest: (d) => writeFileSync(join(d, FILES.codebook), 'tab\n') });
    try {
        const r = run([bad]);
        assert.equal(r.status, 1);
        assert.match(r.stdout, /1 problem\(s\), so nothing is written/);
        assert.match(r.stdout, /order is "PG", but every teacher takes GP/);
        const c = run([changed]);
        assert.equal(c.status, 1);
        assert.match(c.stderr, /Stopped, nothing written: data\/codebook\.csv: SHA-256 is/);
    } finally {
        rmSync(bad, { recursive: true, force: true });
        rmSync(changed, { recursive: true, force: true });
    }
});
