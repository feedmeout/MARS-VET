/**
 * Two things the teacher's live view read from a snapshot that had
 * stopped updating.
 *
 * ── The attention rail's "who has joined" ───────────────────────────────────
 *
 * Students join a team by writing members[] straight to the cloud team doc
 * from their own phone. The hub has no 'teams' onSnapshot, and every
 * refreshClassTeamsFromCloud call site is user-initiated — the once-per-class
 * latch in mcRenderTeamsSubtab, the roster panel's Refresh button, the
 * condition path, and the delete flows. So the members[] the rail reads was
 * frozen at whatever it was the last time the teacher opened Teams for that
 * class, which is normally before the lesson began.
 *
 * The error is directional and both directions mislead:
 *
 *   cached members: []      every ROSTERED team raises a false HIGH "not
 *   (a team's first        joined" 8 minutes in and keeps it all lesson, while
 *    lesson, and the       evalTeamStuck's own guard silences the MED "stuck"
 *    roster-as-they-       card for every team in the class — a healthy team
 *    log-in workflow)      flagged and a stuck one hidden, in one pass
 *
 *   cached with LAST       "stuck" works again, but "not joined" goes quiet
 *   lesson's members       even for a student who really never arrived
 *   (nothing clears
 *    them; no leaveTeam)
 *
 * MEASURED in a browser against the emulator, one team cached with members: []
 * under a session started 10 minutes ago, then three students written into the
 * cloud doc with the teacher touching nothing:
 *
 *                          before            after
 *   members the rail sees  0                 3
 *   signals raised         []                ['team-stuck']
 *
 * ── The session clock on a second device ────────────────────────────────────
 *
 * loadActiveSession has two adopt paths. The localStorage one armed the
 * auto-lock and the 30s tick; the Firestore recovery branch — the one whose
 * entire purpose is picking a live session up on ANOTHER device — did only
 * mcUpdateSessionUI(). So that teacher's Duration and "Auto-lock in N min"
 * froze at adopt time, and the tab never auto-locked: the doc stayed active
 * with endTime null and the panel kept raising progress cards for a lesson
 * that had ended.
 *
 * MEASURED, profile B recovering profile A's live session:
 *
 *                                 before   after
 *   30s tick armed                no       yes
 *   auto-lock armed               no       yes
 *   a session past its window     active   locked
 *
 * Nothing student-facing was wrong — students self-expire off liveStartTimeMs
 * and the join path refuses a session past its clock whatever the doc says —
 * but the teacher was reading a stopped clock. The arming is now one shared
 * helper, because the duplicate is what drifted.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const HUB = read('ar-app/hub.html');
const AQ = read('ar-app/teacher-dashboard/attention-queue.js');

/** A function body, brace-matched from its signature. */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

// ── the rail re-reads the roster while a lesson runs ────────────────────────

test('the rail re-hydrates the class teams on its poll', () => {
    const fn = body(AQ, 'function refresh() {');
    const iHydrate = fn.indexOf('hydrateTeamsIfStale()');
    const iCompute = fn.indexOf('computeSignals()');
    assert.notEqual(iHydrate, -1, 'the roster is frozen at page-load again');
    assert.ok(iHydrate < iCompute, 'ask for fresh data before evaluating on it');
});

test('only while a lesson is actually live', () => {
    const fn = body(AQ, 'function hydrateTeamsIfStale() {');
    assert.match(fn, /if \(!session\) return;/);
    assert.match(fn, /if \(!classId\) return;/,
        'a null classId would query every class in the deployment');
    // FOLLOW-UP — `state !== 'ended'` was not enough. A teacher who closes
    // the tab without pressing End leaves the record reading 'active'
    // overnight — the very case the session-clock hunk of the header documents
    // — and that passes a bare state check, so the rail queried every team doc
    // in the class once a minute for as long as the tab stayed open, and
    // repainted a rail computeSignals had already emptied. isSessionCurrent is
    // the module's own staleness gate and what the alerts themselves obey.
    assert.match(fn, /isSessionCurrent\(session, latestStudentSignalMs\(session, teams\), Date\.now\(\)\)/,
        'the hydration must obey the same staleness gate as the signals');
    assert.ok(!/session\.state === 'ended'/.test(fn),
        'the weaker state check is back — a stale tab polls all night again');
});

