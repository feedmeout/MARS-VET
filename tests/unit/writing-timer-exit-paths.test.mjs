/**
 * The writing timer does not outlive the writing task, and a round trip costs only the time it took.
 *
 * suspend() and stop() are different things, because they answer different questions, and collapsing them would let a round trip grant a fresh limit:
 *
 *   suspend()  left the screen, task unfinished: drop the interval and UI, KEEP the deadline
 *   stop()     task over: drop the deadline too
 *
 * The deadline is ABSOLUTE, so coming BACK (start() again) resumes it; it must not reset startTime to now and hand out a full fresh limit, which would let a student farm
 * unlimited writing time by tapping Back and returning (the same shape as the shared clock resetting on every AR round-trip, and just as invisible in the data).
 *
 * "Back to Location" is a bare `onclick="showScreen('ar-screen')"`: ending the task there is what stops the interval ticking against a hidden screen and firing its
 * two-minute and thirty-second warnings at nobody. The off-screen guard in onExpire
 *
 *     if (writingScreen && !writingScreen.classList.contains('active')) return;
 *
 * is false when #writing-screen is MISSING, so the guard is skipped and a submit would proceed for a student who is not there: fail-open, on the one path whose mistake
 * is unrecoverable. And a non-recorder (a watcher) never goes through submitWritingTask: they advance straight through proceedAfterWriting, so their timer must be stopped
 * there, not run on into the next location.
 *
 * Behavioural: the real timer module is loaded in a VM realm with a stubbed DOM and a controllable clock, so the assertions are about how much time a student has left.
 *
 * The app starts no report clock, so the module's suspend/stop pins hold for a module the app only stops. It has no expiry handler; the screen predicate stays, failing
 * closed, for the phase notices.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const APP = read('ar-app/app.js');
const TIMER_SRC = read('ar-app/js/writing-task-timer.js');
const INDEX = read('ar-app/index.html');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real timer, with a stubbed DOM and a clock the test drives. */
function timer() {
    let now = Date.parse('2026-05-01T10:00:00Z');
    const el = () => ({
        parentElement: null,
        style: {},
        remove() {},
        querySelector: () => ({ style: {}, textContent: '' }),
        appendChild() {},
        insertBefore() {},
        firstChild: null,
        classList: { add() {}, remove() {}, contains: () => false },
    });
    const doc = {
        addEventListener() {},
        querySelector: () => el(),
        getElementById: () => el(),
        createElement: () => el(),
        body: el(),
    };
    const ctx = {
        document: doc,
        window: {},
        console: { log() {}, warn() {}, error() {} },
        setInterval: () => 1,
        clearInterval() {},
        setTimeout: () => 1,
        clearTimeout() {},
        Math, JSON, Object, Array, String, Number, isFinite,
        Date: Object.assign(function () { return new Date(now); }, {
            now: () => now,
            parse: Date.parse,
        }),
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(TIMER_SRC, ctx);
    return {
        T: ctx.window.WritingTaskTimer,
        advance: (ms) => { now += ms; },
        at: () => now,
    };
}

const MIN = 60 * 1000;

// ---------------------------------------------------------------------------
// The round trip must not hand out a fresh limit.
// ---------------------------------------------------------------------------

test('leaving and returning RESUMES the deadline, it does not reset it', () => {
    // Resuming, not resetting. Ten minutes granted,
    // four spent, a trip to the location — six left, not ten.
    const { T, advance } = timer();
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    advance(4 * MIN);
    T.suspend();                                   // "Back to Location"
    advance(1 * MIN);                              // reading the scene
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    assert.equal(T.getRemaining(), 5 * MIN,
        'the deadline is absolute — the trip costs the time it took');
});

test('bouncing repeatedly cannot farm more time', () => {
    // The exploit, stated as one. Ten trips must not mean ten fresh limits.
    const { T, advance } = timer();
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    for (let i = 0; i < 10; i++) {
        advance(30 * 1000);
        T.suspend();
        T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    }
    assert.equal(T.getRemaining(), 5 * MIN, 'five minutes spent is five minutes gone');
});

test('a DIFFERENT location starts a fresh deadline', () => {
    // The half that must not be lost: each location gets its own full limit.
    const { T, advance } = timer();
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    advance(9 * MIN);
    T.suspend();
    T.start({ timeLimit: 10 * MIN, locationIndex: 1 });
    assert.equal(T.getRemaining(), 10 * MIN);
});

test('an already-spent deadline starts fresh rather than expiring instantly', () => {
    // Returning to a location whose window elapsed while away must not
    // force-submit on arrival — the same trap the fix corrected for the shared clock.
    const { T, advance } = timer();
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    T.suspend();
    advance(30 * MIN);
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    assert.equal(T.getRemaining(), 10 * MIN);
});

test('suspend KEEPS the deadline, stop DROPS it', () => {
    // The distinction the whole fix rests on.
    const { T, advance } = timer();
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    advance(4 * MIN);
    T.suspend();
    assert.ok(typeof T.deadlineAt === 'number', 'suspend must keep the deadline');
    T.stop();
    assert.equal(T.deadlineAt, null, 'stop must drop it');
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    assert.equal(T.getRemaining(), 10 * MIN, 'and the next visit is a fresh limit');
});

test('suspend really does clear the interval', () => {
    // An interval ticking against a hidden screen is a leak, and it kept
    // firing warnings at nobody.
    const { T } = timer();
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    assert.notEqual(T.currentTimerId, null);
    T.suspend();
    assert.equal(T.currentTimerId, null);
    assert.equal(T.isRunning, false);
});

test('start() is still idempotent — no double interval', () => {
    // start() calls suspend() first. Two live intervals would double the tick
    // rate and fire the expiry twice.
    const { T } = timer();
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    const first = T.currentTimerId;
    T.start({ timeLimit: 10 * MIN, locationIndex: 0 });
    assert.notEqual(T.currentTimerId, null);
    assert.equal(typeof first, typeof T.currentTimerId);
    assert.equal(T.isRunning, true);
});

// ---------------------------------------------------------------------------
// Wiring — the exit paths that never stopped it.
// ---------------------------------------------------------------------------

test('leaving the writing screen suspends the timer', () => {
    const c = code(APP);
    assert.match(c, /screenId !== 'writing-screen' && window\.WritingTaskTimer/);
    assert.match(c, /window\.WritingTaskTimer\.suspend\(\);/);
});

test('it suspends AFTER the class flip, and only when leaving', () => {
    const c = code(APP);
    const flip = c.indexOf("screen.classList.add('active');");
    const susp = c.indexOf("screenId !== 'writing-screen'", flip);
    assert.ok(flip !== -1 && susp !== -1 && susp > flip);
    assert.ok(susp - flip < 900, 'and directly after it');
});

test('the Back button is still a bare showScreen — which is the point', () => {
    // The fix deliberately does NOT edit the inline handler. Covering it in
    // showScreen catches every other way off the screen too, including ones
    // added later.
    const at = INDEX.indexOf('data-i18n="writing.backToLocation"');
    assert.notEqual(at, -1, 'the Back to Location button is gone');
    const tag = INDEX.slice(INDEX.lastIndexOf('<button', at), at);
    assert.match(tag, /data-on-click="showScreen\('ar-screen'\)"/);
});

test('proceedAfterWriting stops the timer for EVERY exit', () => {
    // A non-recorder never goes through submitWritingTask, so their timer ran
    // on into the next location. The function is the single funnel out of the writing
    // step — recorder after a submit, watcher on Continue, feedback Continue.
    const c = code(APP);
    const at = c.indexOf('async proceedAfterWriting() {');
    assert.notEqual(at, -1);
    const head = c.slice(at, at + 700);
    assert.match(head, /window\.WritingTaskTimer\.stop\(\);/);
});

test('it stops rather than suspends — the task is over', () => {
    // A suspend here would carry the deadline into a later revisit of the same
    // location, so a student returning to fix a report would find no time.
    const c = code(APP);
    const at = c.indexOf('async proceedAfterWriting() {');
    const head = c.slice(at, at + 700);
    assert.ok(!/WritingTaskTimer\.suspend\(\)/.test(head));
});

test('the submit path still stops it too', () => {
    // proceedAfterWriting covers everything, but the submit stops earlier —
    // the fix needs it stopped BEFORE the review modal suspends on an await.
    const c = code(APP);
    assert.ok((c.match(/window\.WritingTaskTimer\.stop\(\);/g) || []).length >= 3,
        'submit paths and proceedAfterWriting must all stop it');
});

// ---------------------------------------------------------------------------
// The expiry guard, and its direction.
// ---------------------------------------------------------------------------

test('the expiry guard FAILS CLOSED', () => {
    // It read `writingScreen && !writingScreen.classList…`, which a missing
    // element makes false — skipping the guard and force-submitting for a
    // student who was not there.
    const at = APP.indexOf('_writingScreenIsUp() {');
    assert.notEqual(at, -1);
    const body = APP.slice(at, APP.indexOf('\n    }', at));
    assert.match(body, /return !!\(el && el\.classList\.contains\('active'\)\);/);
    assert.match(body, /catch \(e\) \{\s*return false;/);
});

test('it is a SEPARATE predicate from _writingTaskInProgress, on purpose', () => {
    // Opposite polarities. _writingTaskInProgress guards a role CLAIM and must
    // answer "yes" when it cannot tell; _writingScreenIsUp guards an AUTO-SUBMIT and must
    // answer "no". One predicate would silently pick a wrong default for one
    // of them.
    const upAt = APP.indexOf('_writingScreenIsUp() {');
    const inProgAt = APP.indexOf('_writingTaskInProgress() {');
    assert.notEqual(inProgAt, -1, 'the claim predicate must still exist');
    assert.notEqual(upAt, inProgAt);
    const inProg = APP.slice(inProgAt, APP.indexOf('\n    }', inProgAt));
    assert.match(inProg, /catch \(e\) \{\s*\n?\s*return true;/,
        'the claim predicate must still fail SAFE in its own direction');
});

test('no expiry handler is left to call it', () => {
    // The report is untimed, so there is no onExpire guarding an auto-submit
    // with the predicate. A handler left behind could not be reached and would only rot.
    const c = code(APP);
    assert.equal(c.search(/onExpire:\s*async\s*\(locationIndex\)\s*=>\s*\{/), -1);
    // The predicate's remaining caller: the writing phase's "now" notice.
    assert.match(c, /if \(at === phases\.length - 1 && this\._writingScreenIsUp\(\)\) return '';/);
});
