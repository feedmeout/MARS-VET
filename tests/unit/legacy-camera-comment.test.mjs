/**
 * The "Legacy: unreachable" note above populateARContent said the
 * in-page camera helpers "(info cards, vocab, hotspots, capture) are only
 * ever reached from that screen's own markup".
 *
 * The #ar-camera-screen block in index.html wires closeARCameraView,
 * closeARImage, launchARMarkerScanner, toggleARInfo and toggleARVocab.
 * captureARMoment, speakGuideText and speakTerm appear nowhere in any
 * ar-app HTML or JS except their own definitions — "capture" is reached from
 * nothing, not from the markup. And the same stretch of app.js holds
 * updateLanguageToggleUI / toggleLanguage, which are live app-wide
 * (#language-toggle-btn is outside the camera screen); "the helpers below"
 * invited reading them as legacy too.
 *
 * Fixed by rewording the note to what the code shows: which helpers the
 * screen's onclick markup reaches, which three have no caller at all, and
 * that the language toggle beside them is live. Nothing executable changed
 * and nothing is deleted.
 *
 * Fails against the unmodified tree: 2 of 4 (cases 2 and 3).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');
const INDEX = readFileSync(resolve(repo, 'ar-app/index.html'), 'utf8');

/** The comment block directly above populateARContent. */
const head = (() => {
    const fn = APP.indexOf('\nfunction populateARContent(');
    assert.notEqual(fn, -1);
    const start = APP.lastIndexOf('\n\n', fn);
    return APP.slice(start, fn);
})();

/** Every ar-app .js/.html file, comments stripped from the JS. */
function corpus() {
    const files = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const p = join(dir, name);
            if (statSync(p).isDirectory()) walk(p);
            else if (/\.(js|html)$/.test(name)) files.push(p);
        }
    };
    walk(resolve(repo, 'ar-app'));
    return files.map((p) => {
        const s = readFileSync(p, 'utf8');
        return p.endsWith('.js') ? s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '') : s;
    }).join('\n');
}

const NO_CALLER = ['captureARMoment', 'speakGuideText', 'speakTerm'];
const FROM_MARKUP = ['toggleARInfo', 'toggleARVocab', 'closeARImage', 'closeARCameraView'];

test('case 1: the three helpers really have no caller, and the markup really wires the four', () => {
    const all = corpus();
    for (const name of NO_CALLER) {
        assert.equal((all.match(new RegExp('\\b' + name + '\\b', 'g')) || []).length, 1,
            name + ' must have exactly one occurrence: its definition');
    }
    const block = INDEX.slice(INDEX.indexOf('<div id="ar-camera-screen"'), INDEX.indexOf('<div id="writing-screen"'));
    for (const name of FROM_MARKUP) {
        assert.match(block, new RegExp('onclick="' + name + '\\(\\)"'), name + ' is wired from the camera screen');
    }
});

test('case 2: the note names the no-caller helpers as having no caller', () => {
    assert.match(head, /Legacy: unreachable/, 'the Legacy marker stays');
    for (const name of NO_CALLER) {
        assert.ok(head.includes(name), 'the note must name ' + name);
    }
    assert.match(head, /have no caller anywhere/);
    assert.ok(!/hotspots, capture\) are\s*\/\/\s*only ever reached from that screen's own markup/.test(head),
        'the note still claims the capture helper is reached from the markup');
});

test('case 3: the note marks the language toggle beside them as live', () => {
    assert.ok(head.includes('toggleLanguage'), 'the note must name toggleLanguage');
    assert.match(head, /LIVE/, 'and say it is live');
});

test('case 4: the language toggle is in fact live outside the camera screen', () => {
    // The «ΕΛ | EN» switch's options call it (since 2 Dec 2026).
    assert.match(INDEX, /id="language-toggle-btn" class="mv-lang-switch"/);
    assert.match(INDEX, /onclick="toggleLanguage\('el'\)"/);
    const cameraAt = INDEX.indexOf('<div id="ar-camera-screen"');
    const cameraEnd = INDEX.indexOf('<div id="writing-screen"');
    const btnAt = INDEX.indexOf('id="language-toggle-btn"');
    assert.ok(btnAt < cameraAt || btnAt > cameraEnd, 'the button sits outside the camera block');
    assert.ok((APP.match(/\bupdateLanguageToggleUI\(/g) || []).length > 1, 'updateLanguageToggleUI has callers');
});
