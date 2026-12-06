/**
 * The Recorder's commit jitter was 200 ms, not the 0 the table says.
 *
 * _onPendingSubmissionAppeared schedules the commit transaction on every
 * device with a role-based jitter — `{ recorder: 0, narrator: 150,
 * navigator: 300, critic: 450 }` — so the Recorder's device goes first and
 * the others stagger behind it. The lookup was
 *
 *     roleJitter[role] || 200
 *
 * and 0 is falsy, so the Recorder fell into the unknown-role fallback and
 * fired AFTER the Narrator. The ordering the table encodes was never
 * realised: the Narrator's device won the finalize race by default, which
 * is the device whose LA session and analytics attribution are the LEAST
 * certain (an earlier fix's "winner on the landing screen"). Correctness never
 * depended on it — the transaction arbitrates — but the code did not do
 * what its own table says.
 *
 * FIXED with an own-property test: a role in the table gets its entry, 0
 * included; anything else (empty, unknown, an inherited name like
 * 'constructor') gets the 200 ms fallback as before.
 *
 * Fails against the unmodified tree: 2 of 2.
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
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

/** The three lines that compute `jitter`, run against a given currentRole. */
function jitterFor(currentRole) {
    const start = APP.indexOf('const roleJitter = {');
    assert.notEqual(start, -1);
    const end = APP.indexOf('const delay = remainingMs + jitter;', start);
    assert.notEqual(end, -1);
    const src = APP.slice(start, end).replace(/\/\/[^\n]*/g, '');
    // eslint-disable-next-line no-new-func
    return new Function(`${src}\nreturn jitter;`).call({ currentRole });
}

test('the Recorder goes first — its 0 is honoured, not swallowed', () => {
    assert.equal(jitterFor('recorder'), 0);
    assert.equal(jitterFor('Recorder'), 0, 'case-insensitive, as before');
    assert.equal(jitterFor('narrator'), 150);
    assert.equal(jitterFor('navigator'), 300);
    assert.equal(jitterFor('critic'), 450);
});

test('the fallback is reserved for roles the table does not name', () => {
    assert.equal(jitterFor(''), 200);
    assert.equal(jitterFor(null), 200);
    assert.equal(jitterFor('observer'), 200);
    assert.equal(jitterFor('constructor'), 200, 'an inherited property is not a table entry');
    assert.match(APP, /Object\.prototype\.hasOwnProperty\.call\(roleJitter, roleKey\)/);
});
