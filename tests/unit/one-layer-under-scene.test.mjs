/**
 * One thing at a time under the AR scene, and nothing over it.
 *
 * The owner's test of 8 Dec 2026, on two phone screenshots of the AR view:
 *
 *   Image 1: the guide's folded line (Sofia Alexiou's face, "Your role")
 *   sat above the open line of the same character, so her face showed
 *   twice. "Perhaps the box should also be taking the whole bottom space,
 *   and when closing it you re-appear the drop down."
 *
 *   Image 3: the guide's line, opened, lay over the Characters panel. "We
 *   still have the problem with the multilayering overload. I was
 *   explicit, I do not like it."
 *
 * So the space between the scene and the bar shows one thing at a time:
 *
 *  - Station Info, Characters or a character's line has the whole space.
 *    The guide's slot, a camera notice and a collaboration nudge step aside
 *    with the findings (.has-layer) and come back when it closes.
 *  - The guide's line opens in the page's flow and pushes the findings
 *    down; it opened over them, so nothing below it moved (3 Dec design).
 *    The panel fits itself again when the line opens or folds.
 *  - More's menu sits over an empty space: what is under the scene hides in
 *    place (.has-menu), unmoved, and comes back when the menu closes.
 *  - Nothing sits over the scene. The overlay's collaboration note ("Share
 *    what you found with your team to find the cause.") is not built where
 *    the host has its own findings panel; the panel's all-done line says
 *    it. The concerned nudge of the collaboration-reactive scene goes under
 *    the guide's slot, in the flow, and waits while a panel or the menu has
 *    the space: it is not delivered then, so LivingStory logs none that a
 *    student could not see.
 *
 * Research record: seam ONE-LAYER (the AR arms), dated by reading "cut4".
 *
 * Fails against the unmodified tree: cases 1 to 8 (8 of 8).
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

const SV = read('ar-app/scene-viewer.html');
const DS = read('ar-app/js/dialogue-system.js');
const OV = read('ar-app/js/ar-overlay.js');
const CS = read('ar-app/js/collab-scene.js');
const CSV = SV;   // the patterns below are exact enough to match the raw page

// ── the space under the scene ───────────────────────────────────────────────

test('1. an open panel has the whole space: the guide\'s slot, a notice and a nudge step aside', () => {
    assert.match(CSV, /#inspection-findings\.has-layer > \.fd-main,\s*#inspection-findings\.has-layer > \.fd-report \{ display: none; \}/);
    assert.match(CSV, /#inspection-findings\.has-layer > \.cam-guide-dock,\s*#inspection-findings\.has-layer > \.cam-notice,\s*#inspection-findings\.has-layer > \.cs-nudge \{ display: none; \}/,
        'the guide\'s face stayed above the open line of the same character');
});

test('2. the guide\'s line opens in the page\'s flow, not over the findings', () => {
    const dock = (CSV.match(/\.cam-guide-dock \{[^}]*\}/) || [''])[0];
    assert.match(dock, /min-height: 44px/);
    assert.doesNotMatch(dock, /(^|[\s{;])height: 44px/, 'a fixed slot the open line overflowed');
    assert.doesNotMatch(dock, /z-index/);
    const bubble = (DS.match(/'\.gd-bubble\.gd-dock\{[^']*'/) || [''])[0];
    assert.match(bubble, /position:relative/);
    assert.match(bubble, /z-index:auto/);
    assert.match(bubble, /box-shadow:none/);
});

test('3. the panel fits itself again when the guide\'s line opens or folds', () => {
    assert.match(CSV, /new MutationObserver\(refit\)\.observe\(dock, \{ childList: true, subtree: true, attributes: true, attributeFilter: \['class'\] \}\)/);
});

test('4. More\'s menu sits over an empty space', () => {
    assert.match(CSV, /#inspection-findings\.has-menu > \* \{ visibility: hidden; \}/);
    const fn = CSV.slice(CSV.indexOf('function setMoreMenu(open) {'));
    const body = fn.slice(0, fn.indexOf('window.toggleMoreMenu'));
    assert.match(body, /band\.classList\.add\('has-menu'\)/);
    assert.match(body, /band\.classList\.remove\('has-menu'\)/);
});

// ── nothing over the scene ──────────────────────────────────────────────────

test('5. the overlay\'s collaboration note is not drawn over the scene; the panel says it', () => {
    assert.match(OV, /if \(!S\.hasRoot && !S\.suppressCallout\) \{\s*var cb = el\('div', 'arov-collab'\);/);
    assert.match(CSV, /suppressCallout: true/, 'the AR view has its own findings panel');
    assert.match(CSV, /var share = !!\(ov && ov\.active && ov\.faults && ov\.faults\.length && !ov\.hasRoot\);/);
    assert.match(CSV, /els\.emptyText\.textContent = t\('findAllDone'\) \+ \(share \? ' ' \+ t\('findShare'\) : ''\);/);
    // The same words in both languages as the note had.
    assert.match(SV, /findShare: 'Share what you found with your team to find the cause\.'/);
    assert.match(SV, /findShare: 'Μοιράσου με την ομάδα όσα βρήκες, για να βρεθεί η αιτία\.'/);
    assert.match(OV, /en: 'Share what you found with your team to find the cause\.'/);
});

// ── the collaboration nudge ─────────────────────────────────────────────────

function fakeDoc() {
    const listeners = {};
    function mk(tag) {
        const n = {
            tagName: String(tag).toUpperCase(), className: '', style: {}, attrs: {}, children: [], parentNode: null, textContent: '', _l: {},
            setAttribute(k, v) { this.attrs[k] = String(v); },
            getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
            appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
            insertBefore(c, ref) {
                c.parentNode = this;
                const i = ref ? this.children.indexOf(ref) : -1;
                if (i === -1) this.children.push(c); else this.children.splice(i, 0, c);
                return c;
            },
            removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; },
            addEventListener(t, fn) { (this._l[t] = this._l[t] || []).push(fn); },
            get nextSibling() { const p = this.parentNode; if (!p) return null; const i = p.children.indexOf(this); return p.children[i + 1] || null; },
        };
        return n;
    }
    const head = mk('head');
    return {
        head, createElement: mk,
        getElementById: () => null,
        addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener(t, fn) { listeners[t] = (listeners[t] || []).filter((f) => f !== fn); },
        fire(type, detail) { (listeners[type] || []).forEach((fn) => fn({ type, detail })); },
    };
}

function realm() {
    const doc = fakeDoc();
    const ctx = {
        document: doc, console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 1, clearTimeout() {}, Date, Math, JSON, Object, Array, String, Number, isFinite,
        LivingStory: { isEnabled: () => true, isActive: () => true, getNPCMood: () => ({ mood: 'concerned' }) },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(CS, ctx);
    // The findings panel: the guide's slot, then the findings.
    const panel = doc.createElement('section');
    const dock = panel.appendChild(doc.createElement('div'));
    const main = panel.appendChild(doc.createElement('div'));
    return { ctx, doc, panel, dock, main, wrapper: doc.createElement('div') };
}

test('6. the nudge goes right under the guide\'s slot, in the flow', () => {
    const r = realm();
    const c = r.ctx.CollabScene.attach({ doc: r.doc, wrapperEl: r.wrapper, noticeHost: r.panel, noticeAfter: r.dock, lang: 'en', reducedMotion: true, quiet: () => false });
    const detail = { nudge: { text: 'Keep sharing.', type: 'concern' }, health: 40, delivered: false };
    assert.equal(c.onNudge(detail), true);
    assert.equal(detail.delivered, true);
    assert.equal(r.panel.children.indexOf(c.notice()), 1, 'after the guide\'s slot, before the findings');
    assert.match(c.notice().className, /\bcs-inline\b/);
    assert.match(CS, /'\.cs-nudge\.cs-inline\{position:relative;top:auto;left:auto;z-index:auto;[^']*box-shadow:none/);
});

test('7. and waits while a panel or the menu has the space: not delivered, not logged', () => {
    const r = realm();
    let quiet = true;
    const c = r.ctx.CollabScene.attach({ doc: r.doc, wrapperEl: r.wrapper, noticeHost: r.panel, noticeAfter: r.dock, lang: 'en', reducedMotion: true, quiet: () => quiet });
    const held = { nudge: { text: 'Keep sharing.', type: 'concern' }, health: 40, delivered: false };
    assert.equal(c.onNudge(held), false);
    assert.equal(held.delivered, false, 'LivingStory logs a nudge only when it is delivered');
    assert.equal(c.notice(), null);
    quiet = false;
    const next = { nudge: { text: 'Keep sharing.', type: 'concern' }, health: 40, delivered: false };
    assert.equal(c.onNudge(next), true, 'no cooldown was spent on the one held back');
});

test('8. the AR view hands the nudge the panel, the guide\'s slot and the quiet test', () => {
    const at = CSV.indexOf('window.CollabScene.attach({');
    const call = CSV.slice(at, CSV.indexOf('});', at));
    assert.match(call, /noticeHost: document\.getElementById\('inspection-findings'\)/);
    assert.match(call, /noticeAfter: document\.getElementById\('cam-guide-dock'\)/);
    assert.match(call, /band\.classList\.contains\('has-layer'\) \|\| band\.classList\.contains\('has-menu'\)/);
});
