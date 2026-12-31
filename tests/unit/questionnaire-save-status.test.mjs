/**
 * The questionnaire says "Your answers were recorded" only when they were, and
 * locks the wave only then.
 * MV-C-15 fails against the unmodified tree: 2 of 3 new cases.
 *
 * `submitQuestionnaire()` catches a failed save, queues the response to localStorage and reveals
 * an offline warning, and must NOT then fall through to the success path. Two consequences, both on
 * irreplaceable research data:
 *
 *   1. The student would see an unqualified green ✓ over "Thank you! Your answers were recorded."
 *      The offline caveat lives inside #setup-card, which the very next line hides, so it would
 *      never be on screen for a single frame.
 *
 *   2. `markDone(wave)` would run regardless. `waveLocked()` then renders "You have already
 *      submitted the questionnaire" and hides the submit button for signed-in students, permanently.
 *      If the queued copy never flushed (device wiped, reset for the next class, never opened on
 *      school wifi again) the study would lose that student's T1/T2/T3 row and the student would have
 *      no way to give it again.
 *
 * The case where the QUEUE itself fails is covered too; this is the case where the queue works and
 * the server never hears about it, which looks identical to the student and is the far more common
 * one.
 *
 * The lock is deferred, not abandoned: flushQueue() sets it the moment the queued response lands.
 *
 * Functions are lifted out of the page's inline <script> by brace-matching, the same technique as
 * questionnaire-offline-submit.test.mjs. Everything `submitQuestionnaire` collaborates with is
 * SUPPLIED (collect(), the DOM, Firestore) but submitQuestionnaire and showDoneCard are the real
 * ones.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, fn } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SRC = readSource(resolve(repo, 'ar-app', 'research-questionnaire.html'), 'utf8');

/** The ids submitQuestionnaire and showDoneCard reach for. */
const IDS = ['status', 'student-name', 'class-name', 'submit-btn', 'form-host',
             'setup-card', 'offline-warn', 'done-card', 'done-mark',
             'done-msg-sent', 'done-msg-queued',
             // The kiosk hand-over bar. Present here because
             // clearAnswers() now takes it down, and a fake DOM that answered
             // null for it would run hideDraftOffer's guard branch and nothing
             // else — coverage that only looks like coverage.
             'draft-resume'];

/**
 * Starts hidden on the real page. `done-card` and `offline-warn` by their CSS
 * class (`.done-card`, `.warn`), `done-msg-queued` by an inline style — so a
 * fake DOM that started them all visible would let "both messages showing at
 * once" pass unnoticed.
 */
const HIDDEN_AT_REST = new Set(['done-card', 'offline-warn', 'done-msg-queued']);

function makeDom() {
    const nodes = new Map();
    const submitCard = { style: { display: '' } };
    for (const id of IDS) {
        nodes.set(id, {
            id,
            style: { display: HIDDEN_AT_REST.has(id) ? 'none' : '' },
            className: '',
            textContent: '',
            value: '',
            disabled: false,
            classes: new Set(),
            classList: {
                toggle(name, on) {
                    const el = nodes.get(id);
                    if (on) el.classes.add(name); else el.classes.delete(name);
                },
            },
            focus() {},
            parentElement: submitCard,
        });
    }
    return { nodes, submitCard, get: (id) => nodes.get(id) };
}

/**
 * @param save 'resolve' — the server acknowledged it
 *             'hang'    — offline Firestore: set() never settles
 *             'reject'  — rules/schema refusal
 * @param queueOk whether localStorage accepts the queued copy
 */
