/**
 * Undo retracts the team record as well as the analytics event.
 *
 * The submit path commits the shared truth BEFORE the pending window opens (`this._submittedLocations.add(submitKey)`, then
 * `this._finalizeTeamDraft(...)` writing teamDrafts { submitted: true, ... }), while the analytics event fires on `final`, so an Undo produces no
 * writing_submission. The truth is reverted too: leaderboard-system's primeTeamSubmissionTruth counts every teamDrafts doc with `submitted === true`,
 * summing wordCount and averaging integrationScore, so a submission left committed after Undo would keep contributing to the team's standing, a score
 * for work the team explicitly took back and the one number a student would notice.
 *
 * EVERY device retracts, not one elected writer. The finalize path can elect a winner because it runs inside a transaction; a removal has no such
 * handle, and "only the designated writer retracts" would leave the truth committed exactly when the writer's device is the one that walked away, which
 * is when a teammate taps Undo. The write is idempotent and the window is 30 seconds, so duplicate writes are the cheaper mistake.
 *
 * THE DOC IS NOT DELETED. It still carries the live text teammates are watching; only the submission fields are taken back, so the team returns to
 * "drafting".
 *
 * ADDRESSED BY THE REMOVED DOC, never by what is on screen. Undo can be tapped by any teammate for 30 s and the Recorder does not wait:
 * proceedAfterWriting moves them to location N+1 immediately when no feedback panel shows (see undo-draft-clobber.test.mjs).
 *
 * Behavioural: the real _retractTeamSubmission runs against a stubbed Firestore, so the assertions are about what is actually written.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource, method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = appSource();
const LB = readFileSync(resolve(repo, 'ar-app', 'js', 'leaderboard-system.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A device with the real retraction wired to a recording Firestore stub. */
function device({ submitted = [], noFirebase = false, failWrite = false, db: given = null } = {}) {
    const writes = [];
    const logs = [];
    const db = given || {
        collection: () => ({
            doc: (id) => ({
                set: (payload, opts) => {
                    writes.push({ id, payload, opts });
                    return failWrite
                        ? { catch: (fn) => { fn(new Error('offline')); } }
                        : { catch: () => {} };
                },
            }),
        }),
    };
    // auth: the teammate who tapped Undo. The retraction writes as them
    // (writerUid, which firestore.rules pins to the caller).
    const firebase = noFirebase ? undefined : {
        firestore: () => db, apps: [{}], auth: () => ({ currentUser: { uid: 'teammate-uid' } }),
    };
    const src = [
        method(APP, '_retractTeamSubmission'),
        method(APP, '_forgetReportSent'),
        method(APP, '_writingSubmitKeyFor'),
        method(APP, '_teamDraftIdFor'),
        method(APP, '_draftWriterUid'),
    ].join('\n');
    // CLASS body — members are NOT comma-separated.
    // `LA` is bound as a BARE global as well as on `window`, because the code
    // reads `if (window.LA && LA.logEvent)` — the established convention in
    // app.js (see _finalizeTeamDraft's own failure handler). In a browser
    // those are the same object; in a lifted realm they are not, and omitting
    // the bare one throws a ReferenceError straight into the handler's own
    // catch, so the "failure is never silent" test passed vacuously against
    // working code. Supply EVERY global the body consults.
    const LA = { logEvent: (t, d) => logs.push({ t, d }) };
    const C = new Function('firebase', 'window', 'LA', 'console', 'Date_', 'return class D {\n'
        + '  constructor() { this._submittedLocations = new Set(); }\n'
        + '  _teamChannelKey() { return "team1"; }\n'
        + src + '\n}')(
        firebase,
        { LA },
        LA,
        { warn: () => {}, log: () => {} },
        Date);
    const d = new C();
    submitted.forEach((k) => d._submittedLocations.add(k));
    return { d, writes, logs };
}

// ---------------------------------------------------------------------------
// A team record retracted by Undo.
// ---------------------------------------------------------------------------

test('an Undo takes the shared submission back', () => {
    const { d, writes } = device({ submitted: ['hvac-1:0'] });
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.equal(writes.length, 1);
    assert.equal(writes[0].payload.submitted, false,
        'the leaderboard counts submitted === true — this is the whole fix');
    assert.equal(writes[0].payload.writerUid, 'teammate-uid',
        'the merge writes as the teammate who tapped Undo, or the rules refuse it');
});

