/**
 * App Check enforcement is a console toggle, not a project.
 *
 * The findings are cross-team writes to pendingSubmissions / teamDrafts /
 * teamDecisions. They cannot be closed in firestore.rules: students sign in
 * ANONYMOUSLY, so no rule can bind a write to a team, and both the teacher
 * dashboard and the student app run per-team queries so `list` cannot be
 * restricted either. App Check is the documented real fix — it attests that a
 * request came from the app rather than from a script holding the public web
 * config, which is exactly the gap rules cannot cover.
 *
 * The client bootstrap already existed (MARSVET_initAppCheck in
 * firebase-config.js, inert with no site key). What was missing was runbook
 * step 3: the App Check SDK loaded SYNCHRONOUSLY and BEFORE firebase-config.js
 * on every page that loads Firebase. The bootstrap lazy-loads it otherwise,
 * which is fine for metrics but leaves the first few requests on each page
 * unverified — and once enforcement is on, unverified means REJECTED. Those
 * are page-load requests, so it would fail exactly where it hurts most.
 *
 * The test exists because the failure mode is silent: a page added later
 * without the tag works perfectly until the day enforcement is enabled, and
 * then breaks for every student on that surface.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AR = resolve(repo, 'ar-app');

/** Every shipped page that loads the Firebase SDK — discovered, not listed. */
function firebasePages() {
    const out = [];
    const scan = (dir, prefix) => {
        for (const f of readdirSync(dir, { withFileTypes: true })) {
            if (f.isDirectory() && f.name === 'analytics') scan(join(dir, f.name), 'analytics/');
            if (!f.isFile() || !f.name.endsWith('.html')) continue;
            const src = readFileSync(join(dir, f.name), 'utf8');
            if (/src="[^"]*\/firebase-app-compat\.js"/.test(src)) out.push([prefix + f.name, src]);
        }
    };
    scan(AR, '');
    assert.ok(out.length >= 9, 'expected at least 9 Firebase pages, found ' + out.length);
    return out;
}

test('every Firebase page loads the App Check SDK', () => {
    // Discovered by scanning, NOT from a hardcoded list — a list would go
    // stale the moment a page is added, which is the failure the test guards.
    for (const [name, src] of firebasePages()) {
        assert.ok(/src="[^"]*firebase-app-check-compat\.js"/.test(src),
            name + ' loads Firebase but not App Check — it will break on enforcement');
    }
});

test('it loads BEFORE firebase-config.js on every page', () => {
    // The bootstrap calls activate() right after initializeApp. If the SDK
    // arrives later, the first requests go out unverified.
    for (const [name, src] of firebasePages()) {
        // Tags, not bare filenames: a comment mentioning firebase-config.js
        // matches too, and the comment the change added sits ABOVE the tag —
        // which made the assertion fail against correct code first time.
        const check = src.search(/src="[^"]*firebase-app-check-compat\.js"/);
        const config = src.search(/src="[^"]*firebase-config\.js"/);
        assert.ok(check !== -1 && config !== -1, name);
        assert.ok(check < config, name + ' loads App Check after firebase-config.js');
    }
});

test('and AFTER firebase-app-compat.js', () => {
    // App Check extends the core SDK; loading it first throws.
    for (const [name, src] of firebasePages()) {
        const app = src.search(/src="[^"]*\/firebase-app-compat\.js"/);
        const check = src.search(/src="[^"]*firebase-app-check-compat\.js"/);
        assert.ok(app !== -1 && check !== -1, name);
        assert.ok(app < check, name + ' loads App Check before the core SDK');
    }
});

test('the SDK version matches the core SDK on each page', () => {
    // A mismatched pair is a runtime error, and pages here do not all have to
    // agree with each other — only with themselves.
    for (const [name, src] of firebasePages()) {
        const app = src.match(/firebasejs\/([0-9.]+)\/firebase-app-compat\.js/);
        const chk = src.match(/firebasejs\/([0-9.]+)\/firebase-app-check-compat\.js/);
        assert.ok(app && chk, name);
        assert.equal(chk[1], app[1], name + ' App Check SDK version differs from the core SDK');
    }
});

/**
 * The bootstrap's body, brace-matched.
 *
 * NOT a byte window. The slice was `cfg.slice(at, at + 1400)`, and the comment
 * explaining the local-host guard pushed `activate(siteKey` past 1400 — so the
 * assertion failed on a change that did not touch what it was asserting.
 */
