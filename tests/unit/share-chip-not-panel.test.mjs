/**
 * A share on the scene viewer is a chip, not the dialogue panel (R17).
 *
 * What was wrong (user test of 3 Dec 2026, p6 phone and desktop, R17): every
 * share opened the dialogue panel over the scene, "Good, the Navigator has
 * shared their perspective.", four times in one visit and once for the
 * student's own share (it came back from the team's record on entry). One
 * swallowed a tap on ring 3, one sat behind the Decision dialog, and the
 * guide's tip covered rings 1-2.
 *
 * Now: dialogue-system.js's 'perspective-shared' listener hands the share to
 * the page's guide context (onShare) and opens no panel when the page takes
 * it. scene-viewer.html shows a teammate's share as a chip over the findings
 * panel's header (no taps, under every dialog) and nothing for the student's
 * own role; the guide's lines dock at the top of the findings panel in the
 * screen view too, never over the picture.
 *
 * Run via:  cd tests && node --test unit/share-chip-not-panel.test.mjs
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
const SV = read('ar-app/scene-viewer.html');

// ── the listener: the page's onShare takes the share, no panel ─────────────

function node() {
    const cls = new Set();
    return {
        className: '', textContent: '', innerHTML: '', onclick: null,
        classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) },
        appendChild() {}, addEventListener() {}, setAttribute() {},
        querySelectorAll: () => [],
        _cls: cls,
    };
}

function dialoguePage() {
    const nodes = {
        'dialogue-container': node(), 'dialogue-text': node(), 'dialogue-options': node(),
        'npc-avatar': node(), 'npc-name': node(), 'npc-role': node(),
    };
    const docListeners = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout() {},
        Math, JSON, Date, Object, Array, String, Number, Boolean, RegExp,
        CustomEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i); } },
        document: {
            getElementById: (id) => nodes[id] || null,
            createElement: () => node(),
            addEventListener: (t, fn) => { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
            dispatchEvent: () => true,
        },
        addEventListener() {}, dispatchEvent: () => true,
        module: undefined,
        ConditionSystem: { isAsymmetric: () => true },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(DLG, ctx);
    const ds = ctx.window.dialogueSystem;
    for (const fn of docListeners.get('DOMContentLoaded') || []) fn({});
    return {
        ds,
        share: (detail) => { for (const fn of docListeners.get('perspective-shared') || []) fn({ detail }); },
        panelOpen: () => nodes['dialogue-container']._cls.has('active'),
    };
}

test('a page that takes the share (onShare returns true) gets no dialogue panel', () => {
    const p = dialoguePage();
    const seen = [];
    p.ds.setGuideContext({ scenarioId: 'hvac-refrigeration-01', locationId: 'walk_in_cooler', onShare: (d) => { seen.push(d.role); return true; } });
    p.share({ role: 'narrator', remote: true });
    assert.deepEqual(seen, ['narrator'], 'the page got the share');
    assert.equal(p.panelOpen(), false, 'no panel over the scene');
});

test('without onShare, or when it declines or throws, the panel speaks as before', () => {
    const p = dialoguePage();
    p.share({ role: 'critic' });
    assert.equal(p.panelOpen(), true, 'no guide context: the panel');

    const q = dialoguePage();
    q.ds.setGuideContext({ scenarioId: 'hvac-refrigeration-01', locationId: 'walk_in_cooler', onShare: () => false });
    q.share({ role: 'critic' });
    assert.equal(q.panelOpen(), true, 'declined: the panel');

    const r = dialoguePage();
    r.ds.setGuideContext({ scenarioId: 'hvac-refrigeration-01', locationId: 'walk_in_cooler', onShare: () => { throw new Error('x'); } });
    r.share({ role: 'critic' });
    assert.equal(r.panelOpen(), true, 'a failing page never loses the share');
});

// ── the scene viewer's chip ─────────────────────────────────────────────────

function lift(src, start, end) {
    const a = src.indexOf(start);
    assert.ok(a !== -1, 'found ' + start);
    const b = src.indexOf(end, a);
    assert.ok(b !== -1, 'found ' + end);
    return src.slice(a, b + end.length);
}

function el(tag) {
    const cls = new Set();
    const n = {
        tagName: tag, id: '', children: [], attrs: {}, _text: '',
        get className() { return [...cls].join(' '); },
        set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((c) => cls.add(c)); },
        classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) },
        setAttribute(k, v) { n.attrs[k] = String(v); },
        getAttribute(k) { return n.attrs[k]; },
        appendChild(c) { n.children.push(c); return c; },
        get textContent() { return n._text + n.children.map((c) => c.textContent).join(''); },
        set textContent(v) { n._text = String(v); n.children = []; },
    };
    return n;
}

function chipPage(lang, completeness) {
    const panel = el('section');
    const timers = [];
    const byId = () => (id) => {
        if (id === 'inspection-findings') return panel;
        return panel.children.find((c) => c.id === id) || null;
    };
    const ctx = {
        currentLang: lang,
        window: { RashomonNarrative: { getStoryCompleteness: () => completeness } },
        document: { getElementById: byId(), createElement: (t) => el(t) },
        setTimeout: (fn) => { timers.push(fn); return timers.length; },
        clearTimeout() {},
        JSON, Object, Array, String, Math,
    };
    vm.createContext(ctx);
    vm.runInContext([
        lift(SV, 'var UI_STRINGS = {', '\n        };'),
        lift(SV, 'function t(key) {', '\n        }'),
        lift(SV, 'var shareChipTimer = null;', 'return true;\n        }'),
        'this.showShareChip = showShareChip;',
    ].join('\n'), ctx);
    return { show: (d, held) => ctx.showShareChip(d, held), panel, timers };
}

const ONE = { sharedRoles: ['narrator'], missingRoles: ['navigator', 'recorder', 'critic'] };

test('a teammate\'s share: a chip over the findings panel, naming the role and the count, that goes', () => {
    const p = chipPage('en', ONE);
    assert.equal(p.show({ role: 'narrator', remote: true }, ['navigator']), true, 'handled: no panel');
    const chip = p.panel.children.find((c) => c.id === 'sv-share-chip');
    assert.ok(chip, 'the chip is in the findings panel');
    assert.equal(chip.textContent, 'The Narrator shared their piece (1 of 4)');
    assert.equal(chip.getAttribute('role'), 'status');
    assert.equal(chip.getAttribute('aria-live'), 'polite');
    assert.ok(chip.classList.contains('show'));
    p.timers.at(-1)();
    assert.equal(chip.classList.contains('show'), false, 'gone after a few seconds');

    const g = chipPage('el', ONE);
    g.show({ role: 'narrator' }, ['navigator']);
    assert.equal(g.panel.children[0].textContent, 'Ο Αφηγητής μοιράστηκε το κομμάτι του (1 από 4)', 'one language at a time');
});

test('the student\'s own share shows nothing, a combined role included', () => {
    const p = chipPage('en', ONE);
    assert.equal(p.show({ role: 'navigator', remote: true }, ['navigator']), true, 'handled: no panel either');
    assert.equal(p.show({ role: 'narrator' }, ['navigator', 'narrator']), true);
    assert.equal(p.panel.children.length, 0, 'no chip for your own share');
});

test('the chip takes no taps, sits under every dialog, and the guide docks off the picture in both views', () => {
    const css = lift(SV, '.sv-share-chip {', '}');
    assert.match(css, /position: absolute;/);
    assert.match(css, /pointer-events: none;/, 'a tap goes through it');
    const z = Number(/z-index: (\d+);/.exec(css)[1]);
    assert.ok(z < 300, 'under the dialogue panel (300) and the Decision dialog (400)');
    assert.match(SV, /#inspection-findings \{ position: relative; \}/, 'placed in the findings panel');
    const arm = SV.slice(SV.indexOf('function armGuide(loc) {'), SV.indexOf('// ── NPC Dialogue ──'));
    assert.match(arm, /if \(dock\) return \{ el: dock, dock: true, open: !Findings\.busy\(\) \};/,
        'the dock in the screen view too, not only with the camera on');
    assert.match(arm, /onShare: function \(detail\) \{ return showShareChip\(detail, roles\); \}/);
    assert.match(SV, /\.cam-guide-dock \{ display: block;/, 'the slot shows in the screen view');
});
