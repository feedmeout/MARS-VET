/**
 * A log nobody bounded, and two warnings a throttled tab skipped.
 *
 * The warnings finding is the one that reaches a student. The warnings required
 * a tick to land inside a 1000ms WINDOW:
 *
 *     if (remaining <= 60000 && remaining > 59000 && !shown)
 *     if (remaining <= 30000 && remaining > 29000 && !shown)
 *
 * tick() runs on a 1000ms setInterval, so the window is exactly one tick wide
 * and any drift misses it. Browsers throttle timers in a hidden tab to one
 * second at best and far less often in practice; a busy device delays them
 * too. So `remaining` steps from 61200 straight to 58900, the window is
 * skipped, and the `_shown` flag guarantees the warning NEVER fires — a
 * student who switched tabs for a moment got no wrap-up warning at all before
 * their work was auto-submitted.
 *
 * The lower bound was doing the job the flag already does. Removing it fires
 * on the first tick at or below the threshold, however late it arrives.
 *
 * `activityLog.push()` with no cap. Both CONSUMERS were bounded and the
 * producer was not — the DOM feed trims to 50, the export slices the last 200,
 * and neither shrinks the array. It grew for as long as the dashboard stayed
 * open, on a page fed by live listeners for every team in the class.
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
const DASH = read('ar-app/teacher-dashboard/dashboard.js');

// Brace-matched, skipping strings and comments.
function extractFunction(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    const body = src.slice(start, i + 1);
    assert.ok(body.length > 60, `extracted ${signature} is suspiciously short`);
    return body;
}

// The real checkWarnings, run against a recorder. Lifted rather than
// reimplemented so the test cannot drift from what ships.
function makeTimer() {
    const body = extractFunction(TIMER, 'checkWarnings(remaining) {');
    const warnings = [];
    const self = {
        _twoMinWarningShown: false,
        _thirtySecWarningShown: false,
        showWarning: (title) => warnings.push(title),
    };
    // Called with `self` as `this`, so the lifted body's `this._shown` flags
    // and `this.showWarning` resolve against the recorder above.
    // eslint-disable-next-line no-new-func
    const fn = new Function(`return function (remaining) { ${body.slice(body.indexOf('{') + 1, -1)} };`)();
    self.checkWarnings = (remaining) => fn.call(self, remaining);
    return { self, warnings };
}

/** Feed a sequence of `remaining` values, as tick() would. */
function run(t, remainings) {
    for (const r of remainings) t.self.checkWarnings(r);
    return t.warnings;
}

test('a tab throttled past the 1-minute window still gets the warning', () => {
    // The finding. A hidden tab's timer is throttled, so no tick lands in
    // (59000, 60000] — the old window.
    const t = makeTimer();
    run(t, [61200, 58900, 57800]);
    assert.equal(t.warnings.length, 1, 'the wrap-up warning must still fire');
    assert.match(t.warnings[0], /1 minute/);
});

test('the OLD window really did drop it — the finding, demonstrated', () => {
    // Establishes the mechanism arithmetically rather than from memory.
    const old = (remaining) => remaining <= 60000 && remaining > 59000;
    assert.equal(old(61200), false);
    assert.equal(old(58900), false, 'the tick skipped straight over the window');
    assert.equal(old(59500), true, 'only an on-time tick ever matched');
});

test('the 30-second warning survives a skip too', () => {
    const t = makeTimer();
    run(t, [61200, 58900, 31500, 28200]);
    assert.deepEqual(t.warnings.map((w) => w.replace(/[^0-9a-z ]/gi, '')),
        ['1 minute remaining', '30 seconds remaining']);
});

test('each warning still fires exactly once', () => {
    // The once-only guarantee was always the flag's job, never the lower
    // bound's. Removing the bound must not turn a warning into a stream.
    const t = makeTimer();
    const ticks = [];
    for (let r = 65000; r > 0; r -= 1000) ticks.push(r);
    run(t, ticks);
    assert.equal(t.warnings.filter((w) => /1 minute/.test(w)).length, 1);
    assert.equal(t.warnings.filter((w) => /30 seconds/.test(w)).length, 1);
});

test('an on-time tick sequence behaves exactly as before', () => {
    // The normal path must be untouched — the fix is for the degraded case.
    const t = makeTimer();
    run(t, [62000, 61000, 60000, 59000, 40000, 30000, 29000, 10000]);
    assert.equal(t.warnings.length, 2);
    assert.match(t.warnings[0], /1 minute/);
    assert.match(t.warnings[1], /30 seconds/);
});

