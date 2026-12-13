/**
 * docs/DATA_MODEL.md documents condition_assigned.assignedBy as the teacher uid.
 *
 * The hub's `condition_assigned` events write `currentTeacher.uid` (pinned by
 * condition-assigned-no-email), so the `events` section of docs/DATA_MODEL.md says
 * the field is the teacher uid (the same value as teacherUid), not `<teacher
 * email>`. A researcher reading the doc should not expect an email, and an auditor
 * checking exports for PII should not be told the field is an email when it is not.
 * The doc notes that events written before the change still carry the email, so
 * scrubbing historical rows is a separate decision.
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
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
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
