/**
 * The teacher hub's build badge ("Build v1.0 · 2 Dec 2026", bottom right) is
 * readable wherever it sits.
 *
 * What was wrong: the badge's text was #8A95A1 on its own 6 % dark tint. Over
 * the page background (#EDF1F5) that is 2.38:1, under the 4.5:1 WCAG AA
 * floor for its 10.6 px text. The hub's --text-muted had already been
 * darkened from the same #8A95A1 for that reason; the badge kept the old
 * value in its inline style and in paintBadge.
 *
 * How it was seen: the CI accessibility gate on PR #1060 (2 Dec 2026), "a11y:
 * /hub.html has no critical or serious violations": color-contrast on
 * #build-badge, 2.38. A class with no lesson running now has no "Needs
 * attention" rail, the page is shorter, and the badge sits on the page
 * background; before, it sat on the edge of a white card, where axe could not
 * tell the background and passed it. A local run never showed the badge: it
 * appears only once version.json exists, which CI writes (bump-version).
 *
 * The fix: the badge's text is var(--text-muted) (#57626E) in the markup and
 * when paintBadge paints a current build: 4.9:1 on the page background, more
 * on a card. The stale state (white on #B3261E) is unchanged.
 *
 * Fails against the unmodified tree: 2 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const HUB = readFileSync(resolve(here, '..', '..', 'ar-app/hub.html'), 'utf8');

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
