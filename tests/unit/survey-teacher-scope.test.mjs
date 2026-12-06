/**
 * Records are isolated per teacher, the survey collections included.
 *
 * The manuscript: "records are isolated per teacher". The owner decided
 * (30 October 2026) that it holds for the questionnaires and the paper
 * micro-surveys too: a new answer carries its teacher's uid, a teacher reads
 * only her own, and an older answer with no uid is readable by admins only.
 * Before, `questionnaires` and `paper_micro_surveys` were readable by ANY
 * activated teacher, and the hub export and the analysis export read both
 * whole.
 *
 * Pinned here (the rules themselves are pinned on the emulator, in
 * tests/firestore-rules/survey-teacher-scope.test.mjs):
 *
 *   1. THE STAMP. research-questionnaire.html and
 *      components/paper-micro-survey.js stamp `teacherUid` when the answer is
 *      built, so a queued retry carries the owner it was given under:
 *        - a signed-in student: the class-session link
 *          (`marsvet-active-class-session.teacherUid`), the value la-module.js
 *          and firebase-service.js stamp on that student's sessions and
 *          events, and nothing else;
 *        - a kiosk (the paper micro-survey, the questionnaire without a
 *          sign-in): the teacher signed into the hub on the device
 *          (`marsvet-classes-owner-uid`) first, then the class-session link;
 *        - no owner: the field is OMITTED (never null), so the answer is
 *          admin-only.
 *   2. THE SCOPED READS. Every teacher-side reader of the two collections
 *      filters on where('teacherUid', '==', uid) unless the reader is an
 *      admin: the hub's CSV and JSON exports (scopeResearchQuery) and the
 *      analysis export (_surveyCollection over
 *      FirebaseService._scopedCollection). Rules are not filters, so an
 *      unscoped read by a teacher would be refused whole.
 *   3. The analysis export's own-participant filter keeps a row stamped with
 *      the teacher's uid even when no session or grid line names the
 *      participant (a kiosk-only respondent is hers by the stamp).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const QUEST = read('ar-app/research-questionnaire.html');
const SURVEY = read('ar-app/components/paper-micro-survey.js');
const HUB = read('ar-app/hub.html');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const RULES = read('firestore.rules');

// LINE comments before BLOCK comments, as the sibling suites do.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** Brace-match a named function out of a source file. */
function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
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

/** A localStorage over a plain object. */
function storage(init = {}) {
    const m = new Map(Object.entries(init));
    return {
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem: (k, v) => m.set(k, String(v)),
        removeItem: (k) => m.delete(k),
        _map: m,
    };
}

const LINK = (teacherUid) => JSON.stringify({ sessionId: 'session_1', classCode: 'MARS-AB12', teacherUid });

// ─── 1. The stamp: research-questionnaire.html ──────────────────────────────

/** The page's own owningTeacherUid, over a given storage. */
function questOwner(ls) {
    const ctx = vm.createContext({ localStorage: ls, JSON });
    vm.runInContext(lift(QUEST, 'function owningTeacherUid(kiosk)'), ctx);
    return ctx.owningTeacherUid;
}

test('questionnaire, signed in: the class-session link, and only it', () => {
    const own = questOwner(storage({
        'marsvet-active-class-session': LINK('teacherA'),
        'marsvet-classes-owner-uid': 'teacherB',
    }));
    assert.equal(own(false), 'teacherA', 'the student\'s class owner, as on their sessions and events');
    // A hub sign-in on the device is not evidence of a signed-in student's class.
    const noLink = questOwner(storage({ 'marsvet-classes-owner-uid': 'teacherB' }));
    assert.equal(noLink(false), null);
});

test('questionnaire, kiosk: the teacher signed into the hub on the device, then the class-session link', () => {
    assert.equal(questOwner(storage({
        'marsvet-active-class-session': LINK('teacherA'),
        'marsvet-classes-owner-uid': 'teacherB',
    }))(true), 'teacherB');
    assert.equal(questOwner(storage({ 'marsvet-active-class-session': LINK('teacherA') }))(true), 'teacherA');
    assert.equal(questOwner(storage({}))(true), null);
});

test('questionnaire: placeholders, odd values and broken storage give no owner', () => {
    for (const bad of ['unknown', 'teacher', '', 'x'.repeat(129)]) {
        assert.equal(questOwner(storage({ 'marsvet-active-class-session': LINK(bad) }))(false), null, bad);
        assert.equal(questOwner(storage({ 'marsvet-classes-owner-uid': bad }))(true), null, bad);
    }
    assert.equal(questOwner(storage({ 'marsvet-active-class-session': '{not json' }))(false), null);
    assert.equal(questOwner(storage({ 'marsvet-active-class-session': LINK(42) }))(false), null);
    const throwing = { getItem() { throw new Error('denied'); } };
    assert.equal(questOwner(throwing)(true), null);
});

