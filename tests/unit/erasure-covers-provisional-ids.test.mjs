/**
 * A student asked for their data to be erased, was told it was done,
 * and part of it survived.
 *
 * A device that cannot reach the central reservation (flaky network, auth
 * still rehydrating) mints a PROVISIONAL id — "S001-k3f9x2q". logEvent is
 * happy with it: the guard is
 *
 *     if (!this.participantId || !isSpecFormat(this.participantId)) {
 *         const minted = this.ensurePseudonymisedId();
 *         if (!minted) { ...refuse... }
 *     }
 *
 * and mintStudentId returns the provisional, which is truthy — so session_start
 * and every early event go to Firestore carrying
 * participantId = 'S001-k3f9x2q'.
 *
 * When the reservation lands, _adoptReservedStudentId rewrites the LIVE
 * participantId to the final S### and forward-maps provisional → final. It
 * cannot rewrite Firestore docs already written.
 *
 * ConsentManager.revokeConsent then filed ONE deletion request:
 *
 *     const pseudonym = (window.LA && window.LA.participantId) || ...
 *
 * i.e. the FINAL id. The admin cascade's `where participantId == 'S005'` never
 * matched the provisional-era docs, so they were never deleted — a keyField
 * VALUE mismatch, where the field name is right and the value drifted.
 *
 * The fix files one request per id the device actually wrote under. One
 * request each rather than an `aliases` array, because the deletionRequests
 * rule key-locks the document shape and the admin processor already cascades a
 * single pseudonym correctly — so it needs no rules change and no processor
 * change to take effect.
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
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const PSEUDO = read('ar-app/js/pseudonymised-ids.js');
const APP = read('ar-app/app.js');
const RULES = read('firestore.rules');

// Code only — the fix quotes the old single-id filing in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const KEY = 'marsvet_pseudonymised_ids';

/** The real module in a realm, seeded with a device's stored mappings. */
function realm(mappings = null) {
    const store = new Map();
    if (mappings) {
        store.set(KEY, JSON.stringify(Object.assign({
            students: {}, teams: {}, classrooms: {}, schools: {}, teachers: {},
            reverseStudents: {}, reverseTeams: {},
            nextStudentNum: 1, nextTeamNum: 1, nextClassroomNum: 1,
            nextSchoolNum: 1, nextTeacherNum: 1,
        }, mappings)));
    }
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage };
    const ctx = { window: win, localStorage, console: { log() {}, warn() {}, error() {} } };
    ctx.globalThis = ctx;
    vm.runInNewContext(PSEUDO, ctx);
    return win.PseudonymisedIds;
}

const PROVISIONAL = 'S001-k3f9x2q';
const FINAL = 'S005';

// ---------------------------------------------------------------------------
// The id census.
// ---------------------------------------------------------------------------

test('the provisional the device wrote under is not forgotten', () => {
    // The finding. After the upgrade, only S005 was filed.
    const P = realm({
        reservedStudentId: FINAL,
        provisionalStudentId: PROVISIONAL,
        students: { [PROVISIONAL]: FINAL, [FINAL]: FINAL },
    });
    const ids = P.getDeviceStudentIds();
    assert.ok(ids.includes(FINAL), 'the final id');
    assert.ok(ids.includes(PROVISIONAL), 'AND the one the early rows carry');
});

test('the OLD filing carried one id — demonstrated', () => {
    // revokeConsent, in full. The cascade queries participantId == that value.
    const LA = { participantId: FINAL };
    const pseudonym = (LA && LA.participantId) || null;
    assert.equal(pseudonym, FINAL);
    // And the docs written before the upgrade carry something else entirely.
    assert.notEqual(pseudonym, PROVISIONAL,
        'so `where participantId == S005` never matched them');
});

test('a device that never upgraded still files its provisional', () => {
    // Offline for the whole session: the provisional IS the only id, and it is
    // what every row carries.
    const P = realm({ provisionalStudentId: PROVISIONAL });
    assert.deepEqual(P.getDeviceStudentIds().join(','), PROVISIONAL);
});

test('a device that never had a provisional files just its S###', () => {
    // The common case must not grow spurious requests.
    const P = realm({ reservedStudentId: FINAL, students: { [FINAL]: FINAL } });
    assert.equal(P.getDeviceStudentIds().join(','), FINAL);
});

test('the live participantId is included even if storage lags', () => {
    // The caller passes it: _adoptReservedStudentId updates LA before it has
    // necessarily flushed anywhere getDeviceStudentIds() can read.
    const P = realm({ provisionalStudentId: PROVISIONAL });
    const ids = P.getDeviceStudentIds([FINAL, null, undefined]);
    assert.ok(ids.includes(FINAL));
    assert.ok(ids.includes(PROVISIONAL));
});

test('ids are distinct — no duplicate requests', () => {
    const P = realm({
        reservedStudentId: FINAL,
        provisionalStudentId: PROVISIONAL,
        students: { [PROVISIONAL]: FINAL, [FINAL]: FINAL },
    });
    const ids = P.getDeviceStudentIds([FINAL, FINAL, PROVISIONAL]);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(ids.length, 2);
});

