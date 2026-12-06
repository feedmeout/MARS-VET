/**
 * validateIdConsistency flagged every healthy store as corrupt.
 *
 * The module's consistency check has no caller anywhere in ar-app, scripts,
 * tests or docs (grep: only its definition), and its checks predate three
 * later designs that it now contradicts:
 *
 *   - its student format test was /^S\d{3}$/, written before the fix minted
 *     paper-arm P_xxxxxxxx ids and before device-provisional S###-suffix ids,
 *     so a kiosk mapping k_… → P_… was reported as invalid_format;
 *   - the reservation upgrade (_adoptReservedStudentId, and now
 *     adoptStudentId) writes students[final] = final beside
 *     students[provisional] = final with reverseStudents[final] = provisional
 *     — one student under two forward keys — which the old check read as a
 *     reverse_mismatch AND a duplicate_pseudo_id.
 *
 * Observed in node: after resolveFreeTextStudentId('B2', 'Maria') and a
 * provisional → S005 upgrade, issues = [invalid_format P_524e045a,
 * reverse_mismatch S005, duplicate_pseudo_id]. A healthy store, three
 * findings.
 *
 * Kept rather than deleted (it is ~110 lines and the convention is to make
 * such code tell the truth): the format test now uses the module's own
 * isExportablePseudonym (plus the legacy counter-minted P###, which the
 * never-re-key rule keeps in circulation), the reverse check accepts an entry
 * that names a sibling forward key of the same pseudonym, the duplicate count
 * ignores forward aliases, and the JSDoc says it is a console diagnostic with
 * no caller. Genuine corruption — a missing reverse entry, two mint keys on
 * one code, an unknown shape — is still reported, once each: the old check
 * filed a missing reverse entry twice (missing_reverse AND reverse_mismatch),
 * which is why case 3 fails on the old tree too.
 *
 * Fails against the unmodified tree: 4 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const PSEUDO_PATH = resolve(repo, 'ar-app', 'js', 'pseudonymised-ids.js');
const PSEUDO = readFileSync(PSEUDO_PATH, 'utf8');

/** The real module in a realm with a Map-backed localStorage. */
function realm(seed) {
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        setTimeout: () => 0, clearTimeout: () => {},
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(PSEUDO, ctx);
    const P = ctx.window.PseudonymisedIds;
    if (seed) {
        const base = P._getStoredMappings();
        P._saveMappings(Object.assign(base, seed));
    }
    return P;
}

// Issues come back from the vm realm; compare by value, not by prototype.
const issues = (r) => JSON.stringify(r.issues);
const types = (r) => r.issues.map((i) => i.type).sort().join(',');

test('a kiosk mapping plus a roster-adopted provisional → final upgrade validates clean', () => {
    const P = realm();
    const paper = P.resolveFreeTextStudentId('B2', 'Maria');
    assert.match(paper, /^P_[0-9a-f]{8}$/, 'setup: the paper arm mints P_ ids');
    assert.equal(P.adoptStudentId('S001-k3f9x2q'), true);
    assert.equal(P.adoptStudentId('S005'), true);
    const r = P.validateIdConsistency();
    assert.equal(issues(r), '[]', 'a healthy store must report nothing');
    assert.equal(r.valid, true);
});

test('the reservation path\'s own upgrade shape validates clean', () => {
    const P = realm();
    P._adoptReservedStudentId('S005', 'S001-k3f9x2q', 'C01');
    const m = P._getStoredMappings();
    assert.equal(m.students.S005, 'S005', 'setup: identity entry');
    assert.equal(m.reverseStudents.S005, 'S001-k3f9x2q', 'setup: reverse names the provisional');
    const r = P.validateIdConsistency();
    assert.equal(issues(r), '[]', 'one student under two forward keys is not a duplicate');
});

test('genuine corruption is still reported', () => {
    // A forward entry with no reverse entry at all.
    let r = realm({ students: { student_1: 'S003' }, reverseStudents: {} }).validateIdConsistency();
    assert.equal(types(r), 'missing_reverse');

    // Two different mint keys wearing one code — the collision pseudonymised-ids.js
    // exists to prevent.
    r = realm({
        students: { student_1: 'S003', student_2: 'S003' },
        reverseStudents: { S003: 'student_1' },
    }).validateIdConsistency();
    assert.equal(types(r), 'duplicate_pseudo_id');

    // A reverse entry pointing at a key that maps somewhere else.
    r = realm({
        students: { student_1: 'S003', student_2: 'S004' },
        reverseStudents: { S003: 'student_2', S004: 'student_2' },
    }).validateIdConsistency();
    assert.equal(types(r), 'reverse_mismatch');

    // A value that is no shape pseudonymised-ids.js ever mints.
    r = realm({
        students: { student_1: 'Maria' },
        reverseStudents: { Maria: 'student_1' },
    }).validateIdConsistency();
    assert.equal(types(r), 'invalid_format');
});

test('the check is declared a caller-less diagnostic, and it is one', () => {
    const at = PSEUDO.indexOf('    validateIdConsistency() {');
    assert.notEqual(at, -1);
    const doc = PSEUDO.slice(PSEUDO.lastIndexOf('/**', at), at);
    assert.match(doc, /no page or script calls it/);
    // No live caller anywhere under ar-app (its own definition aside).
    const hits = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            const p = join(dir, name);
            if (name === 'node_modules') continue;
            if (statSync(p).isDirectory()) { walk(p); continue; }
            if (!/\.(js|html|mjs)$/.test(name) || p === PSEUDO_PATH) continue;
            if (readFileSync(p, 'utf8').includes('validateIdConsistency')) hits.push(p);
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(hits, [], 'the JSDoc would be a lie if any of these called it');
});
