/**
 * Four ways the study collected data it should not have, or collected
 * it under the wrong child's name.
 *
 * Each of the four was checked against the shipped flow before being fixed. All
 * four held; a fifth did not, and the note at the bottom of the file records
 * what it turned into instead.
 *
 * 1. TWO CHILDREN, ONE RESEARCH ID. The shared-device handover sweep deletes
 *    marsvet-participant-id and marsvet-student-id — its comment says that is
 *    "what stops the next user inheriting the demo's identity" — while
 *    preserving marsvet_pseudonymised_ids, because that blob holds every
 *    class's mappings and losing it would be worse. But two of the blob's
 *    fields are not class-wide at all: reservedStudentId and
 *    provisionalStudentId are the CURRENT DEVICE's student, and mintStudentId()
 *    returns reservedStudentId as the first thing it does.
 *
 *    Measured by running the two real modules against one fake device:
 *      A mints S007 -> sweep runs -> marsvet-participant-id null,
 *      blob still reads reservedStudentId "S007" -> B's next mint returns S007.
 *    Every event, session, submission and questionnaire B produced would be
 *    filed under A, on every shared tablet in the study.
 *
 * 2. THE QUESTIONNAIRE HAD NO CONSENT GATE OF ANY KIND. research-questionnaire
 *    .html never loads app.js, so window.ConsentManager does not exist there,
 *    and nothing between opening the link and the Firestore write asked
 *    whether the student is still in the study. A student who withdrew — the
 *    "Keep my data" branch, which is also what pressing Escape gives you —
 *    keeps their participant id, so the auto-identity banner greeted them by
 *    their research code and filed their answers. And flushQueue transmitted
 *    answers queued BEFORE a withdrawal on the next load AFTER it.
 *
 * 3. writePendingSubmission ASKED NOBODY. It holds a raw firestore handle from
 *    init() and consults neither ConsentManager nor FirebaseService's guest
 *    gate; the caller guards only on teamId && studentId && currentScenario,
 *    none of which a withdrawal clears. A student who withdrew mid-lesson kept
 *    writing their report text and their S### to Firestore.
 *
 * 4. THE QUESTIONNAIRE DRAFT CROSSED STUDENTS. Saved on every keystroke,
 *    restored unconditionally, cleared only after a COMPLETED submission. A
 *    part-filled attempt was inherited by whoever picked the tablet up next.
 *    The signed-in path is worse than the kiosk one: the logout sweep walks
 *    localStorage while the draft is in sessionStorage, so B signs in, the
 *    form silently pre-fills with A's answers, and B's own id goes on the row
 *    with no cue at all.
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
const CFG = read('ar-app/firebase-config.js');
const PID = read('ar-app/js/pseudonymised-ids.js');
const RQ = read('ar-app/research-questionnaire.html');
const SL = read('ar-app/js/session-lock.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

/** Balanced-brace extraction from an anchor. */
function block(src, anchor) {
    const at = src.indexOf(anchor);
    assert.notEqual(at, -1, anchor + ' not found');
    const open = src.indexOf('{', at + anchor.length - 1);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
    }
    throw new Error('unbalanced: ' + anchor);
}

// ── 1. the shared tablet ─────────────────────────────────────────────────

/** One device, running the REAL mint and the REAL sweep. */
function tablet() {
    const store = new Map();
    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
        key: (i) => [...store.keys()][i],
        get length() { return store.size; },
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {}, info() {} },
        JSON, Object, Array, String, Number, Math, Date, Set, Map, RegExp,
        isFinite, parseInt, parseFloat, encodeURIComponent, decodeURIComponent,
        setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
        localStorage, sessionStorage: localStorage,
        navigator: { onLine: true },
        document: { addEventListener() {}, readyState: 'complete' },
        addEventListener() {},
        crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) % 256; return a; } },
    };
    ctx.window = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(PID, ctx, { filename: 'pseudonymised-ids.js' });
    vm.runInContext(block(CFG, 'window.MARSVET_clearStudentState = function (opts) {') + ';', ctx);
    return {
        ctx, store,
        mint: (c) => ctx.window.PseudonymisedIds.mintStudentId(c),
        sweep: (o) => ctx.window.MARSVET_clearStudentState(o),
        blob: () => JSON.parse(localStorage.getItem('marsvet_pseudonymised_ids') || '{}'),
        set: (k, v) => localStorage.setItem(k, v),
        get: (k) => localStorage.getItem(k),
    };
}

/** Student A, with a central reservation landed, as _adoptReservedStudentId does. */
function seatStudentA(t) {
    t.mint('C01');
    const m = t.blob();
    m.reservedStudentId = 'S007';
    t.set('marsvet_pseudonymised_ids', JSON.stringify(m));
    t.set('marsvet-participant-id', 'S007');
    t.set('marsvet-student-id', 'S007');
}

