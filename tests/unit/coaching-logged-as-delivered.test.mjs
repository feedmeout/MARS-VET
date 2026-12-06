/**
 * The Living Story coaching log claimed both channels on both pages,
 * while each student page can render only one of them.
 *
 * The engine has two outputs. A NUDGE is a toast; an INTERVENTION force-shows
 * concerned NPC dialogue. Each is dispatched as a DOM event with exactly one
 * listener in the whole tree:
 *
 *   living-story-nudge         → js/collaboration-ui.js
 *   living-story-intervention  → js/dialogue-system.js
 *
 * and each student surface loads exactly one of those two modules:
 *
 *                       collaboration-ui.js   dialogue-system.js
 *   index.html                 yes                   no
 *   scene-viewer.html          no                    yes
 *
 * Both LA.logEvent calls sat next to their dispatch with no check, so the
 * shell wrote living_story_intervention rows for NPC interruptions that had no
 * NPC to deliver them, and the AR page wrote living_story_nudge rows for
 * toasts it has no code to show. _interventionHistory — which is exported —
 * counted the phantoms too.
 *
 * That is not a rare corner. LivingStory runs on every AR_ASYMMETRIC station
 * visit, health is 0.70 * perspectives-shared + 0.30 * time-on-task, and the
 * share button exists only on index.html — so a team reading its private
 * briefing sits at 0% shared, and going idle drops health under both
 * thresholds within ninety seconds.
 *
 * The fix is an acknowledgement: the dispatch carries `delivered: false`, the
 * renderer sets it true once it has shown the thing, and the engine records
 * only what came back acknowledged. dispatchEvent is synchronous, so the flag
 * is settled by the time it returns.
 *
 * DELIBERATELY NOT CHANGED, and recorded as an open decision instead: each surface
 * still receives only one of the two channels. Loading both renderers on both
 * pages would alter the AR_ASYMMETRIC arm's treatment dosage mid-study, which
 * is a study-design decision, not a bug fix. The COOLDOWNS also still stamp at the
 * attempt, exactly as the fix left them — pacing must not depend on which page is
 * on screen.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SRC = read('ar-app/js/living-story.js');
const INDEX = read('ar-app/index.html');
const SCENE = read('ar-app/scene-viewer.html');
const COLLAB = read('ar-app/js/collaboration-ui.js');
const DIALOGUE = read('ar-app/js/dialogue-system.js');

/** Does the page load the module? Script TAG, not a mention in a comment. */
const loads = (html, file) =>
    new RegExp('<script src="[^"]*' + file.replace('.', '\\.') + '"').test(html);

// ── the premise ──────────────────────────────────────────────────────────────

test('each coaching event still has exactly one renderer in the tree', () => {
    // The whole finding rests on the single renderer. If a second listener ever
    // appears, the page/renderer table below stops being the full story.
    for (const [evt, owner] of [['living-story-nudge', 'ar-app/js/collaboration-ui.js'],
                                ['living-story-intervention', 'ar-app/js/dialogue-system.js']]) {
        const found = [];
        for (const rel of ['ar-app/js/collaboration-ui.js', 'ar-app/js/dialogue-system.js',
                           'ar-app/app.js', 'ar-app/js/living-story.js',
                           'ar-app/js/rashomon-narrative.js']) {
            if (new RegExp("addEventListener\\('" + evt + "'").test(read(rel))) found.push(rel);
        }
        assert.deepEqual(found, [owner], evt + ' listeners');
    }
});

test('and each student page loads exactly one of the two renderers', () => {
    assert.equal(loads(INDEX, 'collaboration-ui.js'), true, 'the shell shows nudges');
    assert.equal(loads(INDEX, 'dialogue-system.js'), false, 'the shell has no NPC dialogue');
    assert.equal(loads(SCENE, 'dialogue-system.js'), true, 'the AR page shows NPC dialogue');
    assert.equal(loads(SCENE, 'collaboration-ui.js'), false, 'the AR page has no nudge toast');
    // Both run the engine, which is what makes the mismatch reachable.
    assert.equal(loads(INDEX, 'living-story.js'), true);
    assert.equal(loads(SCENE, 'living-story.js'), true);
});

// ── the engine, with and without a renderer ─────────────────────────────────

/**
 * @param {boolean} renders whether the page loads the module for the event —
 *        the one thing that differs between the two student surfaces.
 */
