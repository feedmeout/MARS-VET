/**
 * HUB-3: a class created on a different browser took the research id of
 * one of the teacher's existing classes.
 *
 * Reproduced in two Chromium profiles of one PX slot against the emulators:
 * browser A created Alpha (C01); browser B hydrated the list from
 * teacherClasses and created Beta, which was stamped C01 too ("Research ID:
 * C01"), and Beta's Teams tab listed Alpha's teams and rosters.
 *
 * saveClasses stamps a class with no specId from the device's name → C##
 * map, falling back to PseudonymisedIds.getClassroomPseudoId, whose counter
 * starts at 1 on every browser and never looked at the ids the hydrated list
 * already carries. It now moves the counter past them first; ids above the
 * device range (the PX Demo class's C90) are ignored, so the pilot's first
 * class is still C01.
 *
 * Fails against the unmodified tree: 1 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');
const IDS = readFileSync(resolve(repo, 'ar-app/js/pseudonymised-ids.js'), 'utf8');

/** A function, brace-matched from its signature, strings and comments aware. */
function fn(src, sig) {
    const at = src.indexOf(sig);
    if (at === -1) return null;
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1);
}

/** One fresh browser of the teacher: the real PseudonymisedIds and the real saveClasses. */
function browser() {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const ctx = { localStorage, console: { log() {}, warn() {}, error() {} }, setTimeout: () => 0, clearTimeout() {}, module: undefined };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(IDS, ctx);
    const Ids = ctx.window.PseudonymisedIds;
    Ids._syncToFirebase = () => {};
    const save = fn(HUB, 'function saveClasses(classes) {');
    assert.ok(save, 'saveClasses must still exist');
    const helper = fn(HUB, 'function mcBumpClassIds(classes) {') || '';
    // eslint-disable-next-line no-new-func
    const saveClasses = new Function('window', 'localStorage', 'db', 'PseudonymisedIds', 'mcSanitiseClassSettings', 'console',
        save + '\n' + helper + '\nreturn saveClasses;')(
        { currentTeacher: { uid: 'px01' } }, localStorage, null, Ids, (c) => c, ctx.console);
    return { Ids, saveClasses, stored: () => JSON.parse(localStorage.getItem('marsvet-classes') || '[]') };
}

const DEMO = { name: 'Demo class (Tourism)', week: 4, track: 'tourism', specId: 'C90', ownerUid: 'px01' };

test('a class created on a second browser gets an id the list does not already carry', () => {
    const b = browser();   // fresh device map; the list came from teacherClasses
    b.saveClasses([DEMO, { name: 'Alpha', week: 1, track: 'tourism', specId: 'C01', ownerUid: 'px01' }, { name: 'Beta', week: 1, track: 'tourism' }]);
    const beta = b.stored().find((c) => c.name === 'Beta');
    assert.equal(beta.specId, 'C02', 'Beta took Alpha\'s research id');
    assert.equal(b.stored().find((c) => c.name === 'Alpha').specId, 'C01', 'an existing id is never changed');
});

test('the PX Demo class (C90) does not push the counter past the device range', () => {
    const b = browser();
    b.saveClasses([DEMO, { name: 'Tourism 2B', week: 1, track: 'tourism' }]);
    assert.equal(b.stored().find((c) => c.name === 'Tourism 2B').specId, 'C01',
        'the participant\'s first class must still be C01');
    assert.equal(b.stored().find((c) => c.name === 'Demo class (Tourism)').specId, 'C90');
});

test('on the browser that minted the ids, nothing changes', () => {
    const b = browser();
    b.saveClasses([{ name: 'Alpha', week: 1, track: 'tourism' }]);
    b.saveClasses([...b.stored(), { name: 'Beta', week: 1, track: 'tourism' }]);
    assert.deepEqual(b.stored().map((c) => c.specId), ['C01', 'C02']);
    assert.equal(b.Ids.lookupClassroomPseudoId('Beta'), 'C02');
});
