/**
 * A reviewer reaches everything in the open demo, without an account.
 *
 * The manuscript: "Each expert completed an independent walkthrough—covering
 * both specialisations, the teacher hub, and the analytics dashboard". The
 * open demo (demo.html) gives the student side of both specialisations and
 * the hub; what it lacked:
 *
 *   - the live dashboard. The open demo's sample class has one empty team and
 *     no session, so the hub offered no "Open live dashboard", and the button
 *     that the walkthrough's class does offer opened its tab with
 *     window.open(..., 'noopener'): a tab opened that way starts without the
 *     opener's session storage, so it ran as the real platform and sent the
 *     visitor to the sign-in page;
 *   - the analytics dashboard's sample data on any way in but the hub's
 *     iframe: the dashboard seeded it only for ?demo on its own address.
 *
 * After:
 *   - "Enter as a teacher" puts the walkthrough's class at work (its own
 *     simulator, js/demo-walkthrough.js, not a new one: seedOpen) beside the
 *     open demo's sample class, in the open demo's namespace, before the hub
 *     loads; demo-mode.js then runs the class on the hub and the live
 *     dashboard, with no guide;
 *   - in a demonstration tab, a page of the platform a script opens is a
 *     demonstration tab too (window.open keeps session storage);
 *   - the analytics dashboard seeds its sample data in any demonstration tab.
 *
 * Nothing reaches the real project: the class is written only where the demo
 * has a namespace of its own, and every page runs on the demo's stand-in
 * (tests/unit/demo-storage-isolation.test.mjs and demo-wiring.test.mjs pin
 * the chain).
 *
 * Fails against the unmodified tree: 7 of 7.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const DEMO = read('ar-app/js/demo-mode.js');
// The open demo's sample class, and the boot IIFE's simple constants the
// lifted seed block may use (DEMO_TEACHER_UID, DEMO_CLASS_NAME).
const BOOT_CONSTS = (DEMO.slice(DEMO.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');
const DEMO_CLASS = (BOOT_CONSTS.match(/var DEMO_CLASS_NAME = '([^']*)';/) || [])[1];
const WALK = read('ar-app/js/demo-walkthrough.js');
const DEMO_HTML = read('ar-app/demo.html');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const plain = (x) => JSON.parse(JSON.stringify(x));
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');

const MIN = 60000;
const T0 = Date.parse('2026-10-30T09:00:00.000Z');

function loadWalkthrough() {
    const sandbox = { console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(WALK, sandbox);
    return sandbox.MarsvetWalkthrough;
}
const W = loadWalkthrough();
const sector = (() => {
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/scenarios-tourism.js'), ctx);
    return ctx.window.SCENARIOS_DATA.tourism;
})();
const vocabSpec = JSON.parse(read('ar-app/js/vocab-spec.json'));

/** What the open demo holds after a first visit: demo-mode.js's sample seed. */
function openDemoStore() {
    return {
        teachers: { 'fake-teacher-uid': { activated: true, name: 'Demo Teacher', email: 'demo@classroom.local', isAdmin: false } },
        teams: { T001: { id: 'T001', name: 'Team Demo', code: 'MARS-DEMO', classId: 'C00', condition: 'AR_ASYMMETRIC' } },
        students: { 'demo-student-a': { uid: 'demo-student-a', name: 'Student A', teacherUids: ['fake-teacher-uid'] } },
        teacherClasses: { 'fake-teacher-uid': { classes: [{ id: 'C00', name: DEMO_CLASS }], ownerUid: 'fake-teacher-uid' } },
    };
}