test('no warning fires while there is plenty of time left', () => {
    const t = makeTimer();
    run(t, [300000, 200000, 120000, 61000]);
    assert.deepEqual(t.warnings, []);
});

test('a timer resumed under 30s does not fire both warnings at once', () => {
    // Without the guard, `remaining <= 60000` and `remaining <= 30000` are
    // both true on the same tick and the student gets two beeps together.
    // The one-minute mark is moot by then.
    const t = makeTimer();
    run(t, [25000, 24000, 10000]);
    assert.equal(t.warnings.length, 1);
    assert.match(t.warnings[0], /30 seconds/, 'only the one that is still meaningful');
});

test('a very late first tick still warns rather than staying silent', () => {
    // The extreme of the same failure: a tab backgrounded for the whole
    // writing phase. One warning is right; silence is not.
    const t = makeTimer();
    run(t, [120000, 5000]);
    assert.equal(t.warnings.length, 1);
    assert.match(t.warnings[0], /30 seconds/);
});

test('the one-tick windows are gone from the source', () => {
    // The scan that stops them coming back — over CODE only. The fix's own
    // comment quotes the old condition to explain it, so scanning the raw body
    // flagged the explanation as the defect.
    const body = extractFunction(TIMER, 'checkWarnings(remaining) {')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
    assert.ok(!/remaining > 59000/.test(body), 'the 1-minute window must be gone');
    assert.ok(!/remaining > 29000/.test(body), 'the 30-second window must be gone');
    // And the guards that replaced them are present, so the test is not vacuous.
    assert.match(body, /if \(remaining <= 60000 && !this\._twoMinWarningShown\)/);
    assert.match(body, /if \(remaining <= 30000 && !this\._thirtySecWarningShown\)/);
});

test('the stale header comment was corrected', () => {
    // It said "Warnings at 2 minutes and 30 seconds"; the code has warned at
    // 60s for a while. The `_twoMinWarningShown` field name is the leftover
    // that made the comment believable.
    assert.match(TIMER, /Warnings at 1 minute and 30 seconds remaining/);
    assert.match(TIMER, /_twoMinWarningShown`[\s\S]{0,20}flag name is a leftover/,
        'and the misleading field name is explained rather than left to trap the next reader');
});

// ── The unbounded activity log ─────────────────────────────────────────

test('the activity log is capped', () => {
    const body = extractFunction(DASH, 'addActivityItem(event) {');
    assert.match(body, /const ACTIVITY_LOG_MAX = 500;/);
    assert.match(body, /this\.activityLog\.splice\(0, this\.activityLog\.length - ACTIVITY_LOG_MAX\)/,
        'and trimmed from the FRONT, keeping the newest — which is what both readers use');
});

test('the cap is above what the export reads, so nothing changes for it', () => {
    // The property that makes the cap safe: both consumers see exactly what they
    // saw before. A cap below 200 would silently truncate the exported log.
    const exportSlice = DASH.match(/activityLog: this\.activityLog\.slice\(-(\d+)\)/);
    assert.ok(exportSlice, 'the export must still slice a tail');
    const cap = Number(DASH.match(/const ACTIVITY_LOG_MAX = (\d+);/)[1]);
    assert.ok(cap >= Number(exportSlice[1]),
        `cap ${cap} must not be below the export's ${exportSlice[1]}`);
});

test('the cap behaves — oldest out, newest kept, order preserved', () => {
    // The trim itself, exercised rather than asserted.
    const log = [];
    const MAX = 500;
    const push = (e) => {
        log.push(e);
        if (log.length > MAX) log.splice(0, log.length - MAX);
    };
    for (let i = 0; i < 1200; i++) push(i);
    assert.equal(log.length, MAX);
    assert.equal(log[0], 700, 'the oldest were dropped');
    assert.equal(log[log.length - 1], 1199, 'the newest is retained');
    assert.deepEqual(log.slice(-200), Array.from({ length: 200 }, (_, i) => 1000 + i),
        'and the export still gets a contiguous, ordered tail');
});

test('the DOM feed cap is untouched', () => {
    // The consumer that was already bounded. A fix that changed it would be
    // changing what a teacher sees, which the row does not ask for.
    // addActivityItem now repaints through renderActivityFeed (so the ×N
    // grouping applies as events arrive), and the cap of 50 lives there.
    const body = extractFunction(DASH, 'addActivityItem(event) {');
    assert.match(body, /this\.renderActivityFeed\(\)/);
    const render = extractFunction(DASH, 'renderActivityFeed() {');
    assert.match(render, /const items = listed\.slice\(0, 50\)/, 'the newest 50, after sorting newest first');
});
