/**
 * The hub's cross-tab adopt path was the third one to leave the clock
 * stopped, and it could lock the wrong session.
 *
 * loadActiveSession's Firestore recovery branch adopted a
 * session with a bare mcUpdateSessionUI() — Duration and "Auto-lock in N
 * min" frozen at adopt time, no auto-lock ever; the fix moved the arming into
 * one shared helper, _armAdoptedSessionClock, used by both of its branches.
 * The hub has a third adopt path: adoptLocalSessionRecord, run on the
 * cross-tab 'storage' event when a dashboard tab (or a second hub tab) in
 * the same browser writes 'marsvet-active-session'. It rebound the doc
 * listener and repainted, and nothing else — the same defect, on the path
 * whose whole purpose is following a session started elsewhere. Its own
 * comment says it "mirrors dashboard.js _adoptLocalSessionRecord", and the
 * dashboard's version re-arms its auto-lock on every adoption.
 *
 * Worse, when the adopting tab already held an ACTIVE session with its auto-lock
 * armed and the other tab started a NEW one: the storage event arrives
 * before the old session's ENDED echo, the rebind drops the old doc
 * listener (the only thing that would have cleared the timer), and the
 * stale timer later fires lockClassSession({silent:true}) against
 * currentSession — the NEW session — at the OLD session's deadline.
 *
 * OBSERVED by lifting adoptLocalSessionRecord against fakes: prior
 * session_1 with sessionAutoLockTimer 'OLD_TIMER_1', storage holding an
 * active session_2 — after the call currentSession is session_2,
 * sessionAutoLockTimer is still 'OLD_TIMER_1', clearTimeout was never
 * called, and neither _armAdoptedSessionClock nor the tick was started.
 *
 * FIXED: a changed identity clears the previous timer before the rebind,
 * and every non-null adoption goes through _armAdoptedSessionClock — the
 * same helper as the other two paths, because the duplicate is what
 * drifted last time. The null path (session ended elsewhere) is unchanged.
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
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

/** A function body, brace-matched from its signature (no regex literals inside). */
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

/**
 * Runs the real adoptLocalSessionRecord with the module-level state it
 * closes over supplied as locals, and reports what it touched.
 */
function adopt({ prior, timer, stored }) {
    const calls = [];
    const fn = body(HUB, 'function adoptLocalSessionRecord() {');
    // eslint-disable-next-line no-new-func
    const run = new Function('localStorage', 'SESSION_STATES', 'prior', 'timer',
        'clearTimeout', 'watchClassSessionDoc', 'mcUpdateSessionUI', '_armAdoptedSessionClock',
        `let currentSession = prior, sessionAutoLockTimer = timer, sessionDocUnsub = null;
         (function adoptLocalSessionRecord() ${fn})();
         return { currentSession, sessionAutoLockTimer };`);
    const out = run(
        { getItem: () => (stored ? JSON.stringify(stored) : null) },
        { ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' },
        prior, timer,
        (t) => calls.push('clearTimeout:' + t),
        () => calls.push('watch'),
        () => calls.push('ui'),
        () => calls.push('arm'));
    return { ...out, calls };
}

const active = (id) => ({ sessionId: id, state: 'active', className: 'A1',
    startTime: new Date().toISOString(), autoLockAfterMinutes: 45 });

test('adopting a session started in another tab arms the clock', () => {
    const r = adopt({ prior: null, timer: null, stored: active('session_2') });
    assert.equal(r.currentSession.sessionId, 'session_2');
    assert.ok(r.calls.includes('arm'), 'the tick and the auto-lock: ' + r.calls.join(','));
    assert.ok(r.calls.includes('watch'), 'and the doc listener is still rebound');
});

test('a new identity drops the previous session\'s timer first', () => {
    const r = adopt({ prior: active('session_1'), timer: 'OLD_TIMER_1', stored: active('session_2') });
    assert.ok(r.calls.includes('clearTimeout:OLD_TIMER_1'),
        'the old timer would lock the new session at the old deadline: ' + r.calls.join(','));
    assert.ok(r.calls.indexOf('clearTimeout:OLD_TIMER_1') < r.calls.indexOf('watch'),
        'cleared before the rebind, which is what stops the ENDED echo clearing it');
    assert.ok(r.calls.includes('arm'));
});

test('the same session updated elsewhere re-arms, and does not rebind', () => {
    const r = adopt({ prior: active('session_1'), timer: 'T1', stored: active('session_1') });
    assert.ok(!r.calls.includes('watch'), 'identity unchanged — no rebind');
    assert.ok(r.calls.includes('arm'), 'the helper is idempotent, so re-arming is safe');
});

test('a session ended elsewhere still clears and does not arm', () => {
    const r = adopt({ prior: active('session_1'), timer: 'T1', stored: { ...active('session_1'), state: 'ended' } });
    assert.equal(r.currentSession, null);
    assert.equal(r.sessionAutoLockTimer, null);
    assert.ok(!r.calls.includes('arm'), 'nothing to arm for');
    assert.ok(r.calls.includes('ui'));
});

test('it is the same helper the other two adopt paths use', () => {
    // One shared helper — the rule. A private copy would drift again.
    const fn = body(HUB, 'function adoptLocalSessionRecord() {');
    assert.equal((fn.match(/_armAdoptedSessionClock\(\)/g) || []).length, 1);
    assert.ok(!/setInterval\(|startSessionUpdateInterval\(/.test(fn), 'no inline arming');
    const load = body(HUB, 'async function loadActiveSession() {');
    assert.equal((load.match(/_armAdoptedSessionClock\(\)/g) || []).length, 2, 'the adoption pair is intact');
});
