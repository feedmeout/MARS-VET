/**
 * The NEWEST class session is the truth of the class, whatever its state.
 *
 * _onLiveSessionSnapshot used to filter to state==='active' BEFORE picking the
 * newest doc. When the teacher locked or ended their (newest) session it
 * dropped out of the candidate set, and an older forgotten ACTIVE doc — an
 * orphan a failed Start-time sweep left behind — won instead: SessionLock
 * re-adopted it, isLocked recomputed false, and the whole class kept
 * submitting while the hub showed LOCKED. The selection now picks the newest
 * run still on its clock and THEN honours its state.
 *
 * The companion teacher-side hardening lives in hub.html: the prior-session
 * sweep also matches by className (classroom pseudo-ids are device-local, so
 * the same class resolves to different C##s across browsers and the id-only
 * sweep missed orphans).
 *
 * Also pinned here: the mid-lesson membership watch (_initConditionWatch is
 * the only post-join team-doc listener) — a deleted team, a roster removal,
 * or the permission-denied that removal causes must all reach
 * _onTeamMembershipLost instead of being swallowed.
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
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// The selection rule, exercised as real code.
// ---------------------------------------------------------------------------

/** Lift the newest-wins selection and run it against a session list.
 *  The CANDIDATE filter carries the same cross-device grace
 *  session-join.js uses: timeLeft crosses the teacher's epoch and the
 *  student's clock, and a device skewed ahead by more than the duration used
 *  to compute its own live lesson as already over and wait out the period.
 *
 *  The grace keeps such a device in the CANDIDATE set, but admission is
 *  now separately gated on the session actually being on its clock. Nothing
 *  locks a session server-side (the auto-lock is a setTimeout in an open
 *  teacher tab), so an 'active' doc two hours past its end was admitting
 *  students after the bell — and the timer read the genuine expiry as skew and
 *  handed them a fresh full-length countdown, logging post-lesson work against
 *  the finished lesson. See the deliberate trade pinned below. */
const STALE_SESSION_GRACE_MS = 2 * 60 * 60 * 1000;
const ON_CLOCK_TOLERANCE_MS = 60 * 1000;
function pickLive(sessions, nowMs) {
    const timeLeft = (s) => (s && s.liveStartTimeMs && s.durationMs)
        ? (s.liveStartTimeMs + s.durationMs) - nowMs : 0;
    const newestOnClock = sessions
        .filter(s => timeLeft(s) > -STALE_SESSION_GRACE_MS)
        .sort((a, b) => (b.liveStartTimeMs || 0) - (a.liveStartTimeMs || 0))[0] || null;
    const pastItsClock = !!newestOnClock && timeLeft(newestOnClock) < -ON_CLOCK_TOLERANCE_MS;
    return (newestOnClock && newestOnClock.state === 'active' && !pastItsClock)
        ? newestOnClock : null;
}

const now = 1_000_000_000;
const mk = (state, startedAgoMs, id) => ({
    sessionId: id, state,
    liveStartTimeMs: now - startedAgoMs,
    durationMs: 45 * 60 * 1000,
});

test('a LOCKED newest session shadows an older active orphan', () => {
    // The finding: lock must not hand the class to the orphan.
    const picked = pickLive([mk('active', 20 * 60 * 1000, 'orphan'), mk('locked', 5 * 60 * 1000, 'B')], now);
    assert.equal(picked, null, 'nobody is admitted while the newest run is locked');
});

test('an ENDED newest session shadows the orphan the same way', () => {
    const picked = pickLive([mk('active', 20 * 60 * 1000, 'orphan'), mk('ended', 5 * 60 * 1000, 'B')], now);
    assert.equal(picked, null);
});

test('the normal case still admits — newest active wins', () => {
    const picked = pickLive([mk('ended', 20 * 60 * 1000, 'old'), mk('active', 5 * 60 * 1000, 'B')], now);
    assert.equal(picked && picked.sessionId, 'B');
});

test('a spent clock still excludes a session entirely', () => {
    // An ended doc whose window elapsed BEYOND the grace must not shadow a
    // NEW run (within the grace the newest-wins sort already prefers B).
    const spent = { sessionId: 'spent', state: 'ended', liveStartTimeMs: now - 4 * 60 * 60 * 1000, durationMs: 45 * 60 * 1000 };
    const picked = pickLive([spent, mk('active', 5 * 60 * 1000, 'B')], now);
    assert.equal(picked && picked.sessionId, 'B');
});

test('ordinary drift still admits the live lesson', () => {
    // The case that matters in practice: a device seconds-to-tens-of-seconds
    // off must not be refused its own lesson. Inside the tolerance, admitted.
    const skewedNow = now + 30 * 1000;   // device 30s ahead
    const picked = pickLive([mk('active', 5 * 60 * 1000, 'B')], skewedNow);
    assert.equal(picked && picked.sessionId, 'B',
        'a slightly skewed device must not be refused its own live lesson');
});

test('a device fast by MORE than the remaining time is refused — deliberately', () => {
    // The trade, stated so nobody reverses it by accident. A device 60 minutes
    // fast reads a 5-minute-old 45-minute lesson as 20 minutes finished, and
    // there is no way to tell that apart from a lesson that really finished 20
    // minutes ago — which is the case that was silently contaminating the
    // dataset. We take the visible, in-room failure (the teacher is present,
    // the session can be restarted, the clock can be fixed) over the invisible,
    // unrecoverable one. app.js routes the refusal to the bilingual 'ended'
    // waiting room, not the spinner, so it is diagnosable rather than a hang.
    const skewedNow = now + 60 * 60 * 1000;
    assert.equal(pickLive([mk('active', 5 * 60 * 1000, 'B')], skewedNow), null);
});

