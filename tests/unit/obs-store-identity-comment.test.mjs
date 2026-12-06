/**
 * The ar-hotspots persistence comment still said the identity check
 * was "shared by the storage backend + the guest reset".
 *
 * The fix rewrote the paragraph above isGuestIdentity() to state the one-store
 * rule: obsStore() is localStorage for everyone and never consults identity
 * (obs-store-comments case 1 pins exactly that). The very next line of
 * the same block was left as it was and still named the storage backend as a
 * consumer of the identity check — the residual half of the defect the earlier sweep set
 * out to fix, in the block a maintainer reasoning about shared-device privacy
 * reads first.
 *
 * What the code does: isGuestIdentity() is read by the resetForGuest wipe in
 * loadLocation and exported as ARHotspots.isGuest, which Findings.setScene in
 * scene-viewer.html uses for its own per-entry wipe. obsStore() returns
 * global.localStorage unconditionally (case 1 below re-executes it).
 *
 * Fixed: the sentence now names those two consumers and says outright that
 * obsStore() does not read it. No code changed.
 *
 * Fails against the unmodified tree: cases 2 and 3 (2 of 3).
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

/** The comment block between the persistence paragraph and isGuestIdentity(). */
function identityBlock() {
    const start = HOTSPOTS.indexOf('// Observation/findings persistence backend');
    const end = HOTSPOTS.indexOf('function isGuestIdentity()');
    assert.ok(start !== -1 && end > start, 'the comment block above isGuestIdentity');
    return HOTSPOTS.slice(start, end).replace(/\n\s*\/\/\s?/g, ' ');
}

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

test('case 1: the premise — obsStore() does not read identity; two callers do', () => {
    const global = { localStorage: 'LOCAL', sessionStorage: 'SESSION' };
    assert.equal(obsStore(global)(), 'LOCAL', 'one store for everyone');
    const body = HOTSPOTS.slice(HOTSPOTS.indexOf('function obsStore() {'),
        HOTSPOTS.indexOf('function tappedStorageKey'));
    assert.ok(!/isGuestIdentity/.test(body), 'the storage backend never consults identity');
    // The two real consumers.
    assert.match(HOTSPOTS, /opts\.resetForGuest && isGuestIdentity\(\)/, 'the guest reset in loadLocation');
    assert.match(HOTSPOTS, /isGuest: isGuestIdentity,/, 'exported as ARHotspots.isGuest');
    assert.match(VIEWER, /window\.ARHotspots\.isGuest === 'function' && window\.ARHotspots\.isGuest\(\)/,
        'Findings.setScene consumes the export');
});

test('case 2: the block no longer says the storage backend shares the identity check', () => {
    const block = identityBlock();
    assert.ok(!/shared by the storage backend/.test(block),
        'obsStore() does not consult identity, so the comment must not say it does');
});

test('case 3: the block names the consumers the code actually has', () => {
    const block = identityBlock();
    assert.match(block, /resetForGuest/, 'the guest reset in loadLocation');
    assert.match(block, /ARHotspots\.isGuest/, 'the export');
    assert.match(block, /Findings\.setScene/, 'and who consumes it');
    assert.match(block, /obsStore\(\) itself never reads it/, 'and says outright what obsStore does not do');
});
