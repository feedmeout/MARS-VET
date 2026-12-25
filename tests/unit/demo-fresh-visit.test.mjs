/**
 * The open demo starts afresh on every new visit, and what a visitor removes stays
 * removed while the visit lasts.
 *
 * The demo lives only in the visitor's own browser, under its own storage prefix
 * (js/demo-storage.js), so no other visitor and nothing real is touched. It is
 * reset by "Exit" or "Restart the demo", and also when a new visit begins. A removed
 * student must not come back on the next reload (every page load must not put back
 * whatever was missing) while also standing under Removed.
 *
 *  1. demo.html: a tab that enters the demo for the first time (no demo flag
 *     yet) empties the open demo's keys first, the visitor's language kept;
 *     a tab already in the demo keeps its demo; the walkthrough's and the
 *     camera demo's keys and the real keys are left alone.
 *  2. js/demo-mode.js seedSample seeds the sample once per visit in the
 *     demo's own storage: a removed student and a deleted team stay gone on
 *     the next load, and a fresh namespace gets the whole sample.
 *  3. A tab on the shared storage (no namespace) seeds as before.
 *  4. "Exit" takes the lesson's own records out of the tab: the phase clock, the
 *     analytics session, the Guide's lines already said, the view chosen. Without
 *     that, a second visit in the same tab had none of the Guide's lines, and a
 *     real lesson that opened the same station there went on from the demo's
 *     clock. The chosen language stays, and nothing outside the app's own keys
 *     is touched. (Fails without the sweep in exitDemo, passes with it.)
 *  5. A door opened in a new tab stays in the demo. The browser gives such a tab
 *     no copy of the session storage, so the flag stayed behind: Ctrl+click on
 *     "Enter as a student" opened the study's real consent form, on "Enter as a
 *     teacher" the real hub. Now the door's address is demo.html?enter=<door>.
 *     (Fails without the "?enter=" block of entries.js, passes with it.)
 *  6. The camera demo's flag is not a visit to the open demo. A visitor who
 *     opened the camera demo first, then went back and entered as a student,
 *     stood in the lesson an earlier visitor had left, in that visitor's role.
 *     (Fails without 'camera-demo-only', passes with it.)
 *  7. When the open demo's storage is emptied by "Exit" or by a new visit, a demo
 *     tab still open starts again with it. Its team was gone, so the student app
 *     told the visitor that the teacher had changed the team, and to wait.
 *     (Fails without the RESTART_KEY signal of the two, passes with it.)
 *  8. With the page's storage blocked, no door opens: the demo flag cannot be
 *     kept, so the student door opened the study's real consent form.
 *     (Fails without the check, passes with it.)
 *
 * The browser walk is tests/e2e/demo-fresh-visit.spec.mjs.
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

test('6. after the camera demo alone, the first entry is a new visit; after a lesson it goes on', () => {
    const CAMERA = read('ar-app/js/camera-demo.js');
    const at = CAMERA.indexOf("if (sessionStorage.getItem('marsvet-demo-mode') !== '1')");
    assert.notEqual(at, -1, 'the camera demo marks a tab that starts there');
    const openCamera = (session) => new Function('sessionStorage',
        CAMERA.slice(at, CAMERA.indexOf("sessionStorage.removeItem('marsvet-demo-walkthrough')", at)))(session);
    const left = { 'demo-open:__fakefs': '{"left":"by an earlier visitor"}', 'demo-open:marsvet_language': 'el' };

    const only = storage();
    openCamera(only);
    openCamera(only);   // a second station, or a reload
    assert.deepEqual(enter({ local: storage(left), session: only, link: 'a.student' }), { 'demo-open:marsvet_language': 'el' });
    assert.deepEqual(enter({ local: storage(left), session: only }), left, 'the next entry of the same visit empties nothing');

    const midVisit = storage({ 'marsvet-demo-mode': '1' });
    openCamera(midVisit);
    assert.deepEqual(enter({ local: storage(left), session: midVisit }), left, 'a lesson, the camera demo, then the teacher: one visit');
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

/** js/demo-mode.js exitDemo on a fake tab; returns what the tab keeps. */
function exit(session, local = storage()) {
    const at = DEMO.indexOf('function exitDemo() {');
    assert.notEqual(at, -1, 'demo-mode.js carries the exit');
    let depth = 0, i = DEMO.indexOf('{', at);
    for (; i < DEMO.length; i++) { if (DEMO[i] === '{') depth++; else if (DEMO[i] === '}') { depth--; if (depth === 0) break; } }
    let wiped = 0;
    const window = { location: { href: '' }, MARSVET_DEMO_STORAGE: { wipe: () => { wiped++; for (const k of Object.keys(local.dump())) local.removeItem(k); } } };
    new Function('window', 'sessionStorage', 'isolated', 'localStorage', 'RESTART_KEY', DEMO.slice(at, i + 1) + '\nexitDemo();')(
        window, session, true, local, (/var RESTART_KEY = '([^']+)';/.exec(DEMO) || [])[1]);
    assert.equal(wiped, 1, 'the demo’s own storage is emptied');
    assert.equal(window.location.href, '/demo.html');
    return session.dump();
}

