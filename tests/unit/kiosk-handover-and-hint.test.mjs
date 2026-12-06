/**
 * The hand-over bar that never went away, a hint that misstated what is
 * stored, and a sandbox reset that took every class's research arm with it.
 *
 * ── "Yes, continue them" outlived its own offer ─────────────────────────────
 *
 * offerDraft() put the bar up and NOTHING took it down: not the student
 * starting to answer, not showDoneCard(), not resetForNextStudent() — which
 * scrolls to the top and so parks the next student directly in front of it.
 * Its yes handler closes over the `draft` object read once at load, while the
 * first answer anyone gives calls saveDraft() and overwrites the stored draft.
 * So the bar went on offering a snapshot that existed nowhere else.
 *
 * The failure: student B ignores the bar, answers items of their own, then
 * taps "Yes, continue them" — and the question ("There are unfinished answers
 * on the device. Are they yours?") is by then literally true of B's own work.
 * adopt() merges A's values over B's on every shared item code and re-stamps
 * the draft as B's; B submits A's S-FLCAS and WTC answers under B's research
 * code with their own destroyed.
 *
 * MEASURED against the served page — A answers five items with 1, B ignores
 * the bar and answers the same five with 5, then taps yes:
 *
 *                          before                       after
 *   what is on screen      all five back to A's 1       B's five 5s
 *   the bar after "Next    still there, and the next    gone
 *   student"               student scrolls onto it
 *
 * ── The identity hint said the class is not stored ──────────────────────────
 *
 * #paper-bridge-hint read "Neither is stored with your answers". The NAME part
 * is true — it is folded into an opaque pseudonym. The CLASS part is false:
 * submitQuestionnaire sets doc.classId to the raw typed text on the same
 * document as age, gender, l1, years_english and every S-FLCAS/WTC score, and
 * firestore.rules whitelists it. That is a factual data-handling statement,
 * shown next to the consent copy, to minors, contradicted by the code on the
 * same page. The text now says what actually happens.
 *
 * ── "Reset sandbox" deleted every class's condition pin ─────────────────────
 *
 * mcV2ResetDefaultClass sweeps any key starting 'marsvet-' minus a PRESERVE
 * set. That set was reasoned about for the other two cross-class blobs —
 * marsvet_teams and marsvet_pseudonymised_ids, under a comment saying the two
 * are SHARED across every class and bulk-deleting them destroyed real classes'
 * data — but marsvet-condition-assignments is exactly the same shape, one blob
 * keyed by class name holding every class's cell of the 2x2, and it was swept.
 * The confirm the teacher answers says "Class settings are kept."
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

const Q = read('ar-app/research-questionnaire.html');
const HUB = read('ar-app/hub.html');

/** A function body, brace-matched from its signature. */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

// ── the offer is withdrawn when it stops being true ─────────────────────────

test('answering anything takes the hand-over offer down', () => {
    const at = Q.indexOf("host.addEventListener('change'");
    assert.notEqual(at, -1, 'the answer listeners moved — re-point this test');
    const region = Q.slice(Math.max(0, at - 900), at + 300);
    assert.match(region, /const onAnswer = \(\) => \{ hideDraftOffer\(\); stashAnswers\(\); saveDraft\(\); \};/,
        'the same saveDraft that destroys the offered draft must retire the offer');
    assert.match(region, /host\.addEventListener\('change', onAnswer\)/);
    assert.match(region, /host\.addEventListener\('input', onAnswer\)/);
});

test('and a hand-over or a submit takes it down too', () => {
    // clearAnswers is the one place that runs on both — its own docstring says
    // so — which is why the call belongs there rather than in two callers.
    const fn = body(Q, 'function clearAnswers() {');
    assert.match(fn, /hideDraftOffer\(\);/);
    assert.ok(fn.indexOf('hideDraftOffer()') < fn.indexOf("host.innerHTML = ''"),
        'take it down before the screen is rebuilt under it');
    // Both callers still go through it.
    assert.ok((Q.match(/\n\s*clearAnswers\(\);/g) || []).length >= 2,
        'submit and "Next student" must both still clear');
    assert.match(body(Q, 'function resetForNextStudent() {'), /clearAnswers\(\);/);
});

