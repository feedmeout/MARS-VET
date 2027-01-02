/**
 * The teacher hub's build badge ("Build v1.0 · <date>") is the page's last line,
 * over nothing, and readable there.
 *
 * The badge's text is var(--text-muted) (#57626E) in the markup and when
 * paintBadge paints a current build: 4.9:1 on the page background (#EDF1F5), more
 * on a card, above the 4.5:1 WCAG AA floor for its 10.6 px text. The old
 * #8A95A1 on the badge's own 6 % dark tint is 2.38:1 on that background. The badge
 * appears only once version.json exists, which CI writes (bump-version), so a local
 * run never shows it. The stale state (white on #B3261E) is unchanged.
 *
 * Until 2 January 2027 it was fixed at the bottom right of the window and lay over
 * whatever the page showed there: a button, the last column of a table. Nothing
 * floats over a page, so it stands at the end of the page's flow, under every tab.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource } from './source.mjs';

const HUB = hubSource();

const token = (name) => {
    const m = HUB.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`));
    assert.ok(m, `--${name} is defined in hub.html`);
    return m[1];
};
const resolveColour = (v) => {
    const m = /^var\(--([\w-]+)\)$/.exec(v.trim());
    return m ? token(m[1]) : v.trim();
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const lum = ([r, g, b]) => {
    const c = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** A translucent rgba() laid over an opaque colour, as the browser paints it. */
const over = (rgba, under) => {
    const [r, g, b, a] = rgba.match(/[\d.]+/g).map(Number);
    return [r, g, b].map((v, i) => Math.round(v * a + under[i] * (1 - a)));
};

test('the badge as drawn reads at 4.5:1 or more on the page background and on a card', () => {
    const style = HUB.match(/<button id="build-badge"[^>]*style="([^"]+)"/)[1];
    const colour = resolveColour(/(?:^|;)\s*color:\s*([^;]+);/.exec(style)[1]);
    const tint = /background:\s*(rgba\([^)]+\))/.exec(style)[1];
    for (const [where, under] of [['the page background', rgb(token('bg'))], ['a white card', rgb('#FFFFFF')]]) {
        const r = ratio(rgb(colour), over(tint, under));
        assert.ok(r >= 4.5, `${r.toFixed(2)}:1 on ${where}`);
    }
});

test('paintBadge keeps that colour for a current build', () => {
    const body = HUB.slice(HUB.indexOf('function paintBadge(deployedV) {'), HUB.indexOf('async function checkForUpdate()'));
    const current = body.slice(body.indexOf('} else {'));
    const painted = /badge\.style\.color = '([^']+)';/.exec(current)[1];
    const style = HUB.match(/<button id="build-badge"[^>]*style="([^"]+)"/)[1];
    assert.equal(painted, /(?:^|;)\s*color:\s*([^;]+);/.exec(style)[1].trim(), 'the markup and paintBadge agree');
    assert.ok(ratio(rgb(resolveColour(painted)), over('rgba(18,26,36,0.06)', rgb(token('bg')))) >= 4.5);
});

// Fails against the unmodified tree.
test('the badge stands at the end of the page, under every tab, and floats over nothing', () => {
    const page = HUB.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
    const at = page.indexOf('<p class="build-line"><button id="build-badge"');
    assert.ok(at > 0, 'the label is a line of the page');
    for (const tab of ['my-classes', 'students', 'content-library', 'analytics-hub', 'help', 'admin']) {
        assert.ok(page.indexOf(`<div id="${tab}" class="tab-content`) < at, `after the tab "${tab}"`);
    }
    // Outside the last tab, or the label would go with it.
    const last = page.slice(page.indexOf('<div id="admin" class="tab-content'), at);
    assert.equal((last.match(/<div\b/g) || []).length, (last.match(/<\/div>/g) || []).length, 'the last tab is closed before it');
    const style = HUB.match(/<button id="build-badge"[^>]*style="([^"]+)"/)[1];
    assert.doesNotMatch(style, /position|z-index|bottom|right:/);
    assert.doesNotMatch(/\.build-line \{([^}]*)\}/.exec(HUB)[1], /position|z-index/);
    assert.match(HUB, /@media \(max-width: 1400px\) \{\s*\.tab-content, \.main-header-inner, \.build-line \{ max-width: 100%; \}/,
        'as wide as the cards above it');
    // A line of the page would be printed too, on a page of its own under the last station card (Ctrl+P).
    const hidden = /@media print \{\s*([^{}]*)\{\s*display: none !important;/.exec(HUB)[1].split(',').map((s) => s.trim());
    assert.ok(hidden.includes('.build-line'), 'not on paper');
});
