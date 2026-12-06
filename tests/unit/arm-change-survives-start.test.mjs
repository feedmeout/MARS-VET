/**
 * A teacher's arm change reverted on the student's next Start.
 *
 * The hub's "Change the arm" confirm rewrites the class's team docs
 * (TeamManager.setClassCondition) and tells the teacher students switch
 * "as soon as their device syncs". On a device that already holds the
 * team, _initConditionWatch (or _resolveConditionAuthoritative on reload)
 * does switch ConditionSystem to the new arm — but neither wrote the arm
 * into TeamManager's cached team (marsvet_teams); _refreshTeamMirrorFromDoc
 * copies only members, roster and maxSize. saveTeamData() runs
 * loadConditionFromClassAssignment() on every Start and on both join
 * paths, and that method prefers the cached team.condition. So the student
 * pressed Start and the device went back to the old arm, logged as a fresh
 * class_assignment, and the watch never fired again because the team doc
 * had not changed: the run was delivered and labelled in the arm the
 * teacher left.
 *
 * OBSERVED by lifting the methods and replaying the sequence: cache
 * AR_ASYMMETRIC, team-doc snapshot AR_SYMMETRIC, then Start — the last
 * setCondition was AR_ASYMMETRIC with setBy 'class_assignment'.
 *
 * FIXED by _cacheTeamCondition: both the watch and the authoritative read
 * write the doc's arm into the cached team before applying it.
 *
 * NOT changed: ConditionSystem.setCondition, the hub, the rules, the
 * fallback to class pins when the team carries no arm, and the watch's
 * skip when the arm already matches.
 *
 * Mutation: remove either _cacheTeamCondition call and the matching test
 * below fails. Fails against the unmodified tree: 2 of 4.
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

/** Brace-match a method out of the class, skipping strings and comments. */
function lift(signature) {
    const start = APP.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = APP.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return APP.slice(start, i + 1);
}

// The helper is optional so the old tree still loads and the
// behavioural tests below are what fail on it.
const helper = APP.includes('_cacheTeamCondition(cond) {') ? [lift('_cacheTeamCondition(cond) {')] : [];
const methods = (() => {
    const parts = [
        ...helper,
        lift('_initConditionWatch() {'),
        lift('async _resolveConditionAuthoritative() {'),
        lift('loadConditionFromClassAssignment() {'),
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
