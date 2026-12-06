/**
 * A real multi-device team was told "You worked on this one on your
 * own", and its two relational teamwork tiles were hidden.
 *
 * _completionTileMetrics sets tiles.soloRun = !_hadCompanyThisRun(teamTruth).
 * The function's first signal counted distinct owners over teamTruth.drafts
 * via `d.role || d.studentId || d.authorId`, requiring more than one. But the
 * only two writers of teamDrafts — _publishDraft and _finalizeTeamDraft —
 * stamp role:'recorder' unconditionally and never write studentId/authorId,
 * so on every real team the owner set is exactly {'recorder'}. The remaining
 * signals (CASES infoSharingEvents / turnTaking role sets) are device-local:
 * cases-framework.js has no Firestore sync, and trackInfoSharing only fires
 * from the device's own Mark-shared button. So on a four-student team where
 * each student holds one role on their own device, every device — watchers
 * and Recorder alike — saw one role in every set and was reported solo. The
 * existing pin's fixture (completion-tiles-unreadable.test.mjs) uses
 * role:'navigator' drafts, a shape the client never writes, which is why it
 * passed.
 *
 * Lifted the three methods in node and called them with two drafts shaped
 * exactly like _finalizeTeamDraft's payload plus single-role CASES data:
 * false on a navigator's device, false on the Recorder's own.
 *
 * ── What was fixed ──────────────────────────────────────────────────────────
 *
 * Two cross-device signals, added after the existing ones:
 *   - a submitted team draft on a device that is NOT the designated writer
 *     was written by someone else's device (watchers);
 *   - _fetchTeamCompletionTruth now returns participantRoles — every role in
 *     the team's teamDecisions `suggestions` (written per teammate device by
 *     decision-system's advisory-vote merge) and `submittedByRole` — and more
 *     than one such role is company (covers the Recorder's own device).
 *
 * ── Deliberately NOT changed ────────────────────────────────────────────────
 *
 * Roster/capacity is still not evidence (student-dead-ends.test.mjs pins it):
 * a four-slot team with one student present is exactly the case detected.
 * A lone Recorder on a scenario whose decisions nobody else voted on is still
 * a solo run — that is the truth. The unreadable-truth fail-open stands.
 *
 * Fails against the unmodified tree: 6 of 8 (cases 5 and 6, the solo runs
 * that must stay solo, passed before as well).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

function skipQuoted(src, i, q) {
    i++;
    while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === q) return i + 1;
        i++;
    }
    return i;
}
function skipTemplate(src, i) {
    i++;
    while (i < src.length) {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '`') return i + 1;
        if (src[i] === '$' && src[i + 1] === '{') {
            i += 2;
            let d = 1;
            while (i < src.length && d > 0) {
                const c = src[i];
                if (c === '"' || c === "'") { i = skipQuoted(src, i, c); continue; }
                if (c === '`') { i = skipTemplate(src, i); continue; }
                if (c === '{') d++;
                else if (c === '}') d--;
                i++;
            }
            continue;
        }
        i++;
    }
    return i;
}
function methodSource(signature) {
    const start = APP.indexOf('\n    ' + signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    let i = start + 5 + signature.length - 1;
    assert.equal(APP[i], '{');
    let depth = 0;
    while (i < APP.length) {
        const c = APP[i], n = APP[i + 1];
        if (c === '/' && n === '/') { const e = APP.indexOf('\n', i); i = e === -1 ? APP.length : e; continue; }
        if (c === '/' && n === '*') { i = APP.indexOf('*/', i) + 2; continue; }
        if (c === '"' || c === "'") { i = skipQuoted(APP, i, c); continue; }
        if (c === '`') { i = skipTemplate(APP, i); continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(start + 5, i + 1); }
        i++;
    }
    assert.fail(`unbalanced braces extracting ${signature}`);
}

const SRC = [
    methodSource('_completionTileMetrics(researchData, teamTruth) {'),
    methodSource('_safeTeamDrafts(teamTruth) {'),
    methodSource('_hadCompanyThisRun(teamTruth) {'),
    methodSource('async _fetchTeamCompletionTruth() {'),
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
