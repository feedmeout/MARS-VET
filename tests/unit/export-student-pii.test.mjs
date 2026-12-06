/**
 * The students export shipped raw names and emails.
 *
 * exportStudents handed getStudents' rows straight to formatExport, and
 * getStudents returned `{ id, studentId: doc.id, ...doc.data() }` with no
 * field stripping. student-login.html writes those docs as
 * { name, email, uid, role, ... }, so MARSVET_students_<date>.csv carried
 * every learner's real name and email address.
 *
 * Both output formats were affected, for different reasons: CSV takes its
 * header from Object.keys(records[0]), and JSON stringifies each record
 * whole. So the fix has to happen before formatExport, not inside it.
 *
 * The second, quieter half is anonymizeId. It delegates to
 * PseudonymisedIds.translate(), which RETURNS ITS INPUT UNCHANGED for a value
 * it cannot map — and the mappings live in the exporting teacher's browser,
 * which will not hold every learner's. So the "anonymised" id column could
 * still carry a raw Firebase uid. (The shared translate() change is
 * tracked separately; the fix hardens the export module's own helper, whose 24 call
 * sites all feed an *_id column and never want a raw value.)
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

// Docs exactly as student-login.html writes them.
//
// FIXTURE CORRECTED. The line above was
// already here and was already false: the first doc carried classId, gender,
// age and cefrLevel, and student-login.html writes NONE of them — it writes
// { name, email, uid, role, createdAt, lastSeen } in all three of its writers.
//
// That single wrong fixture is why the students export table passed its own
// tests for so long while being EMPTY in production: the test supplied
// demographics the collection never contains, so a table whose five research
// columns were null for every real student looked populated here. A test that
// fabricates its input cannot detect a source that has none.
//
// A test below now pins the fixture against the writer, so it cannot drift
// back.
const STUDENT_DOCS = [
    {
        id: 'firebase-uid-abc123',
        data: {
            name: 'Maria Papadopoulou',
            email: 'maria.papadopoulou@school.gr',
            uid: 'firebase-uid-abc123',
            role: 'student',
        },
    },
    {
        id: 'firebase-uid-def456',
        data: {
            name: 'Yannis Georgiou',
            email: 'yannis.georgiou@school.gr',
            uid: 'firebase-uid-def456',
            role: 'student',
        },
    },
];

const PII = [
    'Maria', 'Papadopoulou', 'Yannis', 'Georgiou',
    'maria.papadopoulou@school.gr', 'yannis.georgiou@school.gr',
    'firebase-uid-abc123', 'firebase-uid-def456',
];

// Load the exporter with a fake Firestore and no PseudonymisedIds mappings —
// the realistic case, since a teacher's browser holds mappings only for
// learners it has seen.
function loadExporter({ withPseudonyms = false } = {}) {
    const db = {
        collection: (name) => ({
            get: async () => ({
                empty: name !== 'students',
                docs: name === 'students'
                    ? STUDENT_DOCS.map((d) => ({ id: d.id, data: () => d.data }))
                    : [],
                forEach() {},
            }),
            where: () => ({ get: async () => ({ empty: true, docs: [], forEach() {} }) }),
        }),
    };
    const PseudonymisedIds = withPseudonyms ? {
        isSpecFormat: (v) => /^(S\d{3}|T\d{3}|C\d{2}|SCH\d|TCH\d)$/.test(String(v)),
        // Faithful to the real behaviour: unmapped values pass through.
        translate: (v) => ({ 'firebase-uid-abc123': 'S001' }[v] ?? v),
    } : null;

    const ctx = {
        window: { PseudonymisedIds },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        module: undefined,
    };
    vm.createContext(ctx);
    // The export module reads every snapshot through the shared erasure filter
    //, which the real pages load first — load it here too rather than
    // stubbing, so the test exercises the actual integration.
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(`${read('ar-app/analytics/research-analytics-export.js')}\nthis.__e = window.ResearchAnalyticsExport;`, ctx);
    const exporter = ctx.__e;
    exporter.db = db;
    return exporter;
}

test('the students export table is GONE, not merely empty', () => {
    // Removed by design. It emitted student_id, class_id,
    // condition, gender, age and cefr_level — and the source documents hold
    // only { name, email, uid, role, lastSeen, createdAt }. Five of the six
    // columns were null for every student, always. That is not a broken join
    // like the empty-column case: there was nothing there to read.
    //
    // A table of nulls in a published export is worse than no table. It looks
    // structurally valid and invites an analyst to ask which students are
    // missing demographics, when the answer is "all of them, and the file was
    // never going to have them".
    const src = read('ar-app/analytics/research-analytics-export.js');
    const body = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/exportStudents\s*\(/.test(body),
        'exportStudents must be gone, not left unreachable');
    assert.ok(!/MARSVET_students_/.test(body),
        'and the bundle must not emit the file');
});

test('what it promised is still exported, from where it really lives', () => {
    // Dropping a table is only correct if the columns survive elsewhere. The
    // demographics come from the T1 questionnaire: analysis_main joins them
    // per student, and pretest_surveys carries them raw. Repointing the students table
    // at T1 was the alternative and was rejected — it would then duplicate
    // pretest_surveys exactly.
    const src = read('ar-app/analytics/research-analytics-export.js');
    assert.match(src, /exportAnalysisMain/, 'analysis_main must still exist');
    assert.match(src, /MARSVET_pretest_surveys_|exportPretestSurveys/,
        'the pretest wave must still be exported');
});

test('getStudents SURVIVES — it is where the explicit-column guard lives', () => {
    // It is where the explicit-column guard lives, and deleting it along
    // with the table would have taken the guard with it. It is NOT a live
    // join any more: the fix moved exportAnalysisMain onto the participant id
    // space (analysis-main-id-space.test.mjs pins that it must not read
    // getStudents), and no other caller exists in the app. The method is
    // retained as the guard, and its comment now says so.
    const src = read('ar-app/analytics/research-analytics-export.js');
    assert.match(src, /async getStudents\(options = \{\}\)/);
});

test('the fixture matches what student-login.html actually writes', () => {
    // THE reason the table survived so long. The fixture above claimed to be
    // "docs exactly as student-login.html writes them" and carried classId,
    // gender, age and cefrLevel on top. The writer writes none of those, so
    // the test fabricated the very data whose absence was the bug.
    // Scoped to the actual WRITE PAYLOADS, not the whole file: a substring
    // search for 'age:' matches the `background-image:` in student-login.html's CSS,
    // which is how such a check reports a fact about a stylesheet.
    //
    // The parser handles BOTH call shapes, and that is not tidiness. A later fix
    // turned one of the three writers into `.set(payload, { merge: true })`
    // with the object built above it — and the scan, which looked only for
    // `.set({`, silently skipped that writer and ran on to the NEXT one's
    // literal. It stayed green with a third of its coverage gone. A count is
    // pinned below for the same reason: a writer that disappears must fail
    // here rather than quietly shrink what is checked.
    const login = read('ar-app/student-login.html');
    const payloads = [];
    let from = 0;
    for (;;) {
        const at = login.indexOf(".collection('students').doc(", from);
        if (at === -1) break;
        from = at + 1;
        // Reads share the prefix. The fix added a `.doc(uid).get()` right beside
        // one of the writes, and without the verb check the scan walked past it to the
        // NEXT writer's payload and counted one write twice.
        const verb = login.slice(at, at + 200)
            .match(/\.collection\('students'\)\s*\.doc\([^)]*\)\s*\.(\w+)\(/);
        if (verb && verb[1] !== 'set') continue;
        const setAt = login.indexOf('.set(', at);
        assert.notEqual(setAt, -1, 'each students write must be a .set(...)');
        const after = login.slice(setAt + 5, setAt + 60);
        if (after.trimStart().startsWith('{')) {
            const open = login.indexOf('{', setAt);
            payloads.push(login.slice(open, login.indexOf('}', open)));
        } else {
            // `.set(<name>, …)` — take the object literal assigned to <name>
            // immediately above the write.
            const name = after.match(/^\s*([A-Za-z_$][\w$]*)/);
            assert.ok(name, 'a students write must pass a literal or a named object');
            const declAt = login.lastIndexOf(`const ${name[1]} = {`, setAt);
            assert.notEqual(declAt, -1, `could not find the payload declared as ${name[1]}`);
            payloads.push(login.slice(declAt, login.indexOf('};', declAt)));
        }
    }
    assert.equal(payloads.length, 3,
        `student-login.html must still have exactly 3 students writers, found ${payloads.length}`);
    for (const payload of payloads) {
        for (const absent of ['gender:', 'age:', 'cefrLevel:']) {
            assert.ok(!payload.includes(absent),
                `student-login.html now writes ${absent} — the fixture may be right after ` +
                'all, and this table worth reinstating');
        }
    }
    for (const doc of STUDENT_DOCS) {
        for (const key of Object.keys(doc.data)) {
            assert.ok(['name', 'email', 'uid', 'role', 'createdAt', 'lastSeen'].includes(key),
                `fixture invents a field the writer never writes: ${key}`);
        }
    }
});

test('getStudents does not fetch identifying fields at all', async () => {
    // Defence in depth: nothing calls the helper today, but if the fields are
    // never loaded, a future export that does cannot leak them by accident.
    const rows = await loadExporter().getStudents();
    for (const row of rows) {
        assert.equal(row.name, undefined, 'name must not be returned');
        assert.equal(row.email, undefined, 'email must not be returned');
        assert.equal(row.uid, undefined, 'uid must not be returned');
    }
    // studentId stays — it is the join key exportAnalysisMain matches on.
    assert.equal(rows[0].studentId, 'firebase-uid-abc123');
    // classId comes back NULL, and that is the finding rather than a gap in
    // the test: student-login.html never writes it, which is why the dropped
    // students table had a null class_id column for every student.
    assert.equal(rows[0].classId, null);
});

test('an unmapped id is never emitted raw', async () => {
    // translate() passes unmapped values straight through, so without a
    // strictness check the "anonymised" column is the raw uid. Asserted at
    // getStudents + anonymizeId now that the students TABLE is gone —
    // the guarantee outlived the file it was written against, because every
    // *_id column in the export module runs through the same anonymizeId.
    const ex = loadExporter({ withPseudonyms: true });
    const rows = await ex.getStudents();
    const ids = rows.map((r) => ex.anonymizeId(r.studentId));
    assert.ok(ids.includes('S001'), 'a mapped id should resolve to its pseudonym');
    assert.ok(!ids.includes('firebase-uid-def456'),
        `the unmapped uid was emitted raw: ${JSON.stringify(ids)}`);
    // Unmappable now fails closed rather than hashing.
    assert.ok(ids.includes(null), 'an unmappable id must come back null');
});

test('anonymizeId itself refuses to return an unmapped value', () => {
    const exporter = loadExporter({ withPseudonyms: true });
    assert.equal(exporter.anonymizeId('firebase-uid-abc123'), 'S001',
        'a mapped value must translate');
    const unmapped = exporter.anonymizeId('firebase-uid-def456');
    assert.notEqual(unmapped, 'firebase-uid-def456', 'must not pass the raw value through');
    // MECHANISM CHANGED, guarantee strengthened. The case expected a hashed
    // fallback whose PREFIX (STU_/TM_/CLS_) also disclosed which kind of
    // identifier had been hashed — a hint the raw column never gave. Nothing
    // is returned now.
    assert.equal(unmapped, null, 'an id the firewall cannot map is not handed back');
    // Team names went through the same helper — passthrough leaked those too.
    const team = exporter.anonymizeId('Team Dolphins');
    assert.notEqual(team, 'Team Dolphins', 'a team name must not pass through');
});
