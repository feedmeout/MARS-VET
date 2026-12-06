/**
 * The intro page's Key Information and Info Overlay panels escape at
 * the sink, like the AR info card already did.
 *
 * renderKeyInformation and renderInfoOverlay build the two panels above the
 * AR button on the location screen, and renderCurrentLocation assigns both
 * results to innerHTML. They interpolated the authored strings raw —
 * `${item.text}` and `${this.getText(obj.content)}` — while createARInfoCard
 * escapes exactly the same fields under the comment "Callers feed this
 * teacher-authored custom-scenario content … — escape at the sink". A
 * customScenarios document replaces the WHOLE built-in scenario object,
 * keyInformation and arObjects included, and the rules pin only ownerUid.
 * OBSERVED by lifting both methods: an item of '<img src=x onerror=alert(1)>'
 * came back as a live tag in both.
 *
 * Low severity, and reported as an inconsistency rather than a reachable
 * exploit: the hub's editors expose no keyInformation or text_annotation
 * inputs, so writing markup there takes a direct Firestore write by the
 * teacher whose class it is. It still contradicts the file's own rule, and
 * an honest "<" or "&" in a fact — "Target < 4°C" — rendered wrongly.
 *
 * The catalogue's 36 keyInformation strings carry no markup and it ships no
 * text annotations at all, so escaping changes nothing a student sees today.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3 (3 of 4).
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
const APP = read('ar-app/app.js');

/** A method body, brace-matched from its signature (never byte offsets). */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

const lift = (sig) => new Function('return function ' + body(APP, sig))();
const renderInfoOverlay = lift('    renderInfoOverlay(arObjects) {');
const renderKeyInformation = lift('    renderKeyInformation(location) {');

/** The app instance as the two methods see it; escapeHTML is the real rule. */
const app = {
    getText: (o) => (typeof o === 'string' ? o : (o.en || '')),
    escapeHTML: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c])),
};

const PAYLOAD = '<img src=x onerror=alert(1)>';

test('case 1: a text annotation is escaped in the Info Overlay', () => {
    const html = renderInfoOverlay.call(app, [
        { type: 'text_annotation', content: { en: 'Observe: ' + PAYLOAD } },
    ]);
    assert.ok(!html.includes(PAYLOAD), 'raw markup reached the overlay');
    assert.ok(html.includes('<div class="info-item">Observe: &lt;img src=x onerror=alert(1)&gt;</div>'));
});

test('case 2: a key information item is escaped in the Key Information list', () => {
    const html = renderKeyInformation.call(app, {
        keyInformation: [{ en: 'Target &lt; 4°C' }, 'Door ' + PAYLOAD],
    });
    assert.ok(!html.includes(PAYLOAD), 'raw markup reached the list');
    assert.ok(html.includes('<span style="flex: 1;">Door &lt;img src=x onerror=alert(1)&gt;</span>'));
    // An honest "&" survives as itself on screen (double-escaped in source).
    assert.ok(html.includes('Target &amp;lt; 4°C'));
});

test('case 3: a single-string keyInformation still becomes one escaped item', () => {
    const html = renderKeyInformation.call(app, { keyInformation: 'Target < 4°C' });
    assert.equal((html.match(/<li /g) || []).length, 1);
    assert.ok(html.includes('Target &lt; 4°C'));
});

test('case 4: the empty and filtered paths are unchanged', () => {
    assert.equal(renderInfoOverlay.call(app, undefined), '');
    assert.equal(renderInfoOverlay.call(app, [{ type: 'model', content: 'x' }]), '');
    assert.equal(renderKeyInformation.call(app, {}), '');
    assert.equal(renderKeyInformation.call(app, { keyInformation: ['  ', { en: '' }] }), '');
    // Two annotations are still joined by the rule.
    const html = renderInfoOverlay.call(app, [
        { type: 'text_annotation', content: 'a' },
        { type: 'text_annotation', content: 'b' },
    ]);
    assert.equal((html.match(/<hr /g) || []).length, 1);
});
