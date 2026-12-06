/**
 * A session started from the orchestration dashboard never ended.
 *
 * startNewSession() wrote
 *
 *     durationMs: 45 * 60 * 1000,
 *     autoLockAfterMinutes: 45,
 *
 * and then armed NOTHING. A grep for setTimeout across dashboard.js returned
 * only the 30s refresh and the 1s header updater; neither writes session
 * state. _watchClassSessionDoc is a pure mirror. lockCurrentSession and
 * endCurrentSession are manual, mvConfirm-gated teacher actions.
 *
 * So the classSessions doc stayed `state: 'active'` with `endTime: null`
 * indefinitely. The dashboard and hub kept presenting a long-dead session as
 * live — the "Session Time" header climbing forever — the doc was never
 * cleaned up, and SessionJoin.join kept accepting the still-valid MARS-XXXX
 * code, because the gate only ever checked `state`:
 *
 *     const state = data.state || 'active';
 *     if (state !== 'active' && state !== 'ACTIVE') return { inactive };
 *
 * The hub has armed the auto-lock timer all along. The dashboard is the surface that
 * did not.
 *
 * Two halves, because the timer only exists while a tab is open — and the
 * finding's own repro is a teacher who does NOT keep a tab open:
 *
 *   dashboard.js  arms (and re-arms across reloads) the auto-lock;
 *   session-join.js refuses an `active` doc whose shared window is long gone,
 *                   which holds with no teacher tab running at all.
 *
 * STATUS OF THE JOIN HALF: SessionJoin.join() is the retired typed-code
 * path — its code-entry box was removed from student-login.html and nothing
 * in the app calls it (the module header says so). The function stays
 * exported and the suite keeps pinning its gate so the retired path cannot
 * silently regress to the old state-only check; the live admission gate is
 * app.js's _onLiveSessionSnapshot on-clock check, which is a different
 * (tighter) bound and is not what the cases below exercise.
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
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const JOIN = read('ar-app/js/session-join.js');
const HUB = read('ar-app/hub.html');

// Code only — the fix quotes the old gate in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const MIN = 60 * 1000;
const DURATION = 45 * MIN;
const GRACE = 2 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// The join gate, lifted and run against a fake Firestore.
// ---------------------------------------------------------------------------

/**
 * The real SessionJoin in a realm, with one classSessions doc to find.
 * `now` is the JOINING DEVICE's clock — the whole point of the grace.
 */
function joinWith(docData, now = Date.now()) {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const db = {
        collection: () => ({
            where: () => ({
                limit: () => ({
                    get: async () => (docData
                        ? { empty: false, docs: [{ id: 'sess_1', data: () => docData }] }
                        : { empty: true, docs: [] }),
                }),
            }),
        }),
    };
    const auth = {
        currentUser: { uid: 'anon' },
        // join() waits for the persisted session to rehydrate before deciding
        // (the B1 race). Fire on the next tick, like Firebase does.
        onAuthStateChanged: (cb) => { setTimeout(cb, 0); return () => {}; },
        signInAnonymously: async () => ({ user: { uid: 'anon' } }),
    };
    const win = {
        localStorage,
        firebase: { firestore: Object.assign(() => db, {}), auth: () => auth },
    };
    const RealDate = Date;
    const FakeDate = class extends RealDate {
        static now() { return now; }
    };
    // eslint-disable-next-line no-new-func
    new Function('window', 'localStorage', 'Date', 'console', 'Number', 'isFinite',
        'JSON', 'Promise', 'Object', 'setTimeout', JOIN)(
        win, localStorage, FakeDate, { log() {}, warn() {}, error() {} },
        Number, isFinite, JSON, Promise, Object, setTimeout);
    return win.SessionJoin;
}

const activeDoc = (over = {}) => Object.assign({
    sessionId: 'sess_1',
    classCode: 'MARS-AB12',
    scenarioId: 'hvac-refrigeration-01',
    className: 'Β2',
    teacherId: 'teacher-1',
    state: 'active',
    liveStartTimeMs: 1_000_000_000_000,
    durationMs: DURATION,
    endTime: null,
}, over);

test('a live session still admits its code', () => {
    const doc = activeDoc();
    const SJ = joinWith(doc, doc.liveStartTimeMs + 10 * MIN);
    return SJ.join('MARS-AB12').then(r => {
        assert.equal(r.ok, true, r.message);
        assert.equal(r.session.classCode, 'MARS-AB12');
    });
});

