/**
 * Saving a team grade offline did nothing at all, and then lost the grade.
 *
 *     await batch.commit();
 *     mvToast('Team report graded.');
 *
 * A Firestore write promise settles on SERVER ACK. Offline it neither
 * resolves nor rejects — it never settles. So `await` here is not slow, it is
 * permanent: the toast below never fired, and the catch below that never ran
 * either, because nothing was ever thrown. The teacher pressed "Save grade",
 * the dialog closed, and the app went silent.
 *
 * The loss follows from the silence. No page in the hub calls
 * enableIndexedDbPersistence, so the queued mutation lives only in the SDK's
 * memory. A teacher who concludes the button is broken closes the tab — and
 * that is what actually destroys the grade.
 *
 * The fix bounds the commit and, on timeout, says the one thing that decides
 * the outcome: keep the tab open. It deliberately does NOT report failure —
 * the commit may still land, and telling a teacher to re-grade a report that
 * saved fine is its own defect.
 *
 * The cases are behavioural tests, not source assertions, because the whole
 * finding is about a promise that never settles: you have to run it. The
 * never-settling commit and the controllable clock are the two constraints
 * the fakes below enforce rather than simulate.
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
const HUB = read('ar-app/hub.html');

// Brace-matched, skipping BOTH strings and comments. gradeTeamReport's title
// is a template literal containing quotes and `${}`, so a naive scanner ends
// the function in the middle of it.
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
    const body = src.slice(start, i + 1);
    assert.ok(body.length > 40, `extracted ${signature} is suspiciously short`);
    return body;
}

const GRADE_FN = extractFunction(HUB, 'async function gradeTeamReport(gid)');
const TIMEOUT_FN = extractFunction(HUB, 'function hubWithTimeout(promise, ms)');

// A turn of the microtask queue. gradeTeamReport awaits its dialog before it
// ever reaches the commit, so the timer does not exist until the dialog has run.
const tick = () => new Promise((r) => setImmediate(r));

/**
 * Builds a realm containing the real gradeTeamReport over fakes that enforce
 * the constraints that matter:
 *
 *   - commit() returns whatever the caller asks for, INCLUDING a promise that
 *     genuinely never settles (not one that rejects late);
 *   - the clock is ours, so "10 seconds passed" is a decision the test makes
 *     rather than something it waits for.
 */
function realm({ commit, source = GRADE_FN }) {
    const calls = { toast: [], alert: [], refresh: 0, warn: [], error: [], keys: [], sets: [] };
    const timers = new Map();
    let nextTimer = 1;

    const ctx = {
        console: {
            warn: (...a) => calls.warn.push(a.join(' ')),
            error: (...a) => calls.error.push(a.join(' ')),
            log: () => {},
        },
        setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, ms }); return id; },
        clearTimeout: (id) => { timers.delete(id); },
        Promise,
        // The fallback IS the string under test: hubT resolves through
        // window.i18nT at runtime, which is not loaded in a unit realm.
        hubT: (key, fallback) => { calls.keys.push(key); return fallback; },
        // One dialog asks for the grade and the feedback together (R18).
        mvPrompt: async (msg, def) => (calls.prompts = (calls.prompts || 0) + 1, { value: '17/20', note: 'Good teamwork.' }),
        mvAlert: (msg, opts) => calls.alert.push({ msg, opts }),
        mvToast: (msg) => calls.toast.push(msg),
        mcLoadPendingSubmissions: () => { calls.refresh++; },
        firebase: {
            firestore: { FieldValue: { serverTimestamp: () => 'TS' } },
            // The writer stamps teacherUid from the signed-in teacher.
            auth: () => ({ currentUser: { uid: 'teacher-uid-1' } }),
        },
        db: {
            collection: (c) => ({ doc: (id) => ({ _path: `${c}/${id}` }) }),
            batch: () => ({
                set: (ref, data) => calls.sets.push({ path: ref._path, data }),
                commit,
            }),
        },
    };
    ctx.window = {
        _mcGradingGroups: {
            g1: { teamName: 'Team Alpha', eventIds: ['e1', 'e2', 'e3'], suggested: '82' },
        },
        currentTeacher: { email: 'teacher@school.gr' },
    };
    vm.createContext(ctx);
    vm.runInContext(`${HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0]}\n${TIMEOUT_FN}\n${source}`, ctx);

    return {
        calls,
        timers,
        fireTimers() {
            const due = [...timers.values()];
            timers.clear();
            due.forEach((t) => t.fn());
            return due;
        },
        run: (gid = 'g1') => ctx.gradeTeamReport(gid),
    };
}

