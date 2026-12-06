/**
 * A button that downloaded nothing, and a checklist that named a
 * file that does not exist.
 *
 * "Export xAPI" sat between "Export CSV" and "Export JSON" on the hub's
 * Data Export panel. Its siblings fetch sessions and build a file through
 * window.DataExport. Its own handler was, in full:
 *
 *     async function exportDataXAPI() {
 *         mvAlert('xAPI export: Use the JSON export and convert to xAPI format
 *                  using your LRS tools.');
 *     }
 *
 * No query, no serialization, no download. A researcher clicked a button that
 * looked exactly like the two working ones and got a dialog.
 *
 * The guidance in that dialog is TRUE and useful, so it survives — as a static
 * note beside the working exports, where it does not look like a broken
 * download. Nobody should have to click a dead control to read it.
 *
 * Docs/APPCHECK.md's call-site inventory ended in `ar-viewer.html`. No such
 * file exists. The AR surface is `scene-viewer.html`, and it is the file that
 * actually calls MARSVET_initAppCheck(). So the one document you follow to
 * turn App Check on named a file that was not there and omitted the one that
 * was — on a go-live checklist where a missed call site is a page that starts
 * failing its requests the moment enforcement is switched on.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');
const DOC = read('docs/APPCHECK.md');

/**
 * Just the call-site bullet, ending at the blank line that closes it.
 *
 * NOT sliced to the next bullet: the correction note below it quotes the old
 * `ar-viewer.html` by name, and including that made the scan below fail on
 * the doc's own explanation of the fix.
 */
function inventory() {
    const at = DOC.indexOf('- Call sites');
    assert.notEqual(at, -1, 'the inventory bullet must still exist');
    const end = DOC.indexOf('\n\n', at);
    assert.notEqual(end, -1);
    return DOC.slice(at, end);
}

// Code only — both removals quote what they removed.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('the dead button is gone', () => {
    const body = code(HUB);
    assert.ok(!/onclick="exportDataXAPI\(\)"/.test(body));
    assert.ok(!/Export xAPI/.test(body));
});

test('the handler is gone too, not just the button', () => {
    // A hidden control is still callable from the console.
    const body = code(HUB);
    assert.ok(!/function exportDataXAPI/.test(body));
    assert.ok(!/exportDataXAPI/.test(body));
});

test('the guidance survives, as a note', () => {
    // It was the only true thing the button did. Deleting it would cost the
    // researcher a real answer.
    assert.match(HUB, /data-i18n="hub\.admin\.export\.xapiNote"/);
    assert.match(HUB, /For xAPI, use the JSON export and convert it with your LRS tools\./);
});

test('and it reads in Greek too', () => {
    const at = I18N.indexOf("'hub.admin.export.xapiNote':");
    assert.notEqual(at, -1, 'the note needs a key');
    const entry = I18N.slice(at, at + 500);
    assert.match(entry, /en: 'For xAPI, use the JSON export/);
    assert.match(entry, /el: 'Για xAPI, χρησιμοποιήστε την εξαγωγή JSON/);
});

test('the button label key went with the button', () => {
    // A key nothing renders is the next person's puzzle.
    assert.ok(!/'hub\.admin\.export\.xapi':/.test(I18N));
});

test('the two exports that DO work are untouched', () => {
    // Removing one dead control must not thin out the row it sat in.
    assert.match(HUB, /onclick="exportDataCSV\(\)"/);
    assert.match(HUB, /onclick="exportDataJSON\(\)"/);
    assert.match(code(HUB), /async function exportDataCSV\(\)/);
    assert.match(code(HUB), /async function exportDataJSON\(\)/);
    // And they really do build a download, which is why the stub stood out.
    assert.match(code(HUB), /window\.DataExport/);
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('the checklist no longer names a file that does not exist', () => {
    assert.ok(!/`ar-viewer\.html`/.test(inventory()), 'still lists ar-viewer.html');
    assert.equal(existsSync(resolve(repo, 'ar-app/ar-viewer.html')), false,
        'and it still does not exist — which is the point');
});

test('it names the file that actually calls the bootstrap', () => {
    assert.match(inventory(), /`scene-viewer\.html`/);
    assert.match(read('ar-app/scene-viewer.html'), /MARSVET_initAppCheck\(\)/);
});

test('every OTHER file the inventory names exists and calls it', () => {
    // The scan, rather than fixing the one entry the audit spotted. A
    // checklist is only useful if all of it is true.
    const named = [...inventory().matchAll(/`([\w./-]+\.(?:html|js))`/g)].map(m => m[1]);
    assert.ok(named.length >= 5, 'sanity: ' + named.join(', '));
    for (const file of named) {
        assert.ok(existsSync(resolve(repo, 'ar-app', file)), `${file} does not exist`);
    }
});

test('the bootstrap it points at is real', () => {
    assert.match(DOC, /`MARSVET_initAppCheck\(\)`/);
    assert.match(read('ar-app/firebase-config.js'), /MARSVET_initAppCheck/);
});

test('nothing here enforces App Check', () => {
    // App Check ENFORCEMENT is deliberately left off and stays off; it is a
    // server-side switch (scripts/app-check.mjs), never a client one. The fix
    // here was a doc correction. Since then the site key itself was restored
    // (2026-11-19, docs/APPCHECK.md), so the client mints tokens; the
    // bootstrap still returns on an empty key, so parking it again stays a
    // one-line change.
    const cfg = read('ar-app/firebase-config.js');
    assert.match(cfg, /var siteKey = window\.APP_CHECK_SITE_KEY;\s*\n\s*if \(!siteKey\) return;/,
        'the bootstrap must still be inert on an empty key');
    assert.doesNotMatch(cfg, /ENFORCED/, 'enforcement is not decided in the client config');
});

// ---------------------------------------------------------------------------
// AROverlay.getReadouts.
//
// A function plus a comment asserting a consumer that does not exist: "The
// Observation Log records these so the case file matches what the student
// saw." Nothing called it, on any page, ever. The readouts ARE recorded — but
// bilingually, through ctx.onInspect into the findings record — so the
// comment described a second, imaginary pathway for data that already had a
// real one. Removed the way the fix removed its handler: the function and the
// export together, with no "reserved for future use" stub to re-fill.
// ---------------------------------------------------------------------------

test('the unreachable readout accessor is gone, export and all', () => {
    const src = read('ar-app/js/ar-overlay.js');
    assert.ok(!/function getReadouts/.test(src), 'the function must not come back');
    assert.ok(!/getReadouts:/.test(src), 'nor the export that made it look used');
});

test('the real recording path is untouched', () => {
    // What made the removal safe: onInspect already carries the readout into
    // the findings record. If onInspect ever stops doing so, the comment that
    // was deleted becomes true again and the removal needs revisiting.
    assert.match(read('ar-app/js/ar-overlay.js'), /onInspect/,
        'the actual readout pathway must still exist');
});
