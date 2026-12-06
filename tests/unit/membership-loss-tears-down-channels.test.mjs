/**
 * A removed student kept the old team's teacher channels, and carried
 * its scaffolding bump into the next team.
 *
 * _onTeamMembershipLost tears down the condition watch, role
 * coordination, the captain race, the team draft mirror, the pending
 * listener and the live session — "team-scoped listeners must not outlive
 * the team". Three team-scoped listeners were missing from that list: the
 * teacher hints and nudges streams (_hintsUnsub, _nudgesUnsub) and the
 * interventions stream (_interventionsUnsub), all armed per teamId beside
 * the pending listener. Their only teardown callers were their own re-arms.
 *
 * Unlike the team doc, those streams are NOT cancelled for us: firestore.rules
 * grant `allow read: if true` on hints, nudges and interventions, so removal
 * produces no permission-denied and the queries keep delivering for the old
 * teamId. Until re-placed — which may be never in that lesson — the removed
 * device showed every hint, chime and nudge the teacher sent the OLD team.
 *
 * The scaffolding half is the research-relevant one. An old-team
 * 'scaffolding-bump' ran _applyScaffoldingBump, which sets the in-memory
 * `_scaffoldOverride = 'high'` unconditionally (the localStorage write is
 * skipped because the key is teamId-scoped and teamId is null by then). And a
 * bump applied legitimately BEFORE the removal was in memory already.
 * _getScaffoldOverride returns the in-memory value before it consults the
 * new team's key, so the student's next team opened its writing task at HIGH
 * — the study's manipulated variable — without any bump for that team.
 *
 * OBSERVED by lifting the loss handler with recording unsub stubs and
 * `_scaffoldOverride = 'high'`: after the call all three unsubs were still
 * functions, none had run, and _getScaffoldOverride() on the next team
 * answered 'high'.
 *
 * FIXED by tearing both channels down in the loss handler (their existing
 * teardown methods) and nulling the in-memory override there. The next
 * team's own teamId-keyed override is read fresh from storage, so a bump that
 * belongs to THAT team still applies.
 *
 * NOT changed: the seen-id sets survive (a doc shown once is not re-toasted
 * if the same team is rejoined), and the re-arm on join still tears down
 * before subscribing, as before.
 *
 * Fails against the unmodified tree: 3 of 5.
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
const RULES = readFileSync(resolve(repo, 'firestore.rules'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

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

const methods = (() => {
    const parts = [
        lift('_onTeamMembershipLost(reason) {'),
        lift('_teardownTeacherHintsListener() {'),
        lift('_teardownTeacherInterventionsListener() {'),
        lift('_scaffoldOverrideKey() {'),
        lift('_getScaffoldOverride() {'),
        lift('_writeScaffoldOverride(level, week) {'),
    ].join(',\n');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${parts} });`)();
})();

/** A device on team T1, subscribed to its teacher channels, bumped to HIGH. */
function device({ store = {} } = {}) {
    const ran = [];
    const priorWin = globalThis.window, priorLS = globalThis.localStorage,
        priorDoc = globalThis.document, priorFb = globalThis.firebase, priorWarn = console.warn;
    globalThis.window = { i18nT: (_k, fallback) => fallback };
    globalThis.localStorage = {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
    globalThis.document = { getElementById: () => null };
    globalThis.firebase = { auth: () => ({ currentUser: null }) };
    console.warn = () => {};
    const s = {
        ...methods,
        teamId: 'T1', teamName: 'Team One',
        _scaffoldOverride: 'high',
        _hintsUnsub: () => ran.push('hints'),
        _nudgesUnsub: () => ran.push('nudges'),
        _interventionsUnsub: () => ran.push('interventions'),
        _condWatchUnsub: () => ran.push('cond'),
        _teardownRoleCoord() {}, _teardownCaptainRaceWatch() {}, _unsubscribeTeamDraft() {},
        _teardownLiveSession() {}, _clearLiveSessionEnded() {}, showScreen() {}, updateStartButton() {},
        _armRosterWatch() {},
        getCurrentWeek: () => 2,
    };
    const restore = () => {
        globalThis.window = priorWin; globalThis.localStorage = priorLS;
        globalThis.document = priorDoc; globalThis.firebase = priorFb; console.warn = priorWarn;
    };
    return { s, ran, store, restore };
}

test('membership loss tears the hints, nudges and interventions streams down', () => {
    const d = device();
    try {
        d.s._onTeamMembershipLost('removed-from-team');
        assert.deepEqual(d.ran.sort(), ['cond', 'hints', 'interventions', 'nudges']);
        assert.equal(d.s._hintsUnsub, null);
        assert.equal(d.s._nudgesUnsub, null);
        assert.equal(d.s._interventionsUnsub, null);
    } finally { d.restore(); }
});

test('the old team\'s in-memory bump does not follow the student to the next team', () => {
    const d = device();
    try {
        d.s._onTeamMembershipLost('removed-from-team');
        assert.equal(d.s._scaffoldOverride, null);
        d.s.teamId = 'T2';
        assert.equal(d.s._getScaffoldOverride(), null, 'the next team starts at its assigned level');
    } finally { d.restore(); }
});

test('the loss handler names both teardowns', () => {
    const at = APP.indexOf('_onTeamMembershipLost(reason) {');
    assert.notEqual(at, -1);
    const fn = code(APP.slice(at, at + 4200));
    assert.match(fn, /this\._teardownTeacherHintsListener\(\);/);
    assert.match(fn, /this\._teardownTeacherInterventionsListener\(\);/);
    assert.match(fn, /this\._scaffoldOverride = null;/);
    // All three before the team is forgotten — the teardowns do not need
    // teamId, but the order keeps "nothing team-scoped outlives the team".
    assert.ok(fn.indexOf('_teardownTeacherInterventionsListener();') < fn.indexOf('this.teamId = null;'));
});

test('unchanged: a bump that belongs to the NEXT team still applies from its own key', () => {
    // The reset clears memory only; the teamId-scoped storage is untouched,
    // so a team the teacher really bumped is still bumped when rejoined.
    const d = device({ store: { 'marsvet-scaffold-override-T2': JSON.stringify({ level: 'high', week: 2, at: 1 }) } });
    try {
        d.s._onTeamMembershipLost('team-deleted');
        d.s.teamId = 'T2';
        assert.equal(d.s._getScaffoldOverride(), 'high');
        assert.ok('marsvet-scaffold-override-T2' in d.store, 'the other team\'s key is not the one removed');
    } finally { d.restore(); }
});

test('why the streams needed tearing down: the rules do not always cancel them', () => {
    // interventions stays world-readable, so removal produces no
    // permission-denied and Firestore keeps delivering for the old teamId.
    // hints and nudges are read by the team now, but on a legacy channel
    // (no team doc, no roster) any signed-in session still passes
    // channelMember, so removal cancels nothing there either.
    const block = (coll) => {
        const at = RULES.indexOf(`match /${coll}/`);
        assert.notEqual(at, -1, coll + ' rule exists');
        return RULES.slice(at, RULES.indexOf('\n    }', at));
    };
    assert.match(block('interventions'), /allow read: if true;/, 'interventions is world-readable');
    for (const coll of ['hints', 'nudges']) {
        assert.match(block(coll), /allow read: if teamStaff\(resource\.data\.teamId\) \|\| channelMember\(resource\.data\.teamId\);/);
    }
    const fn = RULES.slice(RULES.indexOf('function channelMember(teamId) {'));
    assert.match(fn.slice(0, fn.indexOf('\n    }')), /!exists\(\/databases\/\$\(database\)\/documents\/teams\/\$\(teamId\)\)/,
        'a legacy channel has no roster to lose');
});
