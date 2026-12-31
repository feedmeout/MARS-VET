/**
 * The questionnaire waves, at both ends of the pipeline.
 *
 * First (student-progress.html). The Research tab offered three identical
 * buttons — T1, T2, T3 — with nothing to say which were already behind the
 * student. Tapping a finished one lands on a form that refuses to submit,
 * which reads as a broken page rather than "you already answered". The badge
 * now mirrors research-questionnaire.html's own lock EXACTLY (`AUTO_ID &&
 * doneMap()[wave]`, same localStorage key, same id pattern) so the two can
 * never disagree. It deliberately does NOT say which wave is currently open:
 * the form says the wave is "set by your teacher" and the app holds no
 * schedule.
 *
 * Second (both exporters). (student_id, timepoint) is meant to be unique and
 * nothing enforces it — the one-answer-per-wave lock is device-local
 * localStorage and is off at the shared kiosk by design, so a second device,
 * a cleared browser or a kiosk double-submit each file a genuine second
 * document (the doc id carries Date.now()). research-questionnaire.html says
 * so in its own source, twice: "nothing in the export dedupes them." Two
 * anxiety rows for one participant at one timepoint double-weight that
 * student in SPSS and fan a paired T1→T2 merge into a many-to-many join.
 *
 * The two exports treat duplicates differently on purpose, and the tests
 * below pin that split: the RAW archive keeps every response and labels it;
 * the ANALYSIS-READY tables collapse to one and carry the count. A pre-test
 * answered at home (no lesson, so no teacher on it) and again in class was two
 * single answers in the raw file and one with two in analysis_main; the case
 * "an answer that names no teacher" fails without the change and passes with it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';
import { loadUmd, MV_CORE } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SP = read('ar-app/student-progress.html');
const RQ = read('ar-app/research-questionnaire.html');
const DE = read('ar-app/analytics/data-export.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const I18N = read('ar-app/js/login-i18n.js');

// LINE comments before BLOCK comments — see the note in the sibling suites.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-match a named function out of a source file. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

// ── student-progress.html ───────────────────────────────────────────────────────────────

test('the progress page reads the SAME lock source as the form', () => {
    // If the two ever drift, the badge lies about what the next tap will do.
    assert.match(code(RQ), /const DONE_KEY = 'marsvet_questionnaire_done'/,
        'the form still owns this key');
    assert.match(code(SP), /const QUESTIONNAIRE_DONE_KEY = 'marsvet_questionnaire_done'/,
        'and the progress page must mirror it');

    // Same id pattern, or a student the form treats as anonymous (and never
    // locks) would be shown "completed" here.
    const rqId = code(RQ).match(/\/\^S\\d\{3\}[^/]*\//);
    const spId = code(SP).match(/\/\^S\\d\{3\}[^/]*\//);
    assert.ok(rqId && spId, 'both pages must test the research-code shape');
    assert.equal(spId[0], rqId[0], 'the two id patterns must be identical');
});

test('no research code means no completion claim', () => {
    const fn = lift(SP, 'function applyQuestionnaireWaveState()');
    assert.match(fn, /const linked = !!questionnaireAutoId\(\);/);
    assert.match(fn, /linked \? safeParseStored\(QUESTIONNAIRE_DONE_KEY, \{\}\) : \{\}/,
        'a kiosk browser must read an empty done-map, exactly as the form does');
});

test('the un-done branch RESTORES the actionable look', () => {
    // The function re-runs, so a one-way transform would leave a wave stuck
    // looking finished after the map is cleared.
    const fn = lift(SP, 'function applyQuestionnaireWaveState()');
    const notDone = fn.slice(fn.indexOf('if (!stamp) {'), fn.indexOf('let when'));
    assert.match(notDone, /badge\.hidden = true/);
    assert.match(notDone, /link\.style\.background = '#11657D'/, 'the live colour comes back');
    assert.match(notDone, /link\.removeAttribute\('aria-describedby'\)/,
        'and the stale description must be dropped');
});

test('a completed wave stays reachable, and is announced', () => {
    const fn = lift(SP, 'function applyQuestionnaireWaveState()');
    assert.doesNotMatch(fn, /link\.removeAttribute\('href'\)|\.style\.pointerEvents/,
        'the link must remain navigable — the form explains the lock');
    assert.match(fn, /link\.setAttribute\('aria-describedby', badgeId\)/,
        'without this a screen reader reads three identical link labels');
    assert.match(fn, /badge\.id = badgeId/, 'the describedby target needs an id');
});

test('the badge is a SIBLING of the link, not a child', () => {
    // data-i18n overwrites textContent wholesale, so a badge inside the <a>
    // would be erased by the first language apply.
    const block = SP.slice(SP.indexOf('id="research-wave-links"'));
    const row = block.slice(0, block.indexOf('</div>\n        </div>'));
    assert.match(row, /data-i18n="progress\.research\.t1"[^>]*>[^<]*<\/a>\s*<span class="qwave-badge"/,
        'the badge must follow the closing </a>, not sit inside it');
    for (const w of ['T1', 'T2', 'T3']) {
        assert.ok(row.includes(`data-wave="${w}"`), `${w} must carry its wave key`);
    }
});

test('the badge label is translated, not hardcoded English', () => {
    assert.match(code(SP), /tProg\('progress\.research\.done', 'Completed'\)/);
    assert.match(I18N, /'progress\.research\.done':\s*\{ en: 'Completed',\s*el: '[^']+' \}/,
        'the EL string must exist — this is a bilingual study');
    assert.match(code(SP), /lang === 'el' \? 'el-GR' : 'en-GB'/,
        'and the date must localise with it');
});

test('it renders on load, via the one language-apply this page has', () => {
    assert.match(code(SP), /applyQuestionnaireWaveState\(\);/);
    const tab = lift(SP, 'function applyTabLang()');
    assert.match(tab, /applyQuestionnaireWaveState\(\)/,
        'called from applyTabLang, which DOMContentLoaded runs');
});

test('the page does not invent which wave is currently open', () => {
    // Which wave is open is a study-design decision; the form says the teacher sets it.
    const fn = lift(SP, 'function applyQuestionnaireWaveState()');
    assert.doesNotMatch(fn, /\bweek\b|currentWave|ResearchConfig/i,
        'no schedule may be inferred here');
});

// ── The RAW archive labels, never drops ──────────────────────────

test('questionnairesToCSV keeps every row and labels the duplicates', () => {
    const { DataExport } = loadUmd([MV_CORE, 'ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/data-export.js']);
    const csv = DataExport.questionnairesToCSV(['b', 'a', 'c'].map((id) => ({
        id, teacherUid: id === 'c' ? 'second' : 'first', studentId: 'P_11223344', timepoint: 'T1',
    })));
    const [header, ...rows] = csv.split('\n');
    assert.deepEqual(header.split(',').slice(-2), ['duplicate_wave_count', 'duplicate_wave_rank']);
    assert.deepEqual(rows.map((line) => [line.split(',')[0], ...line.split(',').slice(-2)]),
        [['b', '2', '2'], ['a', '2', '1'], ['c', '1', '1']]);

    const cols = lift(DE, '_questionnaireColumns() {');
    const tail = cols.slice(cols.indexOf("'paper_student_id'"));
    assert.match(tail, /'duplicate_wave_count', 'duplicate_wave_rank'/,
        'APPENDED after paper_student_id — existing column positions are a contract');
});

test('the raw ranking is deterministic and behaves', () => {
    const fn = lift(DE, '_markWaveDuplicates(rows) {');
    const factory = new Function(`return { ${fn} };`)();
    const call = (rows) => factory._markWaveDuplicates(rows);

    // Two responses, one participant, one wave — deliberately out of order.
    const late = { id: 'q_T1_S001_200', studentId: 'S001', timepoint: 'T1', timestamp: '2026-02-02' };
    const early = { id: 'q_T1_S001_100', studentId: 'S001', timepoint: 'T1', timestamp: '2026-01-01' };
    const other = { id: 'q_T1_S002_100', studentId: 'S002', timepoint: 'T1', timestamp: '2026-01-01' };
    const otherWave = { id: 'q_T2_S001_100', studentId: 'S001', timepoint: 'T2', timestamp: '2026-03-01' };
    const info = call([late, early, other, otherWave]);

    assert.deepEqual(info.get(early), { count: 2, rank: 1 }, 'earliest submission ranks 1');
    assert.deepEqual(info.get(late), { count: 2, rank: 2 });
    assert.deepEqual(info.get(other), { count: 1, rank: 1 }, 'a different student is not a duplicate');
    assert.deepEqual(info.get(otherWave), { count: 1, rank: 1 }, 'nor is a different wave');

    // Input order must not change the answer.
    const reversed = call([otherWave, other, early, late]);
    assert.deepEqual(reversed.get(early), { count: 2, rank: 1 });
    assert.deepEqual(reversed.get(late), { count: 2, rank: 2 });
});

test('an answer that names no teacher counts with the same student\'s answers that do', () => {
    const { DataExport } = loadUmd([MV_CORE, 'ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/data-export.js']);
    const marks = (rows) => Object.fromEntries(DataExport.flattenQuestionnaires(rows.map(([id, studentId, teacherUid], i) =>
        ({ id, studentId, teacherUid, timepoint: 'T1', timestamp: `2026-10-0${i + 1}T08:00:00.000Z` })))
        .map((r) => [r.response_id, [r.duplicate_wave_count, r.duplicate_wave_rank]]));

    // The pre-test at home, before the first lesson, then again in class.
    assert.deepEqual(marks([['home', 'S009'], ['class', 'S009', 'uidA']]), { home: [2, 1], class: [2, 2] });
    // Two teachers hold the code: nobody can tell whose student answered.
    assert.deepEqual(marks([['none', 'S009'], ['a', 'S009', 'uidA'], ['b', 'S009', 'uidB']]),
        { none: [1, 1], a: [1, 1], b: [1, 1] });
    // A kiosk code can be another child's with another teacher.
    assert.deepEqual(marks([['none', 'P_11223344'], ['a', 'P_11223344', 'uidA']]), { none: [1, 1], a: [1, 1] });
});

test('unattributable rows are never merged into a fake duplicate', () => {
    const fn = lift(DE, '_markWaveDuplicates(rows) {');
    const call = new Function(`return { ${fn} };`)()._markWaveDuplicates;
    const a = { id: 'x1', studentId: '', timepoint: 'T1' };
    const b = { id: 'x2', studentId: '   ', timepoint: 'T1' };
    const c = { id: 'x3', studentId: 'S001', timepoint: '' };
    const info = call.call({}, [a, b, c]);
    assert.equal(info.size, 0, 'no id or no wave means no grouping at all');
});

// ── The ANALYSIS tables collapse, and say so ─────────────────────

test('_dedupeWave collapses to the earliest and carries the count', () => {
    const fn = lift(RAE, '_dedupeWave(rows, timepoint) {');
    const obj = new Function(`return { ${fn} };`)();
    const warn = console.warn; const seen = [];
    console.warn = (m) => seen.push(String(m));
    let out;
    try {
        out = obj._dedupeWave([
            { id: 'b', studentId: 'S001', timestamp: '2026-02-02', sflcas_1: 5 },
            { id: 'a', studentId: 'S001', timestamp: '2026-01-01', sflcas_1: 2 },
            { id: 'c', studentId: 'S002', timestamp: '2026-01-01', sflcas_1: 3 },
        ], 'T1');
    } finally { console.warn = warn; }

    const s1 = out.find((r) => r.studentId === 'S001');
    assert.equal(out.length, 2, 'one row per participant');
    assert.equal(s1.id, 'a', 'the EARLIEST response survives');
    assert.equal(s1.sflcas_1, 2, 'and it is that response\'s data, not a merge');
    assert.equal(s1.duplicate_wave_count, 2, 'the collapse is visible in the row');
    assert.equal(out.find((r) => r.studentId === 'S002').duplicate_wave_count, 1);
    assert.ok(seen.some((m) => /collapsed/.test(m)), 'and audible on the console');
});

test('dedupe does not depend on the order Firestore returned', () => {
    const obj = new Function(`return { ${lift(RAE, '_dedupeWave(rows, timepoint) {')} };`)();
    const rows = [
        { id: 'z', studentId: 'S001', timestamp: '2026-03-03' },
        { id: 'a', studentId: 'S001', timestamp: '2026-01-01' },
        { id: 'm', studentId: 'S001', timestamp: '2026-02-02' },
    ];
    const one = obj._dedupeWave(rows, 'T1')[0];
    const two = obj._dedupeWave(rows.slice().reverse(), 'T1')[0];
    assert.equal(one.id, 'a');
    assert.equal(two.id, 'a', 'two exports of the same data must not disagree');

    // Ties on timestamp fall back to doc id, not to arrival order.
    const tied = [
        { id: 'q_T1_S001_222', studentId: 'S001', timestamp: '2026-01-01' },
        { id: 'q_T1_S001_111', studentId: 'S001', timestamp: '2026-01-01' },
    ];
    assert.equal(obj._dedupeWave(tied, 'T1')[0].id, 'q_T1_S001_111');
    assert.equal(obj._dedupeWave(tied.slice().reverse(), 'T1')[0].id, 'q_T1_S001_111');
});

test('an unattributable response is kept, not collapsed', () => {
    const obj = new Function(`return { ${lift(RAE, '_dedupeWave(rows, timepoint) {')} };`)();
    const out = obj._dedupeWave([
        { id: 'k1', studentId: '', timestamp: '2026-01-01' },
        { id: 'k2', studentId: '', timestamp: '2026-01-02' },
        { id: 'k3', studentId: null, timestamp: '2026-01-03' },
    ], 'T1');
    assert.equal(out.length, 3, 'merging unattributable rows would destroy data');
    out.forEach((r) => assert.equal(r.duplicate_wave_count, 1));
});

test('every wave fetch goes through the dedupe, so no export misses it', () => {
    const fn = lift(RAE, '_getQuestionnaireWave(timepoint) {');
    assert.match(fn, /return this\._dedupeWave\(rows, timepoint\)/,
        'the single choke point all three getters share');
    // NOT lift() — the getters' signatures carry an `options = {}` default, whose
    // brace is the first one after the name, so brace-matching closes on it
    // immediately and returns nothing useful.
    for (const g of ['getPretestSurveys', 'getPosttestSurveys', 'getDelayedSurveys']) {
        const at = RAE.indexOf(`async ${g}(`);
        assert.notEqual(at, -1, `${g} must still exist`);
        const body = RAE.slice(at, RAE.indexOf('\n    }', at));
        assert.match(body, /_getQuestionnaireWave\('T[123]'\)/,
            `${g} must route through it`);
    }
});

test('the count reaches the analyst in all four tables', () => {
    for (const t of ['pretest_surveys', 'posttest_surveys', 'delayed_posttest_surveys']) {
        const i = RAE.indexOf(`this.formatExport('${t}'`);
        assert.notEqual(i, -1, `${t} must still be exported`);
        const seg = RAE.slice(RAE.lastIndexOf('const formatted', i), i);
        assert.match(seg, /duplicate_wave_count: s\.duplicate_wave_count/,
            `${t} must carry the count`);
    }
    const main = RAE.slice(RAE.indexOf('async exportAnalysisMain'));
    for (const c of ['duplicate_waves_pre', 'duplicate_waves_post', 'duplicate_waves_delayed']) {
        assert.ok(main.includes(c), `analysis_main must carry ${c}`);
        // The fix established that every analysis_main column needs an SPSS label.
        assert.match(RAE, new RegExp(`${c}: '[^']+'`), `${c} needs a variable label`);
    }
});

test('a missing wave reports null, not a fake single response', () => {
    const main = RAE.slice(RAE.indexOf('duplicate_waves_pre'));
    const seg = main.slice(0, main.indexOf('});'));
    assert.match(seg, /pretest \? \(pretest\.duplicate_wave_count \|\| 1\) : null/,
        'a student who never sat the wave must not read as "1 response"');
    assert.match(seg, /delayed \? \(delayed\.duplicate_wave_count \|\| 1\) : null/);
});
