/**
 * A grade and the team's written feedback belong to the report until the
 * teacher cancels or the server confirms the whole batch. g0 can be reused.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadUmd, MV_CORE } from './source.mjs';

const noop = () => {};
const tick = () => new Promise(resolve => setImmediate(resolve));
function grading() {
    const teacher = { uid: 'teacher' };
    const sets = [], alerts = [], successes = [];
    let done, row;
    const fakeDb = {
        collection: () => ({ doc: id => id }),
        batch: () => ({
            set: (id, data) => sets.push({ id, data }),
            commit: () => new Promise((ok, fail) => { done = { ok, fail }; })
        })
    };
    const node = () => ({ addEventListener(event, fn) { this[event] = fn; }, focus: noop, setAttribute: noop });
    const button = { insertAdjacentElement(_, form) { row = form; }, closest: noop, focus: noop };
    const document = {
        readyState: 'loading', addEventListener: noop,
        getElementById: () => null, querySelector: () => button,
        createElement() {
            const children = {};
            return { ...node(), remove: () => { row = null; }, querySelector: key => children[key] || (children[key] = node()) };
        }
    };
    const group = { report: 'first', teamName: 'Group 1', eventIds: ['second', 'first'] };
    const ctx = loadUmd([MV_CORE, 'ar-app/js/pages/hub/controller.js'], {
        fakeDb, document, currentTeacher: teacher, _mcGradingGroups: { g0: group },
        setTimeout: noop, clearTimeout: noop, console: { log: noop, error: noop, warn: noop },
        firebase: { auth: () => ({ currentUser: teacher }), firestore: { FieldValue: { serverTimestamp: Date.now } } },
        mvConfirm: async () => false, mvAlert: msg => alerts.push(msg), mvToast: msg => successes.push(msg)
    });
    ctx.mcLoadPendingSubmissions = noop;
    vm.runInContext('db = fakeDb', ctx);
    function save(value = '17/20') {
        row.querySelector('input').value = value;
        row.querySelector('textarea').value = 'Check the pressure first.';
        row.input();
        row.submit({ preventDefault: noop });
    }
    return { ctx, group, sets, alerts, successes, save, row: () => row, done: () => done };
}

test('a refused batch puts the grade and feedback back for retry', async () => {
    const h = grading();
    const first = h.ctx.gradeTeamReport('g0');
    h.save();
    await tick();
    h.done().fail(new Error('refused'));
    await first;
    assert.equal(h.alerts.length, 1);
    assert.equal(h.successes.length, 0);
    assert.ok(h.row());
    assert.equal(h.row().querySelector('input').value, '17/20');
    assert.equal(h.row().querySelector('textarea').value, 'Check the pressure first.');
    assert.ok(h.ctx.hubUnsaved().length);
    h.save();
    await tick();
    h.done().ok();
    await tick();
    assert.equal(h.successes.length, 1);
    assert.equal(h.ctx.hubUnsaved().length, 0);
    assert.deepEqual(h.sets.map(w => w.id), ['second', 'first', 'second', 'first']);
});

test('refusing the inferred scale keeps the note while the teacher corrects the number', async () => {
    const h = grading();
    const first = h.ctx.gradeTeamReport('g0');
    h.save('17');
    await first;
    assert.equal(h.sets.length, 0);
    assert.ok(h.row());
    assert.equal(h.row().querySelector('textarea').value, 'Check the pressure first.');
    h.row().querySelector('[data-act="cancel"]').click();
    assert.equal(h.ctx.hubUnsaved().length, 0);
});

test('after timeout the old report keeps its draft until the real result, even if another class uses g0', async () => {
    for (const success of [true, false]) {
        const h = grading();
        h.ctx.hubWithTimeout = promise => { promise.catch(noop); return Promise.reject(new Error('timeout')); };
        const first = h.ctx.gradeTeamReport('g0');
        h.save();
        await first;
        assert.match(h.alerts[0], /keep the tab open/i);
        assert.ok(h.ctx.hubUnsaved().length);
        h.ctx._mcGradingGroups = { g0: { report: 'other', teamName: 'Group 2', eventIds: ['other'] } };
        if (success) h.done().ok();
        else h.done().fail(new Error('refused'));
        await tick();
        assert.equal(h.row(), null, 'g0 belongs to another class');
        h.ctx._mcGradingGroups = { g0: h.group };
        h.ctx.mcReopenGradeRows();
        if (success) assert.equal(h.row(), null);
        else assert.equal(h.row().querySelector('textarea').value, 'Check the pressure first.');
    }
});
