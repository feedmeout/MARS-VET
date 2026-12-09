/**
 * The app told students the session was 40 minutes while running 45.
 *
 * config has said 45 all along:
 *
 *     totalDuration: 45 * 60 * 1000,
 *     warningAt:     40 * 60 * 1000,
 *     criticalAt:    44 * 60 * 1000,
 *     autoSubmitAt:  45 * 60 * 1000,
 *
 * but the module header described a "40-minute session" with warnings at 35
 * and 39, and two student-facing strings said so out loud:
 *
 *     'Your 40-minute session has ended.' / 'Η 40λεπτη συνεδρία σας έληξε.'
 *     'Your previous 40-minute session has already ended.'
 *
 * A student watched the clock go past 40 and had no way to tell whether the
 * app was broken or they were — on the screen that decides whether their work
 * is submitted. The Greek carried the wrong number too, so it was wrong in
 * both languages.
 *
 * The numbers are removed rather than corrected to 45. Restating a duration
 * next to the config that owns it is exactly what let them drift, and a live
 * session overrides totalDuration with the teacher's chosen length anyway
 * (startShared), so ANY fixed number in that copy is wrong for those sessions.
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
const TIMER = read('ar-app/js/session-timer.js');
const APP = read('ar-app/app.js');

test('no student-facing string claims a 40-minute session', () => {
    // The finding, in both languages.
    assert.ok(!/40-minute session/.test(TIMER));
    assert.ok(!/40λεπτη συνεδρία/.test(TIMER));
});

test('the expiry copy still says the session ended', () => {
    // Removing a wrong number must not remove the message.
    // The Greek speaks to the student in the singular since 2 Dec 2026.
    assert.match(TIMER, /this\._t\('Your session has ended\.', 'Το μάθημά σου τελείωσε\.'\)/);
    assert.match(TIMER, /this\._t\('Your previous session has already ended\.', 'Το προηγούμενο μάθημά σου έχει ήδη τελειώσει\.'\)/);
});

test('the config it contradicted is unchanged', () => {
    // The row is about the COPY. Changing the durations would be a research
    // decision about how long a session is, which is not a copy fix.
    assert.match(TIMER, /totalDuration: 45 \* 60 \* 1000,/);
    assert.match(TIMER, /warningAt: 40 \* 60 \* 1000,/);
    assert.match(TIMER, /criticalAt: 44 \* 60 \* 1000,/);
    assert.match(TIMER, /autoSubmitAt: 45 \* 60 \* 1000,/);
});

test('the header points at config instead of restating it', () => {
    // Restating is what let them drift. A reader who wants the number now
    // has to look at the one place that has it.
    assert.match(TIMER, /Durations come from `config` below/);
    assert.ok(!/Manages the 40-minute session countdown/.test(TIMER));
    assert.ok(!/- 35 minutes \(5 min warning\)/.test(TIMER));
    assert.ok(!/- 39 minutes \(1 min warning\)/.test(TIMER));
});

test('and says why a fixed number could never be right', () => {
    // startShared replaces totalDuration with the teacher's chosen length, so
    // even "45" would be wrong for every live session.
    assert.match(TIMER, /A live session overrides totalDuration with the teacher's chosen length/);
    assert.match(TIMER, /if \(typeof durationMs === 'number' && durationMs > 0\) \{\s*\n\s*this\.config\.totalDuration = durationMs;/);
});

test('the stale inline comments went too', () => {
    // They are how the wrong number gets restored by someone "fixing" a
    // mismatch in the other direction.
    assert.ok(!/at 40 minutes elapsed/.test(TIMER));
    assert.ok(!/at the 40-minute mark/.test(TIMER));
    assert.ok(!/40-minute window/.test(TIMER));
    assert.ok(!/once the 40 minutes are spent/.test(APP));
    assert.ok(!/the moment the 40 minutes elapse/.test(APP));
});

test('the HVAC story content is untouched', () => {
    // scenarios-*.js mentions "40 minutes" too — an air conditioner cooling a
    // room. Nothing to do with the session clock, and rewriting authored
    // scenario prose to satisfy a copy scan would be the real bug.
    // (The 9 Dec 2026 cut shortened the station text that told it; the fact
    // stays in hvac-03's installation record.)
    const hvac = read('ar-app/scenarios-hvac.js');
    assert.match(hvac, /32°C to 24°C in 40 minutes/);
    assert.match(hvac, /32°C σε 24°C σε 40 λεπτά/);
});
