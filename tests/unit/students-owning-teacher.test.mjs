/**
 * The FIELD that scoping /students was blocked on.
 *
 * The row read "not fixable in rules" for a long time. That was wrong, and
 * `tests/firestore-rules/students-scoping-feasibility.test.mjs` proves it
 * against the emulator: a list rule keyed on an owning field works exactly as
 * needed — Firestore refuses a list whose results could include a denied
 * document, so the client is forced to filter.
 *
 * What was actually missing was anything ON the student document saying which
 * teacher owns them. The class link lived only in session-join.js's
 * localStorage, and no security rule can read localStorage.
 *
 * The change lands that field. No data has been collected yet, which removes the
 * backfill that made it expensive.
 *
 * WHAT THE CHANGE DELIBERATELY DOES NOT DO — see the PR and the progress doc. It
 * does not flip `allow list` yet, because the hub's All Students panel feeds
 * team-building by email, and whether a student has joined a class BEFORE a
 * teacher builds their team is an ordering the repo does not yet assert
 * anywhere. Scoping the list on an unverified assumption would leave a teacher
 * unable to build teams — a worse failure than the exposure it closes, and one
 * that lands in a classroom rather than in CI.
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
const JOIN = read('ar-app/js/session-join.js');
const LOGIN = read('ar-app/student-login.html');
const RULES = read('firestore.rules');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Run _stampOwningTeacher against a recording Firestore. */
function stamp({ teacherUid, user = { uid: 'stu_1', isAnonymous: false }, apps = [{}] } = {}) {
    const writes = [];
    const warns = [];
    const ctx = {
        console: { warn: (...a) => warns.push(a.join(' ')), log() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        JSON, Promise, Date, String, Object,
    };
    ctx.window = ctx;
    ctx.firebase = {
        apps,
        auth: () => ({ currentUser: user }),
        firestore: Object.assign(() => ({
            collection: (c) => ({
                doc: (d) => ({
                    set: (data, opts) => {
                        writes.push({ collection: c, doc: d, data, opts });
                        return Promise.resolve();
                    },
                }),
            }),
        }), { FieldValue: { arrayUnion: (v) => ({ __arrayUnion: v }) } }),
    };
    vm.createContext(ctx);
    vm.runInContext(JOIN, ctx);
    // The module is an IIFE; reach the internal via a re-run of the lifted fn.
    const src = JOIN.slice(JOIN.indexOf('function _stampOwningTeacher('));
    const end = src.indexOf('\n    }\n') + 6;
    // eslint-disable-next-line no-new-func
    vm.runInContext(`${src.slice(0, end)}; this.__s = _stampOwningTeacher;`, ctx);
    ctx.__s(teacherUid);
    return { writes, warns };
}

test('joining a class records the owning teacher on the student doc', () => {
    const { writes } = stamp({ teacherUid: 'teacher_abc' });
    assert.equal(writes.length, 1);
    assert.equal(writes[0].collection, 'students');
    assert.equal(writes[0].doc, 'stu_1', 'their OWN doc, which they already own');
    // Property, not deepEqual: opts is built inside the vm context, whose
    // Object has a different prototype, and strict deep-equality counts that
    // as a difference.
    assert.equal(writes[0].opts.merge, true,
        'merge — this must not disturb name/email/role');
});

test('it is an arrayUnion, not a scalar overwrite', () => {
    // A student is in different classes across the six weeks. A scalar
    // `classId` would silently discard the previous teacher's claim every time
    // they joined a new class — which is how a scoping rule ends up hiding a
    // student from the teacher who taught them last week.
    //
    // arrayUnion also survives two devices joining at once, which a
    // read-modify-write would not: a student on a shared tablet joins the same
    // class from several devices over six weeks.
    const { writes } = stamp({ teacherUid: 'teacher_abc' });
    assert.equal(writes[0].data.teacherUids.__arrayUnion, 'teacher_abc');
});

test('nothing is written when there is no owner to record', () => {
    // classSessions carries 'unknown' as a legacy fallback, and session-join
    // already maps that to null. Stamping null would create a doc claiming an
    // owner that does not exist.
    for (const teacherUid of [null, undefined, '']) {
        assert.equal(stamp({ teacherUid }).writes.length, 0);
    }
});

test('an anonymous or guest session writes nothing', () => {
    // Guests are excluded from data collection entirely, and an anonymous
    // session has no students doc to stamp — the doc is created by a real
    // sign-in.
    assert.equal(stamp({ teacherUid: 't', user: { uid: 'x', isAnonymous: true } }).writes.length, 0);
    assert.equal(stamp({ teacherUid: 't', user: null }).writes.length, 0);
});

test('an unreachable Firestore does not block joining the lesson', () => {
    // A student who cannot reach Firestore must still get into the lesson.
    // The stamp catches up the next time they join.
    assert.doesNotThrow(() => stamp({ teacherUid: 't', apps: [] }));
    assert.equal(stamp({ teacherUid: 't', apps: [] }).writes.length, 0);
});

test('the write is fire-and-forget, never awaited', () => {
    // joinByCode returns the session synchronously to its caller. Awaiting a
    // Firestore round trip here would put the class join behind the network.
    const body = code(JOIN);
    assert.match(body, /\n            _stampOwningTeacher\(session\.teacherUid\);/,
        'the stamp must not be awaited');
    assert.ok(!/await _stampOwningTeacher/.test(body));
});

test('the student already owns this doc — no new permission is needed', () => {
    // The write rule is uid == studentId with no key allowlist, so adding a
    // field needs no rules change. If a hasOnly() ever appears there,
    // teacherUids has to be in it or every join starts failing.
    const block = RULES.slice(RULES.indexOf('match /students/{studentId}'));
    const own = block.slice(0, block.indexOf('\n    }'));
    // Split into create/update and delete; still uid == studentId, still no
    // key allowlist (the new checks name fields, they do not enumerate keys).
    assert.match(own, /allow create, update: if request\.auth != null && request\.auth\.uid == studentId/);
    assert.ok(!/hasOnly\(/.test(own),
        'a key allowlist here must include teacherUids, or joining a class breaks');
});

test('the list rule IS scoped now — and here is what unblocked it', () => {
    // The case used to assert the opposite, on purpose: `allow list: if isTeacher();`,
    // with the reasoning that scoping it would leave a teacher unable to build
    // teams. That reasoning was right about the RISK and wrong about the
    // conclusion, and the missing piece was an ordering nobody had confirmed.
    //
    // Confirmed: teachers build teams BEFORE students join. So
    // the panel needs unclaimed students, which is a second query rather than
    // a reason not to scope — `array-contains <me>` OR `teacherUids == []`,
    // which Firestore cannot express as one query. Both now exist
    // (window.MCStudentQuery), so the rule can close.
    const block = RULES.slice(RULES.indexOf('match /students/{studentId}'));
    const own = block.slice(0, block.indexOf('\n    }'));
    assert.ok(!/allow list: if isTeacher\(\);/.test(own),
        'the unscoped list rule must be gone — any teacher could enumerate every student');
    assert.match(own, /allow list: if isTeacher\(\) && studentIsListableBy\(request\.auth\.uid\);/);
});

test('the list predicate covers BOTH cases, and reads the field DIRECTLY', () => {
    const at = RULES.indexOf('function studentIsListableBy(uid)');
    assert.notEqual(at, -1, 'the predicate must still exist');
    const fn = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(fn, /resource\.data\.teacherUids\.size\(\) == 0/, 'unclaimed students must stay listable');
    assert.match(fn, /uid in resource\.data\.teacherUids/, 'and the ones this teacher owns');
    // Both alternatives were tried and measured on the emulator. `.get(f, [])`
    // makes a field-less document look unclaimed, so an UNFILTERED list over
    // such documents succeeds — the enumeration the rule exists to stop. And
    // `is list` is TRUE under `get` but FALSE under `list`, so the type guard
    // made a teacher's own students unlistable.
    assert.ok(!/\.get\('teacherUids'/.test(fn),
        'a defaulted missing field reads as unclaimed and re-opens the unfiltered list');
    assert.ok(!/is list/.test(fn),
        '`is list` evaluates false under a list rule — it denied the teacher their own students');
});

test('/users cannot be listed either — the second door', () => {
    // Scoping /students alone is worth nothing: `allow read` covers get AND
    // list, so a teacher could list /users, take every auth uid, and get
    // students/{uid} one at a time. Nothing lists /users — firebase-service.js
    // reaches it only by document id.
    const block = RULES.slice(RULES.indexOf('match /users/{userId}'));
    const own = block.slice(0, block.indexOf('\n    }'));
    assert.ok(!/allow read:/.test(own), 'read grants list; this must be get-only');
    assert.match(own, /allow get: if isTeacher\(\) \|\|/);
});

// ---------------------------------------------------------------------------
// The seed. Without it the "unclaimed" query finds nobody.
// ---------------------------------------------------------------------------

test('a new student doc is seeded with an EMPTY teacherUids', () => {
    // `where('teacherUids','==',[])` matches an empty array but NOT a document
    // missing the field (proved on the emulator in
    // firestore-rules/students-scoped-list.test.mjs). session-join only ever
    // writes the field via arrayUnion, at JOIN time — and teachers build
    // teams BEFORE students join. So without the empty seed the student a teacher
    // is trying to place is invisible to them.
    assert.match(code(LOGIN), /if \(!hasOwners\) payload\.teacherUids = \[\];/,
        'the students upsert must seed teacherUids when there is none');
});

test('the seed is CONDITIONAL — writing it always would un-claim everyone', () => {
    // The students upsert runs on every auth resolution, for every signed-in student.
    // An unconditional `teacherUids: []` in a merge overwrites the array
    // session-join stamped, so every student silently loses their teacher on
    // their next sign-in — the roster hole the scoped rule exists to close,
    // opened from the other end.
    const body = code(LOGIN);
    assert.ok(!/^\s*payload\.teacherUids = \[\];/m.test(body),
        'teacherUids must never be written unconditionally into a merge');
    assert.match(body, /const existing = await db\.collection\('students'\)\.doc\(user\.uid\)\.get\(\)/,
        'the seed must be gated on reading what is already there');
    assert.match(body, /Array\.isArray\(existing\.data\(\)\.teacherUids\)/,
        'and gated on the FIELD, not merely on the document existing');
});

test('an unreadable doc is assumed to HAVE owners — fails safe', () => {
    // The two failure directions are not equal. A missing seed costs one
    // student their visibility until the next sign-in; a wrong overwrite costs
    // a teacher their whole roster.
    // Anchored on the catch BLOCK, brace-matched, rather than on a byte
    // window: the comment explaining the choice sits inside it, and a fixed
    // window is how a correct guard starts failing on prose.
    const body = code(LOGIN);
    const at = body.indexOf('} catch (readErr) {');
    assert.notEqual(at, -1, 'the read must be guarded');
    const close = body.indexOf('}', body.indexOf('{', at) + 1);
    assert.match(body.slice(at, close + 1), /hasOwners = true;/,
        'an unknown state must read as "there is something to lose"');
});
