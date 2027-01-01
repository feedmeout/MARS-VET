/**
 * Grading suggests a grade only where the app had right answers to compare with.
 *
 * The check of a free text looks for words of the role cards in it. Grading
 * showed the share it found as "Auto-grade suggestion: 50/100 (estimate — no
 * answer key)" and put it into the grade box, where one tap records it as the
 * team's grade. It says nothing about how good the text is: in the trial lesson
 * of 1 January 2027 two sound reports of 41 and 51 words were offered 0 and 50.
 * And in the Same tool study only the class without scaffolding writes free
 * text, so only one of the two groups would have been graded from that number.
 *   1. A free text: "none", no number, and the box opens empty.
 *   2. A form compared with its answer key: the number and its breakdown.
 *   3. A report with nothing in it: 0, and the reason.
 *   4. A check that could not run (`unvalidated`): "none", as before.
 *
 * Fails against the unmodified tree: 2 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, withMV } from './source.mjs';

const T = 'teacher-uid';
const NONE = 'none — the report could not be auto-checked. Grade it by hand.';

/** Grading with one report and the app's check of it, by the hub's own loader: the card's text and what the grade box opens with. */
async function card(check, { wordCount = 51 } = {}) {
    const event = (id, eventType, data) => ({
        eventId: id, sessionId: 'sess_1', participantId: 'S001', userId: 'u-1', teacherUid: T, classSessionId: 'session_1',
        teamId: 'T001', eventType, timestamp: '2027-01-01T10:30:00.000Z', data: { locationIndex: 0, ...data },
    });
    const text = wordCount ? 'The compressor short cycles because the condenser coil is dirty.' : '';
    const docs = {
        classSessions: { c: { className: 'HVAC 2B', teacherId: T, classCode: 'MARS-1' } },
        sessions: { sess_1: {
            participantId: 'S001', userId: 'u-1', teacherUid: T, teamId: 'T001', teamName: 'Rovers', role: 'recorder',
            scenarioId: 'hvac-refrigeration-05', classId: 'C01', className: 'HVAC 2B', classCode: 'MARS-1',
            condition: 'AR_ASYMMETRIC_UNSCAFFOLDED', weekNumber: 5, startTime: '2027-01-01T10:00:00.000Z', endTime: '2027-01-01T10:40:00.000Z',
        } },
        events: {
            report: event('report', 'writing_submission', { responseText: text, userText: text, responseLength: text.length, wordCount,
                timeSpentSeconds: 400, recorderStudentId: 'S001', teamId: 'T001', pendingSubmissionId: 'T001__hvac-refrigeration-05__loc0' }),
            check: event('check', 'cases_info_integration_validation', check),
        },
        gradingDecisions: {},
    };
    const rows = (name, filters) => Object.entries(docs[name] || {})
        .filter(([, d]) => filters.every(([f, op, v]) => (op === '==' ? d[f] === v : op === 'in' && v.includes(d[f]))))
        .map(([id, d]) => ({ id, exists: true, data: () => structuredClone(d) }));
    const query = (name, filters = []) => ({
        where: (f, op, v) => query(name, [...filters, [f, op, v]]), orderBy: () => query(name, filters), limit: () => query(name, filters),
        get: async () => ({ metadata: { fromCache: false }, docs: rows(name, filters) }),
    });
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    const AppState = { getSelectedClassName: () => 'HVAC 2B', getSelectedClassSpecId: () => 'C01' };
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, document: { getElementById: (id) => els[id] || null },
        AppState, db: { collection: (name) => query(name) }, firebase: { firestore: {} },
        hubT: (k, f) => f, mcRenderAnswerMirror: (t) => t, mcScenarioDisplayName: (id) => id, mcGradingStudentName: (id) => id,
        window: { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d } },
    };
    withMV(vm.createContext(ctx));
    const HUB = hubSource();
    const reads = HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {'));
    const escapeFn = HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0];
    vm.runInContext(`let _mcGradingLoadGen = 0;\n${reads}\n${escapeFn}\n${fn(HUB, 'mcLoadPendingSubmissions')}\nthis.run = mcLoadPendingSubmissions;`, ctx);
    await ctx.run();
    const groups = Object.values(ctx.window._mcGradingGroups);
    assert.equal(groups.length, 1, 'one card');
    return {
        text: els['mc-pending-submissions'].innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '),
        box: groups[0].suggested,
    };
}

test('a free text gets no number, and the grade box opens empty', async () => {
    // What cases-framework.js logs for a report without a form: a share of the
    // role cards' words, and no `graded`. The two of the trial lesson, and a full one.
    for (const [score, integrationMatched] of [[0.5, 2], [0, 0], [1, 4]]) {
        const { text, box } = await card({ score, answerMatchVersion: 2, integrationMatched, integrationTotal: 4 });
        assert.ok(text.includes('Auto-grade suggestion: ' + NONE), text);
        assert.doesNotMatch(text, /\d+\/100|Roles integrated|estimate/);
        assert.equal(box, '');
    }
});

test('answers compared with the answer key get their number and what it is made of', async () => {
    const { text, box } = await card({ score: 0.75, graded: 'answers', factualCorrect: 6, factualTotal: 8,
        openEarned: 2, openTotal: 3, integrationMatched: 3, integrationTotal: 4 });
    assert.match(text, /Auto-grade suggestion: 75\/100 /);
    assert.match(text, /Facts 6\/8 · Open 2\/3 · Roles integrated 3\/4/);
    assert.doesNotMatch(text, /none —|nothing was written/);
    assert.equal(box, '75');
});

test('a report with nothing in it is 0, and the card says why', async () => {
    const empty = { score: 0, guarded: true, integrationMatched: 0, integrationTotal: 0 };
    const { text, box } = await card(empty, { wordCount: 0 });
    assert.match(text, /Auto-grade suggestion: 0\/100 \(nothing was written\)/);
    assert.equal(box, '0');
    // The check also stops early at a text of a few words: that is a text.
    const few = await card(empty, { wordCount: 7 });
    assert.ok(few.text.includes(NONE));
    assert.equal(few.box, '');
});

test('a check that could not run gives none, whatever its capped score', async () => {
    for (const graded of [undefined, 'answers']) {
        const { text, box } = await card({ score: 0.5, unvalidated: true, graded });
        assert.ok(text.includes(NONE));
        assert.doesNotMatch(text, /\d+\/100/);
        assert.equal(box, '');
    }
});
