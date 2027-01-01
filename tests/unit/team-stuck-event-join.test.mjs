/**
 * The attention queue's `team-stuck` signal joins events to teams, so its events cache is
 * not empty.
 *
 *     var teamId = (d.data && (d.data.teamId || d.data.team_id)) || null;
 *     if (!teamId) return;
 *
 * Nothing writes a team id inside an event's `data`: trackLocationVisit writes { locationIndex, locationName, scenarioId, timestamp };
 * logHotspotTap writes { locationKey, hotspotId, marked, order, role, condition }; logEvent stamps teacherUid and classSessionId at the top
 * level. A consumer that reads only `data.teamId` would hit the early return for every doc, leaving caches.recentEvents empty for the whole
 * class, with errors in both directions: lastAdvance[team.id] undefined, so advanceAt falls back to session.startTime and every
 * FULLY-JOINED team collects a false "stuck at the same location" card ten minutes into a healthy 45-minute lesson, with lastHotspot
 * undefined too so the five-minute recent-activity suppression could never fire; and a team with an empty slot skipped by
 * `if (!advance && !hotspot && missing > 0) return;` and never flagged even when genuinely stuck. That is the teacher's primary live
 * triage: noise on the good teams and blindness to the real ones.
 *
 * The suite drives the evaluator through the REAL subscription shape, with events built by the real la-module, and does not pre-seed
 * caches.recentEvents, so a schema mismatch between producer and consumer fails here and not in a classroom.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const LA_SRC = read('ar-app/analytics/la-module.js');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');

/**
 * The real listener mapping, lifted from the onSnapshot handler. Takes the
 * docs a snapshot would yield and fills `caches.recentEvents`.
 */
const mapSnapshot = (() => {
    const start = AQ.indexOf('caches.recentEvents = [];');
    assert.notEqual(start, -1, 'the events listener must still exist');
    const end = AQ.indexOf('refresh();', start);
    assert.notEqual(end, -1);
    const body = AQ.slice(start, end);
    assert.ok(body.length > 200, 'the extracted mapping must not be truncated');
    // The handler reads through keepVisible now (the erasure guard), so the
    // lifted body needs it and a snapshot that exposes `.docs`. None of the
    // events below carry the erasure tag, so the guard is a pass-through here
    // — its behaviour is tested in attention-queue-erasure.test.mjs.
    // eslint-disable-next-line no-new-func
    const run = new Function('snap', 'caches', 'keepVisible', 'session', body);
    return (docs) => {
        const caches = { recentEvents: [] };
        const snapshot = docs.map(d => ({ data: () => d, get: (k) => d[k] }));
        run({ docs: snapshot, forEach: (fn) => snapshot.forEach(fn) }, caches,
            (s) => s.docs, {});
        return caches;
    };
})();

/** The real evaluator, with the real sessionIsOpen. */
function evalTeamStuck(caches, session, teams, now) {
    const parts = [
        'var window = {};',
        fnOf(AQ, 'sessionIsLive'),
        fnOf(AQ, 'timeRanOut'),
        fnOf(AQ, 'sessionIsOpen'),
        // evalTeamStuck now consults the team's arm, so its helper has to
        // come along; lifting a function without its dependencies is what made
        // the harness fail on a correct change.
        fnOf(AQ, 'isPaperArmTeam'),
        fnOf(AQ, 'evalTeamStuck'),
    ].join('\n');
    // eslint-disable-next-line no-new-func
    return new Function('caches', 'Date', 'Math',
        `${parts}; return evalTeamStuck;`)(caches, Date, Math)(session, teams, now);
}

/**
 * The real la-module, so the events under test are the ones that actually
 * get written rather than a hand-built approximation.
 */
