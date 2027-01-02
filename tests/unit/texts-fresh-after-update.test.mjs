/**
 * After an update of the platform every browser shows the new texts.
 *
 * Three files of texts are fetched by the pages' own code: the words of the
 * teacher's alert cards (teacher-dashboard/attention-spec.json), the
 * dictionary (js/vocab-spec.json) and the labels of the built-in scenes
 * (assets/scenes-spec.json). They were asked for with `force-cache`, which
 * gives back any copy the browser has kept, however old, and asks nobody. On
 * the teacher's page, which has no service worker of its own, a browser went
 * on showing the cards' words of an earlier version after every update.
 *
 * `fetch` is played here by a browser that holds an old copy of every file:
 * it gives that copy for the two modes that do not ask the server, and the
 * server's file for all others. Each loader runs for real.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO, appSource, fn, loadFn, loadMethod, repoSource } from './source.mjs';

const OLD = { version: 'old', dict: { coil: { en: 'old' } } };
const NEW = { version: 'new', dict: { coil: { en: 'new' } } };

/** A browser whose store holds an old copy of every file. */
function browser() {
    const asked = [];
    const fetch = async (url, options = {}) => {
        asked.push(String(url));
        const unasked = options.cache === 'force-cache' || options.cache === 'only-if-cached';
        return { ok: true, status: 200, json: async () => structuredClone(unasked ? OLD : NEW) };
    };
    return { fetch, asked };
}

const turns = async (n = 6) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

test('the teacher\'s alert cards use the current words', async () => {
    const { fetch, asked } = browser();
    const state = { spec: null };
    const loadSpec = loadFn(repoSource('ar-app/teacher-dashboard/attention-queue.js'), 'loadSpec', {
        fetch, state, specUrl: () => 'teacher-dashboard/attention-spec.json',
    });
    const spec = await loadSpec();
    assert.equal(spec.version, 'new', 'the cards were drawn from the copy the browser had kept');
    assert.equal(state.spec.version, 'new');
    await loadSpec();
    assert.equal(asked.length, 1, 'one question per page is enough');
});

test('the student\'s pages use the current dictionary', async () => {
    const { fetch } = browser();
    const window = { MarsVocab: { init(o) { this.got = o; } } };
    const load = loadMethod(appSource(), '_loadVocabSpec', { fetch, window });
    load.call({ currentLanguage: 'el', currentScenario: null });
    await turns();
    assert.equal(window.MarsVocab.got.dict.coil.en, 'new');
    assert.equal(window.__vocabSpec.version, 'new');
});

test('the scene page uses the current dictionary', async () => {
    const { fetch } = browser();
    const window = { MarsVocab: { init(o) { this.got = o; } } };
    // It runs where it stands, so its text is cut out and run here.
    const src = repoSource('ar-app/js/pages/scene-viewer/controller.js');
    const from = src.indexOf('(function initVocabForScene() {');
    assert.notEqual(from, -1);
    // eslint-disable-next-line no-new-func
    new Function('fetch', 'window', 'currentLang', src.slice(from, src.indexOf('})();', from) + 5))(fetch, window, 'el');
    await turns();
    assert.equal(window.MarsVocab.got.dict.coil.en, 'new');
});

test('the built-in scenes use the current labels', async () => {
    const { fetch } = browser();
    // eslint-disable-next-line no-new-func
    const load = new Function('fetch', `let _scenesSpec = null, _scenesSpecPromise = null;
        ${fn(repoSource('ar-app/js/ar-hotspots.js'), 'loadScenesSpec')}
        return loadScenesSpec;`)(fetch);
    assert.equal((await load()).version, 'new');
});

test('no page asks for a file without asking whether it is current', () => {
    const files = [];
    (function walk(dir) {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, e.name);
            if (e.isDirectory()) { if (e.name !== 'vendor') walk(path); } else if (/\.(js|mjs|html)$/.test(e.name)) files.push(path);
        }
    })(join(REPO, 'ar-app'));
    assert.ok(files.length > 50, 'the app\'s code was found');
    const unasked = files.filter((f) => /cache:\s*['"](?:force-cache|only-if-cached)['"]/.test(readFileSync(f, 'utf8')))
        .map((f) => relative(REPO, f));
    assert.deepEqual(unasked, []);
});
