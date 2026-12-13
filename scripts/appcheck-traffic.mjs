#!/usr/bin/env node
/**
 * App Check traffic generator — make the Console metrics real, safely.
 *
 * WHY THE SCRIPT EXISTS
 * ---------------------
 * `scripts/app-check.mjs` will not turn enforcement on until the operator has
 * watched the Console metrics, and that is the right guard: enforcement
 * rejects every request arriving without a valid App Check token, so flipping
 * it while the app is minting none rejects every student and teacher at once,
 * mid-lesson.
 *
 * But metrics only populate when requests actually arrive. Waiting for a real
 * class to produce them means waiting for a lesson — and it means the first
 * evidence that tokens work arrives at the same moment thirty students need it
 * to. The script makes the traffic on demand instead.
 *
 * THE SAFETY PROPERTY, AND HOW IT IS ENFORCED
 * -------------------------------------------
 * The study's subjects are minors. "Fake traffic" must never mean
 * "fake data" — a generator that seeded plausible-looking rows into the
 * research collections would corrupt the dataset it is meant to protect, and
 * nothing downstream could tell the fake rows from the real ones afterwards.
 *
 * So the script is READ-ONLY, structurally:
 *
 *   - the only Firestore call it makes is `.doc(id).get()`
 *   - the id is a fixed sentinel that no writer produces
 *   - the collection defaults to `subjects`, which holds curriculum content
 *     and no student data at all
 *
 * A `get` on a document that does not exist still crosses the App Check front
 * door, which is the only thing being measured. It returns `exists: false` and
 * reads nothing.
 *
 * A unit test asserts the absence of every Firestore write verb in the
 * file, so the property survives editing.
 *
 * WHY A REAL BROWSER
 * ------------------
 * The reCAPTCHA v3 site key is DOMAIN-BOUND (ar-vet.web.app and
 * ar-vet.firebaseapp.com). It cannot mint a token from localhost, from a
 * file:// page, or from a plain fetch — App Check tokens come from the
 * reCAPTCHA runtime executing on a registered origin. So the traffic has to
 * come from a browser pointed at the live site, which is also what makes it
 * representative: it exercises the same path a student's phone does.
 *
 * USAGE
 *   node scripts/appcheck-traffic.mjs                    # 30 requests, headless
 *   node scripts/appcheck-traffic.mjs --requests 100
 *   node scripts/appcheck-traffic.mjs --headed           # watch it happen
 *   node scripts/appcheck-traffic.mjs --verify-only      # token check, no traffic
 *
 *   --origin <url>       default https://ar-vet.web.app
 *   --collection <name>  default subjects   (must hold no student data)
 *   --requests <n>       default 30
 *   --headed             show the browser
 *
 * THE SEQUENCE THE SCRIPT FITS INTO (full detail in docs/APPCHECK.md)
 *   1. node scripts/app-check.mjs                    # confirm OFF
 *   2. node scripts/app-check.mjs --set UNENFORCED   # collect metrics, reject nothing
 *   3. node scripts/appcheck-traffic.mjs             # HERE — produce the traffic
 *   4. Console -> App Check -> Firestore             # verified should be ~100%
 *   5. node scripts/app-check.mjs --set ENFORCED
 *
 * Step 2 is not optional and not the same as step 5. UNENFORCED records what
 * WOULD have been rejected without rejecting it, which is the only way to find
 * a surface that mints no token before that surface is a classroom full of
 * people who cannot work.
 */

import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A document id no writer in the repo produces, in a collection that holds
// curriculum content rather than anything about a student.
const PROBE_DOC = '__appcheck_probe_does_not_exist__';
const DEFAULT_ORIGIN = 'https://ar-vet.web.app';
const DEFAULT_COLLECTION = 'subjects';

// The key is registered for the KEYED_HOSTS only. Anywhere else, reCAPTCHA
// refuses and the script would report "no token" for a reason that has
// nothing to do with the app.
const KEYED_HOSTS = ['ar-vet.web.app', 'ar-vet.firebaseapp.com'];

function arg(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    if (i === -1) return fallback;
    const v = process.argv[i + 1];
    // `--requests` with no value must not silently parse to '' and then 0.
    if (v === undefined || v.startsWith('--')) {
        console.error(`--${name} needs a value`);
        process.exit(2);
    }
    return v;
}
const has = (name) => process.argv.includes(`--${name}`);

