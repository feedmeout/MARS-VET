/**
 * Live team-draft channel-key tests (no browser / emulator needed).
 *
 * The real-time collaborative-writing channel only works when the Recorder
 * (writer) and every teammate (watcher) independently derive the IDENTICAL
 * teamDrafts doc id. `marsvetTeamChannelKey` (ar-app/app.js) is the single
 * pure function both sides use; a regression here silently kills the whole
 * feature (the writer publishes to one doc, watchers listen on another, and
 * teammates see "hasn't written anything yet" forever).
 *
 * Two layers of protection:
 *   1. Behavioural — run the real helper and pin the fallback ordering
 *      (teamId → code_<TEAM CODE> → noteam) plus code normalisation.
 *   2. Source guard — assert the publish/subscribe paths no longer gate on
 *      `!this.teamId` (the silent no-op that broke the 2-browser test) and
 *      that the doc id is built from the shared channel key.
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
const APP_SRC = readFileSync(resolve(here, '..', '..', 'ar-app', 'app.js'), 'utf8');

// Extract just the pure helper so we don't have to boot the whole 7k-line
// app (which touches the DOM at load). The function is self-contained by
// contract — the extraction fails loudly if someone renames or inlines it.
function loadChannelKey() {
    const m = APP_SRC.match(/function marsvetTeamChannelKey\([\s\S]*?\n\}/);
    assert.ok(m, 'marsvetTeamChannelKey must exist as a standalone function in app.js');
    const ctx = { window: {} };
    vm.createContext(ctx);
    vm.runInContext(`${m[0]}; this.__fn = marsvetTeamChannelKey;`, ctx);
    return ctx.__fn;
}

const key = loadChannelKey();

test('teamId wins when present (normal joined-team case)', () => {
    assert.equal(key('T025', 'MARS-ABCD-T1'), 'T025');
    assert.equal(key('T025', ''), 'T025');
    assert.equal(key('T025', null), 'T025');
});

test('missing teamId falls back to the shared team code channel', () => {
    assert.equal(key(null, 'MARS-ABCD-T1'), 'code_MARS-ABCD-T1');
    assert.equal(key('', 'MARS-ABCD-T1'), 'code_MARS-ABCD-T1');
    assert.equal(key(undefined, 'MARS-ABCD-T1'), 'code_MARS-ABCD-T1');
});

test('team code is trimmed and uppercased so all devices converge', () => {
    // Students type the code by hand; a stray space or lowercase entry on one
    // device must not split the channel.
    assert.equal(key(null, '  mars-abcd-t1 '), 'code_MARS-ABCD-T1');
    assert.equal(key(null, 'Mars-Abcd-T1'), 'code_MARS-ABCD-T1');
});

test('no team at all degrades to the noteam channel (solo sessions)', () => {
    assert.equal(key(null, null), 'noteam');
    assert.equal(key('', ''), 'noteam');
    assert.equal(key(undefined, undefined), 'noteam');
    assert.equal(key(null, '   '), 'noteam');
});

test('non-string ids are coerced, never crash', () => {
    assert.equal(key(42, null), '42');
    assert.equal(key(null, 1234), 'code_1234');
});

// ── source guards — the silent-failure modes must not come back ────────────

test('publish/subscribe no longer silently no-op on a missing teamId', () => {
    // The production failure: `if (!db || !this.teamId) return;` meant the
    // Recorder never published and teammates never subscribed, with no error.
    assert.ok(!/if\s*\(\s*!db\s*\|\|\s*!this\.teamId\s*\)\s*return/.test(APP_SRC),
        'neither _publishDraft nor _subscribeTeamDraft may gate on !this.teamId');
});

test('the draft doc id is built from the shared channel key', () => {
    const m = APP_SRC.match(/_teamDraftId\(\)\s*\{[\s\S]*?\n    \}/);
    assert.ok(m, '_teamDraftId must exist');
    assert.match(m[0], /this\._teamChannelKey\(\)/,
        '_teamDraftId must derive the team part from _teamChannelKey()');
    assert.ok(!m[0].includes('this.teamId ||'),
        "_teamDraftId must not fall back straight to 'noteam' from this.teamId");
});

test('a failed draft publish is surfaced, not swallowed', () => {
    assert.ok(!APP_SRC.includes('.catch(() => {});'),
        'the teamDrafts write must not swallow rejections silently');
    assert.match(APP_SRC, /Live draft publish failed/,
        'publish failures must be logged');
    assert.match(APP_SRC, /draft_publish_failed/,
        'publish failures must emit an analytics event');
});

test('the team-channel heal uses the rules-permitted roster query shape', () => {
    // firestore.rules only lets a student read teams via
    // where('roster','array-contains', <their own token email>). The heal's
    // original implementation queried teams BY CODE (via
    // TeamManager.fetchTeamFromFirebase), which is permission-denied for
    // every student: the heal silently no-oped and divergent cached team ids
    // kept writer and watchers on different teamDrafts docs — the exact
    // reported "teammate sees nothing" symptom.
    const m = APP_SRC.match(/async _healTeamIdFromRoster\(\)\s*\{[\s\S]*?\n    \}/);
    assert.ok(m, '_healTeamIdFromRoster must exist (the writing-gate team-channel heal)');
    const heal = m[0];
    assert.ok(!heal.includes('fetchTeamFromFirebase'),
        'the heal must NOT use the code-shaped teams query (students cannot run it)');
    assert.match(heal, /where\(\s*'roster'\s*,\s*'array-contains'/,
        "the heal must query teams via where('roster','array-contains', ownEmail)");
    assert.match(heal, /if\s*\(\s*!email\s*\)\s*return/,
        'the heal must skip the read entirely for anonymous students (no token email)');
    assert.match(heal, /Team-channel heal failed/,
        'a failed heal must be logged, never silent');
});

test('the writing role gate actually fires the heal', () => {
    const m = APP_SRC.match(/_applyWritingRoleGate\(\)\s*\{[\s\S]*?\n    \}/);
    assert.ok(m, '_applyWritingRoleGate must exist');
    assert.match(m[0], /_healTeamIdFromRoster\(\)/,
        'writing-task entry must attempt the team-channel heal');
});