test('seedOpen: the walkthrough\u2019s class at work joins the open demo, and nothing of the open demo changes', () => {
    const before = openDemoStore();
    const classes = [{ id: 'C00', name: DEMO_CLASS, ownerUid: 'fake-teacher-uid' }];
    const r = W.seedOpen({ nowMs: T0, sector, vocabSpec, store: plain(before), classes, state: null });
    const store = plain(r.store);
    // The open demo's own documents and the teacher's records are untouched.
    assert.deepEqual(store.teachers, before.teachers);
    assert.deepEqual(store.teacherClasses, before.teacherClasses);
    assert.equal(store.teacherConditions, undefined);
    assert.deepEqual(store.teams.T001, before.teams.T001);
    assert.deepEqual(store.students['demo-student-a'], before.students['demo-student-a']);
    // The class at work: four teams of four, a running session, events, a finished report.
    const teams = Object.values(store.teams).filter((t) => t.classId === W.SPEC_ID);
    assert.deepEqual(teams.map((t) => t.name).sort(), ['Team A', 'Team B', 'Team C', 'Team D']);
    assert.ok(teams.every((t) => t.members.length === 4));
    const session = store.classSessions[r.state.sessionId];
    assert.equal(session.state, 'active');
    // The open demo names the class in the open demo's pattern; the
    // walkthrough's own seed() keeps the name the teachers' evaluation used.
    assert.equal(session.className, W.OPEN_CLASS_NAME);
    assert.ok(Object.values(store).every((docs) => Object.values(docs || {}).every((d) => !d || d.className !== W.CLASS_NAME)),
        'no document in the open demo carries the walkthrough' + "'" + 's class name');
    assert.equal(W.seed({ nowMs: T0, sector, vocabSpec }).classes[0].name, W.CLASS_NAME);
    assert.equal(W.sessionRunning(store, r.state, T0), true);
    assert.ok(Object.keys(store.events).length > 10, 'the teams are at work');
    assert.ok(Object.values(store.pendingSubmissions).some((p) => p.status === 'final'), 'Team A\u2019s report');
    // The hub's list: the sample class, then the class at work.
    assert.deepEqual(plain(r.classes).map((c) => c.name), [DEMO_CLASS, W.OPEN_CLASS_NAME]);
    assert.equal(r.state.open, true, 'an open-demo class: no guide');
    // The simulator moves it on, as in the walkthrough. Two minutes: the
    // only event of minute one was Team C's hotspot tap, and in the open
    // demo Team C is the team that stalls (demo-teacher-story.test.mjs).
    const n = Object.keys(store.events).length;
    assert.equal(W.tick(store, r.state, T0 + MIN), true);
    assert.equal(W.tick(store, r.state, T0 + 2 * MIN), true);
    assert.ok(Object.keys(store.events).length > n);
});

test('seedOpen: a class still at work is kept; one whose session is over starts again, the earlier session ended', () => {
    const first = W.seedOpen({ nowMs: T0, sector, vocabSpec, store: openDemoStore(), classes: [], state: null });
    const store1 = plain(first.store);
    const again = W.seedOpen({ nowMs: T0 + 10 * MIN, sector, vocabSpec, store: store1, classes: plain(first.classes), state: plain(first.state) });
    assert.equal(again.state.sessionId, first.state.sessionId, 'the running class is kept');
    assert.equal(plain(again.classes).filter((c) => c.name === W.OPEN_CLASS_NAME).length, 1, 'listed once');
    assert.deepEqual(plain(again.store), store1, 'and the store is as it was');

    const later = T0 + 120 * MIN;   // past the 90-minute session
    const store2 = plain(again.store);
    const fresh = W.seedOpen({ nowMs: later, sector, vocabSpec, store: store2, classes: plain(again.classes), state: plain(again.state) });
    const store3 = plain(fresh.store);
    assert.notEqual(fresh.state.sessionId, first.state.sessionId);
    assert.equal(store3.classSessions[first.state.sessionId].state, 'ended', 'the earlier session ended');
    assert.equal(store3.classSessions[fresh.state.sessionId].state, 'active');
    assert.equal(W.sessionRunning(store3, fresh.state, later), true);
    assert.equal(Object.values(store3.classSessions).filter((s) => s.className === W.OPEN_CLASS_NAME && s.state === 'active').length, 1);
    assert.equal(plain(fresh.classes).filter((c) => c.name === W.OPEN_CLASS_NAME).length, 1);
});

