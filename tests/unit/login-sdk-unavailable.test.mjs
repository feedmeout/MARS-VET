/**
 * The login pages died silently when the CDN-served sign-in SDK did not load.
 *
 * Both login pages opened their Firebase setup with:
 *
 *     if (window.IS_FIREBASE_CONFIGURED) {
 *         if (!firebase.apps.length) { ... }
 *
 * `window.IS_FIREBASE_CONFIGURED` only says a config object exists — it says
 * nothing about whether the SDK arrived. The SDK is four <script> tags
 * pointing at gstatic.com, so a school firewall, a content blocker, a captive
 * portal or a dropped connection leaves `firebase` undefined and that second
 * line throws a ReferenceError.
 *
 * The throw is the small part. It happens at the TOP of the page's one inline
 * script, so everything declared below it never executes: the sign-in
 * handlers, the join-by-code path, the language toggle wiring. The page still
 * renders — buttons and all — and every one of them does nothing, with no
 * message explaining why. For a platform aimed at school networks that is a
 * plausible Monday morning, not an edge case.
 *
 * Every other surface already treats SDK init as fallible (see the try/catch
 * in analytics/firebase-service.js); the two login pages were the exception.
 *
 * Verified in a browser with gstatic blocked: before, both pages raised an
 * uncaught "firebase is not defined" and showed nothing; after, neither
 * raises anything, the script runs to completion, and the notice appears.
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

const PAGES = ['ar-app/student-login.html', 'ar-app/teacher-login.html'];

// ---------------------------------------------------------------------------
// hub.html — the same defect, with a worse symptom.
// ---------------------------------------------------------------------------

/*
 * The teacher console has TWO Firebase inits. The later one (TEACHER CONTROLS)
 * already probed for the SDK. The earlier one — the auth gate that runs before
 * the page renders — did not, and it opens by hiding the document:
 *
 *     document.documentElement.style.visibility = 'hidden';
 *     if (window.IS_FIREBASE_CONFIGURED) {
 *         if (!firebase.apps.length) {          // throws when the CDN failed
 *
 * Only the not-configured branch below ever restored visibility, so the throw
 * left the console hidden forever. Measured in a browser with gstatic blocked:
 * visibility 'hidden', zero visible characters, no message. Not a dead button
 * — an entirely blank teacher console.
 *
 * After: visibility restored, 726 characters of page, and a notice. Verified
 * with a stubbed SDK that the ordinary path shows no such notice.
 */

const HUB = read('ar-app/hub.html');

test('hub: the auth gate probes for the SDK before reading off it', () => {
    const guardAt = HUB.indexOf("typeof firebase !== 'undefined'");
    const useAt = HUB.indexOf('firebase.apps.length');
    assert.ok(guardAt !== -1, 'the pre-render auth gate must probe');
    assert.ok(guardAt < useAt, 'the probe must precede the first property read');
});

test('hub: a missing SDK restores visibility rather than leaving a blank page', () => {
    // The heart of it. A hidden <html> with no message is the one outcome
    // that tells the teacher nothing at all.
    const at = HUB.indexOf('} else if (window.IS_FIREBASE_CONFIGURED) {');
    assert.notEqual(at, -1, 'the SDK-missing branch must exist and be its own branch');
    const branch = HUB.slice(at, at + 900);
    assert.match(branch, /visibility = 'visible'/, 'un-hide the document');
    assert.match(branch, /showHubConnectionUnavailable\(\)/, 'and say what happened');
});

test('hub: SDK-missing is kept distinct from not-configured', () => {
    // "Not configured" is a local development state that deliberately shows
    // the shell. A live deployment that cannot reach its sign-in service is
    // not that, and must not silently borrow its behaviour.
    assert.match(HUB, /if \(window\.IS_FIREBASE_CONFIGURED && SDK_READY\)/);
    assert.match(HUB, /Firebase not configured - show page anyway for local development/,
        'the local-development branch stays, unchanged');
});

