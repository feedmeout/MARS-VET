/**
 * The comments on obsStore() describe the one-store rule the code has.
 *
 * obsStore() returns localStorage for everyone and explains why: sessionStorage is
 * per-tab, so the teacher's "Reset sandbox" and the consent delete-my-data wipe
 * could not reach it. A guest's clean slate comes from the resetForGuest wipe in
 * loadLocation and the guest removeItem in Findings.setScene. The comment above
 * obsStore() in ar-hotspots.js and the one above Findings.obsStore() in
 * scene-viewer.html therefore state the one-store rule and where the guest wipe
 * happens, and do not describe a sessionStorage guest backend.
 * docs/architecture/05-ar-runtime.md says the same. A maintainer reasoning about
 * shared-device privacy reads these comments first.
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

const HOTSPOTS = read('ar-app/js/ar-hotspots.js');
const VIEWER = read('ar-app/scene-viewer.html');
const DOC = read('docs/architecture/05-ar-runtime.md');

/** The real obsStore(), lifted (comments only, no regex literals). */
function obsStore(global) {
    const at = HOTSPOTS.indexOf('function obsStore() {');
    assert.notEqual(at, -1);
    let depth = 0, i = HOTSPOTS.indexOf('{', at);
    for (; i < HOTSPOTS.length; i++) {
        if (HOTSPOTS[i] === '{') depth++;
        else if (HOTSPOTS[i] === '}') { depth--; if (depth === 0) break; }
    }
    return new Function('global', HOTSPOTS.slice(at, i + 1) + '\nreturn obsStore;')(global);
}

test('case 1: obsStore() is localStorage for a guest too (the behaviour the comments must describe)', () => {
    const global = { localStorage: 'LOCAL', sessionStorage: 'SESSION' };
    assert.equal(obsStore(global)(), 'LOCAL');
    // and it does not consult identity at all
    assert.ok(!/isGuestIdentity/.test(HOTSPOTS.slice(HOTSPOTS.indexOf('function obsStore() {'),
        HOTSPOTS.indexOf('function tappedStorageKey'))));
});

test('case 2: the ar-hotspots persistence comment no longer promises a sessionStorage guest store', () => {
    const start = HOTSPOTS.indexOf('// Observation/findings persistence backend');
    const end = HOTSPOTS.indexOf('function isGuestIdentity()');
    assert.ok(start !== -1 && end > start, 'the comment block above isGuestIdentity');
    const block = HOTSPOTS.slice(start, end);
    assert.ok(!/→ sessionStorage/.test(block), 'guest → sessionStorage is not what obsStore does');
    assert.match(block, /ONE localStorage store/);
    assert.match(block, /resetForGuest/);
});

test('case 3: the Findings.obsStore comment in scene-viewer matches the delegate', () => {
    const start = VIEWER.indexOf('// Same persistence backend as the tap marks');
    const end = VIEWER.indexOf('function obsStore()', start);
    assert.ok(start !== -1 && end > start);
    const block = VIEWER.slice(start, end);
    assert.ok(!/sessionStorage/.test(block), 'no ephemeral guest store exists');
    assert.match(block, /one durable localStorage store for everyone/);
    // and it still delegates, so the two layers cannot disagree
    assert.match(VIEWER.slice(end, end + 300), /window\.ARHotspots\.obsStore\(\)/);
});

test('case 4: the architecture doc already had it right (comments now agree with it)', () => {
    assert.match(DOC, /chosen deliberately over `sessionStorage`/);
    assert.match(DOC, /resetForGuest/);
});