test('demo.html: "Enter as a teacher" prepares the class in the open demo\u2019s own namespace, and always opens the hub', () => {
    const at = DEMO_HTML.indexOf("var link = document.querySelector('a.teacher');");
    assert.notEqual(at, -1);
    const block = code(DEMO_HTML.slice(at, DEMO_HTML.indexOf('})();', at)));
    // The link still sets the flags itself (demo-wiring.test.mjs pins it).
    assert.match(DEMO_HTML, /<a class="teacher" href="hub\.html" onclick="try\{sessionStorage\.setItem\('marsvet-demo-mode','1'\);sessionStorage\.removeItem\('marsvet-demo-walkthrough'\)\}catch\(e\)\{\}">/);
    // Isolation first: nothing is written unless the tab has the open demo's own storage.
    const iso = block.indexOf("if (!api || !api.isolated || api.prefix !== 'demo-open:') throw new Error('isolation');");
    const write = block.indexOf("localStorage.setItem('__fakefs'");
    assert.ok(iso !== -1 && write > iso, 'the namespace is checked before any write');
    assert.match(block, /load\('js\/demo-storage\.js'\)\.then/);
    // The walkthrough's own machinery, not a new simulator.
    assert.match(block, /load\('js\/demo-walkthrough\.js'\)/);
    assert.match(block, /W\.seedOpen\(\{/);
    for (const k of ["'__fakefs'", "'marsvet-classes'", "'marsvet-classes-owner-uid'", 'W.STATE_KEY']) {
        assert.ok(block.includes('localStorage.setItem(' + k), k + ' written');
    }
    // Every outcome opens the hub; a modified click opens it as the link does.
    assert.match(block, /\.catch\(function \(\) \{\s*\}\)\.then\(go\);/);
    assert.match(block, /var go = function \(\) \{ location\.href = 'hub\.html'; \};/);
    assert.match(block, /if \(e\.defaultPrevented \|\| e\.button !== 0 \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey \|\| e\.altKey\) return;/);
    // The status line speaks.
    assert.match(DEMO_HTML, /<p class="note" id="open-note" role="status"><\/p>/);
});

test('demo-mode.js runs the class in the open demo, and the sample class joins it once', () => {
    const boot = code(DEMO.slice(DEMO.lastIndexOf('\n(function ()')));
    assert.match(boot, /simulatedClass = isolated && !!localStorage\.getItem\('marsvet-walkthrough'\);/);
    assert.match(boot, /if \(walkthrough \|\| simulatedClass\) document\.write\('<script src="\/js\/demo-walkthrough\.js"><\\\/script>'\);/);
    assert.equal(W.STATE_KEY, 'marsvet-walkthrough', 'the key the bootstrap looks for');

    // The real seed block, run on the list demo.html leaves.
    const seedAt = DEMO.indexOf('    function seedSample() {');
    const tryAt = DEMO.indexOf('    try {', seedAt);
    let depth = 0, i = DEMO.indexOf('{', tryAt);
    for (; i < DEMO.length; i++) { if (DEMO[i] === '{') depth++; else if (DEMO[i] === '}') { depth--; if (depth === 0) break; } }
    const block = DEMO.slice(tryAt, DEMO.indexOf('}', DEMO.indexOf('catch', i)) + 1);
    const run = (cells, isolated) => {
        const localStorage = {
            getItem: (k) => (k in cells ? cells[k] : null),
            setItem: (k, v) => { cells[k] = String(v); },
            removeItem: (k) => { delete cells[k]; },
        };
        new Function('localStorage', 'window', BOOT_CONSTS + '\n' + block)(
            localStorage, { MARSVET_DEMO_STORAGE: { isolated } });
        return cells;
    };
    const walkClass = { name: W.OPEN_CLASS_NAME, specId: W.SPEC_ID, ownerUid: W.TEACHER_UID };
    let cells = run({ 'marsvet-classes': JSON.stringify([walkClass]) }, true);
    assert.deepEqual(JSON.parse(cells['marsvet-classes']).map((c) => c.name), [DEMO_CLASS, W.OPEN_CLASS_NAME]);
    assert.equal(cells['marsvet-demo-sample-class'], '1');
    // Once: a later page load, or a visitor who deleted the class, adds nothing.
    cells['marsvet-classes'] = JSON.stringify([walkClass]);
    cells = run(cells, true);
    assert.deepEqual(JSON.parse(cells['marsvet-classes']).map((c) => c.name), [W.OPEN_CLASS_NAME]);
    // A tab on the shared storage never adds to a list it finds.
    const shared = run({ 'marsvet-classes': JSON.stringify([{ name: 'Real class' }]) }, false);
    assert.deepEqual(JSON.parse(shared['marsvet-classes']), [{ name: 'Real class' }]);
    // And a first visit still gets the sample class alone.
    const fresh = run({}, true);
    assert.deepEqual(JSON.parse(fresh['marsvet-classes']).map((c) => c.name), [DEMO_CLASS]);
});

test('the walkthrough module in the open demo runs the class on the hub and the live dashboard, and mounts no guide', () => {
    const mk = ({ path, guided }) => {
        const state = W.seedOpen({ nowMs: Date.now(), sector, vocabSpec, store: {}, classes: [], state: null });
        const ls = new Map([[W.STATE_KEY, JSON.stringify(state.state)]]);
        const mounted = [];
        const intervals = [];
        const doc = {
            readyState: 'complete',
            addEventListener() {},
            getElementById: () => null,
            createElement: (t) => ({ tag: t, setAttribute() {}, addEventListener() {}, appendChild() {}, querySelectorAll: () => [{}, {}], style: {} }),
            head: { appendChild: (n) => mounted.push(n) },
            body: { appendChild: (n) => mounted.push(n), style: {} },
        };
        let db = plain(state.store);
        const sandbox = {
            console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error,
            document: doc,
            location: { pathname: path },
            localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
            sessionStorage: { getItem: (k) => (guided && k === 'marsvet-demo-walkthrough' ? 'teacher-evaluation' : null) },
            MARSVET_DEMO_DB: { read: () => db, mutate: (fn) => { fn(db); } },
            setInterval: (fn) => { intervals.push(fn); return 1; },
            setTimeout: () => 1,
            addEventListener() {},
            open() {},
        };
        sandbox.window = sandbox;
        vm.createContext(sandbox);
        vm.runInContext(WALK, sandbox);
        return { mounted, intervals };
    };
    for (const path of ['/hub.html', '/teacher-dashboard/index.html']) {
        const r = mk({ path, guided: false });
        assert.equal(r.intervals.length, 1, path + ': the class moves on');
        assert.equal(r.mounted.length, 0, path + ': no guide in the open demo');
    }
    const walk = mk({ path: '/hub.html', guided: true });
    assert.ok(walk.mounted.length > 0, 'the walkthrough still mounts its guide');
    assert.match(code(WALK), /if \(!onHub \|\| !guided\) return;/);
});

test('in a demonstration tab, a platform page a script opens stays in the demo; another site opens as asked', () => {
    const at = DEMO.indexOf('    var nativeOpen = window.open;');
    assert.notEqual(at, -1);
    const end = DEMO.indexOf('\n    };\n', at) + 7;
    const calls = [];
    const win = {
        location: { href: 'https://ar-vet.web.app/hub.html', origin: 'https://ar-vet.web.app' },
        open(...args) { calls.push(args); return null; },
    };
    new Function('window', 'URL', DEMO.slice(at, end))(win, URL);
    // The hub's "Open live dashboard".
    win.open('teacher-dashboard/index.html', '_blank', 'noopener');
    win.open('/scene-viewer.html?x=1', '_blank', 'noopener,noreferrer,width=400');
    win.open('https://example.org/', '_blank', 'noopener');
    win.open('paper-survey.html', '_blank');
    assert.deepEqual(calls, [
        ['teacher-dashboard/index.html', '_blank', ''],
        ['/scene-viewer.html?x=1', '_blank', 'width=400'],
        ['https://example.org/', '_blank', 'noopener'],
        ['paper-survey.html', '_blank'],
    ]);
    // The hub's "Open live dashboard" no longer opens a window: since 2 Dec
    // 2026 it navigates its own tab, which keeps the tab's demo flag, so the
    // dashboard stays in the demo with no rewrite needed.
    assert.match(read('ar-app/hub.html'), /window\.location\.href = 'teacher-dashboard\/index\.html';/);
});

test('the analytics dashboard seeds its sample data in any demonstration tab, ?demo or not', () => {
    const at = TD.indexOf("document.addEventListener('DOMContentLoaded', () => {");
    const block = TD.slice(at, TD.indexOf('applyTDLang();', at));
    assert.match(block, /demoTab = sessionStorage\.getItem\('marsvet-demo-mode'\) === '1';/);
    assert.match(block, /if \(\(new URLSearchParams\(window\.location\.search\)\.has\('demo'\) \|\| demoTab\)/);
    // Run it: a demonstration tab without ?demo seeds; a real tab does not.
    const run = ({ flag, search }) => {
        let seeded = 0;
        const ctx = {
            window: { location: { search } },
            URLSearchParams,
            sessionStorage: { getItem: (k) => (flag && k === 'marsvet-demo-mode' ? '1' : null) },
            enableLADemoMode: () => { seeded++; },
            isLADemoModeEnabled: () => false,
        };
        vm.createContext(ctx);
        vm.runInContext(block.slice(block.indexOf('{') + 1), ctx);
        return seeded;
    };
    assert.equal(run({ flag: true, search: '' }), 1, 'a demonstration tab, opened by any way');
    assert.equal(run({ flag: false, search: '?demo=1' }), 1, 'the ?demo address, as before');
    assert.equal(run({ flag: false, search: '' }), 0, 'a real tab: no sample data');
});
