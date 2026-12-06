/**
 * Paper-arm and AR-arm pseudonyms could be the same code for two
 * different children.
 *
 * `student_id` looked like one namespace. It was one namespace filled by two
 * mechanisms that cannot see each other:
 *
 *   AR arm     final S### numbers come from a CENTRAL Firestore transaction
 *              (reserveStudentId), so two devices never mint the same one.
 *   Paper arm  the kiosks are UNAUTHENTICATED by design — that is what a paper
 *              condition is — so they cannot reserve anything. They mint from
 *              `mappings.nextStudentNum`, a device-local localStorage counter
 *              that starts at 1.
 *
 * So a kiosk's `S001` and an AR student's reserved `S001` are two different
 * students, and every analysis keyed on `student_id` merges them silently.
 *
 * Decided: a separate namespace GOING FORWARD plus a dated seam — the same
 * treatment the info-sharing dedupe discontinuity received. Paper students
 * minted from now on are `P###`; codes already assigned are adopted unchanged,
 * so nobody is re-keyed mid-study.
 *
 * ⚠ THE HALF-PAIR THE ROW COULD HAVE SHIPPED. `firestore.rules` allowlists the
 * id shapes a client may write to `/pseudonymised_ids` (`isOpaqueToken`). A
 * `P###` client change WITHOUT the matching rules line means every paper
 * student's pseudonym write is denied — silently, on a kiosk with no teacher
 * watching it. Both halves are asserted here.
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
const SRC = read('ar-app/js/pseudonymised-ids.js');
const RULES = read('firestore.rules');
const EXPORT = read('ar-app/analytics/data-export.js');
// The seams moved here, out of the export modules. See export-seams.js.
const SEAMS_SRC = read('ar-app/analytics/export-seams.js');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real module over a Map-backed localStorage, with Firebase absent. */
function loadIds(seed = null) {
    const store = new Map();
    if (seed) store.set('marsvet_pseudonymised_ids', JSON.stringify(seed));
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        JSON, Math, Date, Object, Array, String, Number, Promise, Set, Map,
        crypto: { getRandomValues: (a) => a.fill(7) },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const ids = ctx.PseudonymisedIds || ctx.window.PseudonymisedIds;
    assert.ok(ids, 'the module must expose PseudonymisedIds');
    return {
        ids,
        stored: () => JSON.parse(store.get('marsvet_pseudonymised_ids') || '{}'),
    };
}

// ---------------------------------------------------------------------------
// The namespaces cannot meet.
// ---------------------------------------------------------------------------

test('a paper-arm student is minted into P, not S###', () => {
    // Second seam: kiosk identities now mint the DETERMINISTIC form
    // P_xxxxxxxx (derived from the identity's own opaque hash) instead of a
    // device-local P### counter — same namespace separation, plus the same
    // code on every device.
    const { ids } = loadIds();
    const code = ids.resolveFreeTextStudentId('B2', 'Μαρία');
    assert.match(code, /^P_[0-9a-f]{8}$/, `paper students must not take an S### — got ${code}`);
});

test('the AR arm still mints S###', () => {
    // The other half of "cannot collide": if the AR prefix ever changes to P
    // the two namespaces have simply swapped, not separated.
    const { ids } = loadIds();
    const code = ids.assignStudentId('student_ar_1');
    assert.match(code, /^S\d{3,}$/);
});

test('the namespaces cannot meet — the collision, demonstrated closed', () => {
    // Both arms used to count from 1 into the same namespace. The paper arm
    // now derives its code from the identity hash, so the two shapes cannot
    // be equal by construction.
    const { ids } = loadIds();
    const ar = ids.assignStudentId('student_ar_1');
    const paper = ids.resolveFreeTextStudentId('B2', 'Μαρία');
    assert.equal(ar, 'S001');
    assert.match(paper, /^P_[0-9a-f]{8}$/);
    assert.notEqual(ar, paper, 'one code, two children — the whole finding');
});

test('paper ids are deterministic, distinct, and consume no counter', () => {
    const { ids, stored } = loadIds();
    const a = ids.resolveFreeTextStudentId('B2', 'Μαρία');
    const b = ids.resolveFreeTextStudentId('B2', 'Γιώργος');
    assert.match(a, /^P_[0-9a-f]{8}$/);
    assert.match(b, /^P_[0-9a-f]{8}$/);
    assert.notEqual(a, b, 'two children, two codes');
    // The device-local paper counter is legacy state now: minting from it is
    // what let a SECOND kiosk device re-issue the same P### to a different
    // child. Deterministic codes must leave it untouched.
    assert.equal(stored().nextPaperNum || 1, 1, 'no paper counter consumed');
    assert.equal(stored().nextStudentNum || 1, 1, 'and no AR number either');
});

test('the same identity mints the SAME code on a second device', () => {
    // The cross-device half of the finding: kiosks multiply (second tablet,
    // shared link, between-waves reset), and the counter re-minted P001 for
    // a different child on each fresh device while the same child got a
    // different code per device — merging strangers and splitting waves.
    const first = loadIds();
    const second = loadIds(); // fresh storage = a different kiosk device
    assert.equal(
        first.ids.resolveFreeTextStudentId('B2', 'Μαρία'),
        second.ids.resolveFreeTextStudentId('B2', 'Μαρία'),
        'one child, one code, every device');
    assert.notEqual(
        second.ids.resolveFreeTextStudentId('B2', 'Μαρία'),
        second.ids.resolveFreeTextStudentId('B2', 'Γιώργος'),
        'two children never share a code');
});

