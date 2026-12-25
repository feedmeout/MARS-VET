/**
 * One student in two tabs, one outcome. Codex QA on 9a5aa64:
 *   3. Two tabs of one Recorder on the writing page logged two
 *      writing_submission and two location_consensus events at one End;
 *      a tab on the review and one on Team Setup logged a submission and a
 *      session_expired_no_submission for the same station.
 *   4. A tab that entered the lesson as the Recorder stayed in it after the
 *      student took the Navigator in a second tab: both private clues.
 *   6. Two tabs of one Recorder confirmed different answers 20 ms apart:
 *      two decision_made events and two scores, one team record.
 * A browser that is killed leaves its tab's mark behind, and for 70 s a page
 * opened again at the lesson's end left the report to a tab that was gone: it
 * asks whether the tab is still open.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, methodBody, repoSource } from './source.mjs';

const APP = appSource();
const TIMER = repoSource('ar-app/js/session-timer.js');
const DEC = repoSource('ar-app/js/decision-system.js');

// ── 3. the end, across tabs ────────────────────────────────────────────────

/** One tab of a browser whose storage is `store`; `tabs`, the open ones, hear what another writes there. */
function tab(store, { id, writing = false, station = 'hvac-01__loc0', lesson = 'sess-1', scenario = { id: 'hvac-01' }, tabs = [], wait } = {}) {
    const hears = [];
    tabs.push(hears);
    const localStorage = {
        get length() { return store.size; },
        key: (i) => [...store.keys()][i],
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => {
            store.set(k, String(v));
            for (const other of tabs) if (other !== hears) other.forEach((fn) => fn({ key: k }));
        },
        removeItem: (k) => store.delete(k),
    };
    const screen = { classList: { contains: () => writing } };
    const document = { getElementById: (x) => (x === 'writing-screen' ? screen : null) };
    const window = { addEventListener: (type, fn) => { if (type === 'storage') hears.push(fn); } };
    const scope = { localStorage, document, window, setInterval() {}, setTimeout: wait };
    const app = {
        _tabId: id,
        currentScenario: scenario,
        currentLocationIndex: 0,
        _liveSession: { sessionId: lesson },
        _teamChannelKey: () => 'team_1',
        _teamDraftId: () => 'team_1__hvac-01__loc0',
        _draftLocationKey: () => station,
        _readActiveScenario: () => ({ scenarioId: 'hvac-01', locationIndex: 0 }),
    };
    for (const m of ['_tabKey', '_noteTabState', '_otherTabWritingHere', '_askOtherTabs', '_takeEndCapture', '_endCaptureTakenElsewhere']) {
        app[m] = loadMethod(APP, m, scope);
    }
    app.killed = () => { hears.length = 0; };
    return app;
}

test('3. two tabs on the writing page: the first takes the end capture, the second sends nothing', () => {
    const store = new Map();
    const a = tab(store, { id: 'a', writing: true });
    const b = tab(store, { id: 'b', writing: true });
    assert.equal(a._takeEndCapture(), true);
    assert.equal(b._endCaptureTakenElsewhere(), true);
    assert.equal(b._takeEndCapture(), false);
    assert.equal(a._takeEndCapture(), true, 'the taker keeps it');
});

test('3. a tab off the writing page leaves the station to a tab on it, and logs nothing', () => {
    const store = new Map();
    const a = tab(store, { id: 'a', writing: true });
    const b = tab(store, { id: 'b', writing: false, scenario: null });
    a._noteTabState();
    b._noteTabState();
    assert.equal(b._otherTabWritingHere(), true, 'B on Team Setup sees A writing at the station it would capture');
    assert.equal(a._otherTabWritingHere(), false, 'A is the one on the page');
});

test('3. a closed tab, another station, another team, or a record older than 70 s does not count', () => {
    const store = new Map();
    const b = tab(store, { id: 'b', writing: false });
    store.set('marsvet-tab-x', JSON.stringify({ at: Date.now(), writing: true, station: 'hvac-01__loc1', team: 'team_1' }));
    store.set('marsvet-tab-y', JSON.stringify({ at: Date.now(), writing: true, station: 'hvac-01__loc0', team: 'team_2' }));
    store.set('marsvet-tab-z', JSON.stringify({ at: Date.now() - 71000, writing: true, station: 'hvac-01__loc0', team: 'team_1' }));
    assert.equal(b._otherTabWritingHere(), false);
});

