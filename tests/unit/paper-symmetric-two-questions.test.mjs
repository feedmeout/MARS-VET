/**
 * A PAPER_SYMMETRIC class is asked two of the three station questions.
 *
 * "I shared my unique information with my team" cannot be answered where every
 * student holds the same pages. The record then has no selfSharedInfo at all (an
 * undefined field would be refused by the SDK and the whole answer lost with
 * it), and every export leaves the column empty: never a "no".
 *
 * The page's words are in tests/e2e/paper-classes.spec.mjs, the rules in
 * tests/firestore-rules/paper-micro-surveys.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { loadUmd } from './source.mjs';

const SRC = readFileSync(new URL('../../ar-app/components/paper-micro-survey.js', import.meta.url), 'utf8');

/** The component over a plain page, whose form gives `answers`. */
function survey(answers) {
    const store = { 'marsvet-classes-owner-uid': 'teacherK' };
    const els = {}, sent = [];
    const el = (id) => (els[id] ||= { id, style: {}, textContent: '', focus() {}, addEventListener() {}, reset() {}, querySelector: () => el('q1') });
    const ctx = vm.createContext({
        console: { log() {}, warn() {} }, setTimeout: () => 0, clearTimeout() {}, addEventListener() {}, dispatchEvent() {},
        localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
        document: { documentElement: { lang: 'en' }, body: { appendChild() {} }, head: { appendChild() {} }, addEventListener() {}, createElement: () => el('made'), getElementById: el },
        FormData: class { get(k) { return els.q1?.disabled && k === 'selfSharedInfo' ? null : answers[k] ?? null; } },
        safeParseStored: (k, d) => JSON.parse(store[k] || 'null') ?? d,
        firebase: { apps: [1], firestore: () => ({ collection: () => ({ doc: () => ({ set: async (d) => { sent.push(d); } }) }) }) },
    });
    ctx.window = ctx;
    vm.runInContext(SRC, ctx);
    const s = ctx.PaperMicroSurvey;
    s.lang = 'en';
    return { s, sent, el, submit: async () => { s.handleSubmit({ preventDefault() {}, target: { style: {} } }); await new Promise((r) => setImmediate(r)); },
        kept: () => JSON.parse(store['marsvet-paper-micro-surveys'] || '[]') };
}
const TWO = { speakingAmount: '4', teamDiscussed: 'false' };

test('two questions: the answer is taken without question 1, and no record holds it', async () => {
    const p = survey(TWO);
    p.s.show('paper_B2_W1_S1', { studentId: 'P_0a1b2c3d', twoQuestions: true });
    assert.equal(p.el('q1').hidden, true);
    assert.match(p.el('paper-micro-survey-subtitle').textContent, /these 2 quick questions/);
    await p.submit();
    assert.equal(p.kept().length, 1);
    assert.equal('selfSharedInfo' in p.kept()[0], false);
    assert.equal(p.sent.length, 1);
    assert.equal('selfSharedInfo' in p.sent[0], false, 'an undefined field is refused by the SDK');
    assert.equal(p.sent[0].speakingAmount, 4);
    assert.equal(p.sent[0].teamDiscussed, false);
});

test('all three otherwise: question 1 comes back for the next class and must be answered', async () => {
    const p = survey(TWO);
    p.s.show('paper_B2_W1_S1', { studentId: 'P_0a1b2c3d', twoQuestions: true });
    p.s.show('paper_C1_W1_S1', { studentId: 'P_0a1b2c3e' });
    assert.equal(p.el('q1').disabled, false);
    assert.match(p.el('paper-micro-survey-subtitle').textContent, /these 3 quick questions/);
    await p.submit();
    assert.equal(p.sent.length, 0);
    assert.equal(p.el('survey-error').style.display, 'block');
});

test('every export leaves the column empty where the question was not asked', async () => {
    const win = loadUmd(['ar-app/js/shared/mv-core.js', 'ar-app/js/pseudonymised-ids.js', 'ar-app/analytics/data-export.js', 'ar-app/analytics/research-analytics-export.js'], {
        document: { addEventListener() {}, getElementById: () => null }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
    const rows = [
        { id: 'm1', stationId: 'paper_B2_W1_S1', studentId: 'P_0a1b2c3d', timestamp: '2027-03-10T08:00:00.000Z', speakingAmount: 4, teamDiscussed: false },
        { id: 'm2', stationId: 'paper_C1_W1_S1', studentId: 'P_0a1b2c3e', timestamp: '2027-03-10T08:00:00.000Z', selfSharedInfo: false, speakingAmount: 2, teamDiscussed: true },
    ];
    const column = (csv) => {
        const lines = csv.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.replace(/"/g, '').split(','));
        const head = lines.findIndex((l) => l.includes('self_shared_info'));
        assert.notEqual(head, -1, 'the column is there');
        return lines.slice(head + 1).map((l) => l[lines[head].indexOf('self_shared_info')]);
    };
    assert.deepEqual(column(win.DataExport.paperMicroSurveysToCSV(rows)), ['', 'false']);
    const ex = win.ResearchAnalyticsExport;
    ex.getPaperMicroSurveys = async () => rows;
    assert.deepEqual(column(await ex.exportPaperMicroSurveys({})), ['', 'FALSE']);
    assert.deepEqual(JSON.parse(await ex.exportPaperMicroSurveys({ format: 'json' })).map((r) => r.self_shared_info), [null, false]);
});
