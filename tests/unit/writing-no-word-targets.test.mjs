/**
 * No writing task states a length in words (MV-X-35).
 *
 * The owner's decision of 18 December 2026: no word target per genre. The
 * report has about five minutes (the Phase 3 the catalogue's header gives),
 * and the one length a student meets is the optional 80 words of the free
 * writing's quality line (app.js, `targetWords`). The four legacy HVAC week 5
 * and 6 stations carried 150 to 350 words in `lowScaffolding.instruction`, a
 * field no screen and no printed kit shows; an author reading it would take it
 * for the task's length. What has to hold, on the built catalogue in node:vm:
 *   1. no instruction, prompt or scaffolding instruction of any writing task
 *      names a number of words, in English or in Greek;
 *   2. the legacy instructions keep their sentences otherwise;
 *   3. the free writing's target stays the optional 80.
 *
 * Fails against the unmodified tree: 2 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadUmd } from './source.mjs';

const W = loadUmd(['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']);
const tasks = Object.values(W.SCENARIOS_DATA)
    .flatMap((sector) => sector.scenarios)
    .flatMap((sc) => sc.locations.map((loc) => ({ id: sc.id + '/' + loc.id, task: loc.writingTask })))
    .filter((x) => x.task);

/** Every instruction-like text a task carries, in both languages. */
function texts(task) {
    const out = [];
    const push = (v) => { if (v && typeof v === 'object') ['en', 'el'].forEach((l) => v[l] && out.push(v[l])); };
    push(task.instruction);
    push(task.prompt);
    for (const block of [task.lowScaffolding, task.highScaffolding,
        task.scaffolding && task.scaffolding.low, task.scaffolding && task.scaffolding.high]) {
        if (block) push(block.instruction);
    }
    return out;
}

const LENGTH = /\d+\s*(?:-|–|to)?\s*\d*\s*(?:words|λέξεις)/i;

test('1. no writing task names a number of words', () => {
    assert.ok(tasks.length >= 30, 'the catalogue loads: ' + tasks.length + ' tasks');
    const named = tasks.flatMap(({ id, task }) => texts(task).filter((t) => LENGTH.test(t)).map((t) => id + ': ' + t));
    assert.deepEqual(named, []);
});

test('2. the legacy instructions keep their sentences', () => {
    const legacy = tasks.filter(({ task }) => task.lowScaffolding && task.lowScaffolding.instruction);
    assert.equal(legacy.length, 4, 'hvac-refrigeration-05 and -06, both stations');
    const en = legacy.map(({ task }) => task.lowScaffolding.instruction.en);
    assert.deepEqual(en, [
        'Write a professional email justifying your decision. Address the technical reasoning, risk factors, and contingency plan.',
        'Write a factual, professional incident report entry. Document what has happened, why decisions were made, and what comes next. Use precise, objective language.',
        'Write a professional coordination email that acknowledges both teams\' concerns, summarizes the technical conflict, and proposes next steps. Maintain neutrality while driving toward resolution.',
        'Create a professional technical recommendation and meeting summary that presents the combined solution, demonstrates team alignment, documents the approval decision, and lists action items with owners and deadlines. Use clear, action-oriented language throughout.',
    ]);
    for (const { id, task } of legacy) {
        assert.match(task.lowScaffolding.instruction.el, /^(Γράψτε|Συντάξτε) [^()]+$/, id + ': the Greek, without the bracket');
    }
});

test('3. the free writing keeps its one optional target, 80 words', () => {
    const APP = appSource();
    assert.equal((APP.match(/const targetWords = \d+;/g) || []).join(), 'const targetWords = 80;');
});
