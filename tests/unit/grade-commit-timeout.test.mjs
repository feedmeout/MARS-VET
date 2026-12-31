/**
 * Saving a team grade offline keeps the teacher informed and does not lose the
 * grade.
 *
 *     await batch.commit();
 *     mvToast('Team report graded.');
 * A Firestore write promise settles on SERVER ACK. Offline it neither resolves nor
 * rejects, so an unbounded `await` is permanent: the toast never fires, the catch
 * never runs because nothing is thrown, the grade row closes, and the app goes
 * silent. No page in the hub calls enableIndexedDbPersistence, so the queued
 * mutation lives only in the SDK's memory, and a teacher who concludes the button
 * is broken and closes the tab destroys the grade.
 *
 * The commit is bounded and, on timeout, says the one thing that decides the
 * outcome: keep the tab open. It deliberately does NOT report failure, because the
 * commit may still land and telling a teacher to re-grade a report that saved fine
 * is its own defect.
 *
 * The cases are behavioural tests, not source assertions, because the subject is a
 * promise that never settles: you have to run it. The never-settling commit and the
 * controllable clock are the two constraints the fakes below enforce.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();

const GRADE_FN = fnOf(HUB, 'gradeTeamReport');
const TIMEOUT_FN = ['hubWithTimeout', 'hubErrorText', 'hubSaveRefused', 'hubAtDayLimit'].map(name => fnOf(HUB, name)).join('\n');

// A turn of the microtask queue. gradeTeamReport awaits the grade row before it
// ever reaches the commit, so the timer does not exist until the teacher saves.
const tick = () => new Promise((r) => setImmediate(r));

/**
 * Builds a realm containing the real gradeTeamReport over fakes that enforce
 * the constraints that matter:
 *
 *   - commit() returns whatever the caller asks for, INCLUDING a promise that
 *     genuinely never settles (not one that rejects late);
 *   - the clock is ours, so "10 seconds passed" is a decision the test makes
 *     instead of something it waits for.
 */
function realm({ commit, source = GRADE_FN, waitForPendingWrites, runTransaction }) {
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
        // One row asks for the grade and the feedback together (R18).
        mcGradeRow: async (msg, def) => (calls.prompts = (calls.prompts || 0) + 1, { value: '17/20', note: 'Good teamwork.' }),
        mvAlert: (msg, opts) => calls.alert.push({ msg, opts }),
        mvToast: (msg) => calls.toast.push(msg),
        mcLoadPendingSubmissions: () => { calls.refresh++; },
        firebase: {
            firestore: { FieldValue: { serverTimestamp: () => 'TS' } },
            // The writer stamps teacherUid from the signed-in teacher.
            auth: () => ({ currentUser: { uid: 'teacher-uid-1' } }),
        },
        db: {
            waitForPendingWrites,
            runTransaction,
            collection: (c) => ({ doc: (id) => ({ _path: `${c}/${id}` }) }),
            batch: () => ({
                set: (ref, data) => calls.sets.push({ path: ref._path, data }),
                commit,
            }),
        },
    };
    const button = { disabled: false };
    ctx.window = {
        document: { querySelector: () => button },
        _mcGradingGroups: {
            g1: { teamName: 'Team Alpha', eventIds: ['e1', 'e2', 'e3'], suggested: '82' },
        },
        currentTeacher: { email: 'teacher@school.gr' },
    };
    vm.createContext(ctx);
    vm.runInContext(`${HUB.match(/const HUB_SAVE_TIMEOUT_MS = \d+;/)[0]}\n${TIMEOUT_FN}\n${source}`, ctx);

    return {
        button,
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
    // The premise, demonstrated instead of asserted from memory. The stall is
    // exactly what `await batch.commit()` did offline.
    const never = new Promise(() => {});
    let settled = false;
    never.then(() => { settled = true; }, () => { settled = true; });
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(settled, false, 'no resolve, no reject — so no catch can ever see it');
});

