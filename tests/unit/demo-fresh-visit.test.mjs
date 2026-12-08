/**
 * The open demo starts afresh on every new visit, and what a visitor removes
 * stays removed while the visit lasts.
 *
 * The owner's question of 8 Dec 2026: "What happens in the demo if a tester
 * unassigns or deletes a student? Next time someone goes back to the demo,
 * is everything reset?" The demo lives only in the visitor's own browser,
 * under its own storage prefix (js/demo-storage.js), so no other visitor and
 * nothing real is touched. But it was reset only by "Exit" or "Restart the
 * demo": a visitor who closed the tab came back to the students they had
 * removed, and every page load put back whatever was missing, so a removed
 * student came back on the next reload while also standing under Removed.
 *
 *  1. demo.html: a tab that enters the demo for the first time (no demo flag
 *     yet) empties the open demo's keys first, the visitor's language kept;
 *     a tab already in the demo keeps its demo; the walkthrough's and the
 *     camera demo's keys and the real keys are left alone.
 *  2. js/demo-mode.js seedSample seeds the sample once per visit in the
 *     demo's own storage: a removed student and a deleted team stay gone on
 *     the next load, and a fresh namespace gets the whole sample.
 *  3. A tab on the shared storage (no namespace) seeds as before.
 *
 * Fails against the unmodified tree: 1 and 2 (the browser walk is
 * tests/e2e/demo-fresh-visit.spec.mjs).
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

const PAGE = read('ar-app/demo.html');
const DEMO = read('ar-app/js/demo-mode.js');

/** A Storage-shaped map. */
function storage(init = {}) {
    const m = new Map(Object.entries(init));
    return {
        get length() { return m.size; },
        key: (i) => [...m.keys()][i] ?? null,
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => { m.set(k, String(v)); },
        removeItem: (k) => { m.delete(k); },
        dump: () => Object.fromEntries(m),
    };
}

/** demo.html's fresh-visit block, run on fake storages; returns the click listener's effect. */
function enter({ local, session, link = 'a.teacher' }) {
    const start = PAGE.indexOf('// A new visit starts the open demo afresh');
    assert.notEqual(start, -1, 'demo.html carries the fresh-visit block');
    const open = PAGE.indexOf('(function () {', start);
    const end = PAGE.indexOf('})();', open) + '})();'.length;
    const listeners = [];
    const document = { addEventListener: (type, fn, capture) => listeners.push({ type, fn, capture }) };
    const window = {};
    new Function('document', 'window', 'localStorage', 'sessionStorage', PAGE.slice(open, end))(document, window, local, session);
    const click = listeners.find((l) => l.type === 'click');
    assert.ok(click && click.capture === true, 'a capturing click listener, ahead of the links’ own handlers');
    click.fn({ target: { closest: (sel) => (sel.split(',').map((s) => s.trim()).includes(link) ? {} : null) } });
    return local.dump();
}

test('1. a new visit empties the open demo first, the language kept; a visit under way keeps it', () => {
    const before = {
        'demo-open:__fakefs': '{"students":{}}', 'demo-open:marsvet-demo-sample-data': '1',
        'demo-open:marsvet_language': 'el', 'demo-open:demo-seed-version': 'x',
        'demo-walk:__fakefs': '{}', 'demo-cam:marsvet_language': 'el', 'marsvet-classes': '[real]',
    };
    const fresh = enter({ local: storage(before), session: storage() });
    assert.deepEqual(fresh, {
        'demo-open:marsvet_language': 'el',
        'demo-walk:__fakefs': '{}', 'demo-cam:marsvet_language': 'el', 'marsvet-classes': '[real]',
    });
    const student = enter({ local: storage(before), session: storage(), link: 'a.student' });
    assert.equal(student['demo-open:__fakefs'], undefined, 'the student entry starts afresh too');
    const ongoing = enter({ local: storage(before), session: storage({ 'marsvet-demo-mode': '1' }) });
    assert.deepEqual(ongoing, before, 'back on the page during a visit, nothing is emptied');
});

const BOOT_CONSTS = (DEMO.slice(DEMO.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');

function seedBlock() {
    const at = DEMO.indexOf('    function seedSample() {');
    const tryAt = DEMO.indexOf('    try {', at);
    let depth = 0, i = DEMO.indexOf('{', tryAt);
    for (; i < DEMO.length; i++) { if (DEMO[i] === '{') depth++; else if (DEMO[i] === '}') { depth--; if (depth === 0) break; } }
    return DEMO.slice(tryAt, DEMO.indexOf('}', DEMO.indexOf('catch', i)) + 1);
}

/** demo-mode.js seedSample on a fake storage, in the demo's own namespace or the shared one. */
function seed(cells = {}, isolated = true) {
    const localStorage = {
        getItem: (k) => (k in cells ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; },
    };
    const win = { MARSVET_DEMO_STORAGE: { isolated, prefix: 'demo-open:' } };
    new Function('localStorage', 'window', BOOT_CONSTS + '\n' + seedBlock())(localStorage, win);
    return { cells, store: JSON.parse(cells.__fakefs || '{}') };
}

/** The visitor removes Student L and deletes Team Odyssey, as the hub would leave the store. */
function removeSome(cells) {
    const store = JSON.parse(cells.__fakefs);
    delete store.students['demo-student-l'];
    store.deletedStudents = { 'demo-student-l': { uid: 'demo-student-l', deletedBy: 'fake-teacher-uid' } };
    delete store.teams.T003;
    cells.__fakefs = JSON.stringify(store);
    return cells;
}

test('2. in the demo’s own storage the sample is seeded once: what the visitor removed stays removed', () => {
    const first = seed();
    assert.equal(Object.keys(first.store.students).length, 15);
    assert.ok(first.store.teams.T003);
    assert.equal(first.cells['marsvet-demo-sample-data'], '1', 'the visit is marked as seeded');
    const again = seed(removeSome(first.cells));
    assert.equal(again.store.students['demo-student-l'], undefined, 'the removed student is not put back');
    assert.equal(again.store.teams.T003, undefined, 'nor the deleted team');
    assert.equal(Object.keys(again.store.students).length, 14);
    assert.ok(again.store.events.evt_open_hvac_t002_loc0, 'the report to grade stays');
    const fresh = seed();
    assert.equal(Object.keys(fresh.store.students).length, 15, 'a new visit (an emptied namespace) gets the whole sample');
});

test('3. on the shared storage (no namespace) the seed adds what is missing, as before', () => {
    const first = seed({}, false);
    assert.equal(first.cells['marsvet-demo-sample-data'], undefined);
    const again = seed(removeSome(first.cells), false);
    assert.ok(again.store.students['demo-student-l']);
    assert.ok(again.store.teams.T003);
});
