/**
 * A real multi-device team is not told "You worked on this one on your own".
 *
 * _completionTileMetrics sets tiles.soloRun = !_hadCompanyThisRun(teamTruth). Counting distinct owners over teamTruth.drafts via
 * `d.role || d.studentId || d.authorId` is not enough: the only two writers of teamDrafts, _publishDraft and _finalizeTeamDraft, stamp
 * role:'recorder' unconditionally and never write studentId/authorId, so on every real team that owner set is exactly {'recorder'}. The
 * CASES signals (infoSharingEvents / turnTaking role sets) are device-local, since cases-framework.js has no Firestore sync and
 * trackInfoSharing only fires from the device's own Mark-shared button. On a four-student team with one role per device every device
 * would see one role in every set and be reported solo. (completion-tiles-unreadable.test.mjs uses role:'navigator' drafts, a shape the
 * client never writes.) The cases here call the lifted methods with two drafts shaped like _finalizeTeamDraft's payload plus single-role
 * CASES data.
 *
 * Two cross-device signals therefore follow the existing ones:
 *   - a submitted team draft on a device that is NOT the designated writer was written by someone else's device (watchers);
 *   - _fetchTeamCompletionTruth returns participantRoles, every role in the team's teamDecisions `suggestions` (written per teammate
 *     device by decision-system's advisory-vote merge) and `submittedByRole`, and more than one such role is company (this covers the
 *     Recorder's own device).
 *
 * Neither helps a Recorder whose teammates shared their pieces but suggested no answer to the team's decision: the page said "on your
 * own" under the row of the team's seats. A piece that a teammate marked as shared, which the station's listener brings to every device,
 * is therefore company too, also after a return from the AR view (case 9; fails against the unmodified tree: 1 of 1).
 * In a teacher's own story with nothing to share and no decision, the check-in of a teammate's phone tells (recorder-seat.test.mjs 9h).
 *
 * Roster/capacity is still not evidence (student-dead-ends.test.mjs pins it): a four-slot team with one student present is exactly the
 * case detected. A lone Recorder on a scenario whose decisions nobody else voted on is a solo run, which is the truth (cases 5 and 6).
 * The unreadable-truth fail-open stands.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, method } from './source.mjs';

const APP = appSource();

const SRC = [
    method(APP, '_completionTileMetrics'),
    method(APP, '_safeTeamDrafts'),
    method(APP, '_hadCompanyThisRun'),
    method(APP, '_fetchTeamCompletionTruth'),
].join(',\n');

/** The real methods over a device that is (or is not) the designated writer. */
function device({ writer = true, cases = undefined, db = null } = {}) {
    // Time-boxes must not keep the test process alive for 6 s.
    const quickTimeout = (fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; };
    const obj = new Function('window', 'setTimeout', 'console', `return {
        ${SRC},
        _readCasesTileSnapshot() { return null; },
        _isDesignatedWriter() { return ${writer ? 'true' : 'false'}; },
        _getDb() { return this._db; },
        _teamChannelKey() { return 'T1'; },
        _isScoredTeamDecision() { return true; },
        _isOptimalTeamDecision() { return false; },
        _db: null,
        teamId: 'T1',
        currentScenario: { id: 's1', locations: [{}, {}] },
    };`)({ CASES: cases }, quickTimeout, { warn() {}, log() {} });
    obj._db = db;
    return obj;
}

const RD = { summary: { interdependenceScore: 62, integrationScore: 55, totalSharingEvents: 3, totalContributions: 4 } };

/** Exactly what _finalizeTeamDraft writes: every doc says role:'recorder'. */
const realDrafts = () => [
    { teamId: 'T1', scenarioId: 's1', locationIndex: 0, text: 'Report one', role: 'recorder',
      submitted: true, wordCount: 40, integrationScore: 0.6, submittedByRole: 'recorder' },
    { teamId: 'T1', scenarioId: 's1', locationIndex: 1, text: 'Report two', role: 'recorder',
      submitted: true, wordCount: 35, integrationScore: 0.5, submittedByRole: 'recorder' },
];
/** The local device's own CASES state: one role only, as on any single device. */
const ownCases = (role) => ({
    infoSharing: { infoSharingEvents: [{ role }] },
    collaborationMetrics: { turnTaking: [{ role }] },
});

test('case 1: a watcher holding the team\'s submitted drafts is not a solo run', () => {
    const d = device({ writer: false, cases: ownCases('navigator') });
    assert.equal(d._hadCompanyThisRun({ drafts: realDrafts(), participantRoles: ['recorder'] }), true,
        'someone else\'s device wrote those drafts');
});

test('case 2: the Recorder\'s own device sees company through the decision votes', () => {
    const d = device({ writer: true, cases: ownCases('recorder') });
    assert.equal(d._hadCompanyThisRun({ drafts: realDrafts(), participantRoles: ['recorder', 'navigator'] }), true,
        'a navigator voted on a team decision from another device');
});