/**
 * The page's real submitQuestionnaire, with the form, the network and the
 * done card stubbed. Returns the document handed to saveDoc.
 */
async function submit({ autoId, ls }) {
    const sent = [];
    const el = (value = '') => ({ value, className: '', textContent: '', disabled: false, focus() {},
        style: {}, parentElement: { style: {} }, classList: { toggle() {} } });
    const els = new Map([['student-name', el('Maria')], ['class-name', el('B2')]]);
    const ctx = vm.createContext({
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
        markDone() {},
        showDoneCard() {},
    });
    vm.runInContext(lift(QUEST, 'function owningTeacherUid(kiosk)'), ctx);
    vm.runInContext(lift(QUEST, 'async function submitQuestionnaire()'), ctx);
    await ctx.submitQuestionnaire();
    assert.equal(sent.length, 1, 'the wave was sent');
    return sent[0];
}

test('questionnaire: a signed-in student\'s wave carries the class owner', async () => {
    const doc = await submit({ autoId: 'S014', ls: storage({ 'marsvet-active-class-session': LINK('teacherA') }) });
    assert.equal(doc.teacherUid, 'teacherA');
    assert.equal(doc.studentId, 'S014');
});

test('questionnaire: a kiosk wave carries the hub\'s teacher', async () => {
    const doc = await submit({ autoId: '', ls: storage({ 'marsvet-classes-owner-uid': 'teacherK' }) });
    assert.equal(doc.teacherUid, 'teacherK');
    assert.equal(doc.studentId, 'P_0a1b2c3d');
});

test('questionnaire: with no owner the field is left out, never written as null', async () => {
    const doc = await submit({ autoId: 'S014', ls: storage({}) });
    assert.ok(!('teacherUid' in doc), 'admin-only by absence; the rules accept no null owner');
});

test('questionnaire: the stamp is in the key set the rules allow, with a type check', () => {
    const fn = lift(RULES, 'function isValidQuestionnaire()');
    assert.match(fn, /'teacherUid',/, 'hasOnly must allow the stamp');
    assert.match(fn, /ownerUidOk\(request\.resource\.data\)/);
    const ok = lift(RULES, 'function ownerUidOk(data)');
    assert.match(ok, /data\.teacherUid is string/);
});

// ─── 1. The stamp: components/paper-micro-survey.js ─────────────────────────

/** The real component, a form that answers every question, and a recording Firestore. */
function kiosk(ls) {
    const writes = [];
    const stub = () => ({ style: {}, textContent: '', setAttribute() {}, appendChild() {}, focus() {} });
    const ctx = {
        console: { warn() {}, log() {}, error() {} },
        localStorage: ls,
        sessionStorage: { getItem: () => null },
        setTimeout: () => 0, clearTimeout() {},
        Promise, Object, Array, JSON, Date, Math, Symbol, Error, CustomEvent: class {},
        FormData: class { get(k) { return { selfSharedInfo: 'true', speakingAmount: '3', teamDiscussed: 'false' }[k]; } },
        document: {
            documentElement: { lang: 'en' },
            getElementById: () => stub(),
            createElement: stub,
            body: { appendChild() {} }, head: { appendChild() {} },
            addEventListener() {},
        },
        firebase: { apps: [{}], firestore: () => ({ collection: (name) => ({ doc: (id) => ({
            set: (data) => { writes.push({ name, id, data }); return Promise.resolve(); } }) }) }) },
        module: undefined,
    };
    ctx.window = ctx;
    ctx.window.addEventListener = () => {};
    vm.createContext(ctx);
    vm.runInContext(SURVEY, ctx);
    const survey = ctx.window.PaperMicroSurvey;
    survey.currentStationId = 'paper_B2_W2_S1';
    survey.currentStudentId = 'P_0a1b2c3d';
    return {
        ctx, writes,
        answer() { survey.handleSubmit({ preventDefault() {}, target: { style: {} } }); },
        stored: () => JSON.parse(ls.getItem('marsvet-paper-micro-surveys') || '[]'),
    };
}
const tick = () => new Promise((r) => setImmediate(r));

