/**
 * Grading saved an empty grade, and a graded report could not be changed.
 *
 * In the user test of 2 Dec 2026 (a Greek HVAC teacher, laptop) the grade box
 * was left empty: "Next", then "Save grade" showed "Team report graded.", the
 * report moved to Graded with no grade (the badge read just "Graded") and
 * there was no way to change it. gradeTeamReport only checked for Cancel
 * (null), so '' and '   ' went into the batch as `grade` with `graded: true`.
 *
 * FIX: the grade dialog asks again, with a line saying why, until it gets a
 * grade or the teacher cancels; the grade is trimmed. A graded report shows a
 * "Change grade" button that opens the same dialogs with its own grade and
 * feedback (the rules already let a teacher update their own decisions). The
 * example now reads "for example 17/20 or 85/100" (Greek schools grade out of
 * 20), and the count says "1 graded report." for one.
 *
 * Fails against the unmodified tree: 4 of 6.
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
const HUB = readFileSync(resolve(repo, 'ar-app/hub.html'), 'utf8');

function extractFunction(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

const GRADE_FN = extractFunction(HUB, 'async function gradeTeamReport(gid)');
const TIMEOUT_FN = extractFunction(HUB, 'function hubWithTimeout(promise, ms)');

/**
 * The real gradeTeamReport over fakes; `answers` are what the teacher enters
 * in the one grade-and-feedback dialog, in order: { value, note }, or null
 * for Cancel.
 */
function realm(answers, group = {}) {
    const calls = { prompts: [], toast: [], sets: [], commits: 0 };
    const queue = answers.slice();
    const ctx = {
        console: { warn() {}, error() {}, log() {} },
        setTimeout, clearTimeout, Promise,
        hubT: (key, fallback) => fallback,
        mvPrompt: async (msg, def, opts) => {
            calls.prompts.push({ msg, def, note: opts && opts.note ? opts.note.value : undefined });
            return queue.length ? queue.shift() : null;
        },
        mvAlert: () => {},
        mvToast: (msg) => calls.toast.push(msg),
        mcLoadPendingSubmissions: () => {},
        firebase: {
            firestore: { FieldValue: { serverTimestamp: () => 'TS' } },
            auth: () => ({ currentUser: { uid: 'teacher-uid-1' } }),
        },
        db: {
            collection: (c) => ({ doc: (id) => ({ _path: `${c}/${id}` }) }),
            batch: () => ({
                set: (ref, data) => calls.sets.push({ path: ref._path, data }),
                commit: async () => { calls.commits++; },
            }),
        },
    };
    ctx.window = {
        _mcGradingGroups: { g1: { teamName: 'Team Alpha', eventIds: ['e1', 'e2'], suggested: '', ...group } },
        currentTeacher: { email: 'teacher@school.gr' },
    };
    vm.createContext(ctx);
    vm.runInContext(`${HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0]}\n${TIMEOUT_FN}\n${GRADE_FN}`, ctx);
    return { calls, run: () => ctx.gradeTeamReport('g1') };
}

// ── the finding ──────────────────────────────────────────────────────────────

test('an empty grade is not saved: the dialog asks again, then saves the grade typed', async () => {
    const r = realm([{ value: '', note: 'Good teamwork.' }, { value: '17/20', note: 'Good teamwork.' }]);
    await r.run();
    assert.equal(r.calls.prompts.length, 2, 'the dialog, then the dialog again');
    assert.match(r.calls.prompts[1].msg, /Type a grade to save it, or press Cancel\./);
    assert.equal(r.calls.prompts[1].note, 'Good teamwork.', 'the feedback typed is kept');
    assert.equal(r.calls.commits, 1);
    assert.ok(r.calls.sets.every((s) => s.data.grade === '17/20' && s.data.graded === true
        && s.data.feedback === 'Good teamwork.'));
});

test('spaces count as empty, and Cancel after them saves nothing', async () => {
    const r = realm([{ value: '   ', note: '' }, null]);
    await r.run();
    assert.equal(r.calls.commits, 0, 'nothing may be marked graded without a grade');
    assert.equal(r.calls.sets.length, 0);
    assert.equal(r.calls.toast.length, 0, 'no "Team report graded." toast');
});

