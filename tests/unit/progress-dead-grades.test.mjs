/**
 * The student progress page was showing a permanent zero.
 *
 * An earlier fix collapsed two grading paths to one and removed the analytics rubric
 * modal. That modal was the only writer of `marsvet_grades` and of the `grade`
 * field on `writing_submission` events. The row recorded the consequence as
 * *"`student-progress.html`'s grades block now has no writer"* and judged it
 * harmless, because both keys are `localStorage` written on the **grading
 * teacher's** device and the progress page opens on the **student's**.
 *
 * THAT UNDERSTATED IT. `grades` is not just empty — it is empty *forever*, and
 * five things were derived from it:
 *
 *     technical     = grades.reduce(... g.accuracy ...) * 8        -> always 0
 *     collaboration = grades.reduce(... g.collaboration ...) * 8   -> always 0
 *     Team Player / On Target / Vocabulary Master                  -> never unlock
 *     renderFeedback(grades)                                       -> always empty
 *                                                   (at the time — see below)
 *
 * So every real student saw **Collaboration 0%, "Beginner"** on every visit,
 * whatever they did, and three achievement tiles they could not earn. Demo mode
 * seeds `grades`, so the demo showed all of it working — which is why it went
 * unnoticed.
 *
 * REMOVED, NOT REPOINTED. An earlier decision settled the shape: a value that is always the
 * same is worse than no value, because it looks like a measurement.
 * Communication and Professionalism stay — they are computed from evidence the
 * app really persists (words written, per-session CASES quality). The removed
 * pair had nothing else, and inventing a source would put a fabricated
 * assessment in front of a child: an earlier decision already established that
 * turn-taking is per-device and measures almost nothing, so there is no honest
 * collaboration signal to substitute.
 *
 * The remaining option — publishing team grades where a student can read them —
 * was a research-consent question about a study with minors, not a wiring fix,
 * and was NOT taken by the follow-up.
 *
 * A LATER FIX TOOK IT. The consent question was decided (students see
 * their grades after completing a weekly class): firestore.rules now opens
 * `gradingDecisions` to the OWNING TEAM by roster membership, and
 * student-progress.html reads it and feeds real marks and feedback into
 * `renderFeedback`, which is therefore no longer always empty. The removals
 * above stand — the always-zero bars and unearnable tiles were never wired
 * back — and the two grade-read cases at the end pin the scope of the read rule
 * and the wiring that makes it worth having.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/student-progress.html');
const code = (s) => s.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// The dead sources are gone, and stay gone.
// ---------------------------------------------------------------------------

test('`marsvet_grades` is no longer read — nothing has ever written it', () => {
    // Comments stripped: the explanation of the removal names the key.
    assert.ok(!/marsvet_grades/.test(code(SRC)),
        'a read of a store with no writer produces a permanent zero, not a blank');
});

test('and it genuinely has no writer, anywhere in the tree', () => {
    // The premise, checked rather than trusted — having no writer is what makes
    // removal correct rather than destructive. If a writer ever appears, the
    // test fails and the removals above should be revisited.
    const writers = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            const body = code(readFileSync(full, 'utf8'));
            if (/setItem\(\s*['"]marsvet_grades/.test(body)) writers.push(full.replace(repo + '/', ''));
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(writers, [], `marsvet_grades now has a writer: ${writers.join(', ')}`);
});

test('no grade is read off a writing_submission event either', () => {
    assert.ok(!/e\.data\.grade/.test(code(SRC)),
        'the rubric wrote that field; an earlier fix removed the rubric');
});

// ---------------------------------------------------------------------------
// Nothing on the page can display a permanent zero.
// ---------------------------------------------------------------------------

test('the two always-zero competency bars are gone — markup AND code', () => {
    const body = code(SRC);
    for (const id of ['bar-technical', 'bar-collaboration',
                      'level-technical', 'level-collaboration']) {
        assert.ok(!body.includes(id),
            `${id} survives — it can only ever render 0% / "Beginner"`);
    }
    // And the two that remain are still driven.
    assert.match(body, /setBar\('bar-communication', communication\)/);
    assert.match(body, /setBar\('bar-professional', professional\)/);
});

test('no bar is set to a constant', () => {
    // The lazy version of the fix: keep the bar, hard-code the zero. That
    // displays the same false statement with less code to notice it by.
    const consts = code(SRC).match(/setBar\('[^']+',\s*[0-9]+\s*\)/g) || [];
    assert.deepEqual(consts, [],
        `a bar is painted with a literal: ${consts.join(', ')}`);
});

test('the surviving bars are computed from evidence, not from grades alone', () => {
    const body = code(SRC);
    assert.match(body, /communication = Math\.min\(100, \(totalWords \/ 50\)/,
        'Communication must still derive from words actually written');
    assert.match(body, /sessionPoints = evidence\.reduce/,
        'Professionalism must still derive from per-session quality');
});

// ---------------------------------------------------------------------------
// Achievements: keyed, and only the earnable ones.
// ---------------------------------------------------------------------------

test('achievements are keyed, not indexed by position', () => {
    // The original walked querySelectorAll('.achievement') and assigned by
    // index, so removing any tile silently re-points every later one — a
    // student earning "Word Smith" and being shown "On Target".
    const body = code(SRC);
    assert.ok(!/achievements\[\d\]/.test(body),
        'positional assignment must not come back — removing a tile re-points the rest');
    assert.match(body, /\.achievement\[data-achv="\$\{key\}"\]/);
});

test('only the three earnable achievements remain, and each has its key', () => {
    const keys = [...SRC.matchAll(/data-achv="([a-zA-Z]+)"/g)].map((m) => m[1]);
    assert.equal(keys.join(','), 'firstSteps,wordSmith,risingStar');
    // Every rendered tile must carry a key, or it can never be unlocked.
    // The negative lookahead matters: `class="achievement locked" data-achv=`
    // CONTAINS `class="achievement locked"`, so a bare substring count matches
    // the keyed tiles too and can never reach zero.
    const keyless = (SRC.match(/class="achievement locked"(?! data-achv)/g) || []).length;
    assert.equal(keyless, 0, 'a tile without data-achv is a tile nothing can unlock');
    assert.equal((SRC.match(/class="achievement locked" data-achv=/g) || []).length, 3);
});

test('each surviving achievement is driven by something that can happen', () => {
    const body = code(SRC);
    assert.match(body, /if \(scenarios >= 1\) earn\('firstSteps'\)/);
    assert.match(body, /if \(words >= 500\) earn\('wordSmith'\)/);
    assert.match(body, /if \(scenarios >= 5\) earn\('risingStar'\)/);
    assert.ok(!/earn\([^)]*grades/.test(body), 'no achievement may depend on grades again');
});

// ---------------------------------------------------------------------------
// The page no longer promises what it cannot deliver.
// ---------------------------------------------------------------------------

test('the feedback empty state does not promise in-app feedback', () => {
    // It read "Feedback will appear here after teachers review your work."
    // Teachers DO review it — in the hub — but those grades live in
    // `gradingDecisions`, which firestore.rules keeps teacher-only. Nothing
    // was ever going to appear. A promise the app cannot keep is worse than an
    // empty panel.
    const i18n = read('ar-app/js/login-i18n.js');
    const at = i18n.indexOf("'progress.empty.feedback'");
    assert.notEqual(at, -1);
    const entry = i18n.slice(at, i18n.indexOf('},', at));
    assert.ok(!/will appear here/.test(entry),
        'the old promise must be gone, not just reworded around');
    assert.match(entry, /en:\s*'/);
    assert.match(entry, /el:\s*'/, 'and the replacement needs Greek, like every student-facing string');
});

test('gradingDecisions is open to the OWNING TEAM, and to nobody else', () => {
    // The case used to assert `allow read: if isTeacher();` and said: "if
    // this ever opens, the removals above become a choice again rather than a
    // constraint, and the row should be reopened as a consent question."
    //
    // It was reopened and decided: students see their grades
    // after completing a weekly class. So the constraint is gone and the
    // decision has flipped — but the reason the constraint existed has not,
    // and that is what the case guards now. A grade carries a mark and a
    // teacher's written comments about a named team's work; the only thing
    // that made teacher-only the safe default was that no narrower scope
    // existed. One does: the roster, the same anchor /teams trusts.
    //
    // The full matrix (other teams, unscoped lists, anonymous sessions,
    // legacy docs, deleted teams) is driven against the emulator in
    // tests/firestore-rules/student-reads-own-grades.test.mjs. The unit case
    // asserts only that the scope is still a scope.
    const rules = read('firestore.rules');
    const at = rules.indexOf('match /gradingDecisions/');
    // Past the match line: `match /gradingDecisions/{eventId} {` contains a `}`
    // of its own, so indexOf('}', at) closes on the path wildcard, not the
    // block, and the slice ends before a single rule.
    const bodyStart = rules.indexOf('\n', at);
    const block = rules.slice(bodyStart, rules.indexOf('\n    }', bodyStart));
    assert.ok(!/allow read: if request\.auth != null;/.test(block),
        'a bare authenticated read hands every grade in the deployment to every student');
    assert.match(block, /request\.auth\.token\.email in/,
        'the read must stay scoped by roster membership');
    assert.match(block, /allow create: if isTeacher\(\) &&/,
        'students must never write a grade');
    assert.match(block, /allow update, delete: if isTeacher\(\) &&/,
        'students must never write a grade');
});

test('and the page that was emptied now reads it', () => {
    // The removals the test file records were made because nothing could ever
    // arrive. Something can now, so the wiring has to exist — otherwise the
    // rule change is all cost and no benefit.
    const prog = read('ar-app/student-progress.html');
    assert.match(prog, /\.collection\('gradingDecisions'\)/,
        'the progress page still does not read the grades it is now allowed to');
    assert.match(prog, /firebase-auth-compat\.js/,
        'and it needs the auth SDK, or the read is anonymous and denied');
});
