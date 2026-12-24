/**
 * The accessible name of "Finish scenario →" starts with the words on the
 * button (WCAG 2.5.3): a student who uses voice control says what they read.
 * The English name read "Finish the scenario and see your summary", which
 * "Finish scenario" does not match.
 *
 * Fails against the unmodified tree: 1 of 1 (English, with the table and
 * without it; the Greek name was right).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, loadUmd } from './source.mjs';

const { map } = loadUmd('ar-app/js/login-i18n.js', {
    document: { readyState: 'loading', addEventListener() {} },
}).LoginI18n;

test('the name of the Finish button starts with its visible words, in both languages', () => {
    for (const lang of ['en', 'el']) {
        for (const table of [true, false]) {
            const names = {};
            const btn = { style: {}, setAttribute: (k, v) => { names[k] = v; } };
            const window = { i18nT: (key, fallback) => (table ? map[key][lang] : fallback) };
            const document = { getElementById: () => btn };
            loadMethod(appSource(), '_renderFinishScenarioCta', { window, document }).call({ currentLanguage: lang }, true);
            const words = btn.textContent.replace(/\s*→$/, '');
            assert.ok(words.length > 5);
            assert.ok(names['aria-label'].startsWith(words), `${lang}: "${names['aria-label']}" does not start with "${words}"`);
        }
    }
});
