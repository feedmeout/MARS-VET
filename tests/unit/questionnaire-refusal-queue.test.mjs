/**
 * What a refusal on a teacher's device stops in the questionnaire's queue.
 *
 * The device holds the refusal of the student whose app code was left there.
 * Their waiting answers stay on it. Another student's go, under the code they
 * were given: a kiosk code (P_), or another final S###. A code that cannot be
 * told from theirs stays, because a refusal that was passed over cannot be put
 * right afterwards. The whole page is driven in tests/e2e/paper-classes.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { fn, repoSource } from './source.mjs';

const SRC = repoSource('ar-app/js/pages/research-questionnaire/questionnaire.js');
const FINAL = { 'S012-ab12': 'S012', 'S007-cd34': 'S007' };

/** flushQueue on a device with this code, record and queue; the codes that were sent, and the waves that were locked. */
async function flush({ code = 'S012', mark = 'teacherK', refused = true, codes }) {
    const store = { marsvet_questionnaire_queue: JSON.stringify(codes.map((studentId, i) => ({ id: 'q' + i, studentId, timepoint: 'T' + (i + 1) }))) };
    if (mark) store['marsvet-classes-owner-uid'] = mark;
    if (refused) store.marsvet_research_consent = JSON.stringify({ declined: true, dataCollection: false });
    const sent = [], locked = [];
    const ctx = vm.createContext({
        localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
        dbReady: true, QUEUE_KEY: 'marsvet_questionnaire_queue', STORED_ID: code, AUTO_ID: mark ? '' : code,
        window: { PseudonymisedIds: { translate: (id) => FINAL[id] || (/^(S\d{3}|P_\w+)$/.test(id) ? id : null) } },
        saveDoc: async (d) => { sent.push(d.studentId); }, markDone: (w) => locked.push(w), formUntouched: () => false, renderForm() {},
    });
    vm.runInContext(fn(SRC, 'consentWithdrawn') + fn(SRC, 'flushQueue'), ctx);
    await ctx.flushQueue();
    return { sent, locked, left: JSON.parse(store.marsvet_questionnaire_queue).map((d) => d.studentId) };
}

test('on the teacher\'s device a refusal stops the answers of its own student alone', async () => {
    const r = await flush({ codes: ['S012', 'S012-ab12', 'S007', 'S007-cd34', 'P_0a1b2c3d'] });
    assert.deepEqual(r.left, ['S012', 'S012-ab12']);
    assert.deepEqual(r.sent, ['S007', 'S007-cd34', 'P_0a1b2c3d']);
});

test('what cannot be told from theirs stays: an unknown provisional code, or no code on the device', async () => {
    assert.deepEqual((await flush({ codes: ['S020-zz99'] })).left, ['S020-zz99']);
    assert.deepEqual((await flush({ code: 'S012-xx00', codes: ['S007', 'S012-xx00'] })).left, ['S007', 'S012-xx00']);
    assert.deepEqual((await flush({ code: '', codes: ['S007', 'P_0a1b2c3d'] })).left, ['S007']);
});

test('with no refusal the waiting answers go, and lock the wave of the student whose code is there', async () => {
    const r = await flush({ refused: false, codes: ['S012-ab12', 'S007'] });
    assert.deepEqual(r.left, []);
    assert.deepEqual(r.locked, ['T1']);
});

test('on the student\'s own phone a refusal stops the whole queue, as before', async () => {
    assert.deepEqual((await flush({ mark: '', codes: ['S012', 'S007', 'P_0a1b2c3d'] })).sent, []);
});
