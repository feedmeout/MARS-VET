/**
 * The live dashboard's per-team indicators, and the alert for a team whose
 * collaboration is dropping.
 *
 * Paper 3 (Capacity building): "a live-monitoring dashboard presents per-team
 * indicators, from elapsed time and collaboration score to the per-role share
 * of logged contributions and the writing status, and raises alerts when a
 * team stalls or its collaboration deteriorates".
 *
 * What the team card had: collaboration score, members, last active and four
 * role icons. What it lacked: elapsed time, the per-role share of the team's
 * logged contributions (the counts existed — _teamTurnCounts feeds the
 * selected team's doughnut — but not on the card), and any writing status.
 * And the collaboration alert compared a RUNNING MAXIMUM with 30%, so it could
 * never report a decline.
 *
 * Now:
 *   - js/collab-trend.js holds ONE rule for "collaboration dropping": a role
 *     that took part earlier in the session has logged nothing for ten
 *     minutes while its teammates logged at least three contributions;
 *   - the dashboard's checkGroupAlerts raises `collaboration_dropping` from it,
 *     and the attention rail raises the `collab-dropping` card from it, on the
 *     hub and the dashboard alike;
 *   - the card shows Elapsed, a per-role share bar with each role's
 *     percentage, and the writing status of the team's current station from
 *     the teamDrafts cache the attention queue already keeps.
 *
 * Every piece runs here, in node:vm, from the shipped files.
 *
 * Fails against the unmodified tree: every case (18 of 18); js/collab-trend.js
 * did not exist.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const CT = read('ar-app/js/contribution-types.js');
const TREND = read('ar-app/js/collab-trend.js');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');
const SPEC = JSON.parse(read('ar-app/teacher-dashboard/attention-spec.json'));
const MIN = 60 * 1000;

function trend() {
    const ctx = {};
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(CT, ctx);
    vm.runInContext(TREND, ctx);
    return ctx.MARSVET_CollabTrend;
}

const at = (now, role, eventType, ago) => ({ role, eventType, tsMs: now - ago * MIN });

// ── the rule ───────────────────────────────────────────────────────────────

test('collab-trend: a role that dropped out while teammates carry on is "dropping"', () => {
    const T = trend();
    const now = Date.now();
    const r = T.assess([
        at(now, 'narrator', 'hotspot_tap', 18),
        at(now, 'narrator', 'cases_info_sharing', 14),     // last act: 14 min ago
        at(now, 'critic', 'decision_vote', 13),            // last act: 13 min ago
        at(now, 'recorder', 'cases_collaborative_contribution', 7),
        at(now, 'recorder', 'cases_collaborative_contribution', 5),
        at(now, 'navigator', 'decision_vote', 2),
    ], { sinceMs: now - 25 * MIN, now });
    assert.equal(r.reading, true);
    assert.equal(r.dropping, true);
    assert.deepEqual([...r.quietRoles], ['narrator', 'critic'], 'in role order');
    assert.equal(r.quietMin, 13, 'the shortest silence, so "at least" holds for both');
    assert.equal(r.teammateTurns, 3);
});

test('collab-trend: no reading before a full window, or with one role', () => {
    const T = trend();
    const now = Date.now();
    const events = [at(now, 'critic', 'decision_vote', 8), at(now, 'recorder', 'cases_collaborative_contribution', 1)];
    assert.equal(T.assess(events, { sinceMs: now - 9 * MIN, now }).reading, false,
        'nine minutes into the session there is no ten-minute window yet');
    assert.equal(T.assess([at(now, 'recorder', 'decision_vote', 2)], { sinceMs: now - 30 * MIN, now }).reading, false);
    assert.equal(T.assess(events, { now }).reading, false, 'no session start, no reading');
});

test('collab-trend: teammates must still be contributing — a team that went quiet together is not a drop', () => {
    const T = trend();
    const now = Date.now();
    const r = T.assess([
        at(now, 'critic', 'decision_vote', 15),
        at(now, 'recorder', 'cases_collaborative_contribution', 6),
        at(now, 'recorder', 'cases_collaborative_contribution', 4),
    ], { sinceMs: now - 25 * MIN, now });
    assert.equal(r.reading, true);
    assert.equal(r.dropping, false, 'two turns are under the floor of three');
    assert.equal(T.MIN_TEAMMATE_TURNS, 3);
    assert.equal(T.WINDOW_MIN, 10);
});

test('collab-trend: a decline, not a level — a role never heard from is not reported', () => {
    const T = trend();
    const now = Date.now();
    const r = T.assess([
        at(now, 'recorder', 'cases_collaborative_contribution', 8),
        at(now, 'recorder', 'cases_collaborative_contribution', 6),
        at(now, 'navigator', 'decision_vote', 3),
        at(now, 'navigator', 'hotspot_tap', 2),
    ], { sinceMs: now - 30 * MIN, now });
    assert.equal(r.dropping, false, 'the Critic and Narrator never acted; not-joined / team-stuck own that');
});

test('collab-trend: passive or untagged events are not participation, and old sessions do not count', () => {
    const T = trend();
    const now = Date.now();
    const r = T.assess([
        at(now, 'critic', 'decision_vote', 15),
        at(now, 'critic', 'station_content_delivered', 2),   // delivered TO the device, not an act
        { eventType: 'decision_vote', tsMs: now - 2 * MIN },  // no role
        at(now, 'critic', 'decision_vote', 60),             // before the session
        at(now, 'recorder', 'cases_collaborative_contribution', 5),
        at(now, 'recorder', 'cases_collaborative_contribution', 4),
        at(now, 'recorder', 'cases_collaborative_contribution', 3),
    ], { sinceMs: now - 30 * MIN, now });
    assert.equal(r.dropping, true);
    assert.deepEqual([...r.quietRoles], ['critic']);
    assert.equal(r.quietMin, 15);
});

// ── the dashboard ─────────────────────────────────────────────────────────

function dashboard({ drafts = null } = {}) {
    const win = {};
    const ctx = {
        window: win,
        document: { addEventListener() {}, getElementById: () => null, querySelector: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(CT, ctx);
    vm.runInContext(TREND, ctx);
    vm.runInContext(DASH, ctx);
    if (drafts !== undefined) {
        win.AttentionQueue = { getTeamDrafts: () => drafts };
    }
    const D = win.Dashboard;
    const now = Date.now();
    D.classSession = { state: 'active', startTime: new Date(now - 30 * MIN).toISOString() };
    D.groups = {};
    return { D, now };
}

function group(D, now, extra = {}) {
    D.groups['Team A'] = {
        id: 'Team A', color: '#000', status: 'active', hasProgress: true, currentLocation: 1, progress: 100,
        collaborationScore: 55, lastActivity: now, lastSignalMs: now,
        sessions: [
            { id: 's1', role: 'recorder', teamId: 'team_1', startTime: new Date(now - 22 * MIN).toISOString() },
            { id: 's2', role: 'critic', teamId: 'team_1', startTime: new Date(now - 21 * MIN).toISOString() },
        ],
        teamData: { id: 'team_1', code: 'MARS-AB12' },
        ...extra,
    };
    return D.groups['Team A'];
}

test('the card shows elapsed time from the team\'s first session', () => {
    const { D, now } = dashboard();
    group(D, now);
    const html = D.createGroupCardHTML('Team A');
    assert.match(html, /<div class="metric-value">22m<\/div>\s*<div class="metric-label">Elapsed<\/div>/);
    // No start known at all: a dash, never NaN.
    group(D, now, { sessions: [{ id: 's1', role: 'recorder' }] });
    assert.match(D.createGroupCardHTML('Team A'), /<div class="metric-value">—<\/div>\s*<div class="metric-label">Elapsed<\/div>/);
    assert.ok(!/NaN/.test(D.createGroupCardHTML('Team A')));
});

test('the card shows each role\'s share of the logged contributions', () => {
    const { D, now } = dashboard();
    group(D, now);
    const turn = (role, t) => ({ teamName: 'Team A', role, eventType: t, tsMs: now - MIN });
    D._teamEvents = [
        turn('recorder', 'cases_collaborative_contribution'),
        turn('recorder', 'cases_collaborative_contribution'),
        turn('recorder', 'cases_collaborative_contribution'),
        turn('critic', 'cases_info_sharing'),
        turn('critic', 'hotspot_tap'),                          // not a turn
        { teamName: 'Team B', role: 'navigator', eventType: 'decision_vote', tsMs: now },  // another team
    ];
    const html = D.createGroupCardHTML('Team A');
    assert.match(html, /aria-label="Share of logged contributions: Navigator 0%, Narrator 0%, Recorder 75%, Critic 25%"/);
    const pcts = [...html.matchAll(/<span class="role-share-pct">([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(pcts, ['0%', '0%', '75%', '25%']);
    assert.equal((html.match(/class="share-seg"/g) || []).length, 2, 'one segment per contributing role');
});

test('no contributions yet is dashes and an empty bar, not an even split', () => {
    const { D, now } = dashboard();
    group(D, now);
    D._teamEvents = [];
    const html = D.createGroupCardHTML('Team A');
    assert.match(html, /aria-label="No contributions logged yet"/);
    assert.ok(!/class="share-seg"/.test(html));
    const pcts = [...html.matchAll(/<span class="role-share-pct">([^<]*)<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(pcts, ['—', '—', '—', '—']);
});

const writing = (html) => (html.match(/<div class="group-writing ([a-z-]+)">[\s\S]*?\s(Writing: [^<]*?)\s*<\/div>/) || []).slice(1);

test('writing status: Not started, Drafting n words, Submitted — for the current station', () => {
    const now = Date.now();
    const draft = (o) => ({ teamKey: 'team_1', scenarioId: 'hvac-01', locationIndex: 1, text: '', submitted: false,
        wordCount: null, updatedAtMs: now - MIN, ...o });
    const feed = (drafts) => ({ teamKeys: ['team_1', 'code_MARS-AB12'], drafts });

    let { D } = dashboard({ drafts: feed([draft({ locationIndex: 0, submitted: true, wordCount: 80 })]) });
    group(D, now);
    // It is a report sent (re-test 3 Dec, R19: Team A's card read
    // "Drafting · 7 words" beside its 126-word report in the feed).
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['not-started', 'Writing: Not started · 1 report sent'],
        'station 1\'s submitted draft does not describe station 2');

    ({ D } = dashboard({ drafts: feed([draft({ text: 'The compressor short-cycles every few minutes' })]) }));
    group(D, now);
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['drafting', 'Writing: Drafting · 6 words']);

    // The draft a device without the team doc publishes under the team code.
    ({ D } = dashboard({ drafts: feed([draft({ teamKey: 'code_MARS-AB12', text: 'one' })]) }));
    group(D, now);
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['drafting', 'Writing: Drafting · 1 word']);

    ({ D } = dashboard({ drafts: feed([draft({ text: 'x y', submitted: true, wordCount: 64 })]) }));
    group(D, now);
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['submitted', 'Writing: Submitted · 64 words']);

    // A draft from before the class session started is an earlier lesson's.
    ({ D } = dashboard({ drafts: feed([draft({ text: 'old words', updatedAtMs: now - 3 * 60 * MIN })]) }));
    group(D, now);
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['not-started', 'Writing: Not started']);
});

test('writing status is unknown — never "Not started" — when the draft feed is not live for the team', () => {
    const now = Date.now();
    let { D } = dashboard({ drafts: null });
    group(D, now);
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['unknown', 'Writing: —']);

    ({ D } = dashboard({ drafts: { teamKeys: ['team_9'], drafts: [] } }));
    group(D, now);
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['unknown', 'Writing: —'],
        'a team outside the feed\'s keys is unknown to it, not draft-less');

    ({ D } = dashboard({ drafts: undefined }));   // no AttentionQueue on the page at all
    group(D, now);
    assert.deepEqual(writing(D.createGroupCardHTML('Team A')), ['unknown', 'Writing: —']);
});

test('the card still escapes the student-controlled team name', () => {
    const { D, now } = dashboard();
    D.groups['<b>x</b>'] = { ...group(D, now), id: '<b>x</b>' };
    const html = D.createGroupCardHTML('<b>x</b>');
    assert.ok(!html.includes('<b>x</b>'));
});

// ── the attention rail ────────────────────────────────────────────────────

function queue({ teams, db = null, toasts = [] }) {
    const win = {
        TeamManager: { getAllTeams: () => teams },
        AppState: { getClassSpecId: (name) => (name ? 'C00' : null) },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        location: { pathname: '/hub.html', href: '' },
        db,
    };
    const ctx = {
        window: win,
        document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null,
            getElementById: () => null,
            createElement: () => {
                const el = { style: {}, setAttribute() {}, remove() {} };
                Object.defineProperty(el, 'textContent', { set(v) { toasts.push(String(v)); }, get() { return ''; } });
                return el;
            },
            body: { appendChild() {} }, currentScript: null },
        localStorage: win.localStorage,
        navigator: {},
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: false }),
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    // The rule is a window global on the page; load it into the same window.
    const trendCtx = { window: win };
    vm.createContext(trendCtx);
    vm.runInContext(CT, trendCtx);
    vm.runInContext(TREND, trendCtx);
    vm.runInContext(AQ, ctx);
    return win.AttentionQueue;
}

const session = (now, o = {}) => ({ sessionId: 'session_x', className: 'Default Class', classCode: 'MARS-TEST',
    startTime: new Date(now - 30 * MIN).toISOString(), durationMs: 45 * MIN, state: 'active', ...o });
const ev = (now, teamId, role, eventType, ago) =>
    ({ teamId, role, eventType, timestamp: new Date(now - ago * MIN).toISOString() });

function dropEvents(now, teamId) {
    return [
        ev(now, teamId, 'critic', 'cases_info_sharing', 17),
        ev(now, teamId, 'recorder', 'cases_collaborative_contribution', 6),
        ev(now, teamId, 'recorder', 'cases_collaborative_contribution', 5),
        ev(now, teamId, 'navigator', 'decision_vote', 2),
    ];
}

test('rail: collab-dropping cards an AR team whose role went quiet', () => {
    const now = Date.now();
    const team = { id: 'team_1', code: 'MARS-1', name: 'Team One', condition: 'AR_SYMMETRIC', maxSize: 4, members: ['a', 'b', 'c'] };
    const aq = queue({ teams: [team] });
    aq._caches.recentEvents = dropEvents(now, 'team_1');
    const out = aq._test.evalCollabDropping(session(now), [team], now);
    assert.equal(out.length, 1);
    const c = out[0];
    assert.equal(c.signal, 'collab-dropping');
    assert.equal(c.id, 'collab-dropping:team_1', 'stable per team, so a dismissal holds');
    assert.equal(c.who, 'Team One');
    assert.equal(c.priority, SPEC.signals['collab-dropping'].priority);
    assert.equal(c.tokens.minutes, '17');
    assert.equal(c.tokens.roles, 'Critic', 'resolved in the reader\'s language, a string');
    assert.equal(c.meta.teamId, 'team_1');
});

test('rail: no card for a paper-arm team, a locked session, or a team in step', () => {
    const now = Date.now();
    const paper = { id: 'team_p', code: 'MARS-P', name: 'Paper', condition: 'PAPER_ASYMMETRIC', members: ['a'] };
    const ar = { id: 'team_1', code: 'MARS-1', name: 'Team One', condition: 'AR_ASYMMETRIC', members: ['a'] };
    const aq = queue({ teams: [paper, ar] });
    aq._caches.recentEvents = dropEvents(now, 'team_p');
    // .length, not deepEqual([]): the arrays come from the vm realm.
    assert.equal(aq._test.evalCollabDropping(session(now), [paper], now).length, 0,
        'a paper team logs no app telemetry; carding it would bias attention by arm');
    aq._caches.recentEvents = dropEvents(now, 'team_1');
    assert.equal(aq._test.evalCollabDropping(session(now), [ar], now).length, 1, 'the AR team does card');
    assert.equal(aq._test.evalCollabDropping(session(now, { state: 'locked' }), [ar], now).length, 0);
    aq._caches.recentEvents = dropEvents(now, 'team_1').concat([ev(now, 'team_1', 'critic', 'hotspot_tap', 1)]);
    assert.equal(aq._test.evalCollabDropping(session(now), [ar], now).length, 0, 'the critic is back');
});

test('rail: the rail and the dashboard read the same rule', () => {
    assert.match(AQ, /var CTr = window\.MARSVET_CollabTrend;/);
    assert.match(DASH, /const CTr = window\.MARSVET_CollabTrend;/);
    // Loaded before the rail on both pages that mount it.
    for (const [page, tag] of [['ar-app/hub.html', 'js/collab-trend.js'],
        ['ar-app/teacher-dashboard/index.html', '../js/collab-trend.js']]) {
        const html = read(page);
        const t = html.indexOf(`<script src="${tag}"></script>`);
        const q = html.indexOf('attention-queue.js"');
        assert.ok(t !== -1 && t < q, `${page} must load collab-trend.js before attention-queue.js`);
    }
});

test('rail: the signal is in the spec, both languages, ordered, with an action the queue handles', () => {
    const sig = SPEC.signals['collab-dropping'];
    assert.ok(sig, 'attention-spec.json lacks collab-dropping');
    for (const f of ['headline', 'detail']) {
        assert.ok(sig[f].en && sig[f].el, `${f} needs en and el`);
    }
    assert.match(sig.detail.en, /\{roles\}/);
    assert.match(sig.detail.en, /\{minutes\}/);
    assert.match(sig.detail.el, /\{roles\}/);
    assert.match(sig.detail.el, /\{minutes\}/);
    assert.ok(SPEC.ordering.includes('collab-dropping'));
    assert.ok(SPEC.ordering.indexOf('collab-dropping') < SPEC.ordering.indexOf('submission-flagged'));
    for (const a of sig.actions) {
        assert.ok(a.label.en && a.label.el);
        assert.match(AQ, new RegExp(`case '${a.id}':`), `handleAction has no case for ${a.id}`);
    }
    assert.match(AQ, /'collab-dropping':\s+'users'/, 'the icon');
});

test('rail: the nudge reaches the team in both languages', async () => {
    const writes = [];
    const toasts = [];
    const db = { collection: (name) => ({ doc: (id) => ({ set: (data) => {
        writes.push({ name, id, data }); return Promise.resolve(); } }) }) };
    const team = { id: 'team_1', code: 'MARS-1', name: 'Team One', members: ['a'] };
    const aq = queue({ teams: [team], db, toasts });
    aq._test.handleAction('nudge-turns', { meta: { teamId: 'team_1' } });
    await new Promise((r) => setImmediate(r));
    assert.equal(writes.length, 1);
    assert.equal(writes[0].name, 'hints');
    assert.equal(writes[0].data.teamId, 'team_1');
    assert.match(writes[0].data.text, /every role gets a turn/);
    assert.ok(writes[0].data.textEl && /ρόλος/.test(writes[0].data.textEl), 'and in Greek');
    assert.deepEqual(toasts, ['Nudge sent']);
});

test('getTeamDrafts: nothing until the scoped listener has delivered, then copies', () => {
    const aq = queue({ teams: [] });
    assert.equal(aq.getTeamDrafts(), null, 'no listener yet');
    aq._state.draftKeys = ['team_1', 'code_MARS-1'];
    assert.equal(aq.getTeamDrafts(), null, 'listener armed, first snapshot not in');
    aq._state.draftsLoaded = true;
    aq._caches.teamDrafts = [{ id: 'd1', teamKey: 'team_1', locationIndex: 0, text: 'hi', submitted: false, updatedAtMs: 1 }];
    const feed = aq.getTeamDrafts();
    assert.deepEqual([...feed.teamKeys], ['team_1', 'code_MARS-1']);
    assert.equal(feed.drafts[0].text, 'hi');
    feed.drafts[0].text = 'changed';
    assert.equal(aq._caches.teamDrafts[0].text, 'hi', 'a copy: the card cannot write into the cache');
});

test('the teamDrafts cache keeps the station and the submitted word count', () => {
    const at2 = AQ.indexOf("subscribeByTeam(db, 'teamDrafts'");
    const map = AQ.slice(at2, AQ.indexOf('}, function (rows)', at2));
    assert.match(map, /locationIndex: \(typeof d\.locationIndex === 'number'\) \? d\.locationIndex : null/);
    assert.match(map, /wordCount: \(typeof d\.wordCount === 'number'\) \? d\.wordCount : null/);
    // And events keep who acted.
    assert.match(AQ, /role: \(d\.data && typeof d\.data\.role === 'string' &&/);
});