test('and clears the LOCAL submitted marker too', () => {
    // Two pieces of state said "submitted". Reverting one would leave the
    // student's own device believing the location is finished.
    const { d } = device({ submitted: ['hvac-1:0'] });
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.equal(d._submittedLocations.has('hvac-1:0'), false);
});

test('the word count is zeroed, not left behind', () => {
    // primeTeamSubmissionTruth skips on `submitted !== true`, so a stale count
    // is invisible today — but a later writer that merges rather than replaces
    // would resurrect it alongside a fresh submission.
    const { d, writes } = device();
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.equal(writes[0].payload.wordCount, 0);
});

test('the draft doc is MERGED, never deleted', () => {
    // It still carries the live text teammates are watching. Deleting would
    // blank their screens and lose the work the Undo was meant to restore.
    const { d, writes } = device();
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.deepEqual(writes[0].opts, { merge: true });
    assert.ok(!('text' in writes[0].payload), 'the shared text must not be touched');
});

test('a retraction is stamped, so it is visible in the data', () => {
    const { d, writes } = device();
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.equal(typeof writes[0].payload.retractedAt, 'number');
    assert.equal(typeof writes[0].payload.updatedAt, 'number');
});

// ---------------------------------------------------------------------------
// Addressed by the REMOVED doc, not by the screen.
// ---------------------------------------------------------------------------

test('it addresses the location the submission belonged to', () => {
    // The Recorder has already moved to location 1 when a teammate undoes
    // location 0. Using currentLocationIndex would retract the wrong doc AND
    // leave the real one committed.
    const { d, writes } = device();
    d.currentLocationIndex = 1;
    d.currentScenario = { id: 'tourism-2' };
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.equal(writes[0].id, 'team1__hvac-1__loc0');
});

test('location 0 is a location, not a missing value', () => {
    // `0` is falsy. A truthiness guard would make the most common case — the
    // first station — silently unretractable.
    const { d, writes } = device({ submitted: ['hvac-1:0'] });
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.equal(writes.length, 1);
    assert.equal(d._submittedLocations.has('hvac-1:0'), false);
});

test('an unaddressable removal writes NOTHING', () => {
    // Better to leave the truth standing than to zero an arbitrary doc.
    for (const data of [null, undefined, {}, { scenarioId: 'x' },
                        { locationIndex: 0 }, { scenarioId: '', locationIndex: 0 },
                        { scenarioId: 'x', locationIndex: 'two' }]) {
        const { d, writes } = device();
        d._retractTeamSubmission(data);
        assert.equal(writes.length, 0, JSON.stringify(data));
    }
});

// ---------------------------------------------------------------------------
// Failure handling.
// ---------------------------------------------------------------------------

test('a failed retraction is never silent', () => {
    // It leaves the team's standing crediting work they took back — the one
    // failure a console-only warning would hide from the research record.
    const { d, logs } = device({ failWrite: true });
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 2 });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].t, 'team_submission_retract_failed');
    assert.equal(logs[0].d.scenarioId, 'hvac-1');
    assert.equal(logs[0].d.locationIndex, 2);
});

test('no Firebase still clears the local marker', () => {
    // Offline, the local half is the half that can still be done — and it is
    // what stops the device refusing a re-submit.
    const { d, writes } = device({ submitted: ['hvac-1:0'], noFirebase: true });
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0 });
    assert.equal(d._submittedLocations.has('hvac-1:0'), false);
    assert.equal(writes.length, 0);
});

// ---------------------------------------------------------------------------
// Wiring, and the two facts the fix depends on.
// ---------------------------------------------------------------------------

test('a late Undo can clear the submitted flag only while the matching submission is absent', () => {
    const rules = readFileSync(resolve(repo, 'firestore.rules'), 'utf8');
    const drafts = rules.slice(rules.indexOf('match /teamDrafts/{draftId}'), rules.indexOf('match /teamDecisions/'));
    const update = code(drafts).match(/allow update: if [^;]+;/)?.[0] || '';
    assert.match(update, /!resource\.data\.get\('submitted', false\)\s*\|\|\s*request\.resource\.data\.get\('submitted', false\)\s*\|\|\s*!exists\(\/databases\/\$\(database\)\/documents\/pendingSubmissions\/\$\(draftId\)\)/);
});

