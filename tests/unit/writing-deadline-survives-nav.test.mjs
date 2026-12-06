/**
 * The writing deadline handed out a second full window after every AR
 * round trip.
 *
 * The fix made the deadline ABSOLUTE so that leaving the writing screen "costs
 * exactly the time it took": start() resumes the same location's deadline
 * instead of restarting it. But deadlineAt and deadlineLocation are plain
 * in-memory fields, so that only ever survived an in-page showScreen. Every
 * FULL PAGE LOAD reboots the module with deadlineAt null, start() takes the
 * reset branch, and the same location gets a fresh limit.
 *
 * The route is ordinary, not adversarial: writing screen → Back to Station →
 * AR View (openARCameraView ends in window.location.href) → "Begin inspection
 * report" → index.html?resume=ar&writing=1 → showWritingTask → start(). A
 * sticky-URL F5, a crash or a tab restore does the same thing.
 *
 * The module's own note states the stake: "The deadline is the study's fixed
 * time-on-task, so an undo that let a student keep writing past it would
 * change the manipulation, not fix a bug." The route did exactly that,
 * repeatably. Not unlimited — no scenario sets writingTask.timeLimit, so it is
 * showWritingTask's 10-minute default each time — but a team that is running
 * out of time gets another ten minutes for the price of one AR round trip, and
 * nothing records that they did.
 *
 * Both sibling clocks were already hardened against the same navigation:
 * SessionTimer through the live cache and PhaseTimer through its
 * sessionStorage snapshot. The writing-task timer was left in memory.
 *
 * sessionStorage, matching PhaseTimer: a deadline belongs to the tab's
 * lesson, and the next student on a shared classroom tablet must not inherit a
 * countdown.
 *
 * BEHAVIOURAL: the real module is loaded and driven across a simulated reload.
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/js/writing-task-timer.js');
const KEY = 'marsvet-writing-deadline';

/**
 * A fresh page holding the real module. `session` is the sessionStorage that
 * carries across a "reload" — pass the same object to model one tab.
 */
function page(session) {
    const store = session;
    const ctx = {
        window: {},
        document: {
            getElementById: () => null,
            querySelector: () => null,
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} },
                                    appendChild() {}, setAttribute() {}, addEventListener() {} }),
            body: { appendChild() {} },
            addEventListener() {},
            removeEventListener() {},
        },
        sessionStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {},
        JSON, Date, Math, Object, String, Number, Array,
        console: { warn() {}, log() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const T = ctx.window.WritingTaskTimer;
    assert.ok(T, 'the module must export WritingTaskTimer');
    T.createTimerUI = () => {};        // no DOM to build in a test
    return T;
}

const TEN_MIN = 10 * 60 * 1000;

// ── the round trip ───────────────────────────────────────────────────────────

test('a page load does not hand out a second full window', () => {
    const tab = new Map();
    const before = page(tab);
    before.start({ locationIndex: 0, timeLimit: TEN_MIN });
    const deadline = before.deadlineAt;

    // Four minutes of writing, then the AR round trip: a real navigation, so
    // the module is constructed again from scratch.
    const after = page(tab);
    assert.equal(after.deadlineAt, null, 'precondition: a fresh page has no clock');
    after.start({ locationIndex: 0, timeLimit: TEN_MIN });

    assert.equal(after.deadlineAt, deadline,
        'the same station must keep the same deadline across the navigation');
});

test('which means the trip costs the time it took', () => {
    const tab = new Map();
    const before = page(tab);
    before.start({ locationIndex: 0, timeLimit: TEN_MIN });
    // Age the stored deadline by four minutes, as four minutes of AR would.
    const rec = JSON.parse(tab.get(KEY));
    tab.set(KEY, JSON.stringify({ ...rec, deadlineAt: rec.deadlineAt - 4 * 60 * 1000 }));

    const after = page(tab);
    after.start({ locationIndex: 0, timeLimit: TEN_MIN });
    const remainingMin = (after.deadlineAt - Date.now()) / 60000;
    assert.ok(remainingMin > 5.5 && remainingMin < 6.5,
        'expected about six minutes left, got ' + remainingMin.toFixed(1));
});

// ── it must still start a new window when it should ──────────────────────────

test('a DIFFERENT station gets its own full window', () => {
    const tab = new Map();
    const before = page(tab);
    before.start({ locationIndex: 0, timeLimit: TEN_MIN });

    const after = page(tab);
    after.start({ locationIndex: 1, timeLimit: TEN_MIN });
    const remainingMin = (after.deadlineAt - Date.now()) / 60000;
    assert.ok(remainingMin > 9.5, 'station 1 starts fresh, got ' + remainingMin.toFixed(1));
    assert.equal(after.deadlineLocation, 1);
});

test('a spent deadline is not restored as an already-expired one', () => {
    const tab = new Map([[KEY, JSON.stringify({ deadlineAt: Date.now() - 1000, locationIndex: 0 })]]);
    const t = page(tab);
    t.start({ locationIndex: 0, timeLimit: TEN_MIN });
    assert.ok(t.deadlineAt > Date.now(), 'the student must not open a task already out of time');
});

test('finishing the task clears it, so the next visit is fresh', () => {
    const tab = new Map();
    const t = page(tab);
    t.start({ locationIndex: 0, timeLimit: TEN_MIN });
    t.stop();
    assert.equal(tab.has(KEY), false);
    const next = page(tab);
    next.start({ locationIndex: 0, timeLimit: TEN_MIN });
    assert.ok((next.deadlineAt - Date.now()) / 60000 > 9.5);
});

test('unreadable storage just starts a fresh window', () => {
    const tab = new Map([[KEY, '{not json']]);
    const t = page(tab);
    t.start({ locationIndex: 0, timeLimit: TEN_MIN });
    assert.ok(t.deadlineAt > Date.now());
});

test('the in-memory deadline still wins while the page is alive', () => {
    // The original case: an in-page Back and return must not consult storage
    // and must not restart. suspend() keeps the deadline; start() resumes it.
    const tab = new Map();
    const t = page(tab);
    t.start({ locationIndex: 0, timeLimit: TEN_MIN });
    const first = t.deadlineAt;
    t.suspend();
    t.start({ locationIndex: 0, timeLimit: TEN_MIN });
    assert.equal(t.deadlineAt, first);
});

// ── the choice of storage ────────────────────────────────────────────────────

test('session-scoped, so a shared tablet does not inherit a countdown', () => {
    assert.match(SRC, /sessionStorage\.setItem\(this\.DEADLINE_KEY/);
    assert.ok(!/localStorage\.(set|get)Item\(this\.DEADLINE_KEY/.test(SRC),
        'a deadline in localStorage would outlive the tab, and the student');
});

test('the sibling clocks really were hardened first — the asymmetry', () => {
    // If either sibling stops persisting, writing-task-timer.js is no longer the odd
    // one out and the comment above should be reread rather than trusted.
    assert.match(read('ar-app/js/phase-timer.js'), /sessionStorage/);
    assert.match(read('ar-app/js/session-timer.js'), /marsvet-live-cache|localStorage/);
});
