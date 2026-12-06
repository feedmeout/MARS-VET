/**
 * `pendingSubmissions` was missing from the right-to-erasure cascade.
 *
 * The Recorder's submitted report text, plus the `recorderStudentId` that
 * identifies its author, lived on as `status:'final'` docs that no erasure
 * request could ever reach. Adding the collection to the cascade is a
 * one-line fix in each of two files; the reason it needs tests is everything
 * around that line:
 *
 *   1. The cascade is DUPLICATED — functions/index.js (Cloud Function) and
 *      scripts/process-deletion-requests.mjs (manual/CI processor). Neither
 *      can import the other, so the two lists drift silently and a request
 *      processed by one path deletes more than the other.
 *   2. `keyField` names the field that actually CARRIES the pseudonym, and it
 *      is NOT uniformly named. Getting it wrong produces a query that matches
 *      nothing — the cascade reports success and deletes none of it. That has
 *      already happened once here: the comment in functions/index.js records
 *      that events/sessions were silently skipped by exactly such a mismatch.
 *
 * So the suite asserts the two lists agree AND that the key we cascade by is the
 * field the app really writes.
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
/** Code only. A comment quoting an old read is not a read. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// Pull the CASCADE literal out of a source file and evaluate it. Source
// extraction (rather than import) is deliberate: functions/index.js needs the
// firebase-functions runtime and the processor script initialises the Admin
// SDK at load, but the invariant under test is precisely that the two
// SOURCES stay in step.
function extractCascade(rel) {
    const src = read(rel);
    const start = src.indexOf('const CASCADE = [');
    assert.notEqual(start, -1, `${rel} no longer declares a CASCADE array`);
    const open = src.indexOf('[', start);
    let depth = 0, i = open;
    for (; i < src.length; i++) {
        if (src[i] === '[') depth++;
        else if (src[i] === ']') { depth--; if (depth === 0) break; }
    }
    // JSON round-trip so the two files' entries compare by value: objects
    // built in different vm contexts have different prototypes, which
    // deepStrictEqual counts as a difference.
    return JSON.parse(JSON.stringify(vm.runInNewContext(`(${src.slice(open, i + 1)})`)));
}

const FUNCTIONS = 'functions/index.js';
const SCRIPT = 'scripts/process-deletion-requests.mjs';

const fnCascade = extractCascade(FUNCTIONS);
const scriptCascade = extractCascade(SCRIPT);

test('pendingSubmissions is in the cascade, keyed by recorderStudentId', () => {
    for (const [label, cascade] of [[FUNCTIONS, fnCascade], [SCRIPT, scriptCascade]]) {
        const entry = cascade.find((c) => c.collection === 'pendingSubmissions');
        assert.ok(entry, `${label} must cascade pendingSubmissions`);
        assert.equal(entry.keyField, 'recorderStudentId',
            `${label} must key pendingSubmissions by recorderStudentId`);
    }
});

test('both cascade copies are identical', () => {
    // A collection added to one file and not the other means erasure
    // completeness depends on which processor happened to run.
    assert.deepEqual(scriptCascade, fnCascade,
        'functions/index.js and process-deletion-requests.mjs must cascade the same collections');
});

test('the pseudonym mapping is still deleted last', () => {
    // pseudonymised_ids maps the pseudonym to everything else. Deleting it
    // before the collections it identifies would strand them.
    for (const [label, cascade] of [[FUNCTIONS, fnCascade], [SCRIPT, scriptCascade]]) {
        assert.equal(cascade[cascade.length - 1].collection, 'pseudonymised_ids',
            `${label} must keep pseudonymised_ids last in the cascade`);
    }
});

test('purge follows the cascade automatically', () => {
    // TAGGED_COLLECTIONS is what purge/cancel scan. If either file ever
    // hard-codes that list instead of deriving it, a newly cascaded
    // collection gets TAGGED with _erasurePending and then never purged —
    // strictly worse than today, because the data looks handled.
    for (const rel of [FUNCTIONS, SCRIPT]) {
        assert.match(read(rel), /TAGGED_COLLECTIONS\s*=\s*\[\s*\.\.\.CASCADE\.map/,
            `${rel} must derive TAGGED_COLLECTIONS from CASCADE`);
    }
});

test('the cascade key is the field the app actually writes', () => {
    // The failure mode the test guards is silent: cascading by a field the docs
    // do not carry deletes nothing and still reports success. app.js writes
    // the pendingSubmissions doc as a fixed literal, so the field name is
    // checkable at the write site.
    assert.match(read('ar-app/app.js'), /recorderStudentId:\s*this\.studentId/,
        'app.js must still write recorderStudentId onto the pending submission');
    // And the rules field allowlist must still permit it — if the field were
    // renamed there, writes would be denied and the cascade key would rot.
    assert.match(read('firestore.rules'), /'recorderStudentId'/,
        'firestore.rules must still allow recorderStudentId on pendingSubmissions');
});

test('every cascade entry names a non-empty collection and key', () => {
    for (const [label, cascade] of [[FUNCTIONS, fnCascade], [SCRIPT, scriptCascade]]) {
        for (const entry of cascade) {
            assert.ok(entry.collection && typeof entry.collection === 'string',
                `${label} has a cascade entry with no collection`);
            assert.ok(entry.keyField && typeof entry.keyField === 'string',
                `${label} entry ${entry.collection} has no keyField`);
        }
        // Duplicate collections would double-scan and double-count.
        const names = cascade.map((c) => c.collection);
        assert.equal(new Set(names).size, names.length,
            `${label} lists a collection twice`);
    }
});

// =====================================================================
// The one collection holding a REAL identity was not erased.
//
// Every collection in CASCADE is keyed by a spec-format pseudonym. `students`
// is not in it, and `students/{auth uid}` is where student-login.html writes
// { name, email, uid, role, createdAt, lastSeen } — in three places.
//
// So a learner who withdrew had every pseudonymised trace removed and their
// ACTUAL NAME AND EMAIL left behind, permanently, in the one document that
// could re-identify every pseudonym in the study.
//
// It needs no new field and no backfill: it is keyed by the same authUid the
// cascade already used for `users`. It only needed naming.
// =====================================================================

/** Pull a bare `const NAME = [...]` array literal out of a source file. */
function extractArray(rel, name) {
    const src = read(rel);
    const start = src.indexOf(`const ${name} = [`);
    assert.notEqual(start, -1, `${rel} no longer declares ${name}`);
    const open = src.indexOf('[', start);
    let depth = 0, i = open;
    for (; i < src.length; i++) {
        if (src[i] === '[') depth++;
        else if (src[i] === ']') { depth--; if (depth === 0) break; }
    }
    return JSON.parse(JSON.stringify(vm.runInNewContext(`(${src.slice(open, i + 1)})`)));
}

