/**
 * The automated e2e suite drives the real pages against the real Firebase
 * project, so its probe sessions land in the production database under
 * reserved names ('E2E Gate Team', 'e2e-team', className 'E2E Class').
 * FirebaseService._visibleDocs — the choke point every teacher-facing read
 * goes through — must drop them, or they surface as teams on the grades
 * table, dashboards and research exports.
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
const SRC = readFileSync(resolve(repo, 'ar-app/analytics/firebase-service.js'), 'utf8');

function liftIsE2eProbe() {
    const at = SRC.indexOf('static _isE2eProbe(v) {');
    assert.notEqual(at, -1, '_isE2eProbe must exist');
    const end = SRC.indexOf('\n    }', at);
    const body = SRC.slice(at + 'static _isE2eProbe(v) {'.length, end);
    // eslint-disable-next-line no-new-func
    return new Function('v', body);
}

test('probe data is recognised by every reserved name', () => {
    const isProbe = liftIsE2eProbe();
    assert.equal(isProbe({ teamName: 'E2E Gate Team' }), true);
    assert.equal(isProbe({ teamName: 'e2e-team' }), true);
    assert.equal(isProbe({ className: 'E2E Class' }), true);
});

test('real class data is never mistaken for probe data', () => {
    const isProbe = liftIsE2eProbe();
    assert.equal(isProbe({ teamName: 'Team Alpha', className: 'B2 English' }), false);
    assert.equal(isProbe({ teamName: 'MARS-1234' }), false);
    // Names merely containing the letters must not match — only the
    // reserved prefix/literal forms do.
    assert.equal(isProbe({ teamName: 'THE2EAGLES' }), false);
    assert.equal(isProbe({}), false);
    assert.equal(isProbe(null), false);
});

test('_visibleDocs applies the probe filter after the erasure filter', () => {
    assert.match(SRC, /filter\.keep\(docs\)\s*\n?\s*\.filter\(\(d\) => !FirebaseService\._isE2eProbe\(d\.data && d\.data\(\)\)\)/,
        'the probe filter must sit on the kept docs inside _visibleDocs');
});

test('the e2e specs still use only reserved names for persisted teams', () => {
    // If a spec ever mints a team the filter does not recognise, it will
    // reappear on teacher surfaces. The reserved forms are pinned here.
    const flows = readFileSync(resolve(repo, 'tests/e2e/functional-flows.spec.mjs'), 'utf8');
    assert.match(flows, /teamName: 'E2E Gate Team'/);
});
