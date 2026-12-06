/**
 * "Reset sandbox" reached past the sandbox: a real class's live
 * session, the shared-browser ownership marker, and the admin verdict.
 *
 * mcV2ResetDefaultClass removes every localStorage key with a marsvet-
 * prefix except a PRESERVE set, behind a confirm that promises "Class
 * settings are kept". Three keys that are not sandbox data went with it:
 *
 *   'marsvet-active-session'    The hub tracks ONE live session, and the
 *                               slot may hold a real class's. The in-memory
 *                               drop was already gated on className ===
 *                               'Default Class'; the localStorage removal
 *                               was not, and the auto-lock timer and the
 *                               30 s tick were cleared regardless. A
 *                               dashboard tab in the same browser reacts to
 *                               the storage event by dropping the live
 *                               session and its auto-lock; the attention
 *                               rail reads the same key and sees no session.
 *   'marsvet-classes-owner-uid' The marker the sign-in guard uses to tell
 *                               that the cached classes belong to another
 *                               teacher on a staff-room browser. The reset
 *                               KEEPS 'marsvet-classes', 'marsvet-selected-
 *                               class' and the class→arm pins (all keyed by
 *                               class name) but swept the marker — so the
 *                               next teacher passed the guard and inherited
 *                               the previous teacher's selection and pins,
 *                               the scenario the guard exists for.
 *   'marsvet-admin'             The signed-in teacher's own admin verdict,
 *                               read by the LA dashboard; blanked until the
 *                               next auth resolution.
 *
 * OBSERVED by lifting PRESERVE + SHOULD_REMOVE: all three answered true.
 * Lifting the in-memory block with a real class's session in memory and a
 * timer armed: the timer was cleared.
 *
 * FIXED: the owner marker and the admin verdict join PRESERVE; the session
 * record is swept only when the stored record's className is 'Default
 * Class' — the same test the in-memory drop applies — and the timers are
 * left alone when the in-memory session is a real class's. A sandbox
 * session is still torn down exactly as before.
 *
 * Fails against the unmodified tree: 4 of 7.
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
 * The reset's session teardown + sweep predicate, lifted from the
 * "Drop the in-memory session" comment through SHOULD_REMOVE, and run with
 * the given localStorage record and in-memory session.
 */
function reset({ stored, mem, timer = 'TIMER', tick = 'TICK' }) {
    const start = HUB.indexOf('// Drop the in-memory session + its timers');
    assert.notEqual(start, -1, 'the reset teardown moved — re-point this test');
    const end = HUB.indexOf('const toRemove = [];', start);
    assert.notEqual(end, -1);
    const region = HUB.slice(start, end);
    assert.ok(region.includes('const PRESERVE = new Set(['), 'the region must span PRESERVE');
    assert.ok(region.includes('const SHOULD_REMOVE = (key) => {'), 'and SHOULD_REMOVE');
    const cleared = [];
    // eslint-disable-next-line no-new-func
    const run = new Function('localStorage', 'mem', 'timer', 'tick', 'clearTimeout', 'clearInterval', 'mcUpdateSessionUI',
        `let currentSession = mem, _mcLastAnnouncedState = 'x', sessionAutoLockTimer = timer, sessionUpdateInterval = tick;
         ${region}
         return { currentSession, sessionAutoLockTimer, sessionUpdateInterval, SHOULD_REMOVE };`);
    const out = run(
        { getItem: (k) => (k === 'marsvet-active-session' && stored ? JSON.stringify(stored) : null) },
        mem, timer, tick,
        (t) => cleared.push('timeout:' + t), (t) => cleared.push('interval:' + t), () => {});
    return { ...out, cleared };
}

const real = { sessionId: 's_real', className: 'B2 Τουρισμός', state: 'active' };
const sandbox = { sessionId: 's_box', className: 'Default Class', state: 'active' };

test('the ownership marker survives a reset', () => {
    const r = reset({ stored: null, mem: null });
    assert.equal(r.SHOULD_REMOVE('marsvet-classes-owner-uid'), false,
        'swept, the next teacher on a shared browser passes the cache guard');
});

test('the admin verdict survives a reset', () => {
    const r = reset({ stored: null, mem: null });
    assert.equal(r.SHOULD_REMOVE('marsvet-admin'), false);
});

test('a real class\'s session record is not swept', () => {
    const r = reset({ stored: real, mem: real });
    assert.equal(r.SHOULD_REMOVE('marsvet-active-session'), false,
        'a dashboard tab reads this key going away as "session over"');
});

test('and its timers are left running in this tab', () => {
    const r = reset({ stored: real, mem: real });
    assert.deepEqual(r.currentSession, real, 'the in-memory session was already kept');
    assert.equal(r.sessionAutoLockTimer, 'TIMER', 'the auto-lock was cleared for a class that is still live');
    assert.equal(r.sessionUpdateInterval, 'TICK', 'and the readout tick');
    assert.deepEqual(r.cleared, []);
});

test('the sandbox\'s own session is torn down as before', () => {
    const r = reset({ stored: sandbox, mem: sandbox });
    assert.equal(r.SHOULD_REMOVE('marsvet-active-session'), true);
    assert.equal(r.currentSession, null);
    assert.equal(r.sessionAutoLockTimer, null);
    assert.equal(r.sessionUpdateInterval, null);
    assert.deepEqual(r.cleared, ['timeout:TIMER', 'interval:TICK']);
});

test('with no session in memory, stray timers are still cleared', () => {
    const r = reset({ stored: null, mem: null });
    assert.equal(r.sessionAutoLockTimer, null);
    assert.equal(r.sessionUpdateInterval, null);
});

test('the sweep is otherwise unchanged', () => {
    const r = reset({ stored: null, mem: null });
    // The preserved stores, and the prefixes that are still swept.
    for (const kept of ['marsvet-classes', 'marsvet-selected-class', 'marsvet-condition-assignments',
                        'marsvet_teams', 'marsvet_pseudonymised_ids', 'marsvet-current-week']) {
        assert.equal(r.SHOULD_REMOVE(kept), false, kept + ' must stay preserved');
    }
    for (const swept of ['marsvet-something', 'marsvet_progress', 'marsvet:findings:scene::role',
                         'mvet:tapped:scene', 'mars-vet-x', 'la_events', 'leaderboard_snapshot_1']) {
        assert.equal(r.SHOULD_REMOVE(swept), true, swept + ' must still be swept');
    }
    assert.equal(r.SHOULD_REMOVE(null), false);
});
