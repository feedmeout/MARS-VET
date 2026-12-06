/**
 * Dialogue-system's per-option 'decision-made' NPC feedback listener
 * could never fire, and was presented (and pinned) as a live feature.
 *
 * The handler read `decision.feedbackByOptionId[option.id]` and promised "a
 * distinct NPC line so each answer produces its own reaction". But the
 * `decision` on every dispatched payload is decision-system's currentDecision,
 * which is always an entry of this.decisionPoints — either the built-in dp1-dp6
 * set (npcResponse only, no map) or the output of
 * normalizeScenarioDecisionPoints(), which READS feedbackByOptionId into each
 * option's npcResponse and returns a fresh { id, locationId, question,
 * reflection, options } that does not carry the map. scene-viewer.html (the
 * only page loading either module) passes currentScenario.decisionPoints into
 * init(), so the normalized shape is what every real event carries.
 *
 * Measured over the shipped catalogue: 35 authored decision points carry
 * feedbackByOptionId; 0 normalized decisions do. `if (!feedbackMap) return;`
 * was taken on every real event, and the 'decision_feedback' history entry
 * was never written. The only thing that ever reached the branch was the
 * hand-built payload in tests/unit/dialogue-listeners-bound-once.test.mjs.
 *
 * The per-answer reaction the comment promised does exist — decision-system's
 * showFeedback() renders option.npcResponse in the decision panel — so a
 * working listener would have shown the same text twice. The listener is
 * removed (its 28 lines had no reachable behaviour) and r42's inventory is
 * updated; the two guarded listeners that do fire are untouched.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 4).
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

const DLG = read('ar-app/js/dialogue-system.js');
const DEC = read('ar-app/js/decision-system.js');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** A dialogue element stub — only what the module actually touches. */
function el() {
    return {
        className: '', textContent: '', innerHTML: '', onclick: null,
        classList: { add() {}, remove() {} },
        appendChild() {},
        addEventListener() {},
        querySelectorAll: () => [],
    };
}

/** The real dialogue module in a realm that records every listener. */
function dialoguePage() {
    const nodes = {
        'dialogue-container': el(), 'dialogue-text': el(), 'dialogue-options': el(),
        'npc-avatar': el(), 'npc-name': el(), 'npc-role': el(),
    };
    const bags = { window: new Map(), document: new Map() };
    const record = (bag) => (type, fn) => {
        if (!bag.has(type)) bag.set(type, []);
        bag.get(type).push(fn);
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0,
        clearTimeout() {},
        Math, JSON, Date, Object, Array, String, Number, Boolean, RegExp,
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
        document: {
            getElementById: (id) => nodes[id] || null,
            createElement: () => el(),
            addEventListener: record(bags.document),
            dispatchEvent: () => true,
        },
        addEventListener: record(bags.window),
        dispatchEvent: () => true,
        module: undefined,
        ConditionSystem: { isAsymmetric: () => true },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(DLG, ctx);
    for (const fn of bags.document.get('DOMContentLoaded') || []) fn({});
    ctx.window.dialogueSystem.init();
    return {
        on: (where, type) => (bags[where].get(type) || []).length,
    };
}

/** The real decision-system in a realm with no DOM — only the normalizer is used. */
function decisionSystem() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Math, JSON, Date, Object, Array, String, Number, Boolean, RegExp,
        setTimeout: () => 0, clearTimeout() {},
        document: { getElementById: () => null, addEventListener() {} },
        addEventListener() {},
        module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/decision-text.js'), ctx, { filename: 'decision-text.js' });
    vm.runInContext(DEC, ctx, { filename: 'decision-system.js' });
    assert.ok(ctx.window.decisionSystem, 'decision-system must expose its instance');
    return ctx.window.decisionSystem;
}

// ── 1-2. the dead listener is gone ─────────────────────────────────────────

test('case 1: dialogue-system registers no decision-made listener', () => {
    const p = dialoguePage();
    assert.equal(p.on('window', 'decision-made'), 0,
        'a decision-made handler in the NPC module can never see feedbackByOptionId');
    // The two listeners that do fire are still wired, once.
    assert.equal(p.on('document', 'living-story-intervention'), 1);
    assert.equal(p.on('document', 'perspective-shared'), 1);
});

test('case 2: nothing in dialogue-system reads feedbackByOptionId', () => {
    assert.equal(/feedbackByOptionId/.test(code(DLG)), false,
        'only decision-system\'s normalizer reads the authored map');
    assert.equal(/addEventListener\('decision-made'/.test(code(DLG)), false);
});

// ── 3-4. the premise: the map never reaches a dispatched payload ───────────

test('case 3: the normalizer folds feedbackByOptionId into option.npcResponse and drops the map', () => {
    const ds = decisionSystem();
    const out = ds.normalizeScenarioDecisionPoints([{
        id: 'dp-x',
        question: { en: 'Which first?', el: 'Ποιο πρώτα;' },
        correctAnswer: 'a',
        options: [
            { id: 'a', text: { en: 'Check the coil', el: 'Έλεγξε το στοιχείο' } },
            { id: 'b', text: { en: 'Call the office', el: 'Πάρε το γραφείο' } },
        ],
        feedbackByOptionId: {
            a: { en: 'Good call.', el: 'Σωστά.' },
            b: { en: 'Not yet.', el: 'Όχι ακόμα.' },
        },
    }]);
    const dp = out['dp-x'];
    assert.ok(dp, 'the decision point must normalize');
    assert.equal('feedbackByOptionId' in dp, false,
        'the normalized decision — what decision-made carries — has no map');
    assert.deepEqual(dp.options.map((o) => o.npcResponse.en), ['Good call.', 'Not yet.'],
        'the per-option reaction lives on option.npcResponse');
});

test('case 4: the built-in fallback set carries no map either, and showFeedback renders npcResponse', () => {
    const ds = decisionSystem();
    for (const dp of Object.values(ds.decisionPoints)) {
        assert.equal('feedbackByOptionId' in dp, false, `${dp.id} carries feedbackByOptionId`);
    }
    const at = DEC.indexOf('showFeedback(option) {');
    assert.notEqual(at, -1, 'showFeedback moved');
    const fn = DEC.slice(at, DEC.indexOf('\n    }\n', at));
    assert.match(fn, /this\.getText\(option\.npcResponse\)/,
        'the decision panel is where each answer\'s reaction is shown');
});
