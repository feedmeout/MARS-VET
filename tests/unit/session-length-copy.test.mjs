/**
 * Student-facing copy states no fixed session length.
 *
 * config says 45 minutes (totalDuration 45 * 60 * 1000, warningAt 40, criticalAt 44, autoSubmitAt 45), and a live session
 * overrides totalDuration with the teacher's chosen length (startShared). So no fixed number belongs in the copy
 * ('Your session has ended.' and its Greek equivalent, and the "previous session has already ended" line): a number restated
 * next to the config that owns it drifts, and is wrong for every session whose teacher chose another length. The module
 * header describes the 45-minute session with warnings at 40 and 44.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const TIMER = read('ar-app/js/session-timer.js');
const APP = appSource();

test('no student-facing string claims a 40-minute session', () => {
    // In both languages.
    assert.ok(!/40-minute session/.test(TIMER));
    assert.ok(!/40λεπτη συνεδρία/.test(TIMER));
});

test('the expiry copy still says the session ended', () => {
    // Removing a wrong number must not remove the message.
    // The Greek speaks to the student in the singular.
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
    // (The station text no longer tells it; the fact stays in hvac-03's installation record.)
    const hvac = read('ar-app/scenarios-hvac.js');
    assert.match(hvac, /32°C to 24°C in 40 minutes/);
    assert.match(hvac, /32°C σε 24°C σε 40 λεπτά/);
});
