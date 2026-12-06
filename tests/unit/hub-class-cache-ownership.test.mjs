/**
 * On a shared staff-room computer, Teacher B opened "My Classes" and saw
 * Teacher A's classes and rosters — another teacher's student PII — while B's
 * own classes were never loaded at all.
 *
 * handleLogout removed only `marsvet-admin`, so A's cached classes survived
 * their logout. The hub's hydration then computed:
 *
 *     const localEmpty = localClasses.length === 0;
 *     ...
 *     if (localEmpty && Array.isArray(remote) && remote.length > 0) { hydrate }
 *
 * with the stated rule "Local non-empty state wins; we never overwrite it".
 * Right for one teacher on their own laptop; wrong for a shared machine. B's
 * localEmpty was false, so teacherClasses/{B} was never read — and if B edited
 * and saved, they wrote a class list seeded from A's data into their own doc.
 *
 * Logout clearing the cache is the obvious half. The half that actually
 * protects is the owner marker, because logout is not the only way a teacher
 * leaves a browser: a closed tab, a session expiry, a re-imaged machine.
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
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

// Code only — the fix quotes the old rule in its comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real ownership guard, lifted from the hydration block and executed
 * against a Map-backed localStorage. Returns what survived.
 */
function guard(seed, uid) {
    const start = HUB.indexOf("const CLASSES_OWNER_KEY = 'marsvet-classes-owner-uid';");
    assert.notEqual(start, -1, 'the owner guard must still exist');
    const end = HUB.indexOf('const localEmpty = localClasses.length === 0;', start);
    assert.notEqual(end, -1);
    const body = HUB.slice(start, end) + '\nreturn { localClasses };';
    assert.ok(body.length > 400, 'the extracted guard must not be truncated');

    const store = new Map(Object.entries(seed));
    const localStorage_ = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    // eslint-disable-next-line no-new-func
    const out = new Function('localStorage', 'user', 'console', 'JSON', 'Array',
        `${body}`)(localStorage_, { uid }, { warn() {}, log() {} }, JSON, Array);
    return {
        classes: out.localClasses,
        // Parsed defensively: the guard leaves a corrupt cache in place (it
        // treats it as empty rather than rewriting it), so re-parsing blindly
        // here would fail the harness, not the code.
        cached: (() => {
            if (!store.has('marsvet-classes')) return null;
            try { return JSON.parse(store.get('marsvet-classes')); } catch (_) { return 'unparseable'; }
        })(),
        owner: store.get('marsvet-classes-owner-uid') ?? null,
    };
}

const cls = (name, ownerUid) => (ownerUid ? { name, ownerUid } : { name });

test('another teacher\'s cached classes are dropped', () => {
    // The finding. B signs in on the machine A used.
    const r = guard({
        'marsvet-classes': JSON.stringify([cls('Class 5A', 'teacher-A')]),
        'marsvet-classes-owner-uid': 'teacher-A',
    }, 'teacher-B');
    assert.deepEqual(r.classes, [], 'B must not inherit A\'s roster');
    assert.equal(r.cached, null);
});

test('dropping them is what lets B\'s OWN classes hydrate', () => {
    // The second half of the impact: localEmpty was false, so
    // teacherClasses/{B} was never read. It is empty now, so it will be.
    const r = guard({
        'marsvet-classes': JSON.stringify([cls('Class 5A', 'teacher-A')]),
        'marsvet-classes-owner-uid': 'teacher-A',
    }, 'teacher-B');
    assert.equal(r.classes.length === 0, true, 'localEmpty is true → hydration runs');
});

test('the OLD guard kept them — demonstrated', () => {
    const localClasses = [cls('Class 5A', 'teacher-A')];
    const localEmpty = localClasses.length === 0;
    assert.equal(localEmpty, false,
        'so the signed-in teacher\'s own doc was never read');
});

test('the same teacher returning keeps their classes', () => {
    // The behaviour the "local wins" rule exists for. Breaking it would make
    // every reload lose unsaved local state.
    const mine = [cls('Physics 101', 'teacher-A'), cls('Legacy class')];
    const r = guard({
        'marsvet-classes': JSON.stringify(mine),
        'marsvet-classes-owner-uid': 'teacher-A',
    }, 'teacher-A');
    assert.deepEqual(r.classes, mine);
});