test('the Undo handler calls it, before anything can return early', () => {
    const h = code(method(APP, '_onPendingSubmissionRemoved'));
    assert.match(h, /this\._retractTeamSubmission\(data\);/);
    const at = h.indexOf('this._retractTeamSubmission(data);');
    const firstReturn = h.indexOf('return');
    assert.ok(firstReturn === -1 || at < firstReturn,
        'a retraction skipped by an early return is the bug in a new place');
});

test('the key builder is shared with the SUBMIT path', () => {
    // A retraction keyed one character differently would clear nothing, and
    // nothing would report it. Two copies of `sid + ':' + loc` is how the
    // duplicated sort went wrong.
    const c = code(APP);
    assert.match(c, /_writingSubmitKey\(\) \{[\s\S]{0,400}?return this\._writingSubmitKeyFor\(sid, loc\);/);
    assert.match(c, /_teamDraftId\(\) \{[\s\S]{0,400}?return this\._teamDraftIdFor\(scen, loc\);/);
});

test('the submit path really does commit the truth before the window', () => {
    // The premise. If the truth ever moved to the finalize path, the whole
    // row is obsolete rather than merely fixed.
    const c = code(APP);
    const at = c.indexOf('this._submittedLocations.add(submitKey);');
    assert.notEqual(at, -1);
    const after = c.slice(at, at + 400);
    assert.match(after, /this\._finalizeTeamDraft\(response, wordCount, writingStats, integrationResult\);/);
    assert.match(code(method(APP, '_finalizeTeamDraft')),
        /submitted: true,/);
});

test('the leaderboard really does count `submitted === true`', () => {
    // The consumer that made the stale truth a scoring bug rather than a cosmetic one.
    assert.match(code(LB), /if \(d\.submitted !== true \|\| !d\.scenarioId\) continue;/);
    assert.match(code(LB), /cur\.wordCount \+= Number\(d\.wordCount\) \|\| 0;/);
});

// ---------------------------------------------------------------------------
// The report that was taken back, and no later one.
// ---------------------------------------------------------------------------

/** A teammate's phone that hears of the Undo while the team's record holds `held`. */
async function heardLate(held, removed) {
    const store = { ...held };
    const ref = {
        set: async (payload) => { Object.assign(store, payload); },
        get: async () => ({ exists: true, data: () => ({ ...store }) }),
    };
    const db = {
        collection: () => ({ doc: () => ref }),
        runTransaction: async (fn) => fn({
            get: (r) => r.get(),
            set: (r, payload, opts) => { assert.deepEqual(opts, { merge: true }); r.set(payload); },
        }),
    };
    const { d } = device({ db });
    d._retractTeamSubmission({ scenarioId: 'hvac-1', locationIndex: 0, ...removed });
    await new Promise((done) => setTimeout(done, 0));
    return store;
}

test('a phone that wakes after the lesson leaves the report the end handed in', async () => {
    // Sent at 1 000 000 and taken back; the team wrote on, and the lesson's end
    // handed the report in from the writer's phone. The end leaves no pending
    // record, so nothing on the server refuses the late phone.
    const handedIn = { submitted: true, submittedAt: 1600000, wordCount: 42 };
    const kept = await heardLate(handedIn, { version: 1000000 });
    assert.deepEqual(kept, handedIn);
    // From another tablet, whose clock runs behind the first writer's.
    const behind = { submitted: true, submittedAt: 900000, wordCount: 42 };
    assert.deepEqual(await heardLate(behind, { version: 1000000 }), behind);
});

test('and still takes back the report the team withdrew', async () => {
    const back = await heardLate({ submitted: true, submittedAt: 1000040, wordCount: 42 }, { version: 1000000 });
    assert.equal(back.submitted, false);
    assert.equal(back.wordCount, 0);
    // A record from before the time was kept with it.
    assert.equal((await heardLate({ submitted: true, wordCount: 42 }, { version: 1000000 })).submitted, false);
    // The open demo's simulated Recorder: its `version` is 1, not a time.
    assert.equal((await heardLate({ submitted: true, submittedAt: 1600000, wordCount: 42 }, { version: 1 })).submitted, false);
});