function load({ save = 'resolve', queueOk = true, autoId = 'S042' } = {}) {
    const dom = makeDom();
    const marked = [];
    const queuedDocs = [];
    const writes = [];

    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { getElementById: (id) => dom.get(id) || null },
        window: {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        firebase: {
            firestore: () => ({
                collection: () => ({
                    doc: () => ({
                        set: (d) => {
                            writes.push(d);
                            if (save === 'resolve') return Promise.resolve();
                            if (save === 'reject') return Promise.reject(new Error('permission'));
                            return new Promise(() => {});
                        },
                    }),
                }),
            }),
        },
        dbReady: true,
        lang: 'en',
        AUTO_ID: autoId,
        // Supplied, not under test: reading the rendered form is renderForm's
        // job and has its own coverage.
        collect: () => ({ doc: { timepoint: 'T1', sflcas_1: 3 }, missing: [] }),
        markMissing: () => {},
        markDone: (wave) => marked.push(wave),
        // submitQuestionnaire now refuses a wave that locked while the
        // form was on screen because of a background flush.
        waveLocked: () => false,
        currentWave: () => 'T1',
        queueDoc: (d) => { if (!queueOk) return false; queuedDocs.push(d); return true; },
        unqueueDoc: (id) => { for (let i = queuedDocs.length; i--;) if (queuedDocs[i].id === id) queuedDocs.splice(i, 1); },
        Promise, Error, JSON, Array, Object, String, Number, Date, Math,
        setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(SRC.match(/const SAVE_TIMEOUT_MS = \d+;/)[0], ctx);
    vm.runInContext(fn(SRC, 'withTimeout'), ctx);
    vm.runInContext(fn(SRC, 'saveDoc'), ctx);
    // showDoneCard now drops the answer stash on its way past, so that a
    // submitted T1 cannot pre-fill T2 with the same student's own answers.
    // Lifted rather than stubbed, so the harness still runs the real one.
    vm.runInContext('const answerStash = Object.create(null);', ctx);
    // clearAnswers now also retires the kiosk hand-over offer, because a
    // submitted or handed-over device must not still be offering the previous
    // student's draft. Lifted, not stubbed, for the same reason as the rest —
    // and #draft-resume is in IDS above so the real function actually hides
    // something here rather than falling out of its null guard.
    vm.runInContext(fn(SRC, 'hideDraftOffer'), ctx);
    vm.runInContext(fn(SRC, 'keptDrafts'), ctx);
    vm.runInContext(fn(SRC, 'clearDraft'), ctx);
    vm.runInContext(fn(SRC, 'clearAnswers'), ctx);
    vm.runInContext(fn(SRC, 'showDoneCard'), ctx);
    // submitQuestionnaire and flushQueue both refuse for a withdrawn
    // device now. The REAL predicate is lifted, not stubbed: it reads only
    // localStorage, which the harnesses already fake.
    vm.runInContext(fn(SRC, 'consentWithdrawn'), ctx);
    // submitQuestionnaire stamps the owning teacher (records are isolated per
    // teacher). The real resolver, over the same fake
    // localStorage: no owner here, so the field is left out.
    vm.runInContext(fn(SRC, 'owningTeacherUid'), ctx);
    vm.runInContext(fn(SRC, 'submitQuestionnaire'), ctx);
    return { ctx, dom, marked, queuedDocs, writes };
}

/**
 * Which of the two done-card messages the student can actually see. The
 * card's own visibility comes first: `done-msg-sent` is the one that is
 * visible at rest, so reading the messages alone would report "sent" for a
 * submission that never showed a card at all.
 */
function shownMessage(dom) {
    if (dom.get('done-card').style.display !== 'block') return 'none';
    const sent = dom.get('done-msg-sent').style.display !== 'none';
    const queued = dom.get('done-msg-queued').style.display !== 'none';
    assert.ok(!(sent && queued), 'the card must not show both messages at once');
    if (!sent && !queued) return 'none';
    return sent ? 'sent' : 'queued';
}

// The offline case races a real 10s timeout, so give it room.
const SLOW = { timeout: 20000 };

// ---------------------------------------------------------------------------
// The success path is unchanged.
// ---------------------------------------------------------------------------

test('a submitted response retires the kiosk hand-over offer', async () => {
    // The bar survived a submit, so the done card was painted with the
    // previous student's draft still on offer above it — and "Next student"
    // scrolls the next one straight onto it. clearAnswers() is the one place
    // that runs on both submit and hand-over, which is why the call lives
    // there; the case pins the submit half against the real submitQuestionnaire.
    const { ctx, dom } = load({ save: 'resolve' });
    dom.get('draft-resume').style.display = '';   // as offerDraft leaves it
    await ctx.submitQuestionnaire();
    assert.equal(dom.get('draft-resume').style.display, 'none',
        'the offer is still up over the done card');
});

test('a write the server acknowledges still says "recorded"', async () => {
    const { ctx, dom, marked } = load({ save: 'resolve' });
    await ctx.submitQuestionnaire();

    assert.equal(dom.get('done-card').style.display, 'block');
    assert.equal(shownMessage(dom), 'sent');
    assert.equal(dom.get('done-mark').textContent, '✓');
    assert.ok(!dom.get('done-mark').classes.has('pending'));
    assert.deepEqual(marked, ['T1'], 'a confirmed wave is locked, as before');
});

test('MV-C-15: the questionnaire id includes the wave, owner and pseudonym, including at a kiosk', async () => {
    const { ctx, writes } = load();
    await ctx.submitQuestionnaire();
    assert.equal(writes[0].id, 'q_T1_none_S042');
    ctx.localStorage.getItem = key => key === 'marsvet-active-class-session' ? '{"teacherUid":"teacherA"}' : null;
    await ctx.submitQuestionnaire();
    assert.equal(writes[1].id, 'q_T1_teacherA_S042');
    const kiosk = load({ autoId: '' });
    kiosk.dom.get('student-name').value = '12';
    kiosk.dom.get('class-name').value = 'B2';
    kiosk.ctx.window.PseudonymisedIds = { resolveFreeTextStudentId: () => 'P_12345678' };
    kiosk.ctx.localStorage.getItem = key => key === 'marsvet-classes-owner-uid' ? 'teacherK' : null;
    kiosk.ctx.collect = () => ({ doc: { timepoint: 'T3' }, missing: [] });
    await kiosk.ctx.submitQuestionnaire();
    assert.equal(kiosk.writes[0].id, 'q_T3_teacherK_P_12345678');
});

test('MV-C-15: a refused second sitting reports the submitted wave in both languages and never queues it', async () => {
    const first = load();
    await first.ctx.submitQuestionnaire();
    const [saved] = first.writes;
    for (const [lang, message] of [
        ['en', 'You have already submitted the questionnaire (T1).'],
        ['el', 'Έχεις ήδη υποβάλει αυτό το ερωτηματολόγιο (T1).'],
    ]) {
        const { ctx, dom, marked, queuedDocs } = load();
        ctx.lang = lang;
        ctx.collect = () => ({ doc: { timepoint: 'T1', sflcas_1: 5 }, missing: [] });
        ctx.firebase.firestore = () => ({ collection: () => ({ doc: id => ({
            set: async d => {
                if (id === saved.id && d.sflcas_1 !== saved.sflcas_1) throw { code: 'permission-denied' };
            },
            update: async fields => assert.deepEqual({ ...fields }, { id: saved.id }),
        }) }) });
        await ctx.submitQuestionnaire();
        assert.equal(dom.get('status').textContent, message);
        assert.equal(shownMessage(dom), 'none');
        assert.deepEqual(queuedDocs, []);
        assert.deepEqual(marked, ['T1']);
    }
});

test('MV-C-15: a permission denial without an existing wave keeps the first answer queued', async () => {
    const { ctx, dom, marked, queuedDocs } = load();
    const denied = async () => { throw { code: 'permission-denied' }; };
    ctx.firebase.firestore = () => ({ collection: () => ({ doc: () => ({ set: denied, update: denied }) }) });
    await ctx.submitQuestionnaire();
    assert.equal(shownMessage(dom), 'queued');
    assert.equal(queuedDocs.length, 1);
    assert.deepEqual(marked, []);
});

// ---------------------------------------------------------------------------
// The save status.
// ---------------------------------------------------------------------------

test('a queued response does NOT claim to have been recorded', SLOW, async () => {
    // The heart of the row. Offline Firestore never settles, the timeout
    // fires, the response goes to the device queue — and the student used to
    // be shown a green ✓ over "Your answers were recorded."
    const { ctx, dom, queuedDocs } = load({ save: 'hang' });
    await ctx.submitQuestionnaire();

    assert.equal(queuedDocs.length, 1, 'it really did take the queued path');
    assert.equal(dom.get('done-card').style.display, 'block', 'they are still told something');
    assert.equal(shownMessage(dom), 'queued');
});

test('a page closed while the answers are being sent leaves them on the device', async () => {
    // The wait for the server is ten seconds or more, the answers were queued
    // only after it, and the draft is the tab's: a student on dropped wifi who
    // pressed Submit and closed the page lost the whole wave.
    for (const [lang, said] of [['en', 'Sending your answers…'], ['el', 'Οι απαντήσεις σου στέλνονται…']]) {
        const { ctx, dom, queuedDocs } = load({ save: 'hang' });
        ctx.lang = lang;
        ctx.setTimeout = () => 0;               // the page goes before the timeout does
        ctx.submitQuestionnaire();
        await new Promise((r) => setTimeout(r, 20));
        assert.equal(queuedDocs.length, 1, 'the answers are nowhere but in the closed page');
        assert.equal(queuedDocs[0].sflcas_1, 3);
        assert.equal(dom.get('status').textContent, said, 'and the student sees why nothing moves');
    }
    const sent = load({ save: 'resolve' });
    await sent.ctx.submitQuestionnaire();
    assert.deepEqual(sent.queuedDocs, [], 'a confirmed answer does not stay in the queue');
    assert.equal(sent.dom.get('status').textContent, '');
});

test('the copy of a confirmed answer goes, and a classmate\'s waiting answer stays', () => {
    let held = JSON.stringify([{ id: 'q_T1_t_S001' }, { id: 'q_T1_t_S002' }]);
    const ctx = vm.createContext({ JSON, Array,
        localStorage: { getItem: () => held, setItem: (k, v) => { held = v; } } });
    vm.runInContext(`const QUEUE_KEY = 'marsvet_questionnaire_queue';`, ctx);
    vm.runInContext(fn(SRC, 'unqueueDoc'), ctx);
    ctx.unqueueDoc('q_T1_t_S001');
    assert.equal(held, '[{"id":"q_T1_t_S002"}]');
    held = '{not json';
    ctx.unqueueDoc('q_T1_t_S002');
    assert.equal(held, '{not json', 'an unreadable queue is left to queueDoc');
});

test('and it does not wear the success mark either', SLOW, async () => {
    // A green ✓ is a claim of its own. The audit's words: "an unambiguous
    // green ✓". Changing only the sentence under it would leave the loudest
    // part of the card lying.
    const { ctx, dom } = load({ save: 'hang' });
    await ctx.submitQuestionnaire();

    assert.notEqual(dom.get('done-mark').textContent, '✓');
    assert.ok(dom.get('done-mark').classes.has('pending'),
        'the mark must not be styled as a success');
});

test('a queued response does NOT lock the wave', SLOW, async () => {
    // The expensive half. waveLocked() hides the submit button for good, so
    // locking on a response that only reached localStorage costs the study
    // that student's row if the queue never flushes.
    const { ctx, marked } = load({ save: 'hang' });
    await ctx.submitQuestionnaire();
    assert.deepEqual(marked, [], 'nothing may be marked done until the server has it');
});

test('a REJECTED write is treated the same as an offline one', SLOW, async () => {
    // The audit's own repro is a rules/schema refusal, not just no network.
    // It reaches the same catch and must reach the same honesty.
    const { ctx, dom, marked } = load({ save: 'reject' });
    await ctx.submitQuestionnaire();
    assert.equal(shownMessage(dom), 'queued');
    assert.deepEqual(marked, []);
});

// ---------------------------------------------------------------------------
// The deferred lock.
// ---------------------------------------------------------------------------

test('flushQueue locks the wave once the response actually lands', async () => {
    // The lock is deferred, not abandoned — otherwise a student who submitted
    // offline would be invited to answer the same wave forever.
    const ctx = vm.createContext({
        console: { log() {}, warn() {} },
        localStorage: {
            _v: JSON.stringify([{ id: 'q_T2_S042_1', timepoint: 'T2', studentId: 'S042' }]),
            getItem() { return this._v; },
            setItem(k, v) { this._v = v; },
        },
        firebase: { firestore: () => ({ collection: () => ({ doc: () => ({ set: () => Promise.resolve() }) }) }) },
        dbReady: true,
        AUTO_ID: 'S042',
        markDone: (w) => marks.push(w),
        formUntouched: () => true,
        renderForm: () => { renders++; },
        Promise, Error, JSON, Array, Object, String, Date, Math, setTimeout, clearTimeout,
    });
    const marks = [];
    let renders = 0;
    vm.runInContext(`const QUEUE_KEY = 'marsvet_questionnaire_queue';`, ctx);
    vm.runInContext(SRC.match(/const SAVE_TIMEOUT_MS = \d+;/)[0], ctx);
    vm.runInContext(fn(SRC, 'withTimeout'), ctx);
    vm.runInContext(fn(SRC, 'saveDoc'), ctx);
    // submitQuestionnaire and flushQueue both refuse for a withdrawn
    // device now. The REAL predicate is lifted, not stubbed: it reads only
    // localStorage, which the harnesses already fake.
    vm.runInContext(fn(SRC, 'consentWithdrawn'), ctx);
    vm.runInContext(fn(SRC, 'flushQueue'), ctx);

    await ctx.flushQueue();
    assert.deepEqual(marks, ['T2'], 'the wave locks when the server confirms it');
    assert.equal(renders, 1, 'and the form re-renders so it stops offering itself');
});

test('a shared kiosk does not lock a wave on someone else\'s response', async () => {
    // One device, many students. A queued response belonging to a classmate
    // must not mark the CURRENT student's wave done.
    const marks = [];
    const ctx = vm.createContext({
        console: { log() {}, warn() {} },
        localStorage: {
            _v: JSON.stringify([{ id: 'q_T2_S099_1', timepoint: 'T2', studentId: 'S099' }]),
            getItem() { return this._v; },
            setItem(k, v) { this._v = v; },
        },
        firebase: { firestore: () => ({ collection: () => ({ doc: () => ({ set: () => Promise.resolve() }) }) }) },
        dbReady: true,
        AUTO_ID: 'S042',
        markDone: (w) => marks.push(w),
        formUntouched: () => true,
        renderForm: () => {},
        Promise, Error, JSON, Array, Object, String, Date, Math, setTimeout, clearTimeout,
    });
    vm.runInContext(`const QUEUE_KEY = 'marsvet_questionnaire_queue';`, ctx);
    vm.runInContext(SRC.match(/const SAVE_TIMEOUT_MS = \d+;/)[0], ctx);
    vm.runInContext(fn(SRC, 'withTimeout'), ctx);
    vm.runInContext(fn(SRC, 'saveDoc'), ctx);
    // submitQuestionnaire and flushQueue both refuse for a withdrawn
    // device now. The REAL predicate is lifted, not stubbed: it reads only
    // localStorage, which the harnesses already fake.
    vm.runInContext(fn(SRC, 'consentWithdrawn'), ctx);
    vm.runInContext(fn(SRC, 'flushQueue'), ctx);

    await ctx.flushQueue();
    assert.deepEqual(marks, [], 'S099 landing must not lock S042');
});

test('a flush must not wipe answers a student is part-way through', () => {
    // renderForm() rebuilds #form-host from scratch. Doing that under a
    // student who has started answering would throw their work away in order
    // to correct a label, so the re-render is gated on the form being empty.
    const flush = fn(SRC, 'flushQueue');
    assert.match(flush, /if \(landed && formUntouched\(\)\) renderForm\(\);/);
    // BEHAVIOURAL, because a source-text check could not tell the two spellings
    // apart. A formUntouched() that fell through to `.some(el => el.value)` over
    // ALL inputs would never return true: a Likert radio carries value="1".."5"
    // from the moment it renders, so a blank form would report TOUCHED, the gate
    // above would stay closed, a wave that locked in the background would never
    // re-render, and the student would be re-offered a questionnaire they had
    // already completed.
    const untouched = (documentStub) => {
        const c = vm.createContext({ document: documentStub, Array });
        vm.runInContext(fn(SRC, 'formUntouched'), c);
        return vm.runInContext('formUntouched()', c);
    };

    // A minimal host modelling the one thing that matters: an UNCHECKED radio
    // still has a value.
    const host = (els) => ({
        querySelector: (sel) => els.find((e) =>
            sel.includes(':checked') && e.type === 'radio' && e.checked) || null,
        querySelectorAll: (sel) => (sel.includes(':not([type="radio"])')
            ? els.filter((e) => e.type !== 'radio')
            : els),
    });
    const doc = (h) => ({ getElementById: () => h });
    const radio = (checked) => ({ type: 'radio', value: '1', checked });
    const select = (value) => ({ type: 'select-one', value });

    assert.equal(untouched(doc(host([radio(false), radio(false)]))), true,
        'a form of untouched radios is UNTOUCHED — this is the whole defect');
    assert.equal(untouched(doc(host([radio(false), radio(true)]))), false,
        'one answer makes it touched');
    assert.equal(untouched(doc(host([radio(false), select('')]))), true,
        'an empty select does not count as an answer');
    assert.equal(untouched(doc(host([radio(false), select('b2')]))), false,
        'a chosen select does');
    assert.equal(untouched({ getElementById: () => null }), true,
        'no host at all is vacuously untouched');
});

// ---------------------------------------------------------------------------
// an earlier fix's neighbouring case still behaves.
// ---------------------------------------------------------------------------

test('a response that reached NOWHERE still shows no done card at all', SLOW, async () => {
    // An earlier fix's half: if the queue also fails there is nothing to be honest
    // about except failure, and the student must be able to retry.
    const { ctx, dom, marked } = load({ save: 'hang', queueOk: false });
    await ctx.submitQuestionnaire();

    assert.equal(dom.get('done-card').style.display, 'none');
    assert.equal(shownMessage(dom), 'none');
    assert.equal(dom.get('submit-btn').disabled, false, 'they must be able to try again');
    assert.match(dom.get('status').textContent, /NOT saved/);
    assert.deepEqual(marked, []);
});

// ---------------------------------------------------------------------------
// Copy.
// ---------------------------------------------------------------------------

test('the queued message exists in both languages and promises nothing', () => {
    const at = SRC.indexOf('id="done-msg-queued"');
    assert.notEqual(at, -1, 'the queued message must exist');
    const tag = SRC.slice(SRC.lastIndexOf('<', at), SRC.indexOf('>', SRC.indexOf('data-el=', at)) + 1);
    assert.match(tag, /data-en="[^"]*NOT been sent yet/);
    assert.match(tag, /data-el="[^"]*ΔΕΝ έχουν σταλεί ακόμη/);
    // It must not reuse the word the success message turns on.
    assert.ok(!/recorded/i.test(tag), 'the queued copy may not say "recorded"');
    assert.ok(!/καταγράφηκαν/.test(tag), 'nor its Greek');
});