test('and the two gates cannot drift apart', () => {
    // The point of reusing isSessionCurrent rather than restating it: if the
    // rail ever decides a session is over, the query stops with it.
    const compute = body(AQ, 'function computeSignals() {');
    assert.match(compute, /isSessionCurrent\(/,
        'computeSignals no longer uses it — re-point the hydration at whatever replaced it');
});

test('throttled, and never two in flight', () => {
    const fn = body(AQ, 'function hydrateTeamsIfStale() {');
    assert.match(fn, /if \(state\.teamHydrateInFlight\) return;/);
    assert.match(fn, /\(now - state\.lastTeamHydrateAt\) < TEAM_HYDRATE_MS/);
    // A minute has to stay well inside the join grace, or the fix does not
    // reach the card it exists for.
    const hyd = AQ.match(/var TEAM_HYDRATE_MS = (\d+) \* 1000;/);
    const grace = AQ.match(/SESSION_START_GRACE_MIN = (\d+)/);
    assert.ok(hyd && grace, 'the two constants must both be findable');
    assert.ok(Number(hyd[1]) * 1000 < Number(grace[1]) * 60 * 1000,
        'the refresh interval must be shorter than the grace it feeds');
});

test('it repaints when the data lands, and survives being offline', () => {
    const fn = body(AQ, 'function hydrateTeamsIfStale() {');
    assert.match(fn, /\.then\(function \(\) \{[\s\S]*?computeSignals\(\);[\s\S]*?render\(\);/,
        'the tick that asked is already over — the repaint is the point');
    assert.match(fn, /if \(!state\.mountEl\) return;/,
        'the rail may have been unmounted while the query was in flight');
    assert.match(fn, /\.catch\(function \(\) \{[\s\S]*?teamHydrateInFlight = false;/,
        'a failed query must release the latch, not wedge it');
});

test('the guard order cannot fire a query it then throws away', () => {
    // The in-flight check has to come before the stamp, or a slow query
    // starts a second one on the next tick and both write the cache.
    const fn = body(AQ, 'function hydrateTeamsIfStale() {');
    assert.ok(fn.indexOf('state.teamHydrateInFlight) return') < fn.indexOf('state.lastTeamHydrateAt = now'));
});

// ── the second device gets a running clock ──────────────────────────────────

test('both adopt paths arm the clock through the same helper', () => {
    // The bug was a duplicate that drifted; a second copy would drift again.
    const fn = body(HUB, 'async function loadActiveSession() {');
    assert.equal((fn.match(/_armAdoptedSessionClock\(\)/g) || []).length, 2,
        'the localStorage branch and the Firestore recovery branch, both');
    assert.ok(!/startSessionUpdateInterval\(\);\s*\n\s*\} else \{/.test(fn),
        'the inline arming is back in one branch only');
});

test('the helper arms the tick, the auto-lock, and locks an expired one', () => {
    const fn = body(HUB, 'function _armAdoptedSessionClock() {');
    assert.match(fn, /startSessionUpdateInterval\(\);/, 'the 30s readout tick');
    assert.match(fn, /sessionAutoLockTimer = setTimeout\(/, 'the auto-lock');
    // FOLLOW-UP — the regex used to be a lazy `lockClassSession[\s\S]*?\}\s*\}`,
    // which the call inside the setTimeout satisfies on its own: deleting the
    // whole expired-lock branch left it matching. That branch is the one
    // unprompted Firestore write in the change pinned here, so it was the
    // last thing that should have been covered by an assertion that cannot
    // fail. Anchor on the ELSE arm itself, and count the calls.
    const iElse = fn.indexOf('} else {');
    assert.notEqual(iElse, -1, 'the expired-lock branch is gone');
    const elseArm = fn.slice(iElse, fn.indexOf('\n            }', iElse));
    assert.match(elseArm, /lockClassSession\(\{ silent: true \}\);/,
        'a session already past its window must lock, not sit active');
    assert.equal((fn.match(/lockClassSession\(\{ silent: true \}\)/g) || []).length, 2,
        'one lock on the timer, one for a window that has already run out');
    assert.match(fn, /if \(sessionAutoLockTimer\) \{ clearTimeout\(sessionAutoLockTimer\); sessionAutoLockTimer = null; \}/,
        'idempotent — loadActiveSession runs twice and an orphan timer would fire');
});

test('it refuses to arm a session that is not there', () => {
    const fn = body(HUB, 'function _armAdoptedSessionClock() {');
    assert.match(fn, /if \(!currentSession\) return;/);
});

test('the Firestore branch no longer just repaints', () => {
    const fn = body(HUB, 'async function loadActiveSession() {');
    const at = fn.indexOf('const fbSession =');
    assert.notEqual(at, -1, 'the recovery branch moved — re-point this test');
    const branch = fn.slice(at, fn.indexOf('} catch (error) {', at));
    assert.match(branch, /_armAdoptedSessionClock\(\);/);
    assert.ok(!/localStorage\.setItem\('marsvet-active-session', JSON\.stringify\(currentSession\)\);\s*\n\s*mcUpdateSessionUI\(\);/.test(branch),
        'the bare repaint is back — the recovering device gets a stopped clock');
});
