/**
 * The Research programme section of the hub's Admin tab (ar-app/js/research-archive.js).
 *
 * The studies of the research programme, the archive's among them, show inside the platform, with the
 * owner's own account only, and the owner chooses what the section shows. Pinned here:
 *
 *   - the CSV download is the imported file, byte for byte: the archive's rows, put back in the files'
 *     own format, give the original text and its SHA-256, and the rows hash to what the import
 *     recorded. Checked against scripts/research-archive-lib.mjs itself (its parser, its typing of PX's
 *     whole-number columns, its collectionHash), so the page cannot drift from the import;
 *   - the integrity line says "identical" only when the hash proves it, and says when rows are missing
 *     or changed;
 *   - the layout: saved studies in their order, a study imported since at the end, a study whose records
 *     have gone kept in place;
 *   - the programme: its four studies under fixed ids and names, the ones not yet run as planned cards,
 *     a card the owner made for one before the names filed under the study's id, and the rules' list of
 *     programme ids the same as the page's. The programme holds no days of its own (owner's decision of
 *     18 December 2026): a study's days are the ones the owner sets in Arrange, and until then its card
 *     reads "Dates to be set";
 *   - a saved stage has exactly the shape isValidResearchStage in firestore.rules allows, read out of the
 *     rules file;
 *   - the page writes the layout and never the archive, shows for the designated admin only, and every
 *     line of its copy is in the hub's table in both languages, the English being the call site's
 *     fallback.
 *
 * Every row here is synthetic (codes TEST01 to TEST03); no study data are read or committed.
 * tests/e2e/research-archive.spec.mjs drives the section itself.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const lib = await import(pathToFileURL(resolve(repo, 'scripts/research-archive-lib.mjs')).href);

const SRC = read('ar-app/js/research-archive.js');
const HUB = hubSource();
const RULES = read('firestore.rules');

/**
 * The module as hub.html loads it. Run in the test's realm, so the arrays and
 * objects it returns compare equal to the ones written here; `win` stands in
 * for the page's window (the module's root) when given.
 */
function load(win) {
    if (!win) {
        vm.runInThisContext(SRC);
        return globalThis.MARSVET_ResearchArchive;
    }
    globalThis.window = win;
    try { vm.runInThisContext(SRC); } finally { delete globalThis.window; }
    return win.MARSVET_ResearchArchive;
}
const RA = load();
const sha = (text) => createHash('sha256').update(text).digest('hex');

// ─── Synthetic tables, typed as the import types them ───────────────────────

const TASK_COLUMNS = ['pid', 'task', 'code', 'time_s', 'help_requests', 'team_named_s', 'observer_notes'];
// Every awkward value the files' format allows: a comma, quotes, a line
// break, an empty field, a range Excel would turn into a date, Greek, and a
// character outside the Basic Multilingual Plane.
const TASKS_CSV = [
    TASK_COLUMNS.join(','),
    'TEST01,T1,C1,150,2,,"looked ""here"", then\nthere"',
    'TEST01,T4,C0,60,0,40,ok',
    'TEST02,T1,NC,240,1,,"Δοκιμή, με κόμμα"',
    'TEST03,T1,,,,,1-3 🙂',
].join('\n') + '\n';

/** Rows of a CSV text as the import stores them: '' is null, PX's whole-number columns are numbers. */
function typed(text, idCols, isInt) {
    const [header, ...records] = lib.parseCsv(text);
    return records.map((r) => {
        const strings = Object.fromEntries(header.map((h, j) => [h, r[j]]));
        const data = {};
        for (const c of header) data[c] = strings[c] === '' ? null : isInt(c) && /^(0|[1-9][0-9]*)$/.test(strings[c]) ? Number(strings[c]) : strings[c];
        return { id: idCols.map((c) => strings[c]).join('_'), data };
    });
}
const pxTasks = lib.STUDIES.PX.tables.tasks;
const TASK_DOCS = typed(TASKS_CSV, pxTasks.id, pxTasks.int);
const TASK_FILE = { path: 'data/TEST_tasks.csv', table: 'tasks', subcollection: 'tasks', columns: TASK_COLUMNS, rows: 4, sha256: sha(TASKS_CSV) };
const TASK_RECORD = { documents: TASK_DOCS.length, sha256: lib.collectionHash(TASK_DOCS) };

// ─── The CSV is the imported file ───────────────────────────────────────────

test('canonicalJson is the import\'s, value for value', () => {
    const values = [null, 0, 7, 'x', 'Δ "q"\n', [1, null, 'a'], { b: 1, a: { d: [2], c: null } }, TASK_DOCS[0].data];
    for (const v of values) assert.equal(RA.canonicalJson(v), lib.canonicalJson(v));
});