test('a session hours past its end no longer admits it', () => {
    // The finding. Same doc, same state:'active', next morning.
    const doc = activeDoc();
    const SJ = joinWith(doc, doc.liveStartTimeMs + DURATION + GRACE + MIN);
    return SJ.join('MARS-AB12').then(r => {
        assert.equal(r.ok, false);
        assert.equal(r.code, 'inactive');
        assert.equal(r.message, 'sessionJoinErrInactive', 'a string students already have in Greek');
    });
});

test('the OLD gate checked only `state` — demonstrated', () => {
    // In full. `endTime: null` and a 45-minute window that closed last week
    // made no difference at all.
    const data = activeDoc({ liveStartTimeMs: 1 });
    const state = data.state || 'active';
    assert.equal(state !== 'active' && state !== 'ACTIVE', false,
        'so the code kept working forever');
});

test('the grace is wide enough that a skewed phone still gets in', async () => {
    // The clock-skew finding is OPEN: device clocks disagree with the teacher's
    // epoch. The expiry check crosses those two clocks, so a tight bound would turn
    // a minutes-scale skew into "you cannot join your own lesson" — a worse
    // failure than a stale code lingering for an afternoon.
    const doc = activeDoc();
    for (const skewMin of [-90, -30, -5, 5, 30, 90]) {
        const SJ = joinWith(doc, doc.liveStartTimeMs + 10 * MIN + skewMin * MIN);
        const r = await SJ.join('MARS-AB12');
        assert.equal(r.ok, true, `a clock ${skewMin} min out must still join`);
    }
});

test('right at the boundary it is still admitted', () => {
    const doc = activeDoc();
    const SJ = joinWith(doc, doc.liveStartTimeMs + DURATION + GRACE - 1);
    return SJ.join('MARS-AB12').then(r => assert.equal(r.ok, true));
});

test('a doc with no clock fields is admitted, not refused', async () => {
    // Legacy docs, and anything the hub wrote before durationMs existed.
    // Refusing on missing data would lock a real class out of a real session.
    for (const over of [
        { liveStartTimeMs: undefined, durationMs: undefined },
        { liveStartTimeMs: undefined },
        { durationMs: undefined },
        { liveStartTimeMs: 0, durationMs: 0 },
        { liveStartTimeMs: 'nonsense', durationMs: 'nonsense' },
    ]) {
        const doc = activeDoc(over);
        const r = await joinWith(doc, 2_000_000_000_000).join('MARS-AB12');
        assert.equal(r.ok, true, JSON.stringify(over));
    }
});

test('an explicitly locked or ended session is still refused first', async () => {
    // The pre-existing gate must keep working — it is the one that fires
    // when the teacher acts, which is the common case.
    for (const state of ['locked', 'ended', 'LOCKED']) {
        const doc = activeDoc({ state });
        const r = await joinWith(doc, doc.liveStartTimeMs + MIN).join('MARS-AB12');
        assert.equal(r.ok, false, state);
        assert.equal(r.code, 'inactive');
    }
});

test('the grace is a named constant, not a literal in the branch', () => {
    const body = code(JOIN);
    assert.match(body, /const STALE_SESSION_GRACE_MS = 2 \* 60 \* 60 \* 1000;/);
    assert.match(body, /\(duration \+ STALE_SESSION_GRACE_MS\)/);
});

// ---------------------------------------------------------------------------
// The dashboard timer.
// ---------------------------------------------------------------------------

