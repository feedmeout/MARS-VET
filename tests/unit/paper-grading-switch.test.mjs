/**
 * The paper teacher uses the same grading pane for several stations, teams
 * and classes. Only the record actually loaded into the fields can be saved.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadUmd, MV_CORE } from './source.mjs';

const noop = () => {};
const snapshot = data => ({ exists: !!data, data: () => data });
function pending() {
    let resolve, reject;
    const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    return { promise, resolve, reject };
}

function paper() {
    const fields = {};
    const field = id => fields[id] || (fields[id] = { style: {}, value: '', addEventListener: noop });
    const tally = { value: '', max: '99', getAttribute: name => name === 'data-ppo' ? 'hints_asked' : null };
    const host = field('ppo-fields');
    let html = '';
    Object.defineProperty(host, 'innerHTML', {
        get: () => html, set(value) {
            html = value;
            tally.value = (value.match(/data-ppo="hints_asked"\s+value="(\d*)"/) || [])[1] || '';
        }
    });
    const writes = [], rows = [];
    const teacher = { uid: 'teacher' };
    const db = {
        read: async () => snapshot(null),
        collection: name => ({ doc: id => ({
            get: () => db.read(name, id),
            set: async data => { writes.push({ name, id, data }); if (db.save) await db.save(); }
        }) })
    };
    const ctx = loadUmd([MV_CORE, 'ar-app/js/observer-codes.js', 'ar-app/js/pages/hub/controller.js'], {
        fakeDb: db, currentTeacher: teacher, firebase: { auth: () => ({ currentUser: teacher }) },
        console: { warn: noop, log: noop, error: noop }, setTimeout: noop, clearTimeout: noop,
        document: { readyState: 'loading', getElementById: field, addEventListener: noop,
            querySelectorAll: q => q === '#ppo-fields [data-ppo]' ? [tally] : rows }
    });
    const run = text => vm.runInContext(text, ctx);
    run("db = fakeDb; _ppDoc = { className: 'Alpha', classId: 'C01', students: [], weeks: {} }");
    field('ppo-team').value = 'T001';
    field('ppo-station').value = '1';
    const load = (station, team = 'T001') => {
        field('ppo-station').value = String(station);
        field('ppo-team').value = team;
        return ctx.mcPpoLoad();
    };
    const type = n => { tally.value = String(n); host.oninput(); };
    return { db, field, ctx, run, writes, load, type, tally, rows };
}

test('Save during the station switch cannot put the old tally on the new station', async () => {
    const h = paper();
    h.db.read = async () => snapshot({ hints_asked: 7 });
    await h.load(1);
    assert.equal(h.tally.value, '7');
    const read = pending();
    h.db.read = () => read.promise;
    const arriving = h.load(2);
    await h.ctx.mcPpoSave();
    assert.deepEqual(h.writes, []);
    assert.equal(h.field('ppo-save').disabled, true);
    assert.equal(h.field('ppo-coder').disabled, true);
    read.resolve(snapshot({ hints_asked: 3 }));
    await arriving;
    assert.equal(h.field('ppo-save').disabled, false);
    assert.equal(h.tally.value, '3');
    h.type(4);
    await h.ctx.mcPpoSave();
    assert.equal(h.writes[0].id, 'teacher__C01__T001__W1__S2');
    assert.equal(h.writes[0].data.hints_asked, 4);
});

test('a failed observer read offers retry without replacing the stored codes with empty boxes', async () => {
    const h = paper();
    h.db.read = async () => { throw new Error('offline'); };
    await h.load(1);
    await h.ctx.mcPpoSave();
    assert.deepEqual(h.writes, []);
    assert.match(h.field('ppo-status').textContent, /could not be read/i);
    assert.match(h.field('ppo-fields').innerHTML, /mcPpoLoad\(\)/);
    h.db.read = async () => snapshot({ hints_asked: 9 });
    await h.ctx.mcPpoLoad();
    assert.equal(h.tally.value, '9');
});

test('an earlier team read or save cannot change the status of the visible team', async () => {
    const h = paper();
    const read = pending();
    h.db.read = () => read.promise;
    const first = h.load(1);
    h.db.read = async () => snapshot(null);
    await h.load(1, 'T002');
    const status = h.field('ppo-status');
    assert.match(status.textContent, /Not coded/);
    read.resolve(snapshot({ hints_asked: 9 }));
    await first;
    assert.match(status.textContent, /Not coded/);
    h.type(2);
    const save = pending();
    h.db.save = () => save.promise;
    const saving = h.ctx.mcPpoSave();
    await h.load(1, 'T003');
    save.resolve();
    await saving;
    assert.match(status.textContent, /Not coded/);
    assert.equal(h.tally.value, '');
});

test('a code entered during the write stays visibly unsaved', async () => {
    const h = paper();
    await h.load(1);
    h.type(8);
    const save = pending();
    h.db.save = () => save.promise;
    const saving = h.ctx.mcPpoSave();
    h.type(9);
    save.resolve();
    await saving;
    assert.match(h.field('ppo-status').textContent, /not saved/i);
    assert.equal(h.run('_ppoDirty'), true);
    assert.equal(h.tally.value, '9');
});

function gradingPane(h) {
    const pane = h.field('mc-sub-grading');
    let html = '';
    Object.defineProperty(pane, 'innerHTML', {
        get: () => html, set(value) { html = value; pane.firstChild = {}; }
    });
    h.ctx.mcPpPaint = () => { pane.innerHTML = 'Paper for ' + h.run('_ppDoc.className'); };
    h.ctx.mcClassLabelHtml = name => name;
    h.ctx.mcLoadPendingSubmissions = noop;
    h.ctx.AppState = { getSelectedClassName: () => 'Beta', getSelectedClassSpecId: () => 'C02' };
    return pane;
}

test('a late paper class read cannot replace the grading pane of an app class', async () => {
    const h = paper(), pane = gradingPane(h);
    const read = pending();
    h.db.read = () => read.promise;
    const loading = h.ctx.mcRenderPaperProgress(pane, 'Alpha', 'C01');
    h.ctx.mcRenderGradingSubtab();
    assert.match(pane.innerHTML, /Grading for Beta/);
    read.resolve(snapshot({ classId: 'C01', className: 'Alpha' }));
    await loading;
    assert.match(pane.innerHTML, /Grading for Beta/);
});

test('renaming a class keeps its grades but the name on the book follows the class list', async () => {
    const h = paper(), pane = gradingPane(h);
    h.db.read = async () => snapshot({ classId: 'C01', className: 'Alpha', weeks: { W1: { S001: { note: 'Clear' } } } });
    await h.ctx.mcRenderPaperProgress(pane, 'Tourism', 'C01');
    assert.equal(h.run('_ppDoc.weeks.W1.S001.note'), 'Clear');
    assert.match(pane.innerHTML, /Paper for Tourism/);
});

test('a failed grade book read offers a retry instead of a blank week that can overwrite work', async () => {
    for (const failAt of ['teacher__C01', 'C01']) {
        const h = paper(), pane = gradingPane(h);
        h.db.read = async (_name, id) => {
            if (id === failAt) throw new Error('offline');
            return snapshot(null);
        };
        await h.ctx.mcRenderPaperProgress(pane, 'Alpha', 'C01');
        assert.match(pane.innerHTML, /mcRenderGradingSubtab\(\)/);
        assert.doesNotMatch(pane.innerHTML, /Paper for/);
        h.db.read = async () => snapshot({ students: ['S001'], weeks: { W1: { S001: { grade: '17/20' } } } });
        await h.ctx.mcRenderPaperProgress(pane, 'Alpha', 'C01');
        assert.equal(h.run('_ppDoc.weeks.W1.S001.grade'), '17/20');
    }
});

test('a denied foreign bare id is still ignored for a new paper class', async () => {
    const h = paper(), pane = gradingPane(h);
    h.db.read = async (_name, id) => {
        if (id === 'C01') throw Object.assign(new Error('foreign'), { code: 'permission-denied' });
        return snapshot(null);
    };
    await h.ctx.mcRenderPaperProgress(pane, 'Alpha', 'C01');
    assert.match(pane.innerHTML, /Paper for Alpha/);
});

// Both open books start with the same rows. Firestore updates replace a
// complete field path, while a transaction retries against the latest book.
function openBook(cloud) {
    const h = paper();
    const copy = value => JSON.parse(JSON.stringify(value));
    const set = (_, data) => {
        const weeks = { ...cloud.weeks, ...copy(data).weeks };
        Object.assign(cloud, copy(data), { weeks });
    };
    const update = (_, data) => {
        for (const [path, value] of Object.entries(data)) {
            const parts = path.split('.');
            const last = parts.pop();
            parts.reduce((obj, key) => (obj[key] ||= {}), cloud)[last] = copy(value);
        }
    };
    h.db.batch = () => ({ set, update, commit: async () => {} });
    h.db.runTransaction = async work => work({ get: async () => snapshot(copy(cloud)), set, update });
    const pane = gradingPane(h);
    h.db.read = async () => snapshot(copy(cloud));
    const load = () => h.ctx.mcRenderPaperProgress(pane, 'Alpha', 'C01');
    const inputs = {};
    h.ctx.mcPpPaintGrid = () => {};
    const edit = (student, field, value) => {
        if (!h.rows.length) {
            for (const id of h.run('_ppDoc.students')) {
                const values = h.run('_ppDoc.weeks.W1')[id] || {};
                inputs[id] = Object.fromEntries(['att', 's1', 's2', 'grade', 'note'].map(k => [
                    k, { checked: !!values[k], value: values[k] || '' }
                ]));
                h.rows.push({ getAttribute: () => id, querySelector: css => inputs[id][css.slice(4)] });
            }
        }
        inputs[student][field][typeof value === 'boolean' ? 'checked' : 'value'] = value;
        h.run('_ppDirty.set(_ppWeek, ++_ppEdit); mcPpCollect()');
    };
    return { ...h, load, edit, save: () => h.ctx.mcPpSave() };
}

test('saving attendance keeps another tab’s grades and notes in the same week and still records absences', async () => {
    const cloud = { students: ['S001', 'S002', 'S003'], weeks: { W1: { S001: { grade: '15', note: 'Keep' } } } };
    const a = openBook(cloud), b = openBook(cloud);
    await a.load();
    await b.load();
    a.edit('S001', 'grade', '18/20');
    a.edit('S002', 'note', 'Needs more practice');
    await a.save();
    cloud.weeks.W2 = { S001: { grade: '19' } };
    b.edit('S001', 'att', true);
    b.edit('S001', 'note', '');
    await b.save();
    const rows = cloud.weeks.W1;
    assert.equal(rows.S001.grade, '18/20');
    assert.equal(cloud.weeks.W2.S001.grade, '19');
    assert.equal(rows.S001.att, true);
    assert.equal(rows.S001.note, '');
    assert.equal(rows.S002.note, 'Needs more practice');
    assert.equal(rows.S003.att, false, 'absent students count towards the attendance denominator');
    assert.equal(b.run('_ppDoc.weeks.W1.S001.grade'), '18/20');
});

test('if both tabs changed the same grade the teacher decides before replacing it', async () => {
    const cloud = { students: ['S001'], weeks: { W1: { S001: { grade: '14' } } } };
    const a = openBook(cloud), b = openBook(cloud);
    await a.load();
    await b.load();
    a.edit('S001', 'grade', '17/20');
    await a.save();
    b.edit('S001', 'grade', '15/20');
    const questions = [];
    b.ctx.mvConfirm = async msg => { questions.push(msg); return false; };
    await b.save();
    assert.equal(cloud.weeks.W1.S001.grade, '17/20');
    assert.match(questions[0], /S001/);
    assert.equal(b.run('_ppDoc.weeks.W1.S001.grade'), '15/20');
    assert.ok(b.run('_ppDirty.size'));
    b.ctx.mvConfirm = async () => true;
    await b.save();
    assert.equal(cloud.weeks.W1.S001.grade, '15/20');
    assert.equal(b.run('_ppDirty.size'), 0);
});

test('a grade up to 20 without its scale is saved out of 20, and only once the teacher agrees', async () => {
    const cloud = { students: ['S001', 'S002', 'S003', 'S004'], weeks: { W1: { S004: { grade: '15' } } } };
    const h = openBook(cloud);
    const questions = [];
    await h.load();
    h.edit('S001', 'grade', '17');
    h.edit('S002', 'grade', '8/10');
    h.edit('S003', 'grade', '85');
    h.edit('S004', 'att', true);
    h.ctx.mvConfirm = async msg => { questions.push(msg); return false; };
    await h.save();
    assert.equal(questions.length, 1, 'a 17 must not go in as 17 out of 100 without a word');
    assert.match(questions[0], /S001 · 17 → 17\/20/);
    assert.doesNotMatch(questions[0], /S002|S003|S004/, 'a full grade, one out of 100 and one saved earlier are not asked about');
    assert.equal(cloud.weeks.W1.S001, undefined, 'Cancel saves nothing');
    assert.match(h.field('pp-status').textContent, /not saved/i);
    assert.equal(h.run('_ppDoc.weeks.W1.S001.grade'), '17');
    assert.equal(h.run('_ppDirty.size'), 1);

    h.ctx.mvConfirm = async () => true;
    // The form is painted again with the scale, so the next save reads it there.
    h.ctx.mcPpPaintGrid = () => { h.rows.length = 0; };
    await h.save();
    assert.deepEqual(['S001', 'S002', 'S003', 'S004'].map(id => cloud.weeks.W1[id].grade), ['17/20', '8/10', '85', '15']);
    assert.equal(cloud.weeks.W1.S004.att, true);
    assert.equal(h.run('_ppDirty.size'), 0);

    h.edit('S001', 'grade', '16,5');
    h.ctx.mvConfirm = async msg => { questions.push(msg); return true; };
    await h.save();
    assert.match(questions[1], /16,5 → 16,5\/20/);
    assert.equal(cloud.weeks.W1.S001.grade, '16,5/20');
});

test('saving another student from an old screen cannot put an erased student back in the register', async () => {
    const cloud = { students: ['S001', 'S002'], weeks: { W1: { S001: { grade: '17', note: 'Private' } } } };
    const h = openBook(cloud);
    await h.load();
    h.edit('S002', 'att', true);
    // The erasure removes both the roster entry and the rows, keeping the class.
    cloud.students = ['S002'];
    delete cloud.weeks.W1.S001;
    await h.save();
    assert.deepEqual(cloud.students, ['S002']);
    assert.ok(!cloud.weeks.W1.S001);
    assert.equal(cloud.weeks.W1.S002.att, true);
    assert.ok(!h.run('_ppDoc.weeks.W1.S001'));
    assert.match(h.field('pp-status').textContent, /removed/i);
});

test('a long note stays in the form until the teacher shortens it, including after switching weeks', async () => {
    const cloud = { students: ['S001'], weeks: { W1: { S001: { grade: '17', note: 'Previous note' } } } };
    const h = openBook(cloud);
    const long = 'Σημείωση '.repeat(35);
    await h.load();
    h.edit('S001', 'note', long);
    h.run("_ppWeek = 'W2'");
    h.rows.length = 0;
    await h.save();
    assert.equal(h.run('_ppDoc.weeks.W1.S001.note'), long);
    assert.equal(cloud.weeks.W1.S001.note, 'Previous note');
    assert.match(h.field('pp-status').textContent, /1.*S001.*300/);
    assert.equal(h.run('_ppDirty.size'), 1);
    h.run("_ppWeek = 'W1'");
    h.edit('S001', 'note', long.slice(0, 300));
    await h.save();
    assert.equal(cloud.weeks.W1.S001.note, long.slice(0, 300));
    assert.equal(h.run('_ppDirty.size'), 0);
});

test('Refresh roster distinguishes cached teams and refreshes the observer team list as well as the grid', async () => {
    const h = paper();
    let teams = [{ id: 'T001', name: 'First', members: [{ id: 'S001', name: 'Learner' }] }];
    let ok = false;
    h.ctx.TeamManager = { getAllTeams: () => teams, refreshClassTeamsFromCloud: async () => ({ teams, ok }) };
    await h.load(2);
    h.type(6);
    await h.ctx.mcPpRefreshRoster();
    assert.match(h.field('pp-status').textContent, /could not.*roster/i);
    ok = true;
    teams = [...teams, { id: 'T002', name: 'New team', members: [{ id: 'S002' }] }];
    await h.ctx.mcPpRefreshRoster();
    assert.match(h.field('pp-status').textContent, /updated/i);
    assert.match(h.field('pp-grid').innerHTML, /S002/);
    assert.match(h.field('ppo-team').innerHTML, /New team/);
    assert.equal(h.tally.value, '6');
    assert.equal(h.run('_ppoDirty'), true);
    assert.equal(h.run('_ppoKey.station'), 2);
    assert.equal(h.run('_ppoKey.teamId'), 'T001');
});
