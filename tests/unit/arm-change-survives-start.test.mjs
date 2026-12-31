/**
 * A teacher's arm change survives the student's next Start.
 *
 * The hub's "Change the arm" confirm rewrites the class's team docs
 * (TeamManager.setClassCondition) and tells the teacher students switch
 * "as soon as their device syncs". On a device that already holds the team,
 * _initConditionWatch (or _resolveConditionAuthoritative on reload) switches
 * ConditionSystem to the new arm, and _cacheTeamCondition also writes the arm
 * into TeamManager's cached team (marsvet_teams), because
 * _refreshTeamMirrorFromDoc copies only members, roster and maxSize.
 * saveTeamData() runs loadConditionFromClassAssignment() on every Start and on
 * both join paths, and that method prefers the cached team.condition. Without
 * the cache write the device would go back to the old arm on Start, logged as a
 * fresh class_assignment, and the watch would not fire again because the team
 * doc had not changed: the run would be delivered and labelled in the arm the
 * teacher left.
 *
 * Replayed by lifting the methods: cache AR_ASYMMETRIC, team-doc snapshot
 * AR_SYMMETRIC, then Start; the last setCondition must be AR_SYMMETRIC.
 *
 * Unchanged: ConditionSystem.setCondition, the hub, the rules, the fallback to
 * class pins when the team carries no arm, and the watch's skip when the arm
 * already matches. Removing either _cacheTeamCondition call fails the matching
 * test below.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, method } from './source.mjs';

const APP = appSource();

// The helper is optional so the old tree still loads and the
// behavioural tests below are what fail on it.
const helper = APP.includes('_cacheTeamCondition(cond) {') ? [method(APP, '_cacheTeamCondition')] : [];
const methods = (() => {
    const parts = [
        ...helper,
        method(APP, '_initConditionWatch'),
        method(APP, '_resolveConditionAuthoritative'),
        method(APP, 'loadConditionFromClassAssignment'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${parts} });`)();
})();

/** A student device on team T1 whose cache says AR_ASYMMETRIC. */
function device(teamDocCondition) {
    const store = { teams: [{ id: 'T1', name: 'Team 1', condition: 'AR_ASYMMETRIC', members: [], roster: [] }] };
    const local = new Map();
    const calls = [];
    let current = 'AR_ASYMMETRIC';
    let snapshotFn = null;
    const prior = {
        window: globalThis.window, firebase: globalThis.firebase,
        TeamManager: globalThis.TeamManager, localStorage: globalThis.localStorage,
    };
    const TeamManager = {
        getStoredData: () => JSON.parse(JSON.stringify(store)),
        setStoredData: (d) => { store.teams = JSON.parse(JSON.stringify(d.teams)); },
        getTeamById: (id) => store.teams.find((t) => t.id === id),
    };
    const ConditionSystem = {
        getCondition: () => current,
        setCondition: (c, meta) => { current = c; calls.push([c, meta && meta.setBy]); },
        isPaper: () => /^PAPER_/.test(current),
    };
    const docData = () => ({ condition: teamDocCondition, members: [], roster: [] });
    globalThis.TeamManager = TeamManager;
    globalThis.window = { TeamManager, ConditionSystem };
    globalThis.localStorage = {
        getItem: (k) => (local.has(k) ? local.get(k) : null),
        setItem: (k, v) => local.set(k, String(v)),
    };
    const docRef = {
        get: async () => ({ exists: true, data: docData }),
        onSnapshot: (fn) => { snapshotFn = fn; return () => {}; },
    };
    globalThis.firebase = {
        auth: () => ({ currentUser: { email: 's001@example.org' } }),
        firestore: () => ({ collection: () => ({ doc: () => docRef }) }),
    };
    const s = {
        ...methods,
        teamId: 'T1', teamName: 'Team 1', currentSpecialization: 'tourism',
        _condWatchUnsub: null, _condWatchTeamId: null,
        _refreshTeamMirrorFromDoc: () => false,
        _refreshTeamMembersCount: () => {},   // Team Setup's count (18 Dec 2026)
        _reconcileMemberRole: () => {},       // the team entry's role (18 Dec 2026)
        _keepTeamForTheClass: () => {},       // the class for the next Start (31 Dec 2026)
        _membershipGone: () => false,
        _onTeamMembershipLost: () => {},
        _isPaperStudent: () => false,
        _routeToPaperLanding: () => {},
        maybeShowPaperNotice: () => {},
    };
    return {
        s, calls, store,
        restore: () => { Object.assign(globalThis, prior); },
        current: () => current,
        fireSnapshot: () => snapshotFn({ exists: true, data: docData }),
        /** The phone's own copy of the team doc, which comes before the server's answer. */
        fireCached: (condition) => snapshotFn({ exists: true, data: () => ({ ...docData(), condition }), metadata: { fromCache: true } }),
    };
}

test('watch: the arm the teacher set survives the next Start', () => {
    const d = device('AR_SYMMETRIC');
    try {
        d.s._initConditionWatch();
        d.fireSnapshot();
        assert.equal(d.current(), 'AR_SYMMETRIC', 'the watch applies the new arm');
        d.s.loadConditionFromClassAssignment();   // what saveTeamData runs at Start
        assert.equal(d.current(), 'AR_SYMMETRIC', 'Start must not put the device back on the old arm');
        assert.equal(d.store.teams[0].condition, 'AR_SYMMETRIC', 'the cached team carries the doc arm');
    } finally { d.restore(); }
});

test('authoritative read on reload: the arm survives the next Start', async () => {
    const d = device('PAPER_SYMMETRIC');
    try {
        await d.s._resolveConditionAuthoritative();
        assert.equal(d.current(), 'PAPER_SYMMETRIC');
        d.s.loadConditionFromClassAssignment();
        assert.equal(d.current(), 'PAPER_SYMMETRIC');
        assert.ok(!d.calls.some(([c, by]) => c === 'AR_ASYMMETRIC' && by === 'class_assignment'),
            'no class_assignment back to the old arm');
    } finally { d.restore(); }
});

// Found 25 Dec 2026: a class was put on paper and back. The phone's copy of the team still said paper, so the
// app sent the phone to the paper page, which asks the server and sent it back, about once a second, for as
// long as it was open. Fails without the change.
test('watch: the arm in the phone\'s own copy waits for the server\'s answer', async () => {
    const d = device('AR_SYMMETRIC');
    try {
        d.s._initConditionWatch();
        d.fireCached('PAPER_ASYMMETRIC');
        await new Promise((r) => setImmediate(r));
        assert.deepEqual(d.calls.map(([c]) => c), ['AR_SYMMETRIC'], 'the old arm is never applied');
        assert.equal(d.store.teams[0].condition, 'AR_SYMMETRIC');
    } finally { d.restore(); }
});

test('unchanged arm: the watch still skips setCondition', () => {
    const d = device('AR_ASYMMETRIC');
    try {
        d.s._initConditionWatch();
        d.fireSnapshot();
        assert.equal(d.calls.length, 0, 'no condition write when the doc agrees');
        assert.equal(d.store.teams[0].condition, 'AR_ASYMMETRIC');
    } finally { d.restore(); }
});

test('a team doc with no arm leaves the cached team alone', () => {
    const d = device(undefined);
    try {
        d.s._initConditionWatch();
        d.fireSnapshot();
        assert.equal(d.store.teams[0].condition, 'AR_ASYMMETRIC');
        assert.equal(d.calls.length, 0);
    } finally { d.restore(); }
});