test('startNewSession arms an auto-lock at the end of the window', () => {
    // The half that closes it promptly while a teacher tab is open.
    const body = code(DASH);
    assert.match(body, /_armSessionAutoLock\(\) \{/);
    const at = body.indexOf('_armSessionAutoLock() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /const remaining = \(startedAt \+ duration\) - Date\.now\(\);/);
    assert.match(fn, /this\._sessionAutoLockTimer = setTimeout\(\s*\n?\s*\(\) => this\._autoLockExpiredSession\(\),\s*\n?\s*Math\.max\(0, remaining\)\);/);
});

test('it is armed on start AND re-armed on every adoption path', () => {
    // A reload would otherwise drop the only timer the session had — which
    // is the finding's own repro (the teacher does not keep a tab open, and
    // the tab they do open later is a fresh one).
    const body = code(DASH);
    const arms = (body.match(/this\._armSessionAutoLock\(\);/g) || []).length;
    assert.ok(arms >= 4, 'start, init, snapshot and cross-tab adopt: ' + arms);
    // Each of the four call sites, located by the method it sits inside.
    for (const [fnSig, label] of [
        ['async startNewSession() {', 'start'],
        ['async _initClassSession() {', 'reload'],
        ['_watchClassSessionDoc() {', 'doc change'],
        ['_adoptLocalSessionRecord() {', 'cross-tab'],
    ]) {
        const at = body.indexOf(fnSig);
        assert.notEqual(at, -1, fnSig);
        const end = body.indexOf('\n    },', at);
        assert.ok(body.slice(at, end).includes('this._armSessionAutoLock();'),
            `no re-arm on the ${label} path`);
    }
});

test('arming is idempotent — it clears before it schedules', () => {
    // Four call sites on overlapping paths; without the clear, a reload plus a
    // snapshot would leave two timers racing to lock the same doc.
    const body = code(DASH);
    const at = body.indexOf('_armSessionAutoLock() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.ok(fn.indexOf('this._clearSessionAutoLock();') < fn.indexOf('setTimeout'));
});

test('only an ACTIVE session gets a timer', () => {
    // A locked session must not be re-locked, and an ended one has nothing
    // to lock.
    const body = code(DASH);
    const at = body.indexOf('_armSessionAutoLock() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /if \(!s \|\| s\.state !== 'active'\) return;/);
});

test('a session with no usable clock is left alone', () => {
    const body = code(DASH);
    const at = body.indexOf('_armSessionAutoLock() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /if \(!isFinite\(startedAt\) \|\| !isFinite\(duration\) \|\| duration <= 0\) return;/);
    // And autoLockAfterMinutes is honoured when durationMs is absent — the
    // dashboard writes both, the hub's older docs may carry only one.
    assert.match(fn, /Number\(s\.autoLockAfterMinutes\) \* 60 \* 1000/);
});

test('the auto-lock writes the same fields the manual lock does', () => {
    // The student gate and the hub UI both read `state`; a different shape
    // would be invisible to them.
    //
    // The auto-lock now confirms the write BEFORE flipping local state
    // (the hub's write-then-render order), so `lockedAt` is a local const stamped onto the
    // session only once the server acknowledged it, rather than a field
    // pre-stamped on the session and read back into the update. The pinned
    // property — same three fields as the manual lock — is unchanged.
    const body = code(DASH);
    const at = body.indexOf('async _autoLockExpiredSession() {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /state: 'locked',/);
    assert.match(fn, /lockedAt: lockedAt,/);
    assert.match(fn, /lockedReason: 'time-expired',/);
    assert.match(fn, /collection\('classSessions'\)\.doc\(session\.sessionId\)\.update\(/);
});

test('the auto-lock does NOT ask the teacher anything', () => {
    // lockCurrentSession is mvConfirm-gated because it is a decision. The auto-lock
    // is not one — the session simply ended.
    const body = code(DASH);
    const at = body.indexOf('async _autoLockExpiredSession() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.ok(!/mvConfirm/.test(fn));
    assert.ok(!/mvAlert/.test(fn), 'and does not block on a dialog either');
    assert.match(fn, /Session time is up/, 'it goes in the activity feed instead');
});

test('it re-checks the state it was armed against before writing', () => {
    // The timer outlives the thing it was armed for: a teacher can lock or
    // end the session manually while it is pending.
    const body = code(DASH);
    const at = body.indexOf('async _autoLockExpiredSession() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /if \(!session \|\| !session\.sessionId \|\| session\.state !== 'active'\) return;/);
});

test('ending a session drops its timer', () => {
    const body = code(DASH);
    const at = body.indexOf('_clearClassSession() {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.match(fn, /this\._clearSessionAutoLock\(\);/);
});

test('the hub already did this — the dashboard was the gap', () => {
    // The premise. If the hub's timer ever goes away the row is bigger
    // than it looks.
    assert.match(HUB, /sessionAutoLockTimer = setTimeout\(\(\) => \{\s*\n\s*lockClassSession\(\{ silent: true \}\);/);
    // The arming moved out of the localStorage branch into
    // _armAdoptedSessionClock, which BOTH adopt paths now call: the Firestore
    // recovery branch used to repaint without arming anything, so the second
    // device recovered the session and not its clock. Anchored on the helper
    // rather than on the old inline comment.
    assert.match(HUB, /function _armAdoptedSessionClock\(\) \{/);
    assert.match(HUB, /Re-establish auto-lock timer if needed|Arm the clock for a session the device has just adopted/);
});
