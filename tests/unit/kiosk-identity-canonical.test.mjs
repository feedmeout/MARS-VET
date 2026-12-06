/**
 * A paper-arm student's own waves did not join to each
 * other.
 *
 * The two kiosk pages derived DIFFERENT raw identities for the same person:
 *
 *   paper-survey.html          getStudentPseudoIdForFreeText(name)
 *   research-questionnaire.html getStudentPseudoIdForFreeText(
 *                                   (cls ? cls + '::' : '') + name.toLowerCase())
 *
 * Different raw text folds to a different opaque key, which mints a different
 * S###. So Giannis's station micro-surveys carried one code and his T1/T2/T3
 * questionnaires carried another, and the researcher merging the paper exports
 * on student_id got two half-people instead of one participant — silently, and
 * on the within-subject axis the whole paper arm exists to measure.
 *
 * Both pages now call ONE canonical resolver. It also adopts whichever code
 * either page had already assigned, so nobody already part-way through the
 * study is re-keyed and orphaned from their own earlier answers.
 *
 * SECOND HALF — closed later, by the paper-id namespace. The row also covered kiosk-minted
 * S### colliding with the AR arm's centrally-reserved S###: two different
 * people sharing a code across conditions. The two options were having the
 * kiosks reserve S### centrally, or giving the paper arm its own id
 * namespace. The namespace was chosen, so kiosk students are `P###`
 * from that build onward and codes already assigned are adopted unchanged.
 * The tests at the foot of the suite pinned the collision as open; they now pin
 * it as closed, and pin why the kiosks still do not reserve: they sign in
 * anonymously (js/kiosk-auth.js, and the rules require it since kiosk sign-in
 * step two) but never load the reservation machinery.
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
const SURVEY = read('ar-app/paper-survey.html');
const QUEST = read('ar-app/research-questionnaire.html');
const RULES = read('firestore.rules');

// Code only — the fix quotes both old derivations in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const KEY = 'marsvet_pseudonymised_ids';

/** One kiosk browser. Its localStorage persists across calls, like a kiosk. */
function kiosk(seed = null) {
    const store = new Map();
    if (seed) store.set(KEY, JSON.stringify(Object.assign({
        students: {}, teams: {}, classrooms: {}, schools: {}, teachers: {},
        reverseStudents: {}, reverseTeams: {},
        nextStudentNum: 1, nextTeamNum: 1, nextClassroomNum: 1,
        nextSchoolNum: 1, nextTeacherNum: 1,
    }, seed)));
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
    };
    const win = { localStorage };
    const ctx = { window: win, localStorage, console: { log() {}, warn() {}, error() {} } };
    ctx.globalThis = ctx;
    vm.runInNewContext(PSEUDO, ctx);
    return {
        P: win.PseudonymisedIds,
        mappings: () => JSON.parse(store.get(KEY) || '{}'),
    };
}

// The two derivations exactly as they shipped.
const oldSurveyRaw = (cls, name) => String(name).trim();
const oldQuestRaw = (cls, name) => (String(cls).trim() ? String(cls).trim() + '::' : '') +
    String(name).trim().toLowerCase();

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('one student, both pages, ONE code', () => {
    const k = kiosk();
    const fromSurvey = k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulos');
    const fromQuest = k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulos');
    // P, not S###, since the fix; deterministic P_hash since the second
    // seam — see the section at the foot of the suite.
    assert.match(fromSurvey, /^P_[0-9a-f]{8}$/);
    assert.equal(fromSurvey, fromQuest);
});

test('the two OLD derivations really did diverge — demonstrated', () => {
    const k = kiosk();
    const a = k.P.opaqueLocalKey(oldSurveyRaw('Β2', 'Giannis Papadopoulos'));
    const b = k.P.opaqueLocalKey(oldQuestRaw('Β2', 'Giannis Papadopoulos'));
    assert.notEqual(a, b, 'different opaque keys');
    // Which is two different S### out of getStudentPseudoId.
    assert.notEqual(k.P.getStudentPseudoId(a), k.P.getStudentPseudoId(b));
});

