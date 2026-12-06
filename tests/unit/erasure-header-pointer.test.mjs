/**
 * Data-erasure.js no longer carries its own, wrong, copy of the
 * erasure cascade.
 *
 * The client module's header listed six things the processor "fans out
 * deletes across", including "events with sessionId or pseudonym matching"
 * and "sessions/<sessionId>". The processor
 * (scripts/process-deletion-requests.mjs, mirrored by functions/index.js)
 * matches events and sessions by participantId only — grep finds no
 * sessionId anywhere in it — and additionally erases students,
 * diagnosticResults, writingSubmissions, pendingSubmissions and
 * help-requests, and REDACTS teams, paperProgress, roleRotationHistory,
 * teamShares and pendingSubmissions.finalizedBy. The two code lists agree
 * with each other; the client's prose agreed with neither.
 *
 * Fixed by replacing the list with a pointer to the processor's CASCADE /
 * UID_KEYED lists and redactors, naming the redacted collections so a reader
 * knows they exist. NOT changed: the module's behaviour — it files a
 * deletionRequests doc and nothing else.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 3).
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

const CLIENT = read('ar-app/js/data-erasure.js');
const PROCESSOR = read('scripts/process-deletion-requests.mjs');
const HEADER = CLIENT.slice(0, CLIENT.indexOf('*/') + 2);

test('case 1: the header does not describe a sessionId match the processor never does', () => {
    assert.ok(!/sessionId/.test(PROCESSOR), 'the processor now keys on sessionId — re-check this pin');
    assert.ok(!/sessionId/.test(HEADER), 'events/sessions are matched by participantId, not sessionId');
    assert.ok(!/fanning out deletes across/.test(HEADER));
});

test('case 2: the header points at the single source of truth', () => {
    assert.match(HEADER, /scripts\/process-deletion-requests\.mjs/);
    assert.match(HEADER, /functions\/index\.js/);
    assert.match(HEADER, /CASCADE/);
    assert.match(HEADER, /UID_KEYED/);
});

test('case 3: the redacted collections it names are the ones the processor redacts', () => {
    for (const [name, fn] of [
        ['teams', 'redactTeamMembership'],
        ['paperProgress', 'redactPaperProgress'],
        ['roleRotationHistory', 'redactRoleRotation'],
        ['teamShares', 'redactTeamShares'],
        ['pendingSubmissions.finalizedBy', 'redactFinalizedBy'],
    ]) {
        assert.match(PROCESSOR, new RegExp(`async function ${fn}\\(`), `${fn} is gone from the processor`);
        assert.ok(HEADER.includes(name), `the header must name ${name} as redacted`);
    }
});
