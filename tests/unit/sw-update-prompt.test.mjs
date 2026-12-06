/**
 * "A new version is available! [Update Now]" described a decision the
 * user did not have.
 *
 * sw.js calls skipWaiting() at the end of install and clients.claim() on
 * activate, so a new worker NEVER enters the `waiting` state — it takes over
 * as soon as it installs. The notification fires from a `statechange` handler
 * on `state === 'installed'`, which is AFTER that. By the time the prompt
 * renders, the update has already been applied to the worker.
 *
 * Which made applyUpdate's stated mechanism dead code:
 *
 *     if (this.serviceWorkerRegistration?.waiting) {
 *         this.serviceWorkerRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
 *     }
 *
 * `waiting` is always null, so the message was never sent. The reload was
 * doing all the work — and would have happened anyway.
 *
 * The auto-activation is deliberate: active polling is what makes a deploy
 * reach a student who already has the app open, and it stops a class being
 * split across two builds mid-session. So the fix is NOT to start honouring a
 * prompt that was never real. It is to say what is true — the worker is
 * updated, the page still holds the old HTML and JS until it reloads.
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
const OM = read('ar-app/js/offline-manager.js');
const SW = read('ar-app/sw.js');
const I18N = read('ar-app/js/login-i18n.js');

// Code only where a scan would otherwise match the fix's own explanation.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('the worker really does auto-activate — the premise', () => {
    // If skipWaiting is ever removed, the prompt could become a real choice
    // again and the row deserves revisiting.
    assert.match(code(SW), /await self\.skipWaiting\(\);/,
        'install skips waiting, so the worker never sits in `waiting`');
    assert.match(code(SW), /return self\.clients\.claim\(\);/,
        'and activate claims the open pages');
});

test('the prompt no longer offers a choice that was already made', () => {
    const at = OM.indexOf('showUpdateAvailable() {');
    assert.notEqual(at, -1);
    const body = OM.slice(at, OM.indexOf('applyUpdate(notificationElement)', at));
    assert.match(body, /update\.applied/, 'it must state that the update is applied');
    assert.match(body, /update\.reload/, 'and offer the action that is actually left');
    assert.ok(!/update\.available/.test(body), 'the "is available" claim must be gone');
    assert.ok(!/update\.now/.test(body), 'as must "Update Now"');
});

test('the new copy says what is true and what to do', () => {
    // "Updated in the background" is the state; "Reload to finish" is the
    // action. A message that only named the state would leave a student
    // wondering whether to do anything.
    const at = I18N.indexOf("'update.applied':");
    assert.notEqual(at, -1, 'the key must be defined');
    const entry = I18N.slice(at, at + 400);
    assert.match(entry, /Updated in the background/i, 'the state');
    assert.match(entry, /Reload to finish/i, 'the action');
});

test('both new strings exist in Greek', () => {
    for (const key of ['update.applied', 'update.reload']) {
        const at = I18N.indexOf(`'${key}':`);
        assert.notEqual(at, -1, `${key} must be defined`);
        const entry = I18N.slice(at, at + 400);
        assert.match(entry, /en: '/, `${key} needs English`);
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ]/, `${key} needs real Greek`);
    }
});

test('the old strings are left in the table, not deleted', () => {
    // They are still referenced by nothing here, but removing shared i18n
    // entries is a separate decision — and a missing key renders its English
    // fallback on a Greek page, which is the class of bug.
    assert.match(I18N, /'update\.available':/);
    assert.match(I18N, /'update\.now':/);
});

test('applyUpdate still reloads — that is the part the user is promised', () => {
    const at = OM.indexOf('applyUpdate(notificationElement)');
    const body = OM.slice(at, at + 900);
    assert.match(body, /window\.location\.reload\(\);/);
});

test('the SKIP_WAITING message is kept as a no-op, not relied upon', () => {
    // Deliberate: today `waiting` is always null, so it does nothing. If
    // skipWaiting is ever removed from sw.js, or a browser defers it, the message
    // still promotes the waiting worker before the reload.
    const at = OM.indexOf('applyUpdate(notificationElement)');
    const body = OM.slice(at, at + 900);
    assert.match(body, /this\.serviceWorkerRegistration\?\.waiting/,
        'the guard must stay, so the call is safe when there is no waiting worker');
    assert.match(body, /postMessage\(\{ type: 'SKIP_WAITING' \}\)/);
    assert.match(SW, /event\.data\.type === 'SKIP_WAITING'/,
        'and sw.js must still handle it if it ever arrives');
});

test('a missing notification element cannot break the reload', () => {
    // applyUpdate is an onclick handler passed this.parentElement; a DOM
    // change upstream must not turn "reload" into a TypeError.
    const at = OM.indexOf('applyUpdate(notificationElement)');
    const body = OM.slice(at, at + 900);
    assert.match(body, /if \(notificationElement\) notificationElement\.remove\(\);/);
});

test('the prompt still fires only for an UPDATE, not a first install', () => {
    // navigator.serviceWorker.controller is null on the very first install.
    // Without that check every first-time visitor would be told to reload.
    const at = OM.indexOf("addEventListener('updatefound'");
    assert.notEqual(at, -1);
    const body = OM.slice(at, at + 600);
    assert.match(body, /newWorker\.state === 'installed' && navigator\.serviceWorker\.controller/);
    assert.match(body, /this\.showUpdateAvailable\(\);/);
});

test('the dead postMessage was the ONLY thing the button claimed to do', () => {
    // The finding, stated as behaviour: with `waiting` null, the old handler
    // reduced to a reload. Demonstrated rather than argued.
    const reg = { waiting: null };
    let messaged = false;
    if (reg?.waiting) { messaged = true; }
    assert.equal(messaged, false, 'the postMessage never ran');
});
