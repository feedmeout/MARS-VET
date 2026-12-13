/**
 * One student pressing "delete my data" erased their classmates'
 * un-transmitted research answers, and two writers kept uploading after a
 * withdrawal.
 *
 * ── The shared offline buffers ──────────────────────────────────────────────
 *
 * revokeConsent's local sweep deletes every key matching ^marsvet. Two of
 * those keys are ARRAYS SPANNING STUDENTS on a shared classroom tablet:
 *
 *   marsvet_questionnaire_queue    a T1/T2/T3 wave submitted on dropped wifi
 *                                  lives ONLY here until it flushes
 *   marsvet-paper-micro-surveys    whose own header says "localStorage is the
 *                                  RECORD: if that write fails the answer does
 *                                  not exist anywhere"
 *
 * So student B withdrawing destroyed student A's S-FLCAS / WTC answers — and A
 * had already been shown a done card, so nobody ever finds out. firebase-
 * config.js's device-handover sweep preserves exactly the same two keys, with a note
 * explaining why; the reasoning was never carried across to the withdrawal sweep.
 *
 * Preserved but FILTERED, not blanket-kept: leaving the withdrawing student's
 * own rows in a queue that later flushes would re-upload data they had just
 * asked to have deleted.
 *
 * THE TRAP, and the reason the suite runs the code instead of reading it: the
 * first version of the filter resolved "who am I" from
 * `consent.pseudonymisedId || consent.studentId`. storeConsent writes NEITHER
 * field — and revokeConsent overwrites the whole record with revocationRecord
 * before the sweep anyway. It would have matched nobody, in every real run,
 * while reading as a working fix. The ownership test now uses the SAME id
 * space revokeConsent already files erasure requests for.
 *
 * A second trap underneath it: the two queues stamp different codes for the
 * same person. research-questionnaire.html writes the participant id (S###)
 * straight into `studentId`; paper-micro-survey.js writes
 * getStudentPseudoId(participantId) — the participant id used as a MAP KEY,
 * yielding a second code. Matching the participant id alone leaves every paper
 * micro-survey row behind.
 *
 * ── The two writers that did not ask ────────────────────────────────────────
 *
 * The fix closed writePendingSubmission against a withdrawal and left its twin
 * open. _publishDraft uploads the report text on a debounce after every
 * keystroke; _finalizeTeamDraft uploads the final text, word count and a
 * teamMetrics map. "Writing samples" and "Collaboration metrics" are two of
 * the four bullets the consent screen enumerates as collected. Withdrawal only
 * repaints the landing screen — teamId, studentId and currentScenario all
 * survive it — so both kept firing.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const APP = appSource();
const IDS = read('ar-app/js/pseudonymised-ids.js');

/** A method body including its signature, brace-matched. */
function member(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/**
 * The two real helpers, lifted out of app.js and run against a fake
 * localStorage — with the REAL PseudonymisedIds module loaded beside them, so
 * the id resolution under test is the one that ships.
 */
function device(storage) {
    const store = new Map(Object.entries(storage));
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: (k) => { store.delete(k); },
        get length() { return store.size; },
        key: (i) => Array.from(store.keys())[i],
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        JSON, Object, Array, Set, Map, String, Number, Math, Date, RegExp,
        localStorage,
        crypto: undefined,
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    ctx.localStorage = localStorage;
    vm.createContext(ctx);
    vm.runInContext(IDS, ctx);
    assert.ok(ctx.window.PseudonymisedIds, 'setup: the real id module must load');

    const src = '(' + [
        member(APP, '    _deviceResearchIds() {'),
        member(APP, '    _dropOwnEntriesFromSharedQueues() {'),
    ].join(',\n') + ')';
    const obj = vm.runInContext('({' + src.slice(1, -1) + '})', ctx);
    return { obj, read: (k) => (store.has(k) ? JSON.parse(store.get(k)) : null), store };
}

const QQ = 'marsvet_questionnaire_queue';
const PMS = 'marsvet-paper-micro-surveys';

// ── the ownership test resolves a real id ───────────────────────────────────

test('the device knows which research ids are its own', () => {
    const { obj } = device({
        'marsvet-participant-id': 'S007',
        'marsvet_pseudonymised_ids': JSON.stringify({
            students: { S007: 'P003', S099: 'P044' },
            reverseStudents: {}, teams: {}, classrooms: {},
        }),
    });
    const mine = obj._deviceResearchIds();
    assert.ok(mine.has('S007'), 'the participant id itself');
    assert.ok(mine.has('P003'), 'and the code the paper queue stamps for it');
    assert.ok(!mine.has('S099'), "a classmate's mapping must not be adopted");
    assert.ok(!mine.has('P044'), "nor a classmate's forward value");
});

test('with no participant id it claims nothing', () => {
    // The empty set is what makes the filter a no-op rather than a wipe.
    const { obj } = device({});
    assert.equal(obj._deviceResearchIds().size, 0);
});

test('it never mints a new research code while withdrawing', () => {
    // getStudentPseudoId() ASSIGNS when the mapping is absent. Allocating a
    // fresh id in the middle of an erasure would be absurd, and would bump the
    // study's counter for a participant who has just left it.
    const before = JSON.stringify({
        students: {}, reverseStudents: {}, nextStudentNum: 12, nextPaperNum: 4,
    });
    const { obj, store } = device({
        'marsvet-participant-id': 'S007',
        'marsvet_pseudonymised_ids': before,
    });
    obj._deviceResearchIds();
    assert.equal(store.get('marsvet_pseudonymised_ids'), before,
        'the mapping store must come out byte-identical');
    assert.ok(!member(APP, '    _deviceResearchIds() {').includes('getStudentPseudoId'),
        'the minting call is back');
});

// ── the filter, driven ──────────────────────────────────────────────────────

test('a withdrawal drops its own rows and keeps the classmates', () => {
    const { obj, read: readKey } = device({
        'marsvet-participant-id': 'S007',
        'marsvet_pseudonymised_ids': JSON.stringify({
            students: { S007: 'P003' }, reverseStudents: {},
        }),
        [QQ]: JSON.stringify([
            { id: 'q1', studentId: 'S001', timepoint: 'T1' },
            { id: 'q2', studentId: 'S007', timepoint: 'T1' },
            { id: 'q3', studentId: 'S002', timepoint: 'T2' },
        ]),
        [PMS]: JSON.stringify([
            { id: 'm1', studentId: 'P001', speakingAmount: 3 },
            { id: 'm2', studentId: 'P003', speakingAmount: 4 },  // the paper-side code
            { id: 'm3', studentId: 'S007', speakingAmount: 2 },  // and the direct one
        ]),
    });

    obj._dropOwnEntriesFromSharedQueues();

    assert.deepEqual(readKey(QQ).map((e) => e.id), ['q1', 'q3'],
        "the withdrawing student's wave goes; two classmates' stay");
    assert.deepEqual(readKey(PMS).map((e) => e.id), ['m1'],
        'both codes for the same person must be recognised as theirs');
});

test('an unidentifiable device leaves both queues completely alone', () => {
    const rows = JSON.stringify([{ id: 'q1', studentId: 'S001' }]);
    const { obj, store } = device({ [QQ]: rows, [PMS]: rows });
    obj._dropOwnEntriesFromSharedQueues();
    assert.equal(store.get(QQ), rows, 'not knowing who you are is not a licence to wipe');
    assert.equal(store.get(PMS), rows);
});

test('a corrupt queue is left intact rather than rewritten', () => {
    const { obj, store } = device({
        'marsvet-participant-id': 'S007',
        [QQ]: 'not json at all',
        [PMS]: JSON.stringify({ notAnArray: true }),
    });
    obj._dropOwnEntriesFromSharedQueues();
    assert.equal(store.get(QQ), 'not json at all',
        'a queue we cannot parse is one we must not destroy');
    assert.equal(store.get(PMS), JSON.stringify({ notAnArray: true }));
});

test('a queue with nothing of ours is not rewritten at all', () => {
    // Not cosmetic: every setItem is a chance to throw on a full device, and
    // re-serialising loses nothing only if it succeeds.
    const rows = JSON.stringify([{ id: 'q1', studentId: 'S001' }]);
    const { obj, store } = device({ 'marsvet-participant-id': 'S007', [QQ]: rows });
    obj._dropOwnEntriesFromSharedQueues();
    assert.equal(store.get(QQ), rows);
});

test('rows with no author at all survive', () => {
    // An entry missing studentId belongs to nobody the test can prove is the
    // withdrawing student, and the queue is the only copy.
    const { obj, read: readKey } = device({
        'marsvet-participant-id': 'S007',
        [QQ]: JSON.stringify([{ id: 'q1' }, { id: 'q2', studentId: 'S007' }, null]),
    });
    obj._dropOwnEntriesFromSharedQueues();
    assert.deepEqual(readKey(QQ).map((e) => (e ? e.id : null)), ['q1', null]);
});

// ── wiring into revokeConsent ───────────────────────────────────────────────

test('the sweep preserves both shared queues', () => {
    const at = APP.indexOf('const preserve = new Set([');
    assert.notEqual(at, -1);
    const set = APP.slice(at, APP.indexOf('])', at));
    assert.ok(set.includes("'marsvet_questionnaire_queue'"), QQ + ' is swept again');
    assert.ok(set.includes("'marsvet-paper-micro-surveys'"), PMS + ' is swept again');
    // The device-handover sweep the set was copied from. If that list ever loses
    // one of them, the two have drifted and one of the paths is destructive.
    const FB = read('ar-app/firebase-config.js');
    assert.ok(FB.includes("'marsvet_questionnaire_queue'") &&
              FB.includes("'marsvet-paper-micro-surveys'"),
        'firebase-config.js was the precedent — check it before relaxing this');
});

test('and the filter runs BEFORE the sweep', () => {
    // Ordering is load-bearing twice over: the sweep deletes
    // marsvet-participant-id and marsvet_pseudonymised_ids, which are what
    // _deviceResearchIds reads to know whose rows to drop.
    const fn = member(APP, '    async revokeConsent(clearData = false) {');
    const iDrop = fn.indexOf('this._dropOwnEntriesFromSharedQueues()');
    const iSweep = fn.indexOf('const preserve = new Set([');
    assert.notEqual(iDrop, -1, 'revokeConsent no longer filters the shared queues');
    assert.ok(iDrop < iSweep, 'the identity it matches on is gone once the sweep has run');
});

test('this device analytics queue is still deleted', () => {
    // marsvet-fb-offline-queue is the withdrawing student's OWN analytics
    // awaiting retry. Preserving it too would have been the easy mistake.
    const at = APP.indexOf('const preserve = new Set([');
    const set = APP.slice(at, APP.indexOf('])', at));
    assert.ok(!set.includes('marsvet-fb-offline-queue'),
        'deleting that queue is the point of a withdrawal');
});

// ── the two writers now ask ─────────────────────────────────────────────────

test('the draft broadcaster refuses to upload after a withdrawal', () => {
    const fn = member(APP, '    _publishDraft() {');
    assert.match(fn, /if \(this\._collectionWithdrawn\(\)\) return;/,
        'a debounced upload of the report text on every keystroke, unasked');
    // Before the network call, not after it.
    assert.ok(fn.indexOf('_collectionWithdrawn()') < fn.indexOf('const db = this._getDb()'));
});

test('and so does the finalizer', () => {
    const fn = member(APP, '    _finalizeTeamDraft(finalText, wordCount, writingStats, integrationResult) {');
    assert.match(fn, /if \(this\._collectionWithdrawn\(\)\) return;/,
        'the final text, word count, integration score and teamMetrics map');
    assert.ok(fn.indexOf('_collectionWithdrawn()') < fn.indexOf('_isDesignatedWriter()'),
        'cheapest and most important gate first');
});

test('the gate fails closed on a withdrawal and open on not knowing', () => {
    // Same posture as SessionLock._consentWithdrawn, which is the precedent.
    const fn = member(APP, '    _collectionWithdrawn() {');
    assert.match(fn, /ConsentManager\.isGuestMode\(\) === true/,
        'the live module is the first source, as it is the one revokeConsent sets');
    assert.match(fn, /localStorage\.getItem\('marsvet_research_consent'\)/,
        'and the raw record when the module is not loaded on this page');
    assert.match(fn, /if \(!raw\) return false;/, 'no record at all is not a withdrawal');
    assert.match(fn, /catch \(e\) \{ return false; \}/, 'unreadable storage must not block a class');
});

test('the writer already closed earlier is still closed', () => {
    // The pair only makes sense together; if that one regresses the reasoning
    // in the suite's header is stale.
    const fn = member(read('ar-app/js/session-lock.js'), '    async writePendingSubmission(data) {');
    assert.match(fn, /_consentWithdrawn\(\)/,
        'this one was gated first — see this file for its twins');
});