function engine(renders) {
    let now = 1_700_000_000_000;
    const intervals = new Map();
    let nextId = 1;
    const logged = [];
    const dispatched = [];

    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setInterval: (fn, ms) => { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
        clearInterval: (id) => { intervals.delete(id); },
        setTimeout: () => 0,
        clearTimeout: () => {},
        Date: Object.assign(function () { return new Date(now); }, { now: () => now }),
        Math, JSON, Array, Object, String, Number, Set, Map, Promise, isFinite,
        CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
        document: {
            addEventListener() {},
            dispatchEvent: (e) => {
                // Stand-in for the renderer the page loads: it shows the
                // thing, then acknowledges — the same two lines
                // collaboration-ui.js and dialogue-system.js now carry.
                if (renders && e.detail
                    && (e.type === 'living-story-nudge' || e.type === 'living-story-intervention')) {
                    e.detail.delivered = true;
                }
                dispatched.push(e.type);
                return true;
            },
        },
        addEventListener() {},
        dispatchEvent: () => true,
        module: undefined,
        ConditionSystem: { isAsymmetric: () => true },
        LA: { logEvent: (type) => logged.push(type) },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);

    const h = {
        LS: ctx.window.LivingStory,
        logged,
        dispatched,
        advance: (ms) => { now += ms; },
        tick(times = 1) {
            for (let i = 0; i < times; i++) {
                now += 30_000;
                [...intervals.values()].forEach((t) => t.fn());
            }
        },
        count: (t) => logged.filter((x) => x === t).length,
        sent: (t) => dispatched.filter((x) => x === t).length,
    };
    h.LS.init();
    h.LS.startSession('hvac-refrigeration-01');
    // Share nothing and go idle — the private-briefing state, and the only
    // honest way down: calculateHealth recomputes both signals every call.
    h.advance(10 * 60 * 1000);
    assert.ok(h.LS.calculateHealth().overall < 20, 'setup: health must be under both thresholds');
    return h;
}

test('a page that renders the coaching logs it', () => {
    const h = engine(true);
    h.tick(1);
    assert.equal(h.count('living_story_nudge'), 1, 'the nudge it showed');
    assert.equal(h.count('living_story_intervention'), 1, 'the interruption it made');
    assert.equal(h.LS.exportData().interventionHistory.length, 1);
});

test('a page that cannot render it logs nothing', () => {
    const h = engine(false);
    h.tick(1);
    assert.equal(h.sent('living-story-nudge'), 1, 'the engine still tries');
    assert.equal(h.sent('living-story-intervention'), 1);
    assert.equal(h.count('living_story_nudge'), 0, 'a toast nobody could see');
    assert.equal(h.count('living_story_intervention'), 0, 'an interruption that never happened');
    assert.equal(h.LS.exportData().interventionHistory.length, 0,
        'and the exported history must not count phantoms either');
});

test('over a real station visit the phantom rows do not accumulate', () => {
    // Twenty minutes parked below both thresholds: four intervention cooldown
    // windows, and a nudge every time generateNudge changes its text.
    const yes = engine(true), no = engine(false);
    yes.tick(40);
    no.tick(40);
    assert.ok(yes.count('living_story_intervention') >= 3,
        'setup: the rendering page must produce several, got '
        + yes.count('living_story_intervention'));
    assert.equal(no.count('living_story_intervention'), 0);
    assert.equal(no.count('living_story_nudge'), 0);
});

test('pacing is unchanged — the cooldowns still stamp at the attempt', () => {
    // The alternative fix, stamping the cooldown on delivery, would have made
    // a non-rendering page dispatch every 30s and undone an earlier fix's pacing. Both
    // pages must attempt at the same rate; only the RECORD differs.
    const yes = engine(true), no = engine(false);
    yes.tick(40);
    no.tick(40);
    assert.equal(no.sent('living-story-intervention'), yes.sent('living-story-intervention'),
        'the intervention cooldown must not depend on which page is on screen');
    assert.equal(no.sent('living-story-nudge'), yes.sent('living-story-nudge'),
        'nor the nudge cooldown');
});

// ── the two renderers hold up their end ─────────────────────────────────────

test('the nudge renderer acknowledges only after it has shown one', () => {
    const at = COLLAB.indexOf("addEventListener('living-story-nudge'");
    assert.notEqual(at, -1);
    const body = COLLAB.slice(at, COLLAB.indexOf('});', COLLAB.indexOf('showNudge', at)));
    assert.ok(body.indexOf('this.showNudge(') < body.indexOf('delivered = true'),
        'the acknowledgement has to come after the toast, not before the guards');
    // The arm guard returns before either — an arm that gets no nudges must
    // not have them logged.
    assert.ok(body.indexOf('isAsymmetric()') < body.indexOf('this.showNudge('));
});

test('and the intervention renderer likewise', () => {
    const at = DIALOGUE.indexOf("addEventListener('living-story-intervention'");
    assert.notEqual(at, -1);
    const body = DIALOGUE.slice(at, DIALOGUE.indexOf('\n        });', at));
    assert.ok(body.indexOf('this.showCollaborationFeedback(') < body.indexOf('delivered = true'),
        'the acknowledgement has to come after the NPC has spoken');
    assert.ok(body.indexOf('isAsymmetric()') < body.indexOf('this.showCollaborationFeedback('));
});

test('the engine reads the flag back, it does not assume it', () => {
    // Guards the synchronous-dispatch assumption the fix rests on: the check
    // must be on the object that was handed to dispatchEvent.
    for (const evt of ['living-story-nudge', 'living-story-intervention']) {
        const at = SRC.indexOf("new CustomEvent('" + evt + "'");
        assert.notEqual(at, -1, evt + ' is no longer dispatched');
        const after = SRC.slice(at, at + 400);
        assert.match(after, /if \(detail\.delivered\)/,
            evt + ': the record must be behind the acknowledgement');
    }
});
