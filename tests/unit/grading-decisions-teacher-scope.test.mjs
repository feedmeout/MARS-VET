/**
 * The grading readers ask for the teacher's own decisions, the way
 * firestore.rules requires.
 *
 * The rule gives a teacher only the `gradingDecisions` stamped with their own
 * `teacherUid` (an admin reads everything), and rules are not filters, so every
 * reader asks for its own:
 *   hub.html mcLoadPendingSubmissions   reads by doc id, `documentId() in` chunks
 *       of the class's event ids. Rules judge document by document, and an
 *       ungraded report has no decision doc, so the chunk would be refused whole
 *       and the Grading tab would say "Submissions could not be loaded".
 *   teacher-dashboard.html fetchManualTeamGrades / loadSubmissions
 *       An unfiltered `collection('gradingDecisions').get()` is refused outright
 *       for a non-admin: the gradebook CSV would lose every hand-entered grade and
 *       the Grades & Submissions tab would show graded reports as ungraded.
 * The fake Firestore below serves gradingDecisions with the outcomes
 * tests/firestore-rules/grading-teacher-scope.test.mjs measures on the emulator;
 * that suite is the proof, and the unit suite runs the real page functions against
 * it. The other collections are served without a policy.
 *
 * The writer is asserted too: gradeTeamReport's batch must stamp the signed-in
 * teacher's uid on every decision, because the create rule refuses one without it
 * and a refused grade is a lost one.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const TD = read('ar-app/analytics/teacher-dashboard.html');
const FS_SRC = read('ar-app/analytics/firebase-service.js');

/** Brace-match a function out of the source, skipping strings AND comments. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

const A = 'teacher-a-uid';
const B = 'teacher-b-uid';
const ADMIN = 'admin-uid';

// ── the fake Firestore ──────────────────────────────────────────────────────

/** What firebase.firestore.FieldPath.documentId() returns here. */
const DOC_ID = Object.freeze({ fieldPath: '__name__' });

function denied() {
    const err = new Error('Missing or insufficient permissions.');
    err.code = 'permission-denied';
    return err;
}

/**
 * gradingDecisions as the rule answers it (grading-teacher-scope.test.mjs):
 * an admin reads anything; a teacher's by-id query passes only when every
 * named doc exists and is theirs; any other teacher query must carry
 * where('teacherUid','==',their uid).
 */
function decisionsAllowed(caller, filters, docs) {
    if (caller.isAdmin) return true;
    const byId = filters.find((f) => f.field === DOC_ID && f.op === 'in');
    if (byId) return byId.value.every((id) => docs[id] && docs[id].teacherUid === caller.uid);
    return filters.some((f) => f.field === 'teacherUid' && f.op === '==' && f.value === caller.uid);
}

function matches(id, d, f) {
    const v = f.field === DOC_ID ? id : d[f.field];
    if (f.op === '==') return v === f.value;
    if (f.op === 'in') return f.value.includes(v);
    throw new Error(`fake Firestore: unsupported op ${f.op}`);
}

function fakeDb(store, caller) {
    const reads = [];
    const query = (name, filters) => ({
        where: (field, op, value) => query(name, [...filters, { field, op, value }]),
        doc: (id) => ({
            get: async () => {
                const d = (store[name] || {})[id];
                return { exists: !!d, id, data: () => d };
            },
        }),
        get: async () => {
            reads.push({ name, filters });
            const docs = store[name] || {};
            if (name === 'gradingDecisions' && !decisionsAllowed(caller, filters, docs)) throw denied();
            const rows = Object.entries(docs).filter(([id, d]) => filters.every((f) => matches(id, d, f)));
            return { docs: rows.map(([id, d]) => ({
                id, exists: true, data: () => d,
                metadata: { hasPendingWrites: name === 'gradingDecisions' && id === caller.pending },
            })) };
        },
    });
    return { reads, collection: (name) => query(name, []) };
}

/** The hub's decision doc, field for field (gradeTeamReport). */
const decision = (teacherUid, over = {}) => ({
    graded: true, grade: '85/100', feedback: 'Clear sequence.', team: 'Team 1',
    scenarioId: 'hvac-refrigeration-01', locationIndex: 0, gradedBy: 'a@school.gr',
    teacherUid, teamId: 'team_1', ...over,
});

