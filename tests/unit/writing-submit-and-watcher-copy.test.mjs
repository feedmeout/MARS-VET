/**
 * The writing screen seen from the wrong seat.
 *
 * Three of the findings below are about the 2-3 students who are NOT the Recorder. The
 * design is deliberate — one writer, everyone else feeds them what they found
 * — but every surface here was authored from the writer's point of view and
 * then shown to all four devices.
 *
 * ── The submit button did not lock on the tap ─────────────────────────
 *
 * submitWritingTask has a `_submitting` re-entry guard, which looks like it
 * covers the double tap and does not. The manual path's write is deliberately
 * FIRE-AND-FORGET:
 *
 *     const pendingWrite = window.SessionLock.writePendingSubmission({…});
 *     // …no await…
 *
 * so the inner function returns at once and the `finally` clears _submitting
 * immediately. What actually locks the UI is _onPendingSubmissionAppeared,
 * which runs off the Firestore listener — a round trip later. In between, the
 * button sat live: a second tap ran the whole submit again, filing a second
 * pending doc for the same location and popping a second review strip over
 * the first. On a school tablet a double-tap is how children press things.
 *
 * The fix locks on the same tick and, importantly, GIVES THE BUTTON BACK on
 * the branch where the pending flow will never happen — a rejected write
 * never echoes through onSnapshot, so nothing else would ever clear the
 * claim. Locking without that would have traded a double-submit for a dead
 * Submit button.
 *
 * ── A wall of "Not completed" for the teammate who did it right ───────
 *
 * The completion summary prints "Not completed" per location when neither the
 * team docs nor the local copy carry content. The student who gets the worst
 * version of that is a non-Recorder who finished ahead of their team: they
 * never wrote anything locally — by design — and the team docs are not there
 * yet because the Recorder has not submitted. The one teammate who did
 * exactly what their role asked reads a column of failures.
 *
 * ── The Undo-label finding is a DUPLICATE of an earlier finding, and saying so is the deliverable ──
 *
 * "Undo restores the writer's label on a watcher's button" is the recorded finding
 * word for word — its commit message names it: "Undo re-enabled it but
 * hardcoded 'Submit Response', so a watcher's button came back with the
 * writer's label on it." _restoreSubmitButtonAffordance is that fix. Pinned
 * here rather than re-fixed, because a second fix for a fixed row is how a
 * codebase grows two of everything.
 *
 * ── The read-only box told watchers to write in it ────────────────────
 *
 * #team-response is authored with the writer's instruction and shown to
 * everyone. Before the Recorder's first keystroke a watcher met an empty box
 * saying "Work together as a team to complete this writing task" — and could
 * not type a character into it.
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

const APP = read('ar-app/app.js');
const I18N = read('ar-app/js/login-i18n.js');
const INDEX = read('ar-app/index.html');

/** One class method of MARSVETApp, brace-matched past its parameter list. */
function method(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let i = APP.indexOf('(', at), parens = 0;
    for (; i < APP.length; i++) {
        if (APP[i] === '(') parens++;
        else if (APP[i] === ')') { parens--; if (parens === 0) break; }
    }
    let depth = 0, inStr = null, inLine = false, inBlock = false;
    const open = APP.indexOf('{', i);
    for (i = open; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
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
    return APP.slice(at, i + 1).trim();
}

// ---------------------------------------------------------------------------
// The tap locks the button.
// ---------------------------------------------------------------------------

/** The real submitWritingTask wrapper over a stubbed inner + button. */
function submitter({ inner = async () => {}, startDisabled = false } = {}) {
    const btn = { disabled: startDisabled, dataset: {} };
    const app = {
        _submitting: false,
        _inner: inner,
        _log: [],
        async _submitWritingTaskInner(isAuto) { return this._inner(btn, isAuto); },
    };
    const src = method('async submitWritingTask(isAutoSubmit = false) {');
    const fn = new Function('document', 'console', 'return ({\n' + src + '\n})')(
        { getElementById: (id) => (id === 'submit-btn' ? btn : null) },
        { log: (m) => app._log.push(m) });
    app.submitWritingTask = fn.submitWritingTask;
    return { app, btn };
}

test('the button is disabled BEFORE the inner submit runs', async () => {
    // The finding. Not "after the write resolves" and not "when the listener
    // echoes" — on the tap, or the gap is real.
    let seen = null;
    const { app } = submitter({ inner: async (btn) => { seen = btn.disabled; } });
    await app.submitWritingTask();
    assert.equal(seen, true, 'the inner path must already find it locked');
});

test('a submission that reached the pending flow keeps it locked', async () => {
    const { app, btn } = submitter({
        inner: async (b) => { b.disabled = true; b.dataset.pending = 'true'; },
    });
    await app.submitWritingTask();
    assert.equal(btn.disabled, true, 'the review strip owns the button now');
});

test('an auto-submit keeps it locked too', async () => {
    const { app, btn } = submitter({
        inner: async (b) => { b.disabled = true; b.dataset.submitted = 'true'; },
    });
    await app.submitWritingTask(true);
    assert.equal(btn.disabled, true);
});

test('a path that submitted NOTHING hands the button back', async () => {
    // A watcher's Continue, and the hotspot gate's refusal, both return early
    // without submitting. Leaving those disabled would strand the student on a
    // dead button — the bug the fix could have created.
    const { app, btn } = submitter({ inner: async () => {} });
    await app.submitWritingTask();
    assert.equal(btn.disabled, false);
});

test('a THROWING inner still hands the button back', async () => {
    const { app, btn } = submitter({
        inner: async () => { throw new Error('network'); },
    });
    await assert.rejects(() => app.submitWritingTask());
    assert.equal(btn.disabled, false, 'a failed submit must be retryable');
});

test('a button already disabled by something else is left alone', async () => {
    // The role gate and the pending listener both disable it. The submit wrapper
    // must not become a way to re-enable a control they locked.
    const { app, btn } = submitter({ startDisabled: true, inner: async () => {} });
    await app.submitWritingTask();
    assert.equal(btn.disabled, true);
});

test('re-entry while in flight is still refused', async () => {
    // The guard that already worked — the row must not disturb it.
    let calls = 0, release;
    const gate = new Promise((r) => { release = r; });
    const { app } = submitter({ inner: async () => { calls++; await gate; } });
    const a = app.submitWritingTask();
    const b = app.submitWritingTask();      // the double tap
    release();
    await Promise.all([a, b]);
    assert.equal(calls, 1, 'the second tap must not run a second submit');
});

test('and a LATER tap is allowed once nothing claimed the button', async () => {
    let calls = 0;
    const { app } = submitter({ inner: async () => { calls++; } });
    await app.submitWritingTask();
    await app.submitWritingTask();
    assert.equal(calls, 2, 'a genuine retry must still work');
});

// ---------------------------------------------------------------------------
// The wiring the wrapper cannot show.
// ---------------------------------------------------------------------------

test('the pending path claims the button before the fire-and-forget write', () => {
    const src = method('async _submitWritingTaskInner(isAutoSubmit = false) {');
    const iClaim = src.indexOf("pendingBtn.dataset.pending = 'true';");
    const iWrite = src.indexOf('window.SessionLock.writePendingSubmission({');
    assert.ok(iClaim !== -1, 'the pending path never claims the button');
    assert.ok(iClaim < iWrite, 'claiming after the write reopens the gap');
});

test('dataset.pending is the marker the listener already uses', () => {
    // One marker, so the tap-time claim and the listener cannot disagree about
    // who owns the button.
    assert.match(method('_restoreSubmitButtonAffordance() {'), /dataset\.pending = '';/);
});

test('a rejected write releases the button', () => {
    // A rejected write never echoes through onSnapshot, so
    // _onPendingSubmissionAppeared never runs and nothing else would clear the
    // claim. Without the release the fix trades a double-submit for a dead button.
    const src = method('async _submitWritingTaskInner(isAutoSubmit = false) {');
    const at = src.indexOf('const goLocal = (why) => {');
    assert.notEqual(at, -1);
    const body = src.slice(at, src.indexOf('};', at));
    assert.match(body, /this\._restoreSubmitButtonAffordance\(\);/);
    assert.ok(body.indexOf('_restoreSubmitButtonAffordance') < body.indexOf('_localSubmitFallback'),
        'restore before handing off, so the fallback owns a clean button');
});

// ---------------------------------------------------------------------------
// The placeholder matches the seat.
// ---------------------------------------------------------------------------

/** The real placeholder chooser. */
function placeholder(canWrite) {
    const ta = { placeholder: '' };
    const fn = new Function('document', 'window',
        'return ({\n' + method('_applyResponsePlaceholder(canWrite) {') + '\n})')(
        { getElementById: (id) => (id === 'team-response' ? ta : null) },
        { i18nT: (k, d) => d });
    fn._applyResponsePlaceholder(canWrite);
    return ta.placeholder;
}

test('a watcher is not told to complete a task they cannot type into', () => {
    // The finding.
    const p = placeholder(false);
    assert.ok(!/Work together as a team to complete/.test(p));
    assert.match(p, /Recorder writes here/);
});

test('the writer still gets the writing instruction', () => {
    assert.match(placeholder(true), /Work together as a team to complete the writing task/);
});

test('the box still carries the writer text as its authored default', () => {
    // Nothing has run yet on first paint, so the markup default must be the
    // writer's — the gate overwrites it for a watcher.
    assert.match(INDEX, /id="team-response"[^>]*placeholder="Work together as a team/);
});

test('both branches of the role gate set it', () => {
    const src = method('_applyWritingRoleGate() {');
    assert.match(src, /this\._applyResponsePlaceholder\(true\);/);
    assert.match(src, /this\._applyResponsePlaceholder\(false\);/);
    // The writer branch returns early, so its call must precede that return.
    assert.ok(src.indexOf('_applyResponsePlaceholder(true)') < src.indexOf('return;'));
});

test('the watching string exists in EN and EL', () => {
    const at = I18N.indexOf("'writing.teamResponse.watching'");
    assert.notEqual(at, -1, 'the key is not defined');
    const entry = I18N.slice(at, at + 400);
    assert.match(entry, /en: '/);
    assert.match(entry, /el: '/);
});

// ---------------------------------------------------------------------------
// The empty summary explains itself.
// ---------------------------------------------------------------------------

test('the note is shown to a non-writer with an empty location', () => {
    // The fix moved the summary construction into _renderCompletionSummary so the
    // language toggle can retranslate it; the note lives there now.
    const src = method('_renderCompletionSummary(teamTruth) {');
    assert.notEqual(src.indexOf('comp.watcherEmptyNote'), -1,
        'the summary never explains itself');
});

test('it is gated on NOT being the writer', () => {
    const at = APP.indexOf('comp.watcherEmptyNote');
    const before = APP.slice(Math.max(0, at - 1200), at);
    assert.match(before, /if \(!this\._isDesignatedWriter\(\)/,
        'the Recorder seeing "Not completed" is a different and accurate message');
});

test('and on there actually being an empty location', () => {
    // A watcher whose team submitted everything has nothing to explain.
    const at = APP.indexOf('comp.watcherEmptyNote');
    const before = APP.slice(Math.max(0, at - 1200), at);
    assert.match(before, /\.some\(/);
    assert.match(before, /!this\._resolveLocationResponse\(scenarioResponses, idx, teamTruth\)/);
});

test('the note does not contradict the row it explains', () => {
    // "Not completed" stays — it is true. The note says why, and says the
    // quiet part: it is not a mark against the student reading it.
    const at = I18N.indexOf("'comp.watcherEmptyNote'");
    assert.notEqual(at, -1);
    const entry = I18N.slice(at, at + 700);
    assert.match(entry, /en: "/);
    assert.match(entry, /el: '/);
    assert.match(entry, /not a mark against you/);
    assert.match(APP, /comp\.notCompleted', 'Not completed'/, 'the row itself is unchanged');
});

// ---------------------------------------------------------------------------
// Already fixed earlier. Verified, not re-fixed.
// ---------------------------------------------------------------------------

test('Undo restores the button through the ROLE-AWARE path', () => {
    // The watcher-label fix. If it regresses, that defect becomes live again — so the duplicate is
    // recorded with a guard rather than just a note.
    const src = method('_restoreSubmitButtonAffordance() {');
    assert.match(src, /const canWrite = \(typeof this\._isDesignatedWriter === 'function'\)/);
    assert.match(src, /canWrite\s*\?/, 'the label must branch on the role');
    assert.match(src, /'Συνέχεια' : 'Continue'/, 'a watcher gets Continue');
    assert.match(src, /writing\.submitBtn', 'Submit Response'/, 'the writer gets Submit');
});

test('no caller hardcodes the writer label when restoring', () => {
    // The exact shape of the original bug: an Undo handler writing "Submit
    // Response" straight into the button.
    const undone = method('_onPendingSubmissionRemoved(docId, data) {');
    assert.ok(!/innerHTML\s*=\s*['"`][^'"`]*Submit Response/.test(undone),
        'the undo path must go through _restoreSubmitButtonAffordance');
    assert.match(undone, /_restoreSubmitButtonAffordance\(\)/);
});
