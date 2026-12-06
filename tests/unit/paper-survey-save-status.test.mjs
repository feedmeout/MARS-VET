/**
 * The paper micro-survey said "✓ Saved" whatever happened.
 *
 * Three separate defects behind one thank-you card:
 *
 *   1. localStorage.setItem(...)                    // unguarded
 *      A quota throw escaped saveResponse, escaped handleSubmit, and took the
 *      thank-you, the auto-close and the 'paper-micro-survey-complete' event
 *      with it. The student was left on a frozen form with no message.
 *
 *   2. firebase.firestore()...add(response)         // never awaited
 *      Fire-and-forget inside a SYNCHRONOUS try/catch, which cannot see an
 *      async rejection (the dead-catch shape of an earlier finding). Offline the promise
 *      never settles, so there was nothing to catch anyway.
 *
 *   3. The thank-you was unconditional.
 *      paper-survey.html prints "✓ Saved — ready for the next student (N)" on
 *      the completion event. Firing it on a failed write told a whole class
 *      their data was collected when none of it was — and moved the kiosk on.
 *
 * The compounding failure is the one that matters for the study: NOTHING
 * anywhere read `marsvet-paper-micro-surveys` back, and the hub's export
 * reads Firestore only. A station that ran offline was simply absent from the
 * dataset — silently, and only in the paper arm.
 *
 * The fakes below enforce the real constraints rather than simulate them: a
 * byte-budget localStorage that genuinely throws, a Firestore write that
 * genuinely never settles, and a `paper_micro_surveys` collection that
 * enforces firestore.rules' hasOnly() key set.
 *
 * The "stops at the first failure" case is now fixtured with a write
 * that HANGS, not one that is denied. Its rationale was always the timeout
 * ("ten 10s timeouts re-learning the same fact"), but the fixture used a
 * rejection as a stand-in, and so pinned a behaviour the rationale never
 * asked for: a permanently-denied response at the head of the queue — the
 * create-only rule denies a retry whose create already landed — blocked
 * every response behind it for five flushes. An earlier fix's flushQueue, which the
 * component's own comment cites as the lesson, already distinguished the
 * two. The flush now stops at a timeout and walks past a rejection; see
 * flush-denied-and-overlap.test.mjs.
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
const SRC = read('ar-app/components/paper-micro-survey.js');
const RULES = read('firestore.rules');

const LOCAL_KEY = 'marsvet-paper-micro-surveys';
const tick = () => new Promise((r) => setImmediate(r));

// The seven keys firestore.rules pins paper_micro_surveys to. Read from the rules
// file rather than copied, so the fake cannot drift from what production
// enforces — the whole point of the test that checks the bookkeeping fields
// are stripped.
const ALLOWED_KEYS = (() => {
    const at = RULES.indexOf('match /paper_micro_surveys/{surveyId}');
    assert.notEqual(at, -1, 'the paper_micro_surveys rule must still exist');
    const block = RULES.slice(at, at + 900);
    const list = block.match(/hasOnly\(\s*\[([\s\S]*?)\]/);
    assert.ok(list, 'the rule must still use hasOnly');
    return list[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
})();

/**
 * A realm holding the real component.
 *
 * @param quotaBytes    byte budget for localStorage; writes past it throw the
 *                      way a real browser does.
 * @param commit        how the Firestore write behaves: 'ok' | 'never' | 'deny'
 */
function realm({ quotaBytes = 1e6, commit = 'ok', hasFirebase = true } = {}) {
    const store = new Map();
    const calls = { writes: [], warns: [], la: [], listeners: {} };

    const localStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        removeItem: (k) => store.delete(k),
        setItem: (k, v) => {
            let used = 0;
            for (const [sk, sv] of store) if (sk !== k) used += sk.length + sv.length;
            if (used + k.length + v.length > quotaBytes) {
                const err = new Error('QuotaExceededError');
                err.name = 'QuotaExceededError';
                throw err;
            }
            store.set(k, String(v));
        },
    };

    const firestore = () => ({
        collection: (name) => ({
            doc: (id) => ({
                set: (data) => {
                    calls.writes.push({ collection: name, id, data });
                    if (commit === 'never') return new Promise(() => {});
                    if (commit === 'deny') return Promise.reject(new Error('permission-denied'));
                    // Enforce the rule's key set, so a doc carrying local-only
                    // bookkeeping is REJECTED here exactly as it would be by
                    // firestore.rules.
                    const extra = Object.keys(data).filter((k) => !ALLOWED_KEYS.includes(k));
                    if (extra.length) {
                        return Promise.reject(new Error(`rules: unexpected keys ${extra.join(',')}`));
                    }
                    return Promise.resolve();
                },
            }),
        }),
    });

    const ctx = {
        console: { warn: (...a) => calls.warns.push(a.join(' ')), log: () => {}, error: () => {} },
        localStorage,
        sessionStorage: { getItem: () => null },
        setTimeout: (fn, ms) => { const id = Symbol(); timers.set(id, { fn, ms }); return id; },
        clearTimeout: (id) => timers.delete(id),
        Promise, Object, Array, JSON, Date, Math, Symbol, Error, CustomEvent: class {},
        document: {
            documentElement: { lang: 'en' },
            getElementById: () => null,
            createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }),
            body: { appendChild() {} },
            head: { appendChild() {} },
            addEventListener() {},
        },
        firebase: hasFirebase ? { apps: [{}], firestore } : undefined,
        module: undefined,
    };
    const timers = new Map();
    ctx.window = ctx;
    ctx.window.addEventListener = (ev, fn) => { calls.listeners[ev] = fn; };
    ctx.LA = null;

    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);

    return {
        calls,
        store,
        timers,
        ctx,
        survey: ctx.window.PaperMicroSurvey,
        stored: () => JSON.parse(store.get(LOCAL_KEY) || '[]'),
        fireTimers() {
            const due = [...timers.values()];
            timers.clear();
            due.forEach((t) => t.fn());
            return due;
        },
    };
}

