/**
 * The collab-realtime doc's "Status panels" bullet cited source lines
 * that its own commit had shifted.
 *
 * docs/architecture/04-collab-realtime.md pointed at
 * `createTimelineAssemblyPanel` (line 597), `updateStoryCompleteness`
 * (line 711) and `createHealthIndicator` (line 779) in
 * ar-app/js/collaboration-ui.js. Those were exact until the fix inserted a
 * doc comment above createCollabStatusPanel and an escape helper inside
 * createTimelineAssemblyPanel, moving the three members to 604/722/790 — the
 * very bullet the commit rewrote now sent a reader 7-11 lines early.
 *
 * Fixed by dropping the literal line numbers from that bullet, the way the
 * same commit already did for createCollabStatusPanel: every insertion above
 * them re-stales a number, while the member names stay greppable.
 *
 * Deliberately NOT changed: the other line citations in the doc (recordTurn,
 * _bindRashomonEventListeners, the #role-actions insertion), which were
 * already stale before the fix and are outside the bullet — renumbering every
 * citation is not part of the fix.
 *
 * Fails against the unmodified tree: 1 of 2 (case 1).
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
const DOC = readFileSync(resolve(repo, 'docs/architecture/04-collab-realtime.md'), 'utf8');
const UI = readFileSync(resolve(repo, 'ar-app/js/collaboration-ui.js'), 'utf8');
const UI_LINES = UI.split('\n');

/** The "Status panels" bullet, up to the next bullet. */
function statusBullet() {
    const at = DOC.indexOf('- **Status panels**:');
    assert.notEqual(at, -1, 'the Status panels bullet must still exist');
    const next = DOC.indexOf('\n- **', at + 1);
    return DOC.slice(at, next === -1 ? DOC.length : next);
}

const MEMBERS = ['createTimelineAssemblyPanel', 'updateStoryCompleteness', 'createHealthIndicator'];

test('case 1: every line the bullet cites for a member is where that member is', () => {
    const bullet = statusBullet();
    for (const name of MEMBERS) {
        assert.ok(bullet.includes('`' + name + '('), 'the bullet still names ' + name);
        const cited = bullet.match(new RegExp('`' + name + '\\([^`]*\\)`\\s*\\(line (\\d+)'));
        if (!cited) continue;   // no number cited — nothing to go stale
        const n = parseInt(cited[1], 10);
        assert.ok(new RegExp('^\\s*' + name + '\\(').test(UI_LINES[n - 1] || ''),
            `${name} is cited at line ${n}, which reads: ${(UI_LINES[n - 1] || '').trim()}`);
    }
});

test('case 2: the three members still exist in collaboration-ui.js', () => {
    for (const name of MEMBERS) {
        assert.match(UI, new RegExp('^    ' + name + '\\(', 'm'), name + ' must still be a method');
    }
});
