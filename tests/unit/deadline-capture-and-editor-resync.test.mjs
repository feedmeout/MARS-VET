/**
 * Three shapes of one defect: a state change arrived and nobody downstream was
 * told.
 *
 * 1.  THE DEADLINE CAPTURE RUNS. The hub arms a silent auto-lock at liveStart +
 *     duration on the TEACHER's clock. That snapshot reaches the student device as
 *     "no session running", and _lockOutLiveSession calls SessionTimer.stop(), which
 *     makes tick() a permanent no-op (it bails on `!this.isRunning`). tick() is the
 *     only caller of handleExpiration(), which runs autoSubmitWriting() and logs
 *     session_expired_no_submission. The lock and the device's own deadline race and
 *     the lock generally wins, so the capture runs BEFORE the stop, and only when
 *     the lock IS the deadline or the teacher's End: a mid-lesson manual Lock,
 *     which Unlock undoes, must not file every team's half-written report as
 *     their final answer.
 *
 * 1b. THE LOCK DOES NOT DISCARD THE CAPTURE. submitWritingTask consults
 *     SessionLock.canSubmit() and returns early when locked. The lock and the
 *     deadline land in the same second by design, so auto-submit is exempt from
 *     that gate (and still logged), or the gate would throw away exactly the
 *     submission the timer had just produced.
 *
 * (Item 2, the editor resync, is covered by the cases below.)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = appSource();
const LOCK = read('ar-app/js/session-lock.js');
const TBE = read('ar-app/js/template-block-editor.js');
const HUB = hubSource();
const TIMER = read('ar-app/js/session-timer.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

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

// ---------------------------------------------------------------------------
// The deadline capture.
// ---------------------------------------------------------------------------

/**
 * The real _lockOutLiveSession body, with a fake SessionTimer that records
 * whether its capture was taken and in what order relative to stop().
 */
/**
 * The storage the last lockRun() wrote, so the marker can be asserted
 * without disturbing the `calls` ordering the tests above read.
 */
let lastLockStore = null;

function lockRun({ lockedAt, endTime, state, endedReason, liveStartTimeMs, durationMs, expiredShown = false, isRunning = true }) {
    const fn = liftMethod(APP, '_lockOutLiveSession');
    const calls = [];
    const timer = {
        isRunning,
        warnings: { expiredShown },
        handleExpiration(reason) { calls.push(reason ? 'handleExpiration:' + reason : 'handleExpiration'); this.isRunning = false; },
        stop() { calls.push('stop'); this.isRunning = false; },
        showExpirationModal() { calls.push('modal'); },
    };
    const savedWindow = globalThis.window;
    const savedStorage = globalThis.localStorage;
    const savedDoc = globalThis.document;
    globalThis.window = { SessionTimer: timer };
    // A real store, because the lockout now WRITES as well as deletes:
    // it drops the live cache (so a reconnect cannot re-enter) and records
    // that the lesson ended (so a reload cannot either). A stub that only
    // answered removeItem would hide the second half entirely.
    const store = new Map();
    lastLockStore = store;
    globalThis.localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    store.set('marsvet-live-cache', JSON.stringify({ sessionId: 'sess-1', endMs: Date.now() + 1 }));
    globalThis.document = { getElementById: () => null };
    // A lifted body is a `new Function`, so it runs in GLOBAL scope and cannot
    // see app.js's module-level consts. Read the real value out of the source
    // instead of retyping it — a test that asserted the wrong key would pass
    // while the app wrote somewhere nothing reads.
    const savedKey = globalThis.MV_LIVE_ENDED_KEY;
    globalThis.MV_LIVE_ENDED_KEY = /const MV_LIVE_ENDED_KEY = '([^']+)'/.exec(APP)[1];
    try {
        // The lockout now also closes the phase log. Recorded like the
        // timer calls so the ORDER stays visible: the phase log must close
        // after the capture and before the timer is silenced, or the station
        // the team ran out of time on ends up with no summary at all.
        fn.call({
            _runDeferredRoleRekey() {},
            _endPhaseLog() { calls.push('endPhaseLog'); },
            // The REAL writer, not a stub: it only touches localStorage and
            // Date.now, both of which the harness supplies, so lifting it
            // keeps the marker's contents genuinely under test.
            _recordLiveSessionEnded: liftMethod(APP, '_recordLiveSessionEnded'),
            _isPausedLock: liftMethod(APP, '_isPausedLock'),
            _endedByItsClock: liftMethod(APP, '_endedByItsClock'),
            // The end's capture, now its own method (any page, any clock).
            _captureAtLessonEnd: liftMethod(APP, '_captureAtLessonEnd'),
            _isDemoMode: () => false,
            _liveSession: { sessionId: 'sess-1' },
            _liveClassId: 'class-1',
        }, (lockedAt === undefined && endTime === undefined) ? null : { lockedAt, endTime, state, endedReason, liveStartTimeMs, durationMs });
    } finally {
        globalThis.window = savedWindow;
        globalThis.localStorage = savedStorage;
        globalThis.document = savedDoc;
        globalThis.MV_LIVE_ENDED_KEY = savedKey;
    }
    return calls;
}

