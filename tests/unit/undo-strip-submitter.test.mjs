/**
 * The undo strip credited whoever was LOOKING at it.
 *
 * renderUndoStrip decided its wording from `opts.role`, and app.js passed
 * `this.currentRole` — the role of the device rendering the strip, not of the
 * device that submitted. So each teammate read the sentence off their own
 * seat.
 *
 * In the normal case that happens to come out right, which is why it survived
 * so long: the Recorder submits, the Recorder's own screen says "Response
 * sent", everyone else's says "Recorder submitted". Both true by coincidence.
 *
 * It breaks on the documented no-Recorder fallback — the escape that exists
 * precisely because the Recorder is absent (a link until 7 Dec 2026; since
 * then the Recorder's seat passes to a teammate by itself,
 * js/recorder-seat.js). Then EVERY screen said "Recorder
 * submitted", including the screen of the student who had just pressed the
 * button, about a Recorder who is not in the room. And in a dyad, where one
 * student holds the recorder seat through combined roles, the submitter was
 * told a different person had done it.
 *
 * The pending document carried no submitter role at all, so the strip could
 * not have known: `recorderStudentId` says WHO, never WHICH SEAT. The field is
 * new, and so is the rule that lets it through — pendingSubmissions is
 * key-locked with hasOnly, so adding it to the payload without the rule would
 * have denied every submission in the study.
 *
 * SCOPE OF THE TEST. It drives the real label decision, lifted out of
 * ms-states.js and executed. It does NOT exercise the full submit path: the
 * emulator probe could not get writePendingSubmission to fire in the harness
 * (identically before and after the change, so not a regression — but not a
 * verification either). The rule half is covered by a real emulator test in
 * tests/firestore-rules/pending-submissions.test.mjs.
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
const MS = read('ar-app/js/ms-states.js');
const APP = read('ar-app/app.js');
const SL = read('ar-app/js/session-lock.js');
const I18N = read('ar-app/js/login-i18n.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * The REAL label block, executed. Anchored on the two ends of the decision so
 * it cannot drift into testing a paraphrase of itself.
 */
function labelFor(opts, lang = 'en') {
    const src = code(MS);
    const from = src.indexOf('const submitterRole =');
    const to = src.indexOf('const undoLabel =');
    assert.ok(from > 0 && to > from, 'the label decision must still be one block');
    const block = src.slice(from, to);

    // The app's real strings, so a key with no entry shows up as a failure
    // rather than silently falling back to the English literal.
    const table = {};
    for (const m of I18N.matchAll(/'(submit-review\.[a-z-]+|role\.[a-z]+)':\s*\{\s*en:\s*'((?:[^'\\]|\\.)*)',\s*el:\s*'((?:[^'\\]|\\.)*)'/g)) {
        table[m[1]] = { en: m[2], el: m[3] };
    }
    const ctx = {
        opts,
        t: (key, fallback) => (table[key] ? table[key][lang] : fallback),
        result: null,
    };
    vm.createContext(ctx);
    vm.runInContext(block + '\nresult = { labelKey, labelFallback, roleLabel };', ctx);
    const r = ctx.result;
    return { ...r, text: ctx.t(r.labelKey, r.labelFallback).replace('{role}', r.roleLabel) };
}

// ── the three cases, in English ──────────────────────────────────────────

test('the submitter is told it was theirs', () => {
    const r = labelFor({ role: 'navigator', mine: true });
    assert.equal(r.labelKey, 'submit-review.sent');
    assert.match(r.text, /Response sent/);
});

test('a teammate is told the RECORDER sent it, when the recorder did', () => {
    // The case that always worked. It must keep working.
    const r = labelFor({ role: 'recorder', mine: false });
    assert.equal(r.labelKey, 'submit-review.sent-team');
    assert.match(r.text, /Recorder submitted/);
});

test('a teammate holding the Recorder\'s seat is named as the one who submitted', () => {
    // The defect. Every screen used to say "Recorder submitted" here.
    const r = labelFor({ role: 'navigator', mine: false });
    assert.equal(r.labelKey, 'submit-review.sent-by');
    assert.match(r.text, /^Navigator submitted/);
    assert.ok(!/Recorder/.test(r.text),
        'naming a Recorder who is absent by construction is the whole bug');
});

test('the submitter is never told someone else did it', () => {
    // A dyad holds two seats with one student, so `mine` is decided by
    // student id rather than by role. Whatever the seat, the student's own
    // submission reads as theirs.
    for (const role of ['navigator', 'narrator', 'recorder', 'critic', '']) {
        const r = labelFor({ role, mine: true });
        assert.equal(r.labelKey, 'submit-review.sent', 'role ' + role);
    }
});

test('a pending doc with no role says something vaguer and true', () => {
    // Written by a build from before the field existed. "A teammate" is less
    // specific than the old wording and, unlike it, not a claim about a
    // particular person.
    const r = labelFor({ role: null, mine: false });
    assert.equal(r.labelKey, 'submit-review.sent-teammate');
    assert.match(r.text, /A teammate submitted/);
});

// ── Greek ────────────────────────────────────────────────────────────────

test('both new sentences exist in Greek', () => {
    const el = labelFor({ role: 'navigator', mine: false }, 'el');
    assert.match(el.text, /Πλοηγός/, 'the role name is translated too');
    assert.ok(!/\{role\}/.test(el.text), 'the placeholder must be substituted');
    const anon = labelFor({ role: null, mine: false }, 'el');
    assert.match(anon.text, /Την έστειλε ένας συμπαίκτης/);
});

test('the substitution happens after translation', () => {
    // So Greek can put the role wherever Greek wants it, rather than being
    // forced into English word order.
    assert.match(code(MS), /\.replace\('\{role\}', roleLabel\)/);
    assert.match(I18N, /'submit-review\.sent-by':.*\{role\} submitted.*Την έστειλε ο \{role\}/);
});

// ── the field that makes it possible ─────────────────────────────────────

test('the pending doc records which role submitted', () => {
    const b = code(SL);
    assert.match(b, /submittedByRole: \(data\.submittedByRole \|\| ''\)\.toString\(\)\.toLowerCase\(\)\.slice\(0, 40\) \|\| null/);
});

test('and the submitting device fills it with its own seat', () => {
    const b = code(APP);
    assert.match(b, /submittedByRole: this\.currentRole \|\| ''/);
});

test('the strip reads the doc, not the local role', () => {
    const b = code(APP);
    const at = b.indexOf('window.MarsStates.renderUndoStrip({');
    assert.notEqual(at, -1);
    const call = b.slice(at, b.indexOf('});', at));
    assert.match(call, /role: data\.submittedByRole \|\| null/);
    assert.ok(!/role: this\.currentRole/.test(call), 'the reader\'s own seat is gone');
    assert.match(call, /mine: !!\(data\.recorderStudentId && data\.recorderStudentId === this\.studentId\)/,
        'ownership is by student id — a dyad holds two seats with one person');
});

test('the rules key set admits the new field', () => {
    // pendingSubmissions is key-locked with hasOnly, so the client sending a
    // field the rule does not list denies the WHOLE write — and that write is
    // the submission. A real emulator test covers the behaviour; the case here pins
    // that the two files were changed together.
    const rules = read('firestore.rules');
    const at = rules.indexOf('function isValidPendingSubmission() {');
    const fn = rules.slice(at, rules.indexOf('\n    }', at));
    assert.match(fn, /'submittedByRole'/);
    assert.match(fn, /strUnder\(request\.resource\.data, 'submittedByRole', 64\)/);
});