test('an unsettled Firestore write is a permanent stall, not a slow one', async () => {
    // The premise, demonstrated rather than asserted from memory. The stall is
    // exactly what `await batch.commit()` did offline.
    const never = new Promise(() => {});
    let settled = false;
    never.then(() => { settled = true; }, () => { settled = true; });
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(settled, false, 'no resolve, no reject — so no catch can ever see it');
});

// The shipped function with the one edit undone. Reconstructing the OLD code
// from the CURRENT source is the honest way to show the regression: it cannot
// drift, and it fails loudly if the fix is ever reworded rather than quietly
// testing a hand-copied fossil.
const OLD_GRADE_FN = (() => {
    const bounded = 'await hubWithTimeout(batch.commit(), HUB_SAVE_TIMEOUT_MS);';
    assert.ok(GRADE_FN.includes(bounded), 'the bounded commit must still be there to un-do');
    return GRADE_FN.replace(bounded, 'await batch.commit();');
})();

test('the OLD code did nothing whatsoever, forever — the finding', async () => {
    // Not a toy: the realm runs the real gradeTeamReport with the timeout removed.
    // No toast, no alert, no console line, no refresh, and no timer that
    // could ever produce one. From the teacher's side the button was dead.
    const r = realm({ commit: () => new Promise(() => {}), source: OLD_GRADE_FN });
    r.run();
    for (let i = 0; i < 20; i++) await tick();

    assert.deepEqual(r.calls.toast, []);
    assert.deepEqual(r.calls.alert, []);
    assert.deepEqual(r.calls.warn, []);
    assert.deepEqual(r.calls.error, []);
    assert.equal(r.calls.refresh, 0);
    assert.equal(r.timers.size, 0, 'nothing was ever going to break the stall');
    assert.equal(r.calls.sets.length, 3, 'the writes were staged — they just never went anywhere');
});

test('an offline commit now TELLS the teacher instead of going silent', async () => {
    const r = realm({ commit: () => new Promise(() => {}) });
    const done = r.run();

    for (let i = 0; i < 5; i++) await tick();
    assert.equal(r.timers.size, 1, 'the commit must be racing a timer');
    assert.equal([...r.timers.values()][0].ms, 10000, 'and the budget must be the 10s one');

    // Before the timer fires, nothing has been claimed either way — which is
    // correct: a slow-but-working connection must not be called offline.
    assert.deepEqual(r.calls.alert, []);
    assert.deepEqual(r.calls.toast, []);

    r.fireTimers();
    await done;

    assert.equal(r.calls.alert.length, 1, 'the teacher must be told');
    assert.equal(r.calls.toast.length, 0, 'and must NOT be told it was graded');
});

test('the offline message names the action that saves the grade', async () => {
    // "Could not save" would send the teacher to re-grade a report whose
    // commit is still in flight. The only thing that decides the outcome is
    // whether the tab stays open, so that is what the copy has to say.
    const r = realm({ commit: () => new Promise(() => {}) });
    const done = r.run();
    for (let i = 0; i < 5; i++) await tick();
    r.fireTimers();
    await done;

    const { msg, opts } = r.calls.alert[0];
    assert.match(msg, /keep the tab open/i, 'the one action that persists the write');
    assert.match(msg, /close the tab now the grade is lost/i, 'and the cost of not doing it');
    assert.ok(opts && opts.title, 'it needs a title — this is a decision, not a notice');
});

test('the offline message names the team, so it is actionable mid-lesson', async () => {
    const r = realm({ commit: () => new Promise(() => {}) });
    const done = r.run();
    for (let i = 0; i < 5; i++) await tick();
    r.fireTimers();
    await done;
    assert.match(r.calls.alert[0].msg, /Team Alpha/,
        'a teacher grading six teams needs to know which one is at risk');
    assert.ok(!/\{team\}/.test(r.calls.alert[0].msg), 'the placeholder must be substituted');
});

