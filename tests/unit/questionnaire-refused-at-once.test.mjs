/**
 * A student who is not in the research reads so before the questions.
 *
 * The Research tab links the three questionnaires for every student. A student
 * who had declined, or withdrawn, was given the whole form with "Your answers
 * are stored under a research code", and only after the last of some thirty
 * questions did Submit answer "A withdrawal from the study is recorded on the
 * device". Nothing was stored; the lesson time was lost. The page now shows the
 * reason in place of the form, in the language in use, and again after a switch.
 *
 * Found 25 Dec 2026 on the emulators. The first two cases fail without the
 * change and pass with it; the third passes both ways.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const Q = readSource(resolve(here, '..', '..', 'ar-app/research-questionnaire.html'), 'utf8');

/** The page from the consent rule and the language paint, with a form that says when it is drawn. */
function page({ consent, autoId = 'S002', lang = 'en' }) {
    const fn = (name) => {
        const at = Q.indexOf('function ' + name + '(');
        if (at === -1) return '';
        let depth = 0;
        for (let j = Q.indexOf('{', at); j < Q.length; j++) {
            if (Q[j] === '{') depth++;
            else if (Q[j] === '}' && --depth === 0) return Q.slice(at, j + 1) + '\n';
        }
        throw new Error('unbalanced: ' + name);
    };
    const els = {};
    const el = (id) => (els[id] ||= { id, style: {}, textContent: '', innerHTML: '', parentElement: { style: {} } });
    const ctx = vm.createContext({
        document: { documentElement: {}, getElementById: el, querySelectorAll: () => [], querySelector: () => null },
        localStorage: { getItem: (k) => (k === 'marsvet_research_consent' ? consent : null), setItem() {} },
        window: {}, console,
        renderForm() { el('form-host').innerHTML = '<fieldset>questions</fieldset>'; el('submit-btn').parentElement.style.display = ''; },
    });
    vm.runInContext(`let lang = ${JSON.stringify(lang)}, teacherWave = null; const AUTO_ID = ${JSON.stringify(autoId)};\n`
        + ['consentWithdrawn', 'hideDraftOffer', 'withdrawnText', 'showNotInResearch', 'applyLang', 'toggleLang'].map(fn).join(''), ctx);
    return {
        paint: () => ctx.applyLang(), toggle: (to) => ctx.toggleLang(to),
        questions: () => /questions/.test(el('form-host').innerHTML),
        submit: () => el('submit-btn').parentElement.style.display !== 'none',
        text: () => el('not-in-research').textContent,
    };
}
const DECLINED = JSON.stringify({ dataCollection: false, declined: true });

test('a student who declined gets the reason and no form, in both languages', () => {
    const p = page({ consent: DECLINED });
    p.paint();
    assert.equal(p.questions(), false);
    assert.equal(p.submit(), false);
    assert.match(p.text(), /^You are not taking part in the research/);
    p.toggle('el');
    assert.equal(p.questions(), false);
    assert.match(p.text(), /^Δεν συμμετέχεις στην έρευνα/);
});

test('a shared device with a withdrawal on it sends the student to the teacher', () => {
    const p = page({ consent: DECLINED, autoId: '' });
    p.paint();
    assert.equal(p.questions(), false);
    assert.match(p.text(), /speak to your teacher/);
});

test('a student who consented, and a paper student with no record, get the form', () => {
    for (const consent of [JSON.stringify({ dataCollection: true }), null]) {
        const p = page({ consent });
        p.paint();
        assert.equal(p.questions(), true);
        assert.equal(p.submit(), true);
    }
});