// ── the hub's Grading tab ───────────────────────────────────────────────────

// With the signed-in teacher it waits for (direct arrival from the live
// dashboard's "Open grading", Codex QA on 9a5aa64).
const LOAD_FN = lift(HUB, 'async function mcSignedInTeacherUid() {') + '\n'
    + lift(HUB, 'async function mcLoadPendingSubmissions() {');
// The cards carry each group id in a data attribute, escaped by the page's
// mcV2Escape (its regex literals hold quotes, so it is cut by its indentation,
// not brace-matched).
const ESCAPE_FN = HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0];

/**
 * Teacher A's class: two teams, one report each. Team 1's is graded, Team 2's
 * is not — so it has no decision doc, which is what sank the by-id read. A
 * colleague's decision sits in the same collection.
 */
function hubStore() {
    const ev = (sessionId, ts) => ({
        eventType: 'writing_submission', sessionId, teacherUid: A, participantId: 'S00' + sessionId.slice(-1),
        eventId: 'id-' + sessionId, timestamp: ts, data: { locationIndex: 0, responseText: 'Report ' + sessionId, wordCount: 2 },
    });
    return {
        classSessions: { cs1: { className: 'Class A', teacherId: A, classCode: 'MARS-1' } },
        sessions: {
            s1: { classCode: 'MARS-1', teacherUid: A, teamId: 'team_1', teamName: 'Team 1', scenarioId: 'hvac-refrigeration-01' },
            s2: { classCode: 'MARS-1', teacherUid: A, teamId: 'team_2', teamName: 'Team 2', scenarioId: 'hvac-refrigeration-01' },
        },
        events: { evt_1: ev('s1', '2026-10-30T09:00:00Z'), evt_2: ev('s2', '2026-10-30T09:05:00Z') },
        gradingDecisions: {
            evt_1: decision(A),
            evt_other: decision(B, { grade: '10/100', team: 'Team 2', teamId: 'team_b2' }),
        },
    };
}

async function runGradingTab(caller) {
    const db = fakeDb(hubStore(), caller);
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    const errors = [];
    const AppState = { getSelectedClassName: () => 'Class A', getSelectedClassSpecId: () => 'C01' };
    const ctx = {
        console: { log() {}, warn() {}, error: (...a) => errors.push(a.join(' ')) },
        document: { getElementById: (id) => els[id] || null },
        AppState,
        db,
        firebase: { firestore: { FieldPath: { documentId: () => DOC_ID } } },
        hubT: (key, fallback) => fallback,
        mcRenderAnswerMirror: (text) => `<pre>${text}</pre>`,
        // The page names a scenario "Week N · Title" (hub.html); its id here.
        mcScenarioDisplayName: (id) => id,
        // And the submitter by name outside a study (hub.html); the id here.
        mcGradingStudentName: (id) => id,
    };
    ctx.window = {
        AppState,
        currentTeacher: { uid: caller.uid, isAdmin: caller.isAdmin },
        MarsErasure: { keep: (docs) => docs },
    };
    withMV(vm.createContext(ctx));
    vm.runInContext(`let _mcGradingLoadGen = 0;\nlet _mcGradingReads = null;\nconst MC_GRADING_REUSE_MS = 600000;\nconst _mcGradingSessions = new Map();\nconst MC_GRADING_SESSIONS_MARGIN_MS = 120000;\n${ESCAPE_FN}\n${LOAD_FN}\nthis.run = mcLoadPendingSubmissions;`, ctx);
    await ctx.run();
    return {
        pending: els['mc-pending-submissions'].innerHTML,
        graded: els['mc-graded-submissions'].innerHTML,
        errors,
        decisionReads: db.reads.filter((r) => r.name === 'gradingDecisions'),
    };
}

test('a teacher\'s Grading tab loads, with the graded report under its grade', async () => {
    const r = await runGradingTab({ uid: A, isAdmin: false });
    assert.deepEqual(r.errors, [], 'the pane must load, not report an error');
    assert.ok(!/could not be loaded/.test(r.pending), 'no "Submissions could not be loaded"');
    assert.match(r.graded, /Team 1/);
    assert.match(r.graded, /85\/100/, 'the teacher\'s own grade must come back');
    assert.match(r.graded, /· you/);
    assert.doesNotMatch(r.graded, /a@school\.gr/);
    assert.match(r.pending, /Team 2/, 'the ungraded report stays pending');
    assert.match(r.pending, /Grade team report/);
    assert.ok(!/10\/100/.test(r.pending + r.graded), 'a colleague\'s decision never reaches the pane');
});

