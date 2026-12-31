/**
 * A role claim record's week is the week in its id.
 *
 * Codex QA of 18 Dec 2026, two six-week runs on main 32080e9: when Week 3
 * opened, roleRotationHistory T001_w2.week became 3, and Weeks 4 to 6 did
 * the same to the record before. At Week 5 the learner who started as
 * Recorder had only Critic open again, and all four repeated their Week 4
 * roles.
 *
 * The claim read the record to write into when it started, and the week to
 * stamp on it when its transaction ran, a network round trip later (and
 * again on every retry under contention). A week change in between re-keyed
 * the coordination: the old record got the new week. The rotation history
 * then left that week out (RoleRotation.buildRoleHistory skips the current
 * week), so roles came round again.
 *
 * Now: the claim writes the week of the record's own id; a claim whose
 * record the coordination left writes nothing there (the unconfirmed
 * record giving way to the confirmed week's is claimed once more, where the
 * rotation checks run again); the history reads each record's week from its
 * id, which also reads records drifted before the change correctly.
 *
 * And Start: a press while the page itself was confirming the same pick (the
 * team or the week just read) was overtaken and did nothing, with no word
 * about it. "Start goes on when the page confirms …" fails against the
 * unmodified tree: 1 of 1.
 *
 * And a claim that the record already holds is not written again. Start confirms
 * the pick, and the lesson's end twice more: three of a phone's four writes said
 * what the record said, and each was read by every phone of the team. "a claim
 * that stands is not written again" fails against the unmodified tree.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';
import { appSource, loadMethod, method, methodBody } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readSource(resolve(here, '..', '..', rel), 'utf8');
const APP = appSource();
const OPTIONS = ['', 'navigator', 'narrator', 'recorder', 'critic'];

/** The real claim over a fake store of claim records keyed by id. */
function harness({ refId, week, onGet = () => {} }) {
    const win = {};
    for (const f of ['ar-app/js/team-size.js', 'ar-app/js/role-rotation.js', 'ar-app/js/research-config.js']) {
        const c = {
            window: win, localStorage: { getItem: () => null, setItem() {} },
            console: { warn() {}, log() {} }, JSON, Math, Object, Array, String, Date,
        };
        c.globalThis = c;
        vm.createContext(c);
        vm.runInContext(read(f), c);
    }
    const sel = { value: '', options: OPTIONS.map((value) => ({ value })) };
    const ctx = {
        window: Object.assign(win, { i18nT: (k) => k, LA: { logEvent() {} } }),
        document: { getElementById: (id) => (id === 'role-select' ? sel : null) },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'ts' } } },
        Array, Object, String, Math, JSON, Error, Promise, Number, RegExp, console: { warn() {}, log() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = {\n'
        + method(APP, '_claimRole') + ',\n'
        + method(APP, '_claimRoleNow') + ',\n'
        + method(APP, '_finalizeRoleClaim') + ',\n'
        + method(APP, '_resumeSavedScenario') + ',\n'
        + method(APP, '_heldClaimRole') + ',\n'
        + method(APP, '_backToHeldRole') + ',\n'
        + method(APP, '_claimDocWeek') + ',\n'
        + method(APP, '_rotationSeatCheck') + ',\n'
        + method(APP, '_logForcedRepeat') + ',\n'
        + method(APP, '_effectiveMarkedOutRoles') + ',\n'
        + method(APP, '_rolesThisTeamUses') + ',\n'
        + method(APP, '_usesStandaloneCritic') + ',\n'
        + '  updateStartButton() {}, _syncMemberRole() {},\n'
        + '  getCurrentWeek() { return this._week; },\n'
        + '  _getTeamSize() { return 4; },\n'
        + '  _teamSizeForGating() { return 4; },\n'
        + '  _rosterMembers() { return ["A", "B", "C", "D"].map((id) => ({ id: id, role: null })); },\n'
        + '  _roleToast() {}\n'
        + '};', ctx);
    const store = {};
    let gets = 0;
    const fakeDb = {
        runTransaction: async (fn) => {
            const writes = [];
            await fn({
                get: async (ref) => {
                    gets++;
                    onGet(ctx.app, gets);
                    const d = store[ref.id];
                    return { exists: !!d, data: () => (d ? JSON.parse(JSON.stringify(d)) : undefined) };
                },
                update: (ref, payload) => writes.push([ref.id, payload]),
                set: (ref, payload) => writes.push([ref.id, payload]),
            });
            for (const [id, payload] of writes) store[id] = Object.assign({}, store[id], payload);
        },
    };
    Object.assign(ctx.app, {
        studentId: 'A', teamId: 'T001', _week: week,
        _roleCoordRef: { id: refId }, _roleCoordWeek: (/_w(\d+)$/.exec(refId) ? week : null),
        _roleClaims: {}, _roleHistoryDocs: [], _roleHistoryWeek: week, _myPastRoles: [],
        _getDb: () => fakeDb,
    });
    return { app: ctx.app, store, sel };
}

