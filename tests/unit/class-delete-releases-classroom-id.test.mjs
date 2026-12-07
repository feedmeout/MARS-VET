/**
 * A class re-created under a deleted class's name inherited its C##, and
 * with it the deleted class's teams.
 *
 * mcSettingsDeleteClass removed the class record and its pin, but not the
 * device-local name → C## entry in marsvet_pseudonymised_ids. saveClasses
 * stamps a class with no specId from lookupClassroomPseudoId(name), so
 * "Tourism 2B" deleted and created again came back as the same C01, and the
 * Teams tab — which resolves teams by that classId — showed the deleted
 * class's teams and rosters, any research arm on them included. That is the
 * documented recovery route for a T1 near-miss (the PX task map: delete the class
 * and create it again), and in the study it attaches an old cohort to a new
 * class of the same name.
 *
 * FIXED: the delete releases that one mapping entry, mirroring the rename
 * block. Minting is from the monotonic nextClassroomNum, so the re-created
 * class gets a fresh id; the old teams and research rows are left alone.
 *
 * NOT changed: teams, research data, the confirm copy, the live-session end,
 * the pin cleanup, the counter, and every other class's mapping.
 *
 * Mutation: delete the release block and the first test fails. Fails against
 * the unmodified tree: 1 of 2.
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
    assert.notEqual(at, -1, 'missing: ' + sig);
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

/** One hub device: the real PseudonymisedIds and the real delete, on one localStorage. */
function hub() {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const ctx = {
        localStorage,
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(IDS, ctx);
    const Ids = ctx.window.PseudonymisedIds;
    Ids._syncToFirebase = () => {};

    let classes = [{ name: 'Tourism 2B' }, { name: 'Hotel 3A' }];
    let selected = 'Tourism 2B';
    const AppState = { getSelectedClassName: () => selected, setSelectedClass: (v) => { selected = v; } };
    const del = new Function('window', 'AppState', 'localStorage', 'currentSession', 'SESSION_STATES', 'hubT',
        'mvConfirm', 'getClasses', 'saveClasses', 'mcSettingsShowStatus', 'endSessionForDeletedClass',
        'getConditionAssignments', 'saveConditionAssignments', 'mcRenderClassList',
        fn(HUB, 'async function mcSettingsDeleteClass() {') + '\nreturn mcSettingsDeleteClass;');
    const run = del(
        { AppState }, AppState, localStorage, null, { ENDED: 'ended' }, (_k, en) => en,
        async () => true, () => classes.slice(), (c) => { classes = c; }, () => {}, async () => true,
        () => ({}), () => {}, () => {},
    );
    return { Ids, run, classes: () => classes };
}

test('a class re-created after delete gets a fresh classroom id', async () => {
    const h = hub();
    assert.equal(h.Ids.getClassroomPseudoId('Tourism 2B'), 'C01');
    assert.equal(h.Ids.getClassroomPseudoId('Hotel 3A'), 'C02');
    await h.run();
    assert.deepEqual(h.classes().map((c) => c.name), ['Hotel 3A']);
    assert.equal(h.Ids.lookupClassroomPseudoId('Tourism 2B'), null,
        'the deleted name must no longer resolve to its old C##');
    assert.equal(h.Ids.getClassroomPseudoId('Tourism 2B'), 'C03',
        'the re-created class mints a fresh id, never the deleted one');
});

test('the other classes keep their ids', async () => {
    const h = hub();
    h.Ids.getClassroomPseudoId('Tourism 2B');
    h.Ids.getClassroomPseudoId('Hotel 3A');
    await h.run();
    assert.equal(h.Ids.lookupClassroomPseudoId('Hotel 3A'), 'C02');
});