test('the next student on a shared tablet does NOT inherit the last one\'s id', () => {
    const t = tablet();
    seatStudentA(t);
    assert.equal(t.blob().reservedStudentId, 'S007', 'A really did hold it');
    t.sweep();
    const b = t.mint('C01');
    assert.notEqual(b, 'S007',
        'B was filed as A — every event, session and questionnaire B produced');
});

test('the sweep still clears the two id keys it always cleared', () => {
    const t = tablet();
    seatStudentA(t);
    t.sweep();
    assert.equal(t.get('marsvet-participant-id'), null);
    assert.equal(t.get('marsvet-student-id'), null);
});

test('and the device identity is gone from the preserved blob too', () => {
    const t = tablet();
    seatStudentA(t);
    t.sweep();
    const m = t.blob();
    assert.equal(m.reservedStudentId, undefined);
    assert.equal(m.provisionalStudentId, undefined);
});

test('but the class-wide maps survive — losing those is the worse bug', () => {
    // The blob is preserved for a reason: it holds every class's mappings, and
    // the student who LEFT is recovered from the team document by
    // adoptStudentId(), which reads the account-keyed side of the blob.
    // Clearing it wholesale would trade one bug for its mirror image — one
    // child split across two ids instead of two children merged into one.
    const t = tablet();
    seatStudentA(t);
    const before = t.blob();
    before.students = { k_abc: 'S007' };
    before.reverseStudents = { S007: 'k_abc' };
    t.set('marsvet_pseudonymised_ids', JSON.stringify(before));
    t.sweep();
    const after = t.blob();
    assert.deepEqual(after.students, { k_abc: 'S007' }, 'the account->pseudonym roster stays');
    assert.deepEqual(after.reverseStudents, { S007: 'k_abc' });
    assert.ok(after.nextStudentNum >= 1, 'and the counter, or ids would be reissued');
});

test('the sweep is unchanged for a device that has no blob at all', () => {
    const t = tablet();
    t.set('marsvet-participant-id', 'S001');
    assert.doesNotThrow(() => t.sweep());
    assert.equal(t.get('marsvet-participant-id'), null);
});

test('an unreadable blob does not break the handover', () => {
    const t = tablet();
    seatStudentA(t);
    t.set('marsvet_pseudonymised_ids', '{not json');
    assert.doesNotThrow(() => t.sweep());
    assert.equal(t.get('marsvet-participant-id'), null,
        'the id keys still go, which is the half that always worked');
});

// ── 2. the questionnaire's consent gate ──────────────────────────────────