test('the week of a claim record is read off its id', () => {
    const h = harness({ refId: 'T001_w2', week: 2 });
    assert.equal(h.app._claimDocWeek('T001_w2'), 2);
    assert.equal(h.app._claimDocWeek({ id: 'T001_w12' }), 12);
    assert.equal(h.app._claimDocWeek('T001_wpending'), null);
    assert.equal(h.app._claimDocWeek(null), null);
});

test('a claim writes the week of its record, whatever the device\'s week is by then', async () => {
    const h = harness({ refId: 'T001_w2', week: 2, onGet: (app) => { app._roleCoordWeek = 3; app._week = 3; } });
    assert.equal(await h.app._claimRole('recorder'), true);
    assert.equal(h.store.T001_w2.week, 2, 'Week 2 stays Week 2');
    assert.equal(h.store.T001_w2.roles.recorder, 'A');
});

test('a week change while the claim is on its way: nothing goes into the old week, and the pick is cleared', async () => {
    const h = harness({
        refId: 'T001_w2', week: 2,
        onGet: (app) => { app._roleCoordRef = { id: 'T001_w3' }; app._roleCoordWeek = 3; app._week = 3; },
    });
    assert.equal(await h.app._claimRole('recorder'), false);
    assert.equal(h.store.T001_w2, undefined, 'the Week 2 record is not touched');
    assert.equal(h.store.T001_w3, undefined, 'nor is a Week 2 pick carried into Week 3');
    assert.equal(h.app.currentRole, '');
    assert.equal(h.sel.value, '');
});

test('the unconfirmed record giving way to the confirmed week\'s: the pick is claimed there, once', async () => {
    const h = harness({
        refId: 'T001_wpending', week: 3,
        onGet: (app, n) => { if (n === 1) { app._roleCoordRef = { id: 'T001_w3' }; app._roleCoordWeek = 3; } },
    });
    assert.equal(await h.app._claimRole('narrator'), true);
    assert.equal(h.store.T001_wpending, undefined);
    assert.deepEqual(JSON.parse(JSON.stringify({ week: h.store.T001_w3.week, roles: h.store.T001_w3.roles })),
        { week: 3, roles: { narrator: 'A' } });
});

test('a re-init of the same week (a new reference to the same record) does not count as a move', async () => {
    const h = harness({ refId: 'T001_w3', week: 3, onGet: (app) => { app._roleCoordRef = { id: 'T001_w3' }; } });
    assert.equal(await h.app._claimRole('critic'), true);
    assert.equal(h.store.T001_w3.roles.critic, 'A');
});

test('the history reads each record\'s week from its id, so a drifted record counts for its own week', () => {
    const body = methodBody(APP, '_initRoleCoordination');
    assert.match(body, /const idWeek = this\._claimDocWeek\(d\.id\);/);
    assert.match(body, /docs\.push\(idWeek !== null \? Object\.assign\(\{\}, data, \{ week: idWeek \}\) : data\);/);
    // What that buys, through the real rotation rule: a Week 2 record that
    // was stamped 3 left the Week 2 role out of the Week 3 history.
    const ctx = { window: {}, console };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/role-rotation.js'), ctx);
    const RR = ctx.window.RoleRotation;
    const drifted = { week: 3, roles: { recorder: 'A' }, teamSize: 4 };
    assert.deepEqual([...RR.buildRoleHistory([drifted], 'A', 3)], [], 'as stored: Week 2 is lost');
    assert.deepEqual([...RR.buildRoleHistory([Object.assign({}, drifted, { week: 2 })], 'A', 3)], ['recorder'],
        'read off the id: Week 2 counts');
});

// ── picks racing on one device and across the team (Codex QA on c93ea2d) ─────
//
// Four devices switched roles in a ring 70 ms apart; one SHOWED Narrator with
// Start enabled while its claim, its team entry and currentRole said Critic.
// One claim at a time decides; a refused pick goes back to the role held; the
// settled picker shows it.

test('a refused pick goes back to the role the record still holds, shown and held', async () => {
    const h = harness({ refId: 'T001_w2', week: 2 });
    h.store.T001_w2 = { week: 2, roles: { critic: 'A', narrator: 'B' } };
    h.app._roleClaims = { critic: 'A', narrator: 'B' };
    h.app.currentRole = 'critic';
    h.sel.value = 'narrator';            // the student's new pick
    assert.equal(await h.app._claimRole('narrator'), false);
    assert.equal(h.app.currentRole, 'critic');
    assert.equal(h.sel.value, 'critic', 'the refused role is not left on show');
    assert.equal(h.store.T001_w2.roles.critic, 'A', 'the record is untouched');
});

