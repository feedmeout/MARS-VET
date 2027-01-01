/**
 * The undo strip credits the device that SUBMITTED, not whoever is LOOKING at it.
 *
 * renderUndoStrip decides its wording from the submitter's role carried on the pending document, not from `this.currentRole` (the role of the device
 * rendering the strip). In the normal case both come out right (the Recorder submits, the Recorder's screen says "Response sent", everyone else's says
 * "Recorder submitted"), but it breaks on the no-Recorder fallback, where the Recorder's seat passes to a teammate by itself (js/recorder-seat.js): every
 * screen would say "Recorder submitted", including the screen of the student who just pressed the button, about a Recorder who is not in the room. And in
 * a dyad, where one student holds the recorder seat through combined roles, the submitter would be told a different person had done it.
 *
 * `recorderStudentId` says WHO, never WHICH SEAT, so the pending document carries the submitter's role. The rule that lets the field through is part of
 * the contract: pendingSubmissions is key-locked with hasOnly, so a payload field without the rule would deny every submission in the study.
 *
 * Scope. The test drives the real label decision, lifted out of ms-states.js and executed. It does NOT exercise the full submit path (the emulator probe
 * could not get writePendingSubmission to fire in the harness). The rule half is covered by a real emulator test in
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
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const MS = read('ar-app/js/ms-states.js');
const APP = appSource();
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
    // Every screen must not say "Recorder submitted" here.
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
    // The Recorder's where one student holds two roles and that is one of them
    // (classroom-walkthrough has the case); the picked one otherwise.
    const b = code(APP);
    assert.match(b, /submittedByRole: this\._getEffectiveRoles\?\.\(\)\?\.includes\('recorder'\) \? 'recorder' : \(this\.currentRole \|\| ''\)/);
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