test('the helper actually hides the bar, and guards a missing one', () => {
    const fn = body(Q, 'function hideDraftOffer() {');
    assert.match(fn, /getElementById\('draft-resume'\)/);
    assert.match(fn, /if \(bar\) bar\.style\.display = 'none';/);
});

test('the offer is still MADE — the fix must not have silenced it', () => {
    // A real student who refreshes mid-questionnaire has to get their answers
    // back. That is the loss path the bar exists for.
    const fn = body(Q, 'function offerDraft(adopt) {');
    assert.match(fn, /bar\.style\.display = '';/);
    assert.match(fn, /yes\.onclick = \(\) => \{/);
    assert.match(fn, /no\.onclick = \(\) => \{/);
    assert.match(Q, /offerDraft\(adopt\)/, 'init must still reach it');
});

// ── the hint tells the truth about what is stored ───────────────────────────

test('the class really is written onto the answer document', () => {
    // The premise. If the doc ever stops carrying classId, the hint has to change back.
    assert.match(Q, /doc\.classId = cls;/);
    const at = Q.indexOf('doc.classId = cls;');
    const around = Q.slice(Math.max(0, at - 400), at + 200);
    assert.match(around, /doc\.studentId = String\(pseudo\);/,
        'the name is pseudonymised on the same document the class is not');
});

test('and the hint no longer says otherwise', () => {
    const at = Q.indexOf('id="paper-bridge-hint"');
    assert.notEqual(at, -1);
    const el = Q.slice(at, Q.indexOf('</p>', at));
    assert.ok(!/Neither is stored with your answers/.test(el),
        'the false claim is back');
    assert.ok(!/Κανένα από τα δύο δεν αποθηκεύεται/.test(el),
        'and in Greek');
    assert.match(el, /Your name is not saved with your answers; it is turned into a code\./);
    assert.match(el, /Your class is saved/);
    assert.match(el, /Το όνομά σου δεν αποθηκεύεται μαζί με τις απαντήσεις σου/);
    assert.match(el, /Η τάξη αποθηκεύεται/);
});

test('both languages and the rendered default all agree', () => {
    // The element carries data-en, data-el AND the Greek text content that
    // shows before applyLang runs. A stale third copy is how a page ends up
    // telling two different students two different things.
    const at = Q.indexOf('id="paper-bridge-hint"');
    const el = Q.slice(at, Q.indexOf('</p>', at));
    assert.equal((el.match(/Η τάξη αποθηκεύεται/g) || []).length, 2,
        'the data-el attribute and the rendered default must both be updated');
});

// ── the sandbox reset keeps the class settings it promises to keep ──────────

test('the reset preserves the class→arm pins', () => {
    const at = HUB.indexOf('const PRESERVE = new Set([');
    assert.notEqual(at, -1, 'the reset moved — re-point this test');
    const set = HUB.slice(at, HUB.indexOf(']);', at));
    assert.match(set, /'marsvet-condition-assignments'/,
        'the arm of every class in the study, deleted by a sandbox reset');
    // The two it was already reasoned about alongside.
    assert.match(set, /'marsvet_teams'/);
    assert.match(set, /'marsvet_pseudonymised_ids'/);
});

test('and the sweep would otherwise still have taken it', () => {
    // Pin that PRESERVE is load-bearing here: the key starts with the very
    // prefix SHOULD_REMOVE matches, so nothing else was protecting it.
    const at = HUB.indexOf('const SHOULD_REMOVE = (key) => {');
    const fn = body(HUB, 'const SHOULD_REMOVE = (key) => {');
    assert.notEqual(at, -1);
    assert.match(fn, /if \(!key \|\| PRESERVE\.has\(key\)\) return false;/);
    assert.match(fn, /key\.startsWith\('marsvet-'\)/);
    assert.ok('marsvet-condition-assignments'.startsWith('marsvet-'));
});

test('the confirm still promises what it now delivers', () => {
    assert.match(HUB, /Class settings are kept/,
        'if this promise goes, the PRESERVE entry above needs re-deciding');
});