test('the cache is claimed for whoever signed in', () => {
    // So the NEXT teacher on the same browser gets a clean start.
    const r = guard({}, 'teacher-C');
    assert.equal(r.owner, 'teacher-C');
});

test('a cache with no owner marker still drops foreign-stamped classes', () => {
    // Belt and braces for a cache written before the marker existed.
    const r = guard({
        'marsvet-classes': JSON.stringify([
            cls('Mine', 'teacher-A'), cls('Theirs', 'teacher-B'), cls('Unstamped'),
        ]),
    }, 'teacher-A');
    assert.deepEqual(r.classes.map(c => c.name), ['Mine', 'Unstamped']);
});

test('unstamped legacy classes are KEPT, deliberately', () => {
    // They predate ownerUid and are as likely to be the signed-in teacher's as
    // anyone's; discarding them would lose a teacher's own classes on their
    // own machine. The owner marker is what settles the shared-device case.
    const r = guard({ 'marsvet-classes': JSON.stringify([cls('Old class')]) }, 'teacher-A');
    assert.deepEqual(r.classes.map(c => c.name), ['Old class']);
});

test('a corrupt cache is treated as empty, not fatal', () => {
    const r = guard({ 'marsvet-classes': 'not json' }, 'teacher-A');
    assert.deepEqual(r.classes, []);
});

test('unavailable storage cannot break sign-in', () => {
    // The guard sits inside the hydration block's own try/catch, so a hard
    // storage failure degrades to "no hydration" rather than taking the page
    // down — the pre-existing contract, which the change must not weaken.
    const body = code(HUB);
    const at = body.indexOf("const CLASSES_OWNER_KEY = 'marsvet-classes-owner-uid';");
    assert.notEqual(at, -1);
    // Search back for the enclosing `try {`. A fixed 200-char window found
    // only whitespace: the fix's own explanatory comment sits between the try
    // and the guard, and stripping comments leaves that gap behind.
    const openTry = body.lastIndexOf('try {', at);
    assert.notEqual(openTry, -1, 'the guard must run inside a try');
    assert.ok(!body.slice(openTry, at).includes('catch'),
        'and that try must still be open where the guard runs');
    // And the two writes the change ADDED carry their own guards, so a
    // storage failure in either does not abort the legacy migration below.
    const region = body.slice(at, body.indexOf('const localEmpty', at));
    assert.match(region, /try \{ localStorage\.setItem\(CLASSES_OWNER_KEY, user\.uid\); \} catch \(_\) \{\}/);
    assert.match(region, /try \{\s*localStorage\.setItem\('marsvet-classes', JSON\.stringify\(localClasses\)\);\s*\} catch \(_\)/);
});

test('logout clears the class cache and its owner marker', () => {
    const body = code(HUB);
    const at = body.indexOf('async function handleLogout() {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('}', body.indexOf('signOut', at)));
    assert.match(fn, /localStorage\.removeItem\('marsvet-classes'\);/);
    assert.match(fn, /localStorage\.removeItem\('marsvet-classes-owner-uid'\);/);
    assert.match(fn, /localStorage\.removeItem\('marsvet-selected-class'\);/);
    assert.match(fn, /localStorage\.removeItem\('marsvet-admin'\);/, 'and the existing one stays');
});

test('the owner marker goes with the data it describes', () => {
    // A stale claim outliving the cache would either block a legitimate
    // hydration or wrongly vouch for the next teacher's data.
    const body = code(HUB);
    const at = body.indexOf('async function handleLogout() {');
    const fn = body.slice(at, at + 900);
    assert.ok(fn.indexOf("removeItem('marsvet-classes')") !== -1 &&
              fn.indexOf("removeItem('marsvet-classes-owner-uid')") !== -1,
        'both, in the same teardown');
});

test('the cloud copy is adopted whether or not the browser holds a list', () => {
    // The guard changes WHAT counts as local. The hydration itself no longer
    // gates on localEmpty: a second signed-in browser kept its cached list and
    // wrote it over teacherClasses/{uid} on its next save.
    const body = code(HUB);
    assert.match(body, /const localEmpty = localClasses\.length === 0;/);
    assert.match(body, /if \(Array\.isArray\(remote\) && remote\.length > 0\)/);
    assert.ok(!/if \(localEmpty && Array\.isArray\(remote\)/.test(body),
        'a non-empty cache must not stop the cloud list from being adopted');
});
