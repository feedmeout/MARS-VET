/**
 * DATA_MODEL.md still documented condition_assigned.assignedBy as the
 * teacher's email.
 *
 * The fix changed the hub's `condition_assigned` events write from
 * `currentTeacher.email` to `currentTeacher.uid` (pinned by
 * condition-assigned-no-email) but touched no docs. The `events`
 * section of docs/DATA_MODEL.md went on reading `assignedBy: <teacher
 * email>` — the research-export payload misdescribed on the exact field
 * whose PII content was the reason for the change. A researcher reading the
 * doc would expect an email and find a uid; an auditor checking exports for
 * PII would be told the field is an email when it is not.
 *
 * FIXED: the doc says the field is the teacher uid (the same value as
 * teacherUid) and notes that events written before the fix still carry the
 * email, so scrubbing historical rows is a separate decision.
 *
 * Fails against the unmodified tree: 1 of 2.
 * (Case 1. Case 2 is the premise, on the source.)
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
const DOC = read('docs/DATA_MODEL.md');
const HUB = read('ar-app/hub.html');

/** The sentence in the `events` section describing the hub's writer. */
function writerSentence() {
    const at = DOC.indexOf('One teacher-side writer: the hub logs');
    assert.notEqual(at, -1, 'the events writer sentence moved');
    return DOC.slice(at, DOC.indexOf('- **Readers**', at)).replace(/\s+/g, ' ');
}

test('case 1: the doc describes assignedBy as the teacher uid, not an email', () => {
    const s = writerSentence();
    assert.ok(!/assignedBy: <teacher email>/.test(s), 'the field no longer carries an email');
    assert.match(s, /assignedBy: <teacher uid[^>]*>/);
    assert.match(s, /same value as teacherUid/);
    assert.match(s, /written by older hub builds carry the teacher's email in `assignedBy`; whether to scrub them from exports is an open decision/, 'historical rows are named, not hidden');
});

test('case 2 (premise): the hub writes the uid', () => {
    const at = HUB.indexOf("eventType: 'condition_assigned'");
    assert.notEqual(at, -1);
    const payload = HUB.slice(HUB.lastIndexOf('{', at), HUB.indexOf('})', at) + 1);
    assert.match(payload, /assignedBy: \(window\.currentTeacher && window\.currentTeacher\.uid\) \|\| 'unknown'/);
});
