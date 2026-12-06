/**
 * The one-off pass that collapses real identities left
 * in `pseudonymised_ids` by clients that predate the server-side map.
 *
 * The fix stopped new writes and a rules change made the create rule an allowlist, so
 * nothing identifying can be written today. Neither touched documents already
 * there. scripts/repair-pseudonym-ids.mjs is the pass that finishes it.
 *
 * WHAT THE TESTS ARE FOR. The script runs against production identity data
 * with admin credentials, so the interesting failures are not "does it work"
 * but:
 *
 *   - does its allowlist stay in step with `firestore.rules`? A second
 *     hand-maintained copy drifts, and each direction of drift is harmful:
 *     too strict "repairs" working mappings, too loose walks past the values
 *     it exists to remove.
 *   - can it print the thing it is removing? A doc id is
 *     `<entityType>_<pseudoId>`, so a bad pseudoId puts a name in the key.
 *   - can it destroy a mapping? Collapsing an internalId keeps the join
 *     working; deleting the document would break every row that used it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { opaqueTokenPatterns, isOpaqueToken, planRepair, safeLabel }
    from '../../scripts/repair-pseudonym-ids.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const RULES = read('firestore.rules');
const SCRIPT = read('scripts/repair-pseudonym-ids.mjs');

const patterns = () => opaqueTokenPatterns(RULES);

// ---------------------------------------------------------------------------
// The allowlist is DERIVED, so it cannot drift from the rules.
// ---------------------------------------------------------------------------

test('the accepted shapes are parsed out of firestore.rules', () => {
    const p = patterns();
    // Every shape the rules accept, exercised through the parsed patterns
    // rather than through a list repeated here — repeating it would be the
    // drift the derivation is designed to prevent.
    for (const good of ['S001', 'P001', 'T001', 'C01', 'SCH1', 'TCH1',
                        'S001-k3f9x2q', 'k_1a2b3c4d']) {
        assert.equal(isOpaqueToken(good, p), true, `${good} must be accepted`);
    }
});

test('and the identities the collection must never hold are refused', () => {
    const p = patterns();
    for (const bad of ['Maria Papadopoulou', 'maria@school.gr', 'Papadopoulou',
                       'Β2::giannis', '', null, undefined, 42, {}, 'S', 'SABC']) {
        assert.equal(isOpaqueToken(bad, p), false, `${JSON.stringify(bad)} must be refused`);
    }
});

test('it REFUSES to run rather than guess the allowlist', () => {
    // The failure that matters. If the helper is renamed or the file moves,
    // falling back to a built-in list would silently start editing production
    // identity data against a stale idea of what is acceptable.
    assert.throws(() => opaqueTokenPatterns('rules_version = "2";'),
        /refusing to guess/);
    assert.throws(() => opaqueTokenPatterns('function isOpaqueToken(v) {\n      return true;\n    }'),
        /refusing to guess/);
});

test('the script contains no second copy of the shapes', () => {
    // A literal S###-shaped regex in the script would BE the drift.
    const body = SCRIPT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/\[0-9\]\{3,?\}/.test(body),
        'the accepted shapes must come from firestore.rules, never from here');
});

// ---------------------------------------------------------------------------
// What it decides to do.
// ---------------------------------------------------------------------------

const doc = (id, data) => ({ id, data });

test('a name in internalId is collapsed to the pseudonym', () => {
    // Exactly what the client does now (`_safeInternalId`), applied to the
    // documents written before it did.
    const plan = planRepair(
        doc('student_S001', { entityType: 'student', internalId: 'Maria Papadopoulou', pseudoId: 'S001' }),
        patterns());
    assert.equal(plan.kind, 'collapse');
    assert.equal(plan.to, 'S001');
});

test('an already-clean document is left alone', () => {
    const plan = planRepair(
        doc('student_S001', { entityType: 'student', internalId: 'S001', pseudoId: 'S001' }),
        patterns());
    assert.equal(plan, null, 'a clean doc must not be rewritten — a no-op write is still a write');
});

test('the opaque device digest is clean and must NOT be collapsed', () => {
    // `k_1a2b3c4d` is the post-fix local key. It is already non-identifying,
    // and collapsing it would destroy the lookup that keeps a kiosk student's
    // waves joined to each other.
    const plan = planRepair(
        doc('student_S001', { entityType: 'student', internalId: 'k_1a2b3c4d', pseudoId: 'S001' }),
        patterns());
    assert.equal(plan, null);
});

test('a paper-arm P### document is clean too', () => {
    // The fix landed after the script was written against S###-shaped ids; the
    // derived allowlist is what makes that automatic rather than a follow-up.
    const plan = planRepair(
        doc('student_P001', { entityType: 'student', internalId: 'P001', pseudoId: 'P001' }),
        patterns());
    assert.equal(plan, null);
});

test('a document whose PSEUDOID is identifying is reported, never deleted', () => {
    // The doc id is `<entityType>_<pseudoId>`, so the identity is in the key
    // as well as the value, and document ids are immutable. Deleting it would
    // destroy the mapping and orphan every row that used it — so the case needs a
    // human, and the script says so instead of choosing.
    const plan = planRepair(
        doc('student_Maria Papadopoulou',
            { entityType: 'student', internalId: 'Maria Papadopoulou', pseudoId: 'Maria Papadopoulou' }),
        patterns());
    assert.equal(plan.kind, 'unrepairable');
});

// ---------------------------------------------------------------------------
// It cannot print what it is removing.
// ---------------------------------------------------------------------------

test('a conforming doc id prints verbatim, a non-conforming one is fingerprinted', () => {
    const p = patterns();
    assert.equal(safeLabel('student_S001', p), 'student_S001');
    const label = safeLabel('student_Maria Papadopoulou', p);
    assert.match(label, /^sha256:[0-9a-f]{12}$/);
    assert.ok(!/Maria|Papadopoulou/i.test(label), 'the identity must not reach the console');
});

test('no console line interpolates a document value', () => {
    const body = SCRIPT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    for (const banned of ['internalId}', 'data.internalId', 'row.plan.to}', 'pseudoId}']) {
        assert.ok(!body.includes('console.log(`') || !body.split('console.log').some(
            (chunk) => chunk.slice(0, 200).includes(banned)),
            `a log line interpolates ${banned}`);
    }
});

// ---------------------------------------------------------------------------
// It cannot quietly destroy a mapping, and it cannot quietly act.
// ---------------------------------------------------------------------------

test('the script never deletes from pseudonymised_ids', () => {
    const body = SCRIPT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/\.delete\(/.test(body), 'a deleted mapping orphans every row that used it');
    // update(), not set(...{merge:true}) — a vanished doc must fail loudly
    // rather than being re-created from a stale read.
    assert.match(body, /\.update\(\{ internalId: row\.plan\.to/);
    assert.ok(!/\.set\(/.test(body), 'set() would re-create a document that had been removed');
});

test('dry run is the DEFAULT — changing identity data requires --apply', () => {
    const body = SCRIPT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /const apply = argv\.includes\('--apply'\)/);
    assert.ok(!/--dry-run/.test(body),
        'the sibling script opts IN to dry run because it is scheduled; this one is a one-off ' +
        'against identity data and opts in to WRITING instead');
    assert.match(body, /if \(!apply\) \{/);
});

test('a dry run that FOUND something exits non-zero', () => {
    // "Found PII" must never be readable as "all clear" by a scripted caller.
    const body = SCRIPT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /process\.exit\(collapse\.length \+ unrepairable\.length > 0 \? 1 : 0\)/);
});

test('it refuses to start without credentials', () => {
    const body = SCRIPT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.match(body, /GOOGLE_APPLICATION_CREDENTIALS/);
    assert.match(body, /process\.exit\(2\)/);
});
