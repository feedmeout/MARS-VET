/**
 * The /aggregates rules comment describes a writer that exists.
 *
 * The block said the collection is "written only by the teacher hub's
 * realtime-aggregator (loaded only in hub.html)". Nothing in ar-app/ writes
 * aggregates/realtime, so the comment now says the collection is dormant
 * and who would read it. The rule (read signed-in, write teacher) is
 * unchanged: the reader still exists, and the write gate is what stops a
 * student forging stats if a writer is ever added.
 *
 * Fails against the unmodified tree: case 1 (1 of 2).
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
const RULES = read('firestore.rules');

function aggregatesComment() {
    const at = RULES.indexOf('match /aggregates/{docId} {');
    assert.notEqual(at, -1, 'the /aggregates block is gone');
    const lines = RULES.slice(0, at).split('\n');
    const out = [];
    for (let i = lines.length - 2; i >= 0 && /^\s*\/\//.test(lines[i]); i--) out.unshift(lines[i]);
    return out.join('\n');
}

test('case 1: the comment says the collection is dormant, not "loaded only in hub.html"', () => {
    const c = aggregatesComment();
    assert.ok(!/loaded only in hub\.html/.test(c), 'hub.html does not load the aggregator');
    assert.match(c, /Dormant/);
    assert.match(c, /loaded by no page under ar-app\//);
    assert.match(c, /data-export\.js/);
});

test('case 2: the write gate stays teacher-only', () => {
    const at = RULES.indexOf('match /aggregates/{docId} {');
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(block, /allow write: if isTeacher\(\);/);
    assert.match(block, /allow read: if request\.auth != null;/);
});