const response = (id = 'micro_1_aaa') => ({
    id,
    stationId: 'paper_7A_W2_S3',
    studentId: 'S042',
    timestamp: '2026-07-25T10:00:00.000Z',
    selfSharedInfo: true,
    speakingAmount: 3,
    teamDiscussed: true,
});

test('a full device now REPORTS the loss instead of freezing the form', () => {
    // The finding at its worst. Unguarded, setItem's throw escaped
    // saveResponse and handleSubmit, so nothing rendered at all.
    const r = realm({ quotaBytes: 10 });
    const ok = r.survey.saveResponse(response());
    assert.equal(ok, false, 'saveResponse must report the failure, not throw it');
    assert.ok(r.calls.warns.some((w) => /local save failed/.test(w)));
});

test('the OLD unguarded write threw straight out of the caller — the finding', () => {
    // The three lines the old saveResponse ran, executed inside the SAME realm
    // against the SAME quota fake. Not a re-enactment with a hand-thrown
    // error: the throw here comes from the storage budget, exactly as it did
    // in a browser, and it escapes an enclosing caller that has no catch.
    const r = realm({ quotaBytes: 10 });
    const OLD = `
        (function callerWithNoCatch() {
            const stored = safeParseStored('${LOCAL_KEY}', []);
            stored.push({ id: 'micro_1_aaa', speakingAmount: 3 });
            localStorage.setItem('${LOCAL_KEY}', JSON.stringify(stored));
            return 'thanked the student';
        })()`;
    assert.throws(() => vm.runInContext(OLD, r.ctx), /QuotaExceededError/,
        'which is why the thank-you, the auto-close and the completion event never ran');

    // And the same input through the current code returns instead of throwing.
    assert.equal(r.survey.saveResponse(response()), false);
});

test('a successful save reports success and records the answer', () => {
    const r = realm();
    assert.equal(r.survey.saveResponse(response()), true);
    const stored = r.stored();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].id, 'micro_1_aaa');
    assert.equal(stored[0].speakingAmount, 3);
});

test('the cloud document carries ONLY the keys the rules allow', async () => {
    // The bookkeeping fields are local-only. firestore.rules pins the
    // collection with hasOnly(), so shipping `_synced` would have had the rule
    // reject the entire document — a "fix" that broke ingest completely.
    //
    // Updated for per-teacher isolation (owner decision, 30 October 2026): the
    // rule's key set gained `teacherUid`, which a response carries only when
    // the kiosk knows its teacher. Without an owner the document is the seven
    // answer keys; with one, every key the rule allows. The old assertion
    // (sent == the rule's whole key set) pinned the seven-key rule.
    const r = realm();
    r.survey.saveResponse(response());
    await tick();
    assert.equal(r.calls.writes.length, 1);
    const sent = Object.keys(r.calls.writes[0].data).sort();
    assert.deepEqual(sent.join(','), [...ALLOWED_KEYS].filter((k) => k !== 'teacherUid').sort().join(','));
    assert.ok(!('_synced' in r.calls.writes[0].data));
    assert.ok(!('_tries' in r.calls.writes[0].data));

    const owned = realm();
    owned.survey.saveResponse({ ...response('micro_2_bbb'), teacherUid: 'teacher-uid-1' });
    await tick();
    assert.deepEqual(Object.keys(owned.calls.writes[0].data).sort().join(','),
        [...ALLOWED_KEYS].sort().join(','));
    assert.equal(owned.calls.writes[0].data.teacherUid, 'teacher-uid-1');
});

