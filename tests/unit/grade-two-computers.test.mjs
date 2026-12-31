/**
 * A report graded on two computers: the later save says which grade is there.
 *
 * gradeTeamReport writes one decision for every submission of a team's report,
 * with no look at what is there. With the same list open on the classroom PC and
 * on a laptop, the second save replaced the first grade and nobody learned of it.
 * The save now reads one document, the decision of the report's first submission,
 * and asks when that is neither the grade the form opened with nor one that the
 * same form sent. The rules refuse the read of a decision that does not exist,
 * and offline there is no answer: both save without a question, as before.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, withMV, loadUmd, loadFn, MV_CORE } from './source.mjs';

const HUB = hubSource();
const T = 'teacher-uid';
const DOC_ID = Object.freeze({ fieldPath: '__name__' });
const at = (iso) => ({ toDate: () => new Date(iso) });

/** What both computers share: the class, one team's report in two submissions, no grade. */
function server() {
    const ev = (id, time) => ({ eventType: 'writing_submission', sessionId: 's1', teacherUid: T, eventId: 'id-' + id,
        timestamp: time, data: { locationIndex: 0, responseText: 'Report', wordCount: 1 } });
    return {
        classSessions: { cs1: { className: 'Class A', teacherId: T, classCode: 'MARS-1' } },
        sessions: { s1: { classCode: 'MARS-1', teacherUid: T, teamId: 'team_1', teamName: 'Team 1', scenarioId: 'hvac-refrigeration-01' } },
        events: { first: ev('first', '2026-11-20T09:00:00Z'), second: ev('second', '2026-11-20T09:05:00Z') },
        gradingDecisions: {},
    };
}

/** One computer: the hub's own list loader and grade function over the shared store. */
async function computer(store) {
    const asked = [], toasts = [], docReads = [];
    const say = { row: null, choice: true, offline: false };
    const query = (name, filters) => ({
        where: (field, op, value) => query(name, [...filters, { field, op, value }]),
        get: async () => ({ docs: Object.entries(store[name]).filter(([, d]) => filters.every((f) =>
            f.op === '==' ? d[f.field] === f.value : f.value.includes(d[f.field])))
            .map(([id, d]) => ({ id, exists: true, data: () => ({ ...d }) })) }),
        doc: (id) => ({ id, get: async (opts) => {
            docReads.push([name, id, opts && opts.source]);
            if (say.offline) throw Object.assign(new Error('offline'), { code: 'unavailable' });
            if (!store[name][id]) throw Object.assign(new Error('refused'), { code: 'permission-denied' });
            return { exists: true, metadata: { hasPendingWrites: false }, data: () => ({ ...store[name][id] }) };
        } }),
    });
    const db = {
        collection: (name) => query(name, []),
        batch: () => {
            const sets = [];
            return { set: (ref, data) => sets.push([ref.id, data]),
                commit: async () => {
                    if (say.refuse) throw new Error('refused');
                    for (const [id, data] of sets) store.gradingDecisions[id] = data;
                } };
        },
    };
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    const AppState = { getSelectedClassName: () => 'Class A', getSelectedClassSpecId: () => 'C01' };
    const now = { value: '2026-11-20T10:00:00Z' };
    const ctx = {
        console: { log() {}, warn() {}, error(...what) { if (!say.refuse) throw new Error(what.join(' ')); } }, setTimeout, clearTimeout, AppState, db,
        document: { getElementById: (id) => els[id] || null, querySelector: () => null },
        firebase: {
            firestore: { FieldPath: { documentId: () => DOC_ID }, FieldValue: { serverTimestamp: () => at(now.value) } },
            auth: () => ({ currentUser: { uid: T } }),
        },
        hubT: (key, fallback) => fallback,
        mcRenderAnswerMirror: (text) => text,
        mcScenarioDisplayName: (id) => id,
        mcGradingStudentName: (id) => id,
        mcReopenGradeRows() {},
        mcGradeRow: async (msg, typed) => { say.openedWith = typed; await say.before?.(); return say.row; },
        mvConfirm: async (msg, opts) => { asked.push({ msg, opts }); return say.choice; },
        mvToast: (msg) => toasts.push(msg), mvAlert() {},
        MarsI18n: { formatDateTime: (d) => new Date(d).toISOString() },
    };
    ctx.window = { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d }, MarsI18n: ctx.MarsI18n };
    withMV(vm.createContext(ctx));
    const decl = HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {'));
    const news = HUB.includes('function mcGradeIsNews(') ? fn(HUB, 'mcGradeIsNews') : '';
    vm.runInContext([
        'let _mcGradingLoadGen = 0;', ...HUB.match(/const HUB_(?:SAVE|TEAMS_CHECK)_TIMEOUT_MS = \d+;/g),
        decl, HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0],
        ...['hubErrorText', 'hubAtDayLimit', 'hubSaveRefused', 'hubWithTimeout'].map((name) => fn(HUB, name)), news, fn(HUB, 'mcLoadPendingSubmissions'), fn(HUB, 'gradeTeamReport'),
        'this.load = mcLoadPendingSubmissions;',
    ].join('\n'), ctx);
    await ctx.load();
    return {
        asked, toasts, docReads, say, els,
        async grade(value, note = '', choice = true, time = '2026-11-20T10:00:00Z') {
            now.value = time;
            say.row = { value, note };
            say.choice = choice;
            await ctx.gradeTeamReport('g0');
            await new Promise((r) => setTimeout(r, 5));   // the list is read again after a save
        },
    };
}

