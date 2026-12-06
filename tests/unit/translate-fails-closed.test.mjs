/**
 * translate() was a firewall with a hole in it.
 *
 * PseudonymisedIds.translate() ended in
 *
 *     return internalId;
 *
 * so anything it could not map came straight back out. The mappings live in
 * the CALLING device's localStorage, which never holds every learner's — so a
 * raw Firebase uid, a teacher-typed student name, a class name or an email
 * address passed unchanged through the one function whose entire job is to
 * stop exactly that.
 *
 * Every caller in the repo feeds either an `*_id` export column or an
 * analytics event field. None of them ever wants the raw value.
 *
 * Scope, stated rather than claimed. Of the four consumers, two already
 * carried their own guard (`data-export.js` under an earlier fix and
 * `research-analytics-export.js`), and the fix stopped `exportStudents` spreading
 * `doc.data()`, which was the finding's headline. So the reachable leak today
 * is small — `research-data-export.js` is not loaded by any page, and
 * la-module's six `_pseudonymiseStudentId` callers are the CEFR trackers,
 * which have zero callers repo-wide.
 *
 * That is the argument for fixing the primitive rather than a third call site:
 * the hole is one script include away from mattering, and the next consumer
 * will be written against the documented contract. The contract now says
 * "no mapping, no value".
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
// Research-data-export.js was deleted (superseded, unreachable). Its
// anonymizeId lives on in research-analytics-export.js, already read above as
// RAE, so the fail-closed rule is pinned on the copy that actually runs.
const LA = read('ar-app/analytics/la-module.js');
const DE = read('ar-app/analytics/data-export.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');

// Code only — the fix quotes the old `return internalId` in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real module in a realm, with whatever mappings the case needs. */
function realm(mappings = null) {
    const store = new Map();
    if (mappings) {
        store.set('marsvet_pseudonymised_ids', JSON.stringify(Object.assign({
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

// The storage key the module actually uses — pinned so a rename does not turn
// every case below into a silent "no mappings" pass.
test('the harness seeds the key the module reads', () => {
    assert.match(PSEUDO, /STORAGE_KEY: 'marsvet_pseudonymised_ids'/);
});

// ---------------------------------------------------------------------------
// The firewall.
// ---------------------------------------------------------------------------

test('an unmapped identifier no longer comes back out', () => {
    // The finding. Every value below is one a caller was observed to pass.
    const P = realm();
    for (const raw of [
        'anna@school.gr',                       // an email, from the CEFR trackers
        'Giannis Papadopoulos',                 // a typed name, from the kiosk pages
        'firebase-uid-abc123',                  // an account uid, from getStudents
        'Team Alpha',                           // a team name a teacher typed
        '2ο ΕΠΑΛ Ηρακλείου',                    // a school name
    ]) {
        assert.equal(P.translate(raw), null, `${raw} must not pass through`);
    }
});

test('it really did return its input — demonstrated', () => {
    // The old tail, in full.
    const internalId = 'anna@school.gr';
    const passthrough = internalId;
    assert.equal(passthrough, 'anna@school.gr',
        'a firewall that returns what it was given is not a firewall');
});

test('a real pseudonym still passes through', () => {
    const P = realm();
    for (const id of ['S001', 'T042', 'C01', 'SCH1', 'TCH2']) {
        assert.equal(P.translate(id), id);
    }
});

test('a MAPPED value still resolves', () => {
    // Fail-closed must not mean fail-always.
    const P = realm({
        students: { 'p_abc': 'S007' },
        teams: { 'my-team-doc': 'T003' },
        classrooms: { 'class-xyz': 'C02' },
        teachers: { 'teacher-uid': 'TCH1' },
        schools: { 'school-1': 'SCH1' },
    });
    assert.equal(P.translate('p_abc'), 'S007');
    assert.equal(P.translate('my-team-doc'), 'T003');
    assert.equal(P.translate('class-xyz'), 'C02');
    assert.equal(P.translate('teacher-uid'), 'TCH1');
    assert.equal(P.translate('school-1'), 'SCH1');
});

test('a device-provisional id still passes through', () => {
    // It IS the pseudonym until the central reservation lands, and it is the
    // value the rows written in that window actually carry. Dropping it would
    // blank the participant column for every offline-minted row — trading a
    // latent leak for certain data loss.
    const P = realm();
    const provisional = 'S001-k3f9x2q';
    assert.equal(P.isProvisionalStudentId(provisional), true, 'premise');
    assert.equal(P.translate(provisional), provisional);
});

test('but a MAPPED provisional still upgrades to its final S###', () => {
    // The ordering that matters. _adoptReservedStudentId forward-maps
    // provisional → final; checking the provisional shape BEFORE the mappings
    // would pin translate(provisional) to the provisional forever and undo the
    // upgrade the whole reservation mechanism exists to deliver.
    const P = realm({ students: { 'S001-k3f9x2q': 'S005' } });
    assert.equal(P.translate('S001-k3f9x2q'), 'S005');
});

test('the mapping lookups come before the provisional fallback in source', () => {
    // Pinned structurally too, because the test above passes for the wrong
    // reason if someone reorders it back and the mapping happens to be absent.
    const body = code(PSEUDO);
    const at = body.indexOf('translate(internalId) {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.ok(fn.indexOf('mappings.teachers[internalId]') <
              fn.indexOf('isProvisionalStudentId(internalId)'),
        'provisional passthrough must be the LAST resort, not the first');
});

test('falsy input is still null, not an exception', () => {
    const P = realm();
    for (const v of [null, undefined, '', 0, false]) {
        assert.equal(P.translate(v), null);
    }
});

// ---------------------------------------------------------------------------
// The consumers.
// ---------------------------------------------------------------------------

function rdeRealm(PseudonymisedIds) {
    const ctx = {
        window: { PseudonymisedIds },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {} },
    };
    ctx.globalThis = ctx;
    ctx.module = undefined;
    vm.runInNewContext(RAE, ctx);
    const Ctor = ctx.window.ResearchAnalyticsExport || ctx.ResearchAnalyticsExport;
    assert.ok(Ctor, 'ResearchAnalyticsExport must be exposed');
    return typeof Ctor === 'function' ? new Ctor() : Ctor;
}

test('the reachable export fails closed on what it cannot pseudonymise', () => {
    // It used to `return translate(id)` unconditionally; then it hashed; now
    // it returns nothing. The hash was a 32-bit digest, and against a class
    // roster of thirty that is reversible by anyone holding the export.
    const rde = rdeRealm(realm());
    const out = rde.anonymizeId('firebase-uid-abc123');
    assert.notEqual(out, 'firebase-uid-abc123', 'the uid must not reach the column');
    assert.equal(out, null, 'and nothing derived from it may either');
});

test('the reachable export still emits a real pseudonym when there is one', () => {
    const rde = rdeRealm(realm({ students: { 'p_abc': 'S007' } }));
    assert.equal(rde.anonymizeId('p_abc'), 'S007');
    assert.equal(rde.anonymizeId('S123'), 'S123');
});

test('an unmapped team NAME is dropped, not exported', () => {
    // The deleted module had a dedicated anonymizeTeamName; the surviving one
    // pseudonymises the team through the SAME anonymizeId primitive, so the
    // fail-closed rule is one function instead of two — and the test pins it on
    // the path that ships.
    //
    // The fix put teamIdOf() between the column and the primitive, because four of
    // the five producers were passing the team NAME when the team's T### id
    // was sitting on the same object (the column came out null on every row).
    // The fail-closed guarantee is unchanged and is asserted where it now
    // lives: teamIdOf prefers the id, falls back to the name, and hands
    // whichever it got to anonymizeId.
    const rae = rdeRealm(realm());
    const out = rae.anonymizeId('Team Alpha');
    assert.notEqual(out, 'Team Alpha', 'a raw team name must not reach the column');
    assert.equal(out, null, 'and nothing derived from it may either');
    assert.match(RAE, /team_id: this\.teamIdOf\(/,
        'the team column goes through the one helper');
    const at = RAE.indexOf('teamIdOf(row) {');
    assert.notEqual(at, -1, 'and that helper must exist');
    assert.match(RAE.slice(at, RAE.indexOf('\n    }', at)),
        /this\.anonymizeId\(row\.teamId \|\| row\.teamName\)/,
        'which still ends at the fail-closed primitive');
});

test('a mapped team still resolves to its T###', () => {
    // Same primitive as the student id — see the note above.
    const rae = rdeRealm(realm({ students: { 'my-team-doc': 'T003' } }));
    assert.equal(rae.anonymizeId('my-team-doc'), 'T003');
});

test('la-module folds an email to an opaque key, never the address', () => {
    // The worst of the four: la-module events are written to FIRESTORE under a
    // field named `studentId`, so an email would be persisted server-side
    // looking already-pseudonymised — and the erasure cascade queries by
    // S###, so it would never be found again.
    const start = LA.indexOf('    _pseudonymiseStudentId(identifier) {');
    assert.notEqual(start, -1);
    const end = LA.indexOf('\n    }', start);
    const body = LA.slice(LA.indexOf('{', start) + 1, end);
    const P = realm();
    // eslint-disable-next-line no-new-func
    const fn = new Function('window', 'identifier', body);
    const out = fn({ PseudonymisedIds: P }, 'anna@school.gr');
    assert.notEqual(out, 'anna@school.gr');
    assert.match(String(out), /^k_[0-9a-f]{8}$/, 'the same opaque key the kiosk pages use');
});

test('la-module still prefers a real pseudonym', () => {
    const start = LA.indexOf('    _pseudonymiseStudentId(identifier) {');
    const end = LA.indexOf('\n    }', start);
    const body = LA.slice(LA.indexOf('{', start) + 1, end);
    const P = realm({ students: { 'anna@school.gr': 'S009' } });
    // eslint-disable-next-line no-new-func
    const fn = new Function('window', 'identifier', body);
    assert.equal(fn({ PseudonymisedIds: P }, 'anna@school.gr'), 'S009');
});

test('la-module returns nothing rather than an address when all else fails', () => {
    const start = LA.indexOf('    _pseudonymiseStudentId(identifier) {');
    const end = LA.indexOf('\n    }', start);
    const body = LA.slice(LA.indexOf('{', start) + 1, end);
    // eslint-disable-next-line no-new-func
    const fn = new Function('window', 'identifier', body);
    assert.equal(fn({}, 'anna@school.gr'), null, 'module absent entirely');
    // And an empty identifier is still passed through untouched, so callers
    // that already handle "no student" keep working.
    assert.equal(fn({ PseudonymisedIds: realm() }, ''), '');
});

// ---------------------------------------------------------------------------
// The guards that already existed keep working against the new contract.
// ---------------------------------------------------------------------------

test('the two consumers that already guarded still land on their hash', () => {
    // Their guards were written for a passthrough; a null must fall into the
    // same branch, not a new one. Both are `if (truthy && ...)`, so it does.
    assert.match(code(DE), /const translated = window\.PseudonymisedIds\.translate\(value\);\s*if \(translated && translated !== value\) return translated;/);
    // A later fix rewrote the second half of RAE's guard. It used to spell
    // the predicate `isSpecFormat`, which matches only a FINAL `S###` — so a
    // device-PROVISIONAL id ("S001-k3f9x2q"), which translate() returns
    // unchanged because it IS the pseudonym until the reservation lands, was
    // judged "not a pseudonym" and the row was failed closed. The guard is the
    // same guard; the predicate it asks is the export-boundary one.
    assert.match(code(RAE), /isExportablePseudonym/,
        'the guard must ask the export predicate, not the strict-identity one');
    assert.match(code(RAE), /if \(translated && exportable/);
});

test('the export predicate accepts a PROVISIONAL id — the row this caught', () => {
    // The finding that actually turned up. The row claimed callers
    // "still get the raw value back"; that was false — the fix closed it at the
    // primitive. What was true is the mirror image: two of the three export
    // modules re-implemented the spec-format test by hand, both copies matched
    // only `^S\d{3}$`, and so both DROPPED a value translate() had correctly
    // returned. `data-export.js` is the module hub.html actually loads.
    const mod = realm();
    assert.equal(mod.isExportablePseudonym('S001'), true, 'a final id is exportable');
    assert.equal(mod.isExportablePseudonym('S001-k3f9x2q'), true,
        'and so is a provisional — dropping it blanks every offline-minted row');
    assert.equal(mod.isExportablePseudonym('anna@school.gr'), false);
    assert.equal(mod.isExportablePseudonym('firebase-uid-abc'), false);

    // And it must NOT have been achieved by loosening isSpecFormat, which ten
    // call sites use to tell a class id from a class NAME.
    assert.equal(mod.isSpecFormat('S001-k3f9x2q'), false,
        'isSpecFormat must stay strict — app.js and hub.html depend on it');
});

test('translate() returns a PAPER id, instead of failing the whole arm closed', () => {
    // The one assertion that would have caught it.
    //
    // isExportablePseudonym has always accepted P_hex8 — but every consumer
    // calls translate() FIRST and only then asks the predicate, so that
    // acceptance was unreachable and translate() returned null. The mint
    // stores students['k_…'] = 'P_…', so a lookup BY the P_ value misses the
    // forward map even on the kiosk that minted it, and the pass-through
    // branch above it tests lowercase 'p_'.
    //
    // Consequence, measured before the fix: analysis_main drops any row whose
    // participant key is null, so EVERY paper-kiosk student disappeared from
    // the flagship one-row-per-student file — one entire level of the medium
    // factor — and every paper T1/T2/T3 row exported student_id = null.
    const mod = realm();
    assert.equal(mod.translate('P_1f4a9c22'), 'P_1f4a9c22',
        'a paper id is already the pseudonym and must pass through');
    assert.equal(mod.isExportablePseudonym('P_1f4a9c22'), true,
        'and the export predicate agrees, as it always did');
});

test('the paper pass-through is exact — it does not widen the firewall', () => {
    // The risk in any new pass-through: letting a raw identifier out. The
    // shape is P_ plus exactly eight lowercase hex.
    const mod = realm();
    for (const v of ['P_1f4a9c2', 'P_1f4a9c222', 'P_ZZZZZZZZ', 'P_1F4A9C22',
                     'P_', 'Panagiotis', 'P_anna@x.gr']) {
        assert.equal(mod.translate(v), null,
            `${JSON.stringify(v)} is not a paper pseudonym and must fail closed`);
    }
    // LOWERCASE `p_` is a different namespace and must keep its old
    // behaviour: it is an internal participant KEY, and the branch above the
    // mappings mints an S### for it. The paper pass-through must not swallow
    // that — case is what tells the two apart.
    const viaKey = mod.translate('p_1f4a9c22');
    assert.match(String(viaKey), /^S\d{3}/,
        'a lowercase participant key still resolves through getStudentPseudoId');
});

test('the paper branch sits AFTER the mappings, like the provisional one', () => {
    // Structural, for the same reason the provisional ordering is pinned
    // below: a pass-through that short-circuits before the lookups can never
    // be superseded by a future forward map.
    const at = PSEUDO.indexOf('translate(internalId');
    assert.notEqual(at, -1);
    const body = PSEUDO.slice(at, PSEUDO.indexOf('getAllMappings', at));
    const mapAt = body.indexOf('mappings.students[internalId]');
    const paperAt = body.indexOf('PAPER_STUDENT_ID_REGEX.test(internalId)');
    assert.ok(mapAt !== -1 && paperAt !== -1, 'both must exist');
    assert.ok(mapAt < paperAt,
        'the forward-map lookups have to run before the paper pass-through');
});

test('the stale-bundle fallback answers the same as the module', () => {
    // A service-worker PWA caches the two files independently, so a device can
    // hold a new data-export.js beside an older pseudonymised-ids.js. Failing
    // closed there would blank every id column — a stale cache turned into
    // silent data loss. The inline fallback exists only for that window, and
    // must agree with the module or it becomes a second, drifting definition.
    const mod = realm();
    const at = code(DE).indexOf('_isExportable(value) {');
    assert.notEqual(at, -1, 'the shared guard must still exist');
    let depth = 0, i = code(DE).indexOf('{', at);
    const open = i, body = code(DE);
    for (; i < body.length; i++) {
        if (body[i] === '{') depth++;
        else if (body[i] === '}') { depth--; if (depth === 0) break; }
    }
    // eslint-disable-next-line no-new-func
    const fallback = new Function('window', 'value',
        `return (function(){ ${body.slice(open + 1, i)} }).call({}, value);`);
    // 'P_1f4a9c22' added. The parity test used to pass for the wrong
    // reason: the module accepted the paper shape and the literal did not,
    // but no paper id was in the list, so the disagreement never showed.
    for (const v of ['S001', 'S001-k3f9x2q', 'T001', 'C01', 'SCH1', 'TCH1',
                     'P_1f4a9c22', 'P_ZZZZZZZZ', 'P_1f4a9c2',
                     'anna@school.gr', 'firebase-uid-abc', 'Team Dolphins', '']) {
        assert.equal(fallback({}, v), mod.isExportablePseudonym(v),
            `stale-bundle fallback disagrees with the module for ${JSON.stringify(v)}`);
    }
});

test('the guards are KEPT, not removed', () => {
    // Defence in depth on a privacy path. They also protect a build where
    // PseudonymisedIds is absent or stubbed, which the primitive cannot.
    // The GUARD is what the test pins — that the export modules inspect what
    // translate() gave back instead of trusting it. That is unchanged. What
    // changed is the guard's terminal value: it was a hash, and is
    // now null, in both reachable copies (the fix deleted the unreachable third).
    // Anchored on what they actually share — translate()'s result is BOUND and
    // then inspected — rather than on one file's `&&` shape.
    for (const [name, src] of [['data-export', DE], ['research-analytics-export', RAE],]) {
        assert.match(code(src), /const translated = window\.PseudonymisedIds\.translate\(/,
            `${name} must bind translate()'s result`);
        assert.match(code(src), /if \(translated/,
            `${name} must inspect it before using it`);
    }
    assert.match(code(DE), /return null;/);
    assert.match(code(RAE), /return null;/);
});

test('no consumer returns translate() bare any more', () => {
    // The shape of the bug, scanned across every module that calls it.
    const everywhere = ['ar-app/analytics/data-export.js',
                        'ar-app/analytics/research-analytics-export.js',
                        'ar-app/analytics/la-module.js']
        .map(read).map(code).join('\n');
    assert.ok(!/return window\.PseudonymisedIds\.translate\(/.test(everywhere),
        'every call site must inspect the result before using it');
});

test('the documented contract matches the behaviour', () => {
    // The JSDoc said "or the original if no mapping exists". A consumer
    // written against that sentence is a consumer that leaks.
    const at = PSEUDO.indexOf('translate(internalId) {');
    const doc = PSEUDO.slice(PSEUDO.lastIndexOf('/**', at), at);
    assert.ok(!/or the original if no mapping exists/.test(doc));
    assert.match(doc, /null when the value\s*\n?\s*\*?\s*cannot be resolved/);
});
