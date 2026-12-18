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
import { loadMethod, repoSource } from './source.mjs';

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
            if (fail) {
                if (fail.land) Object.assign(docs, fail.land);
                throw fail.error;
            }
            const out = await fn({
                get: async (r) => ({ exists: !!docs[r.path], data: () => docs[r.path] }),
                set: (r, p) => writes.push([r.path, p]),
            });
            for (const [path, p] of writes.splice(0)) docs[path] = { ...(docs[path] || {}), ...p };
            return out;
        },
    };
    const window = { MARSVET_SESSION_OVER: sessionOver };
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
        _teamDecisionDocId: (id) => `T001__tourism-02__${id}`,
    };
    d.claim = loadMethod(DEC, '_claimOfficialAnswer', { setTimeout: fast, window, DecisionSystem });
    return { d, docs, window };
}

const DOC = 'teamDecisions/T001__tourism-02__dp_primary_failure';
const err = (code) => Object.assign(new Error(code), { code });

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
