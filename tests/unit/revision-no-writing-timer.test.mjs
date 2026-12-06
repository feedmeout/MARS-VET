/**
 * The read-only revision screen still armed the 10-minute writing timer.
 *
 * The fix made revision read-only: showWritingTask locks the surfaces and renders
 * the answer mirror when _revisionReadOnly(), and _submitWritingTaskInner
 * refuses with a toast ("nothing is submitted"). But the WritingTaskTimer.start
 * call sat AFTER that branch and ran unconditionally, so a revising student
 * got a countdown chip on an untimed review, and ten minutes later:
 *
 *   handleExpiration → blocking "Time's Up! / Sending your team's response…"
 *   onExpire         → _submitting is false, the writing screen is up, so
 *                      await submitWritingTask(true) — whose body returns
 *                      right after _showRevisionRefusal() without throwing —
 *                      then settle(true, 'submitted')
 *   overlay          → "Your team's response was sent."
 *
 * Two overlays telling the opposite of the truth at once, on the screen whose
 * purpose is untimed review (_startSessionClock: "revision is untimed").
 *
 * Fixed in showWritingTask: the timer is not started in revision, and any
 * deadline parked in sessionStorage for the location is dropped there so a
 * resume cannot bring it back. Nothing else on the branch changed — the
 * read-only lock and the answer mirror are exactly as the fix left them, and
 * revision-is-read-only.test.mjs still pins them.
 *
 * Fails against the unmodified tree: 2 of 4 (cases 3 and 4 pin what must
 * stay, and passed before as well).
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

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** showWritingTask, from its signature to its matching brace (quote-aware). */
function methodBody(signature) {
    const start = APP.indexOf('\n    ' + signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    let i = start + 5 + signature.length - 1;
    let depth = 0, inStr = null;
    for (; i < APP.length; i++) {
        const c = APP[i], n = APP[i + 1];
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && n === '/') { i = APP.indexOf('\n', i); continue; }
        if (c === '/' && n === '*') { i = APP.indexOf('*/', i) + 1; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) return APP.slice(start + 5, i + 1); }
    }
    assert.fail(`unbalanced braces extracting ${signature}`);
}

const SHOW = code(methodBody('showWritingTask() {'));

test('case 1: the writing timer is not started on the revision screen', () => {
    assert.match(SHOW, /if \(window\.WritingTaskTimer && !this\._revisionReadOnly\(\)\) \{/,
        'WritingTaskTimer.start must be gated on not being in revision');
    const startAt = SHOW.indexOf('window.WritingTaskTimer.start({');
    assert.notEqual(startAt, -1, 'the live path still starts the timer');
    const guardAt = SHOW.indexOf('if (window.WritingTaskTimer && !this._revisionReadOnly()) {');
    assert.ok(guardAt !== -1 && guardAt < startAt && startAt - guardAt < 400,
        'the guard is the condition immediately enclosing start()');
});

test('case 2: the revision branch drops any parked deadline', () => {
    const revAt = SHOW.indexOf('if (this._revisionReadOnly()) {');
    assert.notEqual(revAt, -1);
    const branch = SHOW.slice(revAt, SHOW.indexOf('window.WritingTaskTimer.start({', revAt));
    assert.match(branch, /window\.WritingTaskTimer\.stop\(\)/,
        'stop() must run inside the revision branch, before any start() could');
});

test('case 3: the read-only lock and answer mirror are still on that branch', () => {
    assert.match(SHOW, /if \(this\._revisionReadOnly\(\)\) \{[\s\S]{0,200}?_setWritingSurfacesReadOnly\(true\)/);
    assert.match(SHOW, /this\._renderRevisionAnswers\(location\);/);
});

test('case 4: the expiry handler still settles a real submit as "submitted"', () => {
    // The live path is untouched: the overlay's outcome line depends on it.
    assert.match(SHOW, /await this\.submitWritingTask\(true\);\s*settle\(true, 'submitted'\);/);
});
