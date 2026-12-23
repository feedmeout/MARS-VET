/**
 * The teacher's triage panel handles the two kinds of team that need care.
 *
 * 1. THE TEAM NOBODY JOINED IS VISIBLE. evalNotJoined must not open with
 *    `if (!team.isConfigured || !team.maxSize) return;`: both of those fields
 *    are set by the FIRST STUDENT TO JOIN (team-manager.js writes captainId,
 *    maxSize and isConfigured together on that join, and clears them again when
 *    the last member leaves). A team nobody managed to join is therefore
 *    unconfigured by definition, and an early return would hide the one team in
 *    the room in the most trouble. The roster-capacity check follows it.
 *
 * 2. A PAPER TEAM IS NEVER "STUCK". evalTeamStuck is derived entirely from AR
 *    telemetry (lastAdvance from location_visit / location_duration,
 *    lastHotspot from the three hotspot_* events). A PAPER team is not in the app
 *    and logs only paper_micro_survey, so both are permanently undefined; it
 *    must not take session start as its last advance, cross the 10-minute
 *    threshold and sit in the queue for the rest of the lesson with wording
 *    about a location it never had. Nothing the team could do would clear it.
 *
 *    The triage panel is how the teacher chooses who to walk over to, and with
 *    no observer in the room the teacher IS the intervention. A queue that
 *    permanently flags every paper team and only genuinely stuck AR teams
 *    biases teacher attention by arm: an instrumentation artefact sitting on
 *    one of the study's two independent variables.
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
const AQ = readFileSync(resolve(repo, 'ar-app/teacher-dashboard/attention-queue.js'), 'utf8');

/** Brace-match a named function out of the module. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    return src.slice(start, i + 1);
}

const SESSION_START = Date.parse('2026-05-05T09:00:00Z');
const NOW = SESSION_START + 30 * 60 * 1000;          // half an hour in
const session = { state: 'active', startTime: new Date(SESSION_START).toISOString() };

function notJoined(teams) {
    const src = [
        'var window = {};',
        lift(AQ, 'function sessionIsLive(session) {'),
        lift(AQ, 'function timeRanOut(session, now) {'),
        lift(AQ, 'function sessionIsOpen(session, now) {'),
        'var SESSION_START_GRACE_MIN = 5;',
        lift(AQ, 'function evalNotJoined(session, teams, now) {'),
    ].join('\n');
    return new Function('Date', 'Math', `${src}; return evalNotJoined;`)(Date, Math)(
        session, teams, NOW);
}

function teamStuck(teams, events) {
    const src = [
        'var window = {};',
        lift(AQ, 'function sessionIsLive(session) {'),
        lift(AQ, 'function timeRanOut(session, now) {'),
        lift(AQ, 'function sessionIsOpen(session, now) {'),
        lift(AQ, 'function isPaperArmTeam(team) {'),
        lift(AQ, 'function evalTeamStuck(session, teams, now) {'),
    ].join('\n');
    const caches = { recentEvents: events || [] };
    return new Function('caches', 'Date', 'Math', `${src}; return evalTeamStuck;`)(
        caches, Date, Math)(session, teams, NOW);
}

// ── 1. The team nobody joined ────────────────────────────────────────────

test('a rostered team that nobody joined raises a card', () => {
    // The exact state: teacher rostered four students, none got in, so
    // team-manager never set captainId / maxSize / isConfigured.
    const abandoned = {
        id: 't1', code: 'ALPHA', name: 'Alpha',
        isConfigured: false, maxSize: null,
        roster: ['a@x.gr', 'b@x.gr', 'c@x.gr', 'd@x.gr'],
        members: [],
    };
    const out = notJoined([abandoned]);
    assert.equal(out.length, 1, 'the team in the most trouble must be visible');
    assert.equal(out[0].signal, 'not-joined');
    assert.equal(out[0].priority, 'high');
    assert.equal(out[0].meta.missingSlots, 4, 'all four seats are empty');
});

test('a configured team with an empty seat still raises one (earlier behaviour intact)', () => {
    const capped = {
        id: 't2', code: 'BETA', isConfigured: true, maxSize: 3,
        roster: ['a@x.gr', 'b@x.gr', 'c@x.gr', 'd@x.gr'],
        members: [{ id: 's1' }, { id: 's2' }, { id: 's3' }],
    };
    const out = notJoined([capped]);
    assert.equal(out.length, 1, 'capacity is the roster, not the captain\'s cap');
    assert.equal(out[0].meta.missingSlots, 1);
});

test('a full team raises nothing', () => {
    const full = {
        id: 't3', code: 'GAMMA', isConfigured: true, maxSize: 4,
        roster: ['a@x.gr', 'b@x.gr', 'c@x.gr', 'd@x.gr'],
        members: [{ id: 's1' }, { id: 's2' }, { id: 's3' }, { id: 's4' }],
    };
    assert.deepEqual(notJoined([full]), []);
});

test('a team with neither roster nor configuration is still skipped', () => {
    // Nothing to report, and the old guard was right about the case — the
    // fix must not turn every placeholder team into a card.
    const placeholder = {
        id: 't4', code: 'DELTA', isConfigured: false, maxSize: null,
        roster: [], members: [],
    };
    assert.deepEqual(notJoined([placeholder]), []);
});

// ── 2. PAPER teams and AR-only telemetry ─────────────────────────────────

const arTeam = (over) => Object.assign({
    id: 'ar1', code: 'AR-1', condition: 'AR_ASYMMETRIC', maxSize: 4,
    roster: [], members: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
}, over || {});

test('a full PAPER team is not flagged stuck by AR-only telemetry', () => {
    // No events at all — exactly what a paper team produces for the stuck signal.
    for (const cond of ['PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC']) {
        const out = teamStuck([arTeam({ id: 'p1', code: 'PAPER-1', condition: cond })], []);
        assert.deepEqual(out, [], `${cond} must not be parked in the queue`);
    }
});

test('the identical AR team IS still flagged — the control', () => {
    // If the AR control passed too, the fix would be silencing the signal
    // instead of scoping it.
    const out = teamStuck([arTeam()], []);
    assert.equal(out.length, 1, 'a silent AR team after 30 min is genuinely stuck');
    assert.equal(out[0].signal, 'team-stuck');
});

test('an AR team with recent hotspot activity is still suppressed', () => {
    const out = teamStuck([arTeam()], [{
        teamId: 'ar1', eventType: 'hotspot_tap',
        timestamp: new Date(NOW - 60 * 1000).toISOString(),
    }]);
    assert.deepEqual(out, [], 'a team working right now is not stuck');
});

test('an unset condition keeps the signal, rather than silencing it', () => {
    // Failing safe: a team whose arm never got written must not vanish from
    // the queue as a side effect of the fix.
    for (const condition of [undefined, null, '']) {
        const out = teamStuck([arTeam({ condition })], []);
        assert.equal(out.length, 1, `condition=${JSON.stringify(condition)} must behave as AR`);
    }
});

test('the arm test matches the four authored cells and nothing else', () => {
    const isPaper = new Function(`${lift(AQ, 'function isPaperArmTeam(team) {')}; return isPaperArmTeam;`)();
    assert.equal(isPaper({ condition: 'PAPER_ASYMMETRIC' }), true);
    assert.equal(isPaper({ condition: 'PAPER_SYMMETRIC' }), true);
    assert.equal(isPaper({ condition: 'AR_ASYMMETRIC' }), false);
    assert.equal(isPaper({ condition: 'AR_SYMMETRIC' }), false);
    assert.equal(isPaper({}), false);
    assert.equal(isPaper(null), false);
    // Anchored at the start, so a condition that merely mentions paper later
    // is not mistaken for the paper arm.
    assert.equal(isPaper({ condition: 'AR_WITH_PAPER_HANDOUT' }), false);
});

test('only team-stuck is arm-scoped — the other signals are not AR-only', () => {
    // idle-writer keys on teamDrafts and help-requested on a help collection;
    // neither fires falsely for a paper team, it simply stays quiet. Scoping
    // them too would be silencing real signals.
    const stuck = lift(AQ, 'function evalTeamStuck(session, teams, now) {');
    assert.match(stuck, /if \(isPaperArmTeam\(team\)\) return;/);
    for (const fn of ['function evalIdleWriter(session, teams, now) {',
                      'function evalNotJoined(session, teams, now) {']) {
        assert.doesNotMatch(lift(AQ, fn), /isPaperArmTeam/,
            `${fn} does not depend on AR-only telemetry and must stay arm-blind`);
    }
});

// ── 3. The urgency filter told the teacher the opposite of the truth ─────

test('a filter that hides every card says so, instead of "all clear"', () => {
    // The empty state keyed on the FILTERED count, so a teacher who tapped
    // High and left it there — the control has no reset and persists for the
    // life of the page — was told "All teams making progress · Nothing needs
    // attention right now" while med and low cards sat behind the filter.
    const empty = lift(AQ, 'function renderEmpty(lang, live, hiddenByFilter, silence) {');
    assert.match(empty, /if \(hiddenByFilter > 0\) \{/,
        'the filtered-empty case must be distinguished from a genuinely quiet class');
    assert.match(empty, /No alerts at the selected urgency/);
    assert.match(empty, /hidden by the current filter/);
    assert.match(empty, /Καμία ειδοποίηση σε αυτό το φίλτρο/, 'EL too — Greek teachers');
    // The all-clear wording must now be unreachable while anything is hidden.
    const allClear = empty.slice(empty.indexOf('} else if (live) {'));
    assert.match(allClear, /Nothing needs attention right now/,
        'the genuine all-clear is still there, one branch further down');
});

test('the render passes the true hidden count', () => {
    assert.match(AQ, /renderEmpty\(lang, live, state\.signals\.length - count, silence\)/,
        'count is the filtered length, so the difference is what the filter hid');
});

test('Clear all clears only what the filter shows', () => {
    // Dismissals persist per teacher x session x alert across reloads, so a
    // hidden card dismissed here does not come back.
    const fn = AQ.slice(AQ.indexOf('dismissAll: function () {'));
    const body = fn.slice(0, fn.indexOf('\n        },'));
    assert.match(body, /if \(state\.filter !== 'all'\) \{/,
        'an active filter must scope the dismissal');
    assert.match(body, /if \(!spec \|\| spec\.priority !== state\.filter\) return;/,
        'cards of another priority must be skipped');
    assert.match(body, /state\.dismissed\[dismissKey\(s\.id\)\] = now;/,
        'and the visible ones must still be dismissed');
});

test('with no filter active, Clear all still clears everything', () => {
    // It must not make the unfiltered button a no-op.
    const fn = AQ.slice(AQ.indexOf('dismissAll: function () {'));
    const body = fn.slice(0, fn.indexOf('\n        },'));
    assert.match(body, /state\.signals\.forEach/, 'it still walks every signal');
    // The guard is inside the loop and only fires when a filter is set.
    const guard = body.slice(body.indexOf('state.signals.forEach'));
    assert.match(guard, /state\.filter !== 'all'/);
});