// The shipped function with the one edit undone. Rebuilding the unbounded
// variant from the CURRENT source shows what the bound does: it cannot drift,
// and it fails loudly if the code is reworded, where a hand-copied variant
// would quietly test a fossil.
const OLD_GRADE_FN = (() => {
    const bounded = 'await hubWithTimeout(write, HUB_SAVE_TIMEOUT_MS);';
    assert.ok(GRADE_FN.includes(bounded), 'the bounded commit must still be there to un-do');
    return GRADE_FN.replace(bounded, 'await write;');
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
    assert.match(msg, /If you close it now, you may lose the grade\./i, 'and the cost of not doing it');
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
    // the same lie as a missing toast, only louder.
    const r = realm({ commit: () => new Promise(() => {}) });
    const done = r.run();
    for (let i = 0; i < 5; i++) await tick();
    r.fireTimers();
    await done;
    assert.equal(r.calls.refresh, 0);
});

test('a late acknowledgement refreshes the grade without submitting it again', async () => {
    let ack;
    const pending = new Promise(resolve => { ack = resolve; });
    const r = realm({ commit: () => pending, waitForPendingWrites: () => pending });
    const done = r.run();
    await tick();
    r.fireTimers();
    await done;
    assert.equal(r.calls.refresh, 0);
    assert.equal(r.button.disabled, true, 'the same card must not offer a second grade');
    ack();
    await tick();
    assert.equal(r.calls.refresh, 1);
    assert.equal(r.calls.sets.length, 3);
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
    assert.equal(r.button.disabled, false, 'a rejected grade can be retried');
});

// The free plan's day. Firestore keeps the queued save and says nothing, so the teacher
// read about a connection that was fine. Fails without the change: one dialog, no limit.
test('a save that waits because the day\u2019s limit is used up says so, and when it goes on', async () => {
    const asked = [];
    const answers = {
        limit: async work => {
            await work({ set: (ref, data) => asked.push([ref._path, data.grade]) });
            throw Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' });
        },
        offline: async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); },
        slow: async work => work({ set: () => {} })
    };
    for (const [line, runTransaction] of Object.entries(answers)) {
        const r = realm({ commit: () => new Promise(() => {}), runTransaction });
        const done = r.run();
        for (let i = 0; i < 5; i++) await tick();
        assert.deepEqual(asked, line === 'limit' ? [] : [['gradingDecisions/e1', '17/20'], ['gradingDecisions/e2', '17/20'], ['gradingDecisions/e3', '17/20']],
            'asked only when the save does not answer, with the same grade');
        r.fireTimers();
        await done;
        for (let i = 0; i < 5; i++) await tick();
        assert.equal(r.calls.alert.length, line === 'limit' ? 2 : 1, line);
        if (line !== 'limit') continue;
        assert.match(r.calls.alert[1].msg, /Team Alpha is not saved yet: the app has reached its limit for today\. It works again at 10:00/);
        assert.match(r.calls.alert[1].msg, /Keep the page open/);
    }
});

test('a refused grade names the reason, and that what was typed is still there', async () => {
    const reasons = { 'permission-denied': /not allowed/, unauthenticated: /signed out/, 'resource-exhausted': /limit for today.*10:00/ };
    for (const [code, words] of Object.entries(reasons)) {
        const r = realm({ commit: async () => { throw Object.assign(new Error('raw words'), { code }); } });
        await r.run();
        assert.match(r.calls.alert[0].msg, words);
        assert.match(r.calls.alert[0].msg, /What you typed is still here/);
        assert.doesNotMatch(r.calls.alert[0].msg, /raw words|try again\.\n.*try again/);
    }
});

test('the grade is still fanned out atomically to every contributor', async () => {
    // The behaviour it must not disturb: one decision, one batch, every
    // eventId in the team report.
    const r = realm({ commit: async () => undefined });
    await r.run();
    assert.deepEqual(r.calls.sets.map((s) => s.path),
        ['gradingDecisions/e1', 'gradingDecisions/e2', 'gradingDecisions/e3']);
    for (const s of r.calls.sets) {
        assert.equal(s.data.grade, '17/20');
        assert.equal(s.data.graded, true);
        assert.equal(s.data.teacherUid, 'teacher-uid-1');
        assert.equal('gradedBy' in s.data, false);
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
    assert.match(GRADE_FN, /write = batch\.commit\(\);\s*await hubWithTimeout\(write, HUB_SAVE_TIMEOUT_MS\)/);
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
