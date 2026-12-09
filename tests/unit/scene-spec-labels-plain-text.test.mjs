/**
 * scenes-spec.json labels hold a bare "&", not an HTML entity.
 *
 * assets/scenes-spec.json is the canonical copy of the EN/EL labels that login-i18n.js mirrors. Every consumer writes a
 * label as a plain-text attribute and none goes through innerHTML, so an entity would never be decoded: a tooltip would read
 * "Wine &amp; water glasses" and a screen reader would announce it.
 *
 *   ar-hotspots.js buildSceneFrame  -> setAttribute('aria-label' / 'title')
 *   login-i18n.js applyLoginLanguage -> el.title = ... / setAttribute('aria-label')
 *   custom-scenes.js toSpecScene     -> passes label objects through untouched
 *   sw.js                             -> precache only
 *
 * The JSON is data, and data holds "&". The pinned labels are the Greek fan-and-grille label and the two wine-and-water
 * glasses labels, matching their English siblings and the login-i18n.js entries.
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