function laRealm({ teamId = 'team_a' } = {}) {
    const store = new Map();
    if (teamId) store.set('marsvet-team', JSON.stringify({ teamId, classId: 'class_a' }));
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        sessionStorage: { getItem: () => null, setItem() {} },
        setInterval: () => 0, clearInterval: () => {},
        setTimeout: () => 0, clearTimeout: () => {},
        Date, Math, JSON, Object, Array, String, Number, Set, Map, Promise, isFinite,
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
        document: { addEventListener() {}, dispatchEvent() {} },
        navigator: { userAgent: 'test', onLine: true },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    ctx.window.dispatchEvent = () => true;
    vm.createContext(ctx);
    vm.runInContext(LA_SRC, ctx);
    const la = ctx.window.LA;
    la.isActive = true;
    la.participantId = 'S001';
    la.sessionId = 'sess_1';
    // The realm's storage, so a test can rewrite the team blob the way
    // app.js saveTeamData does after an earlier fix's heal.
    la.__store = store;
    return la;
}

/** Log real events and hand back the docs a Firestore snapshot would yield. */
function realEvents(specs, { teamId = 'team_a' } = {}) {
    const la = laRealm({ teamId });
    la.events = [];
    specs.forEach(([eventType, data]) => la.logEvent(eventType, data || {}));
    // Stamp the timestamps the test wants; logEvent uses "now".
    return la.events.map((e, i) => ({ ...e, timestamp: specs[i][2] || e.timestamp }));
}

const MIN = 60 * 1000;
const NOW = new Date('2026-03-01T10:00:00.000Z').getTime();
const iso = (msAgo) => new Date(NOW - msAgo).toISOString();

const session = (over = {}) => ({
    state: 'active', startTime: iso(30 * MIN), ...over,
});
const team = (over = {}) => ({
    id: 'team_a', code: 'ABCD', name: 'Team Alpha',
    members: ['a', 'b', 'c', 'd'], maxSize: 4, ...over,
});

test('a real location_visit event now reaches the cache', () => {
    // At its root: the producer and the consumer must agree
    // about where a team id lives, and the consumer dropped every doc.
    const caches = mapSnapshot(realEvents([['location_visit', { locationIndex: 1 }]]));
    assert.equal(caches.recentEvents.length, 1);
    assert.equal(caches.recentEvents[0].teamId, 'team_a');
    assert.equal(caches.recentEvents[0].eventType, 'location_visit');
});

// Fails against the unmodified tree: a phone that sends an event again after a
// slow answer leaves a second document of it, and three copies of one share
// read as three contributions beside a "quiet" teammate.
test('an event that arrived in three copies is read once; one without an id always counts', () => {
    const [vote, share] = realEvents([['decision_vote', { role: 'critic' }], ['cases_info_sharing', { role: 'narrator' }]]);
    assert.ok(vote.eventId && share.eventId, 'precondition: la-module gives every event an id');
    const { eventId, ...old } = vote;
    const caches = mapSnapshot([share, vote, share, { ...share }, old, old]);
    assert.deepEqual(caches.recentEvents.map((e) => e.role), ['narrator', 'critic', 'critic', 'critic']);
    assert.equal(caches.recentEvents[1].eventId, eventId);
});

test('the OLD read really did drop every event — demonstrated', () => {
    // Run the old expression against the events la-module actually produces.
    const docs = realEvents([
        ['location_visit', { locationIndex: 1, locationName: 'Bay 2', scenarioId: 'week-1' }],
        ['hotspot_tap', { locationKey: 'w1:0', hotspotId: 'h3', marked: true, role: 'navigator' }],
    ]);
    const kept = docs.filter(d => (d.data && (d.data.teamId || d.data.team_id)) || null);
    assert.deepEqual(kept, [], 'not one event carried a team id inside `data`');
});

test('a healthy, fully-joined team is no longer falsely flagged', () => {
    // The false positive. The team moved stations two minutes ago; ten
    // minutes into the lesson it must not get a "stuck" card, which advanceAt
    // falling back to session.startTime would give it.
    const caches = mapSnapshot(realEvents([
        ['location_visit', { locationIndex: 1 }, iso(2 * MIN)],
    ]));
    const out = evalTeamStuck(caches, session(), [team()], NOW);
    assert.deepEqual(out, [], 'no card for a team that just advanced');
});