test('case 3: and the relational tiles are shown, not blanked', () => {
    const d = device({ writer: false, cases: ownCases('critic') });
    const tiles = d._completionTileMetrics(RD, { drafts: realDrafts(), participantRoles: ['recorder'] });
    assert.equal(tiles.soloRun, false);
    assert.notEqual(tiles.interdependence, null);
    assert.notEqual(tiles.integration, null);
});

test('case 4: _fetchTeamCompletionTruth reports the roles that took part in decisions', async () => {
    const db = {
        collection: (name) => {
            if (name === 'teamDrafts') {
                return { doc: () => ({ get: () => Promise.resolve({ exists: false }) }) };
            }
            const docs = [
                { decisionId: 'd1', optionId: 'a', submittedByRole: 'recorder',
                  suggestions: { navigator: 'a', critic: 'b' }, updatedAt: 2 },
                { decisionId: 'd2', optionId: 'b', submittedByRole: 'recorder', updatedAt: 3 },
            ].map((data) => ({ data: () => data }));
            const q = { where: () => q, get: () => Promise.resolve({ docs }) };
            return q;
        },
    };
    const d = device({ db });
    const truth = await d._fetchTeamCompletionTruth();
    assert.ok(Array.isArray(truth.participantRoles), 'participantRoles must be part of the truth');
    assert.deepEqual([...truth.participantRoles].sort(), ['critic', 'navigator', 'recorder']);
    assert.deepEqual(truth.decisions, { total: 2, scored: 2, optimal: 0 }, 'the tally is unchanged');
});

// ---------------------------------------------------------------------------
// What must stay: a lone student is still a lone student.
// ---------------------------------------------------------------------------

test('case 5: a lone Recorder with only their own drafts and votes is still solo', () => {
    const d = device({ writer: true, cases: ownCases('recorder') });
    assert.equal(d._hadCompanyThisRun({ drafts: realDrafts(), participantRoles: ['recorder'] }), false);
    const tiles = d._completionTileMetrics(RD, { drafts: realDrafts(), participantRoles: ['recorder'] });
    assert.equal(tiles.soloRun, true);
    assert.equal(tiles.interdependence, null);
});

test('case 6: a watcher with no submitted draft in sight is still solo', () => {
    const d = device({ writer: false, cases: ownCases('navigator') });
    const live = [{ role: 'recorder', text: 'typing…', submitted: false }];
    assert.equal(d._hadCompanyThisRun({ drafts: live, participantRoles: [] }), false);
    assert.equal(d._hadCompanyThisRun({ drafts: [] }), false);
});

test('case 7: an unreadable truth still assumes company', () => {
    const d = device({ writer: true });
    assert.equal(d._hadCompanyThisRun({ get drafts() { throw new Error('unreadable'); } }), true);
    assert.equal(d._hadCompanyThisRun({ drafts: [], get participantRoles() { throw new Error('unreadable'); } }), true);
});

test('case 8: seat count is still not evidence', () => {
    const start = APP.indexOf('_hadCompanyThisRun(teamTruth) {');
    const fn = APP.slice(start, APP.indexOf('\n    }', start));
    assert.ok(!/maxSize|capacity|_getTeamSize|roster/.test(fn));
    assert.match(fn, /participantRoles/);
    assert.match(fn, /_isDesignatedWriter/);
});

test('case 9: the Recorder\'s own device sees company through a teammate\'s shared piece', () => {
    const run = (shares) => {
        const store = new Map();
        const page = () => {
            const window = { CASES: { ...ownCases('recorder'), exportResearchData: () => RD } };
            const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
            const d = { studentId: 'S001', teamId: 'T1', currentScenario: { id: 's1' }, casesEnabled: true,
                _getEffectiveRoles: () => ['recorder', 'critic'], _isDesignatedWriter: () => true, _applyRemoteTeamShares() {} };
            for (const name of ['_armTeamShareSync', '_noteTeammateShare', '_casesTileKey', '_saveCasesTileSnapshot', '_readCasesTileSnapshot',
                '_safeTeamDrafts', '_hadCompanyThisRun']) {
                try { d[name] = loadMethod(APP, name, { window, localStorage, MARSVETApp: { CASES_TILE_SNAPSHOT_VERSION: 2 } }); } catch (e) { /* not in the unmodified tree */ }
            }
            return d;
        };
        const station = page();
        station._teamShareDocRef = () => ({ onSnapshot: (f) => { f({ exists: true, data: () => ({ shares }) }); return () => {}; } });
        station._armTeamShareSync();
        // Back from the AR view, or a reload: another page, the same run.
        return page()._hadCompanyThisRun({ drafts: realDrafts(), participantRoles: ['recorder'] });
    };
    assert.equal(run({ recorder: { by: 'S001' }, navigator: { by: 'S002' } }), true);
    assert.equal(run({ navigator: { by: null } }), true, 'a teammate outside the research is not named');
    // What the student shared alone, both roles of a team of two included, is no company.
    assert.equal(run({ recorder: { by: 'S001' }, critic: { by: 'S001' } }), false);
    assert.equal(run({ critic: { by: null } }), false);
});
