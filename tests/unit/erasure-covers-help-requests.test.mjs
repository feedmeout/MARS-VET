/**
 * A withdrawn student's help notes survived erasure for ever.
 *
 * ── The finding ───────────────────────────────────────────────────────────
 *
 * index.html's "Need help?" button writes to `help-requests`:
 *
 *     studentId: String(ctx.studentId || ''),
 *     note: { en: …, el: … },        // FREE TEXT the student typed
 *
 * `ctx.studentId` is `app.studentId` — the same spec-format pseudonym the
 * cascade already erases from `pendingSubmissions` as `recorderStudentId`.
 *
 * The collection was not in the cascade. So when a learner withdrew consent
 * and their erasure was processed, everything else went and the help notes stayed:
 * whatever they wrote when they were stuck, still attached to their
 * pseudonym, permanently.
 *
 * Free text a student writes when they are struggling — in a study with
 * minors — is close to the centre of what a right-to-erasure request is
 * actually for. The fix had already established the principle that an erasure
 * which cannot reach a collection must not report itself complete; the finding is
 * the same class, one collection further out.
 *
 * ── How it was found ──────────────────────────────────────────────────────
 *
 * Not by reading the cascade. By enumerating every collection the app writes
 * (36 of them), subtracting the ten the cascade covers, and asking of each
 * remainder whether it carries a per-student identifier. `help-requests` came
 * back carrying both an id and free text.
 *
 * That sweep also found `teams`, which holds the pseudonym inside a
 * `members` array — not reachable by the cascade's `where(keyField, '==', …)`
 * query shape. It is recorded as residue rather than silently fixed, because
 * closing it needs a different mechanism, not another line in the cascade list.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PROCESSOR = read('scripts/process-deletion-requests.mjs');
const FUNCTIONS = read('functions/index.js');
const INDEX = read('ar-app/index.html');

/** The CASCADE literal from a source file, as { collection: keyField }. */
function cascadeOf(src, label) {
    const at = src.indexOf('const CASCADE = [');
    assert.notEqual(at, -1, `${label}: CASCADE literal is gone`);
    const end = src.indexOf('];', at);
    assert.ok(end > at, `${label}: CASCADE literal did not terminate`);
    const body = src.slice(at, end);
    const out = {};
    for (const m of body.matchAll(/\{\s*collection:\s*'([^']+)',\s*keyField:\s*'([^']+)'\s*\}/g)) {
        out[m[1]] = m[2];
    }
    assert.ok(Object.keys(out).length >= 9,
        `${label}: only ${Object.keys(out).length} entries parsed`);
    return out;
}

// ---------------------------------------------------------------------------

test('help-requests is in the erasure cascade', () => {
    // The fix. Without it a withdrawn learner's free-text notes are
    // unreachable by any erasure request, for ever.
    const proc = cascadeOf(PROCESSOR, 'processor');
    assert.equal(proc['help-requests'], 'studentId',
        'help-requests is missing from the processor cascade, or keyed wrong');
});

test('and in the Cloud Function copy, which is a SEPARATE list', () => {
    // The cascade is duplicated and neither file can import the other, so the
    // two drift silently and a request processed by one path erases more than
    // the other. That has already happened in the repo.
    const fn = cascadeOf(FUNCTIONS, 'functions');
    assert.equal(fn['help-requests'], 'studentId',
        'help-requests is missing from the Cloud Function cascade');
});

test('the two cascades still agree, entry for entry', () => {
    const proc = cascadeOf(PROCESSOR, 'processor');
    const fn = cascadeOf(FUNCTIONS, 'functions');
    assert.deepEqual(Object.keys(proc).sort(), Object.keys(fn).sort(),
        'the two cascades cover different collections');
    for (const c of Object.keys(proc)) {
        assert.equal(proc[c], fn[c], `${c}: the two cascades key it differently`);
    }
});

test('the keyField is the field the app actually writes', () => {
    // A keyField naming a field that does not exist produces a query matching
    // nothing — the cascade then reports success and deletes none of it. That
    // exact failure already happened here once with events/sessions, which is
    // why the field is asserted against the WRITER rather than assumed.
    const at = INDEX.indexOf("db.collection('help-requests').add(");
    assert.notEqual(at, -1, 'the help-requests writer moved');
    // Brace-match backwards is awkward; the doc literal is directly above the
    // add() call and its `var doc = {` is the block that builds it.
    const docAt = INDEX.lastIndexOf('var doc = {', at);
    assert.notEqual(docAt, -1, 'the help-request document literal is gone');
    const body = INDEX.slice(docAt, at);
    assert.ok(body.length > 200, 'the extracted document literal is suspiciously short');
    assert.match(body, /studentId:\s*String\(ctx\.studentId/,
        'the writer no longer stores studentId — the cascade key is now wrong');
    assert.match(body, /note:\s*\{/,
        'the free text this row exists to erase is gone; re-check the finding');
});

test('the id it stores is the one the cascade can actually match', () => {
    // ctx.studentId is app.studentId — the same value written as
    // pendingSubmissions.recorderStudentId, which the cascade already treats
    // as an erasable pseudonym. If the two ever diverge, the new entry silently
    // matches nothing.
    const at = INDEX.indexOf('var studentId = app.studentId');
    assert.notEqual(at, -1,
        'ctx.studentId is no longer app.studentId — re-verify the cascade key');
    const proc = cascadeOf(PROCESSOR, 'processor');
    assert.equal(proc['pendingSubmissions'], 'recorderStudentId',
        'the collection this key was cross-checked against has changed');
});

test('purge/cancel can find the tagged docs too', () => {
    // TAGGED_COLLECTIONS is derived from CASCADE, so a new entry reaches the
    // purge and cancel passes automatically — but only while it stays
    // derived. A hand-maintained second list is how a doc gets marked and
    // never purged.
    // The literal `'users'` became `...UID_KEYED` when `students` joined the
    // uid-keyed side. Same guarantee, one more source:
    // the assertion is that BOTH lists feed it, so neither can name a
    // collection that purge and cancel cannot reach.
    assert.match(PROCESSOR,
        /const TAGGED_COLLECTIONS = \[\.\.\.CASCADE\.map\(\(c\) => c\.collection\), \.\.\.UID_KEYED\]/,
        'TAGGED_COLLECTIONS no longer derives from CASCADE and UID_KEYED');
});

test('the residue is written down, not silently dropped', () => {
    // `teams` holds the pseudonym inside a members array, which the cascade's
    // where(keyField, '==', …) shape cannot reach. Recording it is the
    // difference between a known limit and a second silent gap.
    assert.match(PROCESSOR, /learnerProfiles/,
        'the deliberate-exclusion note is gone');
    assert.match(PROCESSOR, /roleRotationHistory/);
});