const START = Date.now() - 12 * 60 * 1000;   // the lesson runs: a pause is one only until its time is up
const DURATION = 40 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

test('the auto-lock at the deadline takes the timer\'s capture first', () => {
    // The hub's setTimeout fires at exactly liveStart + duration.
    const calls = lockRun({
        lockedAt: iso(START + DURATION), liveStartTimeMs: START, durationMs: DURATION,
    });
    // A later change inserted the phase-log close between the two. The guarantee the
    // test exists for is unchanged and is asserted directly: the capture must
    // come before the stop that would silence it forever.
    assert.deepEqual(calls.slice(0, 3), ['handleExpiration', 'endPhaseLog', 'stop'],
        'capture BEFORE the stop that would silence it forever');
    assert.ok(calls.indexOf('handleExpiration') < calls.indexOf('stop'));
    assert.ok(calls.indexOf('endPhaseLog') < calls.indexOf('stop'),
        'and the phase log closes while the timer can still say when');
});

test('a lock a few seconds late is still the deadline', () => {
    // A Firestore round trip is not a different event.
    const calls = lockRun({
        lockedAt: iso(START + DURATION + 3500), liveStartTimeMs: START, durationMs: DURATION,
    });
    assert.ok(calls.includes('handleExpiration'));
});

test('a mid-lesson manual Lock does NOT file everyone\'s draft', () => {
    // The teacher stopping the class early is not the end of the session; the
    // team's half-written report is not their answer.
    const calls = lockRun({
        lockedAt: iso(START + 10 * 60 * 1000), liveStartTimeMs: START, durationMs: DURATION,
    });
    assert.ok(!calls.includes('handleExpiration'), 'no capture');
    assert.ok(calls.includes('stop'), 'but the lock still goes up');
    assert.ok(calls.includes('modal'));
});

test('the teacher\'s End mid-lesson hands the team\'s report in, named as an End', () => {
    // End finishes the lesson: a filled but unsent report is handed in as it
    // stands, the way the deadline hands it in, before the timer is silenced.
    // Before, the team's work was lost at End.
    const calls = lockRun({
        state: 'ended', endTime: iso(START + 10 * 60 * 1000), liveStartTimeMs: START, durationMs: DURATION,
    });
    assert.ok(calls.includes('handleExpiration:teacher-end'), 'capture, with the End named');
    assert.ok(calls.indexOf('handleExpiration:teacher-end') < calls.indexOf('stop'), 'before the stop');
});

test('a session ended because another one started hands nothing in', () => {
    const calls = lockRun({
        state: 'ended', endedReason: 'superseded', endTime: iso(START + 10 * 60 * 1000),
        liveStartTimeMs: START, durationMs: DURATION,
    });
    assert.ok(!calls.some(c => c.startsWith('handleExpiration')), 'no capture');
    assert.ok(calls.includes('stop'), 'but the lock still goes up');
});

test('an End after the device\'s own tick expired does nothing twice', () => {
    const calls = lockRun({
        state: 'ended', endTime: iso(START + 10 * 60 * 1000), liveStartTimeMs: START, durationMs: DURATION,
        expiredShown: true,
    });
    assert.ok(!calls.some(c => c.startsWith('handleExpiration')), 'no second capture');
});

test('a device whose own tick already expired does nothing twice', () => {
    // handleExpiration is one-shot via warnings.expiredShown; taking it again
    // would double-submit.
    const calls = lockRun({
        lockedAt: iso(START + DURATION), liveStartTimeMs: START, durationMs: DURATION,
        expiredShown: true,
    });
    assert.ok(!calls.includes('handleExpiration'));
});