test('the later save says which grade is there, since when, and replaces it only when told to', async () => {
    const store = server();
    const pc = await computer(store), laptop = await computer(store);
    await pc.grade('15/20', 'Check the units.', true, '2026-11-20T10:00:00Z');
    assert.equal(pc.asked.length, 0, 'the first grade asks nothing');

    await laptop.grade('17/20', 'Well argued.', true);
    assert.equal(laptop.asked.length, 1);
    const { msg, opts } = laptop.asked[0];
    for (const part of ['Team 1', 'Grade: 15/20', 'Feedback: Check the units.', '2026-11-20T10:00:00.000Z', '17/20']) {
        assert.ok(msg.includes(part), `the question names ${part}`);
    }
    assert.ok(opts.okText && opts.otherText && opts.cancelText);
    assert.equal(store.gradingDecisions.first.grade, '17/20');
    assert.equal(store.gradingDecisions.second.grade, '17/20');
    assert.deepEqual(laptop.docReads, [['gradingDecisions', 'first', 'server']], 'one document, from the server');
});

test('"Keep the saved grade" shows that grade; Cancel leaves everything as it was', async () => {
    for (const choice of [null, false]) {
        const store = server();
        const pc = await computer(store), laptop = await computer(store);
        await pc.grade('15/20', 'Check the units.');
        await laptop.grade('17/20', '', choice);
        assert.equal(laptop.asked.length, 1);
        assert.equal(store.gradingDecisions.first.grade, '15/20');
        assert.deepEqual(laptop.toasts, []);
        assert.equal(/15\/20/.test(laptop.els['mc-graded-submissions'].innerHTML), choice === null);
    }
});

// The other computer graded the report before its second submission came in, so
// the grade stood on the first only, and the card waited as if it had none.
test('"Keep the saved grade" covers a second submission, and the card leaves the waiting list', async () => {
    const store = server();
    const second = store.events.second;
    delete store.events.second;
    const pc = await computer(store);
    store.events.second = second;
    const laptop = await computer(store);   // sees both submissions, no grade yet
    await pc.grade('15/20', 'Check the units.', true, '2026-11-20T10:00:00Z');
    assert.equal(store.gradingDecisions.second, undefined);

    await laptop.grade('17/20', 'Well argued.', null, '2026-11-20T11:00:00Z');
    assert.equal(laptop.asked.length, 1);
    assert.match(laptop.els['mc-graded-submissions'].innerHTML, /15\/20/);
    assert.doesNotMatch(laptop.els['mc-pending-submissions'].innerHTML, /Team 1/, 'the card no longer waits');
    const kept = store.gradingDecisions.second;
    assert.deepEqual([kept.grade, kept.feedback, kept.teacherUid, kept.teamId], ['15/20', 'Check the units.', T, 'team_1']);
    assert.equal(kept.gradedAt.toDate().toISOString(), '2026-11-20T10:00:00.000Z', 'given then, not now');
    assert.equal(store.gradingDecisions.first.grade, '15/20');
    assert.deepEqual(laptop.toasts, []);
});

test('a "Keep" that could not be saved is asked about again, and does not turn into a replacement', async () => {
    const store = server();
    const pc = await computer(store), laptop = await computer(store);
    await pc.grade('15/20');
    laptop.say.refuse = true;
    await laptop.grade('17/20', '', null);
    laptop.say.refuse = false;
    await laptop.grade('17/20', '', null);
    assert.equal(laptop.asked.length, 2);
    assert.equal(store.gradingDecisions.first.grade, '15/20');
});

test('another comment under the same grade is asked about too', async () => {
    const store = server();
    await (await computer(store)).grade('15/20', 'Check the units.');
    const pc = await computer(store), laptop = await computer(store);
    await pc.grade('15/20', 'Check the units and the pressure.');
    await laptop.grade('15/20', '');
    assert.equal(laptop.asked.length, 1);
    assert.match(laptop.asked[0].msg, /and the pressure/);
});

