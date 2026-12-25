/**
 * A lesson says which week of the class it belongs to, and it starts after a
 * week that is still being saved.
 *
 * The roles of a lesson are the class week's. Start did not say the week, and
 * did not wait for a new one that was on its way to the server. So the phones
 * of one team could take their roles from two weeks' records: those that had
 * the lesson before the class's new week, and those that joined after the
 * teacher had moved the class on. Each record had its own free seats, and the
 * team two Recorders. (The phone's half: new-week-asks-for-a-role.test.mjs.)
 *
 * Fails against the unmodified tree: 5 of 6.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLesson } from './session-start.mjs';
import { repoSource, loadMethod } from './source.mjs';

const record = (week, fromCache = false) => async () => ({
    metadata: { fromCache }, data: () => ({ classes: [{ specId: 'C02', week: 5 }, { specId: 'C01', week }] }) });

test('Start sends the week the class has on the server', async () => {
    const run = startLesson({ classRecord: record(2) });
    await run.p;
    assert.equal(run.published[0].week, 2);
});

test('training is a week too', async () => {
    const run = startLesson({ classRecord: record(0) });
    await run.p;
    assert.equal(run.published[0].week, 0);
});

test('with no answer, or only the browser\'s copy, the lesson starts and says no week', async () => {
    for (const classRecord of [record(2, true), async () => { throw new Error('offline'); }, () => new Promise(() => {})]) {
        const run = startLesson({ classRecord });
        await run.p;
        assert.equal(run.published.length, 1);
        assert.equal('week' in run.published[0], false);
    }
});

test('a week that is still being saved is saved first', async () => {
    let saved;
    const saveClasses = () => {};
    saveClasses.running = new Promise((done) => { saved = done; }).finally(() => { saveClasses.running = null; });
    let week = 1;
    const run = startLesson({ saveClasses, classRecord: () => record(week)() });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(run.published.length, 0);
    week = 2;
    saved(true);
    await run.p;
    assert.equal(run.published[0].week, 2);
});

test('a save that hangs on a bad line does not hold the lesson back', async () => {
    const saveClasses = () => {};
    saveClasses.running = new Promise(() => {});
    const run = startLesson({ saveClasses, classRecord: record(1) });
    const late = await Promise.race([run.p.then(() => 'started'), new Promise((r) => setTimeout(() => r('still waiting'), 2000))]);
    assert.equal(late, 'started');
    assert.equal(run.published[0].week, 1, 'the week every phone has');
});

test('the live page\'s Start sends it as well', async () => {
    const published = [];
    const db = {
        collection: (name) => ({
            doc: (id) => ({ id, get: async () => (name === 'teacherClasses' ? record(3)() : null) }),
            where: () => ({ get: async () => ({ docs: [] }) }),
        }),
        batch: () => ({ update() {}, set: (ref, data) => published.push(data), commit: async () => {} }),
    };
    const noop = () => {};
    const dashboard = { db, teacherScope: { uid: 'teacher' }, WRITE_TIMEOUT_MS: 50, _withTimeout: (p) => p,
        _resolveTeacherClass: () => ({ name: 'A' }), _resolveScenarioForClass: () => 's', _resolveClassId: () => 'C01',
        _generateClassCode: noop, _shownClassName: (n) => n, showSessionCodePopup: noop, _sessionWrite: async (write) => { await write(); return true; }, _persistLocalSessionRecord: noop, _refreshClassSessionCutoff: noop, _watchClassSessionDoc: noop,
        _armSessionAutoLock: noop, updateSessionLockUI: noop, renderSpatialMarkers: noop, addActivityItem: noop, showToast: noop, _toast: noop };
    await loadMethod(repoSource('ar-app/teacher-dashboard/dashboard.js'), 'startNewSession', { window: {}, mvAlert: noop })
        .call(dashboard);
    assert.equal(published[0].week, 3);
});
