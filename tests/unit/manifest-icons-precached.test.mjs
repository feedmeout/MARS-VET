/**
 * Two small truths about OPTIONAL_CACHE_FILES.
 *
 * 1. manifest.json declared four icons and the worker precached three of
 *    them: icons/icon-512.svg existed on disk, was declared to the browser,
 *    and was the one manifest icon an offline fetch would 404 on (or, on
 *    Hosting, get the index.html rewrite mask for). Every other manifest icon
 *    was precached, so the gap was an omission, not a policy. It is now listed.
 *
 * 2. The rationale above the list said "The list below is 33 files". The
 *    list was 66 entries when that was written down as stale in two docs, and
 *    is 67 now; the prose two paragraphs on ("26 illustrations AND their 26
 *    sibling *_target.svg files") already contradicted the 33. The number is
 *    corrected, and pinned here against the real list so it cannot drift
 *    silently again — if the list changes, the comment has to.
 *
 * NOT changed: the icons stay best-effort (not in the all-or-nothing shell),
 * for the reason the list gives — a missing icon costs a blank tab, not a
 * broken app.
 *
 * Fails against the unmodified tree: 2 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SW = read('ar-app/sw.js');
const MANIFEST = JSON.parse(read('ar-app/manifest.json'));

/** Same extraction as service-worker-cache.test.mjs: comments dropped first. */
function listOf(name) {
    const at = SW.indexOf(`const ${name} = [`);
    assert.notEqual(at, -1, `${name} must exist`);
    const end = SW.indexOf('];', at);
    const body = SW.slice(at, end)
        .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((s) => s.startsWith('/'));
}

test('every icon the manifest declares is precached', () => {
    const optional = listOf('OPTIONAL_CACHE_FILES');
    assert.ok(MANIFEST.icons.length >= 4, 'the manifest still declares its icon set');
    const missing = MANIFEST.icons
        .map((i) => '/' + i.src.replace(/^\/+/, ''))
        .filter((p) => !optional.includes(p));
    assert.deepEqual(missing, [], 'declared to the browser but never cached');
    for (const i of MANIFEST.icons) {
        assert.ok(existsSync(resolve(repo, 'ar-app', i.src)), `${i.src} must exist on disk`);
    }
});

test('the icons stay out of the all-or-nothing shell', () => {
    const core = listOf('CACHE_FILES');
    assert.ok(!core.some((f) => f.startsWith('/icons/')),
        'an icon must not be able to fail the install');
});

test('the rationale states the real size of the best-effort list', () => {
    const at = SW.indexOf('const OPTIONAL_CACHE_FILES = [');
    const rationale = SW.slice(Math.max(0, at - 2500), at);
    const m = /The list\s*\n?\/\/ below is (\d+) files/.exec(rationale)
        || /list below is (\d+) files/.exec(rationale);
    assert.ok(m, 'the artwork-cache rationale must still state the count');
    assert.equal(Number(m[1]), listOf('OPTIONAL_CACHE_FILES').length,
        'the stated count must match the list it introduces');
});
