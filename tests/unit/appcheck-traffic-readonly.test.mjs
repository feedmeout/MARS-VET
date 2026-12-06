/**
 * The App Check traffic generator must stay READ-ONLY.
 *
 * The study's subjects are minors. "Fake traffic" must never become
 * "fake data": a generator that seeded plausible-looking rows into the research
 * collections would corrupt the dataset it exists to protect, and afterwards
 * nothing downstream could tell the seeded rows from the real ones. There is no
 * cleanup pass that fixes that, because there is no way to identify what to
 * clean.
 *
 * So the property is asserted rather than intended. The only Firestore verb the
 * script may use is `get()`, the probe document must be one no writer produces,
 * and the collection must hold curriculum content rather than anything about a
 * student.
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
const SRC = read('scripts/appcheck-traffic.mjs');

/** Code only — the doc comment names the writes it is promising not to do. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('the traffic generator uses no Firestore write verb', () => {
    const body = code(SRC);
    // Every mutating call the compat SDK offers.
    for (const verb of ['set', 'add', 'update', 'delete', 'commit', 'batch',
                        'runTransaction', 'setDoc', 'addDoc', 'updateDoc',
                        'deleteDoc', 'writeBatch']) {
        assert.ok(!new RegExp(`\\.${verb}\\s*\\(`).test(body),
            `appcheck-traffic.mjs calls .${verb}() — it must only read`);
    }
    // And the one it does use is present, so the check is not vacuous by
    // the whole Firestore call being gone.
    assert.match(body, /\.doc\(docId\)\.get\(\)/,
        'the read probe must still be there');
});

test('the probe document is one no writer produces', () => {
    const body = code(SRC);
    const m = body.match(/const PROBE_DOC = '([^']+)'/);
    assert.ok(m, 'PROBE_DOC must be declared');
    const id = m[1];
    assert.match(id, /^__/, 'the probe id must be visibly reserved');
    assert.ok(id.length > 12, 'and not something a real id could collide with');
    // Nothing in the app may write the probe id.
    for (const rel of ['ar-app/app.js', 'ar-app/js/pseudonymised-ids.js',
                       'ar-app/js/session-lock.js', 'ar-app/index.html']) {
        assert.ok(!read(rel).includes(id), `${rel} references the probe id`);
    }
});

test('the default collection holds no student data', () => {
    const body = code(SRC);
    const m = body.match(/const DEFAULT_COLLECTION = '([^']+)'/);
    assert.ok(m, 'DEFAULT_COLLECTION must be declared');
    const coll = m[1];
    // Every collection the erasure cascade covers is, by definition, one that
    // carries something about a learner. The probe target must not be one.
    const cascade = read('scripts/process-deletion-requests.mjs');
    assert.ok(!new RegExp(`collection: '${coll}'`).test(cascade),
        `${coll} is in the erasure cascade — it carries learner data`);
    assert.ok(!/UID_KEYED = \[[^\]]*'\s*students\s*'/.test(`UID_KEYED = ['${coll}']`),
        'and must not be a uid-keyed identity collection');
    assert.equal(coll, 'subjects', 'curriculum content, deliberately');
});

test('it refuses an origin the reCAPTCHA key is not registered for', () => {
    // The key is domain-bound. Run anywhere else and the script reports "no
    // token" for a reason that says nothing about the app — which reads as
    // "App Check is broken, do not enforce" and would stall the rollout on a
    // measurement error.
    const body = code(SRC);
    assert.match(body, /KEYED_HOSTS\s*=\s*\['ar-vet\.web\.app', 'ar-vet\.firebaseapp\.com'\]/);
    assert.match(body, /if \(!KEYED_HOSTS\.includes\(host\)\)/,
        'the origin must be checked before launching a browser');
    // Both hosts matter: firebaseapp.com is the authDomain, so the sign-in
    // redirect runs there.
    assert.match(read('ar-app/firebase-config.js'), /authDomain:\s*["']ar-vet\.firebaseapp\.com["']/);
});

test('the token itself is never printed', () => {
    // It is a short-lived credential; a terminal scrollback, a CI log and a
    // screenshot are all places it should not end up.
    const body = code(SRC);
    assert.ok(!/console\.log\([^)]*\btoken\b[^)]*\)/.test(body.replace(/TOKEN:/g, '')),
        'the token value must not be logged');
    assert.match(body, /length: token\.length/,
        'only its shape may be reported');
});

test('a flag given no value is refused rather than parsed as zero', () => {
    // `--requests` with nothing after it parsed to '' and then Number('') === 0,
    // which sails past a `> 0` check in exactly the way that bit app-check.mjs.
    const body = code(SRC);
    assert.match(body, /if \(v === undefined \|\| v\.startsWith\('--'\)\)/,
        'a missing flag value must be an error, not an empty string');
});

// =====================================================================
// The page-context logic, exercised.
//
// Everything above is structural. The two functions that actually decide
// "is App Check working?" run INSIDE the browser, against the live site —
// which neither CI nor a sandbox can reach. Left inline in page.evaluate()
// they would be the one part of the script that nothing ever runs until an
// operator runs it for real, on the day it matters.
//
// So they are named, top-level, and lifted here and run against a stubbed
// firebase. Every global they consult is supplied; a missing one would throw
// inside the function and could be mistaken for the failure being tested.
// =====================================================================

import vm from 'node:vm';

/**
 * Brace-match a function out of the source, skipping strings AND comments.
 *
 * `openAt` locates the BODY brace. It is a parameter because
 * `const F = async ({ a, b }) => {` opens its first brace in the DESTRUCTURING
 * pattern, not the body — matching from there balances on the parameter object
 * and silently returns a truncated slice that then fails to parse.
 */