function bootstrapBody() {
    const cfg = readFileSync(resolve(AR, 'firebase-config.js'), 'utf8');
    const at = cfg.indexOf('window.MARSVET_initAppCheck = function');
    assert.notEqual(at, -1, 'the bootstrap was renamed');
    let depth = 0, i = cfg.indexOf('{', at), inStr = null, inLine = false, inBlock = false;
    for (; i < cfg.length; i++) {
        const c = cfg[i], n = cfg[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && n === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === '/' && n === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'the bootstrap braces did not balance');
    const body = cfg.slice(at, i + 1);
    assert.ok(body.length > 600, 'the extracted bootstrap is suspiciously short');
    return body;
}

test('activation is gated on a site key', () => {
    // With no key the bootstrap must return before doing anything. That was
    // what made it safe to ship ahead of the key, and it is still what makes
    // a mis-deploy harmless rather than noisy.
    const body = bootstrapBody();
    assert.match(body, /if \(!siteKey\) return;/, 'activation must be gated on a site key');
    assert.match(body, /activate\(siteKey/);
});

test('a host that cannot serve the key skips activation', () => {
    // The regression the guard exists for: a reCAPTCHA v3 key is
    // DOMAIN-BOUND, so on 127.0.0.1 it is rejected and logged as an error on
    // every page. That turned the e2e smoke gate red on three pages, which
    // stopped Tests concluding success, which made the deploy workflow SKIP —
    // so the commit that added the key could not ship, and nor could anything
    // behind it.
    const body = bootstrapBody();
    assert.match(body, /CANNOT_SERVE_RECAPTCHA/);
    for (const host of ['localhost', '127.0.0.1']) {
        assert.ok(body.includes(`'${host}'`), `${host} is not treated as unable to serve the key`);
    }
    // And it must be the LAST resort, not a blanket disable: a debug token
    // attests from anywhere, so one being present means go ahead.
    assert.match(body, /!window\.APP_CHECK_DEBUG_TOKEN/,
        'a debug token no longer overrides the local-host skip');
});

test('production hosts are NOT in the skip list', () => {
    // The guard must never be able to disable App Check where it matters.
    //
    // Anchored on the ARRAY, not the whole bootstrap: the comment above it
    // names both production hosts (explaining which domains the key is
    // registered for), so a substring search over the body matched the prose
    // and failed on correct code.
    const body = bootstrapBody();
    const m = body.match(/CANNOT_SERVE_RECAPTCHA\s*=\s*\[([^\]]*)\]/);
    assert.ok(m, 'the skip list is no longer a literal array');
    const hosts = m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '')).filter(Boolean);
    assert.ok(hosts.length >= 2, `the skip list has only ${hosts.length} entries`);
    for (const host of ['ar-vet.web.app', 'ar-vet.firebaseapp.com']) {
        assert.ok(!hosts.includes(host),
            `${host} is in the skip list — production would never attest`);
    }
    // Every entry must be a loopback-ish name. A real domain here would be a
    // silent way to turn App Check off for a whole surface.
    for (const h of hosts) {
        assert.ok(!h.includes('.') || /^(127\.|0\.0\.0\.0)/.test(h),
            `"${h}" is not a loopback host`);
    }
});

test('the ACTIVE site key is the registered one, kept beside it for a one-line rollback', () => {
    // Four states, each change deliberate: unset while the app was
    // unregistered, set once the app was registered, unset again when the
    // exchange turned out to answer 403 with reCAPTCHA reporting zero
    // requests (an activated key that cannot mint a token protects nothing —
    // enforcement is off — while making every Firestore request wait on a
    // retrying failure first), and set again on 2026-11-19 once a real browser
    // on the live origin got a token after the secret was pasted again.
    const cfg = readFileSync(resolve(AR, 'firebase-config.js'), 'utf8');
    const active = cfg.match(/APP_CHECK_SITE_KEY\s*=\s*window\.APP_CHECK_SITE_KEY\s*\|\|\s*'([^']*)'/);
    assert.ok(active, 'the site key line moved');
    const parked = cfg.match(/APP_CHECK_SITE_KEY_PARKED\s*=\s*'([^']*)'/);
    assert.ok(parked, 'the registered key must stay beside it, so a rollback is one line');
    assert.match(parked[1], /^6L[A-Za-z0-9_-]{30,}$/,
        'a reCAPTCHA v3 site key starts with 6L and is ~40 chars');
    assert.equal(active[1], parked[1], 'the live key must be the registered one');
    // And the reason has to travel with the code, not only with the test.
    assert.match(cfg, /TOKEN: yes/,
        'firebase-config.js must state the one condition that re-enables it');
});

test('no reCAPTCHA SECRET key was committed alongside it', () => {
    // The site key is public and belongs here. Its pair authorises token
    // verification and belongs only in the Firebase Console. They look alike
    // enough (both `6L…`) that pasting the wrong one is a live risk, and the
    // secret would then be in git history forever.
    const cfg = readFileSync(resolve(AR, 'firebase-config.js'), 'utf8');
    assert.ok(!/SECRET_KEY|secretKey|RECAPTCHA_SECRET/i.test(cfg),
        'something secret-shaped is named in the client config');
    // Exactly one distinct 6L… value: the site key, which appears twice (the
    // active line and the copy beside it for a one-line rollback). A second
    // VALUE would mean the secret was pasted in beside it.
    const keys = new Set(cfg.match(/'6L[A-Za-z0-9_-]{30,}'/g) || []);
    assert.equal(keys.size, 1,
        `expected exactly one reCAPTCHA key value, found ${keys.size}`);
});

test('every Firebase page loads the App Check SDK synchronously', () => {
    // A page that lazy-loads it lets its first requests go out untokenised.
    // Those count as "unverified" in the Console, and the gate before
    // enforcing is "verified ≈ 100%" — so one lazy page holds the whole
    // rollout below the bar. teacher-dashboard/index.html was the last one.
    const pages = readdirSync(AR, { recursive: true })
        .filter((p) => typeof p === 'string' && p.endsWith('.html'))
        .filter((p) => readFileSync(resolve(AR, p), 'utf8').includes('firebase-app-compat.js'));
    assert.ok(pages.length >= 10, `only ${pages.length} Firebase pages found`);
    for (const p of pages) {
        assert.match(readFileSync(resolve(AR, p), 'utf8'),
            /<script src="https:\/\/www\.gstatic\.com\/firebasejs\/9\.22\.0\/firebase-app-check-compat\.js" integrity="sha384-[^"]+" crossorigin="anonymous"><\/script>/,
            `${p} loads Firebase but not the App Check SDK`);
    }
});

test('the debug-token path for CI is still wired', () => {
    // reCAPTCHA cannot run headless, so without the debug token the e2e job
    // breaks the day enforcement is enabled.
    const cfg = readFileSync(resolve(AR, 'firebase-config.js'), 'utf8');
    assert.match(cfg, /APP_CHECK_DEBUG_TOKEN/);
    assert.match(cfg, /FIREBASE_APPCHECK_DEBUG_TOKEN/);
});