test('the questionnaire refuses to submit for a withdrawn device', () => {
    const b = code(RQ);
    const at = b.indexOf('async function submitQuestionnaire() {');
    assert.notEqual(at, -1);
    const head = b.slice(at, at + 2200);
    assert.match(head, /if \(consentWithdrawn\(\)\) \{/);
    const gate = head.indexOf('consentWithdrawn()');
    const save = b.indexOf('saveDoc(', at);
    assert.ok(gate !== -1 && (save === -1 || at + gate < save),
        'the refusal must come before anything is written');
});

test('it reads storage directly, because app.js is not on this page', () => {
    // Asking window.ConsentManager here would answer undefined and the gate
    // would be decorative.
    const fn = block(code(RQ), 'function consentWithdrawn() {');
    assert.match(fn, /localStorage\.getItem\('marsvet_guest_mode'\) === 'true'/);
    assert.match(fn, /c\.declined === true \|\| c\.dataCollection === false/);
    assert.ok(!/window\.ConsentManager/.test(fn));
});

test('absent is not refused — the paper arm consented on paper', () => {
    // The same page is the teacher-run kiosk for PAPER_* students, who have no
    // app consent record at all. A blanket "no record, no submission" gate
    // would silently delete an arm of the study.
    const fn = block(code(RQ), 'function consentWithdrawn() {');
    assert.match(fn, /if \(!raw\) return false;/);
    assert.match(fn, /catch \(e\) \{\s*return false;/, 'unreadable storage is not a withdrawal');
});

test('a withdrawal stops the queue from transmitting later', () => {
    const fn = block(code(RQ), 'async function flushQueue() {');
    assert.match(fn, /if \(consentWithdrawn\(\)\) return;/);
    const at = fn.indexOf('consentWithdrawn()');
    const read = fn.indexOf('QUEUE_KEY');
    assert.ok(at < read, 'refuse before touching the queue');
});

test('the queue is left in place, not destroyed', () => {
    // It is the student's own data, and the "Delete my data" branch of
    // withdrawal already clears it. A device merely holding it has published
    // nothing.
    const fn = block(code(RQ), 'async function flushQueue() {');
    const guard = fn.slice(fn.indexOf('consentWithdrawn()'), fn.indexOf('consentWithdrawn()') + 120);
    assert.ok(!/removeItem/.test(guard));
});

// ── 3. the pending submission ────────────────────────────────────────────

test('a withdrawn student stops writing their report to Firestore', () => {
    const fn = block(code(SL), 'async writePendingSubmission(data) {');
    assert.match(fn, /if \(this\._consentWithdrawn\(\)\) \{/);
    const gate = fn.indexOf('_consentWithdrawn()');
    const write = fn.indexOf('.set(doc)');
    assert.ok(gate !== -1 && gate < write, 'before the write, not after');
});

test('it can answer on the AR page, where ConsentManager does not exist', () => {
    // scene-viewer.html loads session-lock.js and NOT app.js, so a gate that
    // only asked window.ConsentManager would wave everything through on the
    // surface where most of a lesson happens.
    const fn = block(code(SL), '_consentWithdrawn() {');
    assert.match(fn, /window\.ConsentManager/, 'prefer the real thing when it is there');
    assert.match(fn, /localStorage\.getItem\('marsvet_guest_mode'\) === 'true'/,
        'and read storage directly when it is not');
    assert.match(fn, /return false;/, 'unknown is not refused');
});

// ── 4. the draft that crossed students ───────────────────────────────────

test('a draft records WHO was answering', () => {
    const fn = block(code(RQ), 'function saveDraft() {');
    assert.match(fn, /owner: draftOwner\(\)/);
    const owner = block(code(RQ), 'function draftOwner() {');
    assert.match(owner, /if \(AUTO_ID\) return 'id:' \+ AUTO_ID;/);
    assert.match(owner, /return both === '\|' \? '' : 'free:' \+ both;/,
        'a kiosk student who has typed nothing yet owns nothing yet');
});

test('a draft that is not provably yours is never adopted silently', () => {
    const b = code(RQ);
    const at = b.indexOf('const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY)');
    assert.notEqual(at, -1);
    const region = b.slice(at, at + 1400);
    assert.match(region, /draft\.owner !== '' && draft\.owner === draftOwner\(\)/);
    assert.match(region, /offerDraft\(adopt\)/,
        'offered, because binning it would lose a real student\'s answers to a refresh');
});

test('the offer does not tell the next student whose answers they are', () => {
    // Naming the previous student to the next one would be its own leak on a
    // shared kiosk.
    const fn = block(code(RQ), 'function offerDraft(adopt) {');
    assert.match(fn, /Υπάρχουν μισοσυμπληρωμένες απαντήσεις σε αυτή τη συσκευή/, 'EL');
    assert.match(fn, /There are unfinished answers on the device/, 'EN');
    assert.ok(!/AUTO_ID|student-name|draft\.owner/.test(fn),
        'the previous student is not named or hinted at');
});

test('accepting the offer re-stamps the draft as the new owner\'s', () => {
    const fn = block(code(RQ), 'function offerDraft(adopt) {');
    assert.match(fn, /adopt\(\);[\s\S]*saveDraft\(\);/);
});

test('declining it clears the answers, not just the bar', () => {
    const fn = block(code(RQ), 'function offerDraft(adopt) {');
    const no = fn.slice(fn.indexOf('no.onclick'));
    assert.match(no, /clearDraft\(\);/);
    assert.match(no, /delete answerStash\[k\]/);
    assert.match(no, /renderForm\(\);/);
});

// ── 5. the wave the teacher chose ────────────────────────────────────────

test('a teacher-set wave cannot be changed by the student', () => {
    const b = code(RQ);
    const at = b.indexOf("if (t === '1' || t === '2' || t === '3') {");
    assert.notEqual(at, -1);
    const region = b.slice(at, at + 700);
    assert.match(region, /sel\.disabled = true;/);
    assert.match(region, /teacherWave = 'T' \+ t;/);
});

test('and the kiosk hand-over puts it back', () => {
    const fn = block(code(RQ), 'function resetForNextStudent() {');
    assert.match(fn, /restoreTeacherWave\(\);/);
});

test('with no ?t= the select stays live — that is the teacher choosing', () => {
    // Disabling it unconditionally would leave no way to pick a wave at all.
    const fn = block(code(RQ), 'function restoreTeacherWave() {');
    assert.match(fn, /if \(!sel \|\| !teacherWave\) return;/);
});

// ── the claim that did not hold ──────────────────────────────────────────

test('the paper-arm erasure guard is deliberately narrow — leave it', () => {
    // The claim that pseudonymised-ids.js's shape guard is why paper-arm
    // participants cannot be erased does not hold: no P_
    // value can reach that guard in the first place (every input is gated to
    // spec-format S###), and the narrowness is documented — a P_ sitting in a
    // shared kiosk's map belongs to whichever child last typed a name in, so
    // filing it for erasure would delete a THIRD PARTY's data.
    //
    // Pinned here so nobody "fixes" it later. The real gap — the paper arm
    // has no consent notice and no withdrawal route — is a product decision,
    // not a line change, and is recorded as open rather than guessed at here.
    const fn = block(code(PID), 'getDeviceStudentIds(');
    assert.match(fn, /if \(!this\.STUDENT_ID_REGEX\.test\(id\) && !this\.isProvisionalStudentId\(id\)\) return;/,
        'the guard stays exactly as it is');
});
