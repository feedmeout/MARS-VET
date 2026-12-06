/**
 * The collaboration-reactive scene: the AR view follows the health score.
 *
 * The manuscript: "The collaboration-reactive scene module recomputes the
 * collaboration-health score every thirty seconds by weighting
 * information-sharing progress at 70% and time-on-task at 30%. Accordingly,
 * it adjusts the AR scene, as productive collaboration enriches the
 * environment with denser content whereas uneven collaboration returns
 * sparseness, a fog overlay, and concerned dialogue nudges."
 *
 * js/living-story.js computed the score, but getARModifications had been
 * deleted for want of a renderer, 'living-story-update' fired only on swings
 * of more than 10 points, and the nudges had a renderer only on the main app
 * page (collaboration-ui.js is not loaded in scene-viewer.html). Nothing in
 * the AR view reacted.
 *
 * Now living-story.js dispatches 'living-story-health' on every recompute,
 * and js/collab-scene.js (loaded by the scene viewer, armed with LivingStory)
 * maps the score to a fog layer, a density level for its own decorative
 * layers and a concerned nudge with a cooldown, and logs each scene-state
 * change as `collab_scene_state`. The tests run the real module over a small
 * fake DOM and the real LivingStory.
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
const CS_SRC = read('ar-app/js/collab-scene.js');
const LS_SRC = read('ar-app/js/living-story.js');
const SV = read('ar-app/scene-viewer.html');

/** Just enough DOM for the module: elements, attributes, children, events. */
function fakeDoc() {
    const listeners = {};
    function mk(tag) {
        return {
            tagName: String(tag).toUpperCase(), className: '', id: '', style: {}, attrs: {},
            children: [], parentNode: null, textContent: '', _l: {},
            setAttribute(k, v) { this.attrs[k] = String(v); },
            getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
            appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
            removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; },
            addEventListener(t, fn) { (this._l[t] = this._l[t] || []).push(fn); },
            click() { (this._l.click || []).forEach((fn) => fn({ stopPropagation() {} })); },
        };
    }
    const head = mk('head');
    return {
        head,
        createElement: mk,
        getElementById: (id) => head.children.find((c) => c.id === id) || null,
        addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener(t, fn) { listeners[t] = (listeners[t] || []).filter((f) => f !== fn); },
        dispatchEvent(e) { (listeners[e.type] || []).forEach((fn) => fn(e)); return true; },
        fire(type, detail) { const e = { type, detail }; this.dispatchEvent(e); return e; },
    };
}

/**
 * A realm with the module (and optionally the real LivingStory), a fake
 * clock and timers, and an LA that records.
 */
