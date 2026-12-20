/**
 * The teacher ended the lesson; the student pressed F5 and got it back.
 *
 * Measured against the emulator, one teacher and one student, the real hub and
 * the real app. The student is admitted, does the AR round trip (so the URL is
 * the sticky ?resume=ar one scene-viewer.html hands back), and the teacher
 * presses End Session:
 *
 *   after the lock:    screen=ar-screen  lockShown=true   timerRunning=false
 *   after the reload:  screen=ar-screen  lockShown=FALSE  timerRunning=TRUE
 *
 * A finished lesson, re-entered, with a brand-new full-length clock on it.
 * That is verbatim the failure _liveWindowSpent() was written to prevent —
 * "a timed research condition a participant can reset with a refresh is not a
 * condition" — reproduced on the only clock a real classroom uses.
 *
 * WHY EVERY GUARD MISSED IT. _lockOutLiveSession deletes marsvet-live-cache,
 * and that key was the sole input to three separate things:
 *   • _liveWindowSpent()                — so the spent-window gate saw nothing;
 *   • _rearmLiveFollowAfterNavigation() — so the resume boot subscribed to
 *     nothing, and no later snapshot could re-lock the device;
 *   • _cachedSharedClock()              — so _startSessionClock fell through
 *     to the per-device fallback and called SessionTimer.start().
 * _localSessionEnded() could not cover for any of it: a SHARED clock is
 * deliberately never mirrored to marsvet-local-session-window.
 *
 * The deletion itself is correct and documented — a device whose tab closed
 * before the hub locked must not be left holding a spent window that refuses
 * every later solo run. So the fix is not to keep the cache but to record the
 * one fact the deletion threw away, in a key that carries no authority to
 * admit anyone: marsvet-live-session-ended, written ONLY by a device that was
 * present and watching when the lesson ended.
 *
 * THE OTHER HALF. The "Session Complete" modal has no control a student can
 * press, and on a resume boot nothing subscribes to classSessions. A marker
 * that refuses re-entry with no listener behind it would strand a class for
 * six hours after an accidental End — the shape the fix already had to fix once.
 * So the lock now arms a follow, and the emulator says the device comes back
 * on its own:
 *
 *   after the reload:   screen=waiting-room-screen  lockShown=true   timer=false
 *   after the restart:  screen=ar-screen  inLive=true  shared=true  marker gone
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const GUARD = read('ar-app/js/ar-session-guard.js');

/** Comments quote the old behaviour; assertions must not read prose. */
const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
const CODE = code(APP);

/** A method body, anchored on its DEFINITION rather than a call site. */
const body = (src, sig) => {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, `${sig} must still be defined`);
    return src.slice(at, src.indexOf('\n    }', at));
};

// ── the marker itself ────────────────────────────────────────────────────

test('the lock records that the lesson ended, right where it drops the cache', () => {
    const b = body(CODE, '_lockOutLiveSession(lockedDoc) {');
    const drop = b.indexOf("localStorage.removeItem('marsvet-live-cache')");
    const mark = b.indexOf('this._recordLiveSessionEnded(lockedDoc)');
    assert.notEqual(drop, -1, 'the cache is still dropped — that part was right');
    assert.notEqual(mark, -1, 'and the fact it carried is now kept');
    assert.ok(mark > drop, 'the record replaces the cache, it does not race it');
});

test('the marker is a different key from the cache, on purpose', () => {
    // If the two ever became the same key the fix would reintroduce the exact
    // lockout the deletion exists to prevent.
    assert.match(APP, /const MV_LIVE_ENDED_KEY = 'marsvet-live-session-ended';/);
    assert.ok(!/MV_LIVE_ENDED_KEY = 'marsvet-live-cache'/.test(CODE));
});

test('a live lesson running NOW outranks any past ending', () => {
    const b = body(CODE, '_liveSessionEnded() {');
    assert.match(b, /if \(this\._liveCacheStillActive\(\)\) return false;/,
        'a Start or Unlock re-stamps the cache before the drop-in');
    assert.match(b, /if \(this\._isDemoMode\(\)\) return false;/,
        'demo is a throwaway, same exemption every other window guard makes');
});