// Found 25 Dec 2026: a closed row under Graded named the team and its grade only, so the two
// reports of one team looked alike until each was opened. Fails without the change (the story
// and the station stood in the part that opens).
test('a closed row under Graded names the story and the station', async () => {
    const r = await runGradingTab({ uid: A, isAdmin: false });
    const closed = r.graded.match(/<summary[\s\S]*?<\/summary>/)[0].replace(/<!--[\s\S]*?-->/g, '');
    assert.match(closed, /Team 1/);
    assert.match(closed, /Scenario: hvac-refrigeration-01 \| Station: 1 \| 2 words/);
    assert.match(closed, /85\/100/);
    assert.equal((r.graded.match(/Station: 1/g) || []).length, 1, 'and does not say it twice when it is opened');
});

test('refreshing offline keeps a locally echoed grade out of Graded until it lands', async () => {
    const r = await runGradingTab({ uid: A, isAdmin: false, pending: 'evt_1' });
    assert.deepEqual(r.errors, []);
    assert.doesNotMatch(r.graded, /Team 1|85\/100/);
    assert.match(r.pending, /Team 1/);
    assert.match(r.pending, /Grade not confirmed/);
    assert.equal((r.pending.match(/Grade team report/g) || []).length, 1, 'only Team 2 can be graded');
});

test('and it asks for the teacher\'s own decisions, the shape the rule accepts', async () => {
    const r = await runGradingTab({ uid: A, isAdmin: false });
    assert.equal(r.decisionReads.length, 1, 'one decisions read per load');
    assert.deepEqual(r.decisionReads[0].filters, [{ field: 'teacherUid', op: '==', value: A }]);
});

// ── the analytics dashboard ─────────────────────────────────────────────────

/** FirebaseService's real scope resolution, over the fake. */
function firebaseService(db, uid, isAdmin) {
    const body = [
        lift(FS_SRC, 'async resolveTeacherScope()'),
        lift(FS_SRC, 'async _scopedCollection(name)'),
    ].join(',\n');
    const methods = new Function('sessionStorage', 'console', `return ({ ${body} });`)(
        { getItem: () => null }, { warn() {} });
    return Object.assign(Object.create(methods), {
        db, auth: { currentUser: { uid, isAnonymous: false } },
        _authReady: Promise.resolve(), _teacherScopePromise: null,
    });
}

function dashboardStore(caller) {
    return {
        teachers: { [caller.uid]: { activated: true, isAdmin: caller.isAdmin } },
        gradingDecisions: {
            evt_a: decision(caller.uid),
            evt_b: decision(B, { grade: '42/100' }),
            // Written before the stamp existed.
            evt_legacy: { graded: true, grade: '70/100', team: 'Team 9', gradedBy: 'old@school.gr' },
        },
    };
}

/** Run one dashboard function's body with the page's globals faked. */
async function runDashboard(signature, caller, extra = {}) {
    const db = fakeDb(dashboardStore(caller), caller);
    const fn = lift(TD, signature);
    const inner = fn.slice(fn.indexOf('{') + 1, fn.lastIndexOf('}'));
    const window = { FirebaseService: firebaseService(db, caller.uid, caller.isAdmin) };
    const firebase = {
        apps: [{}],
        firestore: () => db,
        auth: () => ({ currentUser: { uid: caller.uid } }),
    };
    const names = ['window', 'firebase', 'console', ...Object.keys(extra)];
    const run = new Function(...names, `return (async () => { ${inner} })();`);
    const result = await run(window, firebase, { warn() {}, log() {} }, ...Object.values(extra));
    return { result, db };
}

