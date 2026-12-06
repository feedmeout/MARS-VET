/**
 * The PAPER kiosk was precached for offline use by a service worker it
 * never installed.
 *
 * sw.js lists '/paper-survey.html' and '/components/paper-micro-survey.js' in
 * its precache manifest, deliberately: the kiosk is meant to keep working when
 * the classroom wifi drops, which is the scenario the whole offline stack
 * exists for. But js/offline-manager.js is the ONLY thing in the tree that
 * calls navigator.serviceWorker.register, and it is loaded by index.html,
 * scene-viewer.html, research-questionnaire.html and student-progress.html —
 * not by paper-survey.html.
 *
 * The worker takes scope '/', so a device that has opened one of those pages is
 * covered by accident. A dedicated kiosk tablet that only ever opens the survey
 * page — the intended deployment for the paper arm — never installs it, and
 * those two precache entries can never help the surface they were added for.
 *
 * MEASURED with a fresh browser profile per case, so nothing else could have
 * registered it:
 *
 *                       before            after
 *   /paper-survey.html  0 registrations   1, scope '/'
 *   /index.html         1 registration    1, scope '/'
 *
 * REGISTERED INLINE, not by loading offline-manager.js. That module self-boots
 * an offline BANNER whose copy comes from LoginI18n — a different i18n system
 * from the kiosk page's own data-en/data-el toggle, reading a different persisted
 * language key. Loading it would put a banner in one language on a page
 * rendered in the other, on a student-facing surface. The kiosk needs the
 * worker, not the chrome.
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

const SW = read('ar-app/sw.js');
const KIOSK = read('ar-app/paper-survey.html');
const OM = read('ar-app/js/offline-manager.js');

// ── the premise ──────────────────────────────────────────────────────────────

test('sw.js really does precache the kiosk', () => {
    assert.match(SW, /'\/paper-survey\.html',/);
    assert.match(SW, /'\/components\/paper-micro-survey\.js',/);
});

test('and offline-manager is still the only shared registrar', () => {
    // If a second one appears, the rule below should point at whichever the
    // page actually loads rather than at offline-manager.js.
    const registrars = [];
    for (const rel of ['ar-app/js/offline-manager.js', 'ar-app/app.js',
                       'ar-app/js/boot-watchdog.js', 'ar-app/firebase-config.js']) {
        if (/navigator\.serviceWorker\.register\(/.test(read(rel))) registrars.push(rel);
    }
    assert.deepEqual(registrars, ['ar-app/js/offline-manager.js']);
});

// ── the fix ──────────────────────────────────────────────────────────────────

test('the kiosk registers the worker itself', () => {
    assert.match(KIOSK, /navigator\.serviceWorker\.register\('\/sw\.js', \{ scope: '\/' \}\)/);
});

test('guarded, deferred and non-fatal', () => {
    // A kiosk must never fail to render its survey because offline support
    // could not be arranged.
    const at = KIOSK.indexOf("if ('serviceWorker' in navigator)");
    assert.notEqual(at, -1, 'the support check must still guard it');
    const block = KIOSK.slice(at, at + 600);
    assert.match(block, /window\.addEventListener\('load'/, 'after the survey has rendered');
    assert.match(block, /\.catch\(/, 'a failed registration must not throw into the page');
});

test('and does NOT pull in the shared manager', () => {
    // Deliberate — see the note in the page and the header above. If the decision ever
    // changes, the offline banner's language has to be settled first.
    // The TAG, not the name: the note in the page explains why the module is
    // not loaded, so a bare filename search matches its own explanation.
    assert.ok(!/<script src="[^"]*offline-manager\.js"/.test(KIOSK));
    assert.match(OM, /_statesT\(/, 'the banner still takes its copy from LoginI18n');
    assert.ok(!/login-i18n\.js/.test(KIOSK), 'and the kiosk still has its own i18n');
});

test('the kiosk i18n it keeps is its own data-en/data-el toggle', () => {
    // The reason the shared banner cannot come along. Pinning it so a future
    // change to either system has to notice the other.
    assert.match(KIOSK, /data-el=/);
    assert.match(KIOSK, /function applyLang\(/);
});

// ── the rule, over every precached page ──────────────────────────────────────

test('every precached page can install the worker that precaches it', () => {
    // Enumerated from the manifest rather than hardcoded, so a page added to
    // the precache list without a way to install the worker fails here.
    const entries = [...new Set(
        [...SW.matchAll(/'(\/[A-Za-z0-9._/-]+\.html)'/g)].map((m) => m[1]))];
    assert.ok(entries.length >= 5, 'expected the precached pages, found ' + entries.length);

    // Two pages cannot and need not install it, each for a stated reason:
    //   /offline.html       is what the worker SERVES when a fetch fails, so
    //                       it is only ever reached on a device that already
    //                       has one.
    //   /student-login.html always leads to index.html on the same device, and
    //                       index.html registers; its precache entry is for
    //                       RETURNING devices, which are already covered.
    // Anything else in the manifest must be able to install the worker itself,
    // or a device whose only entry point is that page never gets one — which
    // is exactly what happened to the kiosk.
    const EXEMPT = new Set(['/offline.html', '/student-login.html']);
    const offenders = [];
    for (const entry of entries) {
        if (EXEMPT.has(entry)) continue;
        const rel = 'ar-app' + entry;
        if (!existsSync(resolve(repo, rel))) continue;
        const html = read(rel);
        const registersItself = /navigator\.serviceWorker\.register\(/.test(html);
        const loadsRegistrar = /<script src="[^"]*js\/offline-manager\.js"/.test(html);
        if (!registersItself && !loadsRegistrar) offenders.push(entry);
    }
    assert.deepEqual(offenders, [],
        'a precached page with no way to install the worker: ' + JSON.stringify(offenders));
});
