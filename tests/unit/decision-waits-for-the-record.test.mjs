/**
 * The team's decision waits for the team's record. Codex QA on cbcdaba:
 *   - two tabs of one Recorder confirming different answers at once still
 *     logged two decision_made: the second tab's commit was refused by the
 *     rules (keepsTeamAnswer) or lost a lock to the first, and a failed
 *     transaction was taken for "no record", so the page fell back to the old
 *     path and logged its own answer;
 *   - with the connection lost during Confirm, both tabs logged their answers
 *     when it came back;
 *   - an answer confirmed offline after the teacher's Lock or End was sent
 *     when the connection came back;
 *   - a tab whose role had moved answered from a prompt left open.
 * Now a failure is never "no record": the answer is tried again until the
 * record takes it or holds another; the same transaction reads the lesson
 * (locked or ended: nothing is sent) and the student's role claim (moved:
 * nothing is sent).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadMethod, loadUmd, repoSource } from './source.mjs';

const DEC = repoSource('ar-app/js/decision-system.js');
const roleMovedAway = loadMethod(DEC, '_roleMovedAway');

/** A record the test scripts: each transaction runs `script[n]` (a doc set, or an error to throw). */
function scripted({ docs = {}, failures = [], lesson = null, roleDoc = null, sessionOver = false } = {}) {
    let n = 0;
    const writes = [];
    const refOf = (path) => ({ path, get: () => Promise.resolve({ exists: !!docs[path], data: () => docs[path] }) });
    const db = {
        collection: (c) => ({ doc: (id) => refOf(c + '/' + id) }),
        runTransaction: async (fn) => {
            const fail = failures[n++];
            if (fail && !fail.lost) {
                if (fail.land) Object.assign(docs, fail.land);
                throw fail.error;
            }
            const run = async () => {
                const out = await fn({
                    get: async (r) => ({ exists: !!docs[r.path], data: () => docs[r.path] }),
                    set: (r, p) => writes.push([r.path, p]),
                });
                for (const [path, p] of writes.splice(0)) docs[path] = { ...(docs[path] || {}), ...p };
                return out;
            };
            const out = await run();
            if (!fail) return out;
            // Saved, but the reply never came: Firestore runs it again, or
            // gives the error to the page.
            if (fail.land) Object.assign(docs, fail.land);
            if (fail.lost === 'again') return run();
            throw fail.error;
        },
    };
    const seat = loadUmd(['ar-app/js/recorder-seat.js']).MARSVET_RecorderSeat;
    const window = { MARSVET_SESSION_OVER: sessionOver, MARSVET_RecorderSeat: { docId: seat.docId, lessonId: () => 'sess-1' } };
    const DecisionSystem = {
        _liveLessonRef: () => (lesson ? refOf('classSessions/sess-1') : null),
        _roleClaimRef: () => (roleDoc ? { ref: refOf('roleRotationHistory/T001_w2'), studentId: 'S001' } : null),
        _roleMovedAway: roleMovedAway,
    };
    if (lesson) docs['classSessions/sess-1'] = { state: lesson };
    if (roleDoc) docs['roleRotationHistory/T001_w2'] = { roles: roleDoc };
    const fast = (fn) => setTimeout(fn, 0);
    const d = {
        teamId: 'T001', scenarioId: 'tourism-02', locationIndex: 0, currentRole: 'recorder',
        currentDecision: { id: 'dp_primary_failure' },
        _getDb: () => db,
        _heldRoles() { return [this.currentRole]; },
        _teamDecisionDocId: (id) => `T001__tourism-02__${id}`,
    };
    d.claim = loadMethod(DEC, '_claimOfficialAnswer', { setTimeout: fast, window, DecisionSystem });
    return { d, docs, window };
}

const DOC = 'teamDecisions/T001__tourism-02__dp_primary_failure';
const err = (code) => Object.assign(new Error(code), { code });

test('a waiting answer follows the seat at its own station even if the class role stays the same', async () => {
    const r = scripted({
        lesson: 'active', roleDoc: { recorder: 'S001' },
        failures: [{ error: err('unavailable'), land: {
            'teamSeats/T001__tourism-02__sess-1': { seats: { '0': { role: 'critic' } } }
        } }]
    });
    r.d.locationIndex = 1;
    const out = await r.d.claim({ id: 'old' }, { locationIndex: 0 });
    assert.equal(out.stopped, 'seat');
    assert.equal(r.docs[DOC], undefined);
    assert.equal((await r.d.claim({ id: 'new' })).written, true);
});