test('a teacher\'s gradebook export keeps their hand-entered grades', async () => {
    const { result: byTeam, db } = await runDashboard(
        'async function fetchManualTeamGrades() {', { uid: A, isAdmin: false });
    assert.ok(byTeam.has('id:team_1'), 'the read was refused and the grade lost');
    assert.equal(byTeam.get('id:team_1').grade, '85/100', 'only the teacher\'s own grade');
    assert.equal(byTeam.get('id:team_1').conflict, false, 'a colleague\'s "Team 1" is not merged in');
    assert.ok(!byTeam.has('Team 9'), 'an unstamped decision is the admin\'s to see, not a teacher\'s');
    const reads = db.reads.filter((r) => r.name === 'gradingDecisions');
    assert.deepEqual(reads.map((r) => r.filters), [[{ field: 'teacherUid', op: '==', value: A }]]);
});

test('an admin\'s export is unchanged: their own decisions and the legacy ones', async () => {
    // The admin still reads the whole collection, and the export's own
    // client-side filter still drops a colleague's decisions.
    const { result: byTeam, db } = await runDashboard(
        'async function fetchManualTeamGrades() {', { uid: ADMIN, isAdmin: true });
    assert.deepEqual([...byTeam.keys()].sort(), ['Team 9', 'id:team_1']);
    assert.equal(byTeam.get('id:team_1').grade, '85/100');
    assert.equal(byTeam.get('Team 9').grade, '70/100', 'legacy decisions stay in the admin\'s export');
    const reads = db.reads.filter((r) => r.name === 'gradingDecisions');
    assert.deepEqual(reads.map((r) => r.filters), [[]], 'unscoped, as before');
});

test('the Grades & Submissions tab overlays the teacher\'s own grade', async () => {
    let rendered = null;
    const allData = [{
        session: { sessionId: 's1', teamName: 'Team 1', role: 'recorder', scenarioId: 'hvac-refrigeration-01' },
        events: [{ id: 'evt_a', eventId: 'E-A', eventType: 'writing_submission',
            timestamp: '2026-10-30T09:00:00Z', data: { responseText: 'Report', wordCount: 1 } }],
    }];
    await runDashboard('async function loadSubmissions() {', { uid: A, isAdmin: false }, {
        gatherAllSessionData: async () => allData,
        renderSubmissions: (subs) => { rendered = subs; },
    });
    assert.equal(rendered.length, 1);
    assert.equal(rendered[0].teacherGrade, '85/100',
        'a graded report must not come back with a "Grade" button, as if untouched');
});

// ── the writer ──────────────────────────────────────────────────────────────

test('every decision the hub writes carries the signed-in teacher\'s uid', async () => {
    // The create rule's condition, enforced by the fake batch: a decision
    // without the caller's own uid is refused, exactly as the server refuses
    // it — and a refused grade is a lost one.
    const sets = [];
    const toasts = [];
    let prompts = 0;
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout, Promise,
        hubT: (key, fallback) => fallback,
        // One row: the grade and the feedback together (R18).
        mcGradeRow: async () => (++prompts, { value: '90/100', note: 'Well argued.' }),
        mvAlert: () => {},
        mvToast: (msg) => toasts.push(msg),
        mcLoadPendingSubmissions: () => {},
        firebase: {
            firestore: { FieldValue: { serverTimestamp: () => 'TS' } },
            auth: () => ({ currentUser: { uid: A } }),
        },
        db: {
            collection: (c) => ({ doc: (id) => ({ path: `${c}/${id}` }) }),
            batch: () => ({
                set: (ref, data) => sets.push({ path: ref.path, data }),
                commit: async () => {
                    if (!sets.every((s) => s.data.teacherUid === A)) throw denied();
                },
            }),
        },
    };
    ctx.window = {
        _mcGradingGroups: { g1: { teamName: 'Team 1', teamId: 'team_1', eventIds: ['evt_1', 'evt_1b'], suggested: '' } },
        currentTeacher: { uid: A, email: 'a@school.gr' },
    };
    withMV(vm.createContext(ctx));
    vm.runInContext([
        HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0],
        lift(HUB, 'function hubWithTimeout(promise, ms)'),
        lift(HUB, 'async function gradeTeamReport(gid)'),
        'this.run = gradeTeamReport;',
    ].join('\n'), ctx);
    await ctx.run('g1');
    assert.deepEqual(sets.map((s) => s.path), ['gradingDecisions/evt_1', 'gradingDecisions/evt_1b']);
    assert.deepEqual(toasts, ['Team report graded.'], 'the batch must be accepted');
});
