/**
 * Data-erasure.js points at the erasure cascade and carries no copy of it.
 *
 * The processor (scripts/process-deletion-requests.mjs) matches events and
 * sessions by participantId only, additionally erases students, diagnosticResults,
 * writingSubmissions, pendingSubmissions and help-requests, and REDACTS teams,
 * paperProgress, roleRotationHistory, teamShares and
 * pendingSubmissions.finalizedBy. The client module's header therefore points to
 * the processor's CASCADE / UID_KEYED lists and redactors, naming the redacted
 * collections so a reader knows they exist, in place of a list of its own that
 * could disagree with the code. The module's behaviour is to file a
 * deletionRequests doc and nothing else.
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
    // It follows a team report to its session (keepTeamReport), and asks before a cancel whether a
    // team's session is still used (releaseHeldReports). It finds no row to erase by one.
    assert.ok(!/(keyField:|where\() ?'sessionId'/.test(PROCESSOR), 'the processor now keys on sessionId — re-check this pin');
    assert.ok(!/sessionId/.test(HEADER), 'events/sessions are matched by participantId, not sessionId');
    assert.ok(!/fanning out deletes across/.test(HEADER));
});

test('case 2: the header points at the single source of truth', () => {
    assert.match(HEADER, /scripts\/process-deletion-requests\.mjs/);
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