test('an active doc past its own clock never admits', () => {
    // The finding. Nothing flips the doc to 'locked' unless a teacher tab is
    // open, so on a HEALTHY device it kept reading as live for two more hours.
    const overBy15 = pickLive([mk('active', 60 * 60 * 1000, 'stale')], now);
    assert.equal(overBy15, null, 'a lesson that ended 15 minutes ago is not live');
});

test('hours-stale active orphans stay excluded even with the grace', () => {
    const picked = pickLive([mk('active', 5 * 60 * 60 * 1000, 'orphan')], now);
    assert.equal(picked, null, 'a session over by ANY clock never admits');
});

test('the app source carries this exact selection', () => {
    const body = code(APP);
    assert.match(body, /const newestOnClock = sessions\s*\n\s*\.filter\(s => timeLeft\(s\) > -STALE_SESSION_GRACE_MS\)/);
    // The fix added the on-clock gate to the admission (not to the candidate
    // filter above, which must keep the grace — see pickLive).
    assert.match(body, /const liveNow = \(newestOnClock && newestOnClock\.state === 'active' && !pastItsClock\)/);
    assert.match(body, /const pastItsClock = !!newestOnClock && timeLeft\(newestOnClock\) < -ON_CLOCK_TOLERANCE_MS;/);
    assert.ok(!/\.filter\(s => s\.state === 'active' && timeLeft\(s\) > 0\)/.test(body),
        'the state-first filter that fell back to orphans must be gone');
});

test('the hub sweep also matches priors by className', () => {
    const body = code(HUB);
    const at = body.indexOf("endedReason: 'superseded'");
    assert.notEqual(at, -1);
    const region = body.slice(Math.max(0, at - 1200), at);
    assert.match(region, /\(prior != null && classId != null && prior === classId\)\s*\n\s*\|\| \(!!priorName && priorName === className\)/,
        'a device-local C## drift must not hide a same-class orphan from the sweep');
});

// ---------------------------------------------------------------------------
// Membership honesty — the only post-join team-doc listener must notice.
// ---------------------------------------------------------------------------

test('the team-doc watch routes deletion, removal and denial to the loss handler', () => {
    const body = code(APP);
    const at = body.indexOf('_initConditionWatch() {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, at + 3200);
    assert.match(fn, /doc\.exists === false[\s\S]{0,120}_onTeamMembershipLost\('team-deleted'\)/);
    assert.match(fn, /_membershipGone\(data\)[\s\S]{0,120}_onTeamMembershipLost\('removed-from-team'\)/);
    assert.match(fn, /err\.code === 'permission-denied'[\s\S]{0,120}_onTeamMembershipLost\('read-denied'\)/,
        'rules cancel the stream on denial — swallowing it was the phantom-team bug');
});

test('_membershipGone is conservative — a doc without lists proves nothing', () => {
    const at = APP.indexOf('_membershipGone(team) {');
    assert.notEqual(at, -1);
    const fn = APP.slice(at, at + 1200);
    assert.match(fn, /if \(!email\) return false;/);
    assert.match(fn, /if \(!roster && !members\) return false;/);
    assert.match(fn, /return !onRoster && !onMembers;/,
        'only both lists excluding the student reads as removal');
});

test('the loss handler clears the team, says so, and re-arms placement', () => {
    const at = APP.indexOf('_onTeamMembershipLost(reason) {');
    assert.notEqual(at, -1);
    const fn = APP.slice(at, at + 3600);
    assert.match(fn, /if \(!this\.teamId\) return;/, 'idempotent');
    assert.match(fn, /this\.teamId = null;/);
    assert.match(fn, /team\.membershipLost/);
    assert.match(fn, /_armRosterWatch\(em\)/, 'a reassignment must auto-place again');
    assert.match(fn, /teardownPendingListener/, 'team-scoped listeners must not outlive the team');
});

test('a restored session arms the watch once auth resolves', () => {
    // init() arms before auth rehydrates and bails on the no-email guard, so
    // the kept-alive auth listener is the moment a RESTORED session can bind.
    const body = code(APP);
    const at = body.indexOf('this._rosterAuthUnsub = firebase.auth().onAuthStateChanged');
    assert.notEqual(at, -1);
    const fn = body.slice(at, at + 900);
    assert.match(fn, /if \(this\.teamId\) \{[\s\S]{0,200}_initConditionWatch\(\);[\s\S]{0,60}return;/);
});

test('the membership-loss copy is bilingual', () => {
    const I18N = readFileSync(resolve(repo, 'ar-app/js/login-i18n.js'), 'utf8');
    for (const key of ['team.membershipLost', 'team.membershipLostTitle',
                       'writing.undoReopenedScenario', 'writing.undoReopenedTitle']) {
        const at = I18N.indexOf(`'${key}'`);
        assert.notEqual(at, -1, key + ' must exist');
        const row = I18N.slice(at, I18N.indexOf('},', at));
        assert.match(row, /el: '/, key + ' must carry Greek');
    }
});