test('no question when nothing changed, for the same grade, or without an answer', async () => {
    const store = server();
    const pc = await computer(store), laptop = await computer(store);
    await pc.grade('15/20', 'Good.');
    await pc.grade('16/20', 'Good.');
    await pc.grade('17/20', 'Better.');
    assert.equal(pc.asked.length, 0, 'the teacher\'s own earlier grades');
    await laptop.grade('17/20', 'Better.');
    assert.equal(laptop.asked.length, 0, 'the other computer saved the very same');

    await pc.grade('12/20');
    laptop.say.offline = true;
    await laptop.grade('18/20');
    assert.equal(laptop.asked.length, 0, 'the server cannot be reached');
    assert.equal(store.gradingDecisions.first.grade, '18/20', 'and the save goes on');
});

test('a new submission of a graded report is no change of the grade', async () => {
    const store = server();
    const second = store.events.second;
    delete store.events.second;
    await (await computer(store)).grade('15/20');
    store.events.second = second;
    const pc = await computer(store);
    await pc.grade('17/20');
    assert.equal(pc.asked.length, 0, 'the 15/20 was there when the list was read');
    assert.equal(store.gradingDecisions.second.grade, '17/20');
});

test('mcGradeIsNews compares the grade and the feedback, and nothing else', () => {
    const news = loadFn(HUB, 'mcGradeIsNews', {});
    const there = { graded: true, grade: '15/20', feedback: '', gradedAt: 1, teamId: 'x' };
    assert.equal(news(there, [{ grade: '15/20', feedback: null }]), false);
    assert.equal(news(there, [{ grade: '14/20', feedback: '' }, { grade: ' 15/20 ' }]), false);
    assert.equal(news(there, [{ grade: null, feedback: null }]), true);
    assert.equal(news(there, [undefined]), true);
    assert.equal(news({ ...there, feedback: 'New' }, [{ grade: '15/20', feedback: '' }]), true);
    assert.equal(news({ teamId: 'x' }, [undefined]), false, 'a document without a grade');
});

// The page's own form (mcGradeRow), which keeps the draft between two attempts.
test('the retry of a save that failed does not ask about its own first attempt', async () => {
    const noop = () => {};
    const settle = () => new Promise((r) => setTimeout(r, 5));
    const asked = [], alerts = [], commits = [];
    let row, there = null;
    const node = () => ({ addEventListener(event, f) { this[event] = f; }, focus: noop, setAttribute: noop });
    const button = { insertAdjacentElement(_, form) { row = form; }, closest: noop, focus: noop };
    const ctx = loadUmd([MV_CORE, 'ar-app/js/pages/hub/controller.js'], {
        fakeDb: {
            collection: () => ({ doc: () => ({ get: async () => ({ exists: !!there, metadata: {}, data: () => there }) }) }),
            batch: () => ({ set: noop, commit: () => new Promise((ok, fail) => commits.push({ ok, fail })) }),
        },
        document: { readyState: 'loading', addEventListener: noop, getElementById: () => null, querySelector: () => button,
            createElement() {
                const kids = {};
                return { ...node(), remove() { row = null; }, querySelector: (key) => kids[key] || (kids[key] = node()) };
            } },
        currentTeacher: { uid: T },
        _mcGradingGroups: { g0: { report: 'first', teamName: 'Team 1', eventIds: ['first'], saved: { grade: null, feedback: null } } },
        setTimeout: noop, clearTimeout: noop, console: { log: noop, error: noop, warn: noop },
        firebase: { auth: () => ({ currentUser: { uid: T } }), firestore: { FieldValue: { serverTimestamp: Date.now } } },
        mvConfirm: async (msg) => { asked.push(msg); return true; }, mvAlert: (msg) => alerts.push(msg), mvToast: noop,
    });
    ctx.mcLoadPendingSubmissions = noop;
    vm.runInContext('db = fakeDb', ctx);
    const save = async (value) => {
        row.querySelector('input').value = value;
        row.querySelector('textarea').value = '';
        row.input();
        row.submit({ preventDefault: noop });
        await settle();
    };
    ctx.gradeTeamReport('g0');
    await save('17/20');
    // It reached the server, and the answer that came back was an error.
    there = { graded: true, grade: '17/20', feedback: '' };
    commits[0].fail(new Error('lost'));
    await settle();
    assert.equal(alerts.length, 1);
    await save('18/20');
    assert.deepEqual(asked, [], 'its own 17/20');
    assert.equal(commits.length, 2);
    // Somebody else's grade is told once, and not again after "Replace".
    there = { graded: true, grade: '9/20', feedback: '' };
    commits[1].fail(new Error('lost'));
    await settle();
    await save('18/20');
    assert.equal(asked.length, 1);
    commits[2].fail(new Error('lost'));
    await settle();
    await save('19/20');
    assert.equal(asked.length, 1);
    assert.equal(commits.length, 4);
});