test('with the cache empty it WAS flagged — demonstrated', () => {
    const out = evalTeamStuck({ recentEvents: [] }, session(), [team()], NOW);
    assert.equal(out.length, 1, 'the false positive, reproduced');
    assert.equal(out[0].signal, 'team-stuck');
});

test('recent hotspot activity suppresses the card', () => {
    // The five-minute suppression could never fire before, because
    // lastHotspot was always undefined.
    const caches = mapSnapshot(realEvents([
        ['location_visit', { locationIndex: 0 }, iso(25 * MIN)],
        ['hotspot_tap', { hotspotId: 'h1' }, iso(2 * MIN)],
    ]));
    assert.deepEqual(evalTeamStuck(caches, session(), [team()], NOW), [],
        'a team tapping hotspots is working, not stuck');
});

test('a genuinely stuck team IS still flagged', () => {
    // The signal has to keep working — a fix that silences it entirely
    // would trade a false positive for a false negative.
    const caches = mapSnapshot(realEvents([
        ['location_visit', { locationIndex: 0 }, iso(22 * MIN)],
        ['hotspot_tap', { hotspotId: 'h1' }, iso(20 * MIN)],
    ]));
    const out = evalTeamStuck(caches, session(), [team()], NOW);
    assert.equal(out.length, 1);
    assert.equal(out[0].signal, 'team-stuck');
    // Its idle time: nothing from it since the tap twenty minutes ago (the
    // rule reads any activity, not time at the station).
    assert.equal(out[0].tokens.minutes, '20');
});

test('an under-filled team that is working can now be flagged too', () => {
    // The false NEGATIVE. `if (!advance && !hotspot && missing > 0) return;`
    // skipped every team with an empty slot, because advance and hotspot
    // were undefined for ALL teams. Now they are defined for any team that
    // has produced events, so the branch means what it says: no events AND
    // an empty slot is the not-joined card's condition, not the stuck card's.
    const caches = mapSnapshot(realEvents([
        ['location_visit', { locationIndex: 0 }, iso(18 * MIN)],
    ]));
    const trio = team({ members: ['a', 'b', 'c'], maxSize: 4 });
    const out = evalTeamStuck(caches, session(), [trio], NOW);
    assert.equal(out.length, 1, 'a 3-of-4 team that stalled must be reachable');
});

test('an under-filled team with NO events is still left to not-joined', () => {
    // The branch is correct as written — raising "stuck at the same
    // location" beside "has not joined" double-reports one cause.
    const out = evalTeamStuck({ recentEvents: [] }, session(),
        [team({ members: ['a', 'b'], maxSize: 4 })], NOW);
    assert.deepEqual(out, []);
});

test('events are attributed to the right team, not pooled', () => {
    // The events feed is teacher-wide. One team advancing must not suppress
    // another team's card.
    const docs = [
        ...realEvents([['location_visit', {}, iso(2 * MIN)]], { teamId: 'team_a' }),
        ...realEvents([['location_visit', {}, iso(25 * MIN)]], { teamId: 'team_b' }),
    ];
    const caches = mapSnapshot(docs);
    const out = evalTeamStuck(caches, session(),
        [team({ id: 'team_a' }), team({ id: 'team_b', code: 'EFGH' })], NOW);
    assert.equal(out.length, 1, 'only the stalled team');
    assert.equal(out[0].meta.teamId, 'team_b');
});

test('a device with no team blob writes no team id, and is skipped', () => {
    // Degrades to the old behaviour for that one event rather than
    // attributing it to some other team.
    const caches = mapSnapshot(realEvents([['location_visit', {}]], { teamId: null }));
    assert.deepEqual(caches.recentEvents, []);
});

test('the stamp is read fresh, so a team-id heal is picked up', () => {
    // An earlier fix's heal adopts the canonical team doc mid-session and app.js
    // saveTeamData rewrites the blob. An event logged afterwards must carry
    // the team the device is actually in, not the one it left — otherwise
    // its activity lands under a team the teacher is no longer watching.
    const la = laRealm({ teamId: 'team_stale' });
    la.events = [];
    la.logEvent('location_visit', {});
    assert.equal(la.events[0].teamId, 'team_stale');

    la.__store.set('marsvet-team', JSON.stringify({ teamId: 'team_canonical' }));
    la.logEvent('location_visit', {});
    assert.equal(la.events[1].teamId, 'team_canonical',
        'the event after the heal follows the device to its canonical team');
});