test('a grade is saved trimmed', async () => {
    const r = realm([{ value: '  85/100 ', note: '' }]);
    await r.run();
    assert.equal(r.calls.sets[0].data.grade, '85/100');
});

test('"Change grade" opens with the saved grade and feedback, and saves the new grade', async () => {
    const r = realm([{ value: '18/20', note: 'Better second draft.' }], { current: '15/20', currentFeedback: 'Check the units.' });
    await r.run();
    assert.equal(r.calls.prompts[0].def, '15/20');
    assert.match(r.calls.prompts[0].msg, /Change the team’s grade \(now 15\/20\):/);
    assert.equal(r.calls.prompts[0].note, 'Check the units.');
    assert.equal(r.calls.sets[0].data.grade, '18/20');
    assert.equal(r.calls.sets[0].data.feedback, 'Better second draft.');
});

// ── R18 (user test, 3 Dec 2026): "banana" was saved as a grade ─────────────

test('R18: a grade off the scale is refused, the dialog says what is allowed and keeps what was typed', async () => {
    const r = realm([{ value: 'banana', note: 'Nice work.' }, { value: '17/20', note: 'Nice work.' }]);
    await r.run();
    assert.equal(r.calls.prompts.length, 2);
    assert.match(r.calls.prompts[1].msg,
        /“banana” is not a grade\. Type a number out of 20 \(for example 17\/20\) or out of 100 \(for example 85\/100\)\./);
    assert.equal(r.calls.prompts[1].def, 'banana');
    assert.equal(r.calls.prompts[1].note, 'Nice work.');
    assert.equal(r.calls.sets[0].data.grade, '17/20');
});

test('R18: a grade on the scale is saved one way, out of 20 or out of 100', async () => {
    const cases = {
        '17': '17/20', '17/20': '17/20', '17,5': '17.5/20', '17.5 / 20': '17.5/20', '20': '20/20', '0': '0/20',
        '85': '85/100', '85/100': '85/100', '85%': '85/100', '100': '100/100', '15/100': '15/100',
    };
    for (const [typed, saved] of Object.entries(cases)) {
        const r = realm([{ value: typed, note: '' }, null]);
        await r.run();
        assert.equal(r.calls.sets.length ? r.calls.sets[0].data.grade : '(refused)', saved, `"${typed}"`);
    }
});

test('R18: anything else is refused and nothing is saved', async () => {
    for (const typed of ['banana', 'B+', 'A', '21/20', '101', '120/100', '-3', '17/20/20', '17/30', '1e2', '17.555']) {
        const r = realm([{ value: typed, note: '' }, null]);
        await r.run();
        assert.equal(r.calls.commits, 0, `"${typed}" must not be saved`);
        assert.match(r.calls.prompts[1].msg, /is not a grade/, `"${typed}" says why`);
    }
});

test('a graded report has a "Change grade" button, and one graded report reads "1 graded report."', () => {
    assert.match(HUB, /onclick="gradeTeamReport\('\$\{g\.gid\}'\)">\$\{hubT\('hub\.mc\.grading\.changeGradeBtn', 'Change grade'\)\}<\/button>/);
    assert.match(HUB, /current: \(allGraded && gradedRef && gradedRef\.grade\) \? String\(gradedRef\.grade\) : ''/);
    assert.match(HUB, /graded\.length === 1\s*\? hubT\('hub\.mc\.grading\.showingCountOne', '1 graded report\.'\)/);
});

// ── what must NOT change ─────────────────────────────────────────────────────

test('Cancel still commits nothing, and the auto-check suggestion still pre-fills, out of 100', async () => {
    const a = realm([null], { suggested: '82' });
    await a.run();
    assert.equal(a.calls.commits, 0);
    // "82/100", not a bare "82": a bare 15 would be read as 15/20.
    assert.equal(a.calls.prompts[0].def, '82/100');
    const b = realm([{ value: 'banana', note: '' }, null], { suggested: '82' });
    await b.run();
    assert.equal(b.calls.commits, 0, 'Cancel after a refused grade saves nothing');
});
