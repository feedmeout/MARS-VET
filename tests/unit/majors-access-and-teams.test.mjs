/**
 * Three access holes and two ways the rotation record was lost.
 *
 * 1.  ONE TEACHER'S REMOVED STUDENTS WERE VISIBLE TO EVERY OTHER TEACHER.
 *     deletedStudents tombstones carry the same real names and email addresses
 *     that made /students teacher-scoped, and the rule was a bare
 *     `if isTeacher()` while the hub listed the collection unfiltered. Every
 *     teacher's Students -> Removed tab showed every other teacher's removed
 *     students, with Restore and Purge offered on them. (Rules half pinned in
 *     tests/firestore-rules; the query the hub issues is pinned here.)
 *
 * 2.  ONE TEACHER'S AR SCENE OVERWROTE ANOTHER'S.
 *     The Scene Builder's doc id was `cs__<scenarioId>__<locationId>` — both
 *     shipped constants shared by every teacher — and it saves with a full
 *     .set(). Two teachers authoring the same built-in location wrote ONE
 *     document: one publish silently replaced the other's image, hotspots and
 *     role gating; one unpublish deleted it. The scenario doc written in the
 *     same function has been owner-keyed all along.
 *
 * 3.  A FAILED READ LOCKED OUT AN ACTIVATED TEACHER.
 *     teacher-login's catch was empty, so a rejected teachers-doc read
 *     collapsed into the same {} as "no teacher doc" and routed an activated
 *     teacher to the first-run PIN screen — the most restrictive outcome. Both
 *     escape hatches (PIN verify, admin bypass) fail on the same connection.
 *     The hub already fails OPEN on the identical read, and its comment cites
 *     teacher-login as an example of the correct behaviour.
 *
 * 4.  REMOVING A STUDENT ERASED THEIR ROLE FROM EVERY COMPLETED WEEK.
 *     The claim-release query has no week filter and the ids are
 *     `{teamId}_w{week}`, so an ordinary roster correction stripped the
 *     departing student out of w1, w2, w3 … as well as the live week. Those
 *     are retained research data — the role -> S### record the rotation
 *     analysis runs on.
 *
 * 5.  A RE-CREATED TEAM INHERITED A DEAD TEAM'S CLAIMS.
 *     T### ids are reclaimed (the counter censuses only `teams` and lowers
 *     itself), but roleRotationHistory was never deleted with the team. The
 *     new team bound to the ghost's claims, roleState returns 'taken' for any
 *     claim that is not yours, and teammate claims have no safety valve — so
 *     every option in the picker was disabled and Start never enabled.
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
const HUB = read('ar-app/hub.html');
const TM = read('ar-app/js/team-manager.js');
const CS = read('ar-app/js/custom-scenes.js');
const LOGIN = read('ar-app/teacher-login.html');
const RULES = read('firestore.rules');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

// ---------------------------------------------------------------------------
// The tombstone list.
// ---------------------------------------------------------------------------

test('the hub lists only the tombstones this teacher wrote', () => {
    const body = code(HUB);
    assert.match(body, /db\.collection\('deletedStudents'\)\s*\n?\s*\.where\('deletedBy', '==', _myUid\)/);
    // Rules are not filters — an unscoped listener would simply be denied and
    // the tab would show nothing at all.
    const at = body.indexOf("db.collection('deletedStudents')");
    assert.ok(at > 0);
    assert.match(body.slice(at, at + 200), /\.where\(/);
});

test('the rule enforces it, so the client is not the only guard', () => {
    const at = RULES.indexOf('match /deletedStudents/{studentId}');
    assert.ok(at > 0);
    // The whole match block (its write rules are scoped now too: owned or
    // unclaimed students only, never a teacher's uid).
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(block, /allow list: if isTeacher\(\) &&\s*\n\s*resource\.data\.get\('deletedBy', ''\) == request\.auth\.uid;/);
    // The student's own get must survive — sign-in blocking depends on it.
    // A teacher's get is scoped like the list: the remover, or an admin.
    assert.match(block, /allow get: if \(request\.auth != null && request\.auth\.uid == studentId\) \|\|\s*\n\s*isExistingAdmin\(\) \|\|\s*\n\s*\(isTeacher\(\) && \(resource == null \|\| resource\.data\.get\('deletedBy', ''\) == request\.auth\.uid\)\);/);
});

test('the writer still stamps deletedBy — the scoping reads it', () => {
    const at = HUB.indexOf("batch.set(db.collection('deletedStudents')");
    assert.ok(at > 0);
    assert.match(HUB.slice(at, at + 500), /deletedBy: \(firebase\.auth\(\)\.currentUser \|\| \{\}\)\.uid \|\| null/);
});

// ---------------------------------------------------------------------------
// Scene ownership.
// ---------------------------------------------------------------------------

test('the scene doc id carries its owner', () => {
    const body = code(CS);
    assert.match(body, /function docIdFor\(scenarioId, locationId, ownerUid\) \{/);
    assert.match(body, /'cs__' \+ String\(ownerUid\) \+ '__' \+ String\(scenarioId\) \+/);
});

test('pre-fix scenes stay readable, and are tried SECOND', () => {
    // The fallback keeps already-published scenes rendering. Second, so that
    // once a teacher re-publishes, their own copy wins for their own classes.
    const body = code(CS);
    assert.match(body, /function legacyDocIdFor\(scenarioId, locationId\) \{/);
    const at = body.indexOf('function getForLocation');
    const fn = body.slice(at, at + 1400);
    // Compare the two LOOKUPS, not any mention — the cache key names the
    // legacy id first and would otherwise win the comparison.
    const owned = fn.indexOf('.doc(docIdFor(scenarioId, locationId, owner))');
    const legacy = fn.indexOf('.doc(legacyDocIdFor(scenarioId, locationId))');
    assert.ok(owned > 0 && legacy > 0, 'both lookups are present');
    assert.ok(owned < legacy, 'the owned id is looked up first');
});

test('the student resolves the owner from their joined class', () => {
    // Same link record app.js already uses to scope customScenarios overlays,
    // so a student only ever sees their own teacher's scenes.
    const body = code(CS);
    const at = body.indexOf('function resolveOwnerUid');
    const fn = body.slice(at, at + 600);
    assert.match(fn, /global\.currentTeacher && global\.currentTeacher\.uid/);
    assert.match(fn, /marsvet-active-class-session/);
    assert.match(fn, /link\.teacherUid/);
});

test('the cache key includes the owner', () => {
    // Otherwise one teacher's scene would be served from cache to another.
    assert.match(code(CS), /var key = 'loc:' \+ \(owner \|\| '-'\) \+ ':' \+ legacyDocIdFor/);
});

test('the hub publishes and deletes under the owned id', () => {
    const body = code(HUB);
    assert.match(body, /id: CustomScenes\.docIdFor\(sbState\.scenarioId, sbState\.locationId,\s*\n?\s*\(window\.currentTeacher \|\| \{\}\)\.uid \|\| null\)/);
    // Delete falls back to the legacy id, or a teacher could not remove a
    // scene they themselves published before the fix.
    assert.match(body, /const _targetId = \(_ownedSnap && _ownedSnap\.exists\)/);
    // And the unwire must target the doc actually deleted.
    assert.match(body, /if \(loc && loc\.customSceneId === _targetId\) \{/);
});

test('the rules refuse a write to another teacher\'s scene id', () => {
    const at = RULES.indexOf('match /customScenes/{sceneId}');
    assert.ok(at > 0);
    // Slice to the real end of the match block rather than a byte count — the
    // block grew when the follow-up documented the shape-inference bypass, and
    // a fixed window silently truncated the delete clause out of view.
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(block, /sceneId\.matches\('\^cs__' \+ request\.auth\.uid \+ '__\.\*'\)/);
    // RE-PINNED. Delete used to be a bare `if isTeacher() && (…)`. The
    // follow-up wrapped that in parentheses to add an admin alternation, so a
    // legacy doc whose createdBy is missing or malformed can never become
    // permanently undeletable. The ownership requirement is unchanged.
    assert.match(block, /allow delete: if \(isTeacher\(\)/);
    assert.match(block, /\|\| isExistingAdmin\(\);/);
    // Read stays open — the student app loads the image pre-auth.
    assert.match(block, /allow read: if true;/);
});

// ---------------------------------------------------------------------------
// The activation gate.
// ---------------------------------------------------------------------------

test('a failed teachers-doc read does not read as "never activated"', () => {
    const body = code(LOGIN);
    assert.match(body, /let readFailed = false;/);
    assert.match(body, /readFailed = true;/);
    assert.ok(!/catch \(e\) \{ \/\* offline \*\/ \}/.test(body), 'the empty catch is gone');
});

test('it hands off to the hub, which has the real fail-open branch', () => {
    const body = code(LOGIN);
    const at = body.indexOf('} else if (readFailed && !_handoffAlreadyTried()) {');
    assert.ok(at > 0);
    // The branch carries a long comment; widen past it rather than assuming
    // the redirect is the next statement.
    const region = body.slice(at, at + 700);
    assert.match(region, /_markHandoffTried\(\);/);
    // Replace, not href. The hub bounces an unauthorised visitor back
    // here with replace(), so a push on the way in left the login page
    // behind for Back to land on. See back-out-of-dead-ends.test.mjs.
    assert.match(region, /window\.location\.replace\('hub\.html'\);/);
    // The hub's branch it relies on must still exist.
    assert.match(code(HUB), /if \(readFailed\) \{/);
    assert.match(code(HUB), /window\.MARSVET_TEACHER_SCOPE = \{ uid: user\.uid, isAdmin: false \};/);
});

test('the handoff is one-shot, so the two pages cannot bounce', () => {
    const body = code(LOGIN);
    assert.match(body, /function _handoffAlreadyTried\(\)/);
    assert.match(body, /function _markHandoffTried\(\)/);
    assert.match(body, /sessionStorage/);
    // Second arrival: the PIN screen plus an honest note.
    assert.match(body, /\} else if \(readFailed\) \{\s*\n\s*showScreen\('pin-screen'\);/);
    assert.match(body, /teacher\.alert\.activationCheckFailed/);
});

test('that note is bilingual', () => {
    const at = LOGIN.indexOf("'teacher.alert.activationCheckFailed'");
    assert.ok(at > 0, 'registered in the page string table');
    const entry = LOGIN.slice(at, at + 800);
    assert.match(entry, /en: '[^']+'/);
    assert.match(entry, /el: '[^']*[Ͱ-Ͽ][^']*'/);
});

test('an activated teacher still goes straight through', () => {
    // The fix must not disturb the ordinary path.
    const body = code(LOGIN);
    const at = body.indexOf("if (data.activated === true) {");
    assert.ok(at > 0);
    // Bounded by the statement, not by a byte count — the fix added a note above
    // the redirect, and a fixed window would fail on prose. See
    // back-out-of-dead-ends.test.mjs for why it replaces.
    const after = body.slice(at);
    const nav = after.search(/window\.location\.(replace|href|assign)\(?/);
    assert.notEqual(nav, -1, 'an activated teacher must be sent somewhere');
    assert.match(after.slice(nav, after.indexOf(';', nav) + 1),
        /window\.location\.replace\('hub\.html'\);/);
    // And a genuinely unactivated teacher still sees the PIN screen.
    assert.match(body, /\} else \{\s*\n\s*showScreen\('pin-screen'\);/);
});

// ---------------------------------------------------------------------------
// The rotation record.
// ---------------------------------------------------------------------------

test('releasing a seat touches only the live week', () => {
    const body = code(TM);
    const at = body.indexOf('async stripMemberFromTeamCloud');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /const m = \/_w\(\\d\+\)\$\/\.exec\(String\(docId \|\| ''\)\);/);
    assert.match(fn, /if \(w !== null && w !== liveWeek\) return null;/);
    assert.match(fn, /if \(w !== null && w > liveWeek\) liveWeek = w;/);
});

test('the hub account-removal path does the same', () => {
    // It repeated the unfiltered query verbatim.
    const body = code(HUB);
    assert.match(body, /const _weekOf = \(docId\) => \{/);
    assert.match(body, /if \(w !== null && w !== _liveWeek\) return null;/);
});

test('an unconfirmed-week doc is still released', () => {
    // Its id carries no parseable week; it is the live coordination doc.
    const body = code(TM);
    const at = body.indexOf('async stripMemberFromTeamCloud');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /if \(w !== null && w !== liveWeek\) return null;/,
        'a null week falls through to the release');
});

test('deleting a team deletes its role claims', () => {
    const body = code(TM);
    const at = body.indexOf('async deleteFromFirebase(teamId)');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /db\.collection\('roleRotationHistory'\)\s*\n?\s*\.where\('teamId', '==', teamId\)\.get\(\)/);
    assert.match(fn, /claims\.docs\.map\(\(d\) => d\.ref\.delete\(\)\)/);
});

test('the cleanup runs BEFORE the team delete and cannot stop it', () => {
    // Best-effort: a failure here leaves stale claims, never an undeleted
    // team. Before, not after: the rules reach a team's claims through the
    // team's owner (teacherOwnsTeam), which a deleted T### team no longer
    // has, so a cleanup after the delete was refused.
    const body = code(TM);
    const at = body.indexOf('async deleteFromFirebase(teamId)');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.ok(fn.indexOf("db.collection('roleRotationHistory')") <
              fn.indexOf("db.collection('teams').doc(teamId).delete()"));
    assert.match(fn, /catch \(claimErr\) \{/);
    assert.match(fn, /return true;/);
});

test('the reclaim that made this reachable is still there', () => {
    // Pin the premise: the counter censuses only `teams` and LOWERS itself, so
    // a new team really can be minted onto a dead team's id.
    const body = code(TM);
    assert.match(body, /setTeamCounterFromLiveSet\(liveMax \+ 1\)/);
});
