/**
 * The hub's three session-adopt paths all arm the auto-lock clock, and none
 * leaves a stale timer behind.
 *
 * loadActiveSession's Firestore recovery branch and its sibling both go
 * through one shared helper, _armAdoptedSessionClock, so Duration and
 * "Auto-lock in N min" keep running. The third path, adoptLocalSessionRecord
 * (run on the cross-tab 'storage' event when a dashboard tab or a second hub
 * tab writes 'marsvet-active-session'), mirrors the dashboard's
 * _adoptLocalSessionRecord, which re-arms its auto-lock on every adoption.
 *
 * When the adopting tab already holds an ACTIVE session with its auto-lock
 * armed and the other tab starts a NEW one, the storage event can arrive before
 * the old session's ENDED echo. The rebind then drops the old doc listener
 * (the only thing that would clear the timer), so a changed identity clears the
 * previous timer before the rebind. A stale timer would otherwise fire
 * lockClassSession({silent:true}) against the NEW session at the OLD session's
 * deadline. Every non-null adoption goes through _armAdoptedSessionClock; the
 * null path (session ended elsewhere) is unchanged.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readSource(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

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
