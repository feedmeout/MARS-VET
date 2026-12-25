/**
 * The badge on one team's card speaks of one team.
 *
 * It borrowed the word of the counter above the cards, so in Greek a single
 * team read «Έτοιμες» (the plural).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(`../../ar-app/${rel}`, import.meta.url), 'utf8');
const UI = read('js/team-manager-ui.js');
const I18N = read('js/hub-i18n.js');

const entry = (key) => {
    const m = I18N.match(new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*\\{ en: '([^']*)', el: '([^']*)' \\}`));
    return m && { en: m[1], el: m[2] };
};

test('a full team\'s badge has its own word, in the singular in Greek', () => {
    const badge = UI.match(/const statusText = \(isFull && !seatsShort\) \? this\._t\('([^']+)'/);
    assert.ok(badge, 'the badge\'s word is found');
    assert.deepEqual(entry(badge[1]), { en: 'Ready', el: 'Έτοιμη' });
});

test('the counter of the ready teams keeps the plural', () => {
    assert.match(UI, /tm8-stat-label">\$\{this\._t\('team\.stat\.ready', 'Ready'\)\}/);
    assert.deepEqual(entry('team.stat.ready'), { en: 'Ready', el: 'Έτοιμες' });
});