test('micro-survey: the kiosk\'s answer carries the hub\'s teacher, locally and in the cloud', async () => {
    const k = kiosk(storage({
        'marsvet-classes-owner-uid': 'teacherK',
        'marsvet-active-class-session': LINK('teacherA'),
    }));
    k.answer();
    await tick();
    assert.equal(k.stored()[0].teacherUid, 'teacherK', 'on the local record, so a retry keeps it');
    assert.equal(k.writes.length, 1);
    assert.equal(k.writes[0].name, 'paper_micro_surveys');
    assert.equal(k.writes[0].data.teacherUid, 'teacherK');
});

test('micro-survey: with no hub sign-in, the class-session link', async () => {
    const k = kiosk(storage({ 'marsvet-active-class-session': LINK('teacherA') }));
    k.answer();
    await tick();
    assert.equal(k.writes[0].data.teacherUid, 'teacherA');
});

test('micro-survey: with no owner the field is left out, locally and in the cloud', async () => {
    const k = kiosk(storage({ 'marsvet-classes-owner-uid': 'unknown' }));
    k.answer();
    await tick();
    assert.ok(!('teacherUid' in k.stored()[0]));
    assert.ok(!('teacherUid' in k.writes[0].data));
});

test('micro-survey: an answer saved before the stamp existed syncs without one', async () => {
    // The local record is the source a retry reads: an older unsynced answer
    // has no owner and must not be given today's.
    const ls = storage({
        'marsvet-classes-owner-uid': 'teacherK',
        'marsvet-paper-micro-surveys': JSON.stringify([{ id: 'micro_1_old', stationId: 's', studentId: 'P_0a1b2c3d',
            timestamp: '2026-10-01T09:00:00.000Z', selfSharedInfo: true, speakingAmount: 2, teamDiscussed: true,
            _synced: false, _tries: 0 }]),
    });
    const k = kiosk(ls);
    await k.ctx.window.PaperMicroSurvey.flushUnsynced();
    assert.equal(k.writes.length, 1);
    assert.ok(!('teacherUid' in k.writes[0].data), 'admin-only, like every answer older than the stamp');
});

test('micro-survey: the rule allows the stamp and checks its type', () => {
    const at = RULES.indexOf('match /paper_micro_surveys/{surveyId}');
    const block = RULES.slice(at, RULES.indexOf('}', RULES.indexOf('ownerUidOk', at)) + 1);
    assert.match(block, /'teamDiscussed', 'teacherUid'\]/);
    assert.match(block, /ownerUidOk\(request\.resource\.data\)/);
    assert.match(block, /allow read: if ownsResponseOrAdmin\(\);/);
});

test('the two writers resolve the owner from the same two keys', () => {
    for (const src of [lift(QUEST, 'function owningTeacherUid(kiosk)'), lift(SURVEY, 'function pmsOwningTeacherUid()')]) {
        assert.match(src, /'marsvet-active-class-session'/);
        assert.match(src, /'marsvet-classes-owner-uid'/);
        assert.match(src, /v !== 'unknown' && v !== 'teacher'/);
    }
    // And the class-session link is the value the analytics stamp on sessions and events.
    assert.match(read('ar-app/analytics/la-module.js'), /localStorage\.getItem\('marsvet-active-class-session'\)[\s\S]{0,80}j\.teacherUid/);
    assert.match(read('ar-app/analytics/firebase-service.js'), /localStorage\.getItem\('marsvet-active-class-session'\)[\s\S]{0,80}j\.teacherUid/);
});

// ─── 2. The scoped reads ───────────────────────────────────────────────────

/** A query that records its filters. */
function query(name, log) {
    const q = { name, filters: [] };
    const api = {
        where: (f, op, v) => { q.filters.push([f, op, v]); return api; },
        get: async () => { log.push(q); return { docs: [] }; },
        orderBy: () => api, limit: () => api,
    };
    return api;
}

test('hub export: scopeResearchQuery filters a teacher on her uid and leaves an admin unscoped', () => {
    const ctx = vm.createContext({ window: {} });
    vm.runInContext(lift(HUB, 'function scopeResearchQuery(query)'), ctx);
    const log = [];
    ctx.window.currentTeacher = { uid: 'teacherA', isAdmin: false };
    ctx.scopeResearchQuery(query('questionnaires', log)).get();
    ctx.window.currentTeacher = { uid: 'admin1', isAdmin: true };
    ctx.scopeResearchQuery(query('questionnaires', log)).get();
    return tick().then(() => {
        assert.deepEqual(log[0].filters, [['teacherUid', '==', 'teacherA']]);
        assert.deepEqual(log[1].filters, []);
    });
});

