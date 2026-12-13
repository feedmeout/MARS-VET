/**
 * The Firebase SDK is self-hosted, pinned and loaded with Subresource Integrity.
 *
 * Every page that uses Firebase loads the compat SDK by <script> tag, and that
 * code runs with the app's full privileges: the signed-in teacher's or admin's
 * session, every read the rules allow them. The files are served from
 * ar-app/vendor/firebase/<version>/, copied byte for byte from the firebase
 * package that tests/package.json pins (scripts/vendor-firebase.mjs, which also
 * compared them with www.gstatic.com/firebasejs/<version>/ when they were
 * vendored: identical). Pinned here:
 *   - one vendored version, the exact version tests/package.json pins, and the
 *     same version on every tag and in firebase-config.js;
 *   - manifest.json holds each file's SHA-384, and the files on disk match it
 *     (and match the installed npm package, when it is installed);
 *   - every SDK tag carries its file's hash as integrity, and no page loads the
 *     SDK from a CDN; the two SDKs loaded on demand (App Check, Storage) set the
 *     same hash;
 *   - every vendored build parses as ES2020 and uses no BigInt, the floor of
 *     the browsers the app supports (Safari 13.1 / iOS 13.4, the floor of its
 *     own code). From 12.15.0 the Firestore build needs ES2022 (public static
 *     class fields) and later adds BigInt literals, so the pin stays at
 *     12.14.0 until the supported browsers are raised on purpose;
 *   - the old SDK the emulator upgrade test serves (tests/e2e/fixtures/
 *     firebase-sdk/9.22.0) is the published 9.22.0 build: the hashes below were
 *     on the pages' gstatic tags until the SDK was vendored.
 *
 * Changing the SDK version: follow the steps at the top of
 * scripts/vendor-firebase.mjs; this test names whatever was missed.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, tokenizer } from 'acorn';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AR = resolve(repo, 'ar-app');
const VENDOR = resolve(AR, 'vendor/firebase');
const rel = (p) => relative(repo, p).split('\\').join('/');
const sha384 = (p) => 'sha384-' + createHash('sha384').update(readFileSync(p)).digest('base64');

const VERSIONS = readdirSync(VENDOR).filter((n) => statSync(join(VENDOR, n)).isDirectory());
const VERSION = VERSIONS[0];
const DIR = join(VENDOR, VERSION || '');
const MANIFEST = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));

// The compat builds the pages use: four by tag on every Firebase page,
// Storage on demand from firebase-config.js.
const BUILDS = ['firebase-app-compat.js', 'firebase-app-check-compat.js', 'firebase-auth-compat.js',
    'firebase-firestore-compat.js', 'firebase-storage-compat.js'];

function pages(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (name === 'vendor' || name === 'node_modules' || name.startsWith('.')) continue;
        if (statSync(p).isDirectory()) out.push(...pages(p));
        else if (/\.html$/.test(name)) out.push(p);
    }
    return out;
}

test('one vendored version, the exact version tests/package.json pins', () => {
    assert.deepEqual(VERSIONS.length, 1, `one version folder under vendor/firebase, found ${VERSIONS.join(', ')}`);
    const pkg = JSON.parse(readFileSync(resolve(repo, 'tests/package.json'), 'utf8'));
    assert.equal(pkg.devDependencies.firebase, VERSION, 'tests/package.json pins firebase to exactly the vendored version');
    const lock = JSON.parse(readFileSync(resolve(repo, 'tests/package-lock.json'), 'utf8'));
    assert.equal(lock.packages['node_modules/firebase'].version, VERSION, 'and the lock holds it');
    assert.equal(MANIFEST.package, 'firebase');
    assert.equal(MANIFEST.version, VERSION);
    assert.ok(MANIFEST.from.includes(lock.packages['node_modules/firebase'].integrity),
        'the manifest names the registry integrity of the package it was copied from');
});

test('the files on disk are the files the manifest lists, with its hashes', () => {
    assert.deepEqual(Object.keys(MANIFEST.files).sort(), [...BUILDS].sort(), 'the builds the pages use, no more');
    const onDisk = readdirSync(DIR).filter((f) => f !== 'manifest.json').sort();
    assert.deepEqual(onDisk, Object.keys(MANIFEST.files).sort(), `only the listed builds in ${rel(DIR)}`);
    for (const [f, h] of Object.entries(MANIFEST.files)) {
        assert.match(h, /^sha384-[A-Za-z0-9+/]{64}$/, `${f}: a SHA-384 in SRI form`);
        assert.equal(sha384(join(DIR, f)), h, `${rel(join(DIR, f))} differs from its manifest hash`);
    }
    assert.match(readFileSync(join(VENDOR, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/, 'the licence ships with the code');
});

test('and they are byte for byte the installed npm package', (t) => {
    const nm = resolve(repo, 'tests/node_modules/firebase');
    if (!existsSync(join(nm, 'package.json'))) return t.skip('tests/node_modules is not installed');
    assert.equal(JSON.parse(readFileSync(join(nm, 'package.json'), 'utf8')).version, VERSION);
    for (const f of Object.keys(MANIFEST.files)) {
        assert.equal(sha384(join(nm, f)), MANIFEST.files[f], `${f} differs from tests/node_modules/firebase/${f}`);
    }
});

test('every vendored build parses at the app\'s browser floor: ES2020, no BigInt', () => {
    // Safari 13.1 / iOS 13.4 parse ES2020 syntax but have no BigInt (Safari
    // 14). A build that fails here is a script those devices refuse whole:
    // Firestore's, from 12.15.0, would leave every page without Firestore.
    for (const f of BUILDS) {
        const src = readFileSync(join(DIR, f), 'utf8');
        assert.doesNotThrow(() => parse(src, { ecmaVersion: 2020, sourceType: 'script' }),
            `${f} does not parse as ES2020: check the supported browsers before raising the firebase pin`);
        let bigint = 0;
        for (const t of tokenizer(src, { ecmaVersion: 2022 })) if (typeof t.value === 'bigint') bigint++;
        assert.equal(bigint, 0, `${f}: BigInt literals, which Safari before 14 cannot parse`);
        assert.ok(!/\bBigInt\b/.test(src), `${f}: uses BigInt, which Safari before 14 does not have`);
    }
});

test('every Firebase SDK <script> tag loads the vendored file with its hash, and none loads a CDN', () => {
    let tags = 0;
    const perPage = {};
    for (const file of pages(AR)) {
        const src = readFileSync(file, 'utf8');
        assert.doesNotMatch(src, /firebasejs\//, `${rel(file)}: loads the SDK from a CDN`);
        for (const m of src.matchAll(/<script\b[^>]*\bsrc="([^"]*vendor\/firebase\/[^"]*)"[^>]*>/g)) {
            const tag = m[0];
            const ref = /^((?:\.\.\/)*)vendor\/firebase\/([^/]+)\/([^/"]+)$/.exec(m[1]);
            assert.ok(ref, `${rel(file)}: ${m[1]} (vendor/firebase/<version>/<file>, relative like the page's other scripts)`);
            const depth = rel(file).split('/').length - 2;
            assert.equal(ref[1], '../'.repeat(depth), `${rel(file)}: ${m[1]} resolves from the page's folder`);
            assert.equal(ref[2], VERSION, `${rel(file)}: ${ref[3]} from version ${ref[2]}, not ${VERSION}`);
            assert.ok(MANIFEST.files[ref[3]], `${rel(file)}: ${ref[3]} is not vendored`);
            assert.ok(tag.includes(` integrity="${MANIFEST.files[ref[3]]}"`), `${rel(file)}: ${ref[3]} without its integrity hash`);
            assert.ok(!/\b(async|defer)\b/.test(tag), `${rel(file)}: ${ref[3]} must stay synchronous`);
            tags++;
            (perPage[rel(file)] = perPage[rel(file)] || []).push(ref[3]);
        }
    }
    assert.ok(tags >= 38, `only ${tags} SDK tags found`);
    for (const [page, files] of Object.entries(perPage)) {
        assert.equal(files[0], 'firebase-app-compat.js', `${page}: the app build first`);
        assert.ok(files.includes('firebase-app-check-compat.js'), `${page}: App Check by tag (docs/APPCHECK.md, step 3)`);
    }
});

test('the SDKs loaded on demand use the vendored files with the same hashes', () => {
    const cfg = readFileSync(resolve(AR, 'firebase-config.js'), 'utf8');
    const esc = (s) => s.replace(/[.+/]/g, '\\$&');
    assert.match(cfg, new RegExp(`window\\.APP_CHECK_SDK_URL = '/vendor/firebase/${esc(VERSION)}/firebase-app-check-compat\\.js';`));
    assert.match(cfg, new RegExp(`window\\.APP_CHECK_SDK_INTEGRITY = '${esc(MANIFEST.files['firebase-app-check-compat.js'])}';`));
    assert.match(cfg, new RegExp(`window\\.STORAGE_SDK_URL = '/vendor/firebase/${esc(VERSION)}/firebase-storage-compat\\.js';`));
    assert.match(cfg, new RegExp(`window\\.STORAGE_SDK_INTEGRITY = '${esc(MANIFEST.files['firebase-storage-compat.js'])}';`));
    assert.match(cfg, /s\.src = window\.APP_CHECK_SDK_URL;\s*s\.integrity = window\.APP_CHECK_SDK_INTEGRITY;/);
    assert.match(cfg, /s\.src = window\.STORAGE_SDK_URL;\s*s\.integrity = window\.STORAGE_SDK_INTEGRITY;/);
    assert.doesNotMatch(cfg, /gstatic\.com\/firebasejs/);
});

test('the vendored files are cached for a year, as immutable', () => {
    const fb = JSON.parse(readFileSync(resolve(repo, 'firebase.json'), 'utf8'));
    const headers = fb.hosting.headers;
    const i = headers.findIndex((h) => h.source === '/vendor/firebase/**');
    assert.notEqual(i, -1, 'a header rule for /vendor/firebase/**');
    assert.deepEqual(headers[i].headers, [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);
    // Hosting applies matching rules in order, so it must come after the
    // no-cache rules for every .js and .json file.
    assert.ok(i > headers.findIndex((h) => h.source === '**/*.js'), 'after the **/*.js rule');
    assert.ok(i > headers.findIndex((h) => h.source === '**/*.json'), 'after the **/*.json rule');
});

test('the old SDK of the upgrade test is the published 9.22.0 build', () => {
    // On every page's gstatic tag until the SDK was vendored, checked then
    // against gstatic and the firebase@9.22.0 npm package.
    const PUBLISHED = {
        'firebase-app-compat.js': 'sha384-ViccRjS0k/lvYsrtaKXk+ES61/4PAZlFI/mPHmLC1YWzK0AIbXbI5ZXDzcm3F8gH',
        'firebase-auth-compat.js': 'sha384-+/4lqMnmLqwbdHXshvGDmBTeWlNoPRdjXi4ZsiBj10EhQXaTBe3RF5JZktdSjug6',
        'firebase-firestore-compat.js': 'sha384-7TetnPNdXXu6qURzIEXWCwpXedGGBJSXIR5Cv0gOWTB34UD5TxPHx33PhjA6wFQ3',
    };
    const old = resolve(repo, 'tests/e2e/fixtures/firebase-sdk/9.22.0');
    const man = JSON.parse(readFileSync(join(old, 'manifest.json'), 'utf8'));
    assert.equal(man.version, '9.22.0');
    assert.deepEqual(man.files, PUBLISHED);
    assert.deepEqual(readdirSync(old).filter((f) => f !== 'manifest.json').sort(), Object.keys(PUBLISHED).sort());
    for (const [f, h] of Object.entries(PUBLISHED)) assert.equal(sha384(join(old, f)), h, `${rel(join(old, f))} changed`);
    // Only under tests/: no page of the site can load it.
    assert.ok(!existsSync(join(VENDOR, '9.22.0')));
});
