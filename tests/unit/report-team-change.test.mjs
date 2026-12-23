/**
 * A Recorder can be placed on another team doing the same story. A draft,
 * the time it beats and the sent flags belong to the team that wrote it.
 * The old team's read can finish after the new team's form opens.
 *
 * Fails against the unmodified tree: 4 of 5.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const src = appSource();
const story = 'hvac-01';
const field = story + '-loc0';
const key = story + ':0';

function phone() {
    const store = new Map();
    const localStorage = {
        getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, String(v)),
        get length() { return store.size; }, key: i => [...store.keys()][i],
        removeItem: k => store.delete(k)
    };
    const scope = {
        localStorage, window: {}, console: { warn() {} },
        SCENARIOS_DATA: { hvac: { scenarios: [{ id: story, week: 1 }, { id: 'hvac-02', week: 2 }] } },
        firebase: { auth: () => ({ currentUser: { email: 'student@example.org' } }) }
    };
    const app = {
        _clearLiveSessionEnded() {}, _endHandedIn() {}, loadConditionFromClassAssignment() {},
        _isDesignatedWriter: () => true, _teamChannelKey() { return this.teamId; },
        _outsideTheLesson: () => false, _revisionReadOnly: () => false,
        _collectionWithdrawn: () => false, _isScenarioCompleted: () => false,
        _whenTeamRead: () => Promise.resolve(), _stationReportSent: () => false,
        _hasRealWrittenContent: text => !!text,
        _holdDraftUntil() {}, _publishDraft() { this.published = this.teamId; }
    };
    for (const name of ['saveTeamData', '_onTeamMembershipLost', '_moveTeamReports',
        '_reportClosed', '_writingSubmitKeyFor', '_writingSubmitKey', '_clearActiveScenario',
        '_responseSavedAt', '_noteResponseSaved', '_recoverDraftFromTeam', '_reportReceipt',
        '_teamDraftIdFor', '_draftLocationKey', '_markWritingAnalyticsCommitted',
        '_persistWritingCommitted', '_healTeamIdFromRoster', '_isScenarioCompleted', '_courseComplete']) {
        if (src.includes('    ' + name + '(') || src.includes('    async ' + name + '(')) {
            app[name] = loadMethod(src, name, scope);
        }
    }
    function join(team) {
        Object.assign(app, { teamId: team, teamCode: 'CODE-' + team, teamVerified: true,
            currentRole: 'recorder', currentScenario: { id: story }, currentLocationIndex: 0 });
        app.saveTeamData();
    }
    join('A');
    app.responses = { [story]: { [field]: 'Only team A', [field + '__structured']: { fields: ['Only team A'] } } };
    localStorage.setItem('marsvet-responses', JSON.stringify(app.responses));
    app._noteResponseSaved(story, field, 100);
    return { app, store, join, leave: () => app._onTeamMembershipLost('removed-from-team') };
}

test('a different team has its own answers on this screen and after reload', () => {
    const { app, leave, join, store } = phone();
    leave();
    join('B');
    assert.deepEqual(app.responses, {});
    assert.deepEqual(JSON.parse(store.get('marsvet-responses') || '{}'), {});
    assert.equal(app._responseSavedAt(story, field), 0);
    assert.equal(store.has('marsvet-response-times'), false);
});

test('a sent report does not close the new team’s form or suppress its submission', () => {
    const { app, leave, join } = phone();
    app._teamReportsFinal = new Set([key]);
    app._teamReportsSent = new Set([key]);
    app._submittedLocations = new Set([key]);
    app._markWritingAnalyticsCommitted(key);
    leave();
    join('B');
    assert.equal(app._reportClosed(), false);
    assert.ok(!app._teamReportsSent?.has(key) && !app._submittedLocations?.has(key));
    assert.equal(app._markWritingAnalyticsCommitted(key), true);
});

test('a finished story stays closed only on the team that finished it, and still counts for revision', () => {
    const { app, store, leave, join } = phone();
    app.currentSpecialization = 'hvac';
    const done = 'marsvet-completed-scenarios';
    store.set(done, JSON.stringify([story]));
    assert.equal(app._isScenarioCompleted(story), true);
    leave();
    join('B');
    assert.equal(app._isScenarioCompleted(story), false);
    assert.equal(app._courseComplete(), false);
    store.set(done, JSON.stringify(['hvac-02']));
    assert.equal(app._courseComplete(), true);
    leave();
    join('A');
    assert.equal(app._isScenarioCompleted(story), true);
    assert.equal(app._isScenarioCompleted('hvac-02'), false);
    assert.equal(app._courseComplete(), true);
});

test('returning to the original team restores its draft', () => {
    const { app, leave, join } = phone();
    leave();
    join('B');
    leave();
    join('A');
    assert.equal(app.responses[story][field + '__structured'].fields[0], 'Only team A');
    assert.equal(app._responseSavedAt(story, field), 100);
});

test('a late read from the previous team cannot refill the new form', async () => {
    const { app, leave, join } = phone();
    let finish;
    const started = new Promise(resolve => {
        app._readTeamDraft = () => new Promise(done => { finish = done; resolve(); });
    });
    const pending = app._recoverDraftFromTeam();
    await started;
    leave();
    join('B');
    finish({ text: 'Updated by A', updatedAt: 200 });
    assert.equal(await pending, false);
    assert.notEqual(app.responses[story]?.[field], 'Updated by A');
});

test('a roster read finding a different team and code goes through placement before publishing', async () => {
    const { app } = phone();
    const docs = [{ data: () => ({ id: 'B', code: 'CODE-B' }) }];
    const query = { where: () => query, get: async () => ({ docs }) };
    app._getDb = () => ({ collection: () => query });
    await app._healTeamIdFromRoster();
    assert.equal(app.published, undefined);
    assert.equal(app.teamVerified, false);
});
