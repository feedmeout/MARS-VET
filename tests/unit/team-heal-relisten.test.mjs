/**
 * The team-id heal re-pointed the draft channel and nothing else.
 *
 * `_healTeamIdFromRoster` exists because a device's cached team id can diverge
 * from the canonical `teams` doc (a teacher re-seed, a re-issued code). It
 * adopts the canonical id and then re-points the live draft:
 *
 *     this.teamId = team.id;
 *     if (this._draftUnsub) this._subscribeTeamDraft();
 *     if (this._isDesignatedWriter()) this._publishDraft();
 *
 * Every OTHER live subscription the device holds is keyed on the team id
 * captured when it was armed — so after a heal they all carried on watching a
 * team the student is no longer in:
 *
 *   pendingSubmissions  the teammate undo strip never appeared, and
 *                       _onPendingSubmissionFinalized never fired, so a
 *                       submission sat "pending" on screen forever
 *   hints / nudges      the dashboard toasted "Hint sent" and the student's
 *                       device stayed silent — precisely the bug
 *                       _initTeacherHintsListener was written to fix,
 *                       reintroduced through a stale team id
 *   interventions       a scaffolding bump never reached the student it was
 *                       pushed to (the channel)
 *
 * The row names only `pendingSubmissions`. The other two are bound inside the
 * same method, so they were broken by the same omission and are fixed by the
 * same call — not scope creep, the same line.
 *
 * app.js is ~8k lines and cannot be instantiated in a unit realm, so the heal
 * is exercised structurally plus a behavioural model of the re-arm ordering.
 * Stated plainly rather than dressed up as more than it is.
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
const LOCK = read('ar-app/js/session-lock.js');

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
    assert.ok(body.length > 100, `extracted ${signature} is suspiciously short`);
    return body;
}

const HEAL = extractFunction(APP, 'async _healTeamIdFromRoster()');
const ARM = extractFunction(APP, '_initPendingSubmissionsListener()');

test('the heal re-arms the team listeners after adopting the new id', () => {
    // The finding. Without the re-arm the device holds four subscriptions on a team
    // it has just been told it is not in.
    assert.match(HEAL, /this\.teamId = team\.id;/, 'the adoption must still happen');
    assert.match(HEAL, /this\._initPendingSubmissionsListener\(\)/,
        'and the listeners must be re-armed');
});

test('the re-arm happens AFTER the new id is adopted', () => {
    // Ordering is the whole fix. Re-arming first would rebind to the id being
    // replaced — the same bug with an extra subscription.
    const adoptAt = HEAL.indexOf('this.teamId = team.id;');
    const armAt = HEAL.indexOf('this._initPendingSubmissionsListener()');
    assert.notEqual(adoptAt, -1);
    assert.notEqual(armAt, -1);
    assert.ok(adoptAt < armAt, 'the listeners must be re-armed with the canonical id');
});

test('one call really does cover all three channels', () => {
    // The claim the fix rests on: pendingSubmissions, hints and interventions
    // are bound together. If they are ever split apart, the fix silently
    // stops covering two of them.
    assert.match(ARM, /SessionLock\.initPendingSubmissionsListener\(/);
    assert.match(ARM, /this\._initTeacherHintsListener\(\)/);
    assert.match(ARM, /this\._initTeacherInterventionsListener\(\)/);
});

test('every re-armed listener tears its predecessor down first', () => {
    // Why re-arming is safe rather than a subscription leak. Three teardowns,
    // in three different files, all required.
    assert.match(extractFunction(LOCK, 'initPendingSubmissionsListener(ctx)'),
        /this\.teardownPendingListener\(\);/,
        'SessionLock must drop the previous pending listener');
    // Anchored on the DEFINITION (newline + indent + name), not the bare name:
    // the first occurrence of `_initTeacherHintsListener()` in app.js is the
    // CALL inside _initPendingSubmissionsListener, so an unanchored locator
    // extracted the wrong function entirely and the assertion failed against
    // a perfectly correct source.
    assert.match(extractFunction(APP, '\n    _initTeacherHintsListener() {'),
        /this\._teardownTeacherHintsListener\(\);/);
    assert.match(extractFunction(APP, '\n    _initTeacherInterventionsListener() {'),
        /this\._teardownTeacherInterventionsListener\(\);/);
});

test('the pending listener really is keyed on the captured team id', () => {
    // Establishes WHY a stale id breaks it rather than asserting it from
    // memory: the query pins teamId at subscribe time.
    assert.match(LOCK, /\.where\('teamId', '==', ctx\.teamId\)/,
        'the subscription filters on the id it was armed with');
});

test('re-arming twice leaves exactly one subscription', () => {
    // The teardown contract, exercised rather than asserted. A heal on a
    // device that already had a listener must not double-deliver every
    // teammate submission.
    let live = 0;
    const lock = {
        _unsub: null,
        teardownPendingListener() { if (this._unsub) { this._unsub(); this._unsub = null; } },
        initPendingSubmissionsListener(ctx) {
            this.teardownPendingListener();
            live++;
            this.teamId = ctx.teamId;
            this._unsub = () => { live--; };
            return true;
        },
    };
    lock.initPendingSubmissionsListener({ teamId: 'team_old' });
    assert.equal(live, 1);
    lock.initPendingSubmissionsListener({ teamId: 'team_canonical' });
    assert.equal(live, 1, 'the stale subscription must be gone, not stacked');
    assert.equal(lock.teamId, 'team_canonical', 'and the survivor watches the new team');
});

test('the heal still keeps local state when nothing changed', () => {
    // The guard that stops the heal firing on every writing render. Re-arming
    // listeners on an unchanged team would be pure churn.
    assert.match(HEAL, /if \(!idChanged && !codeChanged\) return;/);
    const returnAt = HEAL.indexOf('if (!idChanged && !codeChanged) return;');
    const armAt = HEAL.indexOf('this._initPendingSubmissionsListener()');
    assert.ok(returnAt < armAt, 'the no-op guard must short-circuit before the re-arm');
});

test('an ambiguous or failed heal never re-arms', () => {
    // Two ways the heal bails: no matching team, and the catch. Neither may
    // leave the listeners pointing somewhere new — the local id still stands.
    assert.match(HEAL, /if \(!team\) return;/, 'ambiguity keeps local state');
    const armAt = HEAL.indexOf('this._initPendingSubmissionsListener()');
    // The OUTER catch, located by its own message. `indexOf('} catch (e) {')`
    // found one of the three inner try/catches (TeamManager, saveTeamData, LA)
    // that sit ABOVE the re-arm, so the ordering assertion was meaningless.
    const outerCatchAt = HEAL.indexOf("console.warn('[Writing] Team-channel heal failed");
    assert.notEqual(outerCatchAt, -1, 'the outer catch must still log');
    assert.ok(armAt < outerCatchAt, 'the re-arm sits in the try, so a throw skips it');
});

test('the re-arm cannot take the heal down with it', () => {
    // _initPendingSubmissionsListener touches three subsystems. If one throws,
    // the heal has ALREADY adopted the canonical id and saved it — losing the
    // rest of the heal to an exception would be worse than the stale listener.
    const armAt = HEAL.indexOf('this._initPendingSubmissionsListener()');
    const window_ = HEAL.slice(Math.max(0, armAt - 120), armAt + 200);
    assert.match(window_, /try \{ this\._initPendingSubmissionsListener\(\); \} catch/,
        'the re-arm must be guarded');
    assert.match(window_, /console\.warn/, 'and a failure must leave a trace');
});

test('the draft channel re-point is still there', () => {
    // The half that already worked. A fix that swapped one stale channel for
    // another would be no fix at all.
    assert.match(HEAL, /if \(this\._draftUnsub\) this\._subscribeTeamDraft\(\);/);
    assert.match(HEAL, /if \(this\._isDesignatedWriter\(\)\) this\._publishDraft\(\);/);
});

// ---------------------------------------------------------------------------
// Role coordination — INTENT DELIBERATELY CHANGED by a recorded decision.
//
// The fix shipped with "role coordination is left alone, on purpose", asserting
// `!/this\._initRoleCoordination\(\)/.test(HEAL)`. That assertion is now
// wrong on purpose, not by accident, so it is rewritten rather than relaxed.
//
// An earlier fix's REASONING still stands and is preserved below: _initRoleCoordination
// CLAIMS a role, and claiming mid-writing-task can flip the device's recorder
// gate and take the response away from whoever is typing. What the fix got wrong
// was the conclusion — "never re-arm" leaves the listener permanently pointed
// at the team the student left. The recorded decision keeps the caution and drops the
// permanence: re-arm when it is safe, DEFER when it is not.
//
// The behavioural half of that decision (the predicate, the deferral, the flush)
// lives in role-coord-heal-rearm.test.mjs. What the fix owns is the heal site.
// ---------------------------------------------------------------------------

test('role coordination is re-armed — but only when it is safe', () => {
    // The line the fix asserted was absent. It is present now, behind a guard.
    assert.match(HEAL, /if \(this\._writingTaskInProgress\(\)\) \{\s*this\._roleCoordStaleAfterHeal = true;\s*\} else \{\s*try \{ this\._initRoleCoordination\(\); \} catch/,
        'the heal must defer the claim during a writing task, not skip it forever');
});

test('the claim is NEVER unguarded', () => {
    // The one shape that would reintroduce exactly the harm the fix avoided: a
    // bare _initRoleCoordination() on the heal path with no predicate in front
    // of it. Counting occurrences catches a second call slipped in later.
    const calls = (HEAL.match(/this\._initRoleCoordination\(\)/g) || []).length;
    assert.equal(calls, 1, 'exactly one claim site on the heal path');
    const at = HEAL.indexOf('this._initRoleCoordination()');
    const guard = HEAL.lastIndexOf('this._writingTaskInProgress()', at);
    assert.notEqual(guard, -1, 'the claim must sit behind the writing-task predicate');
    assert.ok(at - guard < 400, 'and behind it directly, not several branches away');
});

test('a failing claim cannot take the heal down', () => {
    // Same rule the pendingSubmissions re-arm follows. By the time of the claim the heal
    // has already adopted and saved the canonical id.
    const at = HEAL.indexOf('this._initRoleCoordination()');
    const window_ = HEAL.slice(Math.max(0, at - 120), at + 220);
    assert.match(window_, /try \{ this\._initRoleCoordination\(\); \} catch/);
    assert.match(window_, /console\.warn/, 'and a failure must leave a trace');
});

test('the listener really is team-keyed — the staleness is real', () => {
    // Unchanged from an earlier fix, and load-bearing for the whole row: if the listener
    // stopped being keyed on the team id there would be nothing to re-arm.
    const roleCoord = extractFunction(APP, 'async _initRoleCoordination()');
    assert.match(roleCoord, /this\._roleCoordRef = db\.collection\('roleRotationHistory'\)\.doc\(this\._roleCoordDocId\(week\)\)/,
        'its listener really is team-keyed — so the re-arm is real, not theoretical');
    // The fix moved the id behind a helper; it is still built from this.teamId,
    // which is what makes the listener stale after a team-id heal.
    assert.match(APP, /_roleCoordDocId\(week\) \{[\s\S]{0,300}?return this\.teamId \+ '_w' \+ week;/);
});
