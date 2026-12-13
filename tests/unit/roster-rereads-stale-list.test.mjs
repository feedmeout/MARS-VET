/**
 * The Teams tab's "Logged-in students" list was read once per page load. In a
 * new class's first lesson the class opens on the Teams tab before anyone has
 * signed in, so the list said "No students." while three students were signed
 * in and waiting; a student who arrived late could not be found by name to be
 * moved into a team ("Tick the students first."). Only ↻ Refresh or a page
 * reload brought them in. Seen on the emulators with real sign-ins.
 *
 * Now a list older than STALE_MS is read again when the panel is drawn (going
 * back to the Teams tab, or any repaint), never while a bulk action runs or a
 * read is in flight. The real render and _load are lifted out of hub.html and
 * run over a fake clock and a fake student query.
 *
 * Fails against the unmodified tree: cases 2 and 4.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readSource(resolve(repo, 'ar-app/hub.html'), 'utf8');
const OBJ = HUB.indexOf('window.MCStudentRoster = {');

/** Brace-match one method (optionally async) out of the MCStudentRoster object literal. */
function liftMethod(name) {
    assert.notEqual(OBJ, -1, 'MCStudentRoster must still be an object literal');
    let start = HUB.indexOf(`\n            ${name}(`, OBJ);
    const asyncStart = HUB.indexOf(`\n            async ${name}(`, OBJ);
    if (asyncStart !== -1 && (start === -1 || asyncStart < start)) start = asyncStart;
    assert.notEqual(start, -1, `${name} must still be a method of MCStudentRoster`);
    const open = HUB.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i], next = HUB[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${name} braces did not balance`);
    return HUB.slice(start + 1, i + 1).trim();
}

const RENDER = liftMethod('render');
const LOAD = liftMethod('_load');
// The real threshold when there is one; 15 s against the unmodified tree, so
// the cases fail on behaviour rather than on a missing constant.
const STALE_MS = Number((HUB.slice(OBJ, OBJ + 2000).match(/STALE_MS:\s*(\d+)/) || [])[1] || 15000);

/** The roster with the real render and _load over a fake clock and query. */
function roster(signedIn) {
    const clock = { now: 1_000_000 };
    const paints = [];
    const reads = { count: 0 };
    const db = {};
    const firebase = { apps: [1], firestore: () => db };
    const win = {
        firebase,
        MCStudentQuery: {
            async fetch() {
                reads.count += 1;
                return { docs: signedIn.map((s) => ({ id: s.uid, data: () => ({ ...s, teacherUids: [] }) })) };
            },
        },
        MarsErasure: { keep: (docs) => docs },
    };
    const TeamManager = { _currentTeacherUid: () => 'tch', _ownedTeamDocs: async () => [] };
    const src = `return {
        _containerId: 'mc-roster',
        _students: null, _loading: false, _error: null, _filter: '', _note: '',
        _selected: new Set(), _shownClass: null, _busy: false, _loadedAt: 0,
        STALE_MS: ${STALE_MS},
        _refreshPlacements() {},
        _className() { return 'Class A'; },
        paint(className) { paints.push(className); },
        ${LOAD},
        ${RENDER}
    };`;
    const quiet = { warn() {}, log() {}, error() {} };
    const r = new Function('window', 'firebase', 'TeamManager', 'Date', 'paints', 'document', 'console', src)(
        win, firebase, TeamManager, { now: () => clock.now }, paints, { getElementById: () => ({ innerHTML: '' }) }, quiet);
    return { r, paints, reads, clock };
}

const settle = () => new Promise((ok) => setTimeout(ok, 0));
const student = (n) => ({ uid: `u${n}`, name: `Student ${n}`, email: `s${n}@example.org` });

test('1. the first draw reads the list; a draw within STALE_MS reads nothing more', async () => {
    const signedIn = [student(1)];
    const { r, reads, clock } = roster(signedIn);
    r.render('Class A');
    await settle();
    assert.equal(reads.count, 1);
    assert.deepEqual(r._students.map((s) => s.email), ['s1@example.org']);
    clock.now += STALE_MS - 1000;
    r.render('Class A');
    await settle();
    assert.equal(reads.count, 1, 'a fresh list is not read again');
});

test('2. a student who signs in late appears when the Teams tab is drawn again', async () => {
    const signedIn = [student(1), student(2), student(3)];
    const { r, reads, clock, paints } = roster(signedIn);
    r.render('Class A');
    await settle();
    assert.equal(r._students.length, 3);
    signedIn.push(student(4));                // signs in during the lesson
    clock.now += STALE_MS + 1;
    r.render('Class A');                      // the teacher goes back to the Teams tab
    await settle();
    assert.equal(reads.count, 2, 'a list older than STALE_MS is read again');
    assert.ok(r._students.some((s) => s.email === 's4@example.org'), 'the late student is in the list');
    assert.equal(paints.at(-1), 'Class A', 'the landed read repaints the class on screen');
});

test('3. no second read while a bulk action runs or a read is in flight', async () => {
    const { r, reads, clock } = roster([student(1)]);
    r.render('Class A');
    await settle();
    clock.now += STALE_MS + 1;
    r._busy = true;
    r.render('Class A');
    await settle();
    assert.equal(reads.count, 1, 'not while "Form teams" or "Move" is working');
    r._busy = false;
    r._loading = true;
    r.render('Class A');
    await settle();
    assert.equal(reads.count, 1, 'not while a read is in flight');
});

test('4. _load records when the list was read', async () => {
    const { r, clock } = roster([student(1)]);
    clock.now = 2_000_000;
    await r._load();
    assert.equal(r._loadedAt, 2_000_000);
});
