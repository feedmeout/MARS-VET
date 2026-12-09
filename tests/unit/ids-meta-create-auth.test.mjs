/**
 * pseudonymised_ids_meta create requires a signed-in caller.
 *
 * The create rule bounds `studentCounter.next` and asks who is writing: `allow create:
 * if docId != 'studentCounter' || (...)` carries a `request.auth != null` clause, as
 * read, update and every sibling ingest path in the file do. Without it an
 * unauthenticated context could create `latest`, `studentCounter` ({next: 1}) and an
 * arbitrary doc id; a hostile first write of {next: 501} would send every reservation
 * straight to the heal path before any student had signed in, and any junk up to 1 MiB
 * would land in a collection every student device reads.
 *
 * Both client writers sign in first (reserveStudentId returns null unless ensureAuth
 * yields a user, and persistAllMappingsToFirestore awaits ensureAuth before its
 * `latest` set), so the auth clause costs the app nothing. The emulator suites carry
 * the negative case. Unchanged: the bounds on `next`, the forward-only update and the
 * teacher-only delete.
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

const RULES = read('firestore.rules');

function metaBlock() {
    const at = RULES.indexOf('match /pseudonymised_ids_meta/{docId} {');
    assert.notEqual(at, -1, 'the /pseudonymised_ids_meta block is gone');
    const next = RULES.indexOf('\n    match /', at + 1);
    return RULES.slice(at, next === -1 ? RULES.length : next);
}

function createClause() {
    const block = metaBlock();
    const at = block.indexOf('allow create:');
    assert.notEqual(at, -1, 'the create rule is gone');
    return block.slice(at, block.indexOf(';', at) + 1);
}

test('case 1: create demands a signed-in caller before anything else', () => {
    assert.match(createClause(),
        /^allow create: if request\.auth != null &&\s*\(docId != 'studentCounter' \|\|/,
        'an unauthenticated drive-by could plant latest / studentCounter / any doc');
});

test('case 2: the bounds on a first-write counter survive', () => {
    const clause = createClause();
    assert.match(clause, /get\('next', 0\) is int/);
    assert.match(clause, /get\('next', 0\) >= 1/);
    assert.match(clause, /get\('next', 0\) <= 501/);
});

test('case 3: every client writer signs in before touching the collection', () => {
    const src = read('ar-app/js/pseudonymised-ids.js');
    for (const fn of ['async reserveStudentId(', 'async persistAllMappingsToFirestore(']) {
        const at = src.indexOf(fn);
        assert.notEqual(at, -1, `${fn} is gone`);
        const body = src.slice(at, src.indexOf('pseudonymised_ids_meta', at));
        assert.match(body, /ensureAuth\(\)/,
            `${fn} must call ensureAuth before writing pseudonymised_ids_meta`);
    }
});

test('case 4: the emulator suites carry the unauthenticated-create case', () => {
    const rules = read('tests/firestore-rules/pseudonymised-ids.test.mjs');
    const adversarial = read('tests/firestore-rules/adversarial.test.mjs');
    assert.match(rules, /studentCounter: an unauth client CANNOT create it, however well-formed/);
    assert.match(rules, /pseudonymised_ids_meta: an unauth client CANNOT plant `latest` or any other doc/);
    assert.match(adversarial, /ATTACK: a stranger plants pseudonymised_ids_meta docs before any student signs in/);
});
