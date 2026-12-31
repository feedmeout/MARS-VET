// Fails against the unmodified tree: 2 of 2.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fn } from './source.mjs';

const src = readFileSync(new URL('../../ar-app/js/pages/research-questionnaire/questionnaire.js', import.meta.url), 'utf8');
const init = src.slice(src.indexOf('let teacherWave = null;'));

function open(owner, wave, autoId, search = '') {
    const timepoint = { value: 'T1', setAttribute() {}, addEventListener() {} };
    let draft = JSON.stringify({ owner, wave, a: { item: 3 } }), offer;
    const answerStash = {};
    const context = {
        AUTO_ID: autoId, answerStash, DRAFT_KEY: 'draft', location: { search }, URLSearchParams,
        document: { getElementById: id => id === 'timepoint' ? timepoint : { style: {}, addEventListener() {} } },
        sessionStorage: { getItem: () => draft, removeItem: () => { draft = null; } },
        offerDraft: adopt => { offer = adopt; }, renderForm() {}, applyLang() {}, flushQueue() {},
    };
    vm.runInNewContext(['draftOwner', 'currentWave', 'keptDrafts', 'keepDraft', 'clearDraft'].map(n => fn(src, n)).join('\n') + '\n' + init, context);
    return { draft, offer, answerStash, wave: timepoint.value };
}

test('a signed-in student sees only their own draft, a kiosk still offers a draft', () => {
    for (const owner of ['id:S001', 'free:a|b', '', undefined]) {
        const r = open(owner, 'T1', 'S002');
        assert.equal(r.draft, null);
        assert.equal(r.offer, undefined);
        assert.deepEqual(r.answerStash, {});
    }
    assert.equal(open('id:S002', 'T1', 'S002').answerStash.item, 3);
    const kiosk = open('', 'T1', '');
    kiosk.offer();
    assert.equal(kiosk.answerStash.item, 3);
});

test('MV-C-17: accepting a kiosk offer after a wave change dismisses it without adopting', () => {
    const fields = { timepoint: { value: 'T1' } };
    const context = {
        lang: 'en', document: { getElementById: id => fields[id] ||= { style: {} } },
        renderForm() {}, saveDraft() {},
    };
    vm.runInNewContext(['currentWave', 'offerDraft', 'hideDraftOffer'].map(n => fn(src, n)).join('\n'), context);
    let adopted = false;
    context.offerDraft(() => { adopted = true; });
    fields.timepoint.value = 'T2';
    fields['draft-resume-yes'].onclick();
    assert.equal(adopted, false);
    assert.equal(fields['draft-resume'].style.display, 'none');
});

test('only the selected wave can be restored or offered, including the default wave', () => {
    for (const r of [open('id:S002', 'T1', 'S002', '?t=2'), open('id:S002', 'T2', 'S002'), open('', 'T1', '', '?t=3')]) {
        assert.deepEqual(r.answerStash, {});
        assert.equal(r.offer, undefined);
        assert.equal(r.draft, null);
    }
    assert.equal(open('id:S002', 'T2', 'S002').wave, 'T1');
    assert.equal(open('id:S002', 'T2', 'S002', '?t=2').answerStash.item, 3);
});