test('students is erased, in both copies, and the two agree', () => {
    const fn = extractArray(FUNCTIONS, 'UID_KEYED');
    const script = extractArray(SCRIPT, 'UID_KEYED');
    assert.ok(fn.includes('students'), 'the Cloud Function copy must erase students');
    assert.ok(script.includes('students'), 'the processor script must erase students');
    assert.ok(fn.includes('users'), 'and users must not have been dropped doing it');
    assert.deepStrictEqual(fn, script, 'the two uid-keyed lists must stay in step');
});

test('the premise — students docs really do carry name and email', () => {
    // If they did not, the leftover docs would be housekeeping rather than a PII leak.
    // Keyed by the auth uid, which is what makes it reachable at all.
    const login = read('ar-app/student-login.html');
    // Any .set() on a students doc counts — the payload is no longer always an
    // inline literal (the Google path builds it conditionally so a missing
    // displayName cannot merge '' over a stored name).
    const writes = login.match(/collection\('students'\)\.doc\([^)]*\)\.set\(/g) || [];
    assert.ok(writes.length >= 2,
        `expected student-login.html to write students docs, found ${writes.length}`);
    assert.match(login, /collection\('students'\)\.doc\(result\.user\.uid\)/,
        'the doc id must be the auth uid — that is what the cascade keys on');
    assert.match(login, /name:\s*name,/, 'a real name is written');
    assert.match(login, /email:\s*email,/, 'a real email is written');
});

test('marking a collection that purge cannot reach is impossible', () => {
    // A collection named in UID_KEYED but missing from TAGGED_COLLECTIONS gets
    // MARKed and then never purged or cancelled — the earlier failure exactly, an
    // erasure that reports success and leaves the data present. Deriving the
    // list from both sources is what makes that unrepresentable.
    for (const rel of [FUNCTIONS, SCRIPT]) {
        assert.match(read(rel),
            /TAGGED_COLLECTIONS\s*=\s*\[\s*\.\.\.CASCADE\.map\(\(c\) => c\.collection\),\s*\.\.\.UID_KEYED\s*\]/,
            `${rel} must derive TAGGED_COLLECTIONS from UID_KEYED too`);
    }
});