const origin = arg('origin', DEFAULT_ORIGIN);
const collection = arg('collection', DEFAULT_COLLECTION);
const requests = Number(arg('requests', '30'));
const headed = has('headed');
const verifyOnly = has('verify-only');

if (!Number.isFinite(requests) || requests < 1) {
    console.error('--requests must be a positive number');
    process.exit(2);
}

let host;
try {
    host = new URL(origin).host;
} catch {
    console.error(`--origin is not a URL: ${origin}`);
    process.exit(2);
}
if (!KEYED_HOSTS.includes(host)) {
    console.error(
        `\n  ${host} is not one of the origins the reCAPTCHA key is registered for.\n` +
        `  App Check cannot mint a token there, so this run would report a\n` +
        `  failure that says nothing about the app.\n\n` +
        `  Registered: ${KEYED_HOSTS.join(', ')}\n`);
    process.exit(2);
}

/**
 * Ask the page for an App Check token.
 * Returns presence and expiry only — never the token itself, which is a
 * short-lived credential and has no business in a terminal scrollback.
 */
// Runs IN THE PAGE. Named and top-level rather than inlined into evaluate()
// so it can be lifted and exercised against a stubbed firebase by a unit
// test. The live path cannot be
// reached from CI or from a sandbox, so the page logic would otherwise be the one
// part of the script nothing ever runs until an operator runs it for real.
const PAGE_TOKEN_STATUS = async () => {
        if (typeof firebase === 'undefined') return { ok: false, why: 'firebase SDK absent' };
        if (!firebase.apps || !firebase.apps.length) return { ok: false, why: 'firebase app not initialised' };
        if (typeof firebase.appCheck !== 'function') return { ok: false, why: 'App Check SDK not loaded' };
        if (!window.APP_CHECK_SITE_KEY) return { ok: false, why: 'APP_CHECK_SITE_KEY is empty' };
        try {
            const res = await firebase.appCheck().getToken();
            const token = res && res.token;
            if (!token) return { ok: false, why: 'getToken() returned no token' };
            return {
                ok: true,
                length: token.length,
                expiresInSec: res.expireTimeMillis
                    ? Math.round((res.expireTimeMillis - Date.now()) / 1000)
                    : null,
            };
        } catch (e) {
            return { ok: false, why: String((e && e.message) || e) };
        }
};

async function tokenStatus(page) {
    return page.evaluate(PAGE_TOKEN_STATUS);
}

/**
 * Issue `n` attested reads. The only Firestore verb used is get().
 */
// Runs IN THE PAGE. Same reason as above.
const PAGE_GENERATE = async ({ coll, docId, n }) => {
        const out = { sent: 0, ok: 0, denied: 0, errors: [] };
        if (typeof firebase === 'undefined' || !firebase.apps || !firebase.apps.length) {
            out.errors.push('firebase app not initialised');
            return out;
        }
        const db = firebase.firestore();
        for (let i = 0; i < n; i++) {
            out.sent++;
            try {
                const snap = await db.collection(coll).doc(docId).get();
                // exists:false is the expected and desired outcome — the
                // request crossed the App Check door and read nothing.
                out.ok++;
                if (snap.exists) {
                    out.errors.push('probe doc unexpectedly EXISTS — pick another id');
                    break;
                }
            } catch (e) {
                const code = (e && e.code) || '';
                // A rules denial still crossed the App Check door, which is
                // what is being measured. Counted, not treated as failure.
                if (String(code).includes('permission-denied')) out.denied++;
                else out.errors.push(String((e && e.message) || e));
            }
        }
        return out;
};

async function generate(page, coll, docId, n) {
    return page.evaluate(PAGE_GENERATE, { coll, docId, n });
}

/**
 * Playwright lives in `tests/node_modules`, not at the repo root, so a bare
 * `import '@playwright/test'` from scripts/ dies with ERR_MODULE_NOT_FOUND
 * — a failure already hit once running an operator script
 * from a terminal. Resolve it explicitly, and if it genuinely is not installed,
 * say what to run instead of printing a stack trace.
 *
 * Loaded AFTER the argument checks above on purpose: a typo in a flag should
 * be reported in milliseconds, not after a browser driver loads.
 */