test('4. Exit leaves nothing of the demo’s lesson in the tab; the chosen language stays', () => {
    assert.deepEqual(exit(storage({
        'marsvet-demo-mode': '1', 'marsvet-demo-walkthrough': 'teacher-evaluation',
        'marsvet-entered': '1', 'marsvet-teacher-entered': '1',
        'marsvet-phase-timer': '{"scenarioId":"tourism-x1","locationIndex":0}',
        'marsvet-la-session': '{"sessionId":"sess_1"}',
        'marsvet-guide-shown': '["T001:recorder|tourism-x1|hotspot:review_on_screen"]',
        'marsvet-writing-deadline': '{}', 'marsvet-seat-entry': '{}', 'marsvet-camera-choice': 'on',
        'marsvet-demo-lang': 'el', 'camera-demo-lang': 'el', 'another-site-key': 'x',
    })), { 'marsvet-demo-lang': 'el', 'camera-demo-lang': 'el', 'another-site-key': 'x' });
});

test('7. a demo tab still open is told when the open demo is emptied', () => {
    /** A storage that keeps what was written, in order, as other tabs hear it. */
    const heard = (init) => {
        const s = storage(init), log = [], { setItem, removeItem } = s;
        s.setItem = (k, v) => { log.push(k); setItem(k, v); };
        s.removeItem = (k) => { log.push('-' + k); removeItem(k); };
        return { log, s };
    };
    const left = heard({ __fakefs: '{}' });
    exit(storage({ 'marsvet-demo-mode': '1' }), left.s);
    assert.equal(left.log[0], 'marsvet-demo-restart', 'Exit says so before it empties the demo');
    assert.deepEqual(left.s.dump(), {}, 'and leaves nothing behind');

    const visit = heard({ 'demo-open:__fakefs': '{}', 'demo-open:marsvet_language': 'el', 'marsvet-classes': '[real]' });
    enter({ local: visit.s, session: storage() });
    assert.equal(visit.log[0], 'demo-open:marsvet-demo-restart', 'a new visit too');
    assert.deepEqual(visit.s.dump(), { 'demo-open:marsvet_language': 'el', 'marsvet-classes': '[real]' });
    const same = heard({ 'demo-open:__fakefs': '{}' });
    enter({ local: same.s, session: storage({ 'marsvet-demo-mode': '1' }) });
    assert.deepEqual(same.log, [], 'the visit under way goes on in both tabs');

    // js/demo-mode.js reloads every other open-demo tab on that key.
    assert.match(DEMO, /if \(e\.key !== RESTART_KEY \|\| !e\.newValue\) return;/);
});

