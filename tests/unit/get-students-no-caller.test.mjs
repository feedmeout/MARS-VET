/**
 * getStudents() was described as live by its own comment and by a rule.
 *
 * research-analytics-export.js said, where exportStudents used to be:
 * "getStudents() is KEPT: exportAnalysisMain and the roster still use it".
 * Neither does. The fix moved exportAnalysisMain onto the participant id space
 * and analysis-main-id-space.test.mjs pins that it must NOT read getStudents;
 * a repo-wide search finds no other caller in ar-app. And the read the method
 * issues — an unfiltered `collection('students').get()` — is a list that
 * firestore.rules has denied every teacher since the fix (studentIsListableBy
 * requires the query to be constrained to the caller's own or unclaimed
 * students), while the rule's comment still said "the hub + research export
 * read it".
 *
 * The method itself stays: export-student-pii.test.mjs pins it as the place
 * the explicit-column guard lives, and that guard is worth keeping for
 * whatever calls it next. What changed is the prose — the source comment, the
 * rules comment and that test's own comments now say it has no caller and
 * why the read would be denied anyway.
 *
 * NOT done: rewriting the read into the two-query shape. That would be
 * a capability for a caller that does not exist.
 *
 * Fails against the unmodified tree: 2 of 4
 * (the two premise pins hold either way; a caller appearing, or the rule
 *  relaxing, is what should bring someone back here).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const RULES = read('firestore.rules');

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p, out);
        else if (/\.(js|html)$/.test(name)) out.push(p);
    }
    return out;
}

test('premise — nothing in the app calls getStudents()', () => {
    const callers = [];
    for (const p of walk(resolve(repo, 'ar-app'))) {
        const src = readFileSync(p, 'utf8');
        // The definition is `async getStudents(options = {})`; a call site is
        // `.getStudents(`. Comments are stripped so prose is not a caller.
        const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
        if (/\.getStudents\s*\(/.test(code)) callers.push(p);
    }
    assert.deepEqual(callers, [], 'getStudents has a caller now — the comments below are stale again');
});

test('premise — the list it issues is one the rules deny', () => {
    const at = RAE.indexOf('async getStudents(options = {}) {');
    assert.notEqual(at, -1, 'the method must survive');
    const body = RAE.slice(at, RAE.indexOf('\n    }\n', at));
    assert.match(body, /this\.db\.collection\('students'\)\.get\(\)/, 'still an unfiltered list');
    const rule = RULES.indexOf('match /students/{studentId}');
    assert.notEqual(rule, -1);
    assert.match(RULES.slice(rule, rule + 3000), /allow list: if isTeacher\(\) && studentIsListableBy\(request\.auth\.uid\);/,
        'and list is constrained per document, which an unfiltered query cannot satisfy');
});

test('the source comment no longer claims a caller', () => {
    const at = RAE.indexOf('getStudents() is KEPT');
    assert.notEqual(at, -1, 'the note about why the method survives must still be there');
    const note = RAE.slice(at, at + 400);
    assert.ok(!/exportAnalysisMain and the roster still use it/.test(note),
        'the false claim is gone');
    assert.match(note, /Nothing in the app calls it/, 'and the true state is stated');
});

test('the rules comment no longer says the research export reads /students', () => {
    const at = RULES.indexOf('match /students/{studentId}');
    const above = RULES.slice(Math.max(0, at - 900), at);
    assert.ok(!/only the hub \+ research export read it/.test(above), 'the stale claim is gone');
    assert.match(above, /nothing in the app calls it/, 'and the export read is described as uncalled');
});
