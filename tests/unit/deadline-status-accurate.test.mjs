/**
 * What the writing deadline told the student.
 *
 * ── The two findings are ONE defect at one chokepoint ────────────────────────
 *
 * handleExpiration() makes two calls, in the order shown:
 *
 *     this.showExpirationNotification();     // "Your work has been saved
 *                                            //  automatically." + fade at 2s
 *     this.onExpire(this.locationIndex);     // …where the submit ACTUALLY happens
 *
 * So the claim was made before the work had been attempted, let alone
 * succeeded, and it was off the screen before the outcome existed. One finding is the
 * first half (it claims a save that may not have happened) and the other is the
 * second (a ~2s toast, no way to react) — the same overlay, the same ordering.
 *
 * Worse, onExpire has two guards that make it do nothing at all: a submit
 * already in flight, and the fail-closed check that refuses to submit for a
 * student who is not on the writing screen. In both cases the student had
 * already been told their work was saved by the deadline.
 *
 * ── On an earlier fix's "no undo": deliberately not added ────────────────────────────
 *
 * The deadline is the study's fixed time-on-task. An undo that let a student
 * keep writing past it would change the manipulation, not fix a bug. What was
 * genuinely broken is a 2-second overlay that vanished before it could be read
 * and before the result was known. It now waits for the outcome, and a FAILURE
 * stays until dismissed — telling a teacher is the recoverable action that
 * actually exists here.
 *
 * ── The 40-minute finding is already fixed earlier ──────────────────────────────────
 *
 * "Session Complete hardcodes 40 minutes for a 45-minute session" is that
 * finding: the earlier header says the copy "said FORTY minutes while `config`
 * has run FORTY-FIVE all along". Verified with guards, not re-fixed.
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

const TIMER = read('ar-app/js/writing-task-timer.js');
const SESSION = read('ar-app/js/session-timer.js');
const APP = read('ar-app/app.js');
const I18N = read('ar-app/js/login-i18n.js');

/** One member of the WritingTaskTimer object literal. */
function member(sig) {
    const at = TIMER.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let i = TIMER.indexOf('(', at), parens = 0;
    for (; i < TIMER.length; i++) {
        if (TIMER[i] === '(') parens++;
        else if (TIMER[i] === ')') { parens--; if (parens === 0) break; }
    }
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    for (i = TIMER.indexOf('{', i); i < TIMER.length; i++) {
        const c = TIMER[i], next = TIMER[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return TIMER.slice(at, i + 1).trim();
}

/** The real notification + settle pair, over a stub DOM. */
function overlay() {
    const nodes = [];
    const mk = () => {
        const el = {
            className: '', innerHTML: '', style: {}, _kids: {}, _removed: false,
            _listeners: [],
            querySelector(sel) {
                const id = sel.replace('#', '');
                if (!/writing-timer-(status|dismiss)/.test(id)) return null;
                return (this._kids[id] || (this._kids[id] = {
                    textContent: '', style: {},
                    addEventListener: (t, fn) => { el._listeners.push(fn); },
                }));
            },
            remove() { this._removed = true; },
        };
        return el;
    };
    const timers = [];
    const src = [member('showExpirationNotification() {'), member('settleExpiry(ok, reason) {')].join(',\n');
    const obj = new Function('document', 'window', 'setTimeout', 'clearTimeout',
        'return ({ _expiryNotice: null, _expiryBackstop: null,\n' + src + '\n})')(
        { createElement: () => { const e = mk(); nodes.push(e); return e; },
          body: { appendChild: () => {} } },
        { i18nT: (k, d) => d },
        (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        (id) => { if (id) timers[id - 1] = null; });
    return {
        t: obj,
        node: () => nodes[nodes.length - 1],
        status: () => nodes[nodes.length - 1].querySelector('#writing-timer-status').textContent,
        dismissShown: () => nodes[nodes.length - 1].querySelector('#writing-timer-dismiss').style.display === '',
        clickDismiss: () => nodes[nodes.length - 1]._listeners.forEach((f) => f()),
        timers,
        fireAll: () => timers.forEach((t, i) => { if (t) { timers[i] = null; t.fn(); } }),
    };
}

// ---------------------------------------------------------------------------
// The overlay no longer asserts a save it cannot know about.
// ---------------------------------------------------------------------------

test('the opening message claims nothing', () => {
    // The finding. The toast said "Your work has been saved automatically." before
    // the submit had even been attempted.
    const o = overlay();
    o.t.showExpirationNotification();
    // The opening copy comes from the template, so it lives in innerHTML —
    // only settleExpiry() writes textContent. Asserting on the status node
    // here read an empty string and would have passed for any opening
    // message at all, including the old one.
    assert.match(o.node().innerHTML, /Sending your team/);
    assert.ok(!/saved automatically/i.test(o.node().innerHTML),
        'the overlay must not open by asserting a save');
    assert.ok(!/has been saved/i.test(o.node().innerHTML));
});

test('a successful submit says so', () => {
    const o = overlay();
    o.t.showExpirationNotification();
    o.t.settleExpiry(true, 'submitted');
    assert.match(o.status(), /was sent/);
});

test('a FAILED submit says the work did not go', () => {
    const o = overlay();
    o.t.showExpirationNotification();
    o.t.settleExpiry(false, 'failed');
    assert.match(o.status(), /could NOT be sent/);
    assert.match(o.status(), /Tell your teacher/);
});

test('the draft-only case distinguishes saved from sent', () => {
    // The fix refuses to submit for an absent student, so nothing is filed — but
    // the autosave DID happen. That distinction is exactly what the old
    // "saved automatically" line blurred.
    const o = overlay();
    o.t.showExpirationNotification();
    o.t.settleExpiry(true, 'draft');
    assert.match(o.status(), /saved on the device/);
    assert.match(o.status(), /not sent as your team response/);
});

// ---------------------------------------------------------------------------
// It stays long enough to matter, and a failure has to be acknowledged.
// ---------------------------------------------------------------------------

test('nothing auto-dismisses before the outcome is known', () => {
    // The finding: a ~2 second fade, started before onExpire had run.
    const o = overlay();
    o.t.showExpirationNotification();
    const short = o.timers.filter((t) => t && t.ms <= 5000);
    assert.deepEqual(short, [], 'no short dismissal timer may be armed on open');
});

test('a failure does not disappear on its own', () => {
    const o = overlay();
    o.t.showExpirationNotification();
    o.t.settleExpiry(false, 'failed');
    o.fireAll();
    assert.equal(o.node()._removed, false, 'a failed deadline must stay on screen');
    assert.ok(o.dismissShown(), 'and must offer a way to acknowledge it');
});

test('dismissing a failure closes it', () => {
    const o = overlay();
    o.t.showExpirationNotification();
    o.t.settleExpiry(false, 'failed');
    o.clickDismiss();
    assert.equal(o.node()._removed, true);
});

test('a success closes itself, but not in two seconds', () => {
    const o = overlay();
    o.t.showExpirationNotification();
    o.t.settleExpiry(true, 'submitted');
    const auto = o.timers.filter(Boolean).find((t) => t.ms >= 3000);
    assert.ok(auto, 'a success should still clear itself eventually');
    assert.ok(auto.ms >= 3000, 'but long enough to read: ' + auto.ms + 'ms');
});

test('an unsettled deadline is not a permanent modal', () => {
    // A handler that neither resolves nor throws should be impossible — but a
    // student trapped under a full-screen overlay is the worst outcome here,
    // so there is a backstop, and it reports honestly rather than claiming
    // success.
    const o = overlay();
    o.t.showExpirationNotification();
    const backstop = o.timers.filter(Boolean).find((t) => t.ms >= 10000);
    assert.ok(backstop, 'no backstop is armed');
    backstop.fn();
    assert.match(o.status(), /could not confirm/i);
    assert.ok(o.dismissShown());
});

test('settling twice is harmless', () => {
    // The guards and the backstop can both fire in an unlucky order.
    const o = overlay();
    o.t.showExpirationNotification();
    o.t.settleExpiry(true, 'submitted');
    const first = o.status();
    o.t.settleExpiry(false, 'failed');
    assert.equal(o.status(), first, 'the first outcome wins');
});

test('settling with nothing open does nothing', () => {
    const o = overlay();
    o.t.settleExpiry(false, 'failed');   // must not throw
});

// ---------------------------------------------------------------------------
// The wiring — every path out of onExpire reports.
// ---------------------------------------------------------------------------

test('all four onExpire paths settle', () => {
    const at = APP.indexOf('onExpire: async (locationIndex) => {');
    assert.notEqual(at, -1, 'the handler moved');
    const body = APP.slice(at, APP.indexOf('\n            });', at));
    assert.match(body, /if \(this\._submitting\) \{ settle\(true, 'inflight'\); return; \}/);
    assert.match(body, /if \(!this\._writingScreenIsUp\(\)\) \{ settle\(true, 'draft'\); return; \}/);
    assert.match(body, /await this\.submitWritingTask\(true\);\s*\n\s*settle\(true, 'submitted'\);/);
    assert.match(body, /settle\(false, 'failed'\);/);
    // No `return` may escape without settling.
    const returns = (body.match(/return;/g) || []).length;
    const settles = (body.match(/settle\(/g) || []).length;
    assert.ok(settles >= returns, 'a path returns without reporting: ' + settles + ' settles vs ' + returns + ' returns');
});

test('the settle helper can never break the handler', () => {
    // It runs inside the deadline path; a throw here would take the submit
    // with it, which is the opposite of the point.
    const at = APP.indexOf('const settle = (ok, reason) => {');
    assert.notEqual(at, -1);
    assert.match(APP.slice(at, at + 600), /catch \(e\) \{/);
});

test('the notification still fires BEFORE the submit', () => {
    // Deliberate: the student must know the deadline hit immediately. What
    // changed is that the overlay no longer states an outcome at that point.
    const src = member('handleExpiration() {');
    assert.ok(src.indexOf('showExpirationNotification()') < src.indexOf('this.onExpire('),
        'the deadline must be announced at once');
});

test('every message ships in EN and EL', () => {
    for (const k of ['submitting', 'submitted', 'inflight', 'draftOnly', 'failed', 'unknown', 'dismiss']) {
        const at = I18N.indexOf("'writing.timer." + k + "':");
        assert.notEqual(at, -1, k + ' is not defined');
        const entry = I18N.slice(at, I18N.indexOf('},', at) + 2);
        assert.match(entry, /en: '/, k + ' needs English');
        assert.match(entry, /el: '/, k + ' needs Greek');
        assert.match(entry, /[Ͱ-Ͽ]/, k + "'s Greek is not Greek");
    }
});

// ---------------------------------------------------------------------------
// Already fixed earlier. Verified, not re-fixed.
// ---------------------------------------------------------------------------

test('no student-facing copy states a session length', () => {
    // The earlier fix. The numbers live in config; restating them is what let them
    // drift 40-vs-45 in the first place.
    const shown = SESSION.match(/this\._t\([^)]*\)/g) || [];
    for (const s of shown) {
        assert.ok(!/\b(40|45)\b/.test(s), 'student-facing copy names a duration: ' + s);
    }
});

test('and the config is still the single source', () => {
    assert.match(SESSION, /totalDuration: 45 \* 60 \* 1000/);
    assert.match(SESSION, /autoSubmitAt: 45 \* 60 \* 1000/);
    // A live session overrides it, which is the other reason no number may be
    // written into the copy.
    assert.match(SESSION, /startShared/);
});
