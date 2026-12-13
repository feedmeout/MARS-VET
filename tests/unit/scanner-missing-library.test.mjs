/**
 * The QR scanner is gone, and with it the third-party fetch.
 *
 * The scanner's only trigger was `document.getElementById('scan-qr-btn')` and no HTML file defines that id, so
 * startQRScanner() could never run. Deep-link QRs were dropped on purpose, so the scanner markup, its methods, its i18n
 * keys, its screen-registry entries and the deferred html5-qrcode fetch from unpkg.com are all absent: a school network
 * that blocks third-party CDNs must not be hit by a request for a feature with no way in.
 *
 * The assertions keep the reasoning of the earlier scanner checks: never blame the camera for a network failure, and never
 * let a third-party script block the boot.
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
const APP = read('ar-app/app.js');
const INDEX = read('ar-app/index.html');
const I18N = read('ar-app/js/login-i18n.js');

// Comments stripped — the removal notes necessarily name what they removed.
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const stripHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

test('the third party cannot block the student app, because it is not fetched', () => {
    // The strongest form of "a CDN must not stall the boot". defer made the
    // hang harmless; removing the request makes it impossible. Removal is the
    // load-bearing half of the change — it is on the critical path of every
    // student device, every lesson.
    const html = stripHtmlComments(INDEX);
    assert.ok(!/unpkg\.com/.test(html), 'no unpkg request on the student page');
    assert.ok(!/html5-qrcode/.test(html), 'no scanner library at all');
});

test('nothing can blame the camera for a missing scanner, either way', () => {
    // The original defect and its fix both lived inside startQRScanner. The
    // method is gone, so neither branch can render.
    const body = code(APP);
    assert.ok(!/startQRScanner/.test(body));
    assert.ok(!/_renderScannerUnavailable/.test(body));
    assert.ok(!/Html5Qrcode/.test(body));
});

test('the scanner screen it rendered into is gone', () => {
    const html = stripHtmlComments(INDEX);
    assert.ok(!/scanner-screen/.test(html));
    assert.ok(!/qr-reader/.test(html));
});

test('the strings for both messages are unregistered', () => {
    // A registered key with no referent reads as a live feature.
    for (const key of ['scanner.title', 'scanner.hint', 'scanner.cancel',
                       'scenarios.scanQr', 'app.invalidQRFormat']) {
        assert.ok(!I18N.includes("'" + key + "'"), key + ' is still registered');
    }
});

test('the trigger is still absent — that is why the feature went', () => {
    // Pin the premise. If a #scan-qr-btn ever reappears, the removal needs
    // revisiting rather than the button silently doing nothing again.
    assert.ok(!/scan-qr-btn/.test(stripHtmlComments(INDEX)));
    assert.ok(!/getElementById\('scan-qr-btn'\)/.test(code(APP)));
});

test('the screen registry has no dangling entry for it', () => {
    // A half-removal that leaves registry entries breaks navigation for the
    // screens it did not touch.
    const body = code(APP);
    assert.ok(!/'scanner-screen'/.test(body));
    assert.match(body, /'scenario-screen', 'ar-screen',/, 'the gated set still lists the real screens');
});

test('the removal is explained where someone would look for the feature', () => {
    // Deep-link QRs were dropped deliberately. Without a note, the next author
    // reads ~150 lines of absence and re-adds the button — which would also
    // re-arm the boot hazard the screen registry documents.
    assert.match(APP, /\(Removed\) the QR-scanner binding/);
    assert.match(APP, /exists in no HTML file/);
});
