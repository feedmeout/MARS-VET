/**
 * The live lesson page keeps the teams' rosters.
 *
 * A student's device stores the teams without the classmates' addresses
 * (team-manager.js setStoredData), and it told the two apart by
 * window.currentTeacher, which only the hub sets. The live lesson page, which
 * shares the hub's storage, therefore took the rosters out of the teacher's own
 * copy each time it refreshed the teams, once a minute. Two things followed:
 *
 *   - a research condition set on the hub afterwards was sent to each team
 *     together with an empty roster: every student lost their team, in the
 *     middle of the lesson too;
 *   - the live page's "hasn't joined" alert, which knows an empty team by its
 *     roster, never came up for a team that nobody had joined.
 *
 * BEHAVIOURAL: the real js/team-manager.js and attention-queue.js run in vm
 * realms.
 *
 * Fails against the unmodified tree: 3 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (rel) => readFileSync(new URL('../../ar-app/' + rel, import.meta.url), 'utf8');
const TEAM = {
    id: 'T001', code: 'MARS-AAAA', name: 'Team Summit', classId: 'C01', isActive: true, createdBy: 'uid-t',
    roster: ['a@example.test', 'b@example.test'],
    members: [{ id: 'S001', name: 'A', email: 'a@example.test', role: 'recorder' }],
};
const copy = (v) => JSON.parse(JSON.stringify(v));

/** team-manager.js on a page whose globals are `page`, over a shared storage and one cloud team. */
function load(page, store, updates = []) {
    const teams = { doc: (id) => ({ update: async (data) => { updates.push({ id, data: copy(data) }); } }) };
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} },
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
        firebase: { apps: [{}], auth: () => ({ currentUser: { uid: 'uid-t' } }), firestore: () => ({ collection: () => teams }) },
        ...page,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('js/team-manager.js'), ctx);
    return ctx;
}
const HUB = { currentTeacher: { uid: 'uid-t' }, MARSVET_TEACHER_SCOPE: { uid: 'uid-t', isAdmin: false } };
const LIVE = { MARSVET_TEACHER_SCOPE: { uid: 'uid-t', isAdmin: false } };

test('the live page stores a team as the hub does, its roster and addresses included', () => {
    const store = new Map();
    load(LIVE, store).TeamManager.setStoredData({ teams: [copy(TEAM)] });
    assert.deepEqual(JSON.parse(store.get('marsvet_teams')).teams, [TEAM]);
});

test('a condition set on the hub while the live page is open leaves every roster as it is', async () => {
    const store = new Map();
    load(LIVE, store).TeamManager.setStoredData({ teams: [copy(TEAM)] });
    const updates = [];
    const { changed, synced } = load(HUB, store, updates).TeamManager.setClassCondition('C01', 'AR_ASYMMETRIC');
    assert.equal(changed, 1);
    assert.equal(await synced, true);
    assert.equal(updates.length, 1);
    assert.equal(updates[0].data.condition, 'AR_ASYMMETRIC');
    assert.notDeepEqual(updates[0].data.roster, [], 'the roster is not emptied in the cloud');
});

test('a copy stored without its roster, by a page from before, says nothing about the roster', async () => {
    const store = new Map();
    load({}, store).TeamManager.setStoredData({ teams: [copy(TEAM)] });   // stripped, as on a student's device
    const updates = [];
    await load(HUB, store, updates).TeamManager.setClassCondition('C01', 'AR_ASYMMETRIC').synced;
    assert.equal(updates[0].data.condition, 'AR_ASYMMETRIC');
    assert.ok(!('roster' in updates[0].data), 'an unknown roster is not sent');
});

test('a student\'s device still stores no classmate\'s address', () => {
    const store = new Map();
    load({}, store).TeamManager.setStoredData({ teams: [copy(TEAM)] });
    assert.ok(!store.get('marsvet_teams').includes('@'));
});
