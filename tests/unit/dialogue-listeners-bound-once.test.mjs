/**
 * The NPC binds every global listener once, however often init() runs.
 *
 * On the AR page init() runs two or three times per load: from the module's own
 * DOMContentLoaded handler, from initSubsystems() at start-up, and again from
 * initSubsystems() when overlayCustomScenarios() resolves a teacher-authored
 * scenario (the A2/A3 paths). dialogue-system.js guards the tap-to-skip handler
 * with _skipTapWired, and the registrations under it (window 'marker-detected';
 * 'living-story-intervention' and 'perspective-shared' on document, inside
 * _setupLivingStoryListeners) sit behind a flag too, because nothing in the module
 * calls removeEventListener. Without that, every handler would run in duplicate
 * or triplicate: a team whose collaboration health falls below 20 gets a forced
 * intervention, and stacked handlers would each run showCollaborationFeedback,
 * which picks a RANDOM hint and restarts the typewriter, so the card would wipe
 * and retype with a different line; dialogueHistory would record two
 * 'collaboration_feedback' entries (and two 'perspective_acknowledged') for one
 * event.
 *
 * The pattern is the one collaboration-ui.js uses with _rashomonListenersBound
 * and living-story.js with _listenersInitialized. init() still re-reads its DOM
 * refs and still returns true on every call; an early return at the top of init()
 * would be the wrong shape.
 *
 * BEHAVIOURAL: the real module is loaded in a vm against a stub page that records
 * every addEventListener, and the events are dispatched for real. A 'decision-made'
 * listener is not inventoried here; see
 * tests/unit/dialogue-decision-feedback-dead.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const DLG = read('ar-app/js/dialogue-system.js');
const VIEWER = read('ar-app/scene-viewer.html');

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

/**
 * One page load: the real module in a realm whose window/document record
 * every listener registration and can fire the events back.
 */
function page() {
    const nodes = {
        'dialogue-container': el(), 'dialogue-text': el(), 'dialogue-options': el(),
        'npc-avatar': el(), 'npc-name': el(), 'npc-role': el(),
    };
    const bags = { window: new Map(), document: new Map() };
    const record = (bag) => (type, fn) => {
        if (!bag.has(type)) bag.set(type, []);
        bag.get(type).push(fn);
    };
    const fire = (bag) => (type, detail) => {
        const e = { type, detail };
        for (const fn of (bag.get(type) || []).slice()) fn(e);
        return e;
    };

    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        // The typewriter's chain: starting it is what the duplicate handlers
        // do twice; nothing here needs it to finish.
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
        // Both guarded handlers are AR_ASYMMETRIC-only — the stub reports the arm that
        // receives them.
        ConditionSystem: { isAsymmetric: () => true },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(DLG, ctx);

    return {
        ds: ctx.window.dialogueSystem,
        nodes,
        on: (where, type) => (bags[where].get(type) || []).length,
        fireDoc: fire(bags.document),
        fireWin: fire(bags.window),
        /** The module's own DOMContentLoaded → init(), i.e. the first init. */
        domReady() { fire(bags.document)('DOMContentLoaded'); },
        history: (type) => ctx.window.dialogueSystem.dialogueHistory
            .filter((h) => h.type === type).length,
    };
}

// ── 1. the premise: the AR page inits the module more than once ─────────────

test('scene-viewer loads the module AND calls init() on top of its own', () => {
    assert.match(VIEWER, /<script src="js\/dialogue-system\.js"><\/script>/,
        'the AR page is the only loader of this module');
    assert.match(DLG, /addEventListener\('DOMContentLoaded'[\s\S]{0,80}dialogueSystem\.init\(\)/,
        'the module still inits itself on DOMContentLoaded');
    assert.match(VIEWER, /window\.dialogueSystem\.init\(\);/,
        'initSubsystems() inits it again');
    // boot() runs initSubsystems once, then again on each custom-scenario path.
    const calls = (VIEWER.match(/\n\s+initSubsystems\(\);/g) || []).length;
    assert.ok(calls >= 2, `initSubsystems() is re-run after the overlay, found ${calls}`);
    // And nothing anywhere unbinds, which is what makes a re-run additive.
    assert.equal(/removeEventListener/.test(DLG), false,
        'the module still never removes a listener — the guard is the only defence');
});

// ── 2-5. the finding ────────────────────────────────────────────────────────

test('a second init() does not stack a second copy of the global listeners', () => {
    const p = page();
    p.domReady();
    p.ds.init();              // initSubsystems()

    assert.equal(p.on('window', 'marker-detected'), 1, 'marker-detected');
    assert.equal(p.on('document', 'living-story-intervention'), 1, 'living-story-intervention');
    assert.equal(p.on('document', 'perspective-shared'), 1, 'perspective-shared');
});

test('one shared perspective is acknowledged once, not twice', () => {
    const p = page();
    p.domReady();
    p.ds.init();

    p.fireDoc('perspective-shared', { role: 'navigator', timeframe: { en: 'the cooler', el: '' } });
    assert.equal(p.history('perspective_acknowledged'), 1,
        'one share must leave one entry in dialogueHistory');
});

test('one intervention makes the NPC speak once', () => {
    const p = page();
    p.domReady();
    p.ds.init();

    // The visible harm: each call picks a random hint and restarts the
    // typewriter, so a second call wipes the line the first was typing.
    let shown = 0;
    const real = p.ds.showCollaborationFeedback.bind(p.ds);
    p.ds.showCollaborationFeedback = (health, mood) => { shown++; return real(health, mood); };

    const e = p.fireDoc('living-story-intervention', { health: 12, npcMood: { mood: 'worried' } });
    assert.equal(shown, 1, 'the forced NPC line must be rendered exactly once');
    assert.equal(p.history('collaboration_feedback'), 1, 'and recorded once');
    assert.equal(e.detail.delivered, true, 'the delivery acknowledgement still happens');
});

test('the third init() — a teacher-authored scenario — changes nothing', () => {
    const p = page();
    p.domReady();
    p.ds.init();              // boot()
    p.ds.init();              // after overlayCustomScenarios() replaced the scenario

    assert.equal(p.on('document', 'perspective-shared'), 1);
    assert.equal(p.on('document', 'living-story-intervention'), 1);

    p.fireDoc('perspective-shared', { role: 'critic' });
    assert.equal(p.history('perspective_acknowledged'), 1, 'one share, one NPC acknowledgment');
});

// ── 6-7. the guard must not cost anything ───────────────────────────────────

test('a single init() still wires everything and the events still work', () => {
    const p = page();
    p.domReady();

    assert.equal(p.on('window', 'marker-detected'), 1);
    assert.equal(p.on('document', 'living-story-intervention'), 1);
    assert.equal(p.on('document', 'perspective-shared'), 1);

    p.fireDoc('perspective-shared', { role: 'recorder' });
    assert.equal(p.history('perspective_acknowledged'), 1);
});

test('init() still re-reads its DOM refs and still reports success', () => {
    // The wrong fix is an early return at the top of init(): initSubsystems()
    // re-runs after the custom-scenario overlay and the refs/NPC header must
    // still be refreshed on that pass.
    const p = page();
    p.domReady();

    const text = el(), name = el();
    p.nodes['dialogue-text'] = text;
    p.nodes['npc-name'] = name;
    assert.equal(p.ds.init(), true, 'init() must keep returning true');
    assert.equal(p.ds.textElement, text, 'the second pass must re-resolve the DOM refs');
    assert.equal(name.textContent, p.ds.getText(p.ds.currentNPC.name),
        'updateNPCDisplay still runs on every init');
});