test('the success message is untouched', () => {
    // Only the false claim is being removed. The true one still needs to be
    // there, and still in both languages.
    const at = SRC.indexOf('id="done-msg-sent"');
    assert.notEqual(at, -1);
    const tag = SRC.slice(SRC.lastIndexOf('<', at), SRC.indexOf('>', SRC.indexOf('data-el=', at)) + 1);
    assert.match(tag, /data-en="Thank you! Your answers were recorded\."/);
    assert.match(tag, /data-el="Ευχαριστούμε! Οι απαντήσεις σου καταγράφηκαν\."/);
});

test('both messages are picked up by the page\'s language applier', () => {
    // applyLang() walks [data-en]; a message that missed the attribute would
    // render in whichever language happened to be in the markup.
    assert.match(SRC, /document\.querySelectorAll\('\[data-en\]'\)\.forEach/);
    for (const id of ['done-msg-sent', 'done-msg-queued']) {
        const at = SRC.indexOf(`id="${id}"`);
        const tag = SRC.slice(SRC.lastIndexOf('<', at), SRC.indexOf('>', SRC.indexOf('data-el=', at)) + 1);
        assert.match(tag, /data-en="/, id);
        assert.match(tag, /data-el="/, id);
    }
});

test('the buried offline warning is no longer the caveat', () => {
    // #offline-warn is a child of #setup-card, which submitQuestionnaire
    // hides on the same tick — so revealing it there showed nobody anything.
    // It keeps its OTHER job: the up-front warning when the page opens with
    // no database.
    // Comments stripped: the fix explains itself by naming the element it
    // stopped revealing, and an un-stripped scan would read that as the code.
    const submit = fn(SRC, 'submitQuestionnaire')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/offline-warn/.test(submit),
        'submitQuestionnaire must not rely on a warning it is about to hide');
    assert.match(SRC, /if \(!dbReady\) document\.getElementById\('offline-warn'\)\.style\.display = 'block';/);
});
