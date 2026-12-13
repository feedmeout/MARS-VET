/**
 * The hand-over bar goes away, a hint states what is stored, and a sandbox reset keeps
 * every class's research arm.
 *
 *  1. "Yes, continue them" does not outlive its own offer. offerDraft() puts the bar up,
 *     and it comes down when the student starts to answer, in showDoneCard() and in
 *     resetForNextStudent() (which scrolls to the top and so parks the next student
 *     directly in front of it). Its yes handler closes over the `draft` object read once at
 *     load, while the first answer anyone gives calls saveDraft() and overwrites the stored
 *     draft; a bar left up would offer a snapshot that exists nowhere else. Student B would
 *     ignore the bar, answer items of their own, then tap "Yes, continue them", and the
 *     question ("There are unfinished answers on the device. Are they yours?") would by
 *     then be literally true of B's own work: adopt() merges A's values over B's on every
 *     shared item code and re-stamps the draft as B's, so B submits A's S-FLCAS and WTC
 *     answers under B's research code with their own destroyed. With A answering five items
 *     with 1, B ignoring the bar and answering the same five with 5, then tapping yes, the
 *     screen shows B's five 5s, and the bar is gone after "Next student".
 *  2. The identity hint states what is stored. #paper-bridge-hint must not read "Neither
 *     is stored with your answers": the NAME is folded into an opaque pseudonym, but
 *     submitQuestionnaire sets doc.classId to the raw typed text on the same document as
 *     age, gender, l1, years_english and every S-FLCAS/WTC score, and firestore.rules
 *     whitelists it. A data-handling statement shown next to the consent copy, to minors,
 *     must be true.
 *  3. "Reset sandbox" keeps every class's condition pin. mcV2ResetDefaultClass sweeps any
 *     key starting 'marsvet-' minus a PRESERVE set, which covers the cross-class blobs
 *     marsvet_teams and marsvet_pseudonymised_ids (SHARED across every class: bulk-deleting
 *     them destroys real classes' data). marsvet-condition-assignments is the same shape,
 *     one blob keyed by class name holding every class's cell of the 2x2, and is preserved
 *     too. The confirm the teacher answers says "Class settings are kept."
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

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
    // so — which is why the call belongs there instead of in two callers.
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