test('hub export: both CSV and JSON read the two survey collections through scopeResearchQuery', () => {
    for (const fn of ['async function exportDataCSV()', 'async function exportDataJSON()']) {
        const body = code(lift(HUB, fn));
        assert.match(body, /scopeResearchQuery\(db\.collection\('questionnaires'\)\)\.get\(\)/, fn);
        assert.match(body, /scopeResearchQuery\(db\.collection\('paper_micro_surveys'\)\)\.get\(\)/, fn);
    }
    assert.doesNotMatch(code(HUB), /[^(]db\.collection\('(questionnaires|paper_micro_surveys)'\)/,
        'no unscoped read of either collection is left in the hub');
});

/** The real analysis exporter over a recording db, with a FirebaseService scope. */
function exporter(scope) {
    const log = [];
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        sessionStorage: { getItem: () => null },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {} }), body: {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const db = { collection: (name) => query(name, log) };
    // FirebaseService._scopedCollection as firebase-service.js writes it.
    ctx.window.FirebaseService = {
        resolveTeacherScope: async () => scope,
        async _scopedCollection(name) {
            let q = db.collection(name);
            if (scope && !scope.isAdmin) q = q.where('teacherUid', '==', scope.uid);
            return q;
        },
    };
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return { ex, log };
}

test('analysis export: a teacher\'s waves and micro-surveys are read on her uid', async () => {
    const { ex, log } = exporter({ uid: 'teacherA', isAdmin: false });
    await ex.getPretestSurveys();
    await ex.getDelayedSurveys();
    await ex.getPaperMicroSurveys();
    assert.deepEqual(log.map((q) => [q.name, q.filters]), [
        ['questionnaires', [['teacherUid', '==', 'teacherA'], ['timepoint', '==', 'T1']]],
        ['questionnaires', [['teacherUid', '==', 'teacherA'], ['timepoint', '==', 'T3']]],
        ['paper_micro_surveys', [['teacherUid', '==', 'teacherA']]],
    ]);
});

test('analysis export: an admin reads both collections whole, the older unstamped answers included', async () => {
    const { ex, log } = exporter({ uid: 'admin1', isAdmin: true });
    await ex.getPosttestSurveys();
    await ex.getPaperMicroSurveys();
    assert.deepEqual(log.map((q) => [q.name, q.filters]), [
        ['questionnaires', [['timepoint', '==', 'T2']]],
        ['paper_micro_surveys', []],
    ]);
});

test('analysis export: no survey read bypasses _surveyCollection', () => {
    const body = code(RAE);
    assert.doesNotMatch(body, /this\.db\.collection\('(questionnaires|paper_micro_surveys)'\)/);
    assert.equal((body.match(/_surveyCollection\('questionnaires'\)/g) || []).length, 1);
    assert.equal((body.match(/_surveyCollection\('paper_micro_surveys'\)/g) || []).length, 1);
});

test('analysis export: a row stamped with her uid is hers, with no session or grid line for it', async () => {
    const { ex } = exporter({ uid: 'teacherA', isAdmin: false });
    ex._getPaperProgressDocs = async () => [];
    const own = await ex._ownSurveyFilter([], null, []);
    assert.equal(own({ studentId: 'P_9f8e7d6c', teacherUid: 'teacherA' }), true, 'a kiosk-only respondent of hers');
    assert.equal(own({ studentId: 'P_9f8e7d6c', teacherUid: 'teacherB' }), false);
    assert.equal(own({ studentId: 'P_9f8e7d6c' }), false, 'an unstamped row still needs a participant match');
});

// ─── Every teacher-side reader, across the app ──────────────────────────────

test('no page or module reads either survey collection unscoped', () => {
    const AR = resolve(repo, 'ar-app');
    const files = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name === 'vendor' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) walk(full);
            else if (/\.(js|html)$/.test(name)) files.push(full);
        }
    };
    walk(AR);
    const offenders = [];
    for (const f of files) {
        const src = code(readFileSync(f, 'utf8'));
        for (const m of src.matchAll(/collection\('(questionnaires|paper_micro_surveys)'\)([\s\S]{0,40})/g)) {
            const before = src.slice(Math.max(0, m.index - 30), m.index);
            const writer = /^\)?\.doc\([^)]*\)\.set\(/.test(m[2]);            // the two writers
            const scoped = /scopeResearchQuery\(db\.$/.test(before);          // hub.html
            if (!writer && !scoped) offenders.push(`${f.slice(AR.length + 1)}: ${m[0].replace(/\s+/g, ' ')}`);
        }
    }
    assert.deepEqual(offenders, []);
});