test('re-typing the name differently still lands on the same code', () => {
    // The kiosk identity is re-typed at every wave. Case and stray whitespace
    // are the difference between a joined participant and two half-people.
    const k = kiosk();
    const first = k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulos');
    for (const [cls, name] of [
        ['Β2', 'giannis papadopoulos'],
        ['Β2', '  Giannis   Papadopoulos  '],
        ['β2', 'GIANNIS PAPADOPOULOS'],
        [' Β2 ', 'Giannis Papadopoulos'],
    ]) {
        assert.equal(k.P.resolveFreeTextStudentId(cls, name), first,
            `"${cls}" / "${name}" must resolve to ${first}`);
    }
});

test('punctuation in the class name is normalised the same way both times', () => {
    const k = kiosk();
    const a = k.P.resolveFreeTextStudentId('Β2 - Τουρισμός', 'Maria K');
    const b = k.P.resolveFreeTextStudentId('Β2 — Τουρισμός!', 'maria k');
    assert.equal(a, b);
});

test('two DIFFERENT students still get different codes', () => {
    // Normalising must not become collapsing.
    const k = kiosk();
    const a = k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulos');
    const b = k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulou');
    const c = k.P.resolveFreeTextStudentId('Β3', 'Giannis Papadopoulos');
    assert.equal(new Set([a, b, c]).size, 3);
});

test('a blank name resolves to nothing, never to a shared code', () => {
    const k = kiosk();
    for (const name of ['', '   ', null, undefined]) {
        assert.equal(k.P.resolveFreeTextStudentId('Β2', name), null);
    }
});

test('no class typed is still a usable identity', () => {
    // The RESOLVER tolerates a blank class — it must, because it also has to
    // reproduce codes minted before either page asked for one. What changed is
    // upstream: neither kiosk page will now submit without a class (on the
    // survey and on the questionnaire — pinned two tests below), so nothing in
    // the study reaches the blank-class shape by accident any more.
    const k = kiosk();
    const a = k.P.resolveFreeTextStudentId('', 'Giannis');
    assert.match(a, /^P_[0-9a-f]{8}$/);
    assert.equal(k.P.resolveFreeTextStudentId(null, 'giannis'), a);
});

// ---------------------------------------------------------------------------
// …and neither kiosk page lets a student REACH that shape.
// ---------------------------------------------------------------------------

test('neither kiosk page submits without a class', () => {
    // The join key is class + name. A page that accepts one half mints a code
    // no other page reproduces, which is precisely the split the fix closed —
    // reopened by an empty box. paper-survey.html got the class guard in an earlier fix;
    // research-questionnaire.html did not, so a kiosk student could file every
    // wave under a class-less code.
    for (const [label, body] of [['paper-survey', code(SURVEY)], ['questionnaire', code(QUEST)]]) {
        assert.match(body, /Enter the class first/,
            label + ' must refuse a blank class');
        assert.match(body, /getElementById\('class-name'\)\.focus\(\)/,
            label + ' must send the student to the box it is complaining about');
    }
});

test('the questionnaire refuses BEFORE it derives an id', () => {
    // A guard that runs after the pseudonym is minted has already done the
    // damage — the code is in the map and adopted from then on.
    const body = code(QUEST);
    const guard = body.indexOf('Enter the class first');
    const derive = body.indexOf('resolveFreeTextStudentId');
    assert.ok(guard > 0 && derive > 0, 'both landmarks present');
    assert.ok(guard < derive, 'the blank-class guard precedes every id derivation');
});

test('the signed-in paper bridge needs both halves too', () => {
    // AUTO_ID students skip the guard by design (their code comes from the
    // account). The bridge to their kiosk rows, though, is derived from the
    // typed class + name, so it must require both or mint an unjoinable code.
    assert.match(code(QUEST),
        /_isPaper && name && cls && window\.PseudonymisedIds/,
        'the bridge requires a class as well as a name');
});