// @playwright/test is CommonJS, so importing it from ESM yields a namespace
// whose ONLY key is `default` — `ns.chromium` is undefined and the failure
// surfaces later as "Cannot read properties of undefined (reading 'launch')",
// nowhere near the import. Take whichever shape is present.
const pickChromium = (ns) => (ns && ns.chromium) || (ns && ns.default && ns.default.chromium);

async function loadChromium() {
    const here = dirname(fileURLToPath(import.meta.url));
    const testsDir = resolve(here, '..', 'tests');
    let ns = null;
    try {
        const require = createRequire(pathToFileURL(resolve(testsDir, 'package.json')));
        ns = await import(pathToFileURL(require.resolve('@playwright/test')).href);
    } catch {
        try {
            ns = await import('@playwright/test');
        } catch { /* reported below */ }
    }
    const chromium = pickChromium(ns);
    if (!chromium) {
        console.error(
            '\n  Playwright is not installed (or exports no chromium).\n\n' +
            '    cd tests && npm ci && npx playwright install chromium\n\n' +
            '  Then re-run this script from anywhere.\n');
        process.exit(2);
    }
    return chromium;
}

const chromium = await loadChromium();
const browser = await chromium.launch({ headless: !headed });
const context = await browser.newContext();
// index.html bounces a direct visitor to the login page once auth resolves.
// The gate is not what is being tested and tearing the page down mid-run
// would lose the Firestore handle, so enter the way a login flow does.
await context.addInitScript(() => {
    try { sessionStorage.setItem('marsvet-entered', '1'); } catch (e) {}
});
const page = await context.newPage();

const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });

let exitCode = 0;
try {
    console.log(`\n  origin      ${origin}`);
    console.log(`  collection  ${collection} (doc ${PROBE_DOC})`);
    console.log(`  requests    ${verifyOnly ? '0 (--verify-only)' : requests}\n`);

    try {
        await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 60000 });
    } catch (err) {
        // Distinguish "the site is unreachable" from "the site is broken".
        // They demand opposite responses, and a raw Playwright stack says
        // neither. A sandbox or corporate proxy resetting the connection is
        // the common case and looks alarming if left unexplained.
        const msg = String((err && err.message) || err);
        console.error(`\n  Could not load ${origin}\n    ${msg.split('\n')[0]}\n`);
        if (/ERR_CONNECTION_RESET|ERR_PROXY|ERR_TUNNEL|ENOTFOUND|ERR_NAME_NOT_RESOLVED/.test(msg)) {
            console.error(
                '  That is a network refusal, not an app failure — this host cannot\n' +
                '  reach the live site. Run it from a machine that can (the same one\n' +
                '  a teacher would use). Nothing about App Check has been measured.\n');
        }
        process.exit(1);
    }
    // App Check activates after firebase.initializeApp(); the SDK and
    // reCAPTCHA load first, so give it a moment rather than racing it.
    await page.waitForFunction(
        () => typeof firebase !== 'undefined' && firebase.apps && firebase.apps.length > 0,
        null, { timeout: 30000 },
    ).catch(() => {});

    const status = await tokenStatus(page);
    if (!status.ok) {
        console.error(`  TOKEN: NO — ${status.why}\n`);
        console.error('  Enforcement must stay OFF. A token here is the whole precondition.');
        exitCode = 1;
    } else {
        console.log(`  TOKEN: yes (${status.length} chars, expires in ${status.expiresInSec}s)`);
    }

    if (!verifyOnly && status.ok) {
        const res = await generate(page, collection, PROBE_DOC, requests);
        console.log(`  SENT:  ${res.sent}   read-ok ${res.ok}   rules-denied ${res.denied}`);
        if (res.errors.length) {
            console.error('  ERRORS:');
            for (const e of [...new Set(res.errors)].slice(0, 5)) console.error(`    ${e}`);
            exitCode = 1;
        }
        if (res.ok + res.denied === 0) {
            console.error('  no request reached Firestore — nothing was measured');
            exitCode = 1;
        }
    }

    if (consoleErrors.length) {
        console.log('\n  page console errors (first 5):');
        for (const e of [...new Set(consoleErrors)].slice(0, 5)) console.log(`    ${e}`);
    }

    if (exitCode === 0) {
        console.log(
            '\n  Now check Console -> App Check -> Firestore.\n' +
            '  Verified should be at or near 100% of the requests just sent.\n' +
            '  Only then: node scripts/app-check.mjs --set ENFORCED\n');
    }
} finally {
    await context.close();
    await browser.close();
}

process.exit(exitCode);