test('a timed-out grade does NOT refresh the list', async () => {
    // The submission must stay in Pending. Repainting it as graded would be
    // the same lie the missing toast used to tell, only louder.
    const r = realm({ commit: () => new Promise(() => {}) });
    const done = r.run();
    for (let i = 0; i < 5; i++) await tick();
    r.fireTimers();
    await done;
    assert.equal(r.calls.refresh, 0);
});

test('a successful commit still toasts and refreshes', async () => {
    // The guard must not cost the normal path anything.
    const r = realm({ commit: async () => undefined });
    await r.run();
    assert.deepEqual(r.calls.toast, ['Team report graded.']);
    assert.equal(r.calls.refresh, 1);
    assert.deepEqual(r.calls.alert, [], 'nothing to warn about');
});

test('a successful commit clears its timer rather than leaking one', async () => {
    // Promise.race does not cancel the loser. Without the `.finally`, every
    // grade would leave a 10-second timer holding a rejection nobody listens
    // to — an unhandled rejection per graded report.
    const r = realm({ commit: async () => undefined });
    await r.run();
    assert.equal(r.timers.size, 0, 'the timeout timer must be cleared on success');
});

test('a real Firestore error still gets the failure message, not the offline one', async () => {
    // Permission denied is not "keep the tab open" — that advice would be
    // actively wrong. The two paths must stay distinguishable.
    const r = realm({ commit: async () => { throw new Error('permission-denied'); } });
    await r.run();
    assert.equal(r.calls.alert.length, 1);
    assert.match(r.calls.alert[0].msg, /could not be saved/i);
    assert.ok(!/keep the tab open/i.test(r.calls.alert[0].msg));
    assert.equal(r.calls.error.length, 1, 'and it is still logged as an error');
    assert.equal(r.calls.refresh, 0);
});

test('the grade is still fanned out atomically to every contributor', async () => {
    // The behaviour the fix must not disturb: one decision, one batch, every
    // eventId in the team report.
    const r = realm({ commit: async () => undefined });
    await r.run();
    assert.deepEqual(r.calls.sets.map((s) => s.path),
        ['gradingDecisions/e1', 'gradingDecisions/e2', 'gradingDecisions/e3']);
    for (const s of r.calls.sets) {
        assert.equal(s.data.grade, '17/20');
        assert.equal(s.data.graded, true);
        assert.equal(s.data.gradedBy, 'teacher@school.gr');
    }
});

test('an unknown group is still a no-op', async () => {
    const r = realm({ commit: async () => undefined });
    await r.run('nope');
    assert.deepEqual(r.calls.sets, []);
    assert.deepEqual(r.calls.alert, []);
    assert.equal(r.timers.size, 0, 'and it must not arm a timer it never uses');
});

test('no unbounded commit remains in the grading path', () => {
    // The scan that stops it coming back.
    assert.ok(!/await batch\.commit\(\);/.test(GRADE_FN),
        'the team-grade commit must go through hubWithTimeout');
    assert.match(GRADE_FN, /await hubWithTimeout\(batch\.commit\(\), HUB_SAVE_TIMEOUT_MS\)/);
});

test('both failure messages exist in Greek', () => {
    // The hub is used by Greek teachers, and saveFail had been referenced for
    // its whole life without ever being defined — English fallback only.
    const i18n = read('ar-app/js/hub-i18n.js');
    for (const key of ['hub.mc.grading.saveFail',
                       'hub.mc.grading.saveTimeout',
                       'hub.mc.grading.saveTimeoutTitle']) {
        const at = i18n.indexOf(`'${key}':`);
        assert.notEqual(at, -1, `${key} must be defined in the table`);
        const entry = i18n.slice(at, at + 700);
        assert.match(entry, /en:\s*'/, `${key} needs English`);
        assert.match(entry, /el:\s*'/, `${key} needs Greek`);
    }
});

test('the Greek offline message keeps the {team} placeholder', () => {
    // A translation that drops the placeholder silently degrades the message
    // for exactly the users it was translated for.
    const i18n = read('ar-app/js/hub-i18n.js');
    const at = i18n.indexOf(`'hub.mc.grading.saveTimeout':`);
    const entry = i18n.slice(at, at + 900);
    assert.equal((entry.match(/\{team\}/g) || []).length, 2,
        'both languages must interpolate the team name');
});
