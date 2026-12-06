/**
 * Analytics sessions write when they have something to say, end when the
 * page goes away, and stop being re-sent once they are finished, without a
 * single unsent event being dropped.
 *
 * la-module.js wrote every student's session doc once a minute whatever
 * happened (60 writes an hour per student, on a plan with 20,000 writes a
 * day, each re-firing every open dashboard's listener); sessions ended only
 * on beforeunload, which classroom iPads do not fire reliably, so most never
 * ended; and firebase-service.js re-sent every unended local session on
 * every load, for ever. Pinned, against the real functions lifted into fakes:
 *   1. the heartbeat looks once a minute but writes only when the doc would
 *      change, or as a keepalive inside the dashboards' 10-minute live window,
 *      and not at all after the resume window with nothing logged;
 *   2. pagehide ends the session as well as beforeunload, once;
 *   3. a session quiet for the resume window is finished as far as the
 *      replay is concerned, but is retired only after its last upload landed
 *      (batchOk), and an unretired copy is never pruned;
 *   4. only retired copies older than 90 days are pruned, and their ids stay
 *      retired so they are never sent twice;
 *   5. a burst of events gets strictly increasing timestamps, which is what
 *      makes the dashboard's exclusive "newer events" cursor exact;
 *   6. the LA dashboard re-renders from what it holds on a tab return while
 *      its listener is live, and re-reads at most every 5 minutes otherwise.
 *
 * Fails against the unmodified tree: 6 of 6 (none of these functions or
 * listeners existed; the heartbeat was a fixed 60 s write).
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
const LA = read('ar-app/analytics/la-module.js');
const FS = read('ar-app/analytics/firebase-service.js');
const TD = read('ar-app/analytics/teacher-dashboard.html');

/** A method or function body, by its signature (which ends with its `{`). */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    let depth = 0, i = start + signature.length - 1, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    return src.slice(start, i + 1);
}
const constLine = (src, name) => src.match(new RegExp(`^\\s*const ${name} = [^;]+;`, 'm'))[0];
const MIN = 60 * 1000;

function fakeStorage(seed = {}) {
    const m = new Map(Object.entries(seed));
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
        has: (k) => m.has(k),
    };
}

test('the heartbeat writes on change or as a keepalive, never on a dead tab', () => {
    let now = 1_000_000_000_000;
    const DateFake = { now: () => now };
    // eslint-disable-next-line no-new-func
    const Klass = new Function('Date', `${constLine(LA, 'LA_SESSION_RESUME_MAX_AGE_MS')}
        ${constLine(LA, 'LA_SESSION_KEEPALIVE_MS')}
        return class { ${lift(LA, '_sessionHeartbeatTick() {')} ${lift(LA, '_sessionDocPrint() {')}
            _liveProgressFields() { return this.live; }
            _persistSessionDoc() { this.writes++; this._sessionDocSaved = { at: Date.now(), print: this._sessionDocPrint() }; } };`)(DateFake);
    const la = new Klass();
    Object.assign(la, { isActive: true, sessionData: { sessionId: 's', lastActivityAt: 'x' }, live: { currentLocationIndex: 0 }, writes: 0, _lastEventAt: now });
    la._persistSessionDoc(); la.writes = 0;
    for (let i = 0; i < 4; i++) { now += MIN; la._sessionHeartbeatTick(); }
    assert.equal(la.writes, 0, 'four quiet minutes: no write (it was one a minute)');
    now += MIN; la._sessionHeartbeatTick();
    assert.equal(la.writes, 1, 'the keepalive at 5 minutes, inside the dashboards\' 10-minute live window');
    now += MIN; la.live = { currentLocationIndex: 1 }; la._sessionHeartbeatTick();
    assert.equal(la.writes, 2, 'a change of station is written on the next minute');
    now = la._lastEventAt + 2 * 60 * MIN; la._sessionHeartbeatTick();
    assert.equal(la.writes, 2, 'nothing logged for the resume window: the tab is not a live session');
});

test('pagehide ends the session as well as beforeunload, and only once', () => {
    const ctor = LA.slice(LA.indexOf('const endForUnload = () => {'), LA.indexOf("window.addEventListener('pageshow'"));
    assert.match(ctor, /if \(!this\.isActive \|\| !this\.sessionData\) return;/, 'a second unload event finds nothing to end');
    assert.match(ctor, /window\.addEventListener\('beforeunload', endForUnload\);/);
    assert.match(ctor, /window\.addEventListener\('pagehide', endForUnload\);/);
    assert.match(lift(LA, 'endSession() {'), /this\.isActive = false/);
});

