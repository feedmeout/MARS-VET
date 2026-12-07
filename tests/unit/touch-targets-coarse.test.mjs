/**
 * Touch targets are 44 px on a phone or tablet.
 *
 * What was wrong: on a phone the controls a finger has to hit were smaller
 * than the 44 px that WCAG 2.5.5 and both platforms' guidelines ask for: the
 * hub's tabs and sub-tabs 39 px, Logout 34, "Set your school" 21, the
 * attention filter 27, the roster's menus 28 and ticks 28; the live
 * dashboard's header buttons 40, its menus 35, "Send hint" 28, "Clear all"
 * 24, its way back 19; the student's back links 35, word chips 36-42, the
 * role card's tabs 40, "Show tutorial again" 29, Undo 36; on the scene the
 * zoom buttons 31, "Next" 26, the guide's close 16, the tip's 24, the
 * callout's 22. (A clue ring keeps its 40 px: docs/OPERATIONS.md lists that
 * as a decision, proposed and declined before.)
 *
 * How it was seen: the user test of 2 December 2026 (FINDINGS.md severity 2,
 * p6-48 "Targets under 44 px"), the user-test driver listing every control
 * under 44 px on a 390 x 844 touch phone: 441 on 28 demo screens before.
 *
 * The fix: each page's own stylesheet gains a (pointer: coarse) block, so
 * only a touch screen changes and desktop layouts stay as they are. The
 * teacher pages, full of small generated controls, give every button, menu,
 * field and fold a 44 px minimum height (a button 44 px width too); the
 * student pages and the scene name theirs one by one. The closes drawn on
 * the scene grow to 44 px boxes and keep their small round mark in the
 * middle.
 *
 * Fails against the unmodified tree: 7 of 7.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, 'ar-app', rel), 'utf8');

/** The body of every `@media (pointer: coarse)` / `(pointer:coarse)` block in a source, joined. */
function coarse(src) {
    const out = [];
    for (const m of src.matchAll(/@media \(pointer: ?coarse\) ?\{/g)) {
        let i = m.index + m[0].length, depth = 1;
        for (; i < src.length && depth; i++) {
            if (src[i] === '{') depth++;
            else if (src[i] === '}') depth--;
        }
        out.push(src.slice(m.index + m[0].length, i - 1));
    }
    return out.join('\n');
}
const flat = (s) => s.replace(/'\s*\+\s*'/g, '').replace(/\s+/g, ' ');

test('the hub: every button, menu, field, tab and fold 44 px tall on a touch screen', () => {
    const c = flat(coarse(read('hub.html')));
    assert.match(c, /button, select, summary, \[role="tab"\], input\[type="text"\][^{]*input:not\(\[type\]\) \{ min-height: 44px; \}/);
    assert.match(c, /button \{ min-width: 44px; \}/);
    assert.match(c, /#mc-student-roster-container \.mcsr-tickwrap \{ width: 44px; height: 44px;/);
});

test('the live dashboard and the attention rail', () => {
    const c = flat(coarse(read('teacher-dashboard/dashboard.css')));
    assert.match(c, /\.back-link, button, select, summary,[^{]*\{ min-height: 44px; \}/);
    assert.match(c, /button \{ min-width: 44px; \}/);
    assert.match(c, /\.header-right \.btn \{ min-height: 44px; \}/, 'the phone rule held them at 40 px');
    const a = flat(coarse(read('teacher-dashboard/attention.css')));
    assert.match(a, /\.attn-filters button \{ display: inline-flex; align-items: center; justify-content: center; min-height: 44px; \}/, '`all: unset` makes them inline');
});

test('the analytics page', () => {
    const c = flat(coarse(read('analytics/teacher-dashboard.html')));
    assert.match(c, /button, select, summary \{ min-height: 44px; \}/);
    assert.match(c, /button \{ min-width: 44px; \}/);
});

test('the student app and the progress page, control by control', () => {
    const c = flat(coarse(read('app-styles.css')));
    for (const sel of ['.back-btn', '.header-back', '.secondary-btn', '.primary-btn', '.nav-btn', '.ws-chip', '.ws-toggle',
        '.bv2-tabs .bv2-tab', '#replay-tour-btn', '.ms-review-cancel', '.ms-review-submit', '.ms-review-undo [data-ms-undo]',
        '.lb8-btn-text', '.update-banner-btn', '.update-banner-close']) {
        assert.ok(c.includes(sel + ',') || c.includes(sel + ' {'), sel);
    }
    assert.match(c, /\.update-banner-close \{ min-height: 44px; \}/);
    assert.match(c, /\.secondary-btn, \.update-banner-close \{ min-width: 44px; \}/);
    // The station page (briefing-v3.css, after app-styles.css) has no tabs
    // any more; its own controls are 44 px or more at every pointer.
    const v3 = read('briefing-v3.css');
    assert.match(v3, /\.bv3-share \{[^}]*min-height: 44px;/);
    assert.match(v3, /\.bv3-chips \.vocab-item\.bv3-chip \{[^}]*min-height: 44px;/);
    assert.match(v3, /\.bv3-tile-btn \{[^}]*min-height: 64px;/);
});

test('the scene viewer: zoom, Back, a panel\'s close, and the bar and More\'s rows everywhere', () => {
    const sv = read('scene-viewer.html');
    const c = flat(coarse(sv));
    assert.match(c, /\.zoom-ctrl button \{ width: 44px; height: 44px; \}/);
    assert.match(c, /\.back-btn \{ min-height: 44px; \}/);
    assert.match(c, /\.dialogue-close \{ width: 44px; height: 44px; \}/);
    // The strip's "Next" went with the strip (7 Dec 2026): Next is on the
    // station page. The bar's three buttons and More's three rows are 44 px
    // tall at every pointer.
    assert.doesNotMatch(sv, /obs-next-btn/);
    const all = flat(sv.replace(/\/\*[\s\S]*?\*\//g, ' '));
    assert.match(all, /\.control-btn \{ flex: 1 1 0; min-width: 0; max-width: 150px; min-height: 44px;/);
    assert.match(all, /\.more-menu button \{ display: flex; align-items: center; gap: 10px; min-height: 44px;/);
});

test('the closes drawn on the scene are 44 px boxes; the rings keep their 40 px', () => {
    const ov = flat(coarse(read('js/ar-overlay.js')));
    // docs/OPERATIONS.md: "The AR clue-ring tap target stays 40 px" (declined before).
    assert.doesNotMatch(ov, /\.arov-hotspot\{/);
    assert.match(ov, /\.arov-callout \.cox\{top:0;right:0;width:44px;height:44px;/);
    assert.match(ov, /\.arov-guide \.x\{top:-6px;right:-6px;width:44px;height:44px;/);
    assert.match(flat(coarse(read('js/dialogue-system.js'))), /\.gd-bubble:not\(\.gd-dock\) \.gd-x\{top:0;right:0;width:44px;height:44px;/);
    assert.match(flat(coarse(read('js/collab-scene.js'))), /\.cs-nudge-x\{top:0;right:0;width:44px;height:44px;/);
    assert.match(flat(coarse(read('js/camera-mode.js'))), /\.cam-notice \.cam-x\{top:0;right:0;width:44px;height:44px;/);
    // Each draws its round mark in the middle of the larger box.
    for (const src of [ov]) assert.match(src, /radial-gradient\(circle,/);
});

test('desktop keeps its layout: the wide rules live only inside (pointer: coarse)', () => {
    for (const [file, rule] of [['hub.html', 'button { min-width: 44px; }'], ['analytics/teacher-dashboard.html', 'button { min-width: 44px; }']]) {
        const src = read(file);
        const all = src.split(rule).length - 1;
        assert.ok(all >= 1, `${file} has the rule`);
        assert.equal(coarse(src).split(rule).length - 1, all, `${file}: every copy is inside a coarse block`);
    }
    const dash = read('teacher-dashboard/dashboard.css');
    assert.equal(flat(dash).split('button { min-width: 44px; }').length - 1, flat(coarse(dash)).split('button { min-width: 44px; }').length - 1);
    assert.ok(flat(coarse(dash)).includes('button { min-width: 44px; }'));
});
