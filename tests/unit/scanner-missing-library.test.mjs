/**
 * A blocked CDN told the student their camera was the problem — and then the
 * whole feature turned out to be unreachable anyway.
 *
 * WHAT THE TESTS USED TO PIN. html5-qrcode was fetched from unpkg.com. Schools
 * block third-party CDNs routinely, and when they did, `new Html5Qrcode(...)`
 * threw a ReferenceError into startQRScanner's catch — which rendered the
 * CAMERA PERMISSION card: "MARS-VET needs camera access… allow camera for
 * ar-vet.web.app". The camera was never the problem; a student could grant
 * that permission all day and the scanner would still not appear. The fix
 * distinguished the two failures, and deferred the tag so unpkg could not
 * block the parser.
 *
 * WHAT WAS FOUND. Neither message could ever be seen. The scanner's only
 * trigger is `document.getElementById('scan-qr-btn')` and no HTML file defines
 * that id, so the bind guard was always false and startQRScanner() could never
 * run — in any revision. Deep-link QRs had been dropped deliberately (the hub
 * records the decision); the client side was left half-removed. What still
 * shipped for it: the #scanner-screen markup, four methods, six i18n keys,
 * three screen-registry entries, and a deferred third-party fetch of unpkg.com
 * on every student page load, on Greek school networks, for a feature with no
 * way in.
 *
 * So the tests below are inverted rather than deleted. The seven assertions
 * they made were about the right things — do not blame the camera for a
 * network failure, do not let a third party block the boot — and re-stating
 * them as "the scanner is gone" keeps that reasoning in the repo and stops the whole
 * apparatus being reintroduced by someone reading only the old comments.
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
