/**
 * PX glitch 4: straight after sign-in the "Needs attention" rail read "No
 * active session" for about 20 s while a session was live.
 *
 * Seen in the PX usability run: the Demo class's session is live when the
 * participant signs in, yet the T1-T3 screenshots (taken 10-14 s after the
 * hub loads) show the rail's "No active session". The rail reads the session
 * from 'marsvet-active-session' (attention-queue.js getCurrentSession). Its
 * first check runs when it mounts at DOMContentLoaded; on a fresh browser
 * that record is empty then, and only the post-auth loadActiveSession's
 * cloud lookup writes it, a second or two later. Nothing told the rail, so it
 * waited for its next 20 s tick (POLL_INTERVAL_MS).
 *
 * loadActiveSession now asks the rail to re-check (AttentionQueue.refresh)
 * once it has resolved the session. The test runs the real loadActiveSession
 * from hub.html with a cloud that holds a live session and an empty local
 * record, and checks the rail is refreshed with that session already stored.
 *
 * Fails against the unmodified tree: 2 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

/** A function, brace-matched from its signature, strings and comments aware. */
function fn(src, sig) {
    const at = src.indexOf(sig);
    if (at === -1) return null;
    let depth = 0, i = at + sig.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1);
}

const LIVE = {
    teacherId: 'px07', className: 'Demo class (Tourism)', classCode: 'MARS-DEMO',
    scenarioId: 'tourism-04', state: 'active', startTime: new Date(Date.now() - 5 * 60e3).toISOString(),
};

/**
 * One hub page: the real safeParseStored and loadActiveSession, a cloud
 * holding `cloudSession` (or nothing), and a rail that records what it saw
 * each time it was refreshed.
 */
function hub({ cloudSession, signedIn = true, rail = true }) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const query = {
        where() { return query; }, orderBy() { return query; }, limit() { return query; },
        get: async () => ({
            empty: !cloudSession,
            docs: cloudSession ? [{ id: 'sess-1', data: () => ({ ...cloudSession }) }] : [],
        }),
    };
    const seen = [];
    const ctx = {
        localStorage,
        console: { log() {}, warn() {}, error() {} },
        db: { collection: () => query },
        _armAdoptedSessionClock() {},
        watchClassSessionDoc() {},
    };
    ctx.window = ctx;
    if (signedIn) ctx.currentTeacher = { uid: 'px07' };
    if (rail) {
        ctx.AttentionQueue = {
            refresh() { seen.push(localStorage.getItem('marsvet-active-session')); },
        };
    }
    vm.createContext(ctx);
    vm.runInContext([
        'let currentSession = null;',
        'let _mcLastAnnouncedState = null;',
        'let sessionAutoLockTimer = null;',
        "const SESSION_STATES = { NOT_STARTED: 'not_started', ACTIVE: 'active', LOCKED: 'locked', ENDED: 'ended' };",
        fn(HUB, 'function safeParseStored(key, fallback) {'),
        fn(HUB, 'async function loadActiveSession() {'),
        'window.loadActiveSession = loadActiveSession;',
    ].join('\n'), ctx);
    return { ctx, seen };
}

test('the rail is refreshed once sign-in has recovered the live session', async () => {
    const { ctx, seen } = hub({ cloudSession: LIVE });
    await ctx.loadActiveSession();
    assert.ok(seen.length > 0, 'loadActiveSession must refresh the attention rail');
    const last = JSON.parse(seen[seen.length - 1]);
    assert.equal(last && last.sessionId, 'sess-1', 'the rail is refreshed with the recovered session already stored');
    assert.equal(last.state, 'active');
});

test('with no live session the refresh still runs, and finds nothing', async () => {
    const { ctx, seen } = hub({ cloudSession: null });
    await ctx.loadActiveSession();
    assert.ok(seen.length > 0);
    assert.equal(seen[seen.length - 1], null);
});

test('a page without the rail is unaffected', async () => {
    const { ctx } = hub({ cloudSession: LIVE, rail: false });
    await ctx.loadActiveSession();
    assert.equal(JSON.parse(ctx.localStorage.getItem('marsvet-active-session')).sessionId, 'sess-1');
});