test('every uid-keyed collection goes through one marker', () => {
    // markUserDoc hard-coded 'users'. A second hard-coded copy for students
    // is how the two lists drift.
    for (const rel of [FUNCTIONS, SCRIPT]) {
        const src = read(rel);
        assert.match(src, /async function markUidDoc\(collection, authUid, requestId\)/,
            `${rel} must mark uid-keyed docs through one parameterised function`);
        assert.ok(!/db\.collection\('users'\)\.doc\(authUid\)/.test(src),
            `${rel} still hard-codes the users doc`);
        assert.match(src, /for \(const collection of UID_KEYED\)/,
            `${rel} must loop the list rather than name collections inline`);
    }
});

test('the hub stops showing a withdrawn learner\'s name', () => {
    // Adding a collection to the cascade WITHOUT filtering its readers puts
    // the data in front of a teacher for the whole 7-day grace window. That
    // defect has already been fixed twice (the attention rail, and
    // firebase-service); doing both halves here avoids a third instance.
    //
    // The fix MOVED the chokepoint. The two panels used to query `students`
    // themselves, and the test anchored the guard per read site. They now go
    // through window.MCStudentQuery, which issues the only two collection-wide
    // queries there are — so the invariant to hold is stronger and simpler:
    // every student document the hub sees comes out of ONE function, and that
    // function filters.
    //
    // Comments are stripped first. The rewrite left a comment quoting the old
    // `collection('students').get()`, and a raw indexOf scan counted it as a
    // third read site — a fact about prose, reported as a fact about code.
    const hub = code(read('ar-app/hub.html'));

    const sites = [];
    for (let i = hub.indexOf("collection('students')"); i !== -1;
         i = hub.indexOf("collection('students')", i + 1)) {
        // Own-account and by-id reads are `.doc(...)` and deliberately unfiltered.
        if (hub.startsWith("collection('students').doc", i)) continue;
        sites.push(i);
    }
    assert.equal(sites.length, 2,
        `expected 2 collection-wide students queries in hub.html, found ${sites.length}`);

    // Both of them are the two halves of the scoped read, and both are inside
    // MCStudentQuery._queries — nothing else may query the collection.
    const qAt = hub.indexOf('_queries(db, uid) {');
    assert.notEqual(qAt, -1, 'the query chokepoint must still exist');
    const qEnd = hub.indexOf('\n            },', qAt);
    for (const at of sites) {
        assert.ok(at > qAt && at < qEnd,
            'a collection-wide students query appeared outside MCStudentQuery');
    }

    // And the guard sits in the merge every result passes through.
    const mAt = hub.indexOf('_merge(buckets) {');
    assert.notEqual(mAt, -1, 'the merge chokepoint must still exist');
    const merge = hub.slice(mAt, hub.indexOf('\n            },', mAt));
    assert.match(merge, /window\.MarsErasure\.keep\(bucket \|\| \[\]\)\.forEach/,
        'the merge must drop erasure-tagged docs before any consumer sees them');

    // The two consumers keep their own guards too — idempotent, and defence in
    // depth on a withdrawn minor's name.
    for (const marker of ['MCStudentQuery.subscribe(db,', 'MCStudentQuery.fetch(db)']) {
        const at = hub.indexOf(marker);
        assert.notEqual(at, -1, `${marker} must still be the way this panel reads students`);
        const forEachAt = hub.indexOf('forEach(', at);
        assert.notEqual(forEachAt, -1, 'each consumer must materialise its docs');
        assert.ok(hub.slice(at, forEachAt).endsWith('window.MarsErasure.keep(snap.docs).'),
            `the consumer at ${at} walks its snapshot unfiltered`);
    }
});

test('a learner reading their OWN doc is deliberately not filtered', () => {
    // hub.html and teacher-login.html read students/{own uid} to resolve the
    // signed-in account. Filtering that would lock out someone inside the
    // grace window who has changed their mind — the cascade supports
    // --cancel precisely so that is recoverable.
    for (const rel of ['ar-app/hub.html', 'ar-app/teacher-login.html']) {
        assert.match(read(rel), /collection\('students'\)\.doc\((?:user|currentUser)\.uid\)\.get\(\)/,
            `${rel} must still read its own account doc directly`);
    }
});

// ───────────────────────────────────────────────────────────────────────────
// teamShares was the fifth collection the tagged cascade cannot reach.
//
// app.js writes `shares.<role> = { by: <pseudonym>, method: 'described_it' }`
// onto a doc keyed by team+scenario+location. A nested map value is not
// reachable by where(field,'==',value) without a composite index per role, and
// purgeByRequestId never sees the doc at all — the same shape that earned
// roleRotationHistory and paperProgress their own redactors, and the reason
// teamShares was missed is that nothing compared the two lists.
//
// The residue is role-granular rather than clue-granular (`method` is a
// hardcoded literal), so what survived a completed erasure was "role R was
// shared at location L by S###", one doc per station — retained personal data
// on a broadly-readable collection, against the study's own guarantee.
// ───────────────────────────────────────────────────────────────────────────

