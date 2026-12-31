/**
 * A class has a name, a stable classroom id, a condition and sometimes a live
 * lesson. Losing the write to teacherClasses must not move any of the others.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadUmd, MV_CORE } from './source.mjs';

const noop = () => {};
const teacher = { uid: 'teacher' };
const initial = [
    { name: 'Default Class', week: 1, specId: 'C00', isDefault: true, ownerUid: teacher.uid },
    { name: 'Alpha', week: 1, specId: 'C01', track: 'tourism', ownerUid: teacher.uid }
];
const plain = v => JSON.parse(JSON.stringify(v));
const denied = () => { throw Object.assign(new Error('refused'), { code: 'permission-denied' }); };

function hub(options = {}) {
    const cloud = options.cloud || { classes: plain(initial) };
    const storage = new Map([
        ['marsvet-classes', JSON.stringify(options.local || initial)],
        ['marsvet-classes-owner-uid', teacher.uid],
        ['marsvet_pseudonymised_ids', JSON.stringify({ classrooms: { Alpha: 'C01' }, nextClassroomNum: 2 })]
    ]);
    const localStorage = { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
    const fields = {}, field = id => (fields[id] ||= { value: '', style: {}, focus: noop });
    const alerts = [], changes = [], status = [], pins = { Alpha: { condition: 'PAPER_SYMMETRIC' } };
    let selected = 'Alpha';
    const save = data => { changes.push('classes'); Object.assign(cloud, plain(data)); };
    const fakeDb = {
        collection: name => ({ doc: id => ({ name, id, update: async () => changes.push(name), set: async data => save(data) }) }),
        async runTransaction(work) {
            if (options.before) await options.before();
            let pending;
            const result = await work({
                get: async () => ({ exists: true, data: () => plain(cloud) }),
                set: (ref, data) => { pending = data; }
            });
            if (pending) save(pending);
            // Saved, but the answer never came: Firestore runs the work again.
            if (pending && options.lost) { options.lost = false; return this.runTransaction(work); }
            return result;
        }
    };
    const ctx = loadUmd([MV_CORE, 'ar-app/js/pseudonymised-ids.js', 'ar-app/js/pages/hub/controller.js'], {
        fakeDb, localStorage, currentTeacher: teacher, setTimeout: noop, clearTimeout: noop,
        document: { readyState: 'loading', getElementById: field, querySelectorAll: () => [], addEventListener: noop },
        AppState: { getSelectedClassName: () => selected, setSelectedClass: name => { selected = name; } },
        mvConfirm: async () => true, mvAlert: msg => alerts.push(msg), mvToast: msg => alerts.push(msg),
        console: { warn: noop, log: noop, error: noop }
    });
    ctx.PseudonymisedIds._syncToFirebase = noop;
    Object.assign(ctx, {
        mcSettingsShowStatus: (id, msg, type) => status.push({ id, msg, type, selected }),
        mcV2GetSelectedRadio: name => name === 'mc-v2-track' ? 'tourism' : '',
        mcRenderClassList: noop, mcRenderDetailHeader: noop, mcRenderSettingsSubtab: noop,
        mcV2RenderClassScreen: noop, mcV2ApplyMode: noop, mcV2CloseCreateClassModal: noop,
        mcSyncRevisionForClass: () => changes.push('revision'),
        getConditionAssignments: () => pins, saveConditionAssignments: () => changes.push('pins')
    });
    vm.runInContext('db = fakeDb', ctx);
    const local = () => JSON.parse(storage.get('marsvet-classes'));
    const mapping = () => JSON.parse(storage.get('marsvet_pseudonymised_ids')).classrooms;
    const create = async name => { field('mc-v2-new-name').value = name; await ctx.mcV2SubmitCreateClass(); };
    const rename = async name => { field('mc-settings-rename-input').value = name; await ctx.mcSettingsRenameClass(); };
    return { ctx, local, field, cloud, mapping, alerts, changes, status, pins, create, rename, selected: () => selected };
}

test('a refused class creation leaves the same name available for retry', async () => {
    const options = { before: denied };
    const h = hub(options);
    await h.create('Beta');
    assert.match(h.alerts[0], /could not save/i);
    assert.deepEqual(h.local(), initial);
    options.before = null;
    await h.create('Beta');
    assert.equal(h.cloud.classes[2].name, 'Beta');
    assert.equal(h.selected(), 'Beta');
});

test('a refused deletion leaves the class list, mapping and pin together', async () => {
    const h = hub({ before: denied });
    await h.ctx.mcSettingsDeleteClass();
    assert.match(h.alerts[0], /could not save/i);
    assert.deepEqual(h.local(), initial);
    assert.equal(h.selected(), 'Alpha');
    assert.equal(h.mapping().Alpha, 'C01');
    assert.ok(h.pins.Alpha);
});

test('a refused rename moves neither the lesson, the pin nor the classroom id', async () => {
    const h = hub({ before: denied });
    vm.runInContext("currentSession = { sessionId: 'S', className: 'Alpha', state: 'active' }", h.ctx);
    await h.rename('Beta');
    assert.match(h.alerts[0], /could not save/i);
    assert.deepEqual(h.changes, []);
    assert.deepEqual(h.mapping(), { Alpha: 'C01' });
    assert.equal(h.selected(), 'Alpha');
    assert.ok(h.pins.Alpha);
    assert.equal(vm.runInContext('currentSession.className', h.ctx), 'Alpha');
    assert.deepEqual(h.local(), initial);
});

// The next class with the name showed the old one's teams to its students.
test('the standings of a class go with its name, once the server has saved the change and not before', async () => {
    const retired = h => { const said = []; h.ctx.LeaderboardSystem = { retireClassSnapshot: (...a) => said.push(plain(a)) }; return said; };
    const refused = hub({ before: denied });
    const none = retired(refused);
    await refused.rename('Beta');
    await refused.ctx.mcSettingsDeleteClass();
    assert.deepEqual(none, []);
    const h = hub();
    const said = retired(h);
    await h.rename('Beta');
    await h.ctx.mcSettingsDeleteClass();
    assert.deepEqual(said, [['Alpha', 'Beta'], ['Beta']]);
});

// The code of a paper student is made of their name and the class name: after a
// rename the first questionnaire no longer joined the next. Fails without the change.
test('a paper class is renamed only after the teacher has read what happens to the codes', async () => {
    const h = hub();
    const asked = [];
    let answer = false;
    h.ctx.mvConfirm = async (body, options) => { asked.push([options.title, body]); return answer; };
    await h.rename('Beta');
    assert.equal(asked.length, 1);
    assert.match(asked[0].join(' '), /name of a paper class.*every student gets a new code/s);
    assert.deepEqual([h.selected(), h.field('mc-settings-rename-input').value, h.changes], ['Alpha', 'Alpha', []]);
    // The same code for the same name in other letters: nothing to ask.
    await h.rename('ALPHA');
    assert.deepEqual([h.selected(), asked.length], ['ALPHA', 1]);
    answer = true;
    h.pins.ALPHA = h.pins.ALPHA || { condition: 'PAPER_SYMMETRIC' };
    await h.rename('Beta');
    assert.deepEqual([h.selected(), asked.length], ['Beta', 2]);
    // On phones the code is the account's.
    h.pins.Beta = { condition: 'AR_SYMMETRIC' };
    await h.rename('Gamma');
    assert.deepEqual([h.selected(), asked.length], ['Gamma', 2]);
});

// Every refusal said "try again". Fails without the change.
test('a refused class save names the reason, and that the typed name is still there', async () => {
    const reasons = { 'resource-exhausted': /limit for today\. It works again at 10:00 in the morning, Greek time/, 'permission-denied': /not allowed/, unauthenticated: /signed out/ };
    for (const [code, words] of Object.entries(reasons)) {
        const h = hub({ before: () => { throw Object.assign(new Error('raw words'), { code }); } });
        await h.create('Beta');
        await h.rename('Beta');
        await h.ctx.mcSettingsDeleteClass();
        assert.equal(h.alerts.length, 3);
        for (const said of h.alerts) {
            assert.match(said, /^Could not save the class online: /);
            assert.match(said, words);
            assert.doesNotMatch(said, /raw words/);
        }
        assert.deepEqual(h.alerts.map(said => /What you typed is still here/.test(said)), [true, true, false]);
    }
});

// On a slow line nothing showed that the press had been heard, and a refusal left
// no word where the teacher had pressed. Both fail without the change.
test('renaming and deleting a class say that they are waiting, and what happened when they fail', async () => {
    const press = { 'mc-settings-rename-status': h => h.rename('Beta'), 'mc-settings-delete-status': h => h.ctx.mcSettingsDeleteClass() };
    const waits = { 'mc-settings-rename-status': 'Saving the new name…', 'mc-settings-delete-status': 'Deleting the class…' };
    const fails = { 'mc-settings-rename-status': 'The class was not renamed.', 'mc-settings-delete-status': 'The class was not deleted.' };
    for (const line of Object.keys(press)) {
        let answer;
        const h = hub({ before: () => new Promise(done => { answer = done; }).then(denied) });
        const pressed = press[line](h);
        while (!answer) await null;
        assert.deepEqual(h.status.map(s => [s.id, s.msg]), [[line, waits[line]]], 'while the server has not answered');
        answer();
        await pressed;
        assert.equal(h.status.at(-1).msg, fails[line]);
        assert.equal(h.selected(), 'Alpha');
        assert.equal(h.alerts.length, 1, 'the dialog says why');
    }
    const h = hub();
    await h.ctx.mcSettingsDeleteClass();
    assert.deepEqual([h.selected(), h.alerts], [null, []]);
});

test('refused settings do not become local defaults or advance the class', async () => {
    const h = hub({ before: denied });
    await h.ctx.mcSettingsUpdateCefrLevel('A2');
    assert.deepEqual(h.local(), initial);
    await h.ctx.mcV2UnlockNextWeek();
    assert.deepEqual(h.changes, []);
    assert.deepEqual(h.local(), initial);
    assert.equal(h.alerts.length, 2);
    assert.equal(h.status.length, 0);
});

test('two browsers changing different settings keep both, including a return to the default', async () => {
    const local = plain(initial);
    local[1].cefrLevel = 'A2';
    const cloud = { classes: plain(local) };
    const a = hub({ cloud, local }), b = hub({ cloud, local });
    await a.ctx.mcSettingsUpdateWeek('4');
    await b.ctx.mcSettingsUpdateCefrLevel('B1');
    assert.equal(cloud.classes[1].week, 4, 'changing the level must not put the week back');
    assert.ok(!('cefrLevel' in cloud.classes[1]));
    assert.deepEqual(b.local(), cloud.classes, 'the second screen adopts the change it merged');
    await a.rename('Tourism');
    assert.equal(cloud.classes[1].name, 'Tourism');
    assert.equal(cloud.classes[1].week, 4);
    assert.ok(!('cefrLevel' in cloud.classes[1]), 'rename carries the latest level');
});

test('a stale settings panel cannot bring back a deleted or renamed class', async () => {
    for (const action of ['delete', 'rename']) {
        const cloud = { classes: plain(initial) };
        const a = hub({ cloud }), b = hub({ cloud });
        if (action === 'delete') await a.ctx.mcSettingsDeleteClass();
        else await a.rename('Tourism');
        const latest = plain(cloud.classes);
        await b.ctx.mcSettingsUpdateWeek('3');
        assert.deepEqual(cloud.classes, latest, action);
        assert.deepEqual(b.local(), latest);
        assert.equal(b.selected(), null);
        assert.match(b.alerts[0], /class.*changed/i);
        assert.deepEqual(b.status, []);
    }
});

test('Next week on an old screen cannot move a class from week 4 back to week 2', async () => {
    const cloud = { classes: plain(initial) };
    const a = hub({ cloud }), b = hub({ cloud });
    await a.ctx.mcSettingsUpdateWeek('4');
    await b.ctx.mcV2UnlockNextWeek();
    assert.equal(cloud.classes[1].week, 4);
    assert.equal(b.local()[1].week, 4);
    assert.equal(b.selected(), 'Alpha');
    assert.match(b.alerts[0], /changed/i);
    assert.deepEqual(b.changes, []);
    await b.ctx.mcV2UnlockNextWeek();
    assert.equal(cloud.classes[1].week, 5);
});

test('losing the connection during a class change cannot replace the other browser’s list on reconnect', async () => {
    const cloud = { classes: plain(initial) };
    const a = hub({ cloud });
    const options = { cloud, before: async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); } };
    const b = hub(options);
    await a.create('Beta');
    await b.ctx.mcSettingsUpdateWeek('3');
    assert.deepEqual(cloud.classes, a.local(), 'a blind offline write would remove Beta');
    assert.deepEqual(b.local(), initial);
    assert.match(b.alerts[0], /could not save/i);
    assert.deepEqual(b.status, []);
    options.before = null;
    await b.ctx.mcSettingsUpdateWeek('3');
    assert.equal(cloud.classes[1].week, 3);
    assert.equal(cloud.classes[2].name, 'Beta');
});

test('a late refusal after the wait message keeps the class, its id and its pin', async () => {
    let finish;
    const h = hub({ before: () => new Promise((_resolve, reject) => { finish = reject; }) });
    h.ctx.hubWithTimeout = () => Promise.reject(new Error('timeout'));
    const saving = h.ctx.mcSettingsDeleteClass();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(h.alerts[0], /syncing/i);
    assert.deepEqual(h.local(), initial);
    assert.equal(h.mapping().Alpha, 'C01');
    assert.ok(h.pins.Alpha);
    finish(new Error('denied'));
    await saving;
    assert.match(h.alerts[1], /could not save/i);
    assert.equal(h.selected(), 'Alpha');
});

test('two browsers creating classes from the same list keep both classes and their separate teams', async () => {
    const cloud = { classes: plain(initial) };
    const a = hub({ cloud }), b = hub({ cloud });
    await a.create('Beta');
    await b.create('Gamma');
    assert.deepEqual(cloud.classes.map(c => [c.name, c.specId]),
        [['Default Class', 'C00'], ['Alpha', 'C01'], ['Beta', 'C02'], ['Gamma', 'C03']]);
    assert.deepEqual(b.local(), cloud.classes);
    assert.equal(b.mapping().Gamma, 'C03');
    assert.equal(b.ctx.PseudonymisedIds.getAllMappings().nextClassroomNum, 4);
    assert.equal(b.selected(), 'Gamma');
});

test('deleting the highest class id keeps it retired on a fresh browser, even for the same name', async () => {
    const cloud = { classes: plain(initial) };
    const a = hub({ cloud });
    await a.create('Beta');
    assert.equal(cloud.classes[2].specId, 'C02');
    await a.ctx.mcSettingsDeleteClass();
    assert.deepEqual(cloud.classes, initial);
    const b = hub({ cloud });
    await b.create('Beta');
    assert.equal(cloud.classes[2].specId, 'C03');
    assert.equal(b.mapping().Beta, 'C03');
});

test('a stale create or rename cannot take a name that now belongs to another class', async () => {
    for (const action of ['create', 'rename']) {
        const cloud = { classes: plain(initial) };
        const a = hub({ cloud }), b = hub({ cloud });
        await a.create('Beta');
        await b[action]('BETA');
        assert.deepEqual(cloud.classes, a.local());
        assert.deepEqual(b.local(), a.local());
        assert.equal(b.selected(), 'Alpha');
        assert.deepEqual(b.mapping(), { Alpha: 'C01' });
        assert.match(b.alerts[0], /already exists/i);
    }
});

test('a full class id range leaves no unusable class and takes no id on refusal', async () => {
    const cloud = { classes: [...plain(initial), { name: 'Last', specId: 'C89', week: 1 }] };
    const h = hub({ cloud });
    await h.create('Beta');
    assert.equal(cloud.classes.length, 3);
    assert.equal(h.selected(), 'Alpha');
    assert.deepEqual(h.mapping(), { Alpha: 'C01' });
    assert.match(h.alerts[0], /limit/);
});

for (const [action, apply] of Object.entries({
    week: h => h.ctx.mcSettingsUpdateWeek('2'), level: h => h.ctx.mcSettingsUpdateCefrLevel('A2'),
    scoring: h => h.ctx.mcSettingsUpdateWeights('writing'), time: h => h.ctx.mcSettingsUpdateDeliberation('40'),
    info: h => h.ctx.mcSettingsUpdateInfoMode('shared'), rename: h => h.rename('Beta'), delete: h => h.ctx.mcSettingsDeleteClass()
})) {
    test('a late ' + action + ' confirmation leaves the next class on screen', async () => {
        const h = hub({ before: () => h.ctx.AppState.setSelectedClass('Default Class') });
        h.ctx.mcClassPinnedCondition = () => null;
        await apply(h);
        assert.equal(h.changes[0], 'classes');
        assert.equal(h.selected(), 'Default Class');
        // The line that says the save is on its way belongs to the class it was pressed in.
        const waiting = { rename: ['Saving the new name…'], delete: ['Deleting the class…'] }[action] || [];
        assert.deepEqual(h.status.map(s => s.msg), waiting);
        assert.ok(h.status.every(s => s.selected === 'Alpha'));
    });
}

test('deleting a class cannot end or strand a lesson that began after the question was shown', async () => {
    for (const timing of ['start', 'replace', 'during end']) {
        const h = hub();
        const start = id => vm.runInContext("currentSession = { sessionId: '" + id + "', className: 'Alpha', state: 'active' }", h.ctx);
        if (timing !== 'start') start('first');
        const ended = [];
        h.ctx.mvConfirm = async () => {
            if (timing !== 'during end') start('second');
            return true;
        };
        h.ctx.endSessionForDeletedClass = async () => {
            ended.push(vm.runInContext('currentSession.sessionId', h.ctx));
            if (timing === 'during end') start('second');
            return true;
        };
        await h.ctx.mcSettingsDeleteClass();
        assert.deepEqual(ended, timing === 'during end' ? ['first'] : [], timing);
        assert.deepEqual(h.cloud.classes, initial, timing);
        assert.equal(h.selected(), 'Alpha');
        assert.match(h.status.at(-1).msg, /lesson.*changed/i);
    }
});

test('confirmation of delete belongs to the old class even if another tab reuses the name', async () => {
    const h = hub();
    const newer = plain(initial);
    newer[1].specId = 'C03';
    h.ctx.mvConfirm = async () => {
        h.cloud.classes = newer;
        h.ctx.localStorage.setItem('marsvet-classes', JSON.stringify(newer));
        return true;
    };
    await h.ctx.mcSettingsDeleteClass();
    assert.deepEqual(h.cloud.classes, newer);
    assert.deepEqual(h.local(), newer);
    assert.match(h.status.at(-1).msg, /class.*changed/i);
});

test('the last of several quick changes to one setting stands, also when it takes the first one back', async () => {
    for (const [weeks, expected] of [[['2', '3', '4'], 4], [['3', '1'], 1]]) {
        const h = hub({ before: () => new Promise(ok => setImmediate(ok)) });
        await Promise.all(weeks.map(week => h.ctx.mcSettingsUpdateWeek(week)));
        assert.equal(h.cloud.classes[1].week, expected, weeks.join(', '));
        assert.deepEqual(h.local(), h.cloud.classes);
        assert.deepEqual(h.alerts, [], 'nobody else changed the class');
        assert.equal(h.status.at(-1).msg, 'Set to Week ' + expected);
    }
});

test('changes to different settings made in one moment are all kept', async () => {
    const h = hub({ before: () => new Promise(ok => setImmediate(ok)) });
    h.pins.Alpha = undefined;
    await Promise.all([h.ctx.mcSettingsUpdateWeek('3'), h.ctx.mcSettingsUpdateCefrLevel('A2'), h.ctx.mcSettingsUpdateDeliberation('45')]);
    const { week, cefrLevel, deliberationSeconds } = h.cloud.classes[1];
    assert.deepEqual({ week, cefrLevel, deliberationSeconds }, { week: 3, cefrLevel: 'A2', deliberationSeconds: 45 });
    assert.deepEqual(h.alerts, []);
});

test('a change waits for the one before it even when that one fails', async () => {
    let first = true;
    const h = hub({ before: async () => { if (first) { first = false; denied(); } } });
    await Promise.all([h.ctx.mcSettingsUpdateWeek('2'), h.ctx.mcSettingsUpdateWeek('3')]);
    assert.equal(h.cloud.classes[1].week, 3);
    assert.equal(h.alerts.length, 1);
});

test('a save whose answer is lost on the way is recognised as the hub\u2019s own', async () => {
    const create = hub({ lost: true });
    create.ctx.mcResearchModeOn = () => true;
    create.ctx.mcV2GetSelectedRadio = name => name === 'mc-v2-track' ? 'tourism' : 'AR_SYMMETRIC';
    await create.create('Beta');
    assert.deepEqual(create.alerts, []);
    assert.deepEqual(create.cloud.classes.map(c => c.name), ['Default Class', 'Alpha', 'Beta']);
    assert.ok(create.changes.includes('pins'), 'the new class gets its condition');
    assert.equal(create.selected(), 'Beta');

    const rename = hub({ lost: true });
    await rename.rename('Beta');
    assert.deepEqual(rename.alerts, []);
    assert.equal(rename.cloud.classes[1].name, 'Beta');
    assert.ok(rename.pins.Beta && !rename.pins.Alpha, 'the condition moves to the new name');
    assert.deepEqual(rename.mapping(), { Beta: 'C01' });

    const remove = hub({ lost: true });
    await remove.ctx.mcSettingsDeleteClass();
    assert.deepEqual(remove.alerts, []);
    assert.deepEqual(remove.cloud.classes.map(c => c.name), ['Default Class']);
    assert.ok(!remove.pins.Alpha, 'no later class of the same name inherits the condition');
});

test('pressing Create or Rename twice makes one class and gives no warning', async () => {
    const wait = { before: () => new Promise(ok => setImmediate(ok)) };
    const h = hub(wait);
    h.ctx.mcV2CloseCreateClassModal = () => { h.field('mc-v2-create-class-modal').style.display = 'none'; };
    await Promise.all([h.create('Beta'), h.create('Beta')]);
    assert.deepEqual(h.cloud.classes.map(c => c.name), ['Default Class', 'Alpha', 'Beta']);
    const r = hub(wait);
    await Promise.all([r.rename('Beta'), r.rename('Beta')]);
    assert.deepEqual(r.cloud.classes.map(c => c.name), ['Default Class', 'Beta']);
    for (const run of [h, r]) {
        assert.deepEqual(run.alerts, []);
        assert.ok(!run.status.some(line => line.type === 'error'));
    }
});