test('the marker expires, so it can never follow a student into next week', () => {
    // The whole reason a separate key is safe: it speaks for one lesson and
    // then stops. MARS-VET runs weekly; a marker still speaking seven days
    // later would lock a student out of a lesson it knows nothing about.
    assert.match(APP, /const MV_LIVE_ENDED_MAX_AGE_MS = 6 \* 60 \* 60 \* 1000;/);
    const b = body(CODE, '_liveSessionEnded() {');
    assert.match(b, /\(Date\.now\(\) - at\) < MV_LIVE_ENDED_MAX_AGE_MS/);
});

test('only a device that WATCHED the lesson end ever writes one', () => {
    // The rule is what makes the marker strictly narrower than the cache it
    // replaces. The tab-closed device the deletion protects never reaches
    // _lockOutLiveSession at all, so it writes no marker and is not locked out.
    const writers = (CODE.match(/localStorage\.setItem\(MV_LIVE_ENDED_KEY/g) || []);
    assert.equal(writers.length, 1, 'exactly one writer');
    const b = body(CODE, '_recordLiveSessionEnded(lockedDoc) {');
    assert.match(b, /localStorage\.setItem\(MV_LIVE_ENDED_KEY/);
    assert.match(b, /if \(this\._isDemoMode\(\)\) return;/);
    // Rewritten on purpose (18 Dec 2026): a device on the paused screen that
    // then watches the teacher End the lesson records the ending again, so
    // the AR page reads it as an end, not a pause. It watched the lesson end
    // too, so the rule above holds.
    assert.equal((CODE.match(/this\._recordLiveSessionEnded\(/g) || []).length, 2,
        'two callers: the lockout, and a pause that ends without an Unlock');
    assert.match(CODE, /shown\.getAttribute\('data-kind'\) === 'paused' && !this\._isPausedLock\(newestOnClock\)\) \{\s*this\._recordLiveSessionEnded\(newestOnClock\);/);
});

// ── the guards it feeds ──────────────────────────────────────────────────

test('the clock refuses to restart on a lesson the teacher ended', () => {
    const b = body(CODE, '_startSessionClock() {');
    assert.match(b, /if \(this\._liveWindowSpent\(\) \|\| this\._liveSessionEnded\(\)\) \{/);
    // And it must still come BEFORE the per-device fallback that starts one.
    const gate = b.indexOf('this._liveSessionEnded()');
    const start = b.indexOf('window.SessionTimer.start()');
    assert.ok(gate !== -1 && start !== -1 && gate < start,
        'a guard after the start is not a guard');
});

test('the sticky ?resume=ar URL no longer re-opens the finished lesson', () => {
    // The two gates at the top of maybeResumeARScene belong to the SAVED
    // POINTER fallback; an explicit resume param skips them entirely, which is
    // what made that URL the door back in.
    const b = body(CODE, 'maybeResumeARScene() {');
    const refuse = b.indexOf('if (this._liveSessionEnded()) {');
    // The scene is entered once its story is on the device (_enterResumedScene
    // calls loadScenarioById), so the entry is the call to look for.
    const load = b.indexOf('this._whenScenarioHere(');
    assert.notEqual(refuse, -1, 'the resume path must check');
    assert.ok(load !== -1 && refuse < load, 'and refuse BEFORE loading the scenario');
    assert.match(b.slice(refuse, refuse + 260), /this\._showSessionEndedLock\(\);/,
        'and say so, rather than leaving the app inert');
});

test('a reload puts the lock back up even off the resume path', () => {
    const b = body(CODE, '_restoreSessionEndedLock() {');
    assert.match(b, /!this\._liveSessionEnded\(\)\) return;/);
    assert.match(b, /this\._localSessionEnded\(\)/, 'the earlier triggers still stand');
    assert.match(b, /this\._liveWindowSpent\(\)/);
});

test('the AR page has the same guard, because it had the same hole', () => {
    // scene-viewer.html loads neither app.js nor session-timer.js. Its guard
    // read the two persisted windows, and after the lock BOTH were silent —
    // the cache deleted, the shared clock never mirrored — so reopening the
    // viewer from history was a scene with nothing watching it.
    assert.match(GUARD, /'marsvet-live-session-ended'/);
    // Rewritten on purpose (18 Dec 2026): the marker of a teacher's pause
    // shows the paused wording, every other end the "Session Complete" one.
    assert.match(GUARD, /if \(liveWindowSpent\(\) \|\| localWindowSpent\(\)\) \{ showOverlay\(\); return; \}/);
    assert.match(GUARD, /if \(liveSessionEnded\(\)\) showOverlay\(liveSessionPaused\(\) \? PAUSED : STRINGS\);/);
    const at = GUARD.indexOf('function liveSessionEnded() {');
    const b = GUARD.slice(at, GUARD.indexOf('\n    }', at));
    assert.match(b, /if \(liveClockStillRunning\(\)\) return false;/,
        'a new lesson outranks it here too');
    assert.match(b, /LIVE_ENDED_MAX_AGE_MS/, 'and it expires on the same terms');
});

// ── and the ways out ─────────────────────────────────────────────────────

test('a lesson coming back retires the marker', () => {
    const b = body(CODE, '_cacheActiveSession(live) {');
    assert.match(b, /this\._clearLiveSessionEnded\(\);/,
        'a Start or an Unlock re-stamps the cache — the ending is no longer true');
});

test('revision mode retires it too', () => {
    // The fix had to clear a spent live cache here for exactly the same reason:
    // the AR guard is deliberately stricter than the shell, so a key left behind
    // locked the AR page for the whole revision phase. A class that finished
    // the course in the same school day would hit that again.
    const b = body(CODE, '_onLiveSessionSnapshot(snap) {');
    const rev = b.indexOf("sessions.some(s => s.state === 'revision')");
    assert.notEqual(rev, -1, 'the revision branch must still exist');
    assert.match(b.slice(rev, b.indexOf("this.showScreen('scenario-screen')", rev)),
        /this\._clearLiveSessionEnded\(\);/);
});

test('losing your team retires it', () => {
    assert.match(CODE, /removeItem\('marsvet-live-cache'\); \} catch \(e\) \{\}\n\s*this\._clearLiveSessionEnded\(\);/,
        'dropped alongside the cache, for the same reason');
});

test('a locked device keeps listening, so an Unlock still reaches it', () => {
    // The lock modal has no control the student can press, and a resume boot
    // subscribes to nothing. Without the listener a mis-pressed End would
    // strand the class for six hours behind an overlay they cannot dismiss.
    const b = body(CODE, '_followClassAfterLockout() {');
    assert.match(b, /this\._subscribeLiveSession\(classId, db\)/);
    assert.match(b, /if \(this\._liveSessionUnsub\) return;/, 'never a second listener');
    // Seeds nothing: _inLiveScenario stays false, so a lesson that comes back
    // arrives through the ADMISSION branch — which is what re-entry after a
    // lockout is.
    assert.ok(!/_inLiveScenario = true/.test(b),
        'this is not _rearmLiveFollowAfterNavigation; it must not claim to be in the run');
});

test('the in-flight guard is set only once the subscribe is certain', () => {
    // _subscribeLiveSession assigns _liveSessionUnsub after an await, so the
    // unsub check cannot see a call still in flight and a boot can reach here
    // twice. Arming the flag on a call that then bails (Firebase not up yet at
    // init) would disarm the later one that would have worked.
    const b = body(CODE, '_followClassAfterLockout() {');
    const flag = b.indexOf('this._lockoutFollowArmed = true;');
    const sub = b.indexOf('this._subscribeLiveSession(');
    assert.notEqual(flag, -1);
    assert.ok(flag < sub, 'set before the call it guards');
    for (const bail of ['const db = this._getDb();', 'if (!classId']) {
        assert.ok(b.indexOf(bail) !== -1 && b.indexOf(bail) < flag,
            `every bail-out must come before the flag: ${bail}`);
    }
});

test('both boot paths that raise the lock arm the follow', () => {
    for (const sig of ['_restoreSessionEndedLock() {', 'maybeResumeARScene() {']) {
        assert.match(body(CODE, sig), /this\._followClassAfterLockout\(\);/,
            `${sig} raises the lock on a boot, so it must leave a way back`);
    }
});
