/**
 * An offline Start cannot hang silently before the publish: the sweep writes are bounded.
 *
 * The session publish goes through _sessionWrite (hubWithTimeout), so a teacher pressing Start offline is told "not published".
 * Two writes run BEFORE it and are bounded the same way, racing HUB_SAVE_TIMEOUT_MS through the file's own hubWithTimeout:
 *
 *   - the supersede update that ends a different class's live session (`.catch(() => {})` does not help, because an offline
 *     write never settles, so there is nothing to catch);
 *   - the same-class sweep, `await Promise.all(...ref.update({ state: ENDED, endedReason: 'superseded' }))`. Offline, the sweep's
 *     query resolves from cache (the hub listens to its own prior session doc) and the updates never settle, which is the common
 *     case for a teacher restarting a lesson.
 *
 * On timeout the sweep's existing catch logs and the flow carries on to the guarded publish, so the teacher still hears "not
 * published". The pending update stays queued in the SDK.
 *
 * The timeout path must not show the plain "Ended the previous live session" message, which would tell the teacher a class's
 * students were locked out while its doc was still ACTIVE. The supersede block tracks whether the update landed and, when it did
 * not, shows hub.mc.session.endedPriorUnconfirmed as an error. Test 2 pins that copy; supersede-timeout-status.test.mjs covers the
 * rest.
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

// The real hubWithTimeout, with a short budget for the test.
const BUDGET_MS = 60;
// eslint-disable-next-line no-new-func
const hubWithTimeout = new Function('promise', 'ms', body(HUB, 'function hubWithTimeout(promise, ms) {').slice(1, -1));
const never = () => new Promise(() => {});
const settledWithin = (p, ms) => Promise.race([
    p.then(() => 'settled', () => 'rejected'),
    new Promise((res) => setTimeout(() => res('hung'), ms)),
]);

/** The same-class sweep, lifted the way class-session-sweep-scope does. */
function sweep({ update }) {
    const start = HUB.indexOf('const _ownerUid = window.currentTeacher?.uid || null;');
    assert.notEqual(start, -1, 'the scoped sweep must still exist');
    const end = HUB.indexOf("} catch (error) {\n                    console.error('Error saving session to Firebase:'", start);
    assert.notEqual(end, -1);
    const src = HUB.slice(start, end);
    const warnings = [];
    const db = { collection: () => ({ where: () => ({ get: async () => ({ docs: [{
        id: 'sess-prior',
        data: () => ({ state: 'ACTIVE', classId: 'C01', className: 'A1' }),
        ref: { update },
    }] }) }) }) };
    // eslint-disable-next-line no-new-func
    const fn = new Function('db', 'classId', 'className', 'session', 'window', 'console',
        'SESSION_STATES', 'Promise', 'hubWithTimeout', 'HUB_SAVE_TIMEOUT_MS',
        `return (async function () { ${src} })();`);
    const p = fn(db, 'C01', 'A1', { sessionId: 'sess-new' }, { currentTeacher: { uid: 't1' } },
        { warn: (m) => warnings.push(String(m)), error() {} },
        { ACTIVE: 'ACTIVE', ENDED: 'ENDED' }, Promise, hubWithTimeout, BUDGET_MS);
    return { p, warnings };
}

/** The supersede block, lifted the way session-supersede-confirm does. */
function supersede({ update }) {
    const start = HUB.indexOf('            if (currentSession && currentSession.className && currentSession.className !== className');
    assert.notEqual(start, -1, 'the supersede block must still exist');
    // The block ends at the `}` closing the supersede `if`, which follows the
    // endedPriorMsg status line (the fix put that line inside an if/else).
    const msgAt = HUB.indexOf("hubT('hub.mc.session.endedPriorMsg'", start);
    assert.notEqual(msgAt, -1);
    const closeMarker = '\n            }';
    const end = HUB.indexOf(closeMarker, msgAt);
    assert.notEqual(end, -1);
    const src = HUB.slice(start, end + closeMarker.length) + '\nreturn { completed: true };';
    const messages = [];
    const db = { collection: () => ({ doc: () => ({ update }) }) };
    // eslint-disable-next-line no-new-func
    const fn = new Function('currentSession', 'className', 'SESSION_STATES', 'db',
        'sessionAutoLockTimer', 'clearTimeout', 'mvConfirm', 'mcShowSessionMessage',
        'hubT', 'Date', 'hubWithTimeout', 'HUB_SAVE_TIMEOUT_MS',
        `return (async function () { ${src} })();`);
    const p = fn({ className: 'B2', sessionId: 'sess_prior', state: 'active' }, 'B3',
        { ACTIVE: 'active', ENDED: 'ended' }, db, null, () => {}, async () => true,
        (msg, kind) => messages.push({ msg, kind }), (_k, fb) => fb, Date, hubWithTimeout, BUDGET_MS);
    return { p, messages };
}

test('the same-class sweep returns when the update never settles', async () => {
    const { p, warnings } = sweep({ update: never });
    assert.equal(await settledWithin(p, 1500), 'settled',
        'Start stalled here, before the guarded publish could say "not published"');
    assert.ok(warnings.some((w) => /Could not end prior active sessions/.test(w)),
        'the existing catch reports the timeout');
});

test('the supersede update returns when it never settles', async () => {
    const { p, messages } = supersede({ update: never });
    assert.equal(await settledWithin(p, 1500), 'settled');
    // The flow still goes on to publish — but the update is only queued in
    // the SDK, so the teacher must NOT be told the prior session was ended.
    assert.ok(!messages.some((m) => /Ended the previous live session/.test(m.msg)),
        'an update that never landed must not be reported as done');
    assert.ok(messages.some((m) => /Could not confirm the previous live session/.test(m.msg) && m.kind === 'error'),
        'the honest message, as an error');
});

test('both are bounded by the same budget as the publish', () => {
    const start = HUB.indexOf('async function startClassSession(opts)');
    const end = HUB.indexOf('async function _sessionWrite', start) === -1
        ? HUB.indexOf('// ==================== ', start) : HUB.indexOf("localStorage.setItem('marsvet-active-session', JSON.stringify(session));", start);
    const fn = HUB.slice(start, end);
    // Three bounded awaits since the start reads the class's teams before it
    // warns "the class has no teams" (hub-one-live-lesson.test.mjs): that
    // read has a shorter budget of its own; the two writes keep the publish's.
    assert.equal((fn.match(/hubWithTimeout\(/g) || []).length, 3, 'the teams read, the supersede update and the sweep');
    assert.equal((fn.match(/, HUB_SAVE_TIMEOUT_MS\)/g) || []).length, 2, 'the shared budget, not a private one');
    assert.equal((fn.match(/HUB_TEAMS_CHECK_TIMEOUT_MS\)/g) || []).length, 1, 'the teams read, on its own budget');
    assert.match(fn, /const published = await _sessionWrite\(/, 'the publish itself is unchanged');
});

test('a sweep whose updates land is unaffected', async () => {
    const ended = [];
    const { p, warnings } = sweep({ update: async (patch) => { ended.push(patch); } });
    assert.equal(await settledWithin(p, 1500), 'settled');
    assert.deepEqual(ended, [{ state: 'ENDED', endedReason: 'superseded' }]);
    assert.deepEqual(warnings, []);
});