test('hub: the notice survives running before the body exists', () => {
    // The hub's gate is in <head>; appending to document.body there is a no-op.
    const fn = HUB.slice(HUB.indexOf('function showHubConnectionUnavailable()'));
    const body = fn.slice(0, fn.indexOf('\n            }') + 14);
    assert.match(body, /DOMContentLoaded/, 'defer the paint until there is a body');
    assert.match(body, /try \{/, 'and it must not throw in turn and re-break the page');
    assert.ok(!/innerHTML/.test(body), 'text only');
    assert.match(body, /textContent/);
    // REWRITTEN PIN, twice. It first asserted "bilingual — Greek teachers get
    // Greek" while the Greek keyed off window.LoginI18n, which the hub never
    // loads, so it could never render; then "English only", while teacher
    // surfaces were English-only by decision. Since 2 Dec 2026 the teacher
    // side is bilingual: the banner keys off the teacher layer
    // (js/i18n-core.js, loaded before it), so its Greek is reachable. See
    // hub-banner-language.test.mjs, which paints it in both languages.
    assert.match(body, /window\.MarsI18n\.lang\(\) === 'el'/, 'the Greek path keys off the layer the hub loads');
    assert.match(body, /Δεν είναι δυνατή η σύνδεση αυτή τη στιγμή/);
    // Code only: the banner's own comment may name LoginI18n to say why not.
    assert.ok(!/LoginI18n/.test(body.replace(/\/\/[^\n]*/g, '')),
        'no lookup on an i18n object this page never loads');
    assert.ok(!/[Ff]irebase|gstatic|CDN|SDK/.test(body),
        'user-facing copy must not name the backend or the plumbing');
});

test('hub: the notice warns against starting a lesson', () => {
    // A teacher who sees a console shell may reasonably start a session; the
    // point of the message is that the session would have nowhere to save.
    const fn = HUB.slice(HUB.indexOf('function showHubConnectionUnavailable()'));
    const body = fn.slice(0, fn.indexOf('\n            }') + 14);
    assert.match(body, /Do not start a lesson/);
});

for (const page of PAGES) {
    const src = read(page);

    test(`${page}: the SDK is probed before it is used`, () => {
        assert.match(src, /typeof firebase !== 'undefined'/,
            'must not assume the CDN script arrived');
        const guardAt = src.indexOf("typeof firebase !== 'undefined'");
        const useAt = src.indexOf('firebase.apps.length');
        assert.ok(guardAt !== -1 && useAt !== -1);
        assert.ok(guardAt < useAt,
            'the probe has to come before the first property read, or it cannot help');
    });

    test(`${page}: initialisation is gated on the probe, not only on config`, () => {
        // IS_FIREBASE_CONFIGURED alone was the bug: it is true whenever a
        // config object exists, which says nothing about the SDK.
        assert.match(src, /if \(window\.IS_FIREBASE_CONFIGURED && SDK_READY\)/,
            'the init branch must require both');
    });

    test(`${page}: a missing SDK produces a message rather than silence`, () => {
        assert.match(src, /if \(window\.IS_FIREBASE_CONFIGURED && !SDK_READY\)\s*\{\s*showConnectionUnavailable\(\);/,
            'the failure path must tell the user something');
        assert.match(src, /function showConnectionUnavailable\(\)/,
            'and the function it calls has to exist on this page');
    });

    test(`${page}: the message is bilingual and says nothing about the backend`, () => {
        const fn = src.slice(src.indexOf('function showConnectionUnavailable()'));
        const body = fn.slice(0, fn.indexOf('\n        }') + 10);
        assert.ok(/[Ͱ-Ͽ]/.test(body), 'Greek students get a Greek message');
        assert.ok(!/[Ff]irebase|gstatic|CDN|SDK/.test(body),
            'user-facing copy must not name the backend or the plumbing');
    });

    test(`${page}: the notice does not depend on the page it is rescuing`, () => {
        // It runs precisely when the rest of the page may be broken, so it
        // must not need a stylesheet class, a template, or an i18n module.
        const fn = src.slice(src.indexOf('function showConnectionUnavailable()'));
        const body = fn.slice(0, fn.indexOf('\n        }') + 10);
        assert.match(body, /document\.createElement/, 'build the element directly');
        assert.match(body, /role', 'alert'|setAttribute\('role', 'alert'\)/,
            'announce it to assistive tech — this is an error state');
        assert.match(body, /try \{/, 'and it must not be able to throw in turn');
    });

    test(`${page}: the notice sets text, never innerHTML`, () => {
        const fn = src.slice(src.indexOf('function showConnectionUnavailable()'));
        const body = fn.slice(0, fn.indexOf('\n        }') + 10);
        assert.ok(!/innerHTML/.test(body),
            'the house rule for anything rendered on these pages');
        assert.match(body, /textContent/);
    });
}
