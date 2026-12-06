/**
 * Two comments described a sessionStorage guest backend the code
 * deliberately does not have.
 *
 * ar-hotspots.js, above obsStore(): "guest / not-yet-identified →
 * sessionStorage: progress lives only for the current browser session".
 * scene-viewer.html, above Findings.obsStore(): "ephemeral sessionStorage
 * for a guest — so a guest's report draft never carries over between
 * sessions".
 *
 * obsStore() itself, a dozen lines below the first comment, returns
 * localStorage for everyone and explains why: sessionStorage is per-tab, so
 * the teacher's "Reset sandbox" and the consent delete-my-data wipe could not
 * reach it. A guest's clean slate comes from the resetForGuest wipe in
 * loadLocation and the guest removeItem in Findings.setScene instead.
 * docs/architecture/05-ar-runtime.md already said so; the two code comments
 * were the outliers — and the ones a maintainer reasoning about shared-device
 * privacy would read first.
 *
 * Fixed: both comments now state the one-store rule and where the guest
 * wipe actually happens. No code changed.
 *
 * Fails against the unmodified tree: cases 2 and 3 (2 of 4).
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