test('the identity hint is shown to whoever sees the identity boxes', () => {
    // It used to be un-hidden only inside the signed-in PAPER branch, so the
    // pure-kiosk student — the only one whose typing IS their research code —
    // never got the instruction that makes their waves join.
    const body = code(QUEST);
    assert.match(body,
        /hint\.style\.display = manual\.style\.display === 'none' \? 'none' : '';/,
        'hint visibility follows the manual identity block');
    // And it is no longer un-hidden by the arm-specific branch alone.
    assert.doesNotMatch(body, /if \(_paperArm\) \{\s*const hint/);
});

// ---------------------------------------------------------------------------
// Nobody already in the study is re-keyed.
// ---------------------------------------------------------------------------

test('a student who did the micro-survey first keeps that code', () => {
    // Their earlier rows carry it. Minting a fresh one would orphan them —
    // the same failure in a new place.
    const k = kiosk();
    const legacyKey = k.P.opaqueLocalKey(oldSurveyRaw('Β2', 'Giannis Papadopoulos'));
    const wasAssigned = k.P.getStudentPseudoId(legacyKey);
    assert.match(wasAssigned, /^S\d{3}$/);

    const now = k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulos');
    assert.equal(now, wasAssigned, 'adopted, not re-minted');
});

test('a student who did the questionnaire first keeps THAT code', () => {
    const k = kiosk();
    const legacyKey = k.P.opaqueLocalKey(oldQuestRaw('Β2', 'Giannis Papadopoulos'));
    const wasAssigned = k.P.getStudentPseudoId(legacyKey);

    const now = k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulos');
    assert.equal(now, wasAssigned);
});

test('the adopted legacy key is scrubbed, not left as a second identity', () => {
    // Two keys pointing at one code would re-mint on the next cleanup and is
    // exactly the plain-name residue the fix removed.
    const k = kiosk();
    const legacyKey = k.P.opaqueLocalKey(oldSurveyRaw('Β2', 'Giannis'));
    k.P.getStudentPseudoId(legacyKey);
    k.P.resolveFreeTextStudentId('Β2', 'Giannis');

    const students = k.mappings().students;
    assert.equal(students[legacyKey], undefined, 'the old key is gone');
    assert.equal(Object.values(students).filter(v => /^S\d{3}$/.test(v)).length, 1);
});

test('a pre-namespace raw-text mapping is still adopted', () => {
    // The path that already existed. Adding legacy forms must not drop it.
    const k = kiosk({ students: { 'Giannis Papadopoulos': 'S007' }, nextStudentNum: 8 });
    assert.equal(k.P.resolveFreeTextStudentId('Β2', 'Giannis Papadopoulos'), 'S007');
    assert.equal(k.mappings().students['Giannis Papadopoulos'], undefined, 'and scrubbed');
});

test('adoption happens once — the second call is a plain lookup', () => {
    const k = kiosk();
    const legacyKey = k.P.opaqueLocalKey(oldQuestRaw('Β2', 'Giannis'));
    const original = k.P.getStudentPseudoId(legacyKey);
    assert.equal(k.P.resolveFreeTextStudentId('Β2', 'Giannis'), original);
    assert.equal(k.P.resolveFreeTextStudentId('Β2', 'Giannis'), original);
    assert.equal(k.mappings().nextStudentNum, 2, 'no second mint');
});

test('another student\'s legacy key is not adopted by mistake', () => {
    // The adoption walks a candidate list. A bug there would hand one
    // student another student\'s code, which is worse than the split it fixes.
    const k = kiosk();
    const otherKey = k.P.opaqueLocalKey(oldSurveyRaw('Β2', 'Maria'));
    const marias = k.P.getStudentPseudoId(otherKey);
    const giannis = k.P.resolveFreeTextStudentId('Β2', 'Giannis');
    assert.notEqual(giannis, marias);
    assert.equal(k.mappings().students[otherKey], marias, 'and Maria keeps hers');
});

// ---------------------------------------------------------------------------
// The pages.
// ---------------------------------------------------------------------------

test('both pages call the ONE resolver', () => {
    assert.match(code(SURVEY), /PseudonymisedIds\.resolveFreeTextStudentId\(rawCls, name\)/);
    assert.match(code(QUEST), /window\.PseudonymisedIds\.resolveFreeTextStudentId\(cls, name\)/);
});

test('neither page derives a raw identity of its own any more', () => {
    // The duplication IS the finding. A page that keeps its own derivation
    // re-opens it the moment the two drift again.
    assert.ok(!/const rawId = \(cls \? cls \+ '::' : ''\)/.test(code(QUEST)),
        'the questionnaire must not build its own raw id');
    assert.ok(!/getStudentPseudoIdForFreeText\(name\)/.test(code(SURVEY)),
        'the survey must not fold the bare name');
});

test('neither page can fall back to the raw name', () => {
    // Pre-existing and load-bearing: with the module absent the id is
    // empty, never the typed name.
    assert.match(code(SURVEY), /: '';/);
    assert.match(code(QUEST), /: '';/);
});

test('the survey still sanitises the class for its stationId', () => {
    // The station id is a separate concern and must keep its own shape — the
    // resolver takes the RAW class, the station id takes the sanitised one.
    const body = code(SURVEY);
    assert.match(body, /const rawCls = document\.getElementById\('class-name'\)\.value\.trim\(\);/);
    assert.match(body, /const cls = \(rawCls \|\| 'class'\)\s*\n?\s*\.replace\(\/\[\^\\p\{L\}\\p\{N\}_-\]\+\/gu, '_'\)\.slice\(0, 40\);/);
    assert.match(body, /const stationId = `paper_\$\{cls\}_W\$\{week\}_S\$\{station\}`;/);
});

// ---------------------------------------------------------------------------
// The half the resolver fix did NOT close — closed later, by an earlier fix.
// ---------------------------------------------------------------------------

test('kiosk codes are P-namespace, so the cross-arm collision is closed', () => {
    // The assertion used to read `'S001'` and `'S002'`, and said so in its
    // name: a fresh kiosk browser minted from the device-local counter, so its
    // first student took the same code the AR arm's first centrally-reserved
    // student holds. Distinct people, one id, and the 2x2 merge conflated them.
    //
    // The fix gave the paper arm its own namespace rather than authenticating
    // two deliberately-unauthenticated kiosks. The second seam then
    // replaced the still-device-local P### counter with a code DERIVED from
    // the identity's own opaque key — the counter re-minted P001 for a
    // different child on every fresh kiosk device.
    const k = kiosk();
    const giannis = k.P.resolveFreeTextStudentId('Β2', 'Giannis');
    const maria = k.P.resolveFreeTextStudentId('Β2', 'Maria');
    assert.match(giannis, /^P_[0-9a-f]{8}$/);
    assert.match(maria, /^P_[0-9a-f]{8}$/);
    assert.notEqual(giannis, maria);
    // Deterministic: the code IS the identity's opaque key, re-prefixed.
    assert.equal(giannis,
        'P_' + k.P.opaqueLocalKey(k.P.freeTextIdentityKey('Β2', 'Giannis')).slice(2));
});

test('the kiosks do not reserve S### — which is WHY it is a namespace', () => {
    // When the namespace was chosen, the kiosk pages wrote without signing in
    // and central reservation needs auth. They sign in anonymously now
    // (js/kiosk-auth.js), and since kiosk sign-in step two the
    // paper_micro_surveys create requires it.
    const at = RULES.indexOf('match /paper_micro_surveys/{surveyId} {');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    const createAt = block.indexOf('allow create:');
    const createClause = block.slice(createAt, block.indexOf(';', createAt));
    assert.match(createClause, /^allow create: if request\.auth != null &&/,
        'the kiosk create needs a signed-in caller, anonymous included');
    // Signed in, their writes carry an account, but they still mint the P_
    // namespace rather than reserve: reserveStudentId runs only through
    // FirebaseService, which neither kiosk page loads, so an anonymous kiosk
    // session never claims an S### (one claim per account would hand a whole
    // class one id).
    for (const page of [SURVEY, QUEST]) {
        assert.match(page, /firebase-auth-compat\.js/, 'the anonymous sign-in');
        assert.ok(!/analytics\/firebase-service\.js/.test(page), 'no FirebaseService, so no reservation');
    }
    // And reserveStudentId, the machinery that would fix it, needs one.
    //
    // Matched WITHOUT the declaration keyword: the fix hoisted `user` to a `let`
    // above the call so the seed step can ask whether the client is anonymous,
    // which broke a `const user = await …` anchor that was pinning the
    // declaration rather than the requirement. What the row cares about is
    // that a null auth still returns null — so that is what is asserted.
    assert.match(PSEUDO, /user = await window\.FirebaseService\.ensureAuth\(\);\s*\n\s*if \(!user\) return null;/);
});
