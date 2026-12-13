/**
 * One thing at a time under the AR scene, and nothing over it.
 *
 * The space between the scene and the bar shows one thing at a time:
 *
 *  - Station Info, Characters or a character's line is a page under the header,
 *    as Decide is (owner's phone test, 11 December 2026): it covers the scene, the
 *    findings panel and the bar, so a character's face is never shown twice and
 *    the guide's line never lies over the Characters panel. The findings panel
 *    stays as it is under it (.has-layer only marks it, for the nudge) and comes
 *    back where it was.
 *  - The guide's line opens in the page's flow and pushes the findings down, so
 *    nothing below it is covered. The panel fits itself again when the line opens or
 *    folds.
 *  - The panel scrolls as one: the guide's slot, a notice, the findings and the report
 *    button move together, so nothing slides under the slot (on an iPhone the
 *    fill-the-gap card went up under the guide's open line). It scrolls in whole
 *    pieces, and a line the student opens stays in sight, whole. A tight panel drops
 *    the Finding Builder's heading and some spacing, so the fill-the-gap step fits
 *    under the guide's chip.
 *  - More's menu sits over an empty space: what is under the scene hides in place
 *    (.has-menu), unmoved, and comes back when the menu closes.
 *  - Nothing sits over the scene. The overlay's collaboration note ("Share what you
 *    found with your team to find the cause.") is not built where the host has its
 *    own findings panel; the panel's all-done line says it. The concerned nudge of
 *    the collaboration-reactive scene goes under the guide's slot, in the flow, and
 *    waits while a panel or the menu has the space: it is not delivered then, so
 *    LivingStory logs none that a student could not see.
 *
 * Research record: seam ONE-LAYER (the AR arms).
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

const SV = read('ar-app/scene-viewer.html');
const DS = read('ar-app/js/dialogue-system.js');
const OV = read('ar-app/js/ar-overlay.js');
const CS = read('ar-app/js/collab-scene.js');
const CSV = SV;   // the patterns below are exact enough to match the raw page

// ── the space under the scene ───────────────────────────────────────────────

test('1. an open panel is a page under the header: the scene, the findings and the bar are under it', () => {
    const page = (CSV.match(/\n        \.ar-info-panel, \.dialogue-container \{[^}]*\}/) || [''])[0];
    assert.match(page, /position: fixed; top: var\(--sv-head-bottom, 0px\); bottom: 0; left: 0; right: 0;/,
        'it opened in the findings panel\'s place, a box a third of the screen tall');
    assert.match(page, /z-index: 400;/, 'level with Decide');
    assert.match(page, /overflow-y: auto;/, 'it scrolls by itself');
    // The three sit with Decide, out of the findings panel, before Decide.
    const band = CSV.indexOf('<section id="inspection-findings"');
    const bandEnd = CSV.indexOf('</section>', band);
    for (const id of ['ar-info-panel', 'dialogue-container', 'agents-panel']) {
        const at = CSV.indexOf('<div id="' + id + '"');
        assert.ok(at > bandEnd && at < CSV.indexOf('<div id="decision-container"'), id + ' is a page beside Decide');
    }
    // Nothing in the findings panel steps aside: it is covered, and comes back where it was.
    assert.doesNotMatch(CSV, /#inspection-findings\.has-layer > [^{]*\{ display: none; \}/);
    assert.doesNotMatch(CSV, /#inspection-findings > \.ar-info-panel/);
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

test('3. the panel fits itself again when the guide\'s line opens or folds, or a notice comes or goes', () => {
    assert.match(CSV, /new MutationObserver\(onDock\)\.observe\(dock, \{ childList: true, subtree: true, attributes: true, attributeFilter: \['class'\] \}\)/);
    assert.match(CSV, /new MutationObserver\(refit\)\.observe\(els\.band, \{ childList: true \}\)/,
        'a camera notice, the nudge or the 3D hint pushed the findings down and nothing fitted the panel again');
});

// ── the panel scrolls as one ────────────────────────────────────────────────

const rule = (sel) => {
    const at = CSV.indexOf('\n        ' + sel + ' {');
    assert.ok(at > -1, sel + ' has its rule');
    return CSV.slice(at, CSV.indexOf('}', at) + 1);
};
const fn = (name) => {
    const at = CSV.indexOf('function ' + name + '(');
    assert.ok(at > -1, name + ' is there');
    const next = CSV.indexOf('\n            function ', at + 1);
    return CSV.slice(at, next > -1 ? next : at + 4000);
};

test('3a. the panel is the one scroll: its slot, notices, findings and report button move together', () => {
    const band = rule('#inspection-findings');
    assert.match(band, /overflow-y: auto;/);
    assert.match(band, /overscroll-behavior: contain;/);
    const main = rule('.fd-main');
    assert.doesNotMatch(main, /overflow/, 'the findings scrolled on their own, under the guide\'s slot');
    assert.match(main, /flex: 1 0 auto;/, 'the room the panel has left, and never less than the findings need');
    assert.match(rule('.cam-guide-dock'), /flex: none;/);
});

test('3b. a tight panel is measured on the whole panel, and gives the fill-the-gap step its room', () => {
    const fit = fn('fitPanel');
    assert.match(fit, /band\.classList\.remove\('fd-tight'\);\s*if \(band\.scrollHeight > band\.clientHeight \+ 1\) band\.classList\.add\('fd-tight'\);/);
    assert.doesNotMatch(fit, /fd-main/);
    // The heading goes from sight only: a screen reader still names the group by it.
    assert.match(CSV, /#inspection-findings\.fd-tight \.fd-build-h \{ position: absolute; width: 1px; height: 1px;[^}]*clip: rect\(0, 0, 0, 0\);/);
    assert.match(CSV, /els\.build\.setAttribute\('aria-labelledby', 'fd-build-h'\);/);
    assert.match(CSV, /#inspection-findings\.fd-tight \.fd-logged\.is-call \{ padding-top: 4px; padding-bottom: 4px; \}/);
    assert.match(CSV, /#inspection-findings\.fd-tight \.fd-report:not\(\.ready\) \{ display: none; \}/,
        'the empty foot under the findings took 11 px of a tight panel');
});

test('3c. the panel scrolls in whole pieces, only as far as the step needs, the first line kept', () => {
    const keep = fn('keepActionInView');
    assert.match(keep, /var band = els\.band;/);
    assert.doesNotMatch(keep, /closest\('\.fd-main'\)/, 'the findings no longer scroll on their own');
    // Where the top edge may rest: the panel's top, or under a whole piece.
    assert.match(keep, /var stops = \[0\];/);
    assert.match(keep, /band\.querySelectorAll\(':scope > :not\(\.fd-main\):not\(\.fd-report\):not\(\.fd-spare\), \.fd-body > \*, \.fd-report-notes, #fd-card > \*, #fd-build > \*'\)/);
    assert.match(keep, /getComputedStyle\(pieces\[i\]\)\.position !== 'absolute'\) stops\.push\(to\(pieces\[i\]\)\);/);
    // The least stop that shows the step, never past the first line.
    assert.match(keep, /var least = to\(target\) \+ 4 - view;/);
    assert.match(keep, /var most = from\(first\) - 2;/);
    assert.match(keep, /if \(s >= least && s <= most && \(at < 0 \|\| s < at\)\) at = s;/);
    assert.match(keep, /if \(at < 0\) at = Math\.max\(0, Math\.min\(least, most\)\);/);
    assert.match(keep, /band\.scrollTop = Math\.round\(at\);/);
    // Resting under the guide's slot can take more scroll than the findings
    // give: the room under them makes it up, so the slot goes out whole. On the
    // last clue the chip was cut to a sliver at the top, over the report button.
    assert.match(keep, /spare\(0\);/, 'the room is measured from none');
    assert.match(keep, /var max = band\.scrollHeight - band\.clientHeight;\s*if \(at > max\) spare\(Math\.ceil\(at - max\)\);\s*band\.scrollTop = Math\.round\(at\);/);
    assert.match(fn('fitPanel'), /spare\(0\);\s*band\.classList\.remove\('fd-tight'\);/, 'a panel is not tight for the room alone');
    assert.match(CSV, /<div class="fd-spare" id="fd-spare" aria-hidden="true"><\/div>/);
    assert.match(rule('.fd-spare'), /flex: none; height: 0;/);
    // The report button is a step to act on too, on the card and once every clue is logged.
    assert.match(keep, /if \(active == null\) \{\s*\/\/[^\n]*\n\s*if \(els\.report\.classList\.contains\('ready'\)\) target = els\.report;/);
    assert.match(keep, /\|\| \(els\.report\.classList\.contains\('ready'\) \? els\.report : null\);/);
    // The idle screen fits itself and keeps its report button in sight.
    assert.match(CSV, /fitPanel\(\);\s*keepActionInView\(\);\s*return;/);
    assert.match(fn('refit'), /fitPanel\(\);\s*keepActionInView\(\);/);
});

test('3d. a line the student opens stays in sight, whole, with the step under it', () => {
    const dock = fn('onDock');
    assert.match(dock, /var open = !!\(dock && dock\.querySelector\('\.gd-open'\)\);/);
    assert.match(dock, /var opened = open && !lineOpen;/);
    assert.match(dock, /if \(!opened\) \{ refit\(\); return; \}/);
    assert.match(dock, /fitPanel\(\);\s*els\.band\.scrollTop = 0;/);
    // Tapping a clue folds an open line, so the card opens with the chip over it.
    assert.match(CSV, /window\.dialogueSystem\.guideFold\(\);/);
});

test('3e. a line arriving flashes its chip from inside the chip\'s edge, over nothing else', () => {
    const key = DS.slice(DS.indexOf('@keyframes gd-new{'), DS.indexOf('}}', DS.indexOf('@keyframes gd-new{')) + 2);
    assert.ok(key.length > 20, 'the flash is still there, so a line arriving is seen');
    const shadows = key.match(/box-shadow:[^}]*/g) || [];
    assert.equal(shadows.length, 2);
    for (const s of shadows) assert.match(s, /^box-shadow:inset /, 'a ring round the outside went over the card under the slot');
    assert.match(DS, /'\.gd-dock\.gd-new\{animation:gd-new 1\.1s ease-out 2\}'/);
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