function lift(src, signature, openAt = (s, from) => s.indexOf('{', from)) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = openAt(src, start);
    assert.notEqual(open, -1, `${signature} body brace not found`);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/** Run one of the PAGE_* functions with a supplied `firebase` and `window`. */
function pageFn(name, { firebase, window: win = {} } = {}) {
    // Anchor on the arrow, so a destructured parameter list is skipped.
    const body = lift(SRC, `const ${name} = async `,
        (src, from) => src.indexOf('=> {', from) + 3);
    const ctx = { firebase, window: win, Date, Math, String, JSON, console };
    vm.createContext(ctx);
    vm.runInContext(`${body};\nthis.__fn = ${name};`, ctx);
    return ctx.__fn;
}

const okFirebase = (over = {}) => ({
    apps: [{}],
    appCheck: () => ({
        getToken: async () => ({ token: 'x'.repeat(120), expireTimeMillis: Date.now() + 1800000 }),
    }),
    firestore: () => ({
        collection: () => ({ doc: () => ({ get: async () => ({ exists: false }) }) }),
    }),
    ...over,
});

test('token status: every not-working case names itself', async () => {
    // A bare "no token" tells an operator nothing about what to fix, and the
    // decision it feeds — whether to enforce — is one that takes a classroom
    // offline if taken wrongly.
    const cases = [
        [{ firebase: undefined }, /SDK absent/],
        [{ firebase: { apps: [] } }, /not initialised/],
        [{ firebase: { apps: [{}] } }, /App Check SDK not loaded/],
        [{ firebase: okFirebase(), window: {} }, /SITE_KEY is empty/],
        [{ firebase: okFirebase({ appCheck: () => ({ getToken: async () => ({}) }) }),
          window: { APP_CHECK_SITE_KEY: 'k' } }, /returned no token/],
        [{ firebase: okFirebase({ appCheck: () => ({ getToken: async () => { throw new Error('recaptcha refused'); } }) }),
          window: { APP_CHECK_SITE_KEY: 'k' } }, /recaptcha refused/],
    ];
    for (const [env, why] of cases) {
        const res = await pageFn('PAGE_TOKEN_STATUS', env)();
        assert.equal(res.ok, false);
        assert.match(res.why, why);
    }
});

test('token status: a real token reports shape, never the value', async () => {
    const res = await pageFn('PAGE_TOKEN_STATUS',
        { firebase: okFirebase(), window: { APP_CHECK_SITE_KEY: 'k' } })();
    assert.equal(res.ok, true);
    assert.equal(res.length, 120);
    assert.ok(res.expiresInSec > 1700 && res.expiresInSec <= 1800);
    assert.ok(!JSON.stringify(res).includes('x'.repeat(20)),
        'the token value must not travel back out of the page');
});

test('traffic: a rules denial counts as a request, not a failure', async () => {
    // App Check verification happens at the API front door, BEFORE rules. A
    // permission-denied read still crossed it, which is the thing being
    // measured — treating it as failure would report a working App Check as
    // broken and stall the rollout.
    const denied = okFirebase({
        firestore: () => ({
            collection: () => ({ doc: () => ({ get: async () => {
                const e = new Error('Missing or insufficient permissions.');
                e.code = 'permission-denied';
                throw e;
            } }) }),
        }),
    });
    const res = await pageFn('PAGE_GENERATE', { firebase: denied })(
        { coll: 'subjects', docId: '__p__', n: 4 });
    assert.equal(res.sent, 4);
    assert.equal(res.denied, 4);
    // NOT deepEqual against []: res.errors is built in the vm context, whose
    // Array has a different prototype, and strict deep-equality counts that as
    // a difference. Assert the property, not the object identity.
    assert.equal(res.errors.length, 0, res.errors.join('; '));
});

test('traffic: the happy path is exists:false, and it is counted', async () => {
    const res = await pageFn('PAGE_GENERATE', { firebase: okFirebase() })(
        { coll: 'subjects', docId: '__p__', n: 7 });
    assert.equal(res.sent, 7);
    assert.equal(res.ok, 7);
    assert.equal(res.errors.length, 0, res.errors.join('; '));
});

test('traffic: a probe doc that EXISTS stops the run', async () => {
    // The safety argument is "the probe reads nothing". If the sentinel id ever
    // collides with a real document that argument is void, so it must halt
    // rather than quietly read a real row `n` times.
    const collides = okFirebase({
        firestore: () => ({
            collection: () => ({ doc: () => ({ get: async () => ({ exists: true }) }) }),
        }),
    });
    const res = await pageFn('PAGE_GENERATE', { firebase: collides })(
        { coll: 'subjects', docId: '__p__', n: 10 });
    assert.equal(res.sent, 1, 'it must stop on the first hit, not run all 10');
    assert.match(res.errors[0], /unexpectedly EXISTS/);
});

test('traffic: no firebase means an honest zero, not a crash', async () => {
    const res = await pageFn('PAGE_GENERATE', { firebase: undefined })(
        { coll: 'subjects', docId: '__p__', n: 3 });
    assert.equal(res.sent, 0);
    assert.match(res.errors[0], /not initialised/);
});
