/**
 * The offline and student-flow architecture docs list four goLocal triggers.
 *
 * The manual-submit race in app.js has four arms: offline, rejected, timeout, and
 * a null RESOLUTION of SessionLock.writePendingSubmission (it resolves null, never
 * rejects, when there is no Firestore handle, consent is withdrawn, a required
 * field is missing, or the set() itself fails), which calls goLocal('refused').
 * docs/architecture/08-pwa-offline.md and 01-student-flow.md therefore name all
 * four, so a reader expects a consent-withdrawn student to reach the local undo
 * strip, which is where they land. The cases check app.js carries
 * `goLocal('refused')` and session-lock.js its `return null` sites, against the
 * docs.
 *
 * The surrounding line citations (app.js:834 and friends) are left: the convention
 * is to repoint a wrong number at a name, not to renumber a doc.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PWA = read('docs/architecture/08-pwa-offline.md');
const FLOW = read('docs/architecture/01-student-flow.md');
const APP = appSource();
const LOCK = read('ar-app/js/session-lock.js');

test('case 1: 08-pwa-offline.md names all four goLocal reasons', () => {
    const at = PWA.indexOf('races `SessionLock.writePendingSubmission()`');
    assert.ok(at !== -1, 'the manual-submit sentence moved');
    const para = PWA.slice(at, PWA.indexOf('_localSubmitFallback()', at));
    for (const why of ['offline', 'rejected', 'refused', 'timeout']) {
        assert.ok(para.includes('`goLocal(\'' + why + '\')`'), 'missing goLocal(\'' + why + '\')');
    }
    assert.match(para, /resolves `null`/);
});

test('case 2: 01-student-flow.md says a null (refused) resolution also commits locally', () => {
    const at = FLOW.indexOf('OFFLINE_SUBMIT_TIMEOUT_MS');
    assert.ok(at !== -1);
    const sentence = FLOW.slice(at, FLOW.indexOf('_localSubmitFallback', at));
    assert.match(sentence, /rejects, or resolves\s*\n?`null` \(refused/);
});

test('case 3: the premise — app.js has the refused arm and the writer resolves null four ways', () => {
    assert.match(APP, /if \(docId\) \{ settled = true; \} else \{ goLocal\('refused'\); \}/);
    const at = LOCK.indexOf('async writePendingSubmission(data) {');
    const fn = LOCK.slice(at, LOCK.indexOf('\n    },', at));
    assert.equal((fn.match(/return null;/g) || []).length, 4);
});
