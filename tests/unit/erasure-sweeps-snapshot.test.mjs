/**
 * The weekly leaderboard snapshot is swept by "delete my data".
 *
 * getWeeklySnapshot caches the student's team name, scores, rank, adjacent teams
 * and achievements under `leaderboard_snapshot_<week>__<teamId>`.
 * ConsentManager.revokeConsent(true) in app.js sweeps keys matching
 * /^marsvet|^mars-vet|^mvet[:_-]|^la[_-]|^leaderboard_snapshot_/i; 'le…' matches
 * none of the first four, so the last alternative is what removes it. Without it
 * the device would still hold a record tying it to a team name, scores and the
 * class ranking, readable by the next student on a shared classroom tablet. The
 * device-handover sweep in firebase-config.js and hub.html's demo sweep name the
 * snapshot prefix explicitly too. The key is not renamed to a marsvet_-prefixed
 * one: firebase-config.js, hub.html and two other pins name the current prefix,
 * and a rename would orphan snapshots already on devices.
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

const APP = appSource();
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
