/**
 * The student-flow storage inventory listed a localStorage key no
 * device ever holds.
 *
 * docs/architecture/01-student-flow.md, "localStorage (per device/browser)",
 * put `marsvet-specialization` in the Team & class row beside the live keys.
 * The fix removed app.js's only read of it (a _courseComplete fallback that could
 * never recover anything) and pinned that nothing under ar-app/ writes it —
 * the subject is persisted inside the `marsvet-team` blob and restored from
 * there at init. The table is what the wipe/erasure sweeps are cross-checked
 * against, so a maintainer reading it would have added a reader or an
 * erasure entry for a key that does not exist.
 *
 * Fixed by taking the key out of the row and saying, in the same row, where
 * the subject actually lives and that nothing writes the phantom key.
 *
 * Deliberately NOT changed: student-progress.html's dead read of the key,
 * which the fix already noted for a follow-up outside 01-student-flow.md.
 *
 * Fails against the unmodified tree: 2 of 3 (cases 1 and 2).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const DOC = readFileSync(resolve(repo, 'docs/architecture/01-student-flow.md'), 'utf8');

/** The Team & class row of the localStorage table, and the keys it lists. */
function teamRow() {
    const at = DOC.indexOf('### localStorage (per device/browser)');
    assert.notEqual(at, -1, 'the localStorage section must still exist');
    const section = DOC.slice(at, DOC.indexOf('### Firestore', at));
    const row = section.split('\n').find((l) => l.startsWith('| Team & class |'));
    assert.ok(row, 'the Team & class row must still exist');
    // Keys are the backticked names before any parenthesised note.
    const list = row.slice('| Team & class |'.length).split('(')[0];
    const keys = [...list.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    return { row, keys };
}

/** Every .js/.html under ar-app/, as the pin walks them. */
function sources() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(js|html)$/.test(name)) out.push(p);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('case 1: the Team & class row no longer lists marsvet-specialization as a key', () => {
    const { keys } = teamRow();
    assert.ok(!keys.includes('marsvet-specialization'), 'phantom key still inventoried: ' + keys.join(', '));
    assert.ok(keys.length >= 6, 'the live keys are still listed');
});

test('case 2: the row says where the subject lives and that nothing writes the key', () => {
    const { row } = teamRow();
    assert.match(row, /`marsvet-team` blob/, 'the subject is inside the team blob');
    assert.match(row, /nothing writes a `marsvet-specialization` key/);
});

test('case 3: the row\'s claim holds — nothing under ar-app/ writes the phantom key', () => {
    const all = sources().map((p) => readFileSync(p, 'utf8')).join('\n');
    assert.doesNotMatch(all, /setItem\(\s*['"]marsvet-specialization['"]/);
});