const R16_SCRIPT = read('scripts/process-deletion-requests.mjs');
const R16_FUNCS = read('functions/index.js');

/** Every `async function redactX(` declared in a source. */
function redactorNames(src) {
    return [...src.matchAll(/async function (redact[A-Za-z]+)\s*\(/g)]
        .map((m) => m[1]).sort();
}

test('BOTH erasure implementations declare the same redactors', () => {
    // THE CHECK THAT WOULD HAVE CAUGHT THE teamShares MISS. The processor script is what
    // actually runs (functions/index.js is undeployed by design on Spark), so
    // a redactor added to one and not the other is invisible until an audit.
    const a = redactorNames(R16_SCRIPT);
    const b = redactorNames(R16_FUNCS);
    assert.deepEqual(a, b, 'the two erasure paths must not drift apart');
    assert.ok(a.includes('redactTeamShares'), 'and teamShares must be among them');
    assert.ok(a.length >= 5, `expected at least five redactors, saw ${a.join(', ')}`);
});

test('both call it during the purge and fold its count in', () => {
    for (const [name, src] of [['processor script', R16_SCRIPT], ['functions', R16_FUNCS]]) {
        assert.match(src, /await redactTeamShares\(reqDoc\.get\('pseudonym'\)\)/,
            `${name} must run the redactor`);
        assert.match(src, /Object\.assign\(counts,[^)]*\bshares\b[^)]*\)/,
            `${name} must fold teamSharesRedacted into the audit counts`);
    }
});

test('it deletes only the leaver\'s roles, never a teammate\'s', () => {
    // Run the real implementation against a fake Firestore.
    const src = R16_SCRIPT.slice(R16_SCRIPT.indexOf('async function redactTeamShares'));
    const body = src.slice(0, src.indexOf('\n}\n') + 3);
    const updates = [];
    const doc = (id, shares) => ({
        id,
        get: (f) => (f === 'shares' ? shares : undefined),
        ref: { update: (u) => { updates.push([id, u]); return Promise.resolve(); } },
    });
    const docs = [
        doc('t1__s1__loc0', { navigator: { by: 'S007' }, critic: { by: 'S008' } }),
        doc('t1__s1__loc1', { recorder: { by: 'S008' } }),
        doc('t1__s2__loc0', { navigator: { by: 'S007' }, narrator: { by: 'S007' } }),
    ];
    const snap = { empty: false, size: docs.length, docs };
    const db = {
        collection: (c) => {
            assert.equal(c, 'teamShares');
            const q = { orderBy: () => q, limit: () => q, startAfter: () => q, get: () => Promise.resolve(snap) };
            return q;
        },
    };
    const fn = new Function('db', 'FieldValue', 'dryRun',
        body + '\nreturn redactTeamShares;')(db, { delete: () => '<<deleted>>' }, false);

    return fn('S007').then((counts) => {
        assert.equal(counts.teamSharesRedacted, 2, 'two docs carried S007');
        assert.deepEqual(updates.map((u) => u[0]).sort(), ['t1__s1__loc0', 't1__s2__loc0']);
        assert.deepEqual(updates.find((u) => u[0] === 't1__s1__loc0')[1],
            { 'shares.navigator': '<<deleted>>' },
            'the teammate\'s critic share must be untouched');
        assert.deepEqual(updates.find((u) => u[0] === 't1__s2__loc0')[1],
            { 'shares.navigator': '<<deleted>>', 'shares.narrator': '<<deleted>>' },
            'both of the leaver\'s roles on one doc');
    });
});

test('no pseudonym means no writes at all', () => {
    // A request with no pseudonym must not page the whole collection, and
    // certainly must not delete anything.
    const src = R16_SCRIPT.slice(R16_SCRIPT.indexOf('async function redactTeamShares'));
    const body = src.slice(0, src.indexOf('\n}\n') + 3);
    let touched = false;
    const db = { collection: () => { touched = true; throw new Error('must not query'); } };
    const fn = new Function('db', 'FieldValue', 'dryRun',
        body + '\nreturn redactTeamShares;')(db, { delete: () => 'x' }, false);
    return fn(null).then((c) => {
        assert.equal(c.teamSharesRedacted, 0);
        assert.equal(touched, false);
    });
});