test('a session-scoped teamId still wins over the device blob', () => {
    // sessionData.teamId is frozen at session start; preferring it keeps one
    // session's events from splitting across two teams mid-lesson.
    const la = laRealm({ teamId: 'team_blob' });
    la.sessionData = { teamId: 'team_session' };
    la.events = [];
    la.logEvent('location_visit', {});
    assert.equal(la.events[0].teamId, 'team_session');
});

test('the consumer still accepts a team id inside data, as a fallback', () => {
    // Kept deliberately: it costs nothing, and any producer that does put
    // one in its payload still joins.
    const caches = mapSnapshot([
        { eventType: 'location_visit', timestamp: iso(MIN), data: { teamId: 'team_z' } },
        { eventType: 'hotspot_tap', timestamp: iso(MIN), data: { team_id: 'team_y' } },
    ]);
    assert.deepEqual(caches.recentEvents.map(e => e.teamId), ['team_z', 'team_y']);
});

test('firestore.rules imposes no key set on events, so the new field writes', () => {
    // A create rule that enumerated keys would have made every event fail to
    // save — the lesson.
    const RULES = read('firestore.rules');
    const at = RULES.indexOf('match /events/{eventId} {');
    assert.notEqual(at, -1);
    // The block ends at its own closing brace. (It was cut at the brace after
    // its `allow delete`, which went when the stream became append-only.)
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(block, /allow create: if request\.auth != null && isValidEvent\(\);/);
    assert.ok(!/allow (delete|write)/.test(block), 'append-only');
    // (The update rule names the one key that may differ when the same event is
    // sent again; a new field is the same in both copies.)
    assert.ok(!/hasOnly/.test(block.replace(/allow update: [^;]+;/, '')), 'no key-set constraint to violate');
    // The shape check caps the key COUNT and the known fields' sizes, and
    // enumerates no key set, so a new field still writes.
    const fnAt = RULES.indexOf('function isValidEvent() {');
    assert.notEqual(fnAt, -1);
    const fn = RULES.slice(fnAt, RULES.indexOf('\n    }', fnAt));
    assert.ok(!/hasOnly/.test(fn), 'isValidEvent must not enumerate the event keys');
    assert.match(fn, /d\.keys\(\)\.size\(\) <= 24/);
});

// The cards count each role's share in these events. Drawn before they came,
// a card read "Recorder 100%" until the next heartbeat, up to 30 seconds.
test('the first delivery has the dashboard draw its cards again; later events reach them by its own feed', () => {
    const from = AQ.indexOf(', function (snap) {', AQ.indexOf("var unsubEvts = listen('events'"));
    const body = AQ.slice(AQ.indexOf('{', from) + 1, AQ.indexOf('});\n                state.unsubFns.push(unsubEvts)', from));
    assert.match(body, /caches\.recentEvents = \[\];/, 'the events listener');
    let drawn = 0;
    const listeners = [];
    const state = { unsubFns: listeners, eventsLoaded: false };
    // eslint-disable-next-line no-new-func
    const run = new Function('snap', 'listeners', 'state', 'caches', 'keepVisible', 'session', 'refresh', 'drawCards', body);
    const deliver = () => run({ docs: [] }, listeners, state, {}, (s) => s.docs, {}, () => {}, () => { drawn += 1; });
    deliver();
    assert.equal(drawn, 1);
    deliver();
    assert.equal(drawn, 1);

    const sent = [];
    const win = { CustomEvent: class { constructor(type) { this.type = type; } }, dispatchEvent: (e) => sent.push(e.type) };
    // eslint-disable-next-line no-new-func
    new Function('window', 'CustomEvent', `${fnOf(AQ, 'drawCards')}; drawCards();`)(win, win.CustomEvent);
    assert.deepEqual(sent, ['mv:team-drafts'], 'the signal that dashboard.js draws its cards on');
});
