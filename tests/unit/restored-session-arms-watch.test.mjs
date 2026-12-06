/**
 * A reloaded device never armed the team-doc membership watch.
 *
 * _initConditionWatch is the only post-join listener on the team doc: it is
 * what notices a deleted team, a student the teacher removed mid-lesson,
 * a teammate who joined after you (an earlier fix's roster-mirror refresh) and a
 * mid-session condition correction. init() arms it — but init() runs before
 * Firebase has rehydrated the persisted sign-in, `currentUser` is still null,
 * and the watch bails on its no-email guard.
 *
 * The code's own recovery for that is the kept-alive onAuthStateChanged
 * callback in _attemptRosterAutoPlace, whose comment says so in as many
 * words: "Auth resolving is also the first moment a RESTORED session can arm
 * the team-doc membership watch … without the re-arm a reload kept a removed
 * student in the phantom team." But init() only called _attemptRosterAutoPlace
 * when `!this.teamId`, and _attemptRosterAutoPlace itself returned early
 * when `this.teamId` was set — and loadSavedData() had already restored the
 * team from localStorage. For precisely the restored session the comment
 * describes, the listener was never registered and the re-arm never ran.
 *
 * OBSERVED by lifting the two methods and replaying init()'s two calls with
 * teamId restored and currentUser null, then rehydrating an email user:
 * zero auth listeners, zero team-doc subscriptions, _condWatchUnsub null.
 * The fresh-session control (no team) registered its listener as designed.
 * The AR round trip index.html → scene-viewer.html → index.html reboots
 * app.js at every station, so the restore was the common boot path, not a corner.
 *
 * FIXED by arming the auth listener for a restored team too: init() calls
 * _attemptRosterAutoPlace unconditionally and the method no longer refuses a
 * team — its callback already branches on teamId, arming the team-doc watch
 * (idempotent) instead of the roster listener.
 *
 * NOT changed: the fresh-session path (no team → roster listener armed with
 * the email), the callback's sign-out/anonymous branch (an email-less user
 * tears the roster and captain-race watches down and arms nothing — the
 * team-doc watch is for email users only, per firestore.rules; both
 * teardowns are no-ops for a restored team, which has neither watch), and
 * the once-only registration of the auth listener. The last test below
 * exercises that branch for a restored team, which is why it fails on the
 * old tree too: there the listener was never registered at all.
 *
 * Fails against the unmodified tree: 4 of 5.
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
    const parts = [lift('_attemptRosterAutoPlace() {'), lift('_initConditionWatch() {')].join(',\n');
    // eslint-disable-next-line no-new-func
    return new Function(`return ({ ${parts} });`)();
})();

/**
 * A device booting with `teamId` (restored from marsvet-team, or null for a
 * fresh one). Auth has not rehydrated: currentUser is null until the test
 * says otherwise, and every onAuthStateChanged registration is kept so the
 * rehydration tick can be fired by hand.
 */
function boot(teamId) {
    const authListeners = [];
    const teamDocSubs = [];
    const torn = [];
    let currentUser = null;
    const priorWin = globalThis.window, priorFb = globalThis.firebase;
    globalThis.window = {};
    globalThis.firebase = {
        auth: () => ({
            get currentUser() { return currentUser; },
            onAuthStateChanged: (fn) => { authListeners.push(fn); return () => {}; },
        }),
        firestore: () => ({
            collection: () => ({ doc: (id) => ({ onSnapshot: () => { teamDocSubs.push(id); return () => {}; } }) }),
        }),
    };
    const s = {
        ...methods,
        teamId,
        _rosterAuthUnsub: null, _condWatchUnsub: null, _condWatchTeamId: null,
        _teardownRosterWatch: () => torn.push('roster'),
        _teardownCaptainRaceWatch: () => torn.push('captain-race'),
        _armRosterWatch: (email) => teamDocSubs.push('roster:' + email),
    };
    const restore = () => { globalThis.window = priorWin; globalThis.firebase = priorFb; };
    return {
        s, authListeners, teamDocSubs, torn,
        // init()'s two calls, in init()'s order.
        init() { s._initConditionWatch(); s._attemptRosterAutoPlace(); },
        rehydrate(user) { currentUser = user; authListeners.forEach((fn) => fn(user)); },
        restore,
    };
}

test('a RESTORED team arms the team-doc watch once auth rehydrates', () => {
    const d = boot('T1');
    try {
        d.init();
        assert.equal(d.teamDocSubs.length, 0, 'nothing to watch with before auth resolves');
        assert.equal(d.authListeners.length, 1, 'the kept-alive auth listener is registered for a restored team');
        d.rehydrate({ email: 'Student@School.gr' });
        assert.deepEqual(d.teamDocSubs, ['T1'], 'the team doc is watched, and the roster listener is not armed');
        assert.equal(typeof d.s._condWatchUnsub, 'function');
        assert.equal(d.s._condWatchTeamId, 'T1');
    } finally { d.restore(); }
});

test('init() calls _attemptRosterAutoPlace for a restored team too', () => {
    const body = code(APP);
    const at = body.indexOf('init() {');
    assert.notEqual(at, -1);
    const init = body.slice(at, body.indexOf('_initWeekWatch();', at));
    assert.match(init, /\n\s*this\._attemptRosterAutoPlace\(\);/, 'called unconditionally');
    assert.doesNotMatch(init, /if \(!this\.teamId\) \{ this\._attemptRosterAutoPlace\(\); \}/,
        'the no-team gate is gone');
});

test('_attemptRosterAutoPlace no longer refuses a device that has a team', () => {
    const fn = code(lift('_attemptRosterAutoPlace() {'));
    assert.doesNotMatch(fn, /if \(this\.teamId\) return;/);
    // The callback still routes a team to the watch and a no-team to the roster.
    assert.match(fn, /if \(this\.teamId\) \{[\s\S]{0,400}_initConditionWatch\(\);[\s\S]{0,60}return;/);
    assert.match(fn, /this\._armRosterWatch\(email\);/);
});

test('unchanged: a FRESH device arms the roster listener with the email, not a team watch', () => {
    const d = boot(null);
    try {
        d.init();
        d.rehydrate({ email: 'Student@School.gr' });
        assert.deepEqual(d.teamDocSubs, ['roster:student@school.gr']);
        assert.equal(d.s._condWatchUnsub, null);
    } finally { d.restore(); }
});

test('for a restored team an anonymous rehydration arms nothing and tears the placement watches down', () => {
    // A team-code student restores with an anonymous session (or none). The
    // team-doc read rule needs an email, so no watch — and no second auth
    // listener however often init()\'s call is repeated. The teardowns are
    // the callback\'s existing sign-out branch; both are no-ops here.
    const d = boot('T1');
    try {
        d.init();
        d.s._attemptRosterAutoPlace();
        assert.equal(d.authListeners.length, 1, 'registered once');
        d.rehydrate({ isAnonymous: true, email: null });
        assert.deepEqual(d.teamDocSubs, []);
        assert.deepEqual(d.torn, ['roster', 'captain-race']);
        assert.equal(d.s._condWatchUnsub, null);
    } finally { d.restore(); }
});
