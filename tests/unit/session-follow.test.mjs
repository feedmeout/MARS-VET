/**
 * After the first AR round-trip the student device went deaf and its
 * clock went back to full.
 *
 * Both defects come from the same fact: the AR round-trip is a real page
 * NAVIGATION (index.html -> scene-viewer.html -> index.html?resume=ar), so
 * app.js reboots down a path that never touches enterAfterTeamSetup.
 *
 * 1.  A RELOAD AFTER THE CLASS CLOCK EXPIRED HANDED OUT A FRESH 45:00.
 *     _cachedSharedClock() deliberately returns null once the window is spent,
 *     and the per-device gate below it (_localSessionEnded) is deliberately
 *     never written for a shared clock — so the fallback ran
 *     SessionTimer.start() against the 45-minute default. The Recorder whose
 *     time ran out mid-report presses F5 on the resume=ar URL and gets the
 *     form back, their text in it, and a full clock. The overlay does not
 *     return, because _restoreSessionEndedLock tested only the per-device
 *     window. Verbatim the failure the per-device gate's own comment names:
 *     "a timed research condition a participant can reset with a refresh is
 *     not a condition" — reproduced for the only clock a classroom uses.
 *
 * 2.  THE DEVICE STOPPED FOLLOWING classSessions ENTIRELY.
 *     There is exactly one subscription in the student shell and it is reached
 *     only from enterAfterTeamSetup. Since "View in AR -> Begin inspection
 *     report" is the core per-location loop, the device spends most of the
 *     lesson with no listener: a teacher's Lock or End never arrives, the
 *     countdown keeps running to the original deadline, and the report form
 *     stays editable and autosaving until the student hits "Session Ended" at
 *     submit. Across lessons it is worse — linkFromLiveSession never re-points
 *     the attribution record, so the NEXT lesson's events are stamped with the
 *     previous session's classSessionId and teacher uid.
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
const APP = read('ar-app/app.js');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Lift a class method and run the SHIPPED body against a stub `this`. */
function liftMethod(source, name) {
    const at = source.indexOf('\n    ' + name + '(');
    assert.ok(at > 0, name + ' not found');
    const open = source.indexOf('{', at);
    let depth = 0, end = -1;
    for (let i = open; i < source.length; i++) {
        if (source[i] === '{') depth++;
        else if (source[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    assert.ok(end > 0, name + ' braces unbalanced');
    return new Function(
        source.slice(source.indexOf('(', at) + 1, source.indexOf(')', at)),
        source.slice(open + 1, end)
    );
}

/** Run _liveWindowSpent with a given cache record and stub state. */
function spent(cache, { demo = false, active = false } = {}) {
    const fn = liftMethod(APP, '_liveWindowSpent');
    const savedLS = globalThis.localStorage;
    globalThis.localStorage = {
        getItem: (k) => (k === 'marsvet-live-cache' && cache !== undefined)
            ? JSON.stringify(cache) : null,
    };
    try {
        return fn.call({ _isDemoMode: () => demo, _isSessionActive: () => active });
    } finally {
        if (savedLS === undefined) delete globalThis.localStorage; else globalThis.localStorage = savedLS;
    }
}

const NOW = Date.now();

// ---------------------------------------------------------------------------
// The spent live window.
// ---------------------------------------------------------------------------

test('a class window that has run out reads as spent', () => {
    assert.equal(spent({ endMs: NOW - 60_000 }), true);
});

test('a window still open does not', () => {
    assert.equal(spent({ endMs: NOW + 10 * 60_000 }), false);
});

test('no cache, or a malformed one, is not "spent"', () => {
    // Absence must not lock anyone out — the gate is for a window we KNOW ran
    // out, not for one we cannot see.
    assert.equal(spent(undefined), false);
    assert.equal(spent(null), false);
    assert.equal(spent({}), false);
    assert.equal(spent({ endMs: 0 }), false);
    assert.equal(spent({ endMs: 'soon' }), false);
});

test('a RUNNING per-device clock wins over a stale cache', () => {
    // marsvet-live-cache is deleted only by the lock-out and the
    // membership-loss handler, so a device whose tab closed before the hub
    // locked keeps a spent cache indefinitely. Without the running-clock escape a later
    // solo or offline run would be locked out with no way back.
    assert.equal(spent({ endMs: NOW - 60_000 }, { active: true }), false);
});

test('demo keeps its exemption', () => {
    // Same carve-out _localSessionEnded makes: a throwaway in-browser stand-in
    // with no research data to protect, and an examiner must be able to demo
    // again after letting the clock run out.
    assert.equal(spent({ endMs: NOW - 60_000 }, { demo: true }), false);
});

test('the clock path locks instead of starting a fresh one', () => {
    const body = code(APP);
    const at = body.indexOf('_startSessionClock() {');
    assert.ok(at > 0);
    const fn = body.slice(at, body.indexOf('_recordLocalSessionWindow();', at));
    // A later fix joined a second condition to the gate — a lesson the TEACHER
    // ended, which leaves no cache for _liveWindowSpent to read. The
    // guarantee under test is unchanged: whichever of the two is true, the
    // lock goes up instead of a clock starting.
    assert.match(fn, /if \(this\._liveWindowSpent\(\) \|\| this\._liveSessionEnded\(\)\) \{\s*this\._showSessionEndedLock\(\);\s*return;\s*\}/);
    // Before the per-device gate and before the fallback start(), or it does
    // nothing.
    const gate = fn.indexOf('_liveWindowSpent()');
    assert.ok(gate > 0);
    assert.ok(fn.indexOf('SessionTimer.start()') > gate, 'the fallback is downstream of the gate');
});

test('a live teacher clock still supersedes the lock', () => {
    // The researcher-controlled way out: a new Start re-stamps the cache and
    // the live branch returns before the new gate is reached.
    const body = code(APP);
    const at = body.indexOf('_startSessionClock() {');
    const fn = body.slice(at, at + 1800);
    assert.ok(fn.indexOf('startShared(live.liveStartTimeMs, live.durationMs)')
        < fn.indexOf('_liveWindowSpent()'), 'the live branch comes first');
});

test('the lock is repainted at boot for the live window too', () => {
    const body = code(APP);
    const at = body.indexOf('_restoreSessionEndedLock() {');
    assert.ok(at > 0);
    // Sliced to the end of the method, not a fixed byte count: the fix added a
    // third trigger and a line after the lock, and a fixed window would have
    // reported the guard missing rather than moved.
    assert.match(body.slice(at, body.indexOf('\n    }', at)),
        /if \(!this\._localSessionEnded\(\) && !this\._liveWindowSpent\(\)\s*&& !this\._liveSessionEnded\(\)\) return;/);
});

// ---------------------------------------------------------------------------
// The missing listener.
// ---------------------------------------------------------------------------

test('the AR-return boot re-arms the classSessions follow', () => {
    const body = code(APP);
    assert.match(body, /_rearmLiveFollowAfterNavigation\(\) \{/);
    // Called on the resume path, right after the scenario loads.
    const at = body.indexOf('this.loadScenarioById(p.scenarioId, p.locationIndex || 0);');
    assert.ok(at > 0);
    assert.match(body.slice(at, at + 400), /this\._rearmLiveFollowAfterNavigation\(\);/);
});

test('it re-arms the FOLLOW, not the admission', () => {
    // The student is already admitted. Marking the device as in-run is what
    // routes the next snapshot to the lock-out path (which carries an earlier fix's
    // deadline capture) instead of re-running the drop-in.
    const body = code(APP);
    const at = body.indexOf('_rearmLiveFollowAfterNavigation() {');
    const fn = body.slice(at, body.indexOf('_wasClassCachedActive(classId)', at));
    assert.match(fn, /this\._inLiveScenario = true;/);
    assert.match(fn, /this\._subscribeLiveSession\(classId, db\);/);
    assert.ok(!/enterAfterTeamSetup/.test(fn), 'the admission path is not re-entered');
});

test('it seeds a sessionId, or does nothing', () => {
    // The re-drop guard compares sessionIds. A seed without one reads as "a
    // different session", re-runs _dropIntoLiveScenario, and tears the student
    // off the writing form the resume had just opened — discarding its text.
    // _cachedSharedClock() cannot be the source: it returns only the two clock
    // numbers.
    const body = code(APP);
    const at = body.indexOf('_rearmLiveFollowAfterNavigation() {');
    const fn = body.slice(at, body.indexOf('_wasClassCachedActive(classId)', at));
    assert.match(fn, /if \(!c\.sessionId\) return;/);
    assert.match(fn, /sessionId: c\.sessionId \|\| null,/);
    assert.ok(!/_cachedSharedClock/.test(fn), 'seeded from the raw cache record');
});

test('it does not stack a second listener', () => {
    const body = code(APP);
    const at = body.indexOf('_rearmLiveFollowAfterNavigation() {');
    const fn = body.slice(at, body.indexOf('_wasClassCachedActive(classId)', at));
    assert.match(fn, /if \(this\._liveSessionUnsub\) return;/);
});

test('it only re-arms while a lesson is actually open', () => {
    const body = code(APP);
    const at = body.indexOf('_rearmLiveFollowAfterNavigation() {');
    const fn = body.slice(at, body.indexOf('_wasClassCachedActive(classId)', at));
    assert.match(fn, /if \(!c \|\| !\(Number\(c\.endMs\) > Date\.now\(\)\)\) return;/);
    assert.match(fn, /if \(this\._isDemoMode\(\)\) return;/);
});

test('the cache it reads really does carry a sessionId', () => {
    // Pin the producer, not just the consumer — if _cacheActiveSession stops
    // writing sessionId, the re-arm silently turns itself off.
    const body = code(APP);
    const at = body.indexOf('_cacheActiveSession(live) {');
    assert.ok(at > 0);
    const fn = body.slice(at, at + 900);
    assert.match(fn, /sessionId: live\.sessionId \|\| null,/);
    assert.match(fn, /endMs: live\.liveStartTimeMs \+ live\.durationMs/);
});

test('the subscription is still the single one it re-arms', () => {
    // If a second subscription appears, the fix and the guard above need
    // revisiting together.
    const body = code(APP);
    assert.equal((body.match(/collection\('classSessions'\)[\s\S]{0,300}?onSnapshot/g) || []).length, 1);
});
