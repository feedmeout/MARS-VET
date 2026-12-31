/**
 * A class can choose how its team leaderboard is weighted.
 *
 * The composite score uses weights (METRICS_WEIGHTS in leaderboard-system.js:
 * word count 0.35, turn balance 0.25, info sharing 0.25, a flat +15 consensus
 * bonus) as the default. The hub's class Settings tab, and the New class modal,
 * store a preset per class as teacherClasses/{uid}.classes[i].leaderboardWeights:
 * 'writing' or 'collaboration' (absent, or 'default', is Standard). Every
 * preset's weights add up to 0.85 and every bonus is 15, so each scores out of
 * the same 100.
 *
 * What has to hold, end to end:
 *   - a class that never touches the setting scores with the default weights, on
 *     every surface (cases 1 to 3);
 *   - a team with a research arm always scores with the defaults, whatever its
 *     class chose or a device cached: every scoring call reads the session's own
 *     arm, the student device's resolver reads the device's arm, app.js caches
 *     nothing for an armed team, the hub's row is read-only while the class has a
 *     research pin, and the dashboard's publish reads the pins too (cases 5, 6,
 *     9, 12, 14, 16);
 *   - wherever a score is stored, published or exported, the weights it was
 *     computed with ride beside it, additively (cases 6, 7, 11, 12);
 *   - the setting writes the class entry and nothing of the research apparatus
 *     (case 13).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, hubSource, withMV } from './source.mjs';
import { linesOf } from './xlsx.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const HUB = hubSource();
const APP = appSource();
const LBS = read('ar-app/js/leaderboard-system.js');
const LBUI = read('ar-app/js/leaderboard-ui.js');
const RULES = read('firestore.rules');

const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'];

/** The source of a function or method, from its signature to its closing brace. */
function body(src, sig) {
    const i = src.indexOf(sig);
    assert.notEqual(i, -1, 'missing: ' + sig);
    let depth = 0;
    for (let j = src.indexOf('{', i + sig.length - 1); j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** A localStorage stand-in that records what was written. */
function storage(initial = {}, { throws = false } = {}) {
    const m = new Map(Object.entries(initial));
    const writes = [];
    return {
        getItem(k) { if (throws) throw new Error('blocked'); return m.has(k) ? m.get(k) : null; },
        setItem(k, v) { if (throws) throw new Error('blocked'); writes.push(k); m.set(k, String(v)); },
        removeItem(k) { if (throws) throw new Error('blocked'); writes.push(k); m.delete(k); },
        has: (k) => m.has(k),
        get: (k) => m.get(k),
        writes,
    };
}

/** The real engine in a realm with no DOM; `extra` adds globals. */
function engine(ls = storage(), extra = {}) {
    const win = {};
    const ctx = {
        window: win,
        localStorage: ls,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
        ...extra,
    };
    Object.assign(win, extra);
    win.localStorage = ls;
    ctx.globalThis = ctx;
    vm.runInNewContext(LBS, withMV(ctx), { filename: 'leaderboard-system.js' });
    return win.LeaderboardSystem;
}

/** The composite score exactly as it was before presets, for comparison. */
function referenceComposite(raw) {
    const W = { wordCount: 0.35, turnBalance: 0.25, infoSharing: 0.25, consensusBonus: 15 };
    const normalize = (value, min, max) => (value === null || value === undefined)
        ? 0 : Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
    const wordCount = raw.wordCount || raw.word_count || 0;
    const turnBalance = raw.turnBalance || raw.turn_balance || 0;
    const infoSharingEvents = raw.infoSharingEvents || raw.info_sharing_events || 0;
    const consensusReached = raw.consensusReached || raw.consensus_reached || false;
    const wordScore = normalize(wordCount, 20, 150) * W.wordCount;
    const balanceScore = normalize(turnBalance, 0.5, 1.0) * W.turnBalance;
    const consensusBonus = consensusReached ? W.consensusBonus : 0;
    const sharingMeasurable = raw.infoSharingMeasurable !== false;
    const sharingScore = sharingMeasurable ? normalize(infoSharingEvents, 0, 8) * W.infoSharing : 0;
    const applicable = W.wordCount + W.turnBalance + (sharingMeasurable ? W.infoSharing : 0);
    const weighted = applicable > 0 ? (wordScore + balanceScore + sharingScore) * (0.85 / applicable) : 0;
    return Math.round(Math.min(100, Math.max(0, weighted + consensusBonus)));
}

/** A finished team run: four roles contributing, a report, consensus. */
function run({ team = 'Team A', className = 'Open', condition = 'not_assigned', scenarioId = 'hvac-01',
    sessionId, words = 90, shares = 3 } = {}) {
    const events = [
        { eventId: sessionId + '-w', eventType: 'writing_submission',
          data: { wordCount: words, locationIndex: 0, pendingSubmissionId: sessionId + '-p', role: 'recorder' } },
        { eventId: sessionId + '-d', eventType: 'decision_made', data: { consensusReached: true } },
        { eventId: sessionId + '-c', eventType: 'scenario_completion', data: { scenarioId } },
    ];
    ['navigator', 'narrator', 'recorder', 'critic'].forEach((role, r) => {
        for (let i = 0; i < 2 + r; i++) {
            events.push({ eventId: `${sessionId}-k${r}${i}`, eventType: 'cases_collaborative_contribution', data: { role } });
        }
    });
    for (let i = 0; i < shares; i++) {
        events.push({ eventId: `${sessionId}-s${i}`, eventType: 'cases_info_sharing', data: { role: 'navigator' } });
    }
    return {
        session: { sessionId: sessionId || team + '-' + condition, teamName: team, className, scenarioId, condition,
            startTime: '2026-10-05T09:00:00.000Z' },
        events,
    };
}

// ── the engine: defaults unchanged ─────────────────────────────────────────

test('case 1: METRICS_WEIGHTS is the default preset, with the old values', () => {
    const LB = engine();
    assert.equal(LB.METRICS_WEIGHTS, LB.WEIGHT_PRESETS.default, 'the same object');
    assert.deepEqual({ ...LB.METRICS_WEIGHTS },
        { wordCount: 0.35, turnBalance: 0.25, infoSharing: 0.25, consensusBonus: 15 });
    assert.deepEqual(Object.keys(LB.WEIGHT_PRESETS), ['default', 'writing', 'collaboration']);
    assert.ok(Object.isFrozen(LB.WEIGHT_PRESETS) && Object.isFrozen(LB.WEIGHT_PRESETS.default),
        'no page can change the study defaults at runtime');
});

test('case 2: the default composite is the old formula, on every input', () => {
    const LB = engine();
    let n = 0;
    for (const wordCount of [0, 5, 20, 33, 77, 120, 150, 400]) {
        for (const turnBalance of [0, 0.3, 0.5, 0.61, 0.77, 1, 1.4]) {
            for (const infoSharingEvents of [0, 1, 3, 5, 8, 12]) {
                for (const consensusReached of [true, false]) {
                    for (const infoSharingMeasurable of [true, false, undefined]) {
                        const raw = { wordCount, turnBalance, infoSharingEvents, consensusReached, infoSharingMeasurable };
                        const want = referenceComposite(raw);
                        assert.equal(LB.calculateCompositeScore(raw), want, JSON.stringify(raw));
                        assert.equal(LB.calculateCompositeScore(raw, LB.METRICS_WEIGHTS), want);
                        assert.equal(LB.calculateCompositeScore(raw, LB.WEIGHT_PRESETS.default), want);
                        n++;
                    }
                }
            }
        }
    }
    assert.equal(n, 2016);
    // The snake_case aliases the engine has always read.
    const snake = { word_count: 80, turn_balance: 0.8, info_sharing_events: 4, consensus_reached: true };
    assert.equal(LB.calculateCompositeScore(snake), referenceComposite(snake));
});

test('case 3: every preset scores out of 100 with a +15 bonus', () => {
    const LB = engine();
    const full = { wordCount: 150, turnBalance: 1, infoSharingEvents: 8, consensusReached: true };
    for (const [id, w] of Object.entries(LB.WEIGHT_PRESETS)) {
        assert.ok(Math.abs(w.wordCount + w.turnBalance + w.infoSharing - 0.85) < 1e-9, id + ' sums to 0.85');
        assert.equal(w.consensusBonus, 15, id + ' keeps the +15 the student chip states');
        assert.equal(LB.calculateCompositeScore(full, w), 100, id + ': a perfect run is 100');
        assert.equal(LB.calculateCompositeScore({ ...full, consensusReached: false }, w), 85, id);
        assert.equal(LB.calculateCompositeScore({ wordCount: 0 }, w), 0, id);
    }
    // The presets differ where they say they do.
    const wordy = { wordCount: 150, turnBalance: 0.5, infoSharingEvents: 0 };
    assert.equal(LB.calculateCompositeScore(wordy, LB.WEIGHT_PRESETS.writing), 45);
    assert.equal(LB.calculateCompositeScore(wordy, LB.WEIGHT_PRESETS.collaboration), 25);
    assert.equal(LB.calculateCompositeScore(wordy), 35);
});

test('case 4: an unmeasurable sharing component is redistributed over the preset\'s own total', () => {
    const LB = engine();
    // AR_SYMMETRIC is a research arm, so it always scores with the default
    // (case 6); the formula still holds for any preset.
    const raw = { wordCount: 150, turnBalance: 1, infoSharingEvents: 0, infoSharingMeasurable: false };
    for (const w of Object.values(LB.WEIGHT_PRESETS)) {
        assert.equal(LB.calculateCompositeScore(raw, w), 85, 'full marks on what the arm can score');
    }
    const half = { wordCount: 150, turnBalance: 0.5, infoSharingMeasurable: false };
    const c = LB.WEIGHT_PRESETS.collaboration;
    assert.equal(LB.calculateCompositeScore(half, c),
        Math.round(100 * c.wordCount * ((c.wordCount + c.turnBalance + c.infoSharing) / (c.wordCount + c.turnBalance))));
});

// ── the device resolver ────────────────────────────────────────────────────

test('case 5: the device follows the cached class preset, unless it carries a research arm', () => {
    const KEY = 'marsvet-leaderboard-weights';
    const resolveWith = (ls, extra) => engine(ls, extra).resolveClassPreset();
    assert.equal(resolveWith(storage({ [KEY]: 'collaboration' })), 'collaboration');
    assert.equal(resolveWith(storage({ [KEY]: 'writing' })), 'writing');
    for (const bad of ['standard', 'Default', '', '__proto__', 'constructor', 'toString', '{"x":1}']) {
        assert.equal(resolveWith(storage({ [KEY]: bad })), 'default', JSON.stringify(bad));
    }
    assert.equal(resolveWith(storage()), 'default', 'nothing cached');
    assert.equal(resolveWith(storage({}, { throws: true })), 'default', 'blocked storage');

    const blob = (condition) => JSON.stringify({ condition, setAt: '2026-10-05T09:00:00.000Z', setBy: 'team_doc_watch' });
    const noWrites = { setCondition() { throw new Error('the resolver must not set a condition'); } };
    for (const arm of ARMS) {
        const ls = storage({ [KEY]: 'collaboration', 'marsvet-condition': blob(arm) });
        assert.equal(resolveWith(ls), 'default', arm + ' stored on the device');
        assert.deepEqual(ls.writes, [], 'reads only');
        const live = { ...noWrites, getCondition: () => arm };
        assert.equal(resolveWith(storage({ [KEY]: 'collaboration' }), { ConditionSystem: live }), 'default',
            arm + ' in memory');
    }
    for (const notArm of [null, 'not_assigned', '{corrupt']) {
        const ls = storage({ [KEY]: 'collaboration',
            'marsvet-condition': notArm === '{corrupt' ? notArm : blob(notArm) });
        assert.equal(resolveWith(ls), 'collaboration', String(notArm) + ' is no arm');
    }
    assert.doesNotMatch(body(LBS, '_deviceResearchArm() {'), /setCondition|setItem|removeItem/);
    // A page that names the class's preset (the hub) is not overridden by
    // the teacher's own device; init() validates what it is given.
    const LB = engine(storage({ [KEY]: 'collaboration' }));
    LB.init({ weights: 'writing' });
    assert.equal(LB.classPreset, 'writing');
    LB.init({ weights: 'bogus' });
    assert.equal(LB.classPreset, 'collaboration', 'an unknown id falls back to the device');
    LB.init({ weights: 'default' });
    assert.equal(LB.classPreset, 'default');
});

// ── every scoring path: the session's arm wins ────────────────────────────

test('case 6: a research team scores with the defaults; a team with no arm follows the class', () => {
    const LB = engine();
    const entries = [
        run({ team: 'Plain', condition: 'not_assigned', sessionId: 'p1' }),
        run({ team: 'Unstamped', condition: undefined, sessionId: 'u1' }),
        ...ARMS.map((arm, i) => run({ team: 'Arm ' + arm, condition: arm, sessionId: 'a' + i })),
        // Two devices of one run that disagree: the pool is 'mixed'.
        run({ team: 'Mixed', condition: 'AR_ASYMMETRIC', sessionId: 'm1' }),
        run({ team: 'Mixed', condition: 'AR_SYMMETRIC', sessionId: 'm2' }),
    ];
    const check = (teams, classPreset) => {
        const byName = Object.fromEntries(teams.map((t) => [t.teamName, Object.values(t.sessions)[0]]));
        for (const [name, rec] of Object.entries(byName)) {
            const want = (name === 'Plain' || name === 'Unstamped') ? classPreset : 'default';
            assert.equal(rec.weights.preset, want, name);
            assert.deepEqual({ ...rec.weights }, { ...LB.weightsRecord(want) }, name + ': the weights ride on the record');
        }
        // The score itself used those weights.
        const plain = byName.Plain;
        assert.equal(plain.compositeScore, LB.calculateCompositeScore(plain, LB.WEIGHT_PRESETS[classPreset]));
        const armed = byName['Arm AR_ASYMMETRIC'];
        assert.equal(armed.compositeScore, LB.calculateCompositeScore(armed));
        return byName;
    };
    // The publisher names the class's preset per call.
    const pub = check(LB._aggregateTeamsFromSessions(entries, null, 'collaboration'), 'collaboration');
    assert.notEqual(pub.Plain.compositeScore, pub['Arm AR_ASYMMETRIC'].compositeScore,
        'same evidence, different weights: the presets really differ here');
    // The hub names it through init().
    LB.init({ weights: 'writing' });
    check(LB._aggregateTeamsFromSessions(entries, null), 'writing');
    LB.init({ weights: 'default' });
    const def = check(LB._aggregateTeamsFromSessions(entries, null), 'default');
    assert.equal(def.Plain.compositeScore, pub['Arm AR_ASYMMETRIC'].compositeScore);

    // The summary path (normalizeMetrics) reads the summary's arm.
    LB.init({ weights: 'collaboration' });
    const summary = { totalWordsWritten: 150, turnBalance: 0.5, infoSharingEvents: 0 };
    assert.equal(LB.normalizeMetrics({ ...summary, condition: 'AR_ASYMMETRIC' }, 't', 1).weights.preset, 'default');
    const open = LB.normalizeMetrics({ ...summary, condition: 'not_assigned' }, 't', 1);
    assert.equal(open.weights.preset, 'collaboration');
    assert.equal(open.compositeScore, 25);
});

test('case 7: the student device\'s own records follow the same rule', () => {
    const sessions = [
        run({ team: 'Team A', condition: 'not_assigned', sessionId: 's1', scenarioId: 'hvac-01' }),
        run({ team: 'Team A', condition: 'AR_ASYMMETRIC', sessionId: 's2', scenarioId: 'hvac-02' }),
    ];
    const seed = { la_sessions: JSON.stringify(sessions.map((s) => s.session.sessionId)),
        'marsvet-leaderboard-weights': 'collaboration' };
    sessions.forEach((s) => { seed['la_session_' + s.session.sessionId] = JSON.stringify(s); });
    // Called before init(), as the progress page's KPI code may be.
    const LB = engine(storage(seed));
    const recs = LB.getLocalSessionMetrics('Team A');
    assert.deepEqual(Array.from(recs, (r) => [r.sessionId, r.weights.preset]), [['s1', 'collaboration'], ['s2', 'default']]);
    for (const r of recs) {
        assert.equal(r.compositeScore, LB.calculateCompositeScore(r, LB.WEIGHT_PRESETS[r.weights.preset]));
    }
    // The same device with no cached preset scores everything with the default.
    delete seed['marsvet-leaderboard-weights'];
    const recs2 = engine(storage(seed)).getLocalSessionMetrics('Team A');
    assert.deepEqual(Array.from(recs2, (r) => r.weights.preset), ['default', 'default']);
});

test('case 8: a team entry carries the weights of its shown score; paper and older entries carry none', () => {
    const LB = engine();
    const teams = LB._aggregateTeamsFromSessions([run({ team: 'Plain', sessionId: 'p1' })], null, 'writing');
    teams.push({ id: 'old', teamName: 'Old', sessions: { 1: { sessionId: 1, compositeScore: 40, breakdown: {} } } });
    const out = LB.processTeamsForLeaderboard(teams);
    const plain = out.find((t) => t.teamName === 'Plain');
    assert.deepEqual({ ...plain.weights }, { preset: 'writing', wordCount: 45, turnBalance: 20, infoSharing: 20, consensusBonus: 15 });
    assert.equal('weights' in out.find((t) => t.teamName === 'Old'), false, 'nothing invented for an older record');
    // Every pre-existing field is still there.
    for (const f of ['teamId', 'teamName', 'compositeScore', 'previousScore', 'progressDelta', 'breakdown',
        'sessionCount', 'lastSession', 'rank']) {
        assert.ok(f in plain, f);
    }
    // Paper entries are grade means, not weighted composites: no weights.
    const paper = body(LBS, 'async _fetchPaperTeamEntries(db, uid, names, gone) {');
    assert.doesNotMatch(paper, /weights/);
});

// ── the student device's cache ─────────────────────────────────────────────

test('case 9: app.js caches the class preset, removes anything else, and nothing for an armed team', () => {
    const method = body(APP, '_applyClassSettings(cls) {');
    const exec = (cls, ls, getTeamById) => {
        const ctx = getTeamById
            ? { localStorage: ls, window: { TeamManager: { getTeamById } } }
            : { localStorage: ls, Number, String };
        withMV(vm.createContext(ctx));
        vm.runInContext('var o = { teamId: "t", ' + method + ' };', ctx);
        ctx.o._applyClassSettings(cls);
        return ls;
    };
    const KEY = 'marsvet-leaderboard-weights';
    assert.equal(exec({ leaderboardWeights: 'collaboration' }, storage()).get(KEY), 'collaboration');
    assert.equal(exec({ leaderboardWeights: 'writing' }, storage()).get(KEY), 'writing');
    for (const cls of [{}, { leaderboardWeights: 'default' }, { leaderboardWeights: 'standard' },
        { leaderboardWeights: 'Writing' }, { leaderboardWeights: 35 }, null]) {
        const ls = exec(cls, storage({ [KEY]: 'collaboration' }));
        assert.equal(ls.has(KEY), false, 'a shared tablet must not keep another class\'s preset: ' + JSON.stringify(cls));
    }
    for (const condition of ARMS) {
        const ls = exec({ leaderboardWeights: 'collaboration' }, storage({ [KEY]: 'writing' }), () => ({ id: 't', condition }));
        assert.equal(ls.has(KEY), false, condition + ': nothing cached, and a value cached before the arm goes');
    }
    assert.equal(exec({ leaderboardWeights: 'collaboration' }, storage(), () => ({ id: 't' })).get(KEY), 'collaboration');
    assert.doesNotThrow(() => exec({ leaderboardWeights: 'writing' }, storage({}, { throws: true })));
    // Applied with the class's other settings, before the week can return early.
    assert.match(method, /if \(!teamArmed && \(preset === 'writing' \|\| preset === 'collaboration'\)\)/);
    assert.doesNotMatch(method, /setCondition|marsvet-condition'|saveConditionAssignments/);
});

// ── the student's chips and the teacher's line ────────────────────────────

/** leaderboard-ui.js on top of the real engine, English. */
function ui(LBinit = {}) {
    const ls = storage();
    const win = {};
    const ctx = {
        window: win,
        localStorage: ls,
        document: { readyState: 'complete', addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    win.localStorage = ls;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(LBS, ctx, { filename: 'leaderboard-system.js' });
    vm.runInContext(LBUI, ctx, { filename: 'leaderboard-ui.js' });
    vm.runInContext('globalThis.LeaderboardSystem = window.LeaderboardSystem;', ctx);
    win.LeaderboardSystem.init(LBinit);
    return { UI: win.LeaderboardUI, LB: win.LeaderboardSystem };
}

test('case 10: the Performance Breakdown chips read the weights the score used', () => {
    const { UI, LB } = ui();
    // No weights recorded (an older snapshot), or the defaults: the exact
    // strings the chips always showed.
    const defaults = { wordCount: '35%', turnBalance: '25%', infoSharing: '25%', consensus: '+15' };
    assert.deepEqual({ ...UI._weightChips({}) }, defaults);
    assert.deepEqual({ ...UI._weightChips({ weights: LB.weightsRecord('default') }) }, defaults);
    assert.deepEqual({ ...UI._weightChips({ weights: LB.weightsRecord('collaboration') }) },
        { wordCount: '25%', turnBalance: '30%', infoSharing: '30%', consensus: '+15' });
    // A malformed record cannot put anything but digits into the markup.
    for (const bad of [{ wordCount: '<img>', turnBalance: 30, infoSharing: 30, consensusBonus: 15 },
        { wordCount: 25.5, turnBalance: 30, infoSharing: 30, consensusBonus: 15 },
        { wordCount: 250, turnBalance: 30, infoSharing: 30, consensusBonus: 15 }, 'collaboration']) {
        assert.deepEqual({ ...UI._weightChips({ weights: bad }) }, defaults, JSON.stringify(bad));
    }
    const team = { teamName: 'T', compositeScore: 70, progressDelta: 0, sessionCount: 2, rank: 1,
        breakdown: { wordCount: 80, turnBalance: 60, infoSharing: 40, consensusReached: true } };
    const data = { currentTeam: team, adjacentTeams: [], totalTeams: 1, visibleRange: { start: 1, end: 1 } };
    const chips = (html) => [...html.matchAll(/<span class="lb8-muted">([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(chips(UI._buildStudentView(data, [], { showLeaderboard: false }, { showAchievements: false })),
        ['35%', '25%', '25%', '+15']);
    assert.deepEqual(chips(UI._buildStudentView({ ...data, currentTeam: { ...team, weights: LB.weightsRecord('writing') } },
        [], { showLeaderboard: false }, { showAchievements: false })), ['45%', '20%', '20%', '+15']);
});

test('case 11: the teacher\'s board states the weights in force, and the Excel file records each team\'s', async () => {
    let { UI, LB: paneLB } = ui({ weights: 'collaboration' });
    const line = (html) => html.match(/<p class="lb8-scoring" id="lb8-scoring">([^<]*)<\/p>/)[1];
    const team = (preset, fromPublished) => ({ teamId: 'a', teamName: 'A', compositeScore: 50, progressDelta: 0, rank: 1,
        breakdown: {}, weights: preset ? { preset } : undefined, ...(fromPublished ? { fromPublished: true } : {}) });
    const COLLAB = 'Scoring: Collaboration first (word count 25 · turn balance 30 · info sharing 30 · consensus +15)';
    const STD = 'Scoring: Standard (word count 35 · turn balance 25 · info sharing 25 · consensus +15)';
    const ARMED = " Teams with a research condition always score with Standard; the Excel file lists each team&#39;s weights.";
    const was = (p, next) => ` Standings last published with ${p}; the next publish uses ${next}.`;
    const pub = (preset) => team(preset, true);
    assert.equal(line(UI._buildTeacherView([], [], false)), COLLAB);
    assert.equal(line(UI._buildTeacherView([team('collaboration')], [], false)), COLLAB);
    // Scored on the page itself: a team at Standard on a Collaboration first board
    // has a research arm, even when every listed team has one.
    assert.equal(line(UI._buildTeacherView([team('collaboration'), team('default')], [], false)), COLLAB + ARMED);
    assert.equal(line(UI._buildTeacherView([team('default'), team('default')], [], false)), COLLAB + ARMED);
    // The teacher's last publish (the hub's fallback): its entries carry the
    // preset of that publish. All at Standard after the class left Standard
    // is an older publish, not a set of research teams.
    assert.equal(line(UI._buildTeacherView([pub('default'), pub('default')], [], false)), COLLAB + was('Standard', 'Collaboration first'));
    assert.equal(line(UI._buildTeacherView([pub('writing'), pub('writing')], [], false)), COLLAB + was('Writing first', 'Collaboration first'));
    // Within one publish, Standard beside the publish's own preset is a research team.
    assert.equal(line(UI._buildTeacherView([pub('writing'), pub('default')], [], false)),
        COLLAB + was('Writing first', 'Collaboration first') + ARMED);
    assert.equal(line(UI._buildTeacherView([pub('collaboration'), pub('default')], [], false)), COLLAB + ARMED);
    assert.equal(line(UI._buildTeacherView([pub('collaboration'), team('collaboration')], [], false)), COLLAB);
    // Paper entries (no weights) and an unknown recorded id say nothing.
    assert.equal(line(UI._buildTeacherView([team(null), team('<b>'), pub('nope')], [], false)), COLLAB);
    assert.equal(line(UI._buildTeacherView([team('default'), pub('writing')], [], true)),
        STD + ' — the sample teams always use the weights shown; your class\u2019s choice applies to its real teams.',
        'demo data is default-scored, and the line says so');

    // End to end through the hub's fallback: getAllTeams marks the published
    // entries, and the line reads them.
    paneLB.primeTeamSubmissionTruth = async () => {};
    paneLB.fetchPublishedClassTeams = async () => ({ teams: [
        { teamName: 'P1', compositeScore: 70, rank: 1, breakdown: {}, sessionCount: 2, weights: paneLB.weightsRecord('default') },
        { teamName: 'P2', compositeScore: 60, rank: 2, breakdown: {}, sessionCount: 1, weights: paneLB.weightsRecord('default') },
        { teamName: 'Paper', compositeScore: 61, rank: 3, breakdown: {}, sessionCount: 0, paper: true }] });
    const fallback = await paneLB.getAllTeams();
    assert.deepEqual(Array.from(fallback, (t) => [t.teamName, t.fromPublished]), [['P1', true], ['Paper', true], ['P2', true]]);
    assert.equal(line(UI._buildTeacherView(fallback, [], false)), COLLAB + was('Standard', 'Collaboration first'));

    ({ UI } = ui({ weights: 'default' }));
    assert.equal(line(UI._buildTeacherView([], [], false)), STD, 'the documented defaults, on the hub');
    assert.equal(line(UI._buildTeacherView([pub('default'), pub('default')], [], false)), STD);
    // A class taken back to Standard after a Writing first publish.
    assert.equal(line(UI._buildTeacherView([pub('writing'), pub('default')], [], false)),
        STD + was('Writing first', 'Standard') + ARMED);

    // The file: every old column keeps its place; five columns follow.
    const LB = engine();
    LB.getAllTeams = async () => LB.processTeamsForLeaderboard(
        LB._aggregateTeamsFromSessions([run({ team: 'Plain', sessionId: 'p1' })], null, 'collaboration')
    ).concat([{ teamName: 'Paper', compositeScore: 61, rank: 2, breakdown: {}, progressDelta: null, sessionCount: 0, paper: true }]);
    const lines = linesOf(await LB.exportRows());
    assert.equal(lines[0], 'Rank,Team Name,Composite Score,Word Count Score (%),Turn Balance Score (%),Info Sharing Score (%),Consensus Reached,'
        + 'Hints Used,Mean Professional Vocabulary (%),Progress Delta,Session Count,'
        + 'Scoring Preset,Weight Word Count,Weight Turn Balance,Weight Info Sharing,Consensus Bonus,Score Basis');
    assert.match(lines[1], /^1,Plain,\d+,.*,collaboration,25,30,30,15,Composite$/);
    assert.match(lines[2], /^2,Paper,61,.*,,,,,Writing grade$/, 'a paper entry has no weights to report');
});

// ── the dashboard's publish ───────────────────────────────────────────────

/** A firestore stand-in for publishClassSnapshots: reads, and the writes it makes. */
function fakeFirebase({ uid = 'T1', classes = [], pins = {}, failClasses = false } = {}) {
    const writes = [];
    const reads = [];
    const empty = { docs: [], forEach() {} };
    const doc = (col, id) => ({
        get: async () => {
            reads.push(col + '/' + id);
            if (col === 'teacherClasses') {
                if (failClasses) throw new Error('offline');
                return { exists: true, data: () => ({ classes, ownerUid: uid }) };
            }
            if (col === 'teacherConditions') return { exists: true, data: () => ({ assignments: pins, ownerUid: uid }) };
            return { exists: false, data: () => ({}) };
        },
        set: async (data) => { writes.push({ col, id, data }); },
    });
    const db = {
        collection: (col) => ({
            doc: (id) => doc(col, id),
            where: () => ({ get: async () => empty }),
            get: async () => empty,
        }),
    };
    return {
        firebase: { apps: [{}], firestore: () => db, auth: () => ({ currentUser: { uid, isAnonymous: false } }) },
        writes, reads,
    };
}

test('case 12: the published standings use each class\'s preset, the default for a pinned class, and carry the weights', async () => {
    const feed = [
        run({ team: 'Open plain', className: 'Open', sessionId: 'o1' }),
        run({ team: 'Open armed', className: 'Open', condition: 'AR_ASYMMETRIC', sessionId: 'o2' }),
        run({ team: 'Pinned plain', className: 'Pinned', sessionId: 'k1' }),
        run({ team: 'Local pin', className: 'LocalPin', sessionId: 'l1' }),
        run({ team: 'Untouched', className: 'Untouched', sessionId: 'n1' }),
    ];
    const classes = [
        { name: 'Open', week: 2, leaderboardWeights: 'collaboration' },
        { name: 'Pinned', week: 1, leaderboardWeights: 'collaboration' },
        { name: 'LocalPin', week: 1, leaderboardWeights: 'writing' },
        { name: 'Untouched', week: 1 },
    ];
    const fb = fakeFirebase({ classes, pins: { Pinned: { condition: 'PAPER_SYMMETRIC' } } });
    // A pin the browser holds counts too (the hub's map, same origin).
    const ls = storage({ 'marsvet-condition-assignments': JSON.stringify({ LocalPin: { condition: 'AR_SYMMETRIC' } }) });
    const LB = engine(ls, { firebase: fb.firebase });
    LB.init({ weights: 'writing' });
    assert.equal(await LB.publishClassSnapshots(feed), true);
    assert.equal(LB.classPreset, 'writing', 'the page\'s own preset is untouched');
    assert.ok(fb.reads.includes('teacherClasses/T1') && fb.reads.includes('teacherConditions/T1'));
    const doc = (cls) => fb.writes.find((w) => w.col === 'classLeaderboards' && w.id === 'T1__' + cls).data;
    const presetOf = (cls, team) => doc(cls).teams.find((t) => t.teamName === team).weights.preset;
    assert.equal(presetOf('Open', 'Open plain'), 'collaboration');
    assert.equal(presetOf('Open', 'Open armed'), 'default', 'a research team in an unpinned class');
    assert.equal(presetOf('Pinned', 'Pinned plain'), 'default', 'a pinned class publishes with the default');
    assert.equal(presetOf('LocalPin', 'Local pin'), 'default');
    assert.equal(presetOf('Untouched', 'Untouched'), 'default', 'a class that never touched the setting');
    // The doc's top-level keys are exactly what the rule allows.
    assert.deepEqual(Object.keys(doc('Open')).sort(), ['className', 'publishedBy', 'teams', 'updatedAt']);
    // Untouched scores exactly what the engine scored before presets.
    const t = doc('Untouched').teams[0];
    const raw = LB._deriveSessionMetrics({ condition: 'not_assigned' }, feed[4].events);
    assert.equal(t.compositeScore, referenceComposite(raw));
    // Reads only: no condition or class write.
    assert.deepEqual([...new Set(fb.writes.map((w) => w.col))], ['classLeaderboards']);
    assert.deepEqual(ls.writes, []);

    // A failed class read publishes every class with the default.
    const fb2 = fakeFirebase({ classes, failClasses: true });
    const LB2 = engine(storage(), { firebase: fb2.firebase });
    LB2.init({ weights: 'default' });
    assert.equal(await LB2.publishClassSnapshots(feed), true);
    for (const w of fb2.writes) {
        for (const team of w.data.teams) assert.equal(team.weights.preset, 'default', w.id + ' ' + team.teamName);
    }
});

// A teacher who corrected a class's name lost its board: the runs before the
// change were published under the old name only, the hub's board for the class
// said "No data yet", and the next lesson started a second board from nothing.
// Fails against the unmodified tree: 1 of 2.

test('after a rename a class keeps one board, under its new name, with its own preset', async () => {
    const feed = [
        run({ team: 'Team Atlas', className: 'Ψυξη 1', sessionId: 'before', scenarioId: 'hvac-01' }),
        run({ team: 'Team Atlas', className: 'Ψύξη Α1', sessionId: 'after', scenarioId: 'hvac-02' }),
        run({ team: 'Team Nova', className: 'Άλλη', sessionId: 'other' }),
    ];
    feed.forEach((e, i) => Object.assign(e.session, { teacherUid: 'T1', classId: i < 2 ? 'C01' : 'C02' }));
    const fb = fakeFirebase({ classes: [
        { name: 'Ψύξη Α1', specId: 'C01', leaderboardWeights: 'collaboration' }, { name: 'Άλλη', specId: 'C02' }] });
    const LB = engine(storage(), { firebase: fb.firebase });
    LB.init({});
    assert.equal(await LB.publishClassSnapshots(feed), true);
    assert.deepEqual(fb.writes.map((w) => [w.id, w.data.className, JSON.stringify(w.data.teams.map((t) => t.sessionCount))]),
        [['T1__Ψύξη Α1', 'Ψύξη Α1', '[2]'], ['T1__Άλλη', 'Άλλη', '[1]']]);
    assert.equal(fb.writes[0].data.teams[0].weights.preset, 'collaboration');
});

test('a run without a class id keeps its own name; one of a deleted class or of another teacher is not published', async () => {
    const feed = [
        run({ team: 'A', className: 'Other teacher', sessionId: 'a' }),
        run({ team: 'B', className: 'Deleted', sessionId: 'b' }),
        run({ team: 'C', className: 'No id', sessionId: 'c' }),
    ];
    Object.assign(feed[0].session, { teacherUid: 'T2', classId: 'C01' });
    Object.assign(feed[1].session, { teacherUid: 'T1', classId: 'C09' });
    Object.assign(feed[2].session, { teacherUid: 'T1' });
    const fb = fakeFirebase({ classes: [{ name: 'Mine', specId: 'C01' }] });
    const LB = engine(storage(), { firebase: fb.firebase });
    LB.init({});
    assert.equal(await LB.publishClassSnapshots(feed), true);
    assert.deepEqual(fb.writes.map((w) => w.data.className), ['No id']);
    // With no answer on the class list nothing is taken for deleted.
    const fb2 = fakeFirebase({ failClasses: true });
    const LB2 = engine(storage(), { firebase: fb2.firebase });
    LB2.init({});
    await LB2.publishClassSnapshots(feed);
    assert.deepEqual(fb2.writes.map((w) => w.data.className), ['Deleted', 'No id']);
});

// ── the hub ─────────────────────────────────────────────────────────────────

test('case 13: Settings has a Leaderboard scoring row; its handler saves the class entry and nothing else', async () => {
    const fn = body(HUB, 'function mcRenderSettingsSubtab() {');
    assert.match(fn, /hubT\('hub\.mc\.settings\.weightsHdr', 'Leaderboard scoring'\)/);
    assert.match(fn, /<select id="mc-settings-weights" aria-label="\$\{hubT\('hub\.mc\.settings\.weightsHdr', 'Leaderboard scoring'\)\}" data-on-change="mcSettingsUpdateWeights\(this\.value\)" \$\{weightsLocked \? 'disabled' : ''\}/);
    assert.match(fn, /'mc-settings-weights-status'/);
    // After the deliberation time, before the class name.
    assert.ok(fn.indexOf('id="mc-settings-deliberation"') < fn.indexOf('id="mc-settings-weights"'));
    assert.ok(fn.indexOf('id="mc-settings-weights"') < fn.indexOf('id="mc-settings-rename-input"'));

    const handler = body(HUB, 'async function mcSettingsUpdateWeights(value) {');
    for (const forbidden of [/saveConditionAssignments/, /setClassCondition/, /condition_assigned/,
        /marsvet-condition['"]/, /setCondition\(/, /events'\)\.add/, /teacherConditions/]) {
        assert.doesNotMatch(handler, forbidden, 'a scoring change touches no research apparatus');
    }
    const exec = async ({ pin = null, value, stored = {} }) => {
        const saved = [];
        const status = [];
        let repaints = 0;
        const ctx = {
            AppState: { getSelectedClassName: () => 'K' },
            getClasses: () => [{ name: 'K', week: 2, ...stored }, { name: 'Other', week: 1, leaderboardWeights: 'writing' }],
            saveClasses: (c) => saved.push(JSON.parse(JSON.stringify(c))),
            getConditionAssignments: () => (pin ? { K: { condition: pin } } : {}),
            mcRenderSettingsSubtab: () => { repaints++; },
            mcSettingsShowStatus: (id, msg, type) => status.push([id, msg, type]),
            hubT: (k, d) => d,
        };
        ctx.window = ctx;
        withMV(vm.createContext(ctx));
        await vm.runInContext([
            body(HUB, 'const CONDITION_LABELS = {') + ';',
            body(HUB, 'function mcClassPinnedCondition(className) {'),
            body(HUB, 'function mcValidLeaderboardWeights(id) {'),
            body(HUB, 'function mcLeaderboardWeightsLocked(className) {'),
            handler,
            'mcSettingsUpdateWeights(' + JSON.stringify(value) + ');',
        ].join('\n'), ctx);
        return { saved, status, repaints };
    };
    let r = await exec({ value: 'collaboration' });
    assert.equal(r.saved.length, 1);
    assert.deepEqual(r.saved[0], [{ name: 'K', week: 2, leaderboardWeights: 'collaboration' },
        { name: 'Other', week: 1, leaderboardWeights: 'writing' }], 'only the selected class\'s field changes');
    assert.deepEqual(r.status, [['mc-settings-weights-status', 'Set to Collaboration first', 'success']]);
    r = await exec({ value: 'writing' });
    assert.deepEqual(r.status[0][1], 'Set to Writing first');
    // Standard removes the field: the record is again that of an untouched class.
    r = await exec({ value: 'default', stored: { leaderboardWeights: 'collaboration' } });
    assert.deepEqual(r.saved[0][0], { name: 'K', week: 2 });
    assert.equal(r.status[0][1], 'Set to Standard');
    // Anything else is refused without a save.
    r = await exec({ value: 'standard' });
    assert.equal(r.saved.length, 0);
    assert.equal(r.status[0][2], 'error');
    // Locked by a research pin: nothing saved, whatever is picked; the row snaps back.
    for (const pin of ARMS) {
        for (const value of ['default', 'writing', 'collaboration']) {
            r = await exec({ pin, value, stored: { leaderboardWeights: 'collaboration' } });
            assert.equal(r.saved.length, 0, `${pin} ${value}: the stored preset is kept, not changed`);
            assert.equal(r.repaints, 1);
        }
    }
});

/** The hub's real Settings pane for one class, rendered into a stand-in. */
function renderWeightsRow({ cls, pin = null, teams = [] }) {
    const pane = { innerHTML: '' };
    const ctx = {
        document: {
            addEventListener() {}, readyState: 'complete', documentElement: {},
            querySelectorAll: () => [], querySelector: () => null,
            getElementById: (id) => (id === 'mc-sub-settings' ? pane : null),
        },
        localStorage: storage(),
        console: { log() {}, warn() {}, error() {} },
        AppState: { getSelectedClassName: () => cls.name, getClassSpecId: () => 'C05' },
        TeamManager: { getAllTeams: () => teams },
        getClasses: () => [cls],
        getConditionAssignments: () => (pin ? { [cls.name]: { condition: pin } } : {}),
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/hub-i18n.js'), ctx);
    vm.runInContext([
        body(HUB, 'function hubT(key, fallback) {'),
        body(HUB, 'const CONDITION_LABELS = {') + ';',
        body(HUB, 'function mcClassPinnedCondition(className) {'),
        body(HUB, 'function mcValidDeliberationSeconds(n) {'),
        body(HUB, 'function mcDeliberationOptionsHtml(selected, defaultOnly) {'),
        body(HUB, 'function mcDeliberationLocked(className) {'),
        body(HUB, 'function mcValidLeaderboardWeights(id) {'),
        body(HUB, 'function mcLeaderboardPresets() {'),
        body(HUB, 'function mcLeaderboardWeightsOptionsHtml(selected, defaultOnly) {'),
        body(HUB, 'function mcLeaderboardWeightsLocked(className) {'),
        // The CEFR level row (never locked) renders with the rest.
        body(HUB, 'function mcValidCefrLevel(level) {'),
        body(HUB, 'function mcCefrLevels() {'),
        body(HUB, 'function mcCefrLevelOptionsHtml(selected) {'),
        body(HUB, 'function mcClassInfoShared(cls, pin) {'),
        body(HUB, 'function mcRenderSettingsSubtab() {'),
        'mcRenderSettingsSubtab();',
    ].join('\n'), ctx);
    const html = pane.innerHTML;
    const at = html.indexOf('Leaderboard scoring</div>');
    assert.notEqual(at, -1, 'the scoring row rendered');
    const row = html.slice(at, html.indexOf('</select>', at) + '</select>'.length);
    const select = row.slice(row.indexOf('<select id="mc-settings-weights"'));
    return {
        help: row.slice(0, row.indexOf('<select')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
        disabled: /^<select[^>]*\sdisabled\s/.test(select),
        options: [...select.matchAll(/<option value="(\w+)" (selected)?>([^<]*)<\/option>/g)]
            .map((m) => ({ value: m[1], selected: !!m[2], text: m[3] })),
    };
}

test('case 14: the row offers three plainly named presets, lists their weights, and a pinned class shows Standard, read-only', () => {
    let r = renderWeightsRow({ cls: { name: 'Open', week: 2 } });
    assert.equal(r.disabled, false);
    // Short names: a list of weights does not fit the select's width.
    assert.deepEqual(r.options, [
        { value: 'default', selected: true, text: 'Standard (default)' },
        { value: 'writing', selected: false, text: 'Writing first' },
        { value: 'collaboration', selected: false, text: 'Collaboration first' },
    ]);
    assert.equal(r.help, 'Leaderboard scoring How the leaderboard splits 85 points between the three criteria: Standard: word count 35, turn balance 25, info sharing 25 '
        + 'Writing first: word count 45, turn balance 20, info sharing 20 '
        + 'Collaboration first: word count 25, turn balance 30, info sharing 30 '
        + 'Every option adds the same +15 for consensus. Students see the weights on their Performance Breakdown.');
    r = renderWeightsRow({ cls: { name: 'Open', week: 2, leaderboardWeights: 'collaboration' } });
    assert.deepEqual(r.options.filter((o) => o.selected).map((o) => o.value), ['collaboration']);
    r = renderWeightsRow({ cls: { name: 'Open', week: 2, leaderboardWeights: 'bogus' } });
    assert.deepEqual(r.options.filter((o) => o.selected).map((o) => o.value), ['default'], 'an unknown value reads Standard');

    const cls = { name: 'Pinned', week: 1, leaderboardWeights: 'collaboration' };
    for (const pin of ARMS) {
        r = renderWeightsRow({ cls, pin });
        assert.equal(r.disabled, true, pin + ': read-only');
        assert.deepEqual(r.options, [{ value: 'default', selected: true, text: 'Standard (default)' }]);
        assert.match(r.help, /while it is assigned, teams are scored with the study's standard weights/);
    }
    assert.equal(cls.leaderboardWeights, 'collaboration', 'rendering changes nothing stored');
    r = renderWeightsRow({ cls: { name: 'Open', week: 2 }, teams: [{ id: 'a', condition: 'AR_ASYMMETRIC' }] });
    assert.equal(r.disabled, false);
    assert.match(r.help, /Some teams in the class already carry a research condition, so they are scored with the standard weights\.$/);

    // The help states the engine's weights: the documented defaults stay true.
    const LB = engine();
    const help = renderWeightsRow({ cls: { name: 'Open', week: 2 } }).help;
    const names = { default: 'Standard', writing: 'Writing first', collaboration: 'Collaboration first' };
    for (const [id, w] of Object.entries(LB.WEIGHT_PRESETS)) {
        const rec = LB.weightsRecord(id);
        assert.ok(help.includes(`${names[id]}: word count ${rec.wordCount}, turn balance ${rec.turnBalance}, `
            + `info sharing ${rec.infoSharing}`), id);
        assert.equal(w.consensusBonus, 15, 'the help says every option adds +15');
    }
});

test('case 15: saveClasses drops a preset the rules would refuse; the pane scores with the class\'s preset', () => {
    const ctx = { getClasses: () => [], getConditionAssignments: () => ({}) };
    withMV(vm.createContext(ctx));
    vm.runInContext([
        body(HUB, 'function mcValidDeliberationSeconds(n) {'),
        body(HUB, 'function mcValidLeaderboardWeights(id) {'),
        body(HUB, 'function mcSanitiseClassSettings(c) {'),
    ].join('\n'), ctx);
    const bad = { name: 'A', leaderboardWeights: 'standard', infoMode: 'shared' };
    const out = ctx.mcSanitiseClassSettings(bad);
    assert.equal('leaderboardWeights' in out, false);
    assert.equal(out.infoMode, 'shared', 'the valid sibling survives');
    assert.equal(bad.leaderboardWeights, 'standard', 'the caller\'s object is left alone');
    for (const ok of ['default', 'writing', 'collaboration']) {
        assert.equal(ctx.mcSanitiseClassSettings({ name: 'B', leaderboardWeights: ok }).leaderboardWeights, ok);
    }

    // The Leaderboard pane: init() is told the class's preset, Standard when locked.
    const pane = body(HUB, 'function ahSwitchSubtab(name, btn) {');
    assert.match(pane, /LeaderboardSystem\.init\(\{ classId: lbSpec \|\| 'default-class', className: lbName,\s*\n\s*weights: mcLeaderboardPresetFor\(lbName\) \}\);/);
    const presetFor = (className, classes, pins = {}) => {
        const c = { getClasses: () => classes, getConditionAssignments: () => pins };
        withMV(vm.createContext(c));
        vm.runInContext([
            body(HUB, 'const CONDITION_LABELS = {') + ';',
            body(HUB, 'function mcClassPinnedCondition(className) {'),
            body(HUB, 'function mcValidLeaderboardWeights(id) {'),
            body(HUB, 'function mcLeaderboardWeightsLocked(className) {'),
            body(HUB, 'function mcLeaderboardPresetFor(className) {'),
        ].join('\n'), c);
        return c.mcLeaderboardPresetFor(className);
    };
    const list = [{ name: 'K', leaderboardWeights: 'writing' }, { name: 'L' }, { name: 'M', leaderboardWeights: 'nope' }];
    assert.equal(presetFor('K', list), 'writing');
    assert.equal(presetFor('L', list), 'default');
    assert.equal(presetFor('M', list), 'default');
    assert.equal(presetFor(null, list), 'default', 'no class selected');
    assert.equal(presetFor('K', list, { K: { condition: 'AR_SYMMETRIC' } }), 'default', 'a pinned class');
});

test('case 16: the New class modal offers it, stores only a change, and none under a research condition', async () => {
    assert.match(HUB, /<label for="mc-v2-new-weights"[^>]*data-i18n="hub\.mc\.modal\.weights">Leaderboard scoring<\/label>/);
    assert.match(HUB, /<select id="mc-v2-new-weights"/);
    assert.match(body(HUB, 'function mcV2OpenCreateClassModal() {'),
        /weightsSel\.innerHTML = mcLeaderboardWeightsOptionsHtml\('default', false\);/);
    const sync = body(HUB, 'function mcV2SyncNewClassLocks() {');
    assert.match(sync, /if \(locked\) weightsSel\.value = 'default';\s*\n\s*weightsSel\.disabled = locked;/);
    assert.match(sync, /if \(weightsSel\) weightsSel\.value = mcV2NewClassOwnChoice\.weights;/,
        '"Not assigned" again gives back the teacher\'s choice');

    const submit = body(HUB, 'async function mcV2SubmitCreateClass() {');
    const create = async ({ weights, condition = '' }) => {
        const saved = [];
        const pins = [];
        const el = (value) => ({ value, focus() {}, style: {}, textContent: '' });
        const fields = {
            'mc-v2-new-name': el('Tourism 2B'), 'mc-v2-new-week': el('1'),
            'mc-v2-new-deliberation': el('30'), 'mc-v2-new-info': el('role'), 'mc-v2-new-weights': el(weights),
        };
        const noop = () => {};
        const ctx = {
            document: { getElementById: (id) => fields[id] || null, querySelectorAll: () => [] },
            getClasses: () => [],
            saveClasses: (c) => saved.push(JSON.parse(JSON.stringify(c))),
            getConditionAssignments: () => ({}),
            saveConditionAssignments: (a) => pins.push(a),
            mcV2GetSelectedRadio: (g) => (g === 'mc-v2-condition' ? condition : 'tourism'),
            mcV2SetCreateClassError: (m) => { if (m) throw new Error(m); },
            hubT: (k, d) => d,
            mcV2CloseCreateClassModal: noop, mcRenderClassList: noop, mcRenderDetailHeader: noop,
            mcV2ApplyMode: noop, mcV2RenderClassScreen: noop, setTimeout: noop,
            Date, JSON,
        };
        ctx.window = ctx;
        withMV(vm.createContext(ctx));
        await vm.runInContext([
            'var mcActiveSubtab = null;',
            body(HUB, 'const CONDITION_LABELS = {') + ';',
            body(HUB, 'function mcValidDeliberationSeconds(n) {'),
            body(HUB, 'function mcValidLeaderboardWeights(id) {'),
            submit,
            'mcV2SubmitCreateClass();',
        ].join('\n'), ctx);
        return { cls: saved[0][0], pins };
    };
    assert.equal((await create({ weights: 'collaboration' })).cls.leaderboardWeights, 'collaboration');
    assert.equal((await create({ weights: 'writing' })).cls.leaderboardWeights, 'writing');
    assert.equal('leaderboardWeights' in (await create({ weights: 'default' })).cls, false, 'the default is left implicit');
    assert.equal('leaderboardWeights' in (await create({ weights: 'bogus' })).cls, false);
    for (const condition of ARMS) {
        const r = await create({ weights: 'collaboration', condition });
        assert.equal('leaderboardWeights' in r.cls, false, condition + ': the arm scores with the default');
        assert.equal(r.pins.length, 1, 'the condition itself is still assigned as before');
    }
});

// ── one list of presets everywhere ─────────────────────────────────────────

test('case 17: the engine, the rules, the hub and the student cache name the same presets', () => {
    const LB = engine();
    const ids = Object.keys(LB.WEIGHT_PRESETS);
    const rulesList = RULES.match(/preset in \[([^\]]*)\]/);
    assert.ok(rulesList, 'the rules check the preset against a list');
    assert.deepEqual(rulesList[1].split(',').map((x) => x.trim().replace(/'/g, '')), ids);
    assert.match(RULES, /c\.get\('leaderboardWeights', 'default'\)/);
    const ctx = {};
    withMV(vm.createContext(ctx));
    vm.runInContext(body(HUB, 'function mcValidLeaderboardWeights(id) {'), ctx);
    for (const id of ids) assert.equal(ctx.mcValidLeaderboardWeights(id), true, id);
    for (const bad of ['Default', 'standard', '', null, undefined, 35]) {
        assert.equal(ctx.mcValidLeaderboardWeights(bad), false, String(bad));
    }
    // app.js caches every non-default preset.
    const method = body(APP, '_applyClassSettings(cls) {');
    for (const id of ids.filter((x) => x !== 'default')) assert.ok(method.includes(`preset === '${id}'`), id);
});

test('case 18: the setting writes no research-condition event and leaves the condition apparatus alone', () => {
    // No settings change except a research arm is logged in the hub; the weights
    // setting is not either. The engine only reads arms.
    const hubCode = [
        body(HUB, 'async function mcSettingsUpdateWeights(value) {'),
        body(HUB, 'function mcLeaderboardPresetFor(className) {'),
        body(HUB, 'function mcLeaderboardWeightsLocked(className) {'),
    ].join('\n');
    assert.doesNotMatch(hubCode, /condition_assigned|logEvent|trackEvent|saveConditionAssignments|setClassCondition/);
    for (const sig of ['resolveClassPreset() {', '_deviceResearchArm() {', '_presetForSession(session, classPreset) {',
        'async _fetchClassPresets(db, uid) {']) {
        assert.doesNotMatch(body(LBS, sig), /setCondition|\)\.set\(|\.update\(|setItem|removeItem|\.add\(|condition_assigned/, sig);
    }
    // The condition module knows nothing of the setting.
    assert.ok(!/leaderboardWeights|marsvet-leaderboard-weights/.test(read('ar-app/js/condition-system.js')));
});
