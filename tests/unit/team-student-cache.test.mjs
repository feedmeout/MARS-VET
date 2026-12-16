// Fails against the unmodified tree: 2 of 3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadMethod } from './source.mjs';

const read = path => readFileSync(new URL('../../ar-app/' + path, import.meta.url), 'utf8');

function cache(teacher) {
    const store = new Map();
    const ctx = {
        localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) },
        firebase: { apps: [{}], auth: () => ({ currentUser: { uid: 'uid' } }) },
        currentTeacher: teacher ? { uid: 'uid' } : null,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('js/team-manager.js'), ctx);
    vm.runInContext(read('js/team-size.js'), ctx);
    const team = { id: 'T001', code: 'TEST', maxSize: 4, isActive: true, roster: ['a@x.test', 'b@x.test', 'c@x.test'],
        members: [{ id: 'S001', name: 'A', email: 'a@x.test', role: 'critic' }] };
    ctx.TeamManager.setStoredData({ teams: [team] });
    return { ctx, team, store };
}

test('the student cache has no roster or e-mails and still sizes both role pickers', () => {
    const { ctx, team, store } = cache(false);
    const tm = ctx.TeamManager;
    tm.setStoredData(tm.getStoredData());
    const stored = JSON.parse(store.get('marsvet_teams')).teams[0];
    assert.ok(!('roster' in stored));
    assert.deepEqual(stored.members, [{ id: 'S001', name: 'A', role: 'critic' }]);
    assert.equal(team.roster.length, 3);
    assert.equal(team.members[0].email, 'a@x.test');
    assert.equal(tm.getTeamByCode('test').members[0].id, 'S001');
    assert.equal(tm.getStudentTeam('S001').id, team.id);
    assert.equal(ctx.TeamSize.assigned(team.id), 3);
    loadMethod(read('app.js'), 'saveTeamData', ctx).call({ teamId: team.id, loadConditionFromClassAssignment() {} });
    ctx.TeamManager = null;
    assert.equal(ctx.TeamSize.assigned(team.id), 3);
});

test('a missing e-mail cannot make a new student an existing member', () => {
    const { ctx, team } = cache(false);
    ctx.TeamManager.setStoredData({ teams: [{ ...team, isFull: true, members: [{ id: 'S001' }] }] });
    assert.equal(ctx.TeamManager.joinTeam('TEST', { id: 'S002' }).success, false);
    assert.equal(ctx.TeamManager.joinTeam('TEST', { id: 'S001' }).success, true);
});

test('the teacher cache keeps the roster and member addresses', () => {
    const { store, team } = cache(true);
    assert.deepEqual(JSON.parse(store.get('marsvet_teams')).teams[0], team);
});