test('the rows hash to what the import recorded', async () => {
    assert.equal(sha(RA.collectionHashText(TASK_DOCS)), TASK_RECORD.sha256);
    // In any order: the import sorts by id before hashing, and so does the page.
    assert.equal(sha(RA.collectionHashText([...TASK_DOCS].reverse())), TASK_RECORD.sha256);
    assert.equal(await RA.sha256Hex(RA.collectionHashText(TASK_DOCS)), TASK_RECORD.sha256);
});

test('the stored rows give back the original file byte for byte', async () => {
    const csv = RA.buildCsv(TASK_COLUMNS, [...TASK_DOCS].reverse());
    assert.equal(csv, TASKS_CSV);
    assert.equal(await RA.sha256Hex(csv), TASK_FILE.sha256);
    // And the import reads it back to the same documents.
    assert.deepEqual(typed(csv, pxTasks.id, pxTasks.int), TASK_DOCS);
});

test('a field is quoted only when the format needs it, and a missing value is empty', () => {
    assert.equal(RA.csvField(null), '');
    assert.equal(RA.csvField(undefined), '');
    assert.equal(RA.csvField(0), '0');
    assert.equal(RA.csvField(240), '240');
    assert.equal(RA.csvField('1-3'), '1-3');
    assert.equal(RA.csvField(' padded '), ' padded ');
    assert.equal(RA.csvField('a,b'), '"a,b"');
    assert.equal(RA.csvField('say "hi"'), '"say ""hi"""');
    assert.equal(RA.csvField('two\nlines'), '"two\nlines"');
    assert.equal(RA.csvField('cr\r'), '"cr\r"');
});

test('a field the import added to the documents stays out of the file', () => {
    // The codebook's documents carry `row`, its row number; the file never had it.
    const book = [{ id: '001', data: { tab: 'all tabs', variable: 'pid', label: 'Code', values: null, notes: null, row: 1 } }];
    assert.equal(RA.buildCsv(['tab', 'variable', 'label', 'values', 'notes'], book), 'tab,variable,label,values,notes\nall tabs,pid,Code,,\n');
});

// ─── The integrity line ─────────────────────────────────────────────────────

test('rows as imported, in a file of the same order, read as identical', async () => {
    const check = await RA.verifyTable(TASK_FILE, TASK_RECORD, TASK_DOCS);
    assert.equal(check.stored, true);
    assert.equal(check.identical, true);
    assert.equal(check.rows, 4);
    assert.equal(check.csv, TASKS_CSV);
});

test('a file kept in another order is the same rows, but not called identical', async () => {
    // Rows in the file not in id order: the page writes id order.
    const lines = TASKS_CSV.trimEnd().split('\n');
    const reordered = [lines[0], lines[3], lines[1], lines[2], lines[4]].join('\n') + '\n';
    const check = await RA.verifyTable({ ...TASK_FILE, sha256: sha(reordered) }, TASK_RECORD, TASK_DOCS);
    assert.equal(check.stored, true);
    assert.equal(check.identical, false);
});

test('a missing or changed row is reported, never passed', async () => {
    const fewer = await RA.verifyTable(TASK_FILE, TASK_RECORD, TASK_DOCS.slice(1));
    assert.equal(fewer.stored, false);
    assert.equal(fewer.rows, 3);
    assert.equal(fewer.expectedRows, 4);
    assert.equal(fewer.identical, false);
    const changed = TASK_DOCS.map((d) => (d.id === 'TEST01_T4' ? { id: d.id, data: { ...d.data, time_s: 61 } } : d));
    const edited = await RA.verifyTable(TASK_FILE, TASK_RECORD, changed);
    assert.equal(edited.stored, false);
    assert.equal(edited.rows, edited.expectedRows);
    // A number stored as text is a change too, though the CSV would look the same.
    const retyped = TASK_DOCS.map((d) => (d.id === 'TEST01_T4' ? { id: d.id, data: { ...d.data, time_s: '60' } } : d));
    const asText = await RA.verifyTable(TASK_FILE, TASK_RECORD, retyped);
    assert.equal(asText.stored, false);
    assert.equal(asText.identical, true);
});

test('what cannot be checked is null, not a pass', async () => {
    const noRecord = await RA.verifyTable(TASK_FILE, undefined, TASK_DOCS);
    assert.equal(noRecord.stored, null);
    assert.equal(noRecord.expectedRows, null);
    const noFileHash = await RA.verifyTable({ ...TASK_FILE, sha256: undefined }, TASK_RECORD, TASK_DOCS);
    assert.equal(noFileHash.identical, null);
    // A browser without Web Crypto still gets the rows and the CSV.
    const plain = load({});
    const unchecked = await plain.verifyTable(TASK_FILE, TASK_RECORD, TASK_DOCS);
    assert.equal(unchecked.stored, null);
    assert.equal(unchecked.identical, null);
    assert.equal(unchecked.csv, TASKS_CSV);
});