function realm({ living = 'stub', enabled = true, active = true, withLivingStory = false } = {}) {
    const doc = fakeDoc();
    const events = [];
    const timers = [];
    let clock = 1_000_000;
    const ctx = {
        document: doc,
        console: { log() {}, warn() {}, error() {} },
        CustomEvent: function (type, o) { this.type = type; this.detail = o && o.detail; },
        setInterval: () => 1, clearInterval() {},
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
        clearTimeout: () => {},
        Date: { now: () => clock },
        LA: { logEvent: (t, data) => events.push({ t, data }) },
        addEventListener() {},     // LivingStory binds a few window listeners
        Math, JSON, Object, Array, String, Number, isFinite,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    if (withLivingStory) {
        ctx.ConditionSystem = { isAsymmetric: () => enabled };
        vm.runInContext(LS_SRC, ctx);
    } else if (living === 'stub') {
        ctx.LivingStory = {
            isEnabled: () => enabled, isActive: () => active,
            getNPCMood: (s) => ({ mood: s < 20 ? 'worried' : (s < 50 ? 'concerned' : (s < 80 ? 'neutral' : 'encouraging')) }),
        };
    }
    vm.runInContext(CS_SRC, ctx);
    const wrapper = doc.createElement('div');
    const host = doc.createElement('div');
    return {
        ctx, doc, events, timers, wrapper, host,
        tick: (ms) => { clock += ms; },
        attach: (o = {}) => ctx.CollabScene.attach(Object.assign({
            doc, wrapperEl: wrapper, noticeHost: host, lang: 'en', reducedMotion: false,
            now: () => clock, setTimeout: ctx.setTimeout, clearTimeout: ctx.clearTimeout,
            context: () => ({ scenarioId: 'hvac-refrigeration-01', locationIndex: 1 }),
        }, o)),
    };
}
const norm = (x) => JSON.parse(JSON.stringify(x));

// ── the mapping ─────────────────────────────────────────────────────────────

test('the score maps to fog, density and a concerned flag', () => {
    const { ctx } = realm();
    const S = (n) => norm(ctx.CollabScene.sceneState(n));
    assert.deepEqual(S(100), { score: 100, fog: 0, density: 'rich', concerned: false });
    assert.deepEqual(S(75), { score: 75, fog: 0, density: 'rich', concerned: false });
    assert.deepEqual(S(74), { score: 74, fog: 0, density: 'normal', concerned: false });
    assert.deepEqual(S(60), { score: 60, fog: 0, density: 'normal', concerned: false }, 'no fog at 60');
    assert.equal(S(59).density, 'sparse');
    assert.equal(S(59).concerned, true);
    assert.ok(S(59).fog > 0 && S(59).fog < 0.05, 'the fog starts thin just below 60');
    assert.equal(S(30).fog, 0.25);
    assert.equal(S(0).fog, 0.5, 'the densest fog leaves the art readable');
    assert.equal(S(-5).fog, 0.5, 'clamped');
    assert.equal(ctx.CollabScene.sceneState(NaN), null);
    assert.equal(ctx.CollabScene.sceneState(undefined), null);
    let prev = -1;
    for (let s = 100; s >= 0; s--) {
        const f = S(s).fog;
        assert.ok(f >= prev, 'the fog only grows as the score falls (' + s + ')');
        prev = f;
    }
});

// ── the scene ───────────────────────────────────────────────────────────────

test('the layer sits inside the scene wrapper, under the hotspots and rings, and never takes a tap', () => {
    const r = realm();
    const c = r.attach();
    assert.equal(r.wrapper.children.length, 1);
    const layer = r.wrapper.children[0];
    assert.equal(layer, c.layer);
    assert.equal(layer.getAttribute('aria-hidden'), 'true');
    assert.deepEqual(layer.children.map((n) => n.className),
        ['cs-deco cs-deco-glow', 'cs-deco cs-deco-motes', 'cs-deco cs-deco-sheen', 'cs-fog']);
    const css = r.ctx.CollabScene.CSS;
    assert.match(css, /\.cs-layer\{position:absolute;inset:0;pointer-events:none;z-index:5;/,
        'under .scene-hotspot (z-index 10) and .arov-root (20), and pointer-events off');
    // The module only ever toggles its own layers: it never reaches for a
    // hotspot, a ring or anything the overlay engine draws.
    const code = CS_SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/querySelector|scene-hotspot|arov-/.test(code), 'no reach into the required hotspots or rings');
    assert.equal(r.attach(), c, 'attaching twice reuses the controller');
});

test('falling collaboration: fog over the art, sparse scene, logged once per change', () => {
    const r = realm();
    const c = r.attach();
    r.doc.fire('living-story-health', { health: 30 });
    const layer = c.layer;
    const fog = layer.children[3];
    assert.equal(fog.style.opacity, '0.25');
    assert.equal(layer.getAttribute('data-density'), 'sparse');
    assert.equal(r.wrapper.getAttribute('data-collab-density'), 'sparse');
    assert.equal(r.events.length, 1);
    assert.equal(r.events[0].t, 'collab_scene_state');
    assert.deepEqual(norm(r.events[0].data), {
        scenario_id: 'hvac-refrigeration-01', location_index: 1, health: 30,
        density: 'sparse', fog: 0.25, previous_density: null, previous_fog: null,
    });
    r.doc.fire('living-story-health', { health: 30 });
    assert.equal(r.events.length, 1, 'the same scene is not logged again');
    r.doc.fire('living-story-health', { health: 85 });
    assert.equal(fog.style.opacity, '0', 'productive collaboration clears the fog');
    assert.equal(layer.getAttribute('data-density'), 'rich');
    assert.equal(r.events.length, 2);
    assert.equal(r.events[1].data.previous_density, 'sparse');
    // The density decides which decorative layers show (CSS): rich all three,
    // normal the glow only, sparse none.
    const css = r.ctx.CollabScene.CSS;
    assert.match(css, /\.cs-layer\[data-density="rich"\] \.cs-deco-glow,\.cs-layer\[data-density="rich"\] \.cs-deco-motes,\.cs-layer\[data-density="rich"\] \.cs-deco-sheen,\.cs-layer\[data-density="normal"\] \.cs-deco-glow\{opacity:1\}/);
    assert.match(css, /\.cs-deco\{position:absolute;inset:0;opacity:0;/, 'hidden by default, so sparse shows none');
});

test('reduced motion keeps a static fog: no drift, no transition', () => {
    const r = realm();
    const c = r.attach({ reducedMotion: true });
    assert.match(c.layer.className, /\bcs-reduced\b/);
    r.doc.fire('living-story-health', { health: 10 });
    assert.equal(c.layer.children[3].style.opacity, String(r.ctx.CollabScene.sceneState(10).fog), 'the fog still shows');
    const css = r.ctx.CollabScene.CSS;
    assert.match(css, /\.cs-reduced \.cs-deco,\.cs-reduced \.cs-fog,\.cs-nudge\.cs-reduced\{animation:none!important;transition:none!important\}/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{\.cs-deco,\.cs-fog,\.cs-nudge\{animation:none!important;transition:none!important\}\}/);
});

// ── the nudge ───────────────────────────────────────────────────────────────

test('a nudge below 60 shows as a small concerned notice, acknowledged, with a cooldown', () => {
    const r = realm();
    const c = r.attach();
    const first = r.doc.fire('living-story-nudge',
        { nudge: { text: 'Remember, each person witnessed a different moment. Share what you saw!', type: 'suggestion' }, health: 40, delivered: false });
    assert.equal(first.detail.delivered, true, 'acknowledged, so LivingStory logs living_story_nudge');
    const n = c.notice();
    assert.ok(n && n.parentNode === r.host, 'shown in the AR view');
    assert.equal(n.getAttribute('role'), 'status', 'announced politely, never modal');
    assert.equal(n.children[0].textContent, 'Your guide looks concerned');
    assert.match(n.children[1].textContent, /each person witnessed a different moment/);
    assert.equal(n.children[2].getAttribute('aria-label'), 'Dismiss');

    r.tick(30 * 1000);
    const second = r.doc.fire('living-story-nudge', { nudge: { text: 'Keep collaborating!', type: 'suggestion' }, health: 40, delivered: false });
    assert.equal(second.detail.delivered, false, 'held back by the cooldown, and not claimed as shown');
    assert.equal(c.notice(), n);

    r.timers[r.timers.length - 1]();
    assert.equal(c.notice(), null, 'gone on its own after a few seconds');
    assert.equal(r.host.children.length, 0);

    r.tick(61 * 1000);
    const third = r.doc.fire('living-story-nudge', { nudge: { text: 'Keep collaborating!', type: 'suggestion' }, health: 10, delivered: false });
    assert.equal(third.detail.delivered, true, 'after the cooldown');
    assert.equal(c.notice().children[0].textContent, 'Your guide looks very worried');
    c.notice().children[2].click();
    assert.equal(c.notice(), null, 'dismissible');
});

test('the notice is bilingual and follows a language toggle', () => {
    const r = realm();
    const c = r.attach({ lang: 'el' });
    r.doc.fire('living-story-nudge', { nudge: { text: 'Μοιραστείτε τι είδατε!', type: 'suggestion' }, health: 40, delivered: false });
    assert.equal(c.notice().children[0].textContent, 'Ο οδηγός σου φαίνεται ανήσυχος');
    assert.equal(c.notice().children[2].getAttribute('aria-label'), 'Κλείσιμο');
    c.setLang('en');
    assert.equal(c.notice().children[0].textContent, 'Your guide looks concerned');
    for (const k of Object.keys(r.ctx.CollabScene.STRINGS)) {
        const s = r.ctx.CollabScene.STRINGS[k];
        assert.ok(s.en && s.el, k + ' has EN and EL');
    }
});

// ── only where LivingStory runs ─────────────────────────────────────────────

test('outside the asymmetric arm, or with no session, the scene does nothing', () => {
    for (const opts of [{ enabled: false }, { active: false }, { living: 'none' }]) {
        const r = realm(opts);
        const c = r.attach();
        r.doc.fire('living-story-health', { health: 5 });
        assert.equal(c.layer.getAttribute('data-density'), null, JSON.stringify(opts));
        assert.equal(c.layer.children[3].style.opacity, undefined);
        const e = r.doc.fire('living-story-nudge', { nudge: { text: 'x', type: 'concern' }, health: 5, delivered: false });
        assert.equal(e.detail.delivered, false);
        assert.equal(r.events.length, 0);
    }
});

// ── end to end with the real LivingStory ────────────────────────────────────

test('the real 30-second tick reaches the scene: fog, sparse, and a delivered nudge', () => {
    const r = realm({ withLivingStory: true });
    const LS = r.ctx.LivingStory;
    LS.init();
    LS.startSession('hvac-refrigeration-01');
    const c = r.attach();
    // On task (activity just now) but nothing shared: 0.7 * 0 + 0.3 * 100.
    LS._periodicUpdate();
    assert.equal(c.state().score, 30);
    assert.equal(c.state().density, 'sparse');
    assert.equal(c.layer.children[3].style.opacity, '0.25');
    assert.ok(c.notice(), 'the concerned nudge is in the AR view');
    const kinds = r.events.map((e) => e.t);
    assert.ok(kinds.includes('collab_scene_state'));
    assert.ok(kinds.includes('living_story_nudge'), 'LivingStory logged it because the scene showed it');
});

test('living-story.js dispatches the score on every recompute, not only on big swings', () => {
    const r = realm({ withLivingStory: true });
    const LS = r.ctx.LivingStory;
    LS.init();
    LS.startSession('hvac-refrigeration-01');
    const seen = [];
    r.doc.addEventListener('living-story-health', (e) => seen.push(e.detail.health));
    LS._periodicUpdate();
    LS._periodicUpdate();          // the same score: 'living-story-update' would stay silent
    assert.deepEqual(seen, [30, 30]);
    LS._healthBreakdown.infoSharingProgress = 50;
    LS._recalculateOverall();      // the immediate path a share takes
    assert.equal(seen.length, 3);
    assert.equal(seen[2], Math.round(50 * 0.7 + LS._healthBreakdown.timeOnTask * 0.3));
});

// ── the scene viewer's wiring ───────────────────────────────────────────────

test('the scene viewer loads the module and arms it with LivingStory, in the page language', () => {
    const ls = SV.indexOf('<script src="js/living-story.js"></script>');
    const cs = SV.indexOf('<script src="js/collab-scene.js"></script>');
    assert.ok(ls !== -1 && cs > ls, 'loaded after living-story.js');
    const at = SV.indexOf("if (window.LivingStory && currentCondition.indexOf('ASYM') !== -1) {");
    const block = SV.slice(at, SV.indexOf('\n            }\n', at));
    assert.ok(block.indexOf('window.LivingStory.setLanguage(currentLang)') < block.indexOf('window.LivingStory.init()'),
        'the nudges come in the page language');
    assert.match(block, /collabScene = window\.CollabScene\.attach\(\{/);
    assert.match(block, /wrapperEl: wrapperEl,/);
    const toggle = SV.slice(SV.indexOf('window.toggleLanguage = function'), SV.indexOf('window.toggleLanguage = function') + 6000);
    assert.match(toggle, /window\.LivingStory\.setLanguage\(currentLang\)/);
    assert.match(toggle, /if \(collabScene\) collabScene\.setLang\(currentLang\);/);
    assert.match(read('ar-app/sw.js'), /'\/js\/collab-scene\.js',/);
});
