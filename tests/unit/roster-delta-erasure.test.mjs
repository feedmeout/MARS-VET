/**
 * A roster edit could resurrect an address that erasure had removed.
 *
 * addToRoster / removeFromRoster mutate the browser's CACHED copy of a team
 * and then handed the entire cached `roster` array to
 * syncTeacherFieldsToFirebase, which wrote it over the cloud array. The fix had
 * already field-scoped that write so a stale `members[]` could not clobber
 * students who joined from their own phones — the identical argument applies
 * to `roster[]`, and was not made for it.
 *
 * What lifts that from a lost update to a compliance failure: the erasure
 * cascade strips a leaver's address out of `teams.roster` server-side
 * (process-deletion-requests.mjs, redactTeams — `roster.filter(e =>
 * !emails.includes(plain(e)))`). A teacher whose hub has been open since before that
 * ran still holds the pre-erasure array in localStorage, so the very next
 * roster edit — on any team, for any student, hours later — wrote the erased
 * address back into Firestore. The learner was told their data was gone.
 *
 * The fix sends one arrayUnion/arrayRemove entry instead of the array, so a
 * value the browser never knew about cannot be resurrected or dropped.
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
const TM = read('ar-app/js/team-manager.js');
const DEMO = read('ar-app/js/demo-mode.js');
const ERASE = read('scripts/process-deletion-requests.mjs');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-match a class method out of the module. */
function method(src, name) {
    // Anchor on the DECLARATION. Searching for `name(` finds the first call
    // site instead, and for the roster helpers the calls sit hundreds of lines
    // above the definition.
    let start = src.indexOf('\n    async ' + name + '(');
    if (start === -1) start = src.indexOf('\n    ' + name + '(');
    assert.notEqual(start, -1, `${name} must still exist as a method`);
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
    return src.slice(start, i + 1);
}

test('the premise — erasure really does strip the address from teams.roster', () => {
    // If it ever stops stripping the address there is nothing to resurrect,
    // and the reasoning behind the fix below needs revisiting rather than assuming.
    assert.match(ERASE, /roster\.filter\(\(e\) => !emails\.includes\(plain\(e\)\)\)/,
        'redactTeams must still remove the leaver from the roster array');
    assert.match(ERASE, /update\.roster = keptRoster/);
});

test('both roster edits send a single entry, never the whole array', () => {
    assert.match(code(method(TM, 'addToRoster')),
        /this\.syncRosterEntryToFirebase\(team, e, 'add'\)/);
    assert.match(code(method(TM, 'removeFromRoster')),
        /this\.syncRosterEntryToFirebase\(team, e, 'remove'\)/);
    for (const m of ['addToRoster', 'removeFromRoster']) {
        assert.doesNotMatch(code(method(TM, m)), /syncTeacherFieldsToFirebase/,
            `${m} must not send the cached roster array`);
    }
});

test('the delta write uses arrayUnion / arrayRemove on roster alone', () => {
    const fn = method(TM, 'syncRosterEntryToFirebase');
    assert.match(fn, /fv\.arrayRemove\(email\)/);
    assert.match(fn, /fv\.arrayUnion\(email\)/);
    assert.match(fn, /roster: action === 'remove' \? fv\.arrayRemove\(email\) : fv\.arrayUnion\(email\)/,
        'remove must not be able to fall through to union');
    // Nothing else may ride along — members[] especially, which the fix excluded.
    const payload = fn.slice(fn.indexOf('.update({'), fn.indexOf('});'));
    assert.doesNotMatch(payload, /members/, 'the delta must not carry members[]');
    assert.doesNotMatch(payload, /condition|name:/, 'nor unrelated teacher fields');
});

test('a missing FieldValue degrades to the old write, not to silence', () => {
    // Dropping the teacher's edit entirely would be a worse failure than the
    // one being fixed.
    const fn = method(TM, 'syncRosterEntryToFirebase');
    assert.match(fn, /if \(!fv \|\| !fv\.arrayUnion \|\| !fv\.arrayRemove\) \{\s*\n\s*return this\.syncTeacherFieldsToFirebase\(team\);/);
});

test('demo mode materialises both sentinels, so the shopfront still works', () => {
    // demo-mode.js is the real student/teacher journey against a local store;
    // an unhandled sentinel would be written into the document verbatim.
    assert.match(DEMO, /value\.__op === 'arrayUnion'/);
    assert.match(DEMO, /value\.__op === 'arrayRemove'/);
});

test('the whole-array write survives only where it is correct', () => {
    // syncTeacherFieldsToFirebase still exists and still sends roster — that
    // is right for the condition restamp, which operates on freshly-read
    // teams. The point of the fix is that the two CACHE-mutating edits no
    // longer use it.
    const full = method(TM, 'syncTeacherFieldsToFirebase');
    assert.match(full, /roster: JSON\.parse\(JSON\.stringify\(team\.roster \|\| \[\]\)\)/);
    assert.doesNotMatch(full, /arrayUnion/, 'it is deliberately still a whole-array write');
});
