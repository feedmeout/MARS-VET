/**
 * A spent live window locked students out of the revision phase.
 *
 * `marsvet-live-cache` is deleted only by _lockOutLiveSession and
 * _onTeamMembershipLost, both of which need the student to be IN the live
 * scenario when the teacher ends it. A device whose tab closed first — the
 * bell went, the tablet slept, the browser was killed — keeps a cache with a
 * past endMs indefinitely.
 *
 * Weeks later the course finishes and the teacher opens the untimed revision
 * phase. The shell's own gate has escapes, but ar-session-guard.js
 * REIMPLEMENTS liveWindowSpent() for the scene viewer with none of them — no
 * demo check, no active-session check — so it raised "Session complete" over
 * the AR page for the entire revision phase, on every such device.
 *
 * Fixed at the source rather than by widening the guard: reaching the revision
 * branch proves no live session is running (a live one wins and returns
 * first), so a spent cache has no authority left and is removed there.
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
const GUARD = readFileSync(resolve(repo, 'ar-app/js/ar-session-guard.js'), 'utf8');

/** The revision branch of the session-state router. */
function revisionBranch() {
    const at = APP.indexOf("if (sessions.some(s => s.state === 'revision')) {");
    assert.notEqual(at, -1, 'the revision branch must still exist');
    return APP.slice(at, APP.indexOf('\n        }', at) + 10);
}

/** The try/catch that retires the cache, brace-matched out of the branch. */
function retirementSnippet() {
    const body = revisionBranch();
    // Anchor on the cache read, not on the first `try {` — the branch opens
    // with an unrelated `try { SessionTimer.stop() }` and matching that gave a
    // snippet which trivially "passed" the malformed-input cases while testing
    // nothing.
    const at = body.lastIndexOf('try {', body.indexOf('const _lc = JSON.parse'));
    assert.notEqual(at, -1, 'the retirement block must exist');
    let depth = 0, i = body.indexOf('{', at);
    for (; i < body.length; i++) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}') { depth--; if (depth === 0) break; }
    }
    // ...through the catch that follows it.
    const catchEnd = body.indexOf('}', body.indexOf('catch', i));
    return body.slice(at, catchEnd + 1);
}

/** Run the branch's cache-retirement logic against a fake store. */
function retire(cache, now = Date.parse('2026-09-01T10:00:00Z')) {
    const store = cache === undefined ? {} : { 'marsvet-live-cache': JSON.stringify(cache) };
    new Function('localStorage', 'Date', retirementSnippet())({
        getItem: (k) => (k in store ? store[k] : null),
        removeItem: (k) => { delete store[k]; },
    }, { now: () => now, parse: Date.parse });
    return store;
}

test('a spent cache is removed when revision opens', () => {
    const past = Date.parse('2026-06-01T11:00:00Z');
    const left = retire({ endMs: past, sessionId: 's1' });
    assert.equal(left['marsvet-live-cache'], undefined,
        'this is the key that locks the AR page for the whole revision phase');
});

test('a live window still in the future is left alone', () => {
    // Belt and braces. The branch cannot be reached with a live session
    // running, but a cache whose end is ahead of us must never be dropped —
    // that would unlock a student mid-lesson.
    const future = Date.parse('2027-01-01T00:00:00Z');
    const left = retire({ endMs: future, sessionId: 's1' });
    assert.ok(left['marsvet-live-cache'], 'a future window is authority, not litter');
});

test('a malformed or absent cache is handled without throwing', () => {
    for (const c of [undefined, null, {}, { endMs: 0 }, { endMs: 'soon' }]) {
        assert.doesNotThrow(() => retire(c), `cache ${JSON.stringify(c)} must not throw`);
    }
    // And an unparseable blob: the branch must still complete.
    const store = { 'marsvet-live-cache': '{{{not json' };
    assert.doesNotThrow(() => new Function('localStorage', 'Date', retirementSnippet())({
        getItem: (k) => store[k] || null, removeItem: () => {},
    }, Date));
});

test('entering revision also takes down a modal already on screen', () => {
    const body = revisionBranch();
    assert.match(body, /SessionTimer\.clearExpirationModal/,
        'same reason the admission branch got this');
    assert.match(body, /typeof window\.SessionTimer\.clearExpirationModal === 'function'/,
        'guarded — the timer module may not be loaded');
});

test('the AR guard is deliberately NOT widened', () => {
    // Its strictness is correct for the scene viewer, which has no session
    // state of its own. Fixing the guard instead of the key would have made it
    // tolerant of a spent window in cases where it should still lock.
    assert.match(GUARD, /function liveWindowSpent\(\)/);
    assert.ok(!/_isDemoMode|_isSessionActive|_revisionMode/.test(GUARD),
        'the guard must stay a pure clock check');
    // It reads the same key, which is why clearing at source reaches it.
    assert.match(GUARD, /'marsvet-live-cache'/);
});

test('the shell keeps its own escapes — the earlier behaviour survives', () => {
    const at = APP.indexOf('_liveWindowSpent() {');
    const fn = APP.slice(at, APP.indexOf('\n    }', at));
    assert.match(fn, /this\._isDemoMode\(\)/);
    assert.match(fn, /this\._isSessionActive\(\)/);
    assert.match(fn, /Date\.now\(\) >= c\.endMs/, 'still an either-clock lock');
});

test('the ordering is right — the cache goes before the screen shows', () => {
    const body = revisionBranch();
    const drop = body.indexOf("removeItem('marsvet-live-cache')");
    const show = body.indexOf("showScreen('scenario-screen')");
    assert.ok(drop !== -1 && show !== -1 && drop < show,
        'clear the lock before painting the screen it would cover');
});
