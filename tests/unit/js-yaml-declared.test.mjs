/**
 * Js-yaml is a declared dev dependency of the unit layer.
 *
 * deploy-gate, erasure-processor-workflow and rules-deploy-ordering all
 * `require('js-yaml')` to parse the workflow files, but tests/package.json
 * never declared it. It resolved only because firebase-tools depends on
 * js-yaml@3 and npm happened to hoist it to tests/node_modules — observed
 * with `npm ls js-yaml` (transitive only) and by parsing the lockfile's root
 * devDependencies. A firebase-tools bump, an `--omit` install or a
 * non-hoisting package manager would have crashed three suites at import.
 * The CI comment ("No deps needed") and docs/architecture/09-testing-ops.md
 * ("no deps beyond Node") both stated the opposite of the truth.
 *
 * Fixed by declaring `js-yaml: ^4.1.0` (yaml.load is the only API used and
 * exists in 4.x), refreshing the lockfile, and correcting both comments.
 *
 * Fails against the unmodified tree: cases 1, 2, 3 and 4 (4 of 4).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PKG = JSON.parse(read('tests/package.json'));
const LOCK = JSON.parse(read('tests/package-lock.json'));
const DEV = PKG.devDependencies || {};

test('case 1: every unit suite that requires js-yaml has it declared', () => {
    const users = readdirSync(here)
        .filter((f) => f.endsWith('.test.mjs'))
        .filter((f) => /require\('js-yaml'\)/.test(readFileSync(resolve(here, f), 'utf8')));
    assert.ok(users.length >= 3, 'the yaml-parsing suites are gone — re-check what this pins');
    assert.ok('js-yaml' in DEV,
        `${users.join(', ')} require js-yaml; it must not ride on firebase-tools' hoisting`);
    assert.match(DEV['js-yaml'], /^\^4\./, 'yaml.load is the 4.x API');
});

test('case 2: the lockfile agrees with package.json', () => {
    const rootDev = (LOCK.packages && LOCK.packages[''] && LOCK.packages[''].devDependencies) || {};
    assert.equal(rootDev['js-yaml'], DEV['js-yaml'],
        'run `npm install --package-lock-only` in tests/ after editing package.json');
    const installed = LOCK.packages && LOCK.packages['node_modules/js-yaml'];
    assert.ok(installed, 'js-yaml must resolve at the top level of tests/node_modules');
    assert.match(installed.version, /^4\./);
});

test('case 3: the CI comment no longer says the unit layer has no deps', () => {
    const wf = read('.github/workflows/tests.yml');
    assert.ok(!/No deps needed/.test(wf), 'npm ci is required: js-yaml');
    assert.match(wf, /js-yaml/);
});

test('case 4: the testing guide no longer says "no deps beyond Node"', () => {
    const doc = read('docs/architecture/09-testing-ops.md');
    assert.ok(!/no deps beyond Node/.test(doc));
});