// ─── The layout ─────────────────────────────────────────────────────────────

const study = (id, first, title = `Study ${id}`) => ({ id, data: { study: { id, title, sessions: { first, last: first } }, files: [] } });
/** The programme's studies run on the platform, in programme order. */
const PLATFORM_PROGRAMME = ['formative-evaluation', 'classroom-evaluation-1', 'classroom-evaluation-2'];

test('saved stages come in their order, then studies imported since, earliest sessions first', () => {
    const studies = [study('TESTB', '2026-03-01'), study('TESTA', '2026-01-01'), study('TESTC', '2026-02-01'), study('TESTD', '')];
    const stages = RA.mergeStages(studies, [
        { id: 'stage-w1', data: { kind: 'platform', label: 'Teacher workshop', note: 'n', from: '2026-10-30', to: '2026-10-31', order: 0, visible: true } },
        { id: 'TESTB', data: { kind: 'archive', label: 'Renamed', note: '', order: 1, visible: false, hiddenTables: ['codebook'] } },
    ]);
    assert.deepEqual(stages.map((s) => s.id), ['stage-w1', 'TESTB', 'TESTA', 'TESTC', 'TESTD', ...PLATFORM_PROGRAMME]);
    assert.deepEqual(stages.map((s) => s.saved), [true, true, false, false, false, false, false, false]);
    const [w1, b, a] = stages;
    assert.equal(w1.kind, 'platform');
    assert.equal(w1.study, null);
    assert.equal(w1.from, '2026-10-30');
    assert.equal(b.label, 'Renamed');
    assert.equal(b.visible, false);
    assert.deepEqual(b.hiddenTables, ['codebook']);
    assert.equal(b.study.study.id, 'TESTB');
    // A study nobody has arranged yet shows, under its own title.
    assert.equal(a.visible, true);
    assert.equal(a.label, '');
    assert.deepEqual(a.hiddenTables, []);
});

test('a saved stage whose study has left the archive keeps its place, with no study', () => {
    const stages = RA.mergeStages([], [{ id: 'TESTGONE', data: { kind: 'archive', label: 'Old', note: '', order: 0, visible: true } }]);
    assert.deepEqual(stages.map((s) => s.id), ['TESTGONE', ...PLATFORM_PROGRAMME]);
    assert.equal(stages[0].study, null);
    assert.equal(stages[0].kind, 'archive');
});

test('a malformed stage document is read safely', () => {
    const [s] = RA.mergeStages([], [{ id: 'stage-x', data: { kind: 'platform', label: 7, order: 'first', hiddenTables: 'codebook', visible: 'no' } }]);
    assert.equal(s.label, '');
    assert.equal(s.order, RA.LIMITS.ORDER_MAX);
    assert.deepEqual(s.hiddenTables, []);
    assert.equal(s.visible, true, 'only an explicit false hides a stage');
});

// ─── The research programme ─────────────────────────────────────────────────

test('the programme names its four studies, the teacher evaluation being the PX archive', () => {
    assert.deepEqual(RA.PROGRAMME.map((p) => [p.id, p.name, p.paper]), [
        ['teacher-evaluation', 'Teacher evaluation', 'PX'],
        ['formative-evaluation', 'Formative evaluation (experts and learners)', 'P3'],
        ['classroom-evaluation-1', 'Classroom evaluation 1', 'P4'],
        ['classroom-evaluation-2', 'Classroom evaluation 2', 'P5'],
    ]);
    assert.deepEqual(RA.PROGRAMME.filter((p) => p.archive).map((p) => p.archive), ['PX']);
    assert.deepEqual(RA.PROGRAMME.filter((p) => !p.archive).map((p) => p.id), PLATFORM_PROGRAMME);
});

test('the rules take the programme\'s platform ids, and the page takes the rules\' ids', () => {
    const fn = RULES.slice(RULES.indexOf('function isValidResearchStage'), RULES.indexOf('match /researchStages/'));
    const listed = fn.match(/stageId in \[([^\]]*)\]/);
    assert.ok(listed, 'isValidResearchStage must list the programme ids');
    assert.deepEqual([...listed[1].matchAll(/'([^']+)'/g)].map((x) => x[1]), PLATFORM_PROGRAMME);
    for (const id of PLATFORM_PROGRAMME) assert.match(id, RA.STAGE_ID.platform);
    for (const id of ['teacher-evaluation', 'classroom-evaluation-3', 'stage-P3', 'Formative-evaluation']) {
        assert.doesNotMatch(id, RA.STAGE_ID.platform);
    }
    assert.match('PX', RA.STAGE_ID.archive);
});

