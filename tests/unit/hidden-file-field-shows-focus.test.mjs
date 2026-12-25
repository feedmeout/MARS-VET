/**
 * A file field that is out of sight shows the keyboard focus on its label.
 *
 * "Upload photo / diagram" in the Scene Builder is a label drawn as a button
 * over a file field one pixel wide. On the keyboard the focus went to the field
 * and nothing on the page changed: a teacher could not see where they were.
 *
 * Fails against the unmodified tree: 1 of 1.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource } from './source.mjs';

test('the label of every hidden file field on the hub has a focus mark', () => {
    const page = repoSource('ar-app/hub.html');
    const hidden = [...page.matchAll(/<input type="file"[^>]*opacity: 0[^>]*>/g)];
    assert.ok(hidden.length, 'the premise holds: the hub has such a field');
    const css = [...page.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
    for (const field of hidden) {
        const row = [...page.slice(0, field.index).matchAll(/<div id="([^"]+)"/g)].pop()[1];
        const rule = css.match(new RegExp(`#${row} label:has\\(:focus-visible\\) \\{([^}]*)\\}`));
        assert.ok(rule, `#${row}: a rule for its label`);
        assert.match(rule[1], /outline: [2-9]px solid #/);
    }
});
