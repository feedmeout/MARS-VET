/**
 * The Reset-sandbox bullet in 02-teacher-flow.md describes the gated teardown.
 *
 * mcV2ResetDefaultClass (a) clears the in-memory timers only when the in-memory session is not a real class's, (b) sweeps
 * 'marsvet-active-session' only when the stored record's className is 'Default Class', and (c) keeps
 * 'marsvet-classes-owner-uid' and 'marsvet-admin' in PRESERVE (pinned by sandbox-reset-keeps-real-session). The
 * Reset-sandbox bullet therefore says so and lists the full preserved set, so a reader relying on the architecture doc
 * knows a real class's session and its timers survive a sandbox reset, and that the ownership marker and admin verdict
 * are kept. The code is not touched; cases 1 and 2 read the doc, and case 3 is the premise, on the source.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const DOC = read('docs/architecture/02-teacher-flow.md');
const HUB = read('ar-app/hub.html');

/** The Reset-sandbox bullet, unwrapped to one line. */
function bullet() {
    const at = DOC.indexOf('- **Sandbox only** — **Reset sandbox**');
    assert.notEqual(at, -1, 'the Reset-sandbox bullet moved');
    const end = DOC.indexOf('\n\n', at);
    return DOC.slice(at, end).replace(/\s+/g, ' ');
}

test('case 1: the bullet names every preserved cross-class store', () => {
    const b = bullet();
    assert.match(b, /`marsvet-classes-owner-uid`/);
    assert.match(b, /`marsvet-admin`/);
    assert.match(b, /`marsvet_teams`, `marsvet_pseudonymised_ids`, `marsvet-condition-assignments`/);
});

test('case 2: the bullet describes the gated teardown, not an unconditional one', () => {
    const b = bullet();
    assert.ok(!/clears in-memory session and timers/.test(b), 'that is what the code no longer does for a real class');
    assert.match(b, /clears the in-memory \*sandbox\* session and its timers/);
    assert.match(b, /a real class's live session, its timers and its `marsvet-active-session` record are left alone/);
    assert.match(b, /swept only when its `className` is `Default Class`/);
});

test('case 3 (premise): the code does what the bullet now says', () => {
    const at = HUB.indexOf('async function mcV2ResetDefaultClass() {');
    assert.notEqual(at, -1);
    const fn = HUB.slice(at, HUB.indexOf('const toRemove = [];', at));
    const preserve = fn.slice(fn.indexOf('const PRESERVE = new Set(['), fn.indexOf(']);', fn.indexOf('const PRESERVE')));
    for (const key of ['marsvet-classes-owner-uid', 'marsvet-admin', 'marsvet_teams',
        'marsvet_pseudonymised_ids', 'marsvet-condition-assignments']) {
        assert.ok(preserve.includes("'" + key + "'"), key + ' is preserved');
    }
    assert.match(fn, /if \(key === 'marsvet-active-session'\) return _storedSessionIsSandbox;/);
    assert.match(fn, /_rec\.className === 'Default Class'/);
    assert.match(fn, /if \(!_memIsRealClass\) \{/, 'timers are cleared only when the slot is not a real class\'s');
});
