/**
 * The two survey pages and a student who said no.
 *
 * paper-survey.html looked at no consent at all. The teacher opens it on their
 * own device and the class answers there one by one, but it also starts on a
 * phone that joined a class session in the app (a class moved from the app to
 * paper, or a phone passed around the team). On the phone of a student who had
 * declined or withdrawn it went on recording, and answers given there offline
 * before the withdrawal were sent after it.
 *
 * And research-questionnaire.html, at the teacher's kiosk, took a guest's
 * refusal left on the computer for that of the whole class, and showed "A
 * withdrawal from the study is recorded on the device" to every student.
 *
 * So the refusal on a device speaks for the student whose phone it is. The
 * teacher's device (the hub's owner marker) stays open to every student, and a
 * paper-class student, with no app consent record, is never turned away.
 *
 * Fails against the unmodified tree: 6 of 9. The three that pass both ways say
 * what must not change: the teacher's device and the paper student with no
 * record on the paper survey, the student's own device on the questionnaire.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, fn } from './source.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const GUEST = read('ar-app/js/guest-mode.js');
const SURVEY = read('ar-app/components/paper-micro-survey.js');
const KIOSK = read('ar-app/js/pages/paper-survey/kiosk.js');
const PAPER_HTML = read('ar-app/paper-survey.html');
const QUEST = read('ar-app/js/pages/research-questionnaire/questionnaire.js');

const QUEUE = 'marsvet-paper-micro-surveys';
const HUB = { 'marsvet-classes-owner-uid': 'teacherK' };
const PHONE = { 'marsvet-active-class-session': JSON.stringify({ sessionId: 'session_1', teacherUid: 'teacherA' }) };
const DECLINED = { marsvet_guest_mode: 'true', marsvet_research_consent: JSON.stringify({ dataCollection: false, declined: true }) };
const WITHDRAWN = { marsvet_research_consent: JSON.stringify({ dataCollection: false, declined: true, revoked: true }) };

function storage(init) {
    const m = new Map(Object.entries(init));
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

/** paper-survey.html: the real rule, component and page functions over a plain page. */
function paperPage(device) {
    const ls = storage(device);
    const els = {};
    const el = (id) => (els[id] ||= { id, value: '', style: {}, textContent: '', focus() {}, addEventListener() {}, querySelector: () => null, contains: () => false, reset() {} });
    const sent = [];
    const ctx = vm.createContext({
        addEventListener() {}, dispatchEvent() {}, localStorage: ls, console: { log() {}, warn() {} }, Promise, setTimeout: () => 0, clearTimeout() {},
        CustomEvent: class {},
        document: { documentElement: { lang: 'en' }, body: { appendChild() {} }, head: { appendChild() {} },
            createElement: () => el('made'), addEventListener() {}, getElementById: el },
        FormData: class { get(k) { return { selfSharedInfo: 'true', speakingAmount: '3', teamDiscussed: 'true' }[k]; } },
        firebase: { apps: [1], firestore: () => ({ collection: () => ({ doc: (id) => ({ set: async (d) => { sent.push({ id, ...d }); } }) }) }) },
        safeParseStored: (k, d) => { try { const v = JSON.parse(ls.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    });
    ctx.window = ctx;
    if (PAPER_HTML.includes('<script src="js/guest-mode.js"></script>')) vm.runInContext(GUEST, ctx);
    vm.runInContext(SURVEY + '\nthis.survey = window.PaperMicroSurvey; survey.lang = "en";', ctx);
    ctx.updateStatus = (m) => { el('status').textContent = m; };
    vm.runInContext(fn(KIOSK, 'showOwner') + '\n' + fn(KIOSK, 'startSurvey'), ctx);
    ctx.PseudonymisedIds = { resolveFreeTextStudentId: () => 'P_0a1b2c3d' };
    const survey = ctx.survey;
    const show = survey.show.bind(survey);
    let opened = 0;
    survey.show = (...a) => { opened++; show(...a); };
    el('student-name').value = 'Maria';
    el('class-name').value = 'B2';
    return {
        ls, el, sent, survey,
        start: () => { ctx.startSurvey(); return opened > 0; },
        note: () => { ctx.showOwner(); return ['hub', 'link', 'none', 'refused'].filter((k) => el('owner-' + k).style.display === 'block'); },
        answer: async () => {
            survey.handleSubmit({ preventDefault() {}, target: { style: {} } });
            await new Promise((r) => setImmediate(r));
        },
        waiting: () => JSON.parse(ls.getItem(QUEUE) || '[]').filter((r) => !r._synced).length,
    };
}

const waiting = (id, more = {}) => ({ id, stationId: 'paper_B2_W1_S1', studentId: 'P_0a1b2c3d', timestamp: '2026-12-20T08:00:00.000Z',
    selfSharedInfo: true, speakingAmount: 3, teamDiscussed: true, _synced: false, _tries: 0, ...more });

test('paper survey: on the phone of a student who declined or withdrew the questions do not open, and it says why', () => {
    for (const refusal of [DECLINED, WITHDRAWN]) {
        const p = paperPage({ ...PHONE, ...refusal });
        assert.deepEqual(p.note(), ['refused']);
        assert.equal(p.start(), false);
        assert.match(p.el('status').textContent, /A withdrawal from the study is recorded on the device/);
    }
});

test('paper survey: a refusal left on the teacher\'s device never closes it to the class', async () => {
    const p = paperPage({ ...HUB, ...PHONE, ...DECLINED });
    assert.deepEqual(p.note(), ['hub']);
    assert.equal(p.start(), true);
    await p.answer();
    assert.equal(p.sent.length, 1);
    assert.equal(p.sent[0].teacherUid, 'teacherK');
    assert.ok(!Object.keys(p.sent[0]).some((k) => k.startsWith('_')), 'the marks of the queue stay on the device');
});

test('paper survey: a student with no app consent record, or with consent, answers on their own phone', async () => {
    for (const record of [{}, { marsvet_research_consent: JSON.stringify({ dataCollection: true }) }, { marsvet_research_consent: '{broken' }]) {
        const p = paperPage({ ...PHONE, ...record });
        assert.equal(p.start(), true);
        await p.answer();
        assert.equal(p.sent.length, 1);
    }
});

test('paper survey: a withdrawal while the questions are open is refused at Submit', async () => {
    const p = paperPage({ ...PHONE });
    p.start();
    for (const [k, v] of Object.entries(WITHDRAWN)) p.ls.setItem(k, v);
    await p.answer();
    assert.equal(p.sent.length, 0);
    assert.equal(p.waiting(), 0);
    assert.match(p.el('survey-error').textContent, /A withdrawal from the study is recorded on the device/);
});

test('paper survey: an answer kept offline before a withdrawal is not sent after it, and is not deleted', async () => {
    const p = paperPage({ ...PHONE, ...WITHDRAWN, [QUEUE]: JSON.stringify([waiting('micro_1')]) });
    await p.survey.flushUnsynced();
    assert.equal(p.sent.length, 0);
    assert.equal(p.waiting(), 1);
});

test('paper survey: a teacher who signs in on that phone sends the class\'s answers, not the ones given on it before', async () => {
    const p = paperPage({ ...PHONE });
    p.start();
    await p.answer();
    const mine = JSON.parse(p.ls.getItem(QUEUE)).map((r) => ({ ...r, _synced: false }));
    const k = paperPage({ ...HUB, ...PHONE, ...WITHDRAWN, [QUEUE]: JSON.stringify([...mine, waiting('micro_kiosk')]) });
    await k.survey.flushUnsynced();
    assert.deepEqual(k.sent.map((d) => d.id), ['micro_kiosk']);
});

test('paper survey: the notice is the questionnaire page\'s own words, in both languages', () => {
    const tag = PAPER_HTML.match(/<div[^>]*id="owner-refused"[^>]*>/)?.[0] || '';
    const words = fn(QUEST, 'withdrawnText').match(/'([^']+)'/g).map((s) => s.slice(1, -1)).filter((s) => s.length > 5);
    assert.equal(words.length, 2);
    for (const w of words) {
        assert.ok(tag.includes(`"${w}"`), w);
        assert.ok(SURVEY.includes(`withdrawn: '${w}'`), w);
    }
});

/** research-questionnaire.html: the rule and the queue. */
function questPage(device, autoId) {
    const ls = storage(device);
    const sent = [];
    const ctx = vm.createContext({ localStorage: ls, JSON, String, Array, window: {}, dbReady: true, AUTO_ID: autoId, QUEUE_KEY: 'marsvet_questionnaire_queue',
        saveDoc: async (d) => { sent.push(d.id); }, markDone() {}, formUntouched: () => false, renderForm() {} });
    vm.runInContext(fn(QUEST, 'consentWithdrawn') + '\n' + fn(QUEST, 'flushQueue').replace(/^(async )?function/, 'async function'), ctx);
    return { refused: () => ctx.consentWithdrawn(), flush: () => ctx.flushQueue(), sent, left: () => JSON.parse(ls.getItem('marsvet_questionnaire_queue')).map((d) => d.id) };
}

test('questionnaire: a refusal left on the teacher\'s kiosk does not close it, and keeps back only the app student\'s answers', async () => {
    const queue = { marsvet_questionnaire_queue: JSON.stringify([{ id: 'app', studentId: 'S007' }, { id: 'kiosk', studentId: 'P_0a1b2c3d' }]) };
    const k = questPage({ ...HUB, ...DECLINED, ...queue }, '');
    assert.equal(k.refused(), false);
    await k.flush();
    assert.deepEqual(k.sent, ['kiosk']);
    assert.deepEqual(k.left(), ['app']);
});

test('questionnaire: on the student\'s own device a refusal holds as before', async () => {
    const queue = { marsvet_questionnaire_queue: JSON.stringify([{ id: 'app', studentId: 'S007' }]) };
    for (const [device, id] of [[DECLINED, ''], [WITHDRAWN, 'S007'], [{ ...HUB, ...WITHDRAWN }, 'S007']]) {
        const p = questPage({ ...device, ...queue }, id);
        assert.equal(p.refused(), true);
        await p.flush();
        assert.deepEqual(p.sent, []);
    }
});
