/**
 * The Grading tab does not say "No written report yet" when the server gave no answer.
 *
 * On a line that is down or slower than ten seconds, Firestore answers a read
 * from the page's own copy instead of failing. On a computer that never opened
 * the class the copy is empty, and the teacher read that no team had written a
 * report. Now the lists say that they could not be loaded. A class that has no
 * report on the server says so as before, and reports kept on the computer
 * still show without a line.
 *
 * Fails against the unmodified tree: 2 of 4 (the other two hold what stays).
 *
 * The page's copy may hold some of the reports only: in a trial lesson on
 * 1 January 2027 a slow line listed 12 of 14 with no word. The lists now say
 * that some may be missing. Fails against the tree before that: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, withMV } from './source.mjs';

const HUB = hubSource();
const T = 'teacher-uid';
const DOC_ID = Object.freeze({ fieldPath: '__name__' });
const SESSIONS = { s1: { classCode: 'MARS-1', className: 'Class A', teacherUid: T, teamId: 'team_1', teamName: 'Team 1', scenarioId: 'hvac-refrigeration-01' } };
const EVENTS = { e1: { eventType: 'writing_submission', sessionId: 's1', teacherUid: T, eventId: 'id-1',
    timestamp: '2026-11-20T09:00:00Z', data: { locationIndex: 0, responseText: 'Report', wordCount: 1 } } };

async function grading(store, fromCache) {
    const query = (name, filters) => ({
        where: (field, op, value) => query(name, [...filters, { field, op, value }]),
        get: async () => {
            const rows = Object.entries(store[name] || {}).filter(([, d]) => filters.every((f) =>
                f.op === '==' ? d[f.field] === f.value : f.value.includes(d[f.field])));
            return { metadata: { fromCache }, docs: rows.map(([id, d]) => ({ id, exists: true, data: () => d })) };
        },
    });
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    const AppState = { getSelectedClassName: () => 'Class A', getSelectedClassSpecId: () => 'C01' };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { getElementById: (id) => els[id] || null },
        AppState, db: { collection: (name) => query(name, []) },
        firebase: { firestore: { FieldPath: { documentId: () => DOC_ID } } },
        hubT: (k, f) => f,
        mcRenderAnswerMirror: (t) => t,
        mcScenarioDisplayName: (id) => id,
        window: { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d } },
    };
    withMV(vm.createContext(ctx));
    const decl = HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {'));
    const escapeFn = HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0];
    vm.runInContext(`let _mcGradingLoadGen = 0;\n${decl}\n${escapeFn}\n${fn(HUB, 'mcLoadPendingSubmissions')}\nthis.run = mcLoadPendingSubmissions;`, ctx);
    await ctx.run();
    return els['mc-pending-submissions'].innerHTML;
}

test('no answer and nothing on the computer: the lists were not loaded', async () => {
    const html = await grading({}, true);
    assert.match(html, /could not be loaded/);
    assert.doesNotMatch(html, /No writing submissions/);
});

test('no answer for the reports of a lesson the computer knows: not loaded either', async () => {
    assert.match(await grading({ sessions: SESSIONS }, true), /could not be loaded/);
});

test('the server has none: the tab says so', async () => {
    assert.match(await grading({}, false), /No writing submissions/);
    assert.match(await grading({ sessions: SESSIONS }, false), /No writing submissions/);
});

test('reports kept on the computer still show without a line', async () => {
    assert.match(await grading({ sessions: SESSIONS, events: EVENTS }, true), /Team 1/);
});

test('and the list says that some may be missing', async () => {
    assert.match(await grading({ sessions: SESSIONS, events: EVENTS }, true), /role="status"[^>]*>The connection is slow or lost\. Some reports may be missing/);
});

test('a list the server answered says no such thing', async () => {
    const html = await grading({ sessions: SESSIONS, events: EVENTS }, false);
    assert.match(html, /Team 1/);
    assert.doesNotMatch(html, /connection is slow/);
});
