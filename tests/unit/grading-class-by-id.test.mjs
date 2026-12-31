/**
 * The Grading tab lists the reports of the open class, not of every class that
 * has ever had its name.
 *
 * The list was the union of three queries: the codes of the lessons with the
 * class's name, the sessions with that name, and the sessions with its id. A
 * class's id survives a rename and no later class gets it (saveClasses keeps
 * nextClassroomNum), but its name comes back. A teacher who deleted "3A" and
 * made a new "3A" found the old class's reports in the new one, with a Grade
 * button under each. The same went for a class that took the former name of a
 * renamed one.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, withMV } from './source.mjs';

const T = 'teacher-uid';
const HUB = hubSource();
const at = (ms) => ({ toMillis: () => ms });
const ms = (v) => (v && v.toMillis ? v.toMillis() : v && v.getTime ? v.getTime() : v);

/** The database: lessons and sessions, a report in each session, no grade. */
function school() {
    const store = { classSessions: {}, sessions: {}, events: {}, gradingDecisions: {} };
    return {
        store,
        lesson(code, className, classId, teacherId = T) {
            store.classSessions['lesson_' + code] = { classCode: code, className, classId, teacherId };
        },
        report(team, classCode, className, classId, teacherUid = T, savedAt = 1e12) {
            const id = 's_' + team;
            store.sessions[id] = { classCode, className, classId, teacherUid, teamId: 'T_' + team, teamName: team,
                scenarioId: 'hvac-refrigeration-01', savedAt: at(savedAt) };
            store.events['e_' + team] = { eventType: 'writing_submission', sessionId: id, teacherUid, eventId: 'id_' + team,
                timestamp: '2026-11-20T09:00:00Z', data: { locationIndex: 0, responseText: 'Report', wordCount: 1 } };
        },
    };
}

/** The hub's own loader over that database; answers the teams listed for a class. */
function grading(store) {
    const query = (name, filters, order, max) => ({
        where: (f, op, v) => query(name, [...filters, [f, op, v]], order, max),
        orderBy: (f) => query(name, filters, f, max),
        limit: (n) => query(name, filters, order, n),
        get: async () => {
            let rows = Object.entries(store[name]).filter(([, d]) => filters.every(([f, op, v]) =>
                op === '==' ? d[f] === v : op === '>=' ? ms(d[f]) >= ms(v) : v.includes(d[f])));
            if (order) rows.sort((a, b) => ms(b[1][order]) - ms(a[1][order]));
            if (max) rows = rows.slice(0, max);
            return { metadata: {}, docs: rows.map(([id, d]) => ({ id, data: () => ({ ...d }) })) };
        },
    });
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    let open;
    const AppState = { getSelectedClassName: () => open.name, getSelectedClassSpecId: () => open.specId };
    const ctx = {
        console: { log() {}, warn() {}, error(...what) { throw new Error(what.join(' ')); } },
        document: { getElementById: (id) => els[id] || null }, AppState, firebase: { firestore: {} },
        db: { collection: (name) => query(name, []) },
        hubT: (key, fallback) => fallback, mcRenderAnswerMirror: (text) => text, mcScenarioDisplayName: (id) => id,
        window: { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d } },
    };
    withMV(vm.createContext(ctx));
    vm.runInContext(['let _mcGradingLoadGen = 0;',
        HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {')),
        HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0],
        fn(HUB, 'mcLoadPendingSubmissions'), 'this.run = mcLoadPendingSubmissions;'].join('\n'), ctx);
    return async (name, specId) => {
        open = { name, specId };
        await ctx.run();
        return [...els['mc-pending-submissions'].innerHTML.matchAll(/👥 ([^<]+)</g)].map((m) => m[1]).sort();
    };
}

test('a new class with a deleted class\'s name starts without that class\'s reports', async () => {
    const s = school();
    s.lesson('OLD-1', '3A', 'C01');
    s.report('Old team', 'OLD-1', '3A', 'C01');
    const list = grading(s.store);
    assert.deepEqual(await list('3A', 'C02'), [], 'no lesson of the new class yet');
    s.lesson('NEW-1', '3A', 'C02');
    s.report('New team', 'NEW-1', '3A', 'C02', T, 2e12);
    assert.deepEqual(await list('3A', 'C02'), ['New team']);
    // The later load, which reads only the sessions saved since.
    s.report('Second new team', 'NEW-1', '3A', 'C02', T, 3e12);
    s.report('Late old team', 'OLD-1', '3A', 'C01', T, 3e12);
    assert.deepEqual(await list('3A', 'C02'), ['New team', 'Second new team']);
});

test('a renamed class keeps its reports, and the class that takes its former name does not get them', async () => {
    const s = school();
    s.lesson('L-1', '3A', 'C01');
    s.report('Before the rename', 'L-1', '3A', 'C01');
    s.lesson('L-2', '3B', 'C01');
    s.report('After the rename', 'L-2', '3B', 'C01');
    s.lesson('L-3', '3A', 'C02');
    s.report('Of the newer class', 'L-3', '3A', 'C02');
    const list = grading(s.store);
    assert.deepEqual(await list('3B', 'C01'), ['After the rename', 'Before the rename']);
    assert.deepEqual(await list('3A', 'C02'), ['Of the newer class']);
});

test('a report without a class id goes by its lesson, and is not lost when the lesson is not known', async () => {
    const s = school();
    s.lesson('OLD-1', '3A', 'C01');
    s.lesson('NEW-1', '3A', 'C02');
    s.report('Old, no id', 'OLD-1', '3A', null);
    s.report('New, no id', 'NEW-1', '3A', null);
    s.report('No id, no code', null, '3A', null);
    assert.deepEqual(await grading(s.store)('3A', 'C02'), ['New, no id', 'No id, no code']);
});

test('a report that a team of another class wrote in this class\'s lesson is still here to grade', async () => {
    const s = school();
    s.lesson('NEW-1', '3A', 'C02');
    s.report('Phone with a team of the deleted class', 'NEW-1', '3A', 'C01');
    s.report('Team of a colleague\'s class', 'NEW-1', '3A', 'C05');
    assert.deepEqual(await grading(s.store)('3A', 'C02'),
        ['Phone with a team of the deleted class', 'Team of a colleague\'s class']);
});

test('a colleague\'s class with the same name and the same id stays out, and the sandbox goes by its name', async () => {
    const s = school();
    s.lesson('MINE', '3A', 'C01');
    s.report('My team', 'MINE', '3A', 'C01');
    s.lesson('THEIRS', '3A', 'C01', 'colleague-uid');
    s.report('Their team', 'THEIRS', '3A', 'C01', 'colleague-uid');
    s.lesson('BOX', 'Default Class', 'C00');
    s.report('Test Team', 'BOX', 'Default Class', 'verification');
    const list = grading(s.store);
    assert.deepEqual(await list('3A', 'C01'), ['My team']);
    assert.deepEqual(await list('Default Class', 'C00'), ['Test Team']);
});
