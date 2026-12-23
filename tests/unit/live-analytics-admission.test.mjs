/**
 * Same tab, same story. A teacher starts another lesson or moves a Recorder
 * between teams. The lesson link changes before the first event of the new
 * run. A pause and a second snapshot of the same lesson keep the session.
 *
 * Fails against the unmodified tree: 2 of 3.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const src = appSource();
const story = 'hvac-01';

function student() {
    let linked = 'one';
    const records = [];
    const LA = {
        isActive: true, _classSessionId: linked, sessionData: { scenarioId: story, teamId: 'A' },
        endSession() {
            if (this.isActive) records.push(['end', linked, this.sessionData.teamId]);
            this.isActive = false;
        },
        trackSessionStart(team, role, scenarioId) {
            this.isActive = true;
            this._classSessionId = linked;
            this.sessionData = { scenarioId, teamId: team, role };
            records.push(['start', linked, team]);
        }
    };
    const window = { LA, SessionJoin: { linkFromLiveSession: s => { linked = s.sessionId; } } };
    const scope = {
        window, console: { warn() {} },
        SCENARIOS_DATA: { hvac: { scenarios: [{ id: story, locations: [{}] }] } }
    };
    const app = {
        teamId: 'A', teamName: 'A', currentRole: 'recorder', responses: {},
        _liveSession: { sessionId: 'one' }, _inLiveScenario: true,
        _onLiveSessionSnapshot: loadMethod(src, '_onLiveSessionSnapshot', scope),
        _onTeamMembershipLost: loadMethod(src, '_onTeamMembershipLost', scope),
        loadScenarioById: loadMethod(src, 'loadScenarioById', scope),
        _cacheActiveSession() {}, _isPaperStudent: () => false, _normalizeScenarioShape: s => s,
        _clearStationClock() {}, _endPhaseLog() {},
        _dropIntoLiveScenario(live) { this.loadScenarioById(live.scenarioId); },
        _clearLiveSessionEnded() {}, _endHandedIn() {}, _trackClassCefrLevel() {},
        _initCasesForScenario() {}, showScreen() {}, renderCurrentLocation() {}, _startSessionClock() {}
    };
    const admit = sessionId => app._onLiveSessionSnapshot([{ data: () => ({
        sessionId, state: 'active', scenarioId: story, liveStartTimeMs: Date.now(), durationMs: 2700000
    }) }]);
    return { app, records, admit, LA };
}

test('a new run of the same story ends the old session under its own link', () => {
    const { admit, records, LA } = student();
    admit('two');
    admit('two');
    assert.deepEqual(records, [['end', 'one', 'A'], ['start', 'two', 'A']]);
    assert.equal(LA._classSessionId, 'two');
});

test('moving within a lesson refreshes team ownership through the normal resume path', () => {
    const { app, admit, records, LA } = student();
    app._onTeamMembershipLost('removed-from-team');
    Object.assign(app, { teamId: 'B', teamName: 'B', currentRole: 'recorder' });
    admit('one');
    assert.deepEqual(records, [['end', 'one', 'A'], ['start', 'one', 'B']]);
    assert.equal(LA.sessionData.teamId, 'B');
});

test('unlock and repeat snapshots leave the current run alone', () => {
    const { app, admit, records } = student();
    app._inLiveScenario = false;
    admit('one');
    admit('one');
    assert.deepEqual(records, []);
});