test('a stopped clock still gets the end\'s capture, once', () => {
    // Rewritten on purpose (Codex QA on 81b3c3d). This pin said a stopped
    // timer got no capture at the lock. But the clock is stopped wherever the
    // Recorder is not on a running station: back from the AR view, after a
    // reload, on Team Setup after browser Back. A filled report stayed
    // unsent there while the page said the work was saved. The capture is
    // one-shot by warnings.expiredShown, not by the running clock.
    const calls = lockRun({
        lockedAt: iso(START + DURATION), liveStartTimeMs: START, durationMs: DURATION,
        isRunning: false,
    });
    assert.ok(calls.includes('handleExpiration'));
    const again = lockRun({
        lockedAt: iso(START + DURATION), liveStartTimeMs: START, durationMs: DURATION,
        isRunning: false, expiredShown: true,
    });
    assert.ok(!again.some((c) => c.startsWith('handleExpiration')), 'never a second time');
});

test('no locking doc means no capture, never a guess', () => {
    // Without the teacher's timestamps there is nothing to compare, and the
    // student's own clock must not decide. The lock still goes up.
    const calls = lockRun({});
    assert.ok(!calls.includes('handleExpiration'));
    assert.ok(calls.includes('stop') && calls.includes('modal'));
});

test('the lockout drops the live cache AND records the ending', () => {
    // Deleting the cache is right — a device whose tab closed before the hub
    // locked must not keep a spent window that refuses every later solo run —
    // but the cache was also the only evidence the lesson had happened, so
    // the reload straight afterwards re-entered it on a fresh 45:00.
    lockRun({ lockedAt: iso(START + DURATION), liveStartTimeMs: START, durationMs: DURATION });
    assert.equal(lastLockStore.get('marsvet-live-cache'), undefined, 'the cache is gone');
    const m = JSON.parse(lastLockStore.get('marsvet-live-session-ended'));
    assert.equal(m.sessionId, 'sess-1', 'and the ending names the lesson it ended');
    assert.equal(m.classId, 'class-1');
    assert.ok(m.endedAt > 0, 'with a timestamp, because the marker expires');
});

test('a manual mid-lesson Lock records the ending too', () => {
    // No capture is taken (the draft is not the team's answer) but the lesson
    // IS over for the device, so the reload must not restart it either.
    const calls = lockRun({
        lockedAt: iso(START + 10 * 60 * 1000), liveStartTimeMs: START, durationMs: DURATION,
    });
    assert.ok(!calls.includes('handleExpiration'), 'still no capture');
    assert.ok(lastLockStore.get('marsvet-live-session-ended'), 'but still an ending');
});

test('a lock with no doc still records the ending', () => {
    // The sessionId falls back to the one the device was following; a null
    // id is fine either way, since the guard never compares ids — it asks the
    // live cache whether a lesson is running NOW.
    lockRun({});
    assert.ok(lastLockStore.get('marsvet-live-session-ended'));
});

test('the deadline comparison goes by the teacher\'s times, and by the device\'s clock only where nobody ended the lesson', () => {
    // A student tablet skewed hours ahead must not lose its class's data, nor
    // take a teacher's End for the clock's. Its own clock has a say only where
    // the teacher's record holds no end: a pause that nobody undid, or a lesson
    // left active, once its time is up.
    const body = code(APP);
    const at = body.indexOf('_lockOutLiveSession(lockedDoc) {');
    assert.ok(at > 0);
    const region = body.slice(at, body.indexOf('showExpirationModal', at));
    assert.ok(!/Date\.now\(\)/.test(region), 'no device clock in the lock-out');
    assert.match(region, /const atDeadline = this\._endedByItsClock\(lockedDoc\);/);
    const END = START + DURATION, HOUR = 60 * 60 * 1000, MINUTE = 60 * 1000;
    const byItsClock = (deviceNow, doc) => {
        const now = Date.now;
        Date.now = () => deviceNow;
        try { return liftMethod(APP, '_endedByItsClock').call({}, doc && { liveStartTimeMs: START, durationMs: DURATION, ...doc }); } finally { Date.now = now; }
    };
    const pause = { state: 'locked', lockedAt: iso(START + MINUTE) };
    assert.equal(byItsClock(END - 3 * HOUR, { state: 'locked', lockedAt: iso(END) }), true, 'a slow device: the lock at the deadline is the end');
    assert.equal(byItsClock(END + 3 * HOUR, { state: 'ended', endTime: iso(START + MINUTE) }), false, 'a fast one: the teacher\'s End stays an End');
    assert.equal(byItsClock(END + 3 * HOUR, { state: 'ended', endedReason: 'superseded', endTime: iso(START + MINUTE) }), false, 'and a lesson that another one replaced files nothing');
    assert.equal(byItsClock(END - MINUTE, pause), false, 'a pause');
    assert.equal(byItsClock(END, pause), true, 'which nobody undid');
    assert.equal(byItsClock(END, { state: 'active' }), true, 'no teacher\'s page was open to lock it');
    assert.equal(byItsClock(END, null), false);
});

