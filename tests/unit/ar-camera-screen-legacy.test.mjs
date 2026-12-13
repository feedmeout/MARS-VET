/**
 * #ar-camera-screen is labelled as legacy markup, because it is unreachable.
 *
 * Traced end to end: the screen's only opener, openARCameraView(), navigates
 * to scene-viewer.html; nothing calls showScreen('ar-camera-screen');
 * populateARContent() has no callers; arCameraStream is only ever assigned
 * null; no getUserMedia call exists in app.js. The Markers / Info / Vocab /
 * Close buttons live inside the hidden screen, so their handlers are reachable
 * from nowhere.
 *
 * The markup is NOT deleted: it is 65 lines of hidden placeholder for a
 * possible future camera surface. The comment says what the screen is and why
 * nothing reaches it. The tests below pin both the comment and the trace
 * behind it, so the label cannot drift to "live" while the screen stays
 * unreachable, and so that if someone DOES wire the screen up, the trace
 * assertions flag the comment as stale.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
/** HTML and JS comments stripped — the trace must hold on code, not on prose. */
const code = (s) => s.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('the markup is labelled legacy/unreachable, not "True AR"', () => {
    const html = read('ar-app/index.html');
    const at = html.indexOf('<div id="ar-camera-screen" class="screen">');
    assert.ok(at > -1, 'the placeholder markup is retained');
    // The comment immediately above the block.
    const before = html.slice(Math.max(0, at - 900), at);
    const comment = before.slice(before.lastIndexOf('<!--'));
    assert.match(comment, /LEGACY \/ UNREACHABLE/, 'the block must be marked as legacy and unreachable');
    assert.match(comment, /showScreen\('ar-camera-screen'\)/, 'and say why: nothing shows it');
    assert.match(comment, /scene-viewer\.html/, 'and where the AR buttons really go');
    assert.ok(!/True AR with camera overlay/.test(comment), 'the old "live camera view" label is gone');
});

test('the trace behind the label — nothing shows the screen', () => {
    const app = code(read('ar-app/app.js'));
    const html = code(read('ar-app/index.html'));
    for (const src of [app, html]) {
        assert.ok(!/showScreen\(\s*['"]ar-camera-screen['"]\s*\)/.test(src),
            'showScreen(\'ar-camera-screen\') appeared — the screen is reachable again; update the comment');
    }
    assert.ok(!/getUserMedia/.test(app), 'app.js requests no camera');
    // Every assignment to the stream is null: no code ever starts one.
    const assigns = app.match(/arCameraStream\s*=\s*[^;]+;/g) || [];
    assert.ok(assigns.length > 0);
    assert.ok(assigns.every(a => /=\s*null;/.test(a)), 'arCameraStream is only ever set to null');
    // The overlay filler has a definition and no caller.
    assert.equal((app.match(/populateARContent\(/g) || []).length, 1, 'populateARContent is defined once and never called');
});

test('the retained handlers still exist for the retained buttons', () => {
    // The button onclicks in the hidden markup must still resolve to globals,
    // so the placeholder is inert instead of broken if it is ever shown.
    const app = code(read('ar-app/app.js'));
    const html = read('ar-app/index.html');
    const block = html.slice(html.indexOf('<div id="ar-camera-screen"'), html.indexOf('<div id="writing-screen"'));
    for (const m of block.matchAll(/data-on-click="([A-Za-z]+)\(\)"/g)) {
        assert.match(app, new RegExp(`function ${m[1]}\\(`), `${m[1]}() must still be defined`);
    }
});