test('a paired successor can send and an existing answer still wins after a handover', async () => {
    const r = scripted({ lesson: 'active', docs: {
        'teamSeats/T001__tourism-02__sess-1': { seats: { '0': { role: 'narrator' } } }
    } });
    r.d.currentRole = 'navigator';
    r.d._heldRoles = () => ['navigator', 'narrator'];
    assert.equal((await r.d.claim({ id: 'heir' })).written, true);
    r.d.currentRole = 'recorder';
    r.d._heldRoles = () => ['recorder'];
    assert.equal((await r.d.claim({ id: 'old' })).data.optionId, 'heir');
});

test('a live lesson refuses the former Recorder after removal, even when no teammate has answered', async () => {
    const r = scripted({ lesson: 'active', failures: Array.from({ length: 3 }, () => ({ error: err('permission-denied') })) });
    const out = await r.d.claim({ id: 'opt_av_failure' });
    assert.equal(out.stopped, 'denied');
    assert.equal(r.docs[DOC], undefined);
});

test('a commit refused because the other tab\'s answer landed: the team\'s answer is taken, nothing written', async () => {
    const r = scripted({ failures: [{ error: err('permission-denied'), land: { [DOC]: { decisionId: 'dp_primary_failure', optionId: 'opt_av_failure' } } }] });
    const out = await r.d.claim({ id: 'opt_communication_breakdown' });
    assert.equal(out.taken, true);
    assert.equal(out.data.optionId, 'opt_av_failure');
    assert.equal(r.docs[DOC].optionId, 'opt_av_failure');
});

test('a lost lock, or no connection: the answer waits (told once) and goes when the record answers', async () => {
    let told = 0;
    const r = scripted({ failures: [{ error: err('aborted') }, { error: err('unavailable') }, { error: err('unavailable') }] });
    const out = await r.d.claim({ id: 'opt_av_failure' }, { onWait: () => told++ });
    assert.deepEqual(out, { written: true });
    assert.equal(told, 1);
    assert.equal(r.docs[DOC].optionId, 'opt_av_failure');
});

test('the connection back after the other tab answered: the waiting answer finds it taken', async () => {
    const r = scripted({ failures: [{ error: err('unavailable') }, { error: err('unavailable'), land: { [DOC]: { decisionId: 'dp_primary_failure', optionId: 'opt_av_failure' } } }] });
    const out = await r.d.claim({ id: 'opt_communication_breakdown' });
    assert.equal(out.taken, true);
    assert.equal(r.docs[DOC].optionId, 'opt_av_failure');
});

test('an answer that was saved but whose reply got lost is still this phone\'s own', async () => {
    for (const lost of ['again', 'error']) {
        const r = scripted({ lesson: 'active', failures: [{ lost, error: err('unavailable') }] });
        assert.deepEqual(await r.d.claim({ id: 'opt_av_failure' }), { written: true });
        assert.equal(r.docs[DOC].optionId, 'opt_av_failure');
        // Also when the teacher locked the class right after it was saved.
        const locked = scripted({ lesson: 'active', failures: [{ lost, error: err('unavailable'),
            land: { 'classSessions/sess-1': { state: 'locked' } } }] });
        assert.deepEqual(await locked.d.claim({ id: 'opt_av_failure' }), { written: true });
    }
});

