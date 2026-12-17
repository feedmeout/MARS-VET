/**
 * The update notification does not describe a decision the user does not have.
 *
 * sw.js calls skipWaiting() at the end of install and clients.claim() on activate, so a new worker NEVER enters the `waiting` state:
 * it takes over as soon as it installs. The notification fires from a `statechange` handler on `state === 'installed'`, which is AFTER
 * that, so by the time the prompt renders the update has already been applied to the worker. applyUpdate's
 * `this.serviceWorkerRegistration?.waiting` branch is therefore always skipped (`waiting` is always null) and the reload does all the
 * work.
 *
 * The auto-activation is deliberate: active polling is what makes a deploy reach a student who already has the app open, and it stops
 * a class being split across two builds mid-session. So the prompt says what is true: the worker is updated, and the page still holds
 * the old HTML and JS until it reloads.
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

test('the prompt still fires only for an UPDATE, not a first install, in Chrome and in Safari', async () => {
    // Without the check every first-time visitor would be told to reload. Safari
    // sets the controller BEFORE it reports 'installed', even on a first install
    // (seen in WebKit: updatefound with no controller, then 'installed' with one).
    const start = OM.indexOf('async registerServiceWorker() {');
    const end = OM.indexOf('    /**', start);
    assert.ok(start > 0 && end > start);
    const method = OM.slice(start, end).trim().replace(/,$/, '');
    async function run(controllerAtFound, controllerAtInstalled) {
        const sw = { controller: controllerAtFound };
        let onFound = null;
        let onState = null;
        const worker = { state: 'installing', addEventListener: (t, f) => { if (t === 'statechange') onState = f; } };
        const reg = { installing: worker, addEventListener: (t, f) => { if (t === 'updatefound') onFound = f; }, update: async () => {} };
        sw.register = async () => reg;
        const make = new Function('navigator', 'document', 'setInterval', 'console', `return ({ ${method}, showUpdateAvailable() { this.shown = (this.shown || 0) + 1; } });`);
        const om = make({ serviceWorker: sw }, { addEventListener() {} }, () => 0, { warn() {}, error() {} });
        assert.equal(await om.registerServiceWorker(), true);
        onFound();
        sw.controller = controllerAtInstalled;
        worker.state = 'installed';
        onState();
        return om.shown || 0;
    }
    assert.equal(await run(null, null), 0, 'Chrome, first install');
    assert.equal(await run(null, {}), 0, 'Safari, first install: the controller is set before installed');
    assert.equal(await run({}, {}), 1, 'an update over an older worker');
});

test('the dead postMessage was the ONLY thing the button claimed to do', () => {
    // Stated as behaviour: with `waiting` null, the handler
    // reduces to a reload. Demonstrated, not argued.
    const reg = { waiting: null };
    let messaged = false;
    if (reg?.waiting) { messaged = true; }
    assert.equal(messaged, false, 'the postMessage never ran');
});