test('3. a tab says that it is open when asked; the mark of one that was killed is taken away', async () => {
    const store = new Map();
    const tabs = [];
    const waited = [];
    const wait = (go, ms) => { waited.push(ms); go(); };
    const open = tab(store, { id: 'open', writing: true, station: 'hvac-01__loc1', tabs });
    const dead = tab(store, { id: 'dead', writing: true, tabs });
    [open, dead].forEach((t) => t._noteTabState());
    dead.killed();
    const age = (id, ms) => { const m = JSON.parse(store.get('marsvet-tab-' + id)); store.set('marsvet-tab-' + id, JSON.stringify({ ...m, at: m.at - ms })); };
    ['open', 'dead'].forEach((id) => age(id, 20000));
    const back = tab(store, { id: 'back', scenario: { id: 'hvac-01' }, tabs, wait });
    back._noteTabState();
    assert.deepEqual([back._otherTabWritingHere(), back._otherTabWritingHere(0), back._otherTabWritingHere(1)], [true, true, true]);
    await back._askOtherTabs();
    assert.deepEqual(waited, [2000]);
    assert.deepEqual([back._otherTabWritingHere(0), back._otherTabWritingHere(1)], [false, true]);
    assert.ok(store.has('marsvet-tab-back'), 'its own mark stays');
});

test('3. a capture taken in an earlier lesson does not hold the next one back', () => {
    const store = new Map();
    tab(store, { id: 'a', lesson: 'sess-1' })._takeEndCapture();
    const b = tab(store, { id: 'b', lesson: 'sess-2' });
    assert.equal(b._endCaptureTakenElsewhere(), false);
    assert.equal(b._takeEndCapture(), true);
});

test('3. the end\'s capture asks before it hands in or logs nothing written', () => {
    const at = TIMER.indexOf('autoSubmitWriting() {');
    const body = TIMER.slice(at, TIMER.indexOf('\n    },', at));
    const other = body.indexOf('app._otherTabWritingHere()');
    const reopen = body.indexOf('app._openSavedReportForCapture()');
    const taken = body.indexOf('app._endCaptureTakenElsewhere()');
    const none = body.indexOf("'session_expired_no_submission'");
    const take = body.indexOf('app._takeEndCapture()');
    const submit = body.indexOf('app.submitWritingTask(true)');
    assert.ok(other > 0 && other < reopen, 'another tab on the page decides first');
    assert.ok(taken > 0 && taken < none, 'no "nothing written" beside another tab\'s report');
    assert.ok(take > none && take < submit, 'the capture is taken before the report goes');
    assert.match(methodBody(APP, 'showScreen'), /this\._noteTabState\(\);/);
});

// ── 4. a tab whose role moved elsewhere leaves the lesson ──────────────────

function lessonTab({ role = 'recorder', claims, screen = 'ar-screen' }) {
    const shown = { [screen]: true };
    const calls = [];
    const el = (id) => ({ classList: { contains: (c) => c === 'active' && !!shown[id] }, value: '' });
    const sel = el('role-select');
    const document = { getElementById: (id) => (id === 'role-select' ? sel : el(id)) };
    const window = {
        i18nT: (k, f) => f,
        SessionTimer: { stop: () => calls.push('stop') },
        LA: { endSession: () => calls.push('end') }
    };
    const app = {
        currentRole: role,
        studentId: 'S001',
        currentScenario: { id: 'tourism-02' },
        _roleClaims: claims,
        _inLiveScenario: true,
        getCurrentWeek: () => 2,
        _heldClaimRole: loadMethod(APP, '_heldClaimRole'),
        _cancelSubmitReview: () => calls.push('review'),
        _flushDraftAutosave: () => calls.push('save'),
        _endPhaseLog: () => calls.push('phase'),
        _teardownLiveSession: () => calls.push('live'),
        showScreen: (id) => calls.push('screen:' + id),
        updateStartButton: () => {},
    };
    const mvAlert = (msg, o) => calls.push('alert:' + o.title);
    app._lessonOnScreen = loadMethod(APP, '_lessonOnScreen', { document });
    app._leaveLesson = loadMethod(APP, '_leaveLesson', { window });
    app.leave = loadMethod(APP, '_leaveLessonIfRoleMoved', { document, window, mvAlert });
    return { app, calls, sel };
}

test('4. the record now holds the student as the Navigator: the Recorder\'s tab leaves for Team Setup, its clock stopped', () => {
    const t = lessonTab({ claims: { navigator: 'S001', narrator: 'S003' } });
    t.app.leave();
    assert.ok(t.calls.includes('screen:landing-screen'));
    assert.ok(t.calls.includes('stop') && t.calls.includes('live'), 'its end captures nothing');
    assert.ok(t.calls.includes('alert:Role changed'));
    assert.equal(t.app.currentRole, 'navigator');
    assert.equal(t.app.currentScenario, null);
    assert.equal(t.app._inLiveScenario, false);
});

test('4. a teammate now holds the page\'s role: the page leaves too (a replacement Recorder)', () => {
    const t = lessonTab({ claims: { recorder: 'S004' } });
    t.app.leave();
    assert.ok(t.calls.includes('screen:landing-screen'));
    assert.equal(t.app.currentRole, '');
});

test('a tab leaving the report after a role change stops scoring before returning to setup', () => {
    const t = lessonTab({ claims: { navigator: 'S001' }, screen: 'writing-screen' });
    t.app.leave();
    assert.deepEqual(t.calls.filter(c => ['save', 'phase', 'end', 'screen:landing-screen'].includes(c)),
        ['save', 'phase', 'end', 'screen:landing-screen']);
});

