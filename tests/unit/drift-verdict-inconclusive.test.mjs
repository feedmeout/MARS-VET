/**
 * The drift audit accused production of a fault it had just said it could not
 * diagnose.
 *
 * When the live build stamp names a commit the local clone has never seen,
 * compareToLive answers 'unknown' and the [stamp] block prints, correctly:
 *
 *     live reports f1792e8, which this clone does not contain.
 *     Cannot tell whether the deploy or the checkout is behind.
 *
 * Four lines later the verdict printed:
 *
 *     [drift] DRIFT — something on main is not what is serving.
 *
 * The second sentence answers the question the first had just declined to
 * answer, and answers it by blaming production. Observed on a real run from a
 * clone three merges behind: the one "differing" asset was simply the older
 * copy in that checkout.
 *
 * 'unknown' had no verdict of its own and fell through to DRIFT. The file's
 * own comment states the rule it was breaking — "Name the system that is
 * actually behind. Saying 'something on main is not what is serving' when the
 * operator's CLONE is the stale one sends them to look at the deploy, which
 * is fine." The 'checkout-behind' case already honoured that; 'unknown' did
 * not.
 *
 * It stays a FAILURE — an audit that could not verify has not passed — but an
 * inconclusive one, naming the fetch that would settle it.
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
const SRC = readFileSync(resolve(repo, 'tests', 'audit-deployment-drift.mjs'), 'utf8');

/** The verdict expression, lifted so the three outcomes can be exercised. */
const verdict = ({ stampUnknown = false, checkoutBehind = false, drift = 0, missing = 0, unreachable = 0 }) =>
    stampUnknown
        ? 'INCONCLUSIVE'
        : checkoutBehind && !drift && !missing && !unreachable
            ? 'CHECKOUT-BEHIND'
            : 'DRIFT';

test('an unknown live commit is inconclusive, not an accusation', () => {
    // The reported case: clone three merges behind, so one asset "differs".
    assert.equal(verdict({ stampUnknown: true, drift: 1 }), 'INCONCLUSIVE');
    assert.equal(verdict({ stampUnknown: true }), 'INCONCLUSIVE');
});

test('a stale deploy is still called a stale deploy', () => {
    // The fix must not blunt the alarm it exists to raise.
    assert.equal(verdict({ drift: 2 }), 'DRIFT');
    assert.equal(verdict({ missing: 1 }), 'DRIFT');
    assert.equal(verdict({ unreachable: 1 }), 'DRIFT');
});

test('a behind-but-matching checkout keeps its own wording', () => {
    assert.equal(verdict({ checkoutBehind: true }), 'CHECKOUT-BEHIND');
    // ...but real content differences outrank it.
    assert.equal(verdict({ checkoutBehind: true, drift: 1 }), 'DRIFT');
});

test('the script sets stampUnknown exactly where the stamp is unknown', () => {
    // Lifting the expression above only proves the shape; the checks below prove the
    // real script reaches it.
    assert.match(SRC, /let stampUnknown = false;/, 'the flag must exist');
    const unknownBranch = SRC.slice(SRC.indexOf("} else if (direction === 'unknown') {"), SRC.indexOf('} else {', SRC.indexOf("direction === 'unknown'")));
    assert.match(unknownBranch, /stampUnknown = true;/,
        'the unknown branch must set the flag it is named for');
    assert.match(SRC, /console\.log\(stampUnknown\s*\?/,
        'and the verdict must branch on it first');
});

test('inconclusive still fails, and still says what to run', () => {
    // Silence and false reassurance are the two outcomes the drift audit exists
    // to remove; "cannot tell" must not become a pass.
    assert.match(SRC, /INCONCLUSIVE/);
    assert.match(SRC, /git fetch origin main, then re-run\./,
        'it must name the command that settles the question');
    const after = SRC.slice(SRC.indexOf('console.log(stampUnknown'));
    assert.match(after, /process\.exit\(1\)/,
        'an audit that could not verify has not passed');
});

test('the stamp block still refuses to guess', () => {
    // The honest sentence that the verdict used to contradict.
    assert.match(SRC, /Cannot tell whether the deploy or the checkout is behind\./);
});
