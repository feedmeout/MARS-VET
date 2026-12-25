/**
 * A kiosk answer must reach a class.
 *
 * An answer with no owning teacher is admin-only. With research joins keyed
 * by teacher and pseudonym (P_ codes repeat across schools), such a row joins
 * no teacher's roster: the paper arm, which answers only at kiosks, would
 * lose its rows from the class they belong to. And on a shared device a
 * teacher who never signed out of the hub would silently receive the next
 * teacher's answers. So both kiosk pages now say whose class the answers
 * reach, and send nothing without an owner:
 *
 *   - paper-survey.html (js/pages/paper-survey/kiosk.js) does not start the
 *     three questions;
 *   - research-questionnaire.html in kiosk mode keeps the answers in the form
 *     and asks for a hub sign-in, then sends them on the next Submit.
 *
 * A signed-in student is unchanged: their owner is their class-session link,
 * and with none the answer is admin-only as before (survey-teacher-scope).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, fn, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const SURVEY = readSource(resolve(repo, 'ar-app/components/paper-micro-survey.js'), 'utf8');
const KIOSK = readSource(resolve(repo, 'ar-app/js/pages/paper-survey/kiosk.js'), 'utf8');
const QUEST = readSource(resolve(repo, 'ar-app/js/pages/research-questionnaire/questionnaire.js'), 'utf8');
const PAPER_HTML = readSource(resolve(repo, 'ar-app/paper-survey.html'), 'utf8');
const QUEST_HTML = readSource(resolve(repo, 'ar-app/research-questionnaire.html'), 'utf8');

function storage(init = {}) {
    const m = new Map(Object.entries(init));
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
const LINK = (uid) => JSON.stringify({ sessionId: 'session_1', teacherUid: uid });

/** The component's owner helpers, as the kiosk page sees them. */
function ownerHelpers(ls) {
    // safeParseStored comes from js/shared/mv-core.js on the page.
    const ctx = vm.createContext({
        localStorage: ls, JSON,
        safeParseStored: (k, d) => { try { const v = JSON.parse(ls.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    });
    vm.runInContext(fn(SURVEY, 'pmsOwningTeacherUid'), ctx);
    vm.runInContext(fn(SURVEY, 'pmsOwnerSource'), ctx);
    return ctx;
}

test('micro-survey: the owner\'s source is the hub, the class-session link, or nothing', () => {
    assert.equal(ownerHelpers(storage({ 'marsvet-classes-owner-uid': 'teacherK', 'marsvet-active-class-session': LINK('teacherA') })).pmsOwnerSource(), 'hub');
    assert.equal(ownerHelpers(storage({ 'marsvet-active-class-session': LINK('teacherA') })).pmsOwnerSource(), 'link');
    assert.equal(ownerHelpers(storage({})).pmsOwnerSource(), null);
    assert.equal(ownerHelpers(storage({ 'marsvet-classes-owner-uid': 'unknown' })).pmsOwnerSource(), null, 'a placeholder is no owner');
});

/** kiosk.js startSurvey and showOwner over the real owner helpers. */
function paperKiosk(ls) {
    const els = new Map();
    const el = (value = '') => ({ value, style: {}, textContent: '', focus() {} });
    els.set('student-name', el('Maria'));
    els.set('class-name', el('B2'));
    const status = [];
    const ctx = ownerHelpers(ls);
    Object.assign(ctx, {
        document: { documentElement: { lang: 'en' }, getElementById: (id) => { if (!els.has(id)) els.set(id, el()); return els.get(id); } },
        updateStatus: (m) => status.push(m),
        window: { MARSVET_PaperKioskSetup: { save() { throw new Error('STARTED'); } } },
    });
    vm.runInContext(fn(KIOSK, 'showOwner'), ctx);
    vm.runInContext(fn(KIOSK, 'startSurvey'), ctx);
    return { ctx, els, status };
}

test('paper kiosk: with no teacher on the device the survey does not start, and says why', () => {
    const k = paperKiosk(storage({}));
    k.ctx.startSurvey();   // would throw STARTED had it gone on
    assert.match(k.status.at(-1), /No teacher is signed in on this device/);
    assert.equal(k.els.get('owner-none').style.display, 'block');
    assert.equal(k.els.get('owner-hub').style.display, 'none');
});

test('paper kiosk: with the hub\'s teacher on the device the survey starts', () => {
    const k = paperKiosk(storage({ 'marsvet-classes-owner-uid': 'teacherK' }));
    assert.throws(() => k.ctx.startSurvey(), /STARTED/);
    assert.equal(k.els.get('owner-hub').style.display, 'block');
    assert.equal(k.els.get('owner-none').style.display, 'none');
});

/** questionnaire.js submitQuestionnaire with the form and network stubbed. */
async function submit({ autoId, ls }) {
    const sent = [];
    const el = (value = '') => ({ value, className: '', textContent: '', disabled: false, focus() {},
        style: {}, parentElement: { style: {} }, classList: { toggle() {} } });
    const els = new Map([['student-name', el('Maria')], ['class-name', el('B2')]]);
    const ctx = withMV(vm.createContext({
        localStorage: ls, JSON, Date, String, Number, Promise, Error,
        document: { getElementById: (id) => { if (!els.has(id)) els.set(id, el()); return els.get(id); } },
        window: { PseudonymisedIds: { resolveFreeTextStudentId: () => 'P_0a1b2c3d' } },
        AUTO_ID: autoId,
        lang: 'en',
        waveLocked: () => false,
        consentWithdrawn: () => false,
        collect: () => ({ doc: { timepoint: 'T2', sflcas_1: 3 }, missing: [] }),
        markMissing() {},
        saveDoc: async (doc) => { sent.push(JSON.parse(JSON.stringify(doc))); },
        queueDoc: () => true,
        unqueueDoc: () => {},
        markDone() {},
        showDoneCard() {},
    }));
    vm.runInContext(fn(QUEST, 'owningTeacherUid'), ctx);
    vm.runInContext(fn(QUEST, 'kioskOwnerSource'), ctx);
    vm.runInContext(fn(QUEST, 'showOwner'), ctx);
    vm.runInContext(fn(QUEST, 'submitQuestionnaire'), ctx);
    await ctx.submitQuestionnaire();
    return { sent, els };
}

test('questionnaire kiosk: with no teacher on the device nothing is sent, and the answers stay', async () => {
    const { sent, els } = await submit({ autoId: '', ls: storage({}) });
    assert.equal(sent.length, 0);
    assert.match(els.get('status').textContent, /No teacher is signed in on this device/);
    assert.match(els.get('status').textContent, /the answers stay in the form/);
    assert.equal(els.get('owner-none').style.display, 'block');
});

test('questionnaire kiosk: with the hub\'s teacher the wave is sent to that teacher', async () => {
    const { sent } = await submit({ autoId: '', ls: storage({ 'marsvet-classes-owner-uid': 'teacherK' }) });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].teacherUid, 'teacherK');
});

test('questionnaire: a signed-in student with no class link is not stopped (admin-only, as before)', async () => {
    const { sent } = await submit({ autoId: 'S014', ls: storage({}) });
    assert.equal(sent.length, 1);
    assert.ok(!('teacherUid' in sent[0]));
});

test('both kiosk pages carry the three owner notes in both languages', () => {
    for (const [name, html] of [['paper-survey.html', PAPER_HTML], ['research-questionnaire.html', QUEST_HTML]]) {
        for (const id of ['owner-hub', 'owner-link', 'owner-none']) {
            const at = html.indexOf(`id="${id}"`);
            assert.ok(at > -1, `${name} ${id}`);
            const tag = html.slice(at, html.indexOf('>', at));
            assert.match(tag, /data-en="[^"]+"/, `${name} ${id} English`);
            assert.match(tag, /data-el="[^"]+"/, `${name} ${id} Greek`);
        }
    }
});