test('4. the record holds the role, or a re-read without the student\'s claim: nothing changes', () => {
    for (const claims of [{ recorder: 'S001' }, {}, { navigator: 'S002' }]) {
        const t = lessonTab({ claims });
        t.app.leave();
        assert.deepEqual(t.calls, [], JSON.stringify(claims));
        assert.equal(t.app.currentRole, 'recorder');
    }
});

test('4. Team Setup is not the lesson: the picker settles there instead', () => {
    const t = lessonTab({ claims: { navigator: 'S001' }, screen: 'landing-screen' });
    t.app.leave();
    assert.deepEqual(t.calls, []);
});

test('4. the claim listener asks first, with the role the page entered with', () => {
    const init = methodBody(APP, '_initRoleCoordination');
    // The record the AR page follows is noted first (Codex QA on cbcdaba).
    assert.match(init, /this\._roleClaimsLoaded = true;[\s\S]{0,300}this\._noteRoleClaimRecord\(\);\s*\/\/[^\n]*\n\s*this\._leaveLessonIfRoleMoved\(\);\s*\/\/[^\n]*\n[\s\S]{0,200}this\._restoreOwnRoleClaim\(\);/);
});

// ── 6. one team answer across tabs ─────────────────────────────────────────

/** A fake database whose transactions run one at a time, as the server orders them. */
function serialDb() {
    const docs = {};
    let queue = Promise.resolve();
    const ref = (id) => ({ id });
    return {
        docs,
        collection: () => ({ doc: (id) => ref(id) }),
        runTransaction(fn) {
            const run = queue.then(async () => {
                const writes = [];
                const out = await fn({
                    get: async (r) => ({ exists: !!docs[r.id], data: () => (docs[r.id] ? { ...docs[r.id] } : undefined) }),
                    set: (r, payload) => writes.push([r.id, payload]),
                });
                for (const [id, p] of writes) docs[id] = { ...(docs[id] || {}), ...p };
                return out;
            });
            queue = run.catch(() => {});
            return run;
        },
    };
}

function deciderTab(db, { role = 'recorder', teamId = 'team_1' } = {}) {
    const d = {
        teamId, scenarioId: 'tourism-02', locationIndex: 0, currentRole: role,
        currentDecision: { id: 'dp_primary_failure' },
        _getDb: () => db,
        _teamDecisionDocId: (id) => `${teamId}__tourism-02__${id}`,
    };
    const DecisionSystem = {
        _liveLessonRef: () => null,
        _roleClaimRef: () => null,
        _roleMovedAway: loadMethod(DEC, '_roleMovedAway'),
    };
    d.claim = loadMethod(DEC, '_claimOfficialAnswer', { setTimeout, window: {}, DecisionSystem });
    return d;
}

test('6. two tabs confirm different answers at once: the first is the team\'s, the second finds it taken', async () => {
    const db = serialDb();
    const a = deciderTab(db);
    const b = deciderTab(db);
    const [ra, rb] = await Promise.all([a.claim({ id: 'opt_av_failure' }), b.claim({ id: 'opt_communication_breakdown' })]);
    assert.deepEqual(ra, { written: true });
    assert.equal(rb.taken, true);
    assert.equal(rb.data.optionId, 'opt_av_failure');
    assert.equal(rb.data.decisionId, 'dp_primary_failure');
    assert.equal(db.docs['team_1__tourism-02__dp_primary_failure'].optionId, 'opt_av_failure');
});

test('6. solo practice goes on as before; a record that refuses this device for good, as before', async () => {
    const solo = deciderTab(serialDb(), { teamId: null });
    assert.deepEqual(await solo.claim({ id: 'opt_a' }), { local: true });
    // Rewritten on purpose (Codex QA on cbcdaba): a failure is no longer taken
    // for "no record". Only a refusal with no answer there, three times over,
    // falls back to the old path; an offline record is waited for (see
    // decision-waits-for-the-record).
    const denied = Object.assign(new Error('denied'), { code: 'permission-denied' });
    const failing = deciderTab({
        collection: () => ({ doc: (id) => ({ id, get: () => Promise.resolve({ exists: false }) }) }),
        runTransaction: () => Promise.reject(denied),
    });
    assert.deepEqual(await failing.claim({ id: 'opt_a' }), { written: false });
});

test('6. the page shows feedback and logs decision_made only once the record is its answer', () => {
    const at = DEC.indexOf('async selectOption(option, buttonElement) {');
    const body = DEC.slice(at, DEC.indexOf('\n    }\n', at));
    const claim = body.indexOf('await this._claimOfficialAnswer(option, {');
    const taken = body.indexOf('this._applyRemoteAnswer(claim.data);');
    const feedback = body.indexOf('this.showFeedback(option);');
    const logged = body.indexOf('trackDecisionWithConsensus(');
    assert.ok(claim > 0 && claim < taken && taken < feedback && feedback < logged);
    assert.match(body, /if \(!claim \|\| !claim\.written\) this\._publishOfficialAnswer\(option\);/);
});