test('every study of the programme shows, the ones not yet run as planned cards', () => {
    const stages = RA.mergeStages([study('PX', '2026-05-12', 'PX teacher evaluation')], []);
    assert.deepEqual(stages.map((s) => s.id), ['PX', ...PLATFORM_PROGRAMME]);
    assert.deepEqual(stages.map((s) => RA.stageName(s)), [
        'Teacher evaluation', 'Formative evaluation (experts and learners)', 'Classroom evaluation 1', 'Classroom evaluation 2',
    ]);
    const planned = stages.slice(1);
    for (const s of planned) {
        assert.equal(s.kind, 'platform');
        assert.equal(s.saved, false);
        assert.equal(s.visible, true);
        assert.equal(RA.studyStatus(s, '2026-10-25'), 'planned');
    }
    assert.equal(RA.studyStatus(stages[0], '2026-10-25'), 'done');
});

test('a card the owner made for a study of the programme becomes that study, under its fixed id', () => {
    const stages = RA.mergeStages([study('PX', '2026-05-12')], [
        { id: 'PX', data: { kind: 'archive', label: '', note: '', order: 0, visible: true } },
        { id: 'stage-ab12', data: { kind: 'platform', label: 'P3 pilot', note: 'Lyceum', from: '2026-10-30', to: '2026-10-31', order: 1, visible: true } },
        { id: 'stage-cd34', data: { kind: 'platform', label: 'P35 follow-up', note: '', order: 2, visible: true } },
    ]);
    assert.deepEqual(stages.map((s) => s.id), ['PX', 'formative-evaluation', 'stage-cd34', 'classroom-evaluation-1', 'classroom-evaluation-2']);
    const p3 = stages[1];
    assert.equal(p3.adoptedFrom, 'stage-ab12');
    assert.equal(p3.saved, false, 'saved again under the fixed id');
    assert.equal(p3.note, 'Lyceum');
    assert.equal(p3.from, '2026-10-30');
    assert.equal(RA.stageName(p3), 'Formative evaluation (experts and learners)');
    // "P35" is not P3: a code is a whole word.
    assert.equal(RA.stageName(stages[2]), 'P35 follow-up');
    // Once saved under the fixed id, the card is the study itself.
    const again = RA.mergeStages([], [{ id: 'formative-evaluation', data: { kind: 'platform', label: 'Formative evaluation (experts and learners)', note: '', order: 0, visible: true } }]);
    assert.deepEqual(again.map((s) => s.id), PLATFORM_PROGRAMME);
    assert.equal(again[0].saved, true);
    assert.equal(again[0].adoptedFrom, undefined);
});

test('a study shows the programme\'s name, else the owner\'s, else the import\'s', () => {
    assert.equal(RA.stageName({ id: 'PX', kind: 'archive', label: 'Renamed', study: { study: { title: 'PX teacher evaluation' } } }), 'Teacher evaluation');
    assert.equal(RA.stageName({ id: 'TESTA', kind: 'archive', label: 'Pilot', study: { study: { title: 'Study TESTA' } } }), 'Pilot');
    assert.equal(RA.stageName({ id: 'TESTA', kind: 'archive', label: '', study: { study: { title: 'Study TESTA' } } }), 'Study TESTA');
    assert.equal(RA.stageName({ id: 'TESTA', kind: 'archive', label: '', study: null }), 'TESTA');
    assert.equal(RA.stageName({ id: 'stage-w1', kind: 'platform', label: '' }), 'Study run on the platform');
    // An archive study never takes a platform study's name, nor the other way round.
    assert.equal(RA.stageName({ id: 'formativeevaluation', kind: 'archive', label: '', study: null }), 'formativeevaluation');
    assert.equal(RA.stageName({ id: 'PX', kind: 'platform', label: 'Own' }), 'Own');
});

test('a study run on the platform reads its status from its days', () => {
    const day = '2026-10-25';
    const card = (id, from, to) => ({ id, kind: 'platform', label: 'x', from, to });
    assert.equal(RA.studyStatus(card('formative-evaluation', '2026-10-30', '2026-10-31'), day), 'planned');
    assert.equal(RA.studyStatus(card('formative-evaluation', '2026-10-20', '2026-10-31'), day), 'now');
    assert.equal(RA.studyStatus(card('formative-evaluation', '2026-10-01', '2026-10-02'), day), 'done');
    assert.equal(RA.studyStatus(card('stage-w1', '', ''), day), null, 'a study the owner added has no status until it has days');
    assert.equal(RA.studyStatus({ id: 'TESTA', kind: 'archive', study: null }, day), null);
});

