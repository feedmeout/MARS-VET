/**
 * The offline and student-flow architecture docs listed three goLocal
 * triggers; the code has four.
 *
 * The fix added a fourth arm to the manual-submit race in app.js: a null
 * RESOLUTION of SessionLock.writePendingSubmission (it resolves null, never
 * rejects, when there is no Firestore handle, consent is withdrawn, a
 * required field is missing, or the set() itself fails) now calls
 * goLocal('refused'). 08-pwa-offline.md still said the fallback fires on
 * exactly offline / rejected / timeout, and 01-student-flow.md that the local
 * commit happens only if the write "is not acknowledged ... or rejects" — so
 * a reader would not expect a consent-withdrawn student to reach the local
 * undo strip, which is precisely where they now land.
 *
 * Observed by grepping docs/ for "refused'": nothing at the pre-fix tree,
 * while app.js carries `goLocal('refused')` and session-lock.js the four
 * `return null` sites.
 *
 * Fixed by adding the fourth trigger to both sentences. Deliberately NOT
 * changed: the surrounding line citations (app.js:834 and friends) — the
 * convention is to repoint a wrong number at a name, not to renumber a doc.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 3).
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

const PWA = read('docs/architecture/08-pwa-offline.md');
const FLOW = read('docs/architecture/01-student-flow.md');
const APP = read('ar-app/app.js');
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
