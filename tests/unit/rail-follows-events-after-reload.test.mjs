/**
 * A hub reloaded during a lesson follows the lesson's events again.
 *
 * On DOMContentLoaded the hub first finds its running lesson (loadActiveSession,
 * which refreshes the "Needs attention" rail) and then mounts the rail. With the
 * sign-in already back, that refresh noted the lesson as followed and asked for
 * all its feeds but the events, which wait for the panel. The mount then found
 * the lesson noted and asked for nothing, so the rail had no events until the
 * lesson, its teams or the account changed: no "stuck" card for a team that had
 * stopped.
 *
 * The real attention-queue.js runs here in that order over a Firestore that
 * records what is listened to. Pinned: nothing is asked for before the mount,
 * the events are asked for once after it, and a refresh after the panel is taken
 * down does not open the feeds again.
 *
 * Fails without the check in refresh() (feeds before the mount, and with that
 * assertion taken out no events listener after it), checked both ways.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, hubSource, withMV } from './source.mjs';

const QUEUE = 'ar-app/teacher-dashboard/attention-queue.js';

function page() {
    const open = [];
    const query = (name) => ({
        where: () => query(name),
        doc: () => query(name),
        get: async () => ({ docs: [], exists: false, forEach() {} }),
        onSnapshot() { open.push(name); return () => { open.splice(open.indexOf(name), 1); }; },
    });
    const lesson = { sessionId: 'l1', classCode: 'MARS-1', className: 'Class A', classId: 'C01', state: 'active',
        teacherId: 't1', scenarioId: 'hvac-refrigeration-01', startTime: new Date(Date.now() - 20 * 60000).toISOString() };
    const store = { getItem: (k) => (k === 'marsvet-active-session' ? JSON.stringify(lesson) : null), setItem() {}, removeItem() {} };
    const db = { collection: query };
    const ctx = {
        firebase: { apps: [{}], firestore: () => db, auth: () => ({ currentUser: { uid: 't1' } }) },
        MARSVET_TEACHER_SCOPE: { uid: 't1', isAdmin: false }, currentTeacher: { uid: 't1' },
        MarsErasure: { keep: (x) => x }, localStorage: store, sessionStorage: store,
        TeamManager: { getTeamsByClass: () => [{ id: 'T1', name: 'Team 1', members: [] }], refreshClassTeamsFromCloud: async () => {} },
        document: { hidden: false, addEventListener() {}, removeEventListener() {}, getElementById: () => null, querySelector: () => null,
            createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }) },
        addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
        location: { pathname: '/hub.html', href: 'http://localhost/hub.html' }, navigator: { onLine: true },
        fetch: async () => ({ ok: true, json: async () => JSON.parse(repoSource('ar-app/teacher-dashboard/attention-spec.json')) }),
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(repoSource(QUEUE), ctx, { filename: QUEUE });
    const panel = { innerHTML: '', addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
        contains: () => false, setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} } };
    return { queue: ctx.AttentionQueue, open, panel, settle: () => new Promise((r) => setTimeout(r, 20)) };
}

test('a refresh ahead of the mount leaves the events to the mount', async () => {
    const { queue, open, panel, settle } = page();
    queue.refresh();
    assert.deepEqual(open, [], 'nothing is asked for before the panel is there');
    queue.mount(panel);
    await settle();
    assert.equal(open.filter((n) => n === 'events').length, 1, `listening to: ${open.join(', ')}`);
    queue.refresh();
    assert.equal(open.filter((n) => n === 'events').length, 1, 'and once only');
    queue.unmount();
    queue.refresh();
    assert.deepEqual(open, [], 'a panel taken down does not listen again');
});

test('premise: the hub finds its lesson before it mounts the rail', () => {
    const HUB = hubSource();
    const at = HUB.indexOf('// Initialize session controls');
    const start = HUB.slice(at, HUB.indexOf('// Generate a unique session code', at));
    assert.ok(start.indexOf('loadActiveSession();') !== -1);
    assert.ok(start.indexOf('loadActiveSession();') < start.indexOf('window.AttentionQueue.mount(attnPanel);'));
});
