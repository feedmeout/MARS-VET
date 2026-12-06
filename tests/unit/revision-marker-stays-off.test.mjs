/**
 * A feature that had never once run was turned on, and it
 * broke four things. It is off again, and the cases below hold it off.
 *
 * Earlier in an earlier fix mcSyncRevisionForClass's write was made to succeed for the
 * first time, by stamping teacherId: classSessions create requires it, a direct read
 * of an absent key raises in CEL, and a merge onto a missing doc is a create —
 * so no revision_* doc had ever existed in any deployment. That diagnosis was
 * right. Enabling it was still wrong, and a review of the diff is what
 * caught it.
 *
 * Four consequences, on a feature with no production history:
 *
 *  1. COLLIDING DOC ID. The id is revision_<classId>, and classroom spec ids
 *     are not globally unique — every teacher's first class is C01, minted
 *     from a device-local counter. Two teachers overwrite each other's marker.
 *     _applyClassWeek guards against the identical collision.
 *
 *  2. UNSCOPED READ. Students subscribe with where('classId','==',classId),
 *     no teacher scope, and classSessions read is `request.auth != null`. So
 *     teacher A reaching their final week put A's marker into the snapshot of
 *     teacher B's mid-course class, and branch 3 of _onLiveSessionSnapshot set
 *     _revisionMode = true and opened the scenario screen — free, untimed
 *     browsing for B's whole class, three weeks from the end of a controlled
 *     study, with no way for B to undo it.
 *
 *  3. IT UN-DID LOCK AND END. The sync function re-writes the marker on every
 *     class-mode paint. On a final-week class, the moment a teacher pressed
 *     Lock or End, the next snapshot fired branch 3, which calls
 *     clearExpirationModal() — taking the lock screen back down under them.
 *
 *  4. IT FIRED A WEEK EARLY. onFinalWeek is true as soon as the teacher
 *     unlocks week 6, not once week 6 has been TAUGHT. Students could open and
 *     finish the final scenario alone, at home, outside the co-present window
 *     the study's manipulation is built on, logged as ordinary work.
 *
 * (1) and (2) are code fixes. (3) is a precedence decision between a
 * teacher's lock and revision mode; (4) turns on what "the course is finished"
 * means. Both are decisions about how the study runs. Publishing while
 * they are open is worse than the state the study has actually been running
 * in all along — the feature never firing.
 *
 * The delete runs on BOTH branches, not just the disabled one: a deployment
 * that ran the build which enabled the marker may already hold live
 * revision_* docs, and those are the ones doing the damage.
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
const APP = read('ar-app/app.js');

/** mcSyncRevisionForClass, brace-matched. */
function writer() {
    const at = HUB.indexOf('async function mcSyncRevisionForClass(cls) {');
    assert.notEqual(at, -1, 'the revision writer is gone — re-point this test');
    let i = at;
    while (HUB[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < HUB.length; j++) {
        if (HUB[j] === '{') depth++;
        else if (HUB[j] === '}') { depth--; if (depth === 0) return HUB.slice(i, j + 1); }
    }
    throw new Error('unbalanced');
}

// ── the publish is off ──────────────────────────────────────────────────────

test('the revision marker is not published', () => {
    const fn = writer();
    assert.match(fn, /const REVISION_PUBLISH_ENABLED = false;/,
        'the publish gate is gone — see the four consequences in this header');
    assert.match(fn, /if \(onFinalWeek && REVISION_PUBLISH_ENABLED\) \{/,
        'the gate must sit on the publish branch itself');
});

test('and any marker an earlier build wrote gets deleted', () => {
    // Not merely skipped. A deployment that shipped the enabling build may
    // hold live revision_* docs right now, and they are what opens another
    // teacher's class.
    const fn = writer();
    assert.match(fn, /\} else \{\s*\n\s*await db\.collection\('classSessions'\)\.doc\(revId\)\.delete\(\)/,
        'the else branch must still delete');
    // With the gate false, EVERY call reaches that else.
    assert.equal((fn.match(/\.delete\(\)/g) || []).length, 1,
        'exactly one delete, on the path every call now takes');
});

test('the teacherId stamp stays, for whenever it is switched on', () => {
    // It was the correct half of the change: the create rule requires an owner
    // and always did. Removing it would mean rediscovering that.
    assert.match(writer(), /teacherId: _revOwner/);
});

test('the reasons are written down where the switch is', () => {
    const fn = writer();
    for (const needle of [
        'REVISION_PUBLISH_ENABLED',
        'NOT globally unique',          // the colliding id
        "where('classId','==',classId)", // the unscoped read
        'clearExpirationModal',          // lock/end being undone
        'TAUGHT',                        // firing a week early
    ]) {
        assert.ok(fn.includes(needle),
            'the note no longer explains: ' + needle);
    }
});

// ── the premises, so a false premise fails loudly rather than quietly ───────

test('the student read is teacher-scoped now, which closes consequence (2) only', () => {
    // The read gained the teacher filter, and firestore.rules refuse the
    // unscoped list outright. (1), (3) and (4) do not depend on the read, so
    // the gate stays.
    const at = APP.indexOf("let q = db.collection('classSessions').where(by.field, '==', by.value);");
    assert.notEqual(at, -1, 'the live-session subscription moved');
    const sub = APP.slice(at, at + 200);
    assert.match(sub, /if \(owner\) q = q\.where\('teacherId', '==', owner\);/);
});

test('and branch 3 still accepts any revision doc in the snapshot', () => {
    assert.match(APP, /if \(sessions\.some\(s => s\.state === 'revision'\)\) \{/,
        'the branch changed — re-check whether the gate is still needed');
});

test('nothing else in the tree publishes a revision state', () => {
    // The gate is only worth anything if hub.html is the sole writer.
    const writers = [];
    for (const rel of ['ar-app/hub.html', 'ar-app/teacher-dashboard/dashboard.js',
                       'ar-app/app.js', 'ar-app/js/session-join.js']) {
        if (/state: ?'revision'/.test(read(rel))) writers.push(rel);
    }
    assert.deepEqual(writers, ['ar-app/hub.html']);
});
