/**
 * The weekly leaderboard snapshot survived "delete my data".
 *
 * getWeeklySnapshot caches the student's team name, scores, rank, adjacent
 * teams and achievements under `leaderboard_snapshot_<week>__<teamId>`.
 * ConsentManager.revokeConsent(true) in app.js swept only keys matching
 * /^marsvet|^mars-vet|^mvet[:_-]|^la[_-]/i — and 'le…' matches none of those
 * alternatives — so after a withdrawal the device still held a record tying
 * it to a team name, its scores and the class ranking for the week; on a
 * shared classroom tablet the next student could read it. The
 * device-handover sweep in firebase-config.js and hub.html's demo sweep
 * both name the snapshot prefix explicitly; the erasure sweep was the odd one out.
 *
 * Observed by evaluating the sweep regex against a real key:
 *   /^marsvet|^mars-vet|^mvet[:_-]|^la[_-]/i.test('leaderboard_snapshot_2026-W36__Team 1')
 *   → false
 *
 * Fixed by adding `^leaderboard_snapshot_` to that regex. Deliberately NOT
 * renamed to a marsvet_-prefixed key: firebase-config.js, hub.html and two
 * existing pins name the current prefix, and a rename would orphan the
 * snapshots already sitting on pilot devices.
 *
 * Fails against the unmodified tree: 1 of 3.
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
const LB = read('ar-app/js/leaderboard-system.js');

/** The sweep's regex literal, lifted out of revokeConsent and compiled. */
function sweepRegex() {
    const at = APP.indexOf('async revokeConsent(clearData = false) {');
    assert.notEqual(at, -1, 'revokeConsent must still exist');
    const m = APP.slice(at).match(/if \((\/\^marsvet[^\n]*?\/i)\.test\(k\)\)/);
    assert.ok(m, 'the local sweep regex must still be the `if (/^marsvet…/i.test(k))` form');
    // eslint-disable-next-line no-new-func
    return new Function('return ' + m[1])();
}

/** The real key shape, built from the real prefix constant. */
function snapshotKey() {
    const m = LB.match(/SNAPSHOT_KEY_PREFIX:\s*'([^']+)'/);
    assert.ok(m, 'SNAPSHOT_KEY_PREFIX must still be a string literal');
    return m[1] + '2026-W36__Team 1';
}

test('the erasure sweep now removes the weekly snapshot key', () => {
    const re = sweepRegex();
    assert.ok(re.test(snapshotKey()),
        'the withdrawn student\'s team, scores and class ranking stayed on the device');
});

test('every family the sweep already removed is still removed', () => {
    const re = sweepRegex();
    for (const k of ['marsvet-team-name', 'marsvet_questionnaire_queue', 'marsvet:findings:x::navigator',
                     'mars-vet-x', 'mvet:tapped:s::l', 'mvet_x', 'la_session_1', 'la-archive', 'MARSVET-x']) {
        assert.ok(re.test(k), k + ' must still be swept');
    }
});

test('the sweep stays a prefix match — unrelated keys are left alone', () => {
    const re = sweepRegex();
    for (const k of ['leaderboard', 'leaderboardfoo', 'my_leaderboard_snapshot_x', 'theme', 'lang', 'x_marsvet']) {
        assert.ok(!re.test(k), k + ' must not be swept');
    }
});