test('a newer pick supersedes one still on its way: the older writes nothing', async () => {
    let second = null;
    const h = harness({
        refId: 'T001_w2', week: 2,
        onGet: (app, n) => { if (n === 1) { second = app._claimRole('navigator'); } },
    });
    h.store.T001_w2 = { week: 2, roles: { critic: 'A' } };
    h.app._roleClaims = { critic: 'A' };
    h.app.currentRole = 'critic';
    const first = await h.app._claimRole('narrator');
    assert.equal(first, false, 'the older pick decides nothing');
    assert.equal(await second, true);
    assert.deepEqual(JSON.parse(JSON.stringify(h.store.T001_w2.roles)), { navigator: 'A' });
    assert.equal(h.app.currentRole, 'navigator');
    assert.equal(h.sel.value, 'navigator');
    assert.equal(h.app._claimPending, null, 'settled');
});

test('while a claim is on its way, the device reads as claiming (Start waits)', async () => {
    let during = null;
    const h = harness({ refId: 'T001_w2', week: 2, onGet: (app) => { during = app._claimPending; } });
    await h.app._claimRole('recorder');
    assert.equal(during, 'recorder');
    assert.equal(h.app._claimPending, null);
});

// ── the record decides (Codex QA on 81b3c3d) ─────────────────────────────────

test('Start confirms the role the record holds, and never moves it: a stale tab follows the record', async () => {
    // Tab 1 still shows Recorder; in tab 2 the same student moved to Navigator.
    const h = harness({ refId: 'T001_w2', week: 2 });
    h.store.T001_w2 = { week: 2, roles: { navigator: 'A' } };
    h.app._roleClaims = { navigator: 'A' };
    h.app.currentRole = 'recorder';
    h.sel.value = 'recorder';
    assert.equal(await h.app._claimRole('recorder', false, { keepHeld: true }), false, 'Start does not enter');
    assert.equal(h.app.currentRole, 'navigator');
    assert.equal(h.sel.value, 'navigator');
    assert.deepEqual(JSON.parse(JSON.stringify(h.store.T001_w2.roles)), { navigator: 'A' }, 'the record is untouched');
});

test('Start still claims a role the record holds for nobody, with nothing held (a save that failed)', async () => {
    const h = harness({ refId: 'T001_w2', week: 2 });
    h.store.T001_w2 = { week: 2, roles: {} };
    h.app.currentRole = 'critic';
    assert.equal(await h.app._claimRole('critic', false, { keepHeld: true }), true);
    assert.equal(h.store.T001_w2.roles.critic, 'A');
});

test('Start and Continue cannot open a cached lesson on a new pick that still fails to save', async () => {
    let offline = true;
    const h = harness({ refId: 'T001_w2', week: 2, onGet: () => { if (offline) throw new Error('offline'); } });
    const app = h.app;
    let entered = false;
    app._readActiveScenario = () => ({ scenarioId: 'one' });
    app._isSessionActive = () => false;
    app.enterAfterTeamSetup = () => { entered = true; };
    const notices = [];
    app._roleToast = key => notices.push(key);
    await app._claimRole('recorder');
    assert.equal(app._pendingRoleClaim, 'recorder');
    h.store.T001_w2 = { week: 2, roles: { recorder: 'B' } };
    assert.equal(await app._finalizeRoleClaim(), false);
    await app._resumeSavedScenario();
    assert.equal(entered, false);
    assert.deepEqual(notices, ['onboard.role.waitingWeekStart', 'onboard.role.waitingWeekStart']);
    offline = false;
    assert.equal(await app._finalizeRoleClaim(), false);
    assert.equal(app.currentRole, '');
    assert.equal(h.store.T001_w2.roles.recorder, 'B');
});

test('a save the server refuses does not keep the student out at Start', async () => {
    const h = harness({ refId: 'T001_w2', week: 2, onGet: () => { throw Object.assign(new Error('refused'), { code: 'permission-denied' }); } });
    h.app.currentRole = 'recorder';
    assert.equal(await h.app._finalizeRoleClaim(), true);
});

test('Start can reopen the role already held in the cached record during an outage', async () => {
    const h = harness({ refId: 'T001_w2', week: 2, onGet: () => { throw new Error('offline'); } });
    h.app.currentRole = 'recorder';
    h.app._roleClaims = { recorder: 'A' };
    assert.equal(await h.app._finalizeRoleClaim(), true);
});

