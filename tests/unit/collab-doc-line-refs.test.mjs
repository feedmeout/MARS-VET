/**
 * The collab-realtime doc's "Status panels" bullet cites no source line numbers.
 *
 * docs/architecture/04-collab-realtime.md names `createTimelineAssemblyPanel`,
 * `updateStoryCompleteness` and `createHealthIndicator` in
 * ar-app/js/collaboration-ui.js by member name only: every insertion above them
 * would re-stale a literal line number, while the member names stay greppable.
 * (Other line citations in the doc, such as recordTurn, _bindRashomonEventListeners
 * and the #role-actions insertion, are outside this bullet and not pinned here.)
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