test('8. with the storage blocked, a door says so and opens nothing', () => {
    const start = PAGE.indexOf('// A new visit starts the open demo afresh');
    const open = PAGE.indexOf('(function () {', start);
    const block = PAGE.slice(open, PAGE.indexOf('})();', open) + '})();'.length);
    const press = (sessionStorage, localStorage) => {
        const did = [], note = { className: 'note', textContent: '' };
        Object.defineProperty(note, 'scrollIntoView', { value: () => did.push('shown') });
        let click = null;
        const document = { addEventListener: (type, fn) => { click = fn; }, getElementById: () => note };
        new Function('document', 'window', 'localStorage', 'sessionStorage', block)(
            document, { MVDemoT: (key) => 'T:' + key }, localStorage, sessionStorage);
        click({
            target: { closest: () => ({}) },
            preventDefault: () => did.push('preventDefault'), stopImmediatePropagation: () => did.push('stop'),
        });
        return { note, did };
    };
    const blocked = new Proxy({}, { get() { throw new Error('denied'); } });
    for (const [session, local] of [[blocked, storage()], [storage(), blocked]]) {
        const { note, did } = press(session, local);
        assert.deepEqual(did, ['preventDefault', 'stop', 'shown'], 'neither the link nor its own handler goes on');
        assert.deepEqual(note, { className: 'note error', textContent: 'T:blocked' });
    }
    const session = storage();
    const { note, did } = press(session, storage());
    assert.deepEqual([did, note.textContent], [[], ''], 'an ordinary browser goes in as before');
    assert.deepEqual(session.dump(), {}, 'and the check leaves nothing');
    // The words are there in both languages.
    assert.equal((read('ar-app/js/pages/demo/language.js').match(/^\s*blocked: '/gm) || []).length, 2);
});

/** js/pages/demo/entries.js's new-tab block, run on a fake page at the given query. */
function doors(search = '') {
    const start = PAGE.indexOf('// A door opened in a new tab.');
    assert.notEqual(start, -1, 'demo.html carries the new-tab block');
    const open = PAGE.indexOf('(function () {', start);
    const end = PAGE.indexOf('\n})();', open) + '\n})();'.length;
    const listeners = {}, opened = [], addresses = [], clicked = [];
    const link = (name) => ({
        href: name === 'student' ? 'index.html' : 'hub.html',
        classList: { contains: (c) => c === name },
        setAttribute(k, v) { this[k] = v; },
        click() { clicked.push(name); },
        dispatchEvent(e) { fire('click', { ...e, target: this }); },
    });
    const links = { 'a.student': link('student'), 'a.teacher': link('teacher') };
    Object.values(links).forEach((a) => { a.closest = () => a; });
    const location = { search, pathname: '/demo.html', href: '' };
    const fire = (type, e = {}) => {
        const ev = { button: 0, defaultPrevented: false, ...e, preventDefault() { this.defaultPrevented = true; } };
        (listeners[type] || []).forEach((fn) => fn(ev));
        return ev;
    };
    new Function('document', 'window', 'location', 'history', 'MouseEvent', PAGE.slice(open, end))(
        { addEventListener: (t, fn) => (listeners[t] = listeners[t] || []).push(fn), querySelector: (q) => links[q] || null },
        { open: (url) => opened.push(url) }, location,
        { replaceState: (a, b, url) => addresses.push(url) },
        function MouseEvent(type, init) { return init; });
    return { student: links['a.student'], teacher: links['a.teacher'], fire, opened, addresses, clicked, location };
}

test('5. a door opened in a new tab stays in the demo', () => {
    const d = doors();
    // "Open in a new tab" in the link's menu reads the address.
    assert.equal(d.student.href, 'demo.html?enter=student');
    assert.equal(d.teacher.href, 'demo.html?enter=teacher');
    // By script, so the tab gets a copy of the session storage.
    assert.equal(d.fire('click', { target: d.student, ctrlKey: true }).defaultPrevented, true);
    assert.equal(d.fire('auxclick', { target: d.teacher, button: 1 }).defaultPrevented, true);
    assert.deepEqual(d.opened, ['demo.html?enter=student', 'demo.html?enter=teacher']);
    assert.equal(d.location.href, '', 'the page itself stays');
    // The right button opens nothing.
    assert.equal(d.fire('auxclick', { target: d.teacher, button: 2 }).defaultPrevented, false);
    assert.equal(d.opened.length, 2);

    // The new tab goes through the door once, under the plain address.
    for (const name of ['student', 'teacher']) {
        const tab = doors('?enter=' + name);
        assert.deepEqual(tab.clicked, [], 'not before the language script has run');
        tab.fire('DOMContentLoaded');
        assert.deepEqual(tab.clicked, [name]);
        assert.deepEqual(tab.addresses, ['/demo.html']);
    }
    // A plain click still goes straight in; the teacher door's own handler has taken its click.
    const plain = doors();
    plain.fire('click', { target: plain.student });
    assert.equal(plain.location.href, 'index.html');
    assert.equal(plain.opened.length, 0);
    const taken = doors();
    taken.fire('click', { target: taken.teacher, defaultPrevented: true });
    assert.equal(taken.location.href, '');
    // Nothing else opens a door.
    const other = doors('?enter=hub');
    other.fire('DOMContentLoaded');
    assert.deepEqual([other.clicked, other.addresses], [[], []]);
});
