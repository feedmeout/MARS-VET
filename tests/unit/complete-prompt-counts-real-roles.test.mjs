/**
 * The congratulation named a role the team was never allowed to have.
 *
 * The fix corrected the hardcoded "all four roles" in the PARTIAL writing prompt, with
 * the reasoning written into the code: a 3-member team's _allRoles is
 * deliberately shrunk to drop the Critic, so telling it to cover four roles is
 * "the same 'collect a viewpoint from a teammate who does not exist' that was
 * fixed in the completeness maths, left standing in the prose".
 *
 * The COMPLETE prompt had the identical defect and the fix did not reach it — and
 * that was invisible, because a 3-of-4 team could never reach 100% on the
 * shell, so the branch was unreachable for precisely the team the sentence is
 * wrong for. Sizing the story by presence made it reachable, and the first
 * thing a three-student team saw on finishing was:
 *
 *   "Bring together all four perspectives in your report: … and the Critic's
 *    assessment of what was done well or could be improved."
 *
 * FOUND by driving it, not by reading it: three students on a maxSize-4 team,
 * each sharing through the real button, all three devices reaching 100% — and
 * the prompt that appeared asked for a fourth.
 *
 * MEASURED after the fix, running the real module:
 *
 *   3 roles  "Bring together all three perspectives in your report: the
 *             Navigator's sequence of steps, the Narrator's account of what
 *             people said and experienced, and the Recorder's documented data."
 *   4 roles  byte-identical to the sentence that shipped
 *
 * The serial comma is kept deliberately: the only team whose wording should
 * change is the one the old sentence was wrong for.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const RASH_SRC = readFileSync(resolve(repo, 'ar-app/js/rashomon-narrative.js'), 'utf8');

/** The real module, with a team of `size` roles that has shared everything. */
function completed(size) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, JSON, Array, Object, String, Number, Set, Map, Date, isFinite,
        setTimeout: () => 0, clearTimeout() {},
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
        document: { addEventListener() {}, dispatchEvent: () => true, getElementById: () => null },
        addEventListener() {}, dispatchEvent: () => true,
        localStorage: { getItem: () => null, setItem() {} },
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(RASH_SRC, ctx);
    const R = ctx.window.RashomonNarrative;
    R.init({ id: 'hvac-refrigeration-01', locations: [{}] }, 'navigator', 0,
        { teamId: 'T1', sessionNumber: 1, teamSize: size });
    // Four roles operate in every team of two, three or four: a paired
    // seat shares both of its roles (app.js markInfoShared), so a team
    // that shared everything shared all four.
    ['navigator', 'narrator', 'recorder', 'critic']
        .forEach((r) => R.markPerspectiveShared(r, 'described_it'));
    assert.equal(R.getStoryCompleteness().isComplete, true,
        'setup: a team of ' + size + ' that shared everything must be complete');
    return R;
}

/** Exactly what shipped before the fix, for the four-role team. */
const SHIPPED_EN_4 = "Bring together all four perspectives in your report: the "
    + "Navigator's sequence of steps, the Narrator's account of what people said and "
    + "experienced, the Recorder's documented data, and the Critic's assessment of "
    + "what was done well or could be improved.";

test('a four-role team reads exactly what it read before', () => {
    // The fix must be invisible to the team the old sentence was right for.
    assert.equal(completed(4).getWritingPrompt('en'), SHIPPED_EN_4);
});

// The three cases below pinned the rule that ran a team of three WITHOUT a
// Critic ("all three perspectives", no Critic named). The study design puts
// four roles in every team — a team of three seats one student on
// Navigator+Narrator — so they now pin the replacement: every team, of any
// size, is asked for all four perspectives, and the Critic is named.

test('a team of three holds four roles and is asked for all four', () => {
    const p = completed(3).getWritingPrompt('en');
    assert.equal(p, SHIPPED_EN_4, 'the same sentence a team of four reads');
    assert.equal(completed(2).getWritingPrompt('en'), SHIPPED_EN_4, 'and a team of two');
});

test('and the Greek counts too', () => {
    for (const size of [2, 3, 4]) {
        const el = completed(size).getWritingPrompt('el');
        assert.match(el, /Συνδυάστε και τις τέσσερις οπτικές/, size + ' members');
        assert.match(el, /Κριτικού/, size + ' members: the Critic is held, so it is asked for');
    }
});

test('the list is built from the roles, not from a fixed sentence', () => {
    // The property, not the string: every role the team holds appears —
    // all four, at every team size.
    for (const size of [2, 3, 4]) {
        const en = completed(size).getWritingPrompt('en');
        for (const r of ['navigator', 'narrator', 'recorder', 'critic']) {
            const label = r[0].toUpperCase() + r.slice(1);
            assert.ok(en.includes(label), size + ' members: ' + label + ' is missing');
        }
    }
});

test('both prompts take their count from one table', () => {
    // The fix corrected the partial prompt and left the complete one; a second copy is
    // how that happened. If the tables split again, the test fails.
    // `this.` prefixed — the bare name also matches the definition itself.
    assert.equal((RASH_SRC.match(/this\._roleCountWord\(lang\)/g) || []).length, 2,
        'the partial and complete prompts must both call the shared helper');
    assert.equal((RASH_SRC.match(/3: 'three', 4: 'four'/g) || []).length, 1,
        'the English count table is duplicated again');
    assert.match(RASH_SRC, /_roleCountWord\(lang\) \{/);
});

test('the fixed four-role sentence is gone from the source', () => {
    assert.ok(!/Bring together all four perspectives in your report/.test(RASH_SRC),
        'the hardcoded sentence is back');
});

test('the serial comma is preserved, and two items take none', () => {
    // Not a style choice — it is what keeps the four-role output identical.
    const at = RASH_SRC.indexOf('const AND =');
    assert.notEqual(at, -1);
    const region = RASH_SRC.slice(at, at + 400);
    assert.match(region, /parts\.length > 2/);
    assert.match(region, /parts\.slice\(0, -1\)\.join\(', '\) \+ ', ' \+ AND/);
    assert.match(region, /parts\.length === 2/);
});