// ---------------------------------------------------------------------------
// Nobody is re-keyed, which is what makes it a seam and not a migration.
// ---------------------------------------------------------------------------

test('a paper student who already has an S### KEEPS it', () => {
    // The study is live-ish and codes may already exist on kiosks. Re-keying
    // would orphan every row that student has already answered under the old
    // code — the exact harm the finding was fixed to prevent.
    const { ids } = loadIds();
    const first = loadIds();
    // Derive the canonical key the same way the module does, then pre-seed it.
    const key = first.ids.freeTextIdentityKey('B2', 'Μαρία');
    const { ids: ids2 } = loadIds({
        students: { [key]: 'S007' },
        reverseStudents: { S007: key },
        nextStudentNum: 8,
        nextPaperNum: 1,
        teams: {}, classrooms: {}, schools: {}, teachers: {}, reverseTeams: {},
        nextTeamNum: 1, nextClassroomNum: 1, nextSchoolNum: 1, nextTeacherNum: 1,
    });
    assert.equal(ids2.resolveFreeTextStudentId('B2', 'Μαρία'), 'S007',
        'an existing code must be adopted, never replaced');
    void ids;
});

test('the same paper student resolves to the same P### twice', () => {
    const { ids } = loadIds();
    const a = ids.resolveFreeTextStudentId('B2', 'Μαρία');
    const b = ids.resolveFreeTextStudentId('B2', 'Μαρία');
    assert.equal(a, b);
});

// ---------------------------------------------------------------------------
// The half-pair: rules must accept what the client now mints.
// ---------------------------------------------------------------------------

test('firestore.rules accepts P### as an opaque token', () => {
    const at = RULES.indexOf('function isOpaqueToken(v)');
    assert.notEqual(at, -1);
    const fn = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(fn, /\^P\[0-9\]\{3,\}\$/,
        'without this every paper student\'s pseudonym write is denied, silently');
    // Open-ended digits, for the reason already documented beneath the helper:
    // a counter running past its padding must not become a denied write.
    assert.ok(!/\^P\[0-9\]\{3\}\$/.test(fn), 'the digit count must stay open-ended');
});

test('the rules still refuse the PII shapes the allowlist exists for', () => {
    const at = RULES.indexOf('function isOpaqueToken(v)');
    const fn = RULES.slice(at, RULES.indexOf('\n    }', at));
    // A widened allowlist is only safe if it did not become a wildcard.
    assert.ok(!/\.\*/.test(fn), 'no catch-all pattern may have crept in');
    assert.ok(!/\^P\.\+/.test(fn), 'the paper pattern must be digits, not free text');
});

// ---------------------------------------------------------------------------
// The seam travels with the data.
// ---------------------------------------------------------------------------

test('the seam ships from the export a page actually loads', () => {
    // The trap the row had to avoid, later generalised. The original
    // knownDiscontinuities block lived in analytics/research-data-export.js —
    // which NO page loads, so it reached no analyst. The row put its own seam
    // in data-export.js instead; a later fix moved all three into
    // analytics/export-seams.js, loaded by every page that exports, so getting
    // the placement right is no longer a thing each seam's author must notice.
    const hub = read('ar-app/hub.html');
    assert.match(hub, /<script src="analytics\/data-export\.js">/,
        'the hub must still load the export module');
    assert.match(hub, /<script src="analytics\/export-seams\.js">/,
        'and the seams with it — a seam in a file the page does not load is this row again');

    const ctx = {};
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    const seam = ctx.MARSVET_exportSeams().knownDiscontinuities
        .find((d) => d.id === '33b-paper-id-namespace');
    assert.ok(seam, 'the paper-id seam must survive into the published metadata');

    // Attached to every metadata block the shipping export builds.
    const uses = code(EXPORT).split('...marsvetExportSeams()').length - 1;
    assert.equal(uses, 3,
        `the seams must be attached to every export metadata block, found ${uses}`);
});

test('the seam says how to read an id, not just that something changed', () => {
    const ctx = {};
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SEAMS_SRC, ctx);
    const seam = ctx.MARSVET_exportSeams().knownDiscontinuities
        .find((d) => d.id === '33b-paper-id-namespace');

    assert.match(seam.howToTell, /./, 'an analyst needs to know what P and S mean');
    // The honest part: a leading S is ambiguous, and saying so is the point.
    assert.match(seam.howToTell, /cannot be told apart from the/,
        'the seam must admit that a pre-seam paper id is indistinguishable from an AR one');
    assert.equal(seam.boundaryIsApproximate, true,
        'the boundary is per-device, like the O-07 seam — a PWA reaches devices when they reload');
    // "For the codebook, never a filter" is a claim about CODE, so assert it
    // against the code rather than against the prose beside it: the date must
    // appear exactly once across the seam module AND the export — its own
    // definition — so nothing can be comparing rows against it.
    assert.equal(SEAMS_SRC.split('changeCommittedUtc').length - 1, 1,
        'changeCommittedUtc is referenced more than once — something may be filtering on it');
    assert.ok(!/changeCommittedUtc/.test(EXPORT),
        'the export must not reference the seam date at all — it is codebook, never a filter');
});
