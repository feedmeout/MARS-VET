/**
 * `scripts/app-check.mjs` — the guard on the most dangerous switch in the
 * project.
 *
 * ── What the switch does ──────────────────────────────────────────────────
 *
 * App Check enforcement rejects every Firestore request that arrives without
 * a valid App Check token. It is the only remaining protection for
 * `pendingSubmissions`, `teamDrafts` and `teamDecisions` — three collections
 * of students' in-progress writing that rules cannot close, because students
 * are anonymous and per-team listeners mean `list` cannot be narrowed either
 * (the anonymous-student writes, confirmed against production by
 * tests/audit-production-rules.mjs on every rules deploy).
 *
 * ── Why it needs a guard ──────────────────────────────────────────────────
 *
 * The app mints tokens only when `APP_CHECK_SITE_KEY` is set;
 * `MARSVET_initAppCheck()` returns immediately on an empty one. Enforcing
 * while the LIVE bundle has no key rejects every request from every student
 * and teacher, at once, with no partial failure to notice first — during a
 * study, with minors, mid-lesson.
 *
 * The pre-flight therefore reads the SERVED `firebase-config.js`, not the
 * repo's. Those are different questions, and the project has already paid
 * for confusing them: three security fixes sat green on `main` for six hours
 * while production served the previous build.
 *
 * ── What the tests do NOT do ──────────────────────────────────────────────
 *
 * They never authenticate and never call the App Check API. Importing the
 * script must not do either — that is itself one of the assertions.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseArgs, repoSiteKey, MODES, SERVICES } from '../../scripts/app-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const SRC = read('scripts/app-check.mjs');
const CONFIG = read('ar-app/firebase-config.js');
const DOC = read('docs/APPCHECK.md');

// ---------------------------------------------------------------------------
// Importing must be inert.
// ---------------------------------------------------------------------------

test('importing the script does not authenticate or touch the project', () => {
    // The import at the top of the file already proves it — a module that
    // minted a token and PATCHed enforcement on import would have done so
    // before the first test ran. The test pins the guard that keeps it true.
    assert.match(SRC, /import\.meta\.url === pathToFileURL\(process\.argv\[1\]\)\.href/,
        'the script would run its API pass on import');
});

// ---------------------------------------------------------------------------
// The argument parser — the first place a typo could become an outage.
// ---------------------------------------------------------------------------

test('only the three real enforcement modes are accepted', () => {
    assert.deepEqual(MODES, ['OFF', 'UNENFORCED', 'ENFORCED']);
    for (const mode of MODES) {
        assert.equal(parseArgs(['--set', mode.toLowerCase()]).set, mode,
            'case should not decide whether a mode is valid');
    }
});

test('a mistyped mode is rejected, not silently ignored', () => {
    // `--set ENFORCE` (no D) must not fall through to "no change requested"
    // and print a reassuring status. It must stop.
    assert.throws(() => parseArgs(['--set', 'ENFORCE']), /must be one of/);
    assert.throws(() => parseArgs(['--set', 'ON']), /must be one of/);
    assert.throws(() => parseArgs(['--set']), /must be one of/);
});

test('an unknown flag stops the run', () => {
    // A typo'd guard flag must never be discarded — `--fore` silently ignored
    // while `--set ENFORCED` is honoured is the worst possible parse.
    assert.throws(() => parseArgs(['--fore']), /unknown argument/);
    assert.throws(() => parseArgs(['--set', 'OFF', '--forse']), /unknown argument/);
});

test('the default target is Firestore, and --force is off unless asked', () => {
    const a = parseArgs([]);
    assert.equal(a.set, null, 'a bare run must change nothing');
    assert.equal(a.force, false);
    assert.equal(SERVICES[0], 'firestore.googleapis.com',
        'the default service is not the one that holds student writing');
});

// ---------------------------------------------------------------------------
// The site-key readers, and the state they currently report.
// ---------------------------------------------------------------------------

test('repoSiteKey reads the real config, and reports the registered key', () => {
    // Fourth state, and each move fired the assertion below on purpose: `=== ''`
    // while the app was unregistered, a shape check once the app was
    // registered, back to `=== ''` when the exchange turned out to answer 403
    // with reCAPTCHA reporting zero requests, and a shape check again on
    // 2026-11-19, once a real browser on the live origin got a token.
    //
    // Restoring the key does not open enforcement: `--set ENFORCED` pre-flights
    // on the DEPLOYED key (the next case), and the decision to enforce still
    // waits for a week of Console metrics close to 100% verified.
    const key = repoSiteKey();
    assert.notEqual(key, null, 'the site key line moved — the reader is now blind');
    assert.match(key, /^6L[A-Za-z0-9_-]{30,}$/, 'the repo key is not a reCAPTCHA v3 site key');
});

test('the guard still refuses while the key is not LIVE', () => {
    // The distinction the whole script turns on, restated now that the repo
    // key is set: a committed key mints nothing until it is served. The
    // pre-flight must keep reading production, or the day the key landed
    // would have looked like the day it was safe to enforce.
    const at = SRC.indexOf('async function liveSiteKeyConfigured');
    assert.notEqual(at, -1);
    const body = SRC.slice(at, SRC.indexOf('function repoSiteKey', at));
    assert.match(body, /fetch\(`\$\{LIVE\}\/firebase-config\.js`/);
    assert.ok(!/repoSiteKey\(\)/.test(body),
        'the pre-flight now consults the repo, which proves nothing about production');
});

test('the bootstrap really does no-op on an empty key', () => {
    // The whole reason an empty key means "mints nothing". If the early
    // return goes, the guard is protecting against the wrong thing.
    const at = CONFIG.indexOf('window.MARSVET_initAppCheck = function');
    assert.notEqual(at, -1, 'the bootstrap was renamed');
    const body = CONFIG.slice(at, CONFIG.indexOf('\n};', at));
    assert.match(body, /if \(!siteKey\) return;/,
        'an empty site key no longer short-circuits activation');
});

test('the pre-flight reads the LIVE bundle, not the repo', () => {
    // A repo-only check would happily enforce against a deployment that
    // cannot answer. The whole session turned on the repo-versus-live distinction.
    const at = SRC.indexOf('async function liveSiteKeyConfigured');
    assert.notEqual(at, -1);
    const body = SRC.slice(at, SRC.indexOf('\n}', SRC.indexOf('return { ok: true', at)));
    assert.match(body, /fetch\(`\$\{LIVE\}\/firebase-config\.js`/,
        'the pre-flight is not fetching the served config');
    assert.ok(!/readFileSync/.test(body),
        'the pre-flight is reading the repo, which proves nothing about production');
});

test('an unreachable live site is treated as NOT configured', () => {
    // Fail closed. "Could not check" must never authorise the change that
    // takes the app down — the same rule the deployment audits follow.
    const at = SRC.indexOf('async function liveSiteKeyConfigured');
    const body = SRC.slice(at, SRC.indexOf('function repoSiteKey', at));
    assert.match(body, /return \{ ok: false, why: `could not reach/);
    assert.match(body, /return \{ ok: false, why: `could not fetch/);
    assert.match(body, /return \{ ok: false, why: 'the served firebase-config\.js has an EMPTY/);
});

// ---------------------------------------------------------------------------
// The refusal itself.
// ---------------------------------------------------------------------------

test('ENFORCED is refused when the live key is empty', () => {
    // The condition carries `&& !args.force` since the escape hatch was made
    // real (app-check-force.test.mjs); the anchor follows it.
    const at = SRC.indexOf("if (args.set === 'ENFORCED' && !live.ok && !args.force)");
    assert.notEqual(at, -1, 'the refusal is gone');
    const block = SRC.slice(at, SRC.indexOf('// ── apply', at));
    assert.match(block, /REFUSING to enable enforcement/);
    assert.match(block, /process\.exit\(1\)/, 'it warns instead of stopping');
    // And it tells the operator what to do instead, in order.
    assert.match(block, /reCAPTCHA v3 site key/);
    assert.match(block, /--set UNENFORCED/);
    assert.match(block, /verified ≈ 100%/);
});

test('OFF and UNENFORCED are never blocked', () => {
    // The guard exists to prevent an outage, not to prevent a rollback. If
    // `--set OFF` could be refused, the fastest recovery from a bad enforce
    // would be gated behind the same check that is failing.
    // The condition carries `&& !args.force` since the escape hatch was made
    // real (app-check-force.test.mjs); the anchor follows it.
    const at = SRC.indexOf("if (args.set === 'ENFORCED' && !live.ok && !args.force)");
    // Assert the anchor BEFORE slicing on it. A missed indexOf returns -1,
    // `slice(-1, …)` yields a one-character string, and both negative checks
    // below then pass having read nothing — which is exactly what happened
    // when a mutant widened the guard condition to gate `OFF` as well.
    assert.notEqual(at, -1, 'the guard condition was rewritten — re-check what it now gates');
    const end = SRC.indexOf('// ── apply', at);
    assert.ok(end > at, 'the guard block could not be delimited');
    const block = SRC.slice(at, end);
    assert.ok(block.length > 200, 'the extracted guard block is suspiciously short');
    assert.ok(!/args\.set === 'OFF'/.test(block), 'rollback is gated');
    assert.ok(!/args\.set === 'UNENFORCED'/.test(block), 'monitoring mode is gated');
});

test('--force is available but says what it is doing', () => {
    // Escape hatches are fine. Silent ones are not.
    assert.match(SRC, /--force: enforcing with NO live site key\. Expect total outage\./);
});

test('a permission failure is explained, not just printed', () => {
    // The deploy service account can very plausibly read the switch and not write
    // it. "PERMISSION_DENIED" alone sends someone hunting in the wrong place.
    assert.match(SRC, /firebaseappcheck\.services\.update \(roles\/firebase\.admin\)/);
    assert.match(SRC, /Hosting\/rules deploy service account usually does NOT have it/);
});

// ---------------------------------------------------------------------------
// It agrees with the document it points at.
// ---------------------------------------------------------------------------

test('the script and docs/APPCHECK.md describe the same rollout order', () => {
    // Two sets of instructions that drift is how a step gets skipped.
    assert.match(DOC, /do not enable Console enforcement until the App Check metrics show/i);
    assert.match(SRC, /APPCHECK\.md/, 'the script does not point at the document');
    assert.match(SRC, /site key, deploy, days of clean metrics/,
        'the script summarises a different order from the document');
});

test('the API shape is the one the script actually calls', () => {
    // Verified against the live discovery doc when the pin landed:
    // projects.services.patch, PATCH v1/{+name}, enforcementMode
    // ∈ OFF|UNENFORCED|ENFORCED. Pinned so a rewrite cannot quietly target
    // a different field.
    assert.match(SRC, /firebaseappcheck\.googleapis\.com\/v1/);
    assert.match(SRC, /\?updateMask=enforcementMode/,
        'a PATCH without the update mask can rewrite fields nobody asked about');
    assert.match(SRC, /call\('PATCH'/);
    assert.match(SRC, /call\('GET'/);
});

// ---------------------------------------------------------------------------
// Cross-platform. The script has to run from Windows cmd.exe.
// ---------------------------------------------------------------------------

test('the gcloud fallback works on Windows, where gcloud is a .CMD', () => {
    // execFileSync does not consult PATHEXT, so `execFileSync('gcloud', …)`
    // throws a bare ENOENT on every Windows machine that HAS gcloud installed
    // and working — and the operator is told "no credentials", which sends
    // them to fix something that is not broken.
    const at = SRC.indexOf('function tokenFromGcloud');
    assert.notEqual(at, -1, 'the gcloud fallback is gone');
    const body = SRC.slice(at, SRC.indexOf('\n}', at));
    assert.match(body, /shell: process\.platform === 'win32'/,
        'the gcloud fallback cannot resolve gcloud.CMD on Windows');
});

test('nothing from argv or env reaches a shelled-out command', () => {
    // `shell: true` is only safe while the command and its arguments stay
    // fixed literals. If either ever became interpolated, the gcloud call
    // would be a command-injection seam on a script that changes production
    // security settings.
    const at = SRC.indexOf('function tokenFromGcloud');
    const body = SRC.slice(at, SRC.indexOf('\n}', at));
    assert.match(body, /execFileSync\('gcloud', \['auth', 'print-access-token'\]/,
        'the gcloud invocation is no longer a fixed literal');
    assert.ok(!/\$\{/.test(body), 'a template interpolation reached the shelled command');
});
