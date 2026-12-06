/**
 * The `condition_assigned` research event carried the assigning
 * teacher's REAL EMAIL, and the export anonymiser does not know the field.
 *
 *     db.collection('events').add({
 *         eventType: 'condition_assigned',
 *         assignedBy: currentTeacher.email,
 *         teacherUid: currentTeacher.uid,
 *         ...
 *
 * `events` is what the research exports dump. data-export.js getEvents
 * spreads `doc.data()` and anonymizeRecord scrubs only the fields listed in
 * fieldsToAnonymize (userEmail / userName / email / name) — `assignedBy` is
 * not among them, so the raw teacher address landed verbatim in
 * exportEvents and exportAll JSON beside pseudonymised student data. The
 * project already treats a teacher's email as must-not-leak (the fix removed
 * teacherEmail from classSessions; the rules comments on /teachers say the
 * same), and every other research event identifies its teacher by uid
 * (`teacherUid`, the ownership stamp the read rules key on).
 *
 * The fix stamps `assignedBy` with the uid — the same identifier the event's
 * own `teacherUid` carries — so nothing downstream reading the field breaks
 * and nothing personal leaves the hub.
 *
 * Deliberately NOT changed: the `assignedBy` on the teacher-only
 * conditionAssignments pin (settings doc; never exported), the export
 * scrubber's field lists (existing docs are a data-retention decision), and
 * the ownership stamp itself.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 4).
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
const EXPORT = read('ar-app/analytics/data-export.js');

// Strip comments so a comment mentioning "email" cannot satisfy or fail a pin.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** The one events.add() carrying the condition_assigned research event. */
function eventPayload() {
    const at = HUB.indexOf("eventType: 'condition_assigned'");
    assert.notEqual(at, -1, 'the research event must still be logged');
    const open = HUB.lastIndexOf('{', at);
    const close = HUB.indexOf('})', at);
    assert.ok(open !== -1 && close !== -1);
    return code(HUB.slice(open, close + 1));
}

test('1. the research event no longer carries the teacher\'s email', () => {
    const payload = eventPayload();
    assert.doesNotMatch(payload, /\.email\b/, 'no email field of any kind reaches the events collection');
});

test('2. assignedBy is the uid — the same identifier every other research event uses', () => {
    const payload = eventPayload();
    assert.match(payload, /assignedBy: \(window\.currentTeacher && window\.currentTeacher\.uid\) \|\| 'unknown'/);
    assert.match(payload, /teacherUid: \(window\.currentTeacher && window\.currentTeacher\.uid\) \|\| null/,
        'the ownership stamp is unchanged');
});

test('3. premise: the export anonymiser does not know assignedBy, so it must never hold PII', () => {
    const m = /fieldsToAnonymize:\s*\[([^\]]*)\]/.exec(EXPORT);
    assert.ok(m, 'anonymisation config must still exist');
    assert.ok(!m[1].includes('assignedBy'), 'the field is not scrubbed — which is why it must not be an email');
    assert.match(EXPORT, /\.map\(doc => \(\{ id: doc\.id, \.\.\.doc\.data\(\) \}\)\)/,
        'getEvents still spreads the whole document into the export');
});

test('4. the event is still readable by its own teacher', () => {
    // The stamp is what the teacher-scoped read rule keys on; dropping it
    // would make the event admin-only, invisible to the teacher who set it.
    const payload = eventPayload();
    assert.match(payload, /teacherUid:/);
});
