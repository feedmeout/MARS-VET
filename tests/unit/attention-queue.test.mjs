/**
 * Teacher attention-queue ("Needs attention") lifecycle and logic.
 *
 * A class session started one afternoon, auto-locked at time-up and never
 * ended must not still produce "hasn't joined … 825 minutes" / "locked for 785
 * min" / "stuck … 825 minutes" cards the next morning. The queue scopes signals
 * to the CURRENT session (staleness gate), suppresses progress signals for
 * locked sessions, persists manual dismissals, and de-duplicates not-joined vs
 * team-stuck for teams that never started.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '..', '..', 'ar-app', 'teacher-dashboard', 'attention-queue.js');
const code = readSource(SRC, 'utf8');
const SPEC = JSON.parse(readSource(resolve(here, '..', '..', 'ar-app', 'teacher-dashboard', 'attention-spec.json'), 'utf8'));
// The pages' own answer to "has the lesson's time run out?".
const appState = (() => {
    const w = {};
    vm.runInNewContext(readSource(resolve(here, '..', '..', 'ar-app', 'js', 'app-state.js'), 'utf8'), { window: w, Date, Number });
    return w.AppState;
})();

const MIN = 60 * 1000;

/** The subscription's own reading of a teamDrafts document. */
const draftRow = () => {
    const at = code.indexOf('function (doc) {', code.indexOf("subscribeByTeam(db, 'teamDrafts'"));
    return new Function(`return (${code.slice(at, code.indexOf('}, function (rows)', at) + 1)});`)();
};

/**
 * Load attention-queue.js in an isolated realm with stubbed host objects.
 * `storage` seeds localStorage (shared object returned for persistence
 * assertions); `teams` is what the stub TeamManager returns; `clock.now` is
 * the page's own clock, where a case moves it.
 */