// ---------------------------------------------------------------------------
// The line the fix must not cross.
// ---------------------------------------------------------------------------

test('another student\'s code on a shared kiosk is NEVER filed', () => {
    // The dangerous version of the fix. The `students` map on a kiosk holds
    // one entry per typed name, so walking it would file a deletion request
    // for a third party's research data on the strength of them having used
    // the same browser. Only entries pointing at the device's OWN reserved id
    // qualify.
    const P = realm({
        reservedStudentId: FINAL,
        provisionalStudentId: PROVISIONAL,
        students: {
            [PROVISIONAL]: FINAL,
            [FINAL]: FINAL,
            'k_11111111': 'S002',        // a classmate who used the same kiosk
            'k_22222222': 'S003',        // and another
        },
    });
    const ids = P.getDeviceStudentIds();
    assert.ok(!ids.includes('S002'), 'S002 belongs to someone else');
    assert.ok(!ids.includes('S003'));
    assert.equal(ids.length, 2);
});

test('a raw value in the map can never become a deletion request', () => {
    // The shape guard. A deletion request naming a real person would be the
    // worst possible outcome of a privacy fix.
    const P = realm({
        reservedStudentId: FINAL,
        students: {
            'anna@school.gr': FINAL,     // a legacy raw-text mapping
            'Giannis Papadopoulos': FINAL,
            [FINAL]: FINAL,
        },
    });
    const ids = P.getDeviceStudentIds(['anna@school.gr', 'not-an-id']);
    ids.forEach(id => assert.ok(/^S\d{3}$/.test(id) || P.isProvisionalStudentId(id),
        'filed a non-id: ' + id));
    assert.ok(!ids.includes('anna@school.gr'));
});

test('unreadable storage yields an empty list, not a throw', () => {
    // revokeConsent is already inside the student's withdrawal flow; an
    // exception here would abort the filing entirely.
    const store = new Map([[KEY, 'not json']]);
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: () => { throw new Error('denied'); },
        removeItem: () => {},
    };
    const win = { localStorage };
    const ctx = { window: win, localStorage, console: { log() {}, warn() {}, error() {} } };
    ctx.globalThis = ctx;
    vm.runInNewContext(PSEUDO, ctx);
    assert.doesNotThrow(() => win.PseudonymisedIds.getDeviceStudentIds());
    // The caller's own fallback covers the case: it files the participantId alone.
    assert.deepEqual(win.PseudonymisedIds.getDeviceStudentIds([FINAL]).join(','), FINAL);
});

// ---------------------------------------------------------------------------
// The filing.
// ---------------------------------------------------------------------------

test('revokeConsent files one request per id', () => {
    // Structural: app.js is ~8k lines with far too many globals to load here.
    const src = code(APP);
    assert.match(src, /getDeviceStudentIds\(\[/);
    assert.match(src, /for \(const id of \(ids\.length \? ids : \[null\]\)\) \{/);
    assert.match(src, /pseudonym: id, authUid,/);
});

test('it still files SOMETHING when the id space is unreadable', () => {
    // A withdrawal that files nothing is the failure the whole area is
    // about — the fix corrected exactly that, and the per-id loop must not reintroduce it.
    const src = code(APP);
    assert.match(src, /if \(ids\.length === 0 && pseudonym\) ids = \[pseudonym\];/);
});

test('the authUid rides on every request', () => {
    // The uid cascade is idempotent, so repeating it costs nothing — and it
    // means a partial failure cannot lose the account-level erasure along
    // with one id.
    const src = code(APP);
    const at = src.indexOf('for (const id of (ids.length ? ids : [null]))');
    const loop = src.slice(at, at + 300);
    assert.match(loop, /authUid/);
});

test('the filing still happens BEFORE the local sweep', () => {
    // The ordering, which the loop must not disturb: the sweep deletes
    // marsvet-* keys including the pseudonym map the census reads.
    const fileAt = APP.indexOf('await window.DataErasure.fileRequest');
    const sweepAt = APP.indexOf('const preserve = new Set([this.STORAGE_KEY');
    assert.ok(fileAt !== -1 && sweepAt !== -1 && fileAt < sweepAt);
    // And the census is read before the sweep too — it reads localStorage.
    const censusAt = APP.indexOf('getDeviceStudentIds');
    assert.ok(censusAt !== -1 && censusAt < sweepAt);
});

test('one-request-per-id needs no rules change', () => {
    // Why one request per id and not an `aliases` array: the deletionRequests rule
    // key-locks the document, so an extra field would be denied outright and
    // the fix would silently file nothing.
    const at = RULES.indexOf('match /deletionRequests/{requestId} {');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, at + 900);
    assert.match(block, /keys\(\)\.hasOnly\(\s*\n?\s*\['pseudonym', 'authUid', 'requestedAt', 'requestedAtIso',/);
    assert.ok(!/aliases/.test(block), 'no schema change was needed');
});

test('and no processor change either — it cascades one pseudonym', () => {
    const proc = read('scripts/process-deletion-requests.mjs');
    assert.match(proc, /keyField: 'participantId'|participantId/,
        'the cascade keys events/sessions on participantId');
    assert.match(proc, /pseudonym/);
});