test('the write is keyed on the response id, so a retry cannot duplicate', async () => {
    // .add() generated a fresh doc id per attempt, so any retry would have
    // filed a second copy of one student's answer into the research data.
    const r = realm();
    r.survey.saveResponse(response());
    await tick();
    assert.equal(r.calls.writes[0].collection, 'paper_micro_surveys');
    assert.equal(r.calls.writes[0].id, 'micro_1_aaa');
    // Scoped to a collection().add() call — a bare /\.add\(/ matches
    // addStyles(), addEventListener and the comments describing the old code,
    // so it would fail while the fix was perfectly in place.
    assert.ok(!/collection\([^)]*\)\s*\.add\(/.test(SRC),
        'the non-idempotent .add() must be gone');
});

test('a synced response is marked, so it is not sent twice', async () => {
    const r = realm();
    r.survey.saveResponse(response());
    for (let i = 0; i < 4; i++) await tick();
    assert.equal(r.stored()[0]._synced, true);

    const sent = await r.survey.flushUnsynced();
    assert.equal(sent, 0, 'nothing left to flush');
    assert.equal(r.calls.writes.length, 1, 'and no second write');
});

test('an offline write no longer hangs forever with nothing recorded', async () => {
    // The never-settling promise is the reason the old `.then`-less call could
    // not have worked even if it had had a .catch().
    const r = realm({ commit: 'never' });
    assert.equal(r.survey.saveResponse(response()), true, 'the student is not blocked');
    for (let i = 0; i < 4; i++) await tick();

    assert.equal(r.timers.size, 1, 'the write must be racing a timeout');
    assert.equal([...r.timers.values()][0].ms, 10000);
    r.fireTimers();
    for (let i = 0; i < 4; i++) await tick();

    const stored = r.stored();
    assert.equal(stored[0]._synced, false, 'kept for retry, not marked done');
    assert.equal(stored[0]._tries, 1);
    assert.ok(r.calls.warns.some((w) => /kept for retry/.test(w)));
});

test('a stranded response is flushed when the network returns', async () => {
    // Without the flush, "keep the local copy" is just a nicer way of losing it:
    // nothing in the app ever read that key back, and the hub exports from
    // Firestore only.
    const r = realm({ commit: 'never' });
    r.survey.saveResponse(response());
    for (let i = 0; i < 4; i++) await tick();
    r.fireTimers();
    for (let i = 0; i < 4; i++) await tick();
    assert.equal(r.stored()[0]._synced, false);

    // Network back: same component, working writes.
    const back = realm();
    back.store.set(LOCAL_KEY, r.store.get(LOCAL_KEY));
    const sent = await back.survey.flushUnsynced();
    assert.equal(sent, 1);
    assert.equal(back.stored()[0]._synced, true);
    assert.equal(back.calls.writes[0].id, 'micro_1_aaa');
});

test('the flush stops at the first timeout rather than timing out per item', async () => {
    // Ten stranded responses on a dead network would otherwise sit through
    // ten 10s timeouts re-learning the same fact (an earlier fix's flushQueue lesson).
    // A write that never settles, which is what a dead network looks
    // like; a rejection is a verdict on one document and no longer stops
    // the pass.
    const r = realm({ commit: 'never' });
    const many = Array.from({ length: 5 }, (_, i) => ({
        ...response(`micro_${i}_x`), _synced: false, _tries: 0,
    }));
    r.store.set(LOCAL_KEY, JSON.stringify(many));
    const flush = r.survey.flushUnsynced();
    for (let i = 0; i < 4; i++) await tick();
    assert.equal(r.calls.writes.length, 1, 'only the first is in flight');
    r.fireTimers();                 // the 10 s budget elapses
    const sent = await flush;
    assert.equal(sent, 0);
    assert.equal(r.calls.writes.length, 1, 'it must give up after the first timeout');
    assert.equal(r.stored().filter((x) => x._synced === false).length, 5, 'and none are lost');
});

test('retries are capped, so a permanently-rejected response is not retried forever', async () => {
    // The rule allows create but not update, so a response whose create landed
    // without an observed ack is DENIED on every retry. Unbounded, that is a
    // write attempt at every station for the rest of the device's life.
    const r = realm({ commit: 'deny' });
    r.store.set(LOCAL_KEY, JSON.stringify([{ ...response(), _synced: false, _tries: 5 }]));
    const sent = await r.survey.flushUnsynced();
    assert.equal(sent, 0);
    assert.equal(r.calls.writes.length, 0, 'a capped-out response is not attempted again');
    assert.equal(r.stored()[0].id, 'micro_1_aaa', 'and the local copy is still there');
});