function loadQueue({ storage = {}, teams = [], clock = null } = {}) {
    const store = storage; // shared by reference — reuse simulates a reload
    const localStorage = {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    const calls = { mcSelectClass: [], gotoTab: [], mcV2ShowTab: [], toasts: [] };
    const win = {
        TeamManager: { getAllTeams: () => teams },
        // The queue delegates class → spec-id resolution to the shared
        // AppState helper (js/app-state.js, loaded on hub + dashboard
        // pages). Fixtures use the Default Class, which resolves to C00.
        AppState: { getClassSpecId: (name) => (name ? 'C00' : null), lessonTimeIsUp: appState.lessonTimeIsUp },
        localStorage,
        location: { pathname: '/hub.html', href: '' },
    };
    const doc = {
        addEventListener() {}, removeEventListener() {},
        querySelector: () => null,
        getElementById: () => null,
        createElement: () => {
            const el = { style: {}, setAttribute() {}, remove() {} };
            Object.defineProperty(el, 'textContent', {
                set(v) { calls.toasts.push(String(v)); }, get() { return ''; },
            });
            return el;
        },
        body: { appendChild() {} },
        currentScript: null,
    };
    const ctx = {
        window: win,
        document: doc,
        localStorage,
        navigator: {},
        console: { log() {}, info() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        fetch: () => Promise.resolve({ ok: false }),
    };
    if (clock) ctx.Date = class extends Date { static now() { return clock.now; } };
    ctx.globalThis = ctx;
    vm.runInNewContext(code, withMV(ctx));
    return { api: win.AttentionQueue, store, win, doc, calls };
}

/** Put the panel on a stub page; returns a reader of what it draws. */
function draw(api) {
    let html = '';
    api._state.spec = SPEC;
    api._state.mountEl = {
        set innerHTML(v) { html = v; }, get innerHTML() { return html; },
        contains: () => false, querySelector: () => null,
    };
    api.dismiss('nothing');      // the shortest way to a refresh
    return () => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

function sessionFixture(now, overrides = {}) {
    return {
        sessionId: 'session_test',
        className: 'Default Class',
        classCode: 'MARS-TEST',
        scenarioId: 'hvac-01',
        startTime: new Date(now - 20 * MIN).toISOString(),
        autoLockAfterMinutes: 40,
        durationMs: 40 * MIN,
        state: 'active',
        ...overrides,
    };
}

function teamFixture(overrides = {}) {
    return {
        id: 'team_1', code: 'MARS-1234', name: 'Test Team (MARS-1234)',
        isConfigured: true, maxSize: 4, members: ['captain@example.com'],
        ...overrides,
    };
}

// One student of four absent: the card said "Team Nova hasn't joined the session
// yet" beside the same team at work. Found 25 Dec 2026; fails without the change.
test('a team with one member away is called incomplete, not absent', () => {
    const now = Date.now();
    const storage = { 'marsvet-active-session': JSON.stringify(sessionFixture(now)) };
    const text = (members) => draw(loadQueue({ storage, teams: [teamFixture({ name: 'Team Nova', members })] }).api)();
    const three = text(['a', 'b', 'c']);
    assert.match(three, /Team Nova is not complete yet .*Students joined: 3 of 4\./);
    assert.doesNotMatch(three, /joined the session yet/);
    assert.match(text([]), /Team Nova hasn(&#39;|')t joined the session yet .*Students joined: 0 of 4\./);
});

// ── Staleness gate (the reported bug) ───────────────────────────────────────

test('the reported bug: a 825-min-old locked session produces NO alerts', () => {
    const now = Date.now();
    const stale = sessionFixture(now, {
        startTime: new Date(now - 825 * MIN).toISOString(),
        state: 'locked',
        lockedAt: new Date(now - 785 * MIN).toISOString(),
    });
    const { api } = loadQueue({
        storage: { 'marsvet-active-session': JSON.stringify(stale) },
        teams: [teamFixture()],
    });
    assert.equal(api._test.isSessionCurrent(stale, 0, now), false,
        'a session idle 13h past its window must not be current');
    api._test.computeSignals();
    assert.equal(api._state.signals.length, 0,
        'no not-joined / not-unlocked / team-stuck cards the next morning');
    assert.equal(api._state.sessionCurrent, false);
});

test('cross-session: fresh signals from ANOTHER class cannot keep a stale locked session alive', () => {
    // The events feed is teacher-wide and the drafts /
    // submissions listeners are collection-wide, so with a GLOBAL freshness
    // gate any student signal <2h old from any team kept an unrelated
    // 13-hour-old locked session's "Unlock now — locked for 785 min" card
    // alive, so freshness evidence must be scoped to the session's own class.
    const now = Date.now();
    const stale = sessionFixture(now, {
        startTime: new Date(now - 825 * MIN).toISOString(),
        state: 'locked',
        lockedAt: new Date(now - 785 * MIN).toISOString(),
    });
    const { api } = loadQueue({
        storage: { 'marsvet-active-session': JSON.stringify(stale) },
        teams: [teamFixture()], // the session class's team: team_1 / MARS-1234
    });
    // Fresh activity — every kind of signal, all from a DIFFERENT class's team.
    api._caches.recentEvents.push({
        teamId: 'team_other', eventType: 'location_visit',
        timestamp: new Date(now - 10 * MIN).toISOString(),
    });
    api._caches.teamDrafts.push({
        id: 'team_other__x__loc0', teamKey: 'team_other', scenarioId: 'x',
        text: 'still typing over here', submitted: false, updatedAtMs: now - 5 * MIN,
    });
    api._caches.submissions.push({
        id: 'foreign-sub', teamId: 'team_other', status: 'final', wordCount: 120,
        recordedAtMs: now - 4 * MIN, finalizedAtMs: now - 3 * MIN,
    });
    api._caches.helpRequests.push({
        id: 'foreign-help', teamId: 'team_other', createdAtMs: now - 2 * MIN,
    });

    const teams = [teamFixture()];
    assert.equal(api._test.latestStudentSignalMs(stale, teams), 0,
        'no foreign-team signal may count as freshness evidence');
    api._test.computeSignals();
    assert.equal(api._state.sessionCurrent, false,
        'another class\'s activity must not keep the stale session alertable');
    assert.equal(api._state.signals.length, 0,
        'no "locked for 785 min" card while an unrelated class is active');
});

test('cross-session: the session\'s OWN class activity still keeps it alertable', () => {
    // Mirror case: identical stale locked session, but the fresh draft comes
    // from the session class's team (matched by team id or code): the lesson
    // is current. Its time is long over, so there is nothing to unlock.
    const now = Date.now();
    const stale = sessionFixture(now, {
        startTime: new Date(now - 825 * MIN).toISOString(),
        state: 'locked',
        lockedAt: new Date(now - 785 * MIN).toISOString(),
    });
    const { api } = loadQueue({
        storage: { 'marsvet-active-session': JSON.stringify(stale) },
        teams: [teamFixture()],
    });
    // Draft keyed by team CODE (the channel's documented fallback key).
    api._caches.teamDrafts.push({
        id: 'MARS-1234__hvac-01__loc0', teamKey: 'MARS-1234', scenarioId: 'hvac-01',
        text: 'own-class recorder still typing', submitted: false, updatedAtMs: now - 5 * MIN,
    });
    const teams = [teamFixture()];
    assert.equal(api._test.latestStudentSignalMs(stale, teams), now - 5 * MIN,
        'own-class draft (matched via team code) must count as evidence');
    api._test.computeSignals();
    assert.equal(api._state.sessionCurrent, true);
    assert.deepEqual(Array.from(api._state.signals, (s) => s.signal), []);
});

test('an ended session is never alertable, whatever its timestamps', () => {
    const now = Date.now();
    const { api } = loadQueue({});
    const ended = sessionFixture(now, { state: 'ended' });
    assert.equal(api._test.isSessionCurrent(ended, now, now), false);
});

test('a session running long stays alertable while students stay active', () => {
    const now = Date.now();
    const { api } = loadQueue({});
    const longRun = sessionFixture(now, {
        startTime: new Date(now - 300 * MIN).toISOString(), // 5 h in, 40-min window
    });
    // silent for 4+ hours → stale
    assert.equal(api._test.isSessionCurrent(longRun, 0, now), false);
    // a student event 10 min ago keeps it current
    assert.equal(api._test.isSessionCurrent(longRun, now - 10 * MIN, now), true);
    // within the scheduled window + grace it is always current
    const fresh = sessionFixture(now);
    assert.equal(api._test.isSessionCurrent(fresh, 0, now), true);
});

// ── Lock-state suppression + de-duplication ────────────────────────────────

test('active session: not-joined fires for an unfilled configured team', () => {
    const now = Date.now();
    const session = sessionFixture(now);
    const { api } = loadQueue({
        storage: { 'marsvet-active-session': JSON.stringify(session) },
        teams: [teamFixture()],
    });
    api._test.computeSignals();
    const ids = api._state.signals.map((s) => s.signal);
    assert.ok(ids.includes('not-joined'), 'not-joined expected: ' + ids.join(','));
    // the same never-started, under-filled team must NOT also read as
    // "stuck at the same location" — one cause, one card
    assert.ok(!ids.includes('team-stuck'),
        'team-stuck must not double-report a team that never started');
});

test('locked session: progress signals are suppressed, not-unlocked owns it', () => {
    const now = Date.now();
    const session = sessionFixture(now, {
        startTime: new Date(now - 35 * MIN).toISOString(),
        state: 'locked',
        lockedAt: new Date(now - 5 * MIN).toISOString(),
    });
    const { api } = loadQueue({
        storage: { 'marsvet-active-session': JSON.stringify(session) },
        teams: [teamFixture()],
    });
    // an old advance event that would trip team-stuck on an active session
    api._caches.recentEvents.push({
        teamId: 'team_1', eventType: 'location_visit',
        timestamp: new Date(now - 30 * MIN).toISOString(),
    });
    api._test.computeSignals();
    const ids = Array.from(api._state.signals, (s) => s.signal);
    assert.equal(ids.join(','), 'not-unlocked',
        'expected only not-unlocked, got: ' + ids.join(','));
});

// The phones show the paused screen, so nothing can come from a team meanwhile.
test('Unlock after a long pause does not name every team as stuck and every Recorder as idle', () => {
    const now = Date.now();
    const at = (minAgo) => new Date(now - minAgo * MIN).toISOString();
    const active = sessionFixture(now);
    const paused = sessionFixture(now, { state: 'locked', lockedAt: at(8) });
    const storage = { 'marsvet-active-session': JSON.stringify(paused) };
    const teams = [teamFixture({ maxSize: 1 })];
    const { api } = loadQueue({ storage, teams });
    api._caches.recentEvents = [{ teamId: 'team_1', eventType: 'hotspot_view', timestamp: at(9) }];
    api._caches.teamDrafts = [{ id: 'd1', teamKey: 'team_1', submitted: false, updatedAtMs: now - 9 * MIN, words: 5 }];
    const cards = () => {
        api._test.computeSignals();
        return api._state.signals.map((s) => s.signal).join();
    };
    assert.equal(cards(), 'not-unlocked');

    storage['marsvet-active-session'] = JSON.stringify(active);
    assert.equal(cards(), '', 'the silence was the pause');
    const later = now + 6 * MIN;
    assert.equal(api._test.evalTeamStuck(active, teams, later).length, 1, 'silent for six minutes since');
    assert.equal(api._test.evalIdleWriter(active, teams, later).length, 1);
    // The next lesson has no part in it.
    const next = sessionFixture(now, { sessionId: 'session_next' });
    assert.equal(api._test.evalTeamStuck(next, teams, now).length, 1);
});

// Fails against the unmodified tree: team-stuck and idle-writer. The page kept
// the pause in its memory, so after a reload the pause was silence.
test('a page loaded after the pause takes it from the lesson, and names no team for it', () => {
    const now = Date.now();
    const at = (minAgo) => new Date(now - minAgo * MIN).toISOString();
    const teams = [teamFixture({ maxSize: 1 })];
    const reload = (session) => {
        const { api } = loadQueue({ storage: { 'marsvet-active-session': JSON.stringify(session) }, teams });
        api._caches.recentEvents = [{ teamId: 'team_1', eventType: 'hotspot_view', timestamp: at(9) }];
        api._caches.teamDrafts = [{ id: 'd1', teamKey: 'team_1', submitted: false, updatedAtMs: now - 9 * MIN, words: 5 }];
        api._test.computeSignals();
        api._test.computeSignals();
        return { api, cards: api._state.signals.map((s) => s.signal).join() };
    };
    const paused = sessionFixture(now, { pauses: [{ from: at(18), to: at(16) }, { from: at(8), to: at(1) }] });
    const { api, cards } = reload(paused);
    assert.equal(cards, '', 'two of the nine minutes were silence');
    assert.equal(api._test.evalTeamStuck(paused, teams, now + 4 * MIN)[0].agoMin, 6, 'and six four minutes later');
    assert.match(reload(sessionFixture(now)).cards, /team-stuck/, 'without a pause the team is named');
    assert.match(reload(sessionFixture(now, { pauses: [{ from: 'x' }, null] })).cards, /team-stuck/, 'nor does a broken record hide it');
    // The page that saw the pause itself counts it once.
    const store = { 'marsvet-active-session': JSON.stringify({ ...sessionFixture(now), state: 'locked', lockedAt: at(8) }) };
    const open = loadQueue({ storage: store, teams }).api;
    open._test.computeSignals();
    store['marsvet-active-session'] = JSON.stringify(sessionFixture(now, { pauses: [{ from: at(8), to: at(1) }] }));
    open._caches.recentEvents = [{ teamId: 'team_1', eventType: 'hotspot_view', timestamp: at(9) }];
    open._test.computeSignals();
    assert.equal(open._test.evalTeamStuck(sessionFixture(now), teams, now + 3 * MIN)[0].agoMin, 5);
});

// The end of the pause restarted the count: the card of a team silent for twenty
// minutes went for five more, and with a pause now and then a team that never
// began was not named at all.
test('a short pause does not clear the card of a team that was silent before it', () => {
    const now = Date.now();
    const at = (minAgo) => new Date(now - minAgo * MIN).toISOString();
    const active = sessionFixture(now, { startTime: at(25) });
    const storage = {};
    const teams = [teamFixture({ maxSize: 1 }), teamFixture({ id: 'team_2', code: 'MARS-5678', maxSize: 1 })];
    const { api } = loadQueue({ storage, teams });
    // team_2 has done nothing since the start.
    api._caches.recentEvents = [{ teamId: 'team_1', eventType: 'hotspot_view', timestamp: at(20) }];
    api._caches.teamDrafts = [{ id: 'd1', teamKey: 'team_1', submitted: false, updatedAtMs: now - 20 * MIN, words: 5 }];
    const cards = (session) => {
        storage['marsvet-active-session'] = JSON.stringify(session);
        api._test.computeSignals();
        return api._state.signals.map((s) => s.id + ' ' + s.agoMin).sort().join();
    };
    cards(sessionFixture(now, { startTime: at(25), state: 'locked', lockedAt: at(0.5) }));
    assert.equal(cards(active), 'idle-writer:d1 19,team-stuck:team_1 19,team-stuck:team_2 24');
});

// The time is the phone's, the lesson's start is the teacher's computer's.
test('a request for help from a phone whose clock is behind is shown', () => {
    const now = Date.now();
    const session = sessionFixture(now, { startTime: new Date(now - 3 * MIN).toISOString() });
    const { api } = loadQueue({ teams: [teamFixture()] });
    api._caches.helpRequests.push({ id: 'h', teamId: 'team_1', role: 'critic', createdAtMs: now - 6 * MIN });
    const cards = api._test.evalHelpRequested(session, [teamFixture()], now);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].agoMin, 3, 'and never as pressed before the lesson began');
});

// Fails against the unmodified tree: 15 minutes, then a request in the future
// that hides a silent team, and one with the server's time that is not shown.
test('the age of a request is the server\'s, or the time since this page had it, never the phone\'s', () => {
    const clock = { now: Date.now() };
    const teams = [teamFixture()], session = sessionFixture(clock.now);
    const { api, win } = loadQueue({ teams, clock });
    const listeners = {};
    win.MarsErasure = { keep: docs => docs };
    win.MARSVET_TEACHER_SCOPE = { uid: 'teacher' };
    win.db = { collection: name => ({
        where() { return this; },
        onSnapshot(fn) { listeners[name] = fn; return () => {}; }
    }) };
    win.currentSession = session;
    draw(api);
    const send = (rows) => listeners['help-requests']({ docs: rows.map(([id, createdAt]) => ({ id, data: () => ({ teamId: 'team_1', createdAt }) })) });
    const ages = () => Array.from(api._test.evalHelpRequested(session, teams, clock.now)).map((c) => c.agoMin);
    const phone = (min) => new Date(clock.now + min * MIN).toISOString();
    const server = (min) => { const ms = clock.now + min * MIN; return { toMillis: () => ms, valueOf: () => String(ms / 1000) }; };

    const slow = phone(-180), fast = phone(180);
    send([['slow', slow], ['fast', fast]]);
    assert.deepEqual(ages(), [1, 1]);
    clock.now += 4 * MIN;
    const all = [['slow', slow], ['fast', fast], ['server', server(-3)], ['ahead', server(5)]];
    send(all);
    assert.deepEqual(ages(), [4, 4, 3, 1]);
    clock.now += 6 * MIN;
    send(all);
    assert.deepEqual(ages(), [10, 10, 9, 6], 'and they grow with the clock of this page');
    assert.equal(api._test.evalTeamStuck(session, [teamFixture({ maxSize: 1 })], clock.now).length, 1,
        'nor does a phone set to the afternoon keep its silent team off the page');
});

test('not-unlocked respects its 3-minute threshold', () => {
    const now = Date.now();
    const { api } = loadQueue({});
    const justLocked = sessionFixture(now, {
        state: 'locked', lockedAt: new Date(now - 1 * MIN).toISOString(),
    });
    assert.equal(api._test.evalNotUnlocked(justLocked, [], now).length, 0);
    const locked5 = sessionFixture(now, {
        state: 'locked', lockedAt: new Date(now - 5 * MIN).toISOString(),
    });
    assert.equal(api._test.evalNotUnlocked(locked5, [], now).length, 1);
});

test('after the lesson\'s time there is nothing to unlock, and the panel says so', () => {
    // Every phone goes by the lesson's own clock and stays locked at its end.
    // "Unlock now" stood there for two hours after each lesson, and pressing it
    // said that students could send again.
    const now = Date.now();
    const cases = {
        'locked by the clock': { startTime: new Date(now - 45 * MIN).toISOString(), lockedAt: new Date(now - 5 * MIN).toISOString() },
        'paused, and the time ran out': { startTime: new Date(now - 45 * MIN).toISOString(), lockedAt: new Date(now - 15 * MIN).toISOString() },
        'by the clock students go by': { startTime: 'unreadable', liveStartTimeMs: now - 41 * MIN, lockedAt: new Date(now - 5 * MIN).toISOString() },
    };
    for (const [what, over] of Object.entries(cases)) {
        const { api } = loadQueue({});
        assert.equal(api._test.evalNotUnlocked(sessionFixture(now, { state: 'locked', ...over }), [], now).length, 0, what);
    }
    const timeUp = sessionFixture(now, { state: 'locked', ...cases['locked by the clock'] });
    const { api, win } = loadQueue({ storage: { 'marsvet-active-session': JSON.stringify(timeUp) }, teams: [teamFixture()] });
    const text = draw(api);
    assert.match(text(), /Time is up The app tries to send unfinished reports\. Check which reports you received, then end the session\. The session time is up/);
    assert.doesNotMatch(text(), /making progress|Unlock|Live/);

    // The card was on screen when the time ran out: the press writes nothing.
    let asked = 0;
    win.unlockClassSession = () => { asked++; return true; };
    api._test.handleAction('unlock-now', {});
    assert.equal(asked, 0);
});

test('when the lock is not saved the panel still goes by the clock', () => {
    const expired = sessionFixture(Date.now(), { startTime: new Date(Date.now() - 45 * MIN).toISOString() });
    const { api } = loadQueue({ storage: { 'marsvet-active-session': JSON.stringify(expired) }, teams: [teamFixture()] });
    const text = draw(api);
    assert.match(text(), /Time is up/);
    assert.doesNotMatch(text(), /making progress|Unlock|Live/);
});

test('without a connection no team is judged, and a card can still be put away', () => {
    const now = Date.now();
    const session = sessionFixture(now, { startTime: new Date(now - 30 * MIN).toISOString() });
    const four = teamFixture({ members: ['a', 'b', 'c', 'd'] });
    const { api, win } = loadQueue({ storage: { 'marsvet-active-session': JSON.stringify(session) }, teams: [four] });
    api._state.eventsLoaded = true;
    api._caches.recentEvents.push({ teamId: 'team_1', eventType: 'hotspot_tap', timestamp: new Date(now - 2 * MIN).toISOString() });
    const text = draw(api);
    assert.match(text(), /No current alerts/, 'precondition: a team at work');

    // Seven silent minutes later: the rule would name the team as stuck.
    api._caches.recentEvents[0].timestamp = new Date(now - 9 * MIN).toISOString();
    win.MARSVET_Connection = { offlineSince: new Date(2026, 11, 23, 10, 42).getTime(), backAt: 0 };
    api.dismiss('nothing');
    assert.equal(api._state.signals.length, 0);
    assert.equal(api.stuckTeams(), null, 'no reading, so the live page changes nothing either');
    assert.match(text(), /No news from the teams The page has lost its connection/);
    assert.match(text(), /No connection since \S*10:42/);

    // Back again: what was held up arrives first, and then the rules go on.
    win.MARSVET_Connection = { offlineSince: null, backAt: Date.now() - 5000 };
    api.dismiss('nothing');
    assert.equal(api._state.signals.length, 0);
    assert.match(text(), /Live/);
    win.MARSVET_Connection.backAt = Date.now() - 25_000;
    api.dismiss('nothing');
    assert.deepEqual(Array.from(api._state.signals, (s) => s.signal), ['team-stuck']);

    // The connection goes with a card on screen: the card stays, and goes when dismissed.
    win.MARSVET_Connection = { offlineSince: Date.now(), backAt: 0 };
    api.dismiss('nothing');
    assert.match(text(), /Test Team \(MARS-1234\)/);
    api.dismiss('team-stuck:team_1');
    assert.equal(api._state.signals.length, 0);
});

// The database refuses the page the teams' news (its rules, or the day's free reads
// used up). Every team would read as stuck, and the panel said "Live". Fails without the change.
test('while the database refuses the teams\' news, their silence is not judged and a request for help still comes', () => {
    const now = Date.now();
    const session = sessionFixture(now, { startTime: new Date(now - 30 * MIN).toISOString() });
    const teams = [teamFixture({ members: ['a', 'b', 'c', 'd'] }), teamFixture({ id: 'team_2', name: 'Late Team', code: 'MARS-5678', members: ['e'] })];
    const { api, win } = loadQueue({ storage: { 'marsvet-active-session': JSON.stringify(session) }, teams });
    api._state.eventsLoaded = true;
    api._caches.recentEvents.push({ teamId: 'team_1', eventType: 'hotspot_tap', timestamp: new Date(now - 9 * MIN).toISOString() });
    let refused = ['events'];
    win.MARSVET_Connection = { offlineSince: null, backAt: 0, limitReached: false, refusedSince: new Date(2026, 11, 23, 10, 42).getTime(),
        refused: (names) => (names.some((n) => refused.includes(n)) ? win.MARSVET_Connection.refusedSince : null) };
    const text = draw(api);
    const cards = () => Array.from(api._state.signals, (s) => s.id).join();
    api.refresh();
    assert.equal(cards(), 'not-joined:team_2', 'who has joined is still read');
    assert.equal(api.stuckTeams(), null);
    assert.match(text(), /No news since \S*10:42/);

    win.MARSVET_Connection.limitReached = true;    // then the teams are not read again either
    teams[0].members = ['a'];
    api.refresh();
    assert.equal(cards(), 'not-joined:team_2', 'the cards stay as they were');
    api._caches.helpRequests.push({ id: 'h1', teamId: 'team_1', role: 'recorder', note: 'Help', createdAtMs: now, seenMs: now });
    api.refresh();
    assert.match(cards(), /help-requested/);
    api.dismissAll();
    assert.match(text(), /No news from the teams The app has reached its limit for today\. It works again at 10:00 in the morning, Greek time, and the page keeps trying by itself\./);
    win.MARSVET_Connection.limitReached = false;
    teams[0].members = ['a', 'b', 'c', 'd'];
    api.refresh();
    assert.match(text(), /The database does not answer this page, and the page keeps trying by itself\./);
    assert.doesNotMatch(text(), /No current alerts|Live/);

    // Only the requests for help are refused: the teams are judged as ever.
    refused = ['help-requests'];
    api._caches.helpRequests.length = 0;
    api.refresh();
    assert.match(cards(), /team-stuck:team_1/);
});

// Found 25 Dec 2026: beside "Start unconfirmed", and after a reload with the Wi-Fi
// out, the rail said "No active session … alerts paused". Fails without the change.
test('a lesson started or a page opened without a connection is not called idle', () => {
    const now = Date.now();
    const { win, api } = loadQueue({});
    win.MARSVET_Connection = { offlineSince: now - MIN, backAt: 0 };
    const text = draw(api);
    assert.match(text(), /No active session/, 'no lesson yet');
    win.currentSession = sessionFixture(now);
    api.refresh();
    assert.match(text(), /No news from the teams/);
    assert.match(text(), /No connection since/);
    assert.doesNotMatch(text(), /No active session|idle/);
    win.MARSVET_Connection = { offlineSince: null, backAt: now - 5000 };
    api.refresh();
    assert.match(text(), /No current alerts.*Live/);
    // Yesterday's lesson, never ended, is still nobody's.
    win.MARSVET_Connection = { offlineSince: now - MIN, backAt: 0 };
    api._state.sessionCurrent = false;
    win.currentSession = sessionFixture(now, { startTime: new Date(now - 24 * 60 * MIN).toISOString() });
    api.refresh();
    assert.match(text(), /No active session/);
});

test('team-stuck still fires for a team that has actually gone quiet', () => {
    const now = Date.now();
    const { api } = loadQueue({});
    const session = sessionFixture(now, { startTime: new Date(now - 30 * MIN).toISOString() });
    const fullTeam = teamFixture({ members: ['a', 'b', 'c', 'd'] });
    api._caches.recentEvents.push({
        teamId: 'team_1', eventType: 'location_visit',
        timestamp: new Date(now - 15 * MIN).toISOString(),
    });
    const out = api._test.evalTeamStuck(session, [fullTeam], now);
    assert.equal(out.length, 1);
    assert.equal(out[0].signal, 'team-stuck');
    assert.equal(out[0].agoMin, 15);
});

test('team-stuck reads any activity: a team at work at one station is not stuck (re-test 3 Dec)', () => {
    // The rule timed the team at its station (no new location for 10
    // minutes, no scene tap for 5), so a team reading, sharing and writing
    // at one station was flagged in real lessons.
    const now = Date.now();
    const { api } = loadQueue({});
    const session = sessionFixture(now, { startTime: new Date(now - 30 * MIN).toISOString() });
    const team = teamFixture({ members: ['a', 'b', 'c', 'd'] });
    const at = (min) => new Date(now - min * MIN).toISOString();
    // At its station for 20 minutes, no scene tap for 8: sharing and writing.
    api._caches.recentEvents.push(
        { teamId: 'team_1', eventType: 'location_visit', timestamp: at(20) },
        { teamId: 'team_1', eventType: 'hotspot_tap', timestamp: at(8) },
        { teamId: 'team_1', eventType: 'cases_info_sharing', timestamp: at(3) });
    api._caches.teamDrafts.push({ id: 'd', teamKey: 'team_1', text: 'We checked the rates', submitted: false, updatedAtMs: now - MIN });
    assert.equal(api._test.evalTeamStuck(session, [team], now).length, 0, 'a team at work is not stuck');
    // Its Recorder writing alone keeps it off the list.
    api._caches.recentEvents.splice(2, 1);
    assert.equal(api._test.evalTeamStuck(session, [team], now).length, 0);
    // A help request is activity too.
    api._caches.teamDrafts.length = 0;
    api._caches.helpRequests.push({ id: 'h', teamId: 'team_1', createdAtMs: now - 2 * MIN });
    assert.equal(api._test.evalTeamStuck(session, [team], now).length, 0);
    // Nothing from the team for six minutes: stuck, for its idle time.
    api._caches.helpRequests.length = 0;
    api._caches.teamDrafts.push({ id: 'd', teamKey: 'team_1', text: 'We checked', submitted: false, updatedAtMs: now - 6 * MIN });
    const out = api._test.evalTeamStuck(session, [team], now);
    assert.equal(out.length, 1);
    assert.equal(out[0].agoMin, 6);
});

// Fails against the unmodified tree: a team that had sent the reports of both
// stations was called stuck five minutes later ("They may need help"), in every
// lesson with a team that finishes before the others.
test('a team that has finished the story is not stuck; one that takes its report back is at work again', () => {
    const now = Date.now();
    const at = (min) => new Date(now - min * MIN).toISOString();
    const team = teamFixture({ members: ['a', 'b', 'c', 'd'] });
    const session = sessionFixture(now, { startTime: at(30) });
    const load = (scenarioId) => {
        const q = loadQueue({ storage: { 'marsvet-active-session': JSON.stringify({ ...session, scenarioId }) }, teams: [team] });
        q.win.SCENARIOS_DATA = { hvac: { scenarios: [{ id: 'hvac-01', locations: [{}, {}] }] } };
        draw(q.api);
        q.api._state.eventsLoaded = true;
        q.api._caches.recentEvents.push({ teamId: 'team_1', eventType: 'location_visit', timestamp: at(12) });
        return q.api;
    };
    const cards = (api) => { api.dismiss('nothing'); return Array.from(api._state.signals, (x) => x.signal); };
    const finished = (api) => Array.from(api.finishedTeams?.() || []);
    const draft = (n, submitted, min, over = {}) =>
        ({ id: 'd' + n, teamKey: 'team_1', locationIndex: n, submitted, updatedAtMs: now - min * MIN, ...over });

    // One report of two sent, then nothing for eight minutes: stuck.
    const api = load('hvac-01');
    api._caches.teamDrafts.push(draft(0, true, 14), draft(1, false, 8));
    assert.deepEqual(cards(api), ['team-stuck', 'idle-writer']);
    assert.deepEqual(Array.from(api.stuckTeams(), (t) => t.teamId), ['team_1']);
    assert.deepEqual(finished(api), []);
    // Both sent: finished, whatever key the phone wrote its draft under.
    api._caches.teamDrafts[1] = draft(1, true, 8, { teamKey: 'code_MARS-1234' });
    assert.deepEqual(cards(api), []);
    assert.deepEqual(Array.from(api.stuckTeams()), []);
    assert.deepEqual(finished(api), ['team_1']);
    // Reports of an earlier lesson do not finish this one.
    api._caches.teamDrafts[0] = draft(0, true, 90);
    assert.deepEqual(finished(api), []);

    // A story of the teacher's own, whose stations the page does not hold: the
    // phones log its end once every report is sent.
    const own = load('custom-1');
    own._caches.teamDrafts.push(draft(0, true, 8));
    assert.deepEqual(cards(own), ['team-stuck']);
    own._caches.recentEvents.push({ teamId: 'team_1', eventType: 'scenario_completion', timestamp: at(7) });
    assert.deepEqual(cards(own), []);
    assert.deepEqual(finished(own), ['team_1']);
    // Undo opens the report again: the team is at work, and can stall.
    own._caches.teamDrafts[0] = draft(0, false, 6);
    assert.deepEqual(cards(own), ['team-stuck', 'idle-writer']);
    assert.deepEqual(finished(own), []);
});

// ── idle-writer now reads the live draft channel ────────────────────────────

test('idle-writer: fires from a stalled teamDraft, not from undo-window docs', () => {
    const now = Date.now();
    const { api } = loadQueue({});
    const session = sessionFixture(now);
    const team = teamFixture();
    api._caches.teamDrafts.push({
        id: 'team_1__hvac-01__loc0', teamKey: 'team_1', scenarioId: 'hvac-01',
        text: 'The condenser unit shows visible corrosion',
        submitted: false, updatedAtMs: now - 6 * MIN,
    });
    // The team is at work (a clue a minute ago); its Recorder is not.
    api._caches.recentEvents.push({ teamId: 'team_1', eventType: 'hotspot_tap', timestamp: new Date(now - MIN).toISOString() });
    const out = api._test.evalIdleWriter(session, [team], now);
    assert.equal(out.length, 1);
    assert.equal(out[0].tokens.wordCount, '6');
    assert.equal(out[0].meta.teamId, 'team_1');

    // a submitted draft is done, not idle
    api._caches.teamDrafts[0].submitted = true;
    assert.equal(api._test.evalIdleWriter(session, [team], now).length, 0);

    // drafts from before the session don't count
    api._caches.teamDrafts[0].submitted = false;
    api._caches.teamDrafts[0].updatedAtMs = now - 500 * MIN;
    assert.equal(api._test.evalIdleWriter(session, [team], now).length, 0);
});

// ── submission-flagged scoping ──────────────────────────────────────────────

test('idle-writer: a Recorder whose phone knows the team only by its code is named too', () => {
    const now = Date.now();
    const { api } = loadQueue();
    // The key app.js marsvetTeamChannelKey gives such a phone's draft.
    api._caches.teamDrafts = [{ id: 'd1', teamKey: 'code_MARS-1234', submitted: false, updatedAtMs: now - 7 * MIN, words: 5 }];
    const cards = api._test.evalIdleWriter(sessionFixture(now), [teamFixture()], now);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].meta.teamId, 'team_1');
});

test('submission-flagged: scoped to this session window and this class', () => {
    const now = Date.now();
    const { api } = loadQueue({});
    const session = sessionFixture(now);
    const team = teamFixture();
    // finalized last week → out of scope
    api._caches.submissions.push({
        id: 'old', teamId: 'team_1', status: 'final', wordCount: 10,
        finalizedAtMs: now - 7 * 24 * 60 * MIN,
    });
    // finalized now but by an unknown team (another class) → out of scope
    api._caches.submissions.push({
        id: 'foreign', teamId: 'team_other', status: 'final', wordCount: 10,
        finalizedAtMs: now - 2 * MIN,
    });
    // finalized now, the session's class, word count under band → flagged
    api._caches.submissions.push({
        id: 'flag-me', teamId: 'team_1', status: 'final', wordCount: 10,
        finalizedAtMs: now - 2 * MIN,
    });
    const out = api._test.evalSubmissionFlagged(session, [team], now);
    assert.equal(out.length, 1);
    assert.equal(out[0].meta.submissionId, 'flag-me');
});

// A form (the template of weeks 1 to 4) has no word target: its blanks are short,
// and one with all twelve filled in stood in the panel as "low word count (25)"
// while the Recorder's own review had just said "All blanks filled: 12". Found
// 25 Dec 2026; the first and the third assertion fail without the change.
test('submission-flagged: a form is flagged for an empty blank, never for few words', () => {
    const now = Date.now();
    const session = sessionFixture(now);
    const row = draftRow();
    const flagged = (fields, wordCount) => {
        const { api } = loadQueue({});
        api._caches.submissions.push({ id: 'd', teamId: 'team_1', status: 'final', wordCount, finalizedAtMs: now - MIN });
        api._caches.teamDrafts.push(row({ id: 'd', data: () => ({ teamId: 'team_1', text: 'Date: ___', submitted: true, updatedAt: now, fields }) }));
        return Array.from(api._test.evalSubmissionFlagged(session, [teamFixture()], now), (c) => c.tokens.reason.en);
    };
    assert.deepEqual(flagged(['6', 'worn', 'iced over'], 4), [], 'every blank has its answer');
    assert.deepEqual(flagged(undefined, 4), ['low word count (4)'], 'free writing keeps its target');
    assert.deepEqual(flagged(['6', ' ', ''], 1), ['blanks filled: 1 of 3']);
    assert.deepEqual(flagged(['6', 'worn', 'a long answer'], 300), ['unusually long (300 words)']);
});

// Week 1's first station ends its actions with "[ ] Other: ___": every team that had
// filled in the rest stood flagged, "blanks filled: 11 of 12". Found 25 Dec 2026;
// the first assertion fails without the change.
test('submission-flagged: the words of an option nobody ticked are not an empty blank', () => {
    const now = Date.now();
    const row = draftRow();
    const flagged = (text, fields) => {
        const { api } = loadQueue({});
        api._caches.submissions.push({ id: 'd', teamId: 'team_1', status: 'final', wordCount: 2, finalizedAtMs: now - MIN });
        api._caches.teamDrafts.push(row({ id: 'd', data: () => ({ teamId: 'team_1', text, submitted: true, updatedAt: now, fields }) }));
        return Array.from(api._test.evalSubmissionFlagged(sessionFixture(now), [teamFixture()], now), (c) => c.tokens.reason.en);
    };
    assert.deepEqual(flagged('Fan: slow\n[X] Manual defrost needed\n[ ] Other: ___\n\nNEXT', ['slow', '']), []);
    assert.deepEqual(flagged('Fan: slow\n[X] Other: ___', ['slow', '']), ['blanks filled: 1 of 2']);
    assert.deepEqual(flagged('Fan: ___\n[ ] Other: ___', ['', '']), ['blanks filled: 0 of 1']);
    assert.deepEqual(flagged('| 108 | [ ] | [ ] | ___ |', ['']), ['blanks filled: 0 of 1'], 'a row of a table keeps its blank');
});

// ── Persistent dismissal ────────────────────────────────────────────────────

test('dismiss persists across a reload; Clear all hides everything', () => {
    const now = Date.now();
    const session = sessionFixture(now);
    const storage = { 'marsvet-active-session': JSON.stringify(session) };
    const first = loadQueue({ storage, teams: [teamFixture()] });

    first.api._test.computeSignals();
    assert.ok(first.api._state.signals.length > 0, 'expected at least one card');
    const id = first.api._state.signals[0].id;

    first.api.dismiss(id);
    assert.ok(!first.api._state.signals.some((s) => s.id === id),
        'dismissed card must disappear immediately');
    assert.ok(storage['marsvet-attn-dismissed-v1'].includes(id),
        'dismissal must be written to storage');

    // "reload": fresh realm over the same storage
    const second = loadQueue({ storage, teams: [teamFixture()] });
    second.api._test.computeSignals();
    assert.ok(!second.api._state.signals.some((s) => s.id === id),
        'dismissed card must stay hidden after a reload');

    // a NEW session must not inherit the dismissal
    const nextSession = sessionFixture(now, { sessionId: 'session_next' });
    storage['marsvet-active-session'] = JSON.stringify(nextSession);
    const third = loadQueue({ storage, teams: [teamFixture()] });
    third.api._test.computeSignals();
    assert.ok(third.api._state.signals.some((s) => s.id === id),
        'the same alert id in a new session must reappear');

    // Clear all
    third.api.dismissAll();
    assert.equal(third.api._state.signals.length, 0);
});

// One × at the tenth minute kept the rail silent about the team until the End,
// and on a phone the alert bar leaves a stuck team to the rail.
test('a dismissed team that works again and stops again has a new card', () => {
    const now = Date.now();
    const session = sessionFixture(now);
    const storage = {
        'marsvet-active-session': JSON.stringify(session),
        // Put away eight minutes ago.
        'marsvet-attn-dismissed-v1': JSON.stringify({ 'local|session_test|team-stuck:team_1': now - 8 * MIN }),
    };
    const { api } = loadQueue({ storage, teams: [teamFixture({ maxSize: 1 })] });
    const stuck = () => {
        api._test.computeSignals();
        return api._state.signals.some((s) => s.signal === 'team-stuck');
    };
    const event = (minAgo) => ({ teamId: 'team_1', eventType: 'hotspot_view', timestamp: new Date(now - minAgo * MIN).toISOString() });

    api._caches.recentEvents = [event(15)];
    assert.equal(stuck(), false, 'the silence the teacher has seen stays put away');
    api._caches.recentEvents = [event(15), event(6)];
    assert.equal(stuck(), true, 'it worked after that, and has now been silent for six minutes');
    api.dismiss('team-stuck:team_1');
    assert.equal(stuck(), false, 'and this one can be put away too');
});

test('a second pause that was forgotten has its card, though the first one was dismissed', () => {
    const now = Date.now();
    const locked = (minAgo) => sessionFixture(now, { state: 'locked', lockedAt: new Date(now - minAgo * MIN).toISOString() });
    const storage = {
        'marsvet-attn-dismissed-v1': JSON.stringify({ 'local|session_test|not-unlocked:Default Class:hvac-01': now - 8 * MIN }),
    };
    const cards = (minAgo) => {
        storage['marsvet-active-session'] = JSON.stringify(locked(minAgo));
        const { api } = loadQueue({ storage, teams: [] });
        api._test.computeSignals();
        return api._state.signals.map((s) => s.signal).join();
    };
    assert.equal(cards(12), '', 'the pause it was dismissed for');
    assert.equal(cards(4), 'not-unlocked', 'a later one');
});

// ── Actions ─────────────────────────────────────────────────────────────────

test('reassign-role drives the real hub navigation (class → tab → subtab)', () => {
    const now = Date.now();
    const session = sessionFixture(now);
    const { api, win, doc, calls } = loadQueue({
        storage: { 'marsvet-active-session': JSON.stringify(session) },
    });
    // simulate hub.html globals
    win.mcSelectClass = (name) => calls.mcSelectClass.push(name);
    win.gotoTab = (tab) => calls.gotoTab.push(tab);
    win.mcV2ShowTab = (tab) => calls.mcV2ShowTab.push(tab);
    doc.getElementById = (id) => (id === 'mc-sub-teams' ? { scrollIntoView() {} } : null);

    api._test.handleAction('reassign-role', { meta: { teamId: 'team_1' } });
    assert.equal(calls.mcSelectClass.join(','), 'Default Class');
    assert.equal(calls.gotoTab.join(','), 'my-classes');
    assert.equal(calls.mcV2ShowTab.join(','), 'teams');
    assert.ok(calls.toasts.some((t) => /team manager/i.test(t)),
        'success toast expected, got: ' + calls.toasts.join(' | '));
});

test('reassign-role on the standalone dashboard page hands over to the hub', () => {
    const now = Date.now();
    const session = sessionFixture(now);
    const { api, win, store } = loadQueue({
        storage: { 'marsvet-active-session': JSON.stringify(session) },
    });
    win.location.pathname = '/teacher-dashboard/index.html';
    api._test.handleAction('reassign-role', { meta: {} });
    assert.equal(win.location.href, '../hub.html');
    assert.equal(store['marsvet-selected-class'], 'Default Class',
        'the hub must open on the session\'s class');
});

// ── Display helpers ─────────────────────────────────────────────────────────

test('panel language follows the HOST surface, not the login toggle (M2)', () => {
    // A teacher who tapped Ελληνικά on teacher-login leaves
    // marsvet_language='el' in localStorage, but the hub chrome is pinned
    // to English (HubI18n.getLanguage() → 'en'). Reading the raw storage key would
    // render a Greek "Χρειάζονται προσοχή" panel inside the English hub: one
    // surface, two languages.
    const render = (win) => {
        let html = '';
        win.AttentionQueue._state.spec = { signals: {}, ordering: [] };
        win.AttentionQueue._state.mountEl = {
            set innerHTML(v) { html = v; }, get innerHTML() { return html; },
        };
        win.AttentionQueue.refresh();
        return html;
    };

    // Hub surface: HubI18n present and pinned to English wins over storage.
    const hub = loadQueue({ storage: { marsvet_language: 'el' } });
    hub.win.HubI18n = { getLanguage: () => 'en', map: {} };
    const hubHtml = render(hub.win);
    assert.ok(hubHtml.includes('Needs attention'),
        'hub panel must render in the hub\'s pinned language (en)');
    assert.ok(!hubHtml.includes('Χρειάζονται προσοχή'),
        'no Greek header inside an English hub');

    // Standalone dashboard surface: no i18n module at all → English chrome,
    // so the queue defaults to English regardless of the login toggle.
    const dash = loadQueue({ storage: { marsvet_language: 'el' } });
    const dashHtml = render(dash.win);
    assert.ok(dashHtml.includes('Needs attention') &&
        !dashHtml.includes('Χρειάζονται προσοχή'),
        'dashboard panel must not out-translate its English host');

    // The Greek catalogue still lights up the day the host itself is Greek.
    const greekHub = loadQueue({ storage: {} });
    greekHub.win.HubI18n = { getLanguage: () => 'el', map: {} };
    assert.ok(render(greekHub.win).includes('Χρειάζονται προσοχή'),
        'a Greek host surface gets the Greek panel');

    // Every teacher page runs the teacher language layer
    // (js/i18n-core.js, MarsI18n): the hub and the live dashboard alike, so
    // the panel follows it on both, ahead of any page-local source.
    const layered = loadQueue({ storage: {} });
    layered.win.MarsI18n = { lang: () => 'el' };
    layered.win.HubI18n = { getLanguage: () => 'en', map: {} };
    assert.ok(render(layered.win).includes('Χρειάζονται προσοχή'),
        'the teacher layer decides the panel\'s language');
    const layeredEn = loadQueue({ storage: { marsvet_language: 'el' } });
    layeredEn.win.MarsI18n = { lang: () => 'en' };
    assert.ok(render(layeredEn.win).includes('Needs attention'),
        'an English teacher layer gets the English panel, whatever else is stored');
});

test('formatAgo renders hours past 60 minutes', () => {
    const { api } = loadQueue({});
    assert.equal(api._test.formatAgo(45, 'en'), '45 min');
    assert.equal(api._test.formatAgo(825, 'en'), '13 h 45 min');
    assert.equal(api._test.formatAgo(120, 'en'), '2 h');
    assert.equal(api._test.formatAgo(825, 'el'), '13 ώ. 45 λεπ.');
});

test('a switch clears a help note even when the next class is offline or still loading', () => {
    for (const offline of [false, true]) {
        const now = Date.now();
        const { api, win } = loadQueue({ teams: [teamFixture()] });
        const listeners = {};
        win.MarsErasure = { keep: docs => docs };
        win.MARSVET_TEACHER_SCOPE = { uid: 'teacher' };
        win.db = { collection: name => ({
            where() { return this; },
            onSnapshot(fn) { listeners[name] = fn; return () => {}; }
        }) };
        win.currentSession = sessionFixture(now);
        const text = draw(api);
        const old = { ...listeners };
        const help = note => ({ docs: [{ id: 'help', data: () => ({ teamId: 'team_1', note, createdAt: new Date(now).toISOString() }) }] });
        old['help-requests'](help('First note'));
        assert.match(text(), /First note/);
        if (offline) win.MARSVET_Connection = { offlineSince: now - MIN };
        win.currentSession = sessionFixture(now, { sessionId: 'next', classCode: 'MARS-NEW2', className: 'Second class' });
        api.refresh();
        assert.doesNotMatch(text(), /First note/);
        assert.equal(api._caches.helpRequests.length, 0);
        win.MARSVET_Connection = null;
        listeners['help-requests'](help('Second note'));
        old['help-requests'](help('Late reply'));
        assert.match(text(), /Second note/);
        assert.doesNotMatch(text(), /Late reply/);
        old.teamDrafts({ docs: [{ id: 'earlier', data: () => ({ teamId: 'team_1', updatedAt: now }) }] });
        assert.equal(api.getTeamDrafts(), null, 'the current report feed has yet to arrive');
    }
});