function fsHarness(store) {
    let now = Date.parse('2026-11-20T12:00:00Z');
    // eslint-disable-next-line no-new-func
    const Klass = new Function('localStorage', 'Date', `${constLine(FS, 'LOCAL_RESUME_WINDOW_FALLBACK_MS')}
        ${constLine(FS, 'LOCAL_SYNCED_SESSION_RETENTION_MS')}
        return class FirebaseService { ${lift(FS, '_localResumeWindowMs() {')} ${lift(FS, '_readLocalSession(sessionId) {')}
            ${lift(FS, 'static _localSessionLastActivityMs(parsed) {')} ${lift(FS, '_localSessionFinished(parsed) {')}
            ${lift(FS, '_pruneLocalSessions() {')} };`)(store, { now: () => now, parse: Date.parse });
    return { fs: new Klass(), setNow: (t) => { now = t; } };
}

test('a quiet session counts as finished, but is retired only once its upload landed', () => {
    const { fs } = fsHarness(fakeStorage());
    const ago = (h) => new Date(Date.parse('2026-11-20T12:00:00Z') - h * 3600e3).toISOString();
    assert.equal(fs._localSessionFinished({ session: { endTime: ago(0.1) } }), true);
    assert.equal(fs._localSessionFinished({ session: { startTime: ago(3), lastActivityAt: ago(2.5) }, events: [] }), true, 'settled: quiet for the resume window');
    assert.equal(fs._localSessionFinished({ session: { startTime: ago(3) }, events: [{ timestamp: ago(0.5) }] }), false, 'an event inside the window keeps it open');
    assert.equal(fs._localSessionFinished({ session: {} }), false, 'a copy with no time is never settled');
    const sync = lift(FS, 'async syncLocalStorageToFirebase() {');
    assert.match(sync, /if \(parsed\.session && batchOk && this\._localSessionFinished\(parsed\) &&/,
        'retired only after the batch landed');
});

test('only retired copies older than 90 days are pruned, and their ids stay retired', () => {
    const old = Date.parse('2026-08-01T09:00:00Z');
    const fresh = Date.parse('2026-11-19T09:00:00Z');
    const copy = (t) => JSON.stringify({ session: { startTime: new Date(t).toISOString(), endTime: new Date(t + 3600e3).toISOString() }, events: [] });
    const store = fakeStorage({
        la_sessions: JSON.stringify([`sess_${old}_a`, `sess_${old}_b`, `sess_${fresh}_c`]),
        la_synced_sessions: JSON.stringify([`sess_${old}_a`, `sess_${fresh}_c`]),
        [`la_session_sess_${old}_a`]: copy(old),
        [`la_session_sess_${old}_b`]: copy(old),
        [`la_session_sess_${fresh}_c`]: copy(fresh),
    });
    fsHarness(store).fs._pruneLocalSessions();
    assert.equal(store.has(`la_session_sess_${old}_a`), false, 'old and retired: pruned');
    assert.equal(store.has(`la_session_sess_${old}_b`), true, 'old but never retired (unsent): kept');
    assert.equal(store.has(`la_session_sess_${fresh}_c`), true, 'retired but recent: kept');
    assert.deepEqual(JSON.parse(store.getItem('la_sessions')), [`sess_${old}_b`, `sess_${fresh}_c`]);
    assert.ok(JSON.parse(store.getItem('la_synced_sessions')).includes(`sess_${old}_a`), 'still retired: never re-sent');
});

test('a burst of events gets strictly increasing timestamps', () => {
    const at = Date.parse('2026-11-20T09:00:00.000Z');
    // eslint-disable-next-line no-new-func
    const Klass = new Function('Date', `return class { ${lift(LA, '_nextEventTimestamp() {')} };`)(
        Object.assign(function (ms) { return new Date(ms); }, { now: () => at, parse: Date.parse }));
    const la = new Klass();
    la.events = [];
    const stamps = [];
    for (let i = 0; i < 3; i++) { const t = la._nextEventTimestamp(); stamps.push(t); la.events.push({ timestamp: t }); }
    assert.deepEqual(stamps, ['2026-11-20T09:00:00.000Z', '2026-11-20T09:00:00.001Z', '2026-11-20T09:00:00.002Z']);
    la.events = [{ timestamp: '2026-11-20T09:00:05.000Z' }];
    assert.equal(la._nextEventTimestamp(), '2026-11-20T09:00:00.000Z', 'a clock set back further than a second keeps its own time');
});

test('the LA dashboard renders from what it holds on a tab return, and re-reads at most every 5 minutes', () => {
    assert.match(TD, /const LA_RELOAD_MIN_MS = 5 \* 60 \* 1000;/);
    const fn = lift(TD, 'function refreshOnReturn() {');
    assert.match(fn, /if \(_realtimeLive \|\| Date\.now\(\) - _lastRemoteAt < LA_RELOAD_MIN_MS\) \{\s*renderFromCache\(\);\s*return;\s*\}\s*loadData\(\);/);
    assert.match(TD, /try \{ refreshOnReturn\(\); \} catch/);
    assert.match(TD, /scheduleCacheRender\(\);/, 'a local storage event re-renders, it does not re-read 500 sessions');
});
