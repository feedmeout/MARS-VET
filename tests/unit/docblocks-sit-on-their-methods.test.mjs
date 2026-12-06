/**
 * Four doc comments sat above the wrong method.
 *
 * Three consecutive docblocks preceded _writingScreenIsUp: the 'W — may this
 * student browse the scenario picker' block (which documents
 * _mayBrowseScenarios), the 'is a writing task on screen right
 * now? … Fails SAFE … reports TRUE' block (which documents
 * _writingTaskInProgress), and the writing-timer block that actually belongs to it.
 * So the header a reader saw directly above _writingScreenIsUp said the
 * function fails TRUE, while its body says `return false;   // FAILS CLOSED`
 * — the opposite polarity, on the one pair of predicates whose whole point
 * is that they differ in polarity. Likewise the 'Waiting-room escape hatch:
 * play the Week 0 training mission' comment and the 'Return to the scenario
 * this device already has open' docblock sat above _refreshLocationNav,
 * a hundred lines from _startTrainingFromWaitingRoom and
 * _resumeScenarioFromWaitingRoom.
 *
 * Documentation only — no behaviour changed. FIXED by moving each block to
 * sit immediately above the method it describes. Pinned because a header
 * that contradicts the body beneath it invites the wrong fix on the next
 * edit, and because a moved comment can silently drift again.
 *
 * Fails against the unmodified tree: 4 of 5.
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

/** The first class-member signature after `from`. */
function nextMethodAfter(from) {
    const m = /\n {4}(?:async )?([_A-Za-z][\w]*)\([^)]*\) \{/g;
    m.lastIndex = from;
    const hit = m.exec(APP);
    assert.ok(hit, 'a method follows');
    return hit[1];
}

/** Assert the comment starting with `marker` is directly above `method`. */
function pin(marker, method) {
    const at = APP.indexOf(marker);
    assert.notEqual(at, -1, `comment "${marker}" still exists`);
    assert.equal(nextMethodAfter(at), method, `"${marker}" must sit on ${method}`);
}

test('the browse-gate header sits on _mayBrowseScenarios', () => {
    pin('May the student browse the scenario picker right now?', '_mayBrowseScenarios');
});

test('the fails-TRUE header sits on _writingTaskInProgress, the method that fails true', () => {
    pin('Is a writing task on screen right now?', '_writingTaskInProgress');
    // And the body really does fail true — the polarity the header states.
    const at = APP.indexOf('_writingTaskInProgress() {');
    assert.match(APP.slice(at, at + 300), /catch \(e\) \{\s*return true;/);
});

test('the writing-timer header is the only one on _writingScreenIsUp, which fails false', () => {
    pin('Is the writing screen demonstrably up?', '_writingScreenIsUp');
    const at = APP.indexOf('_writingScreenIsUp() {');
    assert.match(APP.slice(at, at + 300), /return false;\s*\/\/ FAILS CLOSED/);
    // Nothing between the header and the signature but the header itself.
    const header = APP.indexOf('Is the writing screen demonstrably up?');
    const between = APP.slice(header, at);
    assert.equal((between.match(/\/\*\*/g) || []).length, 0, 'no second docblock stacked on it');
});

test('the training-mission comment sits on _startTrainingFromWaitingRoom', () => {
    pin('// Waiting-room escape hatch: play the Week 0 training mission', '_startTrainingFromWaitingRoom');
});

test('the return-to-scenario docblock sits on _resumeScenarioFromWaitingRoom', () => {
    pin('Return to the scenario the device already has open.', '_resumeScenarioFromWaitingRoom');
});
