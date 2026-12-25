/**
 * "change" beside a logged finding has room for a finger.
 *
 * The word that reopens an answer on the AR page was a button 17 px high, a
 * line above "Next clue": on a phone a finger met the big button or nothing.
 * It takes 24 px or more now, and the line it stands on keeps its height, as the
 * card has no height to spare on a small phone.
 *
 * Fails against the unmodified tree: 1 of 1.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource } from './source.mjs';

test('the button is 24 px high or more, and adds nothing to its line', () => {
    const css = repoSource('ar-app/scene-viewer.html').replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = css.match(/\n\s*\.fd-change \{([^}]*)\}/)[1];
    const px = (name) => Number((rule.match(new RegExp(`(?:^|[\\s;])${name}: (-?\\d+)px`)) || [0, 0])[1]);
    const text = Number(rule.match(/font-size: ([\d.]+)rem/)[1]) * 16;
    assert.ok(text + 2 * px('padding') >= 24, `${text + 2 * px('padding')} px`);
    assert.equal(px('margin'), -px('padding'), 'the margin takes the room back');
});
