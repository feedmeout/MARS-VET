/**
 * Two scenes-spec.json labels were stored HTML-escaped.
 *
 * `Ανεμιστήρας &amp; γρίλια` and `Wine &amp; water glasses` /
 * `Ποτήρι κρασιού &amp; νερού` sat in assets/scenes-spec.json while the
 * English sibling on the same line ("Fan & grille") and the login-i18n.js
 * entries the file says it is the source of truth for ("EN/EL labels are the
 * canonical strings") carried a bare ampersand.
 *
 * WHICH FORM IS RIGHT was decided by reading every consumer, not by taste:
 *
 *   ar-hotspots.js buildSceneFrame  → setAttribute('aria-label' / 'title')
 *   login-i18n.js applyLoginLanguage → el.title = … / setAttribute('aria-label')
 *   custom-scenes.js toSpecScene     → passes label objects through untouched
 *   sw.js                             → precache only
 *
 * Every one of them writes the label as a plain-text attribute; none goes
 * through innerHTML, so an entity is never decoded — a tooltip would read
 * "Wine &amp; water glasses" and a screen reader would announce it. The
 * JSON is data, and data holds "&".
 *
 * Latent today: the spec-id render path has no live caller (app.js clears
 * the host for built-in subjects, hub.html passes inline scene objects), and
 * for spec scenes LoginI18n.apply() immediately overwrites the attribute from
 * the dictionary. The file is nonetheless the documented canonical copy, and
 * it contradicted the table meant to mirror it.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 3).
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SPEC = JSON.parse(read('ar-app/assets/scenes-spec.json'));
const I18N = read('ar-app/js/login-i18n.js');
const HOTSPOTS = read('ar-app/js/ar-hotspots.js');

/** scene.<id>.hotspot.<n>.label → { en, el } from the dictionary source. */
function dictionaryLabels() {
    const out = new Map();
    const re = /'scene\.([\w-]+)\.hotspot\.(\d+)\.label':\s*\{\s*en:\s*'([^']*)',\s*el:\s*'([^']*)'\s*\}/g;
    for (const m of I18N.matchAll(re)) out.set(`${m[1]}#${m[2]}`, { en: m[3], el: m[4] });
    return out;
}

const ENTITY = /&(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/;

test('case 1: no scene label carries an HTML entity', () => {
    const bad = [];
    for (const scene of Object.values(SPEC.scenes)) {
        for (const h of scene.hotspots || []) {
            for (const lang of ['en', 'el']) {
                if (ENTITY.test(h.label[lang] || '')) bad.push(`${scene.id}#${h.n}.${lang}: ${h.label[lang]}`);
            }
        }
    }
    assert.deepEqual(bad, [], 'labels are set as plain-text attributes; entities are never decoded');
});

test('case 2: every spec label matches the login-i18n entry it is the source of', () => {
    const dict = dictionaryLabels();
    assert.equal(dict.size, 24, '6 scenes × 4 hotspot labels in the dictionary');
    for (const scene of Object.values(SPEC.scenes)) {
        for (const h of scene.hotspots || []) {
            const d = dict.get(`${scene.id}#${h.n}`);
            assert.ok(d, `${scene.id}#${h.n} has a dictionary entry`);
            assert.equal(h.label.en, d.en, `${scene.id}#${h.n}.en`);
            assert.equal(h.label.el, d.el, `${scene.id}#${h.n}.el`);
        }
    }
});

test('case 3: the renderer writes labels as attributes, never markup (the premise)', () => {
    const at = HOTSPOTS.indexOf('function buildSceneFrame(');
    assert.notEqual(at, -1);
    const body = HOTSPOTS.slice(at, HOTSPOTS.indexOf('return frame;', at));
    assert.match(body, /dot\.setAttribute\('aria-label', labelText\)/);
    assert.match(body, /dot\.setAttribute\('title', labelText\)/);
    assert.ok(!/labelText[^\n]*innerHTML|innerHTML[^\n]*labelText/.test(body),
        'a label reaching innerHTML would be the one case where an entity is right');
});