test('the snapshot handler passes the locking doc down', () => {
    assert.match(code(APP), /this\._lockOutLiveSession\(newestOnClock\);/);
});

test('the timer chain the capture depends on is still wired', () => {
    // If any link moves, the fix above becomes a no-op — pin the chain, not
    // just our end of it.
    const t = code(TIMER);
    assert.match(t, /if \(!this\.isRunning \|\| !this\.startTime\) return;/, 'tick bails when stopped');
    assert.match(t, /handleExpiration\(reason\) \{\s*this\.warnings\.expiredShown = true;/, 'one-shot');
    assert.match(t, /this\.autoSubmitWriting\(\);/, 'expiration captures the writing');
    assert.match(t, /logEvent\('session_expired_no_submission'/, 'and records an empty one');
});

// ---------------------------------------------------------------------------
// The lock gate and the late-attempt record.
// ---------------------------------------------------------------------------

test('the lock refuses students but not the deadline capture', () => {
    const body = code(APP);
    const at = body.indexOf('window.SessionLock.logLateSubmissionAttempt({');
    assert.ok(at > 0);
    const region = body.slice(at, at + 600);
    assert.match(region, /if \(!isAutoSubmit\) \{\s*window\.SessionLock\.showLockedMessage\(\);\s*return;\s*\}/,
        'only a human late submission is bounced');
});

test('the late-attempt row carries what its caller passed', () => {
    const body = code(LOCK);
    for (const field of ['locationIndex', 'scenarioId', 'isAutoSubmit']) {
        assert.match(body, new RegExp(field + ':'), field + ' reaches the record');
    }
});

test('an auto-submit late attempt is distinguishable from a student one', () => {
    // Without the auto-submit flag the research record cannot tell the timer's
    // own capture from a team trying to sneak work in after the lock.
    const fn = LOCK.slice(LOCK.indexOf('logLateSubmissionAttempt(submissionData) {'));
    const bodyOpen = fn.indexOf('{');
    let depth = 0, end = -1;
    for (let i = bodyOpen; i < fn.length; i++) {
        if (fn[i] === '{') depth++;
        else if (fn[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const logged = [];
    const impl = new Function('submissionData', fn.slice(bodyOpen + 1, end));
    const saved = globalThis.window;
    const savedConsole = globalThis.console;
    globalThis.window = { LA: { isActive: true, logEvent: (t, d) => logged.push([t, d]) } };
    globalThis.console = { warn() {} };
    try {
        impl.call({ currentSessionId: 's1', lockTime: iso(START) }, {
            text: 'two words', locationIndex: 2, scenarioId: 'hvac-w3', isAutoSubmit: true,
        });
    } finally {
        globalThis.window = saved;
        globalThis.console = savedConsole;
    }
    assert.equal(logged.length, 1);
    const [type, data] = logged[0];
    assert.equal(type, 'late_submission_attempt');
    assert.equal(data.isAutoSubmit, true);
    assert.equal(data.locationIndex, 2);
    assert.equal(data.scenarioId, 'hvac-w3');
    assert.equal(data.dataPreview.hasContent, true);
});

test('the write-only late-attempts key is gone, and cleaned up on boot', () => {
    // It was written on every blocked submit and read by nothing — an
    // unbounded array whose unguarded setItem could throw QuotaExceededError
    // out of the path that shows the student why they were blocked.
    const body = code(LOCK);
    assert.ok(!/localStorage\.setItem\('marsvet-late-attempts'/.test(body), 'no writer left');
    assert.match(body, /removeItem\('marsvet-late-attempts'\)/, 'deployed devices are cleared');
});

test('removing the last caller removed the dead helper with it', () => {
    // safeParseStored existed in session-lock.js for that one read. Leaving an
    // unreferenced function behind is the residue the sweep is for — the
    // other copies (hub, student-progress, paper-micro-survey) are live.
    assert.ok(!/function safeParseStored/.test(LOCK));
    assert.ok(!/safeParseStored\(/.test(LOCK));
});

// ---------------------------------------------------------------------------
// The block editor.
// ---------------------------------------------------------------------------

/** Load template-block-editor.js against a DOM stub just rich enough for it. */
function editorRealm() {
    const mkEl = (tag) => {
        const el = {
            tagName: tag, style: {}, dataset: {}, children: [], value: '',
            className: '', textContent: '', type: '', title: '', id: '',
            classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
            appendChild(c) { this.children.push(c); return c; },
            removeChild(c) { this.children = this.children.filter((x) => x !== c); },
            insertBefore(c) { this.children.push(c); return c; },
            addEventListener() {}, removeEventListener() {},
            setAttribute() {}, getAttribute: () => null,
            focus() {}, remove() {},
            get firstChild() { return this.children[0] || null; },
            get nextSibling() { return null; },
            parentNode: null,
        };
        return el;
    };
    const head = mkEl('head');
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, Date, Number, Object, Array, JSON, String, RegExp,
        document: {
            head,
            body: mkEl('body'),
            createElement: mkEl,
            getElementById: () => null,
            querySelector: () => null,
            addEventListener() {},
        },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(TBE, ctx);
    return ctx;
}

const TEMPLATE_A = 'REPORT A\nFault: ___\n[ ] Checked pressure';
const TEMPLATE_B = 'REPORT B\nCustomer: ___\n[ ] Logged the call';

test('resync re-points the editor at newly loaded text', () => {
    const ctx = editorRealm();
    const TBEmod = ctx.window.TemplateBlockEditor;
    assert.equal(typeof TBEmod.resync, 'function', 'the API exists at all');

    const ta = ctx.document.createElement('textarea');
    ta.value = TEMPLATE_A;
    // attach() mounts a wrapper next to the textarea, so it needs a parent.
    ta.parentNode = ctx.document.createElement('div');
    TBEmod.attach(ta);
    const editorCtx = ta.__tbeCtx;
    assert.ok(editorCtx, 'attach exposes its context');

    // The teacher switches to blocks — the only place blocks are read.
    editorCtx.mode = 'blocks';
    editorCtx.blocks = TBEmod.parse(TEMPLATE_A);
    assert.ok(TBEmod.serialize(editorCtx.blocks).includes('REPORT A'));

    // The hub loads another scenario the only way it can: by assignment.
    ta.value = TEMPLATE_B;
    TBEmod.resync(ta);

    const after = TBEmod.serialize(editorCtx.blocks);
    assert.ok(after.includes('REPORT B'), 'rows follow the new scenario');
    assert.ok(!after.includes('REPORT A'), 'and no longer hold the old one');
});

test('resync leaves text mode alone', () => {
    // A teacher who never opened blocks mode must see no behaviour change —
    // and must not have their chosen view switched out from under them.
    const ctx = editorRealm();
    const TBEmod = ctx.window.TemplateBlockEditor;
    const ta = ctx.document.createElement('textarea');
    ta.value = TEMPLATE_A;
    // attach() mounts a wrapper next to the textarea, so it needs a parent.
    ta.parentNode = ctx.document.createElement('div');
    TBEmod.attach(ta);
    const editorCtx = ta.__tbeCtx;
    assert.equal(editorCtx.mode, 'text');
    ta.value = TEMPLATE_B;
    TBEmod.resync(ta);
    assert.equal(editorCtx.mode, 'text');
    // .length, not deepEqual — the array is built inside the vm realm, so its
    // prototype is not the host's and strict deepEqual compares prototypes.
    assert.equal(editorCtx.blocks.length, 0, 'nothing parsed while in text mode');
});

test('resync on an unattached element is a no-op, not a throw', () => {
    const ctx = editorRealm();
    const TBEmod = ctx.window.TemplateBlockEditor;
    TBEmod.resync(ctx.document.createElement('textarea'));
    TBEmod.resync(null);
    TBEmod.resync(undefined);
});

test('the hub calls resync where it loads another scenario', () => {
    // The fix is only real if the one place that reassigns .value says so.
    const at = HUB.indexOf("if (scaffoldHighEl) scaffoldHighEl.value = scaffolding.high?.template || '';");
    assert.ok(at > 0, 'the assignment is still there');
    const region = HUB.slice(at, at + 800);
    assert.match(region, /TemplateBlockEditor\.resync\(scaffoldHighEl\)/);
});
