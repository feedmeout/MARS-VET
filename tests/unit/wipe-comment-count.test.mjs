/**
 * The note in wipe-firestore.mjs no longer misstates the blast
 * radius.
 *
 * selectCollections explains that an empty `--only=` used to fall through
 * "to the full 34-collection wipe". WIPE_COLLECTIONS has grown since (one
 * batch alone added nine) and holds 43 — observed by importing the module and
 * calling selectCollections with no --only and no preset. A stale number in
 * the one comment that exists to warn about "clear one collection" becoming
 * "clear the study".
 *
 * Fixed by dropping the literal count ("the full WIPE_COLLECTIONS wipe") so
 * it cannot go stale again; the test tolerates a number only when it is
 * the real one.
 *
 * NOT changed: the refusal itself, or any selection semantics
 * (wipe-preset.test.mjs).
 *
 * Fails against the unmodified tree: case 1 (1 of 2).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SCRIPT = resolve(repo, 'scripts/wipe-firestore.mjs');
const SRC = readFileSync(SCRIPT, 'utf8');
const { selectCollections } = await import(pathToFileURL(SCRIPT).href);

function r17Note() {
    const at = SRC.indexOf('An EMPTY --only= used to be falsy');
    assert.notEqual(at, -1, 'the wipe note is gone');
    return SRC.slice(at, SRC.indexOf('const name = String(args.only)', at));
}

test('case 1: any collection count the wipe note cites is the real one', () => {
    const real = selectCollections({ only: null, preset: null, includeSecure: false }).collections.length;
    const cited = [...r17Note().matchAll(/full (\d+)-collection wipe/g)].map((m) => Number(m[1]));
    for (const c of cited) {
        assert.equal(c, real, `the note says ${c} collections; a full wipe clears ${real}`);
    }
});

test('case 2: an empty --only= is still refused rather than widened', () => {
    assert.match(r17Note(), /full WIPE_COLLECTIONS wipe|full \d+-collection wipe/);
    assert.match(SRC, /--only= requires a collection name; refusing to fall back to a full wipe\./);
});