test('the retry counter actually climbs toward the cap', async () => {
    // A cap that nothing increments is a cap that never applies.
    const r = realm({ commit: 'deny' });
    r.survey.saveResponse(response());
    for (let i = 0; i < 4; i++) await tick();
    assert.equal(r.stored()[0]._tries, 1);
    await r.survey.flushUnsynced();
    for (let i = 0; i < 4; i++) await tick();
    assert.equal(r.stored()[0]._tries, 2);
});

test('with no Firebase at all the answer is still recorded locally', async () => {
    // The kiosk must keep working with cloud storage absent — that is the
    // condition the paper arm most often runs in.
    const r = realm({ hasFirebase: false });
    assert.equal(r.survey.saveResponse(response()), true);
    assert.equal(r.stored().length, 1);
    assert.equal(await r.survey.flushUnsynced(), 0, 'and the flush is a no-op, not a crash');
});

test('an "online" listener is armed to drain the backlog', () => {
    const r = realm();
    assert.equal(typeof r.calls.listeners.online, 'function',
        'a kiosk that spent a station offline should not wait for the next student');
});

test('showing a survey retries the backlog first', () => {
    // The hook is show(), not the constructor: paper-survey.html loads the
    // component BEFORE it initialises Firebase, so a constructor-time flush
    // would always find no app.
    const at = SRC.indexOf('show(stationId, options = {})');
    assert.notEqual(at, -1);
    // Bounded by the NEXT method rather than a byte count. The test read
    // `SRC.slice(at, at + 900)` until the fix added a comment above the flush and
    // pushed it out of the window — a passing assertion that had stopped
    // looking at the code. Fifth-ish time a proximity window has done the same
    // here; the harness gets fixed, never the assertion.
    const body = SRC.slice(at, SRC.indexOf('\n    hide() {', at));
    assert.ok(body.length > 200, 'the show() body was not found');
    assert.match(body, /this\.flushUnsynced\(\)\.catch\(/,
        'and it must be caught — an un-awaited rejection here is the silent-save bug again');
});

test('the thank-you is gated on the save actually succeeding', () => {
    // The half that reaches the student. handleSubmit is DOM-bound, so the
    // check is structural — but it is the exact line the finding is about.
    const at = SRC.indexOf('handleSubmit(e)');
    assert.notEqual(at, -1);
    const body = SRC.slice(at, SRC.indexOf('saveResponse(response) {'));
    assert.ok(body.length > 500, 'the extracted handler must not be empty');
    assert.match(body, /if \(!this\.saveResponse\(response\)\)/,
        'the thank-you must not be unconditional');
    assert.match(body, /this\.t\('saveFailed'\)/, 'and the student must be told why');
    assert.ok(/error\.textContent = this\.t\('required'\)/.test(body),
        'the shared error box must reset its text, or a skipped question reads as a lost answer');
});

test('the failure message exists in both languages and says what to DO', () => {
    // A Greek 14-year-old at a kiosk is the reader. "Save failed" leaves them
    // to shrug and pass the device on, which is how the data goes missing.
    for (const lang of ['en', 'el']) {
        const at = SRC.indexOf(`${lang}: {`);
        assert.notEqual(at, -1, `${lang} dictionary must exist`);
        const dict = SRC.slice(at, SRC.indexOf('}', SRC.indexOf('saveFailed:', at)));
        assert.match(dict, /saveFailed:/, `${lang} needs the saveFailed string`);
    }
    const el = SRC.slice(SRC.indexOf('el: {'));
    assert.match(el, /saveFailed: '[^']*[Ͱ-Ͽ]/, 'the Greek must actually be Greek');
    assert.match(SRC, /saveFailed: 'The device is out of storage[^']*Tell your teacher/,
        'the English must name the action, not just the failure');
});

test('no fire-and-forget cloud write remains', () => {
    // The scan that stops it coming back.
    assert.ok(!/firebase\.firestore\(\)\.collection\('paper_micro_surveys'\)\.add\(/.test(SRC));
    assert.match(SRC, /_withTimeout\(write, PMS_SYNC_TIMEOUT_MS\)/,
        'the write must be bounded');
    assert.match(SRC, /\.catch\(\(e\) => \{/, 'and its rejection must be handled');
});

test('the rule key set the fake enforces is the real one', () => {
    // If the key set drifts, the strip-the-bookkeeping test above silently stops
    // testing anything.
    // `teacherUid` joined the set with per-teacher isolation (30 October 2026).
    assert.deepEqual([...ALLOWED_KEYS].sort(),
        ['id', 'selfSharedInfo', 'speakingAmount', 'stationId', 'studentId',
         'teacherUid', 'teamDiscussed', 'timestamp']);
});