test('a page opened after the Confirm knows the answer that was saved as this phone\'s own', async () => {
    // The Recorder pressed Confirm and left the page (or loaded it again)
    // before the reply came. Fails against the unmodified tree.
    const confirmedAt = 1000;
    for (const land of [{}, { 'classSessions/sess-1': { state: 'ended' } }]) {
        const r = scripted({ lesson: 'active' });
        assert.equal((await r.d.claim({ id: 'opt_av_failure' }, { confirmedAt })).written, true);
        Object.assign(r.docs, land);
        const again = await r.d.claim({ id: 'opt_av_failure' }, { confirmedAt, resumed: true });
        assert.deepEqual(again, { written: true }, 'its decision_made is logged by the page that resumes it');
    }
    // Not saved yet: it is sent now. A teammate's answer, or the other tab's, stays theirs.
    const late = scripted({ lesson: 'active' });
    assert.equal((await late.d.claim({ id: 'opt_av_failure' }, { confirmedAt, resumed: true })).written, true);
    assert.equal(late.docs[DOC].optionId, 'opt_av_failure');
    for (const other of [{ submittedByRole: 'critic', updatedAt: 1000 }, { submittedByRole: 'recorder', updatedAt: 1001 }]) {
        const r = scripted({ lesson: 'active', docs: { [DOC]: { decisionId: 'dp_primary_failure', optionId: 'opt_av_failure', ...other } } });
        assert.equal((await r.d.claim({ id: 'opt_av_failure' }, { confirmedAt, resumed: true })).taken, true);
    }
    // The two pages give the same time.
    assert.match(DEC, /await this\._claimOfficialAnswer\(option, \{[\s\S]{0,700}?\bconfirmedAt,\n/);
    assert.match(DEC, /confirmedAt: rec\.confirmedAt, resumed: true/);
});

test('the same option from another tab, before anything was sent here, is still the other tab\'s', async () => {
    const r = scripted({ failures: [{ error: err('unavailable'), land: { [DOC]: {
        decisionId: 'dp_primary_failure', optionId: 'opt_av_failure', submittedByRole: 'recorder', updatedAt: 5 } } }] });
    assert.equal((await r.d.claim({ id: 'opt_av_failure' })).taken, true);
});

test('the lesson locked or ended by the time the answer reaches the record: nothing is sent', async () => {
    for (const state of ['locked', 'ended']) {
        const r = scripted({ lesson: state });
        assert.deepEqual(await r.d.claim({ id: 'opt_av_failure' }), { stopped: state });
        assert.equal(r.docs[DOC], undefined);
    }
    const running = scripted({ lesson: 'active' });
    assert.deepEqual(await running.d.claim({ id: 'opt_av_failure' }), { written: true });
});

test('the role claim no longer gives the student the page\'s role: nothing is sent', async () => {
    const moved = scripted({ roleDoc: { navigator: 'S001', recorder: 'S003' } });
    assert.deepEqual(await moved.d.claim({ id: 'opt_av_failure' }), { roleMoved: true });
    assert.equal(moved.docs[DOC], undefined);
    const held = scripted({ roleDoc: { recorder: 'S001' } });
    assert.deepEqual(await held.d.claim({ id: 'opt_av_failure' }), { written: true });
});

test('the page closed for work while the answer waited: it stops', async () => {
    const r = scripted({ sessionOver: true });
    assert.deepEqual(await r.d.claim({ id: 'opt_av_failure' }), { stopped: 'closed' });
});

test('a role is moved away when the record holds the student elsewhere or gives the role to a teammate, not when it holds nothing of theirs', () => {
    assert.equal(roleMovedAway({ navigator: 'S001' }, 'S001', 'recorder'), true);
    assert.equal(roleMovedAway({ recorder: 'S003' }, 'S001', 'recorder'), true);
    assert.equal(roleMovedAway({ recorder: 'S001' }, 'S001', 'recorder'), false);
    assert.equal(roleMovedAway({}, 'S001', 'recorder'), false);
    assert.equal(roleMovedAway({ narrator: 'S002' }, 'S001', 'recorder'), false);
    // The record holds the role under the device's other id (provisional or
    // final): still the student's own, never a teammate's.
    assert.equal(roleMovedAway({ recorder: 'S001-oppsxp71l' }, ['S004', 'S001-oppsxp71l'], 'recorder'), false);
    assert.equal(roleMovedAway({ navigator: 'S001-oppsxp71l' }, ['S004', 'S001-oppsxp71l'], 'recorder'), true);
});

test('the lesson is read only while its clock runs, from the class link', () => {
    const liveLessonRef = (store) => loadMethod(DEC, '_liveLessonRef', {
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
    });
    const db = { collection: (c) => ({ doc: (id) => ({ path: c + '/' + id }) }) };
    const live = JSON.stringify({ endMs: Date.now() + 60000, sessionId: 'sess-1' });
    const link = JSON.stringify({ sessionId: 'sess-1', scenarioId: 'tourism-02' });
    assert.equal(liveLessonRef({ 'marsvet-live-cache': live, 'marsvet-active-class-session': link })(db).path, 'classSessions/sess-1');
    const spent = JSON.stringify({ endMs: Date.now() - 1, sessionId: 'sess-1' });
    assert.equal(liveLessonRef({ 'marsvet-live-cache': spent, 'marsvet-active-class-session': link })(db), null, 'revision keeps an old link');
    assert.equal(liveLessonRef({})(db), null);
});

test('the role claim is read only in a class lesson on its clock, never in the demo', () => {
    const roleClaimRef = (store, demo = false) => loadMethod(DEC, '_roleClaimRef', {
        localStorage: { getItem: (k) => (k in store ? store[k] : null) },
        sessionStorage: { getItem: (k) => (demo && k === 'marsvet-demo-mode' ? '1' : null) },
        window: {},
    });
    const db = { collection: (c) => ({ doc: (id) => ({ path: c + '/' + id }) }) };
    const claim = JSON.stringify({ docId: 'T001_w2', studentId: 'S001' });
    const live = JSON.stringify({ endMs: Date.now() + 60000 });
    const out = roleClaimRef({ 'marsvet-role-claim': claim, 'marsvet-live-cache': live })(db);
    assert.equal(out.ref.path, 'roleRotationHistory/T001_w2');
    assert.deepEqual(out.studentId, ['S001']);
    assert.equal(roleClaimRef({ 'marsvet-role-claim': claim })(db), null, 'no lesson clock');
    assert.equal(roleClaimRef({ 'marsvet-role-claim': claim, 'marsvet-live-cache': live }, true)(db), null, 'the demo');
});

test('selectOption: the decision time is the Confirm; a stopped or moved answer goes back to the options and logs nothing', () => {
    const at = DEC.indexOf('async selectOption(option, buttonElement) {');
    const body = DEC.slice(at, DEC.indexOf('\n    }\n', at));
    assert.match(body, /if \(window\.MARSVET_SESSION_OVER === true\) \{\s*return;\s*\}/);
    const confirmed = body.indexOf('const confirmedAt = Date.now();');
    const claim = body.indexOf('await this._claimOfficialAnswer(option, {');
    const stopped = body.indexOf('if (claim && (claim.stopped || claim.roleMoved)) {');
    const feedback = body.indexOf('this.showFeedback(option);');
    const logged = body.indexOf('trackDecisionWithConsensus(');
    assert.ok(confirmed > 0 && confirmed < claim && claim < stopped && stopped < feedback && feedback < logged);
    assert.match(body, /lastEntry\.decidedAt = confirmedAt;/);
    assert.match(body.slice(stopped, feedback), /this\.renderOptions\(this\.currentDecision\.options\);[\s\S]*return;/);
});

// ── a reload while the answer waits (Codex QA on ff5ef7b) ──────────────────

function resumer({ rec, claimOut = { written: true }, role = 'recorder', lessonNow = 'sess-1' } = {}) {
    const store = new Map();
    if (rec) store.set('marsvet-pending-team-answer', JSON.stringify(rec));
    if (lessonNow) store.set('marsvet-live-cache', JSON.stringify({ endMs: Date.now() + 60000, sessionId: lessonNow }));
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const logged = [];
    const claims = [];
    const d = {
        teamId: 'T001', scenarioId: 'tourism-02', currentRole: role, locationIndex: 0,
        decisionPoints: { dp_primary_failure: { id: 'dp_primary_failure', options: [{ id: 'opt_av_failure', points: 0 }, { id: 'opt_x', points: 10 }] } },
        _claimOfficialAnswer: async (option, opts) => { claims.push([option.id, opts.decision.id, opts.locationIndex]); return claimOut; },
        _logResumedAnswer: (r, dec, opt) => logged.push([r.confirmedAt, dec.id, opt.id]),
    };
    const DecisionSystem = { PENDING_ANSWER_KEY: 'marsvet-pending-team-answer' };
    d._pendingAnswers = loadMethod(DEC, '_pendingAnswers', { localStorage, DecisionSystem });
    d._keepPendingAnswers = loadMethod(DEC, '_keepPendingAnswers', { localStorage, DecisionSystem });
    d._savePendingAnswer = loadMethod(DEC, '_savePendingAnswer', { localStorage, DecisionSystem });
    d._clearPendingAnswer = loadMethod(DEC, '_clearPendingAnswer', { localStorage, DecisionSystem });
    d.resume = loadMethod(DEC, '_resumePendingAnswer', { localStorage, DecisionSystem });
    return { d, store, logged, claims };
}

const REC = { v: 1, teamId: 'T001', scenarioId: 'tourism-02', locationIndex: 0, decisionId: 'dp_primary_failure',
    optionId: 'opt_av_failure', role: 'recorder', confirmedAt: 1000, triggered: 400, votes: { navigator: 'opt_x' }, lesson: 'sess-1' };

test('a reload keeps the first confirmation at each station', async () => {
    const r = resumer({ rec: REC });
    const d = r.d;
    d.currentDecision = d.decisionPoints.dp_primary_failure;
    d._savePendingAnswer({ id: 'opt_x' }, 1500, 0);
    d.currentDecision = d.decisionPoints.next = { id: 'next', options: [{ id: 'second' }] };
    d.locationIndex = 1;
    d._savePendingAnswer({ id: 'second' }, 2000, 0);
    await d.resume();
    assert.deepEqual(r.claims, [['opt_av_failure', 'dp_primary_failure', 0], ['second', 'next', 1]]);
    assert.deepEqual(r.logged, [[1000, 'dp_primary_failure', 'opt_av_failure'], [2000, 'next', 'second']]);
    assert.equal(r.store.has('marsvet-pending-team-answer'), false);
});

test('finishing an earlier answer leaves the one confirmed in another tab during the wait', async () => {
    const r = resumer({ rec: REC });
    const first = r.d.resume();
    r.d.currentDecision = r.d.decisionPoints.next = { id: 'next', options: [{ id: 'second' }] };
    r.d.locationIndex = 1;
    r.d._savePendingAnswer({ id: 'second' }, 2000, 0);
    await first;
    await r.d.resume();
    assert.deepEqual(r.logged, [[1000, 'dp_primary_failure', 'opt_av_failure'], [2000, 'next', 'second']]);
});

test('a reload in the same lesson: the waiting answer goes through the same checks and is logged once, as of its Confirm', async () => {
    const r = resumer({ rec: REC });
    await r.d.resume();
    assert.deepEqual(r.claims, [['opt_av_failure', 'dp_primary_failure', 0]]);
    assert.deepEqual(r.logged, [[1000, 'dp_primary_failure', 'opt_av_failure']]);
    assert.equal(r.store.has('marsvet-pending-team-answer'), false);
});

test('the page of the Confirm is still open and has logged the answer: the second tab does not log it again', async () => {
    const r = resumer({ rec: REC });
    const claim = r.d._claimOfficialAnswer;
    r.d._claimOfficialAnswer = (...a) => { r.store.delete('marsvet-pending-team-answer'); return claim(...a); };
    await r.d.resume();
    assert.equal(r.claims.length, 1);
    assert.deepEqual(r.logged, []);
});

/**
 * Two tabs of one Recorder on one phone, over one storage and one record: the
 * first has pressed Confirm and waits, the second opens and resumes the answer.
 * Each transaction runs again when the other tab's commit came first. The
 * first case below fails against the unmodified tree: both tabs logged.
 */
async function twoTabs({ firstCommits, storageFull = false, other = null, dropped = false }) {
    const store = new Map([['marsvet-live-cache', JSON.stringify({ endMs: Date.now() + 60000, sessionId: 'sess-1' })]]);
    const localStorage = { getItem: (k) => store.get(k) ?? null, removeItem: (k) => store.delete(k),
        setItem: (k, v) => { if (storageFull) throw new Error('QuotaExceededError'); store.set(k, String(v)); } };
    const docs = {}, logged = [];
    let commits = 0;
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const refOf = (path) => ({ path, get: async () => ({ exists: !!docs[path], data: () => docs[path] }) });
    const tab = (name, commitMs) => {
        const db = { collection: (c) => ({ doc: (id) => refOf(c + '/' + id) }), runTransaction: async (fn) => {
            for (;;) {
                const writes = [], seen = commits;
                const out = await fn({ get: async (r) => { await wait(5); return { exists: !!docs[r.path], data: () => docs[r.path] }; }, set: (r, p) => writes.push([r.path, p]) });
                if (!writes.length) return out;
                await wait(commitMs);
                if (seen !== commits) continue;
                commits++;
                for (const [path, p] of writes) docs[path] = { ...(docs[path] || {}), ...p };
                await wait(20);   // the reply on a slow line
                return out;
            }
        } };
        const DecisionSystem = { PENDING_ANSWER_KEY: 'marsvet-pending-team-answer', _liveLessonRef: () => null, _roleClaimRef: () => null, _lessonPausesSeen: () => 0 };
        const window = { LA: { trackDecisionWithConsensus: (e) => logged.push([name, e.selectedOption]) }, dispatchEvent() {} };
        const point = { id: 'dp_primary_failure', options: [{ id: 'opt_av_failure', points: 10 }, { id: 'opt_x', points: 0 }] };
        const d = {
            teamId: 'T001', scenarioId: 'tourism-02', currentRole: 'recorder', locationIndex: 0, currentDecision: point, decisionPoints: { [point.id]: point },
            decisionHistory: [{ decisionId: point.id, triggered: 400 }], optionsElement: { querySelectorAll: () => [] }, shown: [],
            _getDb: () => db, _heldRoles: () => ['recorder'], _teamDecisionDocId: (id) => `T001__tourism-02__${id}`,
            _researchWithdrawn: () => false, _discussHoldActive: () => false, _styledConfirm: async () => true, getText: (t) => t, stopTimer() {},
            _finalizeGateNote() {}, showFeedback(o) { this.shown.push(o.id); }, recordVote() {}, getVotingPattern: () => null, checkConsensus: () => ({}),
            _applyRemoteAnswer(data) { this.shown.push(data.optionId); }, _logResumedAnswer: (r, dec, o) => logged.push([name, o.id]),
        };
        for (const m of ['selectOption', '_claimOfficialAnswer', '_pendingAnswers', '_keepPendingAnswers', '_savePendingAnswer', '_clearPendingAnswer', '_resumePendingAnswer']) {
            d[m] = loadMethod(DEC, m, { localStorage, DecisionSystem, window, CustomEvent: class {}, DISCUSSION_WINDOW_SECONDS: 30 });
        }
        return d;
    };
    const first = tab('first', firstCommits ? 1 : 15), second = tab('second', firstCommits ? 15 : 1);
    if (other) store.set('marsvet-pending-team-answer', JSON.stringify({ ...REC, optionId: other }));
    const button = { classList: { add() {} }, setAttribute() {}, style: {} };
    await Promise.all([first.selectOption(first.currentDecision.options[0], button), 
        // Dropped: the app's page in the other tab, as the lesson stops (app.js), sends and logs nothing.
        wait(1).then(() => (dropped ? localStorage.removeItem('marsvet-pending-team-answer') : second._resumePendingAnswer()))]);
    return { logged, shown: first.shown, answer: docs[DOC]?.optionId, left: store.has('marsvet-pending-team-answer') };
}

test('two tabs that both send the waiting answer log it once, whichever reaches the record first', async () => {
    for (const firstCommits of [true, false]) {
        const r = await twoTabs({ firstCommits });
        assert.equal(r.answer, 'opt_av_failure');
        assert.equal(r.logged.length, 1, JSON.stringify(r.logged));
        assert.deepEqual(r.shown, ['opt_av_failure'], 'the tab of the Confirm shows the answer');
        assert.equal(r.left, false);
    }
});

test('an answer that no other tab logged is logged by its own page', async () => {
    // The phone's storage is full: the second tab knows nothing of the answer.
    assert.deepEqual((await twoTabs({ firstCommits: true, storageFull: true })).logged, [['first', 'opt_av_failure']]);
    // Lock or End, right after the answer was saved.
    assert.deepEqual((await twoTabs({ firstCommits: true, dropped: true })).logged, [['first', 'opt_av_failure']]);
    // An earlier Confirm of another option still waits when this one is sent.
    assert.deepEqual((await twoTabs({ firstCommits: true, other: 'opt_x' })).logged, [['first', 'opt_av_failure']]);
});

test('the team\'s answer there, a pause, the end or a moved role by then: nothing is logged', async () => {
    for (const claimOut of [{ taken: true, data: {} }, { stopped: 'locked' }, { stopped: 'ended' }, { roleMoved: true }]) {
        const r = resumer({ rec: REC, claimOut });
        await r.d.resume();
        assert.deepEqual(r.logged, [], JSON.stringify(claimOut));
        assert.equal(r.store.has('marsvet-pending-team-answer'), false);
    }
});

test('another lesson, or none running: the waiting answer is stale and dropped, never sent', async () => {
    for (const lessonNow of ['sess-2', null]) {
        const r = resumer({ rec: REC, lessonNow });
        await r.d.resume();
        assert.deepEqual(r.claims, []);
        assert.equal(r.store.has('marsvet-pending-team-answer'), false);
    }
});

test('an answer the teacher added to the question waits until their story has come', async () => {
    const r = resumer({ rec: { ...REC, optionId: 'opt_added' } });
    await r.d.resume();
    assert.deepEqual(r.claims, []);
    assert.equal(r.store.has('marsvet-pending-team-answer'), true, 'the page starts with the ready story');
    r.d.decisionPoints.dp_primary_failure.options.push({ id: 'opt_added' });
    await r.d.resume();
    assert.deepEqual(r.claims, [['opt_added', 'dp_primary_failure', 0]]);
    assert.equal(r.store.has('marsvet-pending-team-answer'), false);
});

test('a page of another role or team waits it out: nothing sent, the answer kept for its own page', async () => {
    const r = resumer({ rec: REC, role: 'navigator' });
    await r.d.resume();
    assert.deepEqual(r.claims, []);
    assert.equal(r.store.has('marsvet-pending-team-answer'), true);
});

test('the answer is kept while it waits, and let go on any outcome on the page', () => {
    const at = DEC.indexOf('async selectOption(option, buttonElement) {');
    const body = DEC.slice(at, DEC.indexOf('\n    }\n', at));
    // Saved at the Confirm, before the claim (44e6407: saved at the first
    // failed try, it waited out the database's own retries, and a reload in
    // that time lost it), and let go after it, whatever it gave.
    assert.match(body, /waiting = this\._savePendingAnswer\(option, confirmedAt, pausesSeen\);\s*const claim = \(typeof this\._claimOfficialAnswer === 'function'\)[\s\S]*\}\) : null;\s*this\._clearPendingAnswer\(waiting\);/);
    assert.ok(!/onWait: \(\) => \{[^}]*_savePendingAnswer/.test(body), 'not first at the wait');
    assert.match(methodBodyOf('setTeamContext'), /if \(this\.teamId\) this\._resumePendingAnswer\(\);/);
});

