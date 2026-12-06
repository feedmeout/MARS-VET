/**
 * The copy linter scans files that exist, and the audit scripts on disk are
 * the ones the test package runs.
 *
 * tests/audit-copy.mjs polices user-facing copy in two passes: the `en:`
 * values of the i18n catalogues it lists in I18N_FILES, and the HTML text and
 * DOM-sink strings of the pages and scripts in SURFACE_FILES. Both lists are
 * data the linter reads at start-up, so an entry pointing at a renamed file
 * would silently shrink the scan. Case 1 reads the two lists out of the
 * script and checks every entry exists under ar-app, and that each catalogue
 * really carries `en:` values for the pass to read. Case 2 checks
 * tests/package.json against tests/: every audit-*.mjs a script runs exists,
 * and every audit-*.mjs on disk is wired to a script, so no guard can be
 * credited that is not runnable and none can sit unrun.
 *
 * Fails against the unmodified tree: 2 of 2 — case 1 with an I18N_FILES
 * entry renamed, case 2 with an audit script added to tests/ and left out of
 * package.json.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readFileSync(resolve(repo, 'tests/audit-copy.mjs'), 'utf8');

/** The entries of a top-level string array in the linter. */
function list(name) {
    const at = SRC.indexOf(`const ${name} = [`);
    assert.notEqual(at, -1, `${name} moved`);
    return [...SRC.slice(at, SRC.indexOf('];', at)).matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

test('case 1: every file the linter scans exists, and the catalogues carry en: values', () => {
    const i18n = list('I18N_FILES');
    const surfaces = list('SURFACE_FILES');
    assert.ok(i18n.length >= 2 && surfaces.length >= 5, 'the linter must still scan the catalogues and the pages');
    for (const rel of [...i18n, ...surfaces]) {
        assert.ok(existsSync(resolve(repo, 'ar-app', rel)), `audit-copy scans ar-app/${rel}, which does not exist`);
    }
    for (const rel of i18n) {
        assert.match(readFileSync(resolve(repo, 'ar-app', rel), 'utf8'), /\ben:\s*['"]/,
            `${rel} carries no en: values for the pass to read`);
    }
});

test('case 2: the audit scripts on disk and the ones package.json runs are the same set', () => {
    const scripts = JSON.parse(readFileSync(resolve(repo, 'tests/package.json'), 'utf8')).scripts || {};
    const wired = new Set();
    for (const cmd of Object.values(scripts)) {
        for (const m of String(cmd).matchAll(/\b(audit-[a-z0-9-]+\.mjs)\b/g)) wired.add(m[1]);
    }
    const onDisk = readdirSync(resolve(repo, 'tests')).filter((f) => /^audit-[a-z0-9-]+\.mjs$/.test(f));
    assert.ok(onDisk.includes('audit-copy.mjs'), 'the copy linter itself must be on disk');
    assert.deepEqual([...wired].sort(), onDisk.sort(),
        'an audit script is wired but missing, or on disk but never run');
    for (const name of wired) {
        assert.ok(existsSync(resolve(repo, 'tests', name)), `package.json runs ${name} but it does not exist`);
    }
});