test('the programme books no days: a study still to run waits for the days the owner sets', () => {
    // The study days are the owner's, set in Arrange and saved to researchStages; the public code
    // carries none (owner's decision of 18 December 2026). This pin was "a study still to run shows
    // its booked days", and is rewritten on purpose.
    for (const p of RA.PROGRAMME) {
        assert.deepEqual(Object.keys(p).filter((k) => !['id', 'name', 'paper', 'archive'].includes(k)), [], p.id);
    }
    assert.equal(RA.plannedRange, undefined, 'no helper reads booked days');
    const literal = SRC.slice(SRC.indexOf('const PROGRAMME = ['), SRC.indexOf('];', SRC.indexOf('const PROGRAMME = [')));
    assert.ok(literal.length > 0);
    assert.doesNotMatch(literal, /planned|\d{4}-\d{2}-\d{2}/, 'no day is written into the programme');
    assert.doesNotMatch(SRC, /\bplanned\s*:\s*\{/);
    const stages = RA.mergeStages([], []);
    assert.deepEqual(stages.map((s) => [s.id, s.from, s.to]), PLATFORM_PROGRAMME.map((id) => [id, '', '']));
    // With no days, a programme study reads as planned on any day, and its card says the dates are to be set.
    for (const day of ['2026-10-25', '2027-01-20', '2099-06-01']) {
        for (const s of stages) assert.equal(RA.studyStatus(s, day), 'planned');
    }
    // Days of its own move it, as for any study.
    const own = { id: 'formative-evaluation', kind: 'platform', label: '', from: '2027-01-18', to: '2027-02-19' };
    assert.equal(RA.studyStatus(own, '2027-01-20'), 'now');
    assert.equal(RA.studyStatus(own, '2027-03-01'), 'done');
    // And a study the owner adds has no status until it has days.
    assert.equal(RA.studyStatus({ id: 'stage-w1', kind: 'platform', label: 'x', from: '', to: '' }, '2027-01-20'), null);
});

test('a card with no days says the dates are to be set, and Arrange offers empty day fields', () => {
    // The card's line and Arrange's date row read the stage's own days only.
    const card = SRC.slice(SRC.indexOf('function platformCard('), SRC.indexOf('// What an examiner needs'));
    assert.match(card, /text: range \|\| _t\('hub\.ra\.noDates', 'Dates to be set'\)/);
    const dates = SRC.slice(SRC.indexOf('function datesRow('), SRC.indexOf('function tablesChoice('));
    assert.match(dates, /value: stage\[key\]/);
    assert.doesNotMatch(dates, /ra-plan|hub\.ra\.planned/);
    assert.doesNotMatch(HUB, /hub\.ra\.planned'/, 'the "Planned: {range}" line is gone from the copy');
});

test('a programme study is saved under the programme\'s name', () => {
    const now = { __serverTimestamp: true };
    const doc = RA.stageDocument({ id: 'formative-evaluation', kind: 'platform', label: 'P3 pilot', note: 'Lyceum', from: '2026-10-30', to: '2026-10-31' }, 1, 'uid-1', now);
    assert.equal(doc.label, 'Formative evaluation (experts and learners)');
    assert.equal(doc.note, 'Lyceum');
    assert.equal(RA.stageDocument({ id: 'classroom-evaluation-1', kind: 'platform', label: '' }, 2, 'uid-1', now).label, 'Classroom evaluation 1');
    // The layout check needs no name for a programme study.
    assert.deepEqual(RA.stageProblems([{ id: 'classroom-evaluation-2', kind: 'platform', label: '' }]), []);
});

// ─── What is saved matches the rules ────────────────────────────────────────

/** A string list in isValidResearchStage, read from firestore.rules. */
function rulesList(method) {
    const fn = RULES.slice(RULES.indexOf('function isValidResearchStage'));
    const m = fn.match(new RegExp(`d\\.keys\\(\\)\\.${method}\\(\\[([^\\]]*)\\]\\)`));
    assert.ok(m, `isValidResearchStage must keep its ${method} list`);
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

test('a saved stage has exactly the keys the rules allow, and the limits are the rules\'', () => {
    const allowed = new Set(rulesList('hasOnly'));
    const required = rulesList('hasAll');
    const now = { __serverTimestamp: true };
    const archive = RA.stageDocument({ id: 'TESTA', kind: 'archive', label: '  Teacher evaluation ', note: 'x', visible: false, hiddenTables: ['codebook'], from: '2026-01-01' }, 3, 'uid-1', now);
    const platform = RA.stageDocument({ id: 'stage-p3', kind: 'platform', label: 'P3 pilot', note: '', visible: true, hiddenTables: ['x'], from: '2026-10-30', to: '' }, 0, 'uid-1', now);
    for (const doc of [archive, platform]) {
        for (const k of Object.keys(doc)) assert.ok(allowed.has(k), `${k} is not a key the rules allow`);
        for (const k of required) assert.ok(k in doc, `${k} is required by the rules`);
        assert.equal(doc.updatedAt, now);
        assert.equal(doc.updatedBy, 'uid-1');
    }
    assert.deepEqual(archive, { kind: 'archive', label: 'Teacher evaluation', note: 'x', order: 3, visible: false, hiddenTables: ['codebook'], updatedAt: now, updatedBy: 'uid-1' });
    // Dates only on a platform stage, and only when they are days.
    assert.deepEqual(platform, { kind: 'platform', label: 'P3 pilot', note: '', order: 0, visible: true, from: '2026-10-30', updatedAt: now, updatedBy: 'uid-1' });

    const fn = RULES.slice(RULES.indexOf('function isValidResearchStage'), RULES.indexOf('match /researchStages/'));
    assert.ok(fn.includes(`d.label.size() <= ${RA.LIMITS.LABEL_MAX}`));
    assert.ok(fn.includes(`d.note.size() <= ${RA.LIMITS.NOTE_MAX}`));
    assert.ok(fn.includes(`d.order <= ${RA.LIMITS.ORDER_MAX}`));
    assert.ok(fn.includes(`d.hiddenTables.size() <= ${RA.LIMITS.HIDDEN_MAX}`));
    const long = RA.stageDocument({ kind: 'platform', label: 'x'.repeat(500), note: 'y'.repeat(5000), hiddenTables: [] }, 5000, 'u', now);
    assert.equal(long.label.length, RA.LIMITS.LABEL_MAX);
    assert.equal(long.note.length, RA.LIMITS.NOTE_MAX);
    assert.equal(long.order, RA.LIMITS.ORDER_MAX);
    const many = RA.stageDocument({ kind: 'archive', label: '', note: '', hiddenTables: Array.from({ length: 80 }, (_, k) => `t${k}`) }, 0, 'u', now);
    assert.equal(many.hiddenTables.length, RA.LIMITS.HIDDEN_MAX);
});

test('a new platform stage gets an id the rules accept, and never one already taken', () => {
    const fn = RULES.slice(RULES.indexOf('function isValidResearchStage'));
    const pattern = new RegExp(fn.match(/d\.kind == 'platform' &&[\s\S]*?stageId\.matches\('([^']+)'\)/)[1]);
    const now = Date.UTC(2026, 9, 24, 12);
    const first = RA.newStageId(new Set(), now, () => 0);
    assert.match(first, pattern);
    // Far in the future too.
    assert.match(RA.newStageId(new Set(), Date.UTC(2200, 0, 1), () => 0.999), pattern);
    let k = 0;
    const second = RA.newStageId(new Set([first]), now, () => [0, 0, 0.5][k++]);
    assert.notEqual(second, first);
    assert.match(second, pattern);
});

test('a layout with an unnamed platform stage or dates the wrong way round is not saved', () => {
    assert.deepEqual(RA.stageProblems([{ kind: 'archive', label: '' }, { kind: 'platform', label: 'P3', from: '2026-10-30', to: '2026-10-31' }]), []);
    assert.equal(RA.stageProblems([{ kind: 'platform', label: '   ' }]).length, 1);
    const [dates] = RA.stageProblems([{ kind: 'platform', label: 'P3', from: '2026-11-01', to: '2026-10-31' }]);
    assert.match(dates, /P3/);
});

// ─── What the page shows ────────────────────────────────────────────────────

test('days and spans read the way the hub writes dates', () => {
    assert.equal(RA.formatDay('2026-10-05'), '5 Oct 2026');
    assert.equal(RA.formatDay('2026-13-05'), '');
    assert.equal(RA.formatRange('2026-10-05', '2026-10-23'), '5–23 Oct 2026');
    assert.equal(RA.formatRange('2026-10-30', '2026-11-02'), '30 Oct – 2 Nov 2026');
    assert.equal(RA.formatRange('2026-12-30', '2027-01-02'), '30 Dec 2026 – 2 Jan 2027');
    assert.equal(RA.formatRange('2026-10-30', '2026-10-30'), '30 Oct 2026');
    assert.equal(RA.formatRange('2026-10-30', ''), '30 Oct 2026');
    assert.equal(RA.formatRange('', ''), '');
    assert.equal(RA.today(new Date(2026, 9, 5, 23, 59)), '2026-10-05');
});

test('a stage reads as completed, under way or planned from its days', () => {
    const day = '2026-10-25';
    assert.equal(RA.stageStatus('2026-10-05', '2026-10-23', day), 'done');
    assert.equal(RA.stageStatus('2026-10-30', '2026-10-31', day), 'planned');
    assert.equal(RA.stageStatus('2026-10-20', '2026-10-31', day), 'now');
    assert.equal(RA.stageStatus('2026-10-25', '2026-10-25', day), 'now');
    // One day given: it is both the first and the last.
    assert.equal(RA.stageStatus('2026-10-24', '', day), 'done');
    assert.equal(RA.stageStatus('', '2026-11-02', day), 'planned');
    assert.equal(RA.stageStatus('', '', day), null);
    assert.equal(RA.stageStatus('30/10/2026', 'soon', day), null);
});

test('table names read as words', () => {
    assert.equal(RA.tableName('open_responses'), 'Open responses');
    assert.equal(RA.tableName('q1_coding'), 'Q1 coding');
    assert.equal(RA.tableName('participants'), 'Participants');
});

test('column hints come from the codebook as the import reads it', () => {
    const book = [
        { id: '001', data: { tab: 'all tabs', variable: 'pid', label: 'Code', values: 'TEST01-TEST03', row: 1 } },
        { id: '002', data: { tab: 'Tasks', variable: 'code', label: 'Outcome', values: 'C0; C1; NC', row: 2 } },
        { id: '003', data: { tab: 'Tasks', variable: 'code', label: 'A later entry', values: '', row: 3 } },
        { id: '004', data: { tab: 'Task_coding', variable: 'pid, task', label: 'Keys', values: '', row: 4 } },
        { id: '005', data: { tab: 'Tasks', variable: 'pid', label: 'Own entry', values: '', row: 5 } },
    ];
    assert.deepEqual(RA.codebookHints(book, 'tasks'), { pid: 'Own entry', code: 'Outcome — C0; C1; NC' });
    assert.deepEqual(RA.codebookHints(book, 'task_coding'), { pid: 'Keys', task: 'Keys' });
    assert.deepEqual(RA.codebookHints(book, 'participants'), { pid: 'Code — TEST01-TEST03' });
    assert.equal(RA.codebookFile({ files: [TASK_FILE, { subcollection: 'codebook', columns: ['tab', 'variable', 'label', 'values', 'notes'] }] }).subcollection, 'codebook');
    assert.equal(RA.codebookFile({ files: [TASK_FILE] }), null);
});

// ─── Reads, writes, and who sees it ─────────────────────────────────────────

test('the page reads the archive and writes only the layout', () => {
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.match(code, /const ARCHIVE = 'researchArchive';/);
    assert.match(code, /const STAGES = 'researchStages';/);
    // Every reference into the archive ends in a read, from the server: a
    // read the browser's cache answered offline would have called the
    // archive empty, or a table damaged, when it was only out of reach.
    assert.match(code, /const SERVER = \{ source: 'server' \};/);
    const archiveRefs = [...code.matchAll(/collection\(ARCHIVE\)[^;]*;/g)].map((m) => m[0]);
    assert.ok(archiveRefs.length >= 3, 'the archive is read');
    for (const ref of archiveRefs) {
        assert.match(ref, /\.get\(SERVER\)/, ref);
        assert.doesNotMatch(ref, /\.get\(\)/, ref);
        assert.doesNotMatch(ref, /\.(set|update|delete|add)\(/, ref);
    }
    assert.match(code, /db\.collection\(STAGES\)\.get\(SERVER\)/, 'the layout is read from the server too');
    assert.doesNotMatch(code, /onSnapshot/, 'no listener, whose first answer can come from the cache');
    // Every Firestore write goes through one batch, onto the layout.
    const batchCalls = [...code.matchAll(/\bbatch\.(\w+)\(([^)]*\))?/g)].map((m) => m[0]);
    assert.ok(batchCalls.length >= 3, 'the layout is written in a batch');
    for (const call of batchCalls) assert.match(call, /^batch\.(set|delete)\(db\.collection\(STAGES\)|^batch\.commit\(/, call);
    assert.doesNotMatch(code, /\.doc\([^)]*\)\s*\.(set|update|delete)\(/, 'no write outside the batch');
    assert.doesNotMatch(code, /collection\([^)]*\)\s*\.add\(/, 'no write outside the batch');
    assert.doesNotMatch(code, /runTransaction/);
});

test('the section shows for the designated admin only, on the test the rules use', () => {
    assert.match(HUB, /<div class="section-card" id="ra-card" hidden>/, 'hidden until the module shows it');
    // The same test the rules use, because it IS the rules: the hub asks them
    // (MARSVET_isDesignatedAdmin reads researchArchive) rather than comparing
    // an address of its own.
    assert.match(HUB, /window\.currentTeacher\.isDesignatedAdmin = isDesignated;/);
    assert.match(HUB, /isDesignated = \(await designatedProbe\) === true;/);
    assert.match(RULES, /function isDesignatedAdmin\(\) \{\s*return request\.auth != null &&\s*request\.auth\.token\.get\('admin', false\) == true;\s*\}/);
    assert.match(SRC, /teacher\.isDesignatedAdmin !== true\) \{ card\.hidden = true; return; \}/);
    // Never copied from the teacher's own doc, which they may write: the
    // object built from it is reset before anything can read the flag.
    assert.match(HUB, /window\.currentTeacher = \{ uid: user\.uid, \.\.\.doc\.data\(\) \};\n(?:\s*\/\/[^\n]*\n)*\s*window\.currentTeacher\.isDesignatedAdmin = false;/);
    // Opened with the Admin tab, after the scripts it needs, and again once
    // the flag is known if the tab was opened before it was.
    assert.match(HUB, /if \(tabId === 'admin'\) \{[^}]*window\.MARSVET_ResearchArchive\.open\(\);/);
    // That second call comes last in the sign-in callback, after the flag and
    // the Admin tab's button, and inside its own try: a throw there would
    // otherwise skip the rest of the teacher's setup.
    const flag = HUB.indexOf('window.currentTeacher.isDesignatedAdmin =');
    const reveal = HUB.indexOf('// Update UI after auth completes', flag);
    const reopen = HUB.search(/try \{\n\s*const adminPane = document\.getElementById\('admin'\);\n\s*if \(adminPane && adminPane\.classList\.contains\('active'\) && window\.MARSVET_ResearchArchive\) \{\n\s*window\.MARSVET_ResearchArchive\.open\(\);\n\s*\}\n\s*\} catch \(_\) \{[^}]*\}\n\s*\} catch \(error\) \{/);
    assert.ok(flag > 0 && reveal > flag && reopen > reveal, 'the re-open comes after the flag and the reveal, guarded, as the last step');
    const tag = HUB.indexOf('<script src="js/research-archive.js"></script>');
    assert.ok(tag > HUB.indexOf('<script src="js/hub-i18n.js"></script>') && tag > HUB.indexOf('<script src="js/ui-dialogs.js"></script>'));
});

test('a promoted admin or a teacher gets a hidden section and no read', () => {
    let reads = 0;
    const card = { hidden: true };
    const win = {
        firebase: { apps: [1], firestore: () => ({ collection: () => { reads++; return { get: async () => ({ docs: [] }) }; } }) },
    };
    const page = load(win);
    globalThis.document = { getElementById: (id) => (id === 'ra-card' ? card : null) };
    try {
        for (const teacher of [undefined, { isAdmin: false }, { isAdmin: true }, { isAdmin: true, isDesignatedAdmin: 'yes' }]) {
            win.currentTeacher = teacher;
            page.open();
            assert.equal(card.hidden, true);
        }
    } finally { delete globalThis.document; }
    assert.equal(reads, 0);
});

test('every line of the section\'s copy is in the hub table in both languages, the English as at the call site', () => {
    const ctx = {
        document: { addEventListener() {}, readyState: 'complete', querySelectorAll: () => [], querySelector: () => null, documentElement: {} },
        localStorage: { getItem: () => null, setItem() {} }, console: { log() {}, warn() {}, error() {} },
    };
    ctx.window = ctx;
    const i18nSrc = read('ar-app/js/hub-i18n.js');
    vm.runInNewContext(i18nSrc, withMV(ctx));
    const calls = [...SRC.matchAll(/_t\('([a-zA-Z0-9_.]+)',\s*'((?:[^'\\]|\\.)*)'\)/g)].map((m) => [m[1], m[2].replace(/\\'/g, "'")]);
    assert.ok(calls.length > 60);
    const english = new Map();
    for (const [key, fallback] of calls) {
        if (english.has(key)) assert.equal(english.get(key), fallback, `${key} has two fallbacks`);
        english.set(key, fallback);
    }
    // The static markup's keys, with the markup's own English.
    for (const m of HUB.matchAll(/data-i18n="(hub\.ra\.[a-zA-Z0-9_.]+)"[^>]*>([^<]+)</g)) english.set(m[1], m[2].trim().replace(/\s+/g, ' '));
    assert.ok(english.has('hub.ra.title'));
    for (const [key, en] of english) {
        assert.equal(ctx.i18nT(key, '\u0000missing'), en, `${key}: the table's English is not the call site's`);
        const at = i18nSrc.search(new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*\\{`));
        assert.ok(at > 0, `${key} is not in the table`);
        const entry = i18nSrc.slice(at);
        assert.match(entry.slice(0, entry.indexOf('},') + 2), /\bel: '[^']+'/, `${key} has no Greek`);
    }
});