test('Start goes on when the page confirms the same pick at that moment, and not under another pick', async () => {
    const own = harness({ refId: 'T001_w2', week: 2, onGet: (app, n) => { if (n === 1) app._claimRole('recorder', false, { keepHeld: true }); } });
    own.app.currentRole = 'recorder';
    assert.equal(await own.app._finalizeRoleClaim(), true, 'the press did nothing, and nothing said so');
    assert.equal(own.store.T001_w2.roles.recorder, 'A');

    const other = harness({ refId: 'T001_w2', week: 2, onGet: (app, n) => { if (n === 1) app._claimRole('critic'); } });
    other.app.currentRole = 'recorder';
    assert.equal(await other.app._finalizeRoleClaim(), false);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual({ ...other.store.T001_w2.roles }, { critic: 'A' });
});

test('a choice in the picker still moves the claim', async () => {
    const h = harness({ refId: 'T001_w2', week: 2 });
    h.store.T001_w2 = { week: 2, roles: { recorder: 'A' } };
    h.app._roleClaims = { recorder: 'A' };
    h.app.currentRole = 'recorder';
    assert.equal(await h.app._claimRole('navigator'), true);
    assert.deepEqual(JSON.parse(JSON.stringify(h.store.T001_w2.roles)), { navigator: 'A' });
});

test('Continue takes a new role through to the scene viewer, which reads the saved team first', async () => {
    const h = harness({ refId: 'T001_w2', week: 2 });
    h.store.T001_w2 = { week: 2, roles: { recorder: 'A' } };
    const app = h.app;
    app.currentRole = 'recorder';
    app._roleClaims = { recorder: 'A' };
    let team = { teamId: app.teamId, role: 'recorder', roleWeek: 2 };
    const localStorage = { setItem(k, v) { if (k === 'marsvet-team') team = JSON.parse(v); } };
    app.saveTeamData = loadMethod(APP, 'saveTeamData', { localStorage, window: {} });
    app.loadConditionFromClassAssignment = () => {};
    app._readActiveScenario = () => ({ scenarioId: 'one' });
    app._isSessionActive = () => false;
    let atEntry;
    app.enterAfterTeamSetup = () => { atEntry = team; };
    assert.equal(await app._claimRole('navigator'), true);
    await app._resumeSavedScenario();
    assert.equal(atEntry.role, 'navigator');
    assert.equal(atEntry.roleWeek, 2);
});

test('a clear and a pick 70 ms apart: the release still on its way yields to the pick, which stays in the record', async () => {
    // Codex QA on 81b3c3d: all four cleared and picked their roles again
    // fast. A release that landed (or was retried) after the newer pick
    // deleted the pick from the record, and the page then showed no role.
    let pick = null;
    const h = harness({
        refId: 'T001_w2', week: 2,
        onGet: (app, n) => { if (n === 1) { pick = app._claimRole('recorder'); } },
    });
    h.store.T001_w2 = { week: 2, roles: { recorder: 'A', critic: 'B' } };
    h.app._roleClaims = { recorder: 'A', critic: 'B' };
    h.app.currentRole = 'recorder';
    await h.app._claimRole('');
    assert.equal(await pick, true);
    assert.deepEqual(JSON.parse(JSON.stringify(h.store.T001_w2.roles)), { recorder: 'A', critic: 'B' });
    assert.equal(h.app.currentRole, 'recorder');
    assert.equal(h.sel.value, 'recorder');
});

test('a claim that stands is not written again; anything new in it is', async () => {
    const h = harness({ refId: 'T001_w2', week: 2 });
    assert.equal(await h.app._claimRole('recorder'), true);
    const written = h.store.T001_w2;                      // a write puts a new object in its place
    h.app.currentRole = '';
    assert.equal(await h.app._claimRole('recorder', false, { keepHeld: true }), true);
    assert.equal(await h.app._finalizeRoleClaim(), true, 'Start');
    assert.equal(h.store.T001_w2, written, 'a write that says nothing new');
    assert.equal(h.app.currentRole, 'recorder');
    assert.equal(h.app._roleClaimWeek, 2);
    // A teammate's own claim beside it changes nothing in mine.
    h.store.T001_w2 = { ...written, roles: { recorder: 'A', critic: 'B' } };
    const both = h.store.T001_w2;
    assert.equal(await h.app._claimRole('recorder'), true);
    assert.equal(h.store.T001_w2, both);
    // Another size of the team, another week in the record, another role: written.
    for (const [kept, role] of [[{ teamSize: 3 }, 'recorder'], [{ week: 3 }, 'recorder'], [{}, 'navigator']]) {
        h.store.T001_w2 = { ...both, ...kept, updatedAt: null };
        assert.equal(await h.app._claimRole(role), true);
        assert.deepEqual(JSON.parse(JSON.stringify(h.store.T001_w2)), { teamId: 'T001', week: 2, roles: { critic: 'B', [role]: 'A' }, teamSize: 4, updatedAt: 'ts' });
    }
});