test('the resumed answer\'s decision_made carries the same fields as the Confirm\'s', () => {
    const keysOf = (src) => {
        const at = src.indexOf('trackDecisionWithConsensus({');
        const obj = src.slice(at, src.indexOf('});', at));
        return [...obj.matchAll(/^\s{16,24}(\w+):/gm)].map((m) => m[1]).sort();
    };
    const select = DEC.slice(DEC.indexOf('async selectOption(option, buttonElement) {'));
    const resumed = DEC.slice(DEC.indexOf('    _logResumedAnswer(rec, decision, option) {'));
    assert.deepEqual(keysOf(resumed), keysOf(select));
});

test('the measures are taken at the Confirm: time to consensus and the discussion\'s length', () => {
    const now = loadMethod(DEC, '_now');
    assert.equal(now.call({ _clockAt: 1234 }), 1234);
    assert.ok(Math.abs(now.call({}) - Date.now()) < 50);
    const at = DEC.indexOf('async selectOption(option, buttonElement) {');
    const body = DEC.slice(at, DEC.indexOf('\n    }\n', at));
    assert.match(body, /this\._clockAt = confirmedAt;\s*let votingPattern = null;[\s\S]*finally \{\s*this\._clockAt = null;/);
    assert.match(methodBodyOf('checkConsensus'), /result\.timeToConsensusMs = this\._now\(\) - this\.votingStartTime;/);
    assert.match(methodBodyOf('getVotingPattern'), /Math\.round\(\(this\._now\(\) - this\.discussionStartTime\) \/ 1000\)/);
});

function methodBodyOf(name) {
    const at = DEC.indexOf('\n    ' + name + '(');
    return DEC.slice(at, DEC.indexOf('\n    }\n', at));
}

test('a resumed answer is never silent: the AR page tells the Recorder it was sent', () => {
    const resumed = DEC.slice(DEC.indexOf('    _logResumedAnswer(rec, decision, option) {'));
    assert.match(resumed.slice(0, resumed.indexOf('\n    }\n')), /remote: false, resumed: true,/);
    const page = repoSource('ar-app/js/pages/scene-viewer/controller.js');
    assert.match(page, /if \(d\.resumed && d\.option\) \{\s*showHeadChip\(t\('sentChip'\)/);
    assert.match(page, /sentChip: 'Your answer \{opt\}, confirmed earlier, was sent to the team'/);
    assert.match(page, /sentChip: 'Η απάντησή σου \{opt\}/);
});

// ── a pause the device missed (Codex QA on ff5ef7b) ────────────────────────

test('a pause the page had not seen at its Confirm: nothing is sent, whether the class is still paused or going on again', async () => {
    const r = scripted({ lesson: 'active' });
    r.docs['classSessions/sess-1'].pausedCount = 2;
    assert.deepEqual(await r.d.claim({ id: 'opt_av_failure' }, { pausesSeen: 1 }), { stopped: 'paused-meanwhile' });
    assert.equal(r.docs[DOC], undefined);
    const seen = scripted({ lesson: 'active' });
    seen.docs['classSessions/sess-1'].pausedCount = 2;
    assert.deepEqual(await seen.d.claim({ id: 'opt_av_failure' }, { pausesSeen: 2 }), { written: true }, 'every pause seen');
    const none = scripted({ lesson: 'active' });
    assert.deepEqual(await none.d.claim({ id: 'opt_av_failure' }, { pausesSeen: 0 }), { written: true }, 'no pause at all');
});

test('the pauses a page has seen: its own follow of the lesson or the app\'s lesson cache, whichever saw more', () => {
    const seen = (win, cache) => loadMethod(DEC, '_lessonPausesSeen', {
        window: win, localStorage: { getItem: (k) => (k === 'marsvet-live-cache' && cache ? JSON.stringify(cache) : null) },
    })();
    assert.equal(seen({}, null), 0);
    assert.equal(seen({ MARSVET_LESSON_PAUSES: 2 }, { pausedCount: 1 }), 2);
    assert.equal(seen({}, { pausedCount: 3 }), 3);
});

test('a Lock counts the pause; the app\'s cache and the AR page keep the count they saw; the Confirm carries it', () => {
    const hub = repoSource('ar-app/js/pages/hub/controller.js');
    assert.match(hub, /state: SESSION_STATES\.LOCKED,\s*lockedAt: lockedAt,[\s\S]{0,400}pausedCount: firebase\.firestore\.FieldValue\.increment\(1\)/);
    const dash = repoSource('ar-app/teacher-dashboard/dashboard.js');
    assert.match(dash, /state: 'locked',[\s\S]{0,120}pausedCount: firebase\.firestore\.FieldValue\.increment\(1\),\s*lockedAt: lockedAt/);
    const app = repoSource('ar-app/app.js');
    assert.match(app, /pausedCount: Number\(live\.pausedCount\) \|\| 0/);
    const guardSrc = repoSource('ar-app/js/ar-session-guard.js');
    assert.match(guardSrc, /window\.MARSVET_LESSON_PAUSES = Math\.max\(Number\(window\.MARSVET_LESSON_PAUSES\) \|\| 0, Number\(s\.pausedCount\) \|\| 0\);/);
    const at = DEC.indexOf('async selectOption(option, buttonElement) {');
    const body = DEC.slice(at, DEC.indexOf('\n    }\n', at));
    assert.match(body, /const pausesSeen = DecisionSystem\._lessonPausesSeen\(\);/);
    assert.match(body, /\{\s*pausesSeen,\s*onWait:/);
    assert.match(body, /this\._savePendingAnswer\(option, confirmedAt, pausesSeen\);/);
    const resume = DEC.slice(DEC.indexOf('    async _resumePendingAnswer() {'));
    assert.match(resume.slice(0, resume.indexOf('\n    }\n')), /pausesSeen: \(typeof rec\.pausesSeen === 'number'\) \? rec\.pausesSeen : undefined,/);
});
