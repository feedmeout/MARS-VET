/**
 * The browser libraries are self-hosted from pinned npm packages, and no page
 * reaches a CDN.
 *
 * Chart.js (the teacher dashboards), Lucide (the attention queue's icons),
 * three.js (the 3D test page and the stations' models) and MindAR (the camera
 * mode) are served from ar-app/vendor/<lib>/<version>/, copied byte for byte
 * from the packages scripts/vendor-libs/package.json pins
 * (scripts/vendor-libs.mjs, which also compared them with the copies jsDelivr
 * and unpkg serve when they were vendored: identical). Pinned here:
 *   - one vendored version per library, the exact version the pins name, and
 *     the version the lockfile holds, whose registry integrity the manifest
 *     names;
 *   - manifest.json lists exactly the files the script copies, with their
 *     SHA-384, and the folder holds those files (and README.md) only;
 *   - the licence ships beside the code, and allows redistribution;
 *   - every tag that loads Chart.js or Lucide carries the file's hash as
 *     integrity, and every path into vendor/<lib>/ names the vendored version
 *     and a vendored file;
 *   - no page or script of the site names a CDN, and the Content-Security-
 *     Policy lets none in;
 *   - the folders are cached for a year, as immutable, and three.js and MindAR
 *     stay out of the service worker's precache (they load when 3D or the
 *     camera is tapped).
 *
 * Changing a version: follow the steps at the top of scripts/vendor-libs.mjs;
 * this test names whatever was missed.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIBS, KEPT } from '../../scripts/vendor-libs.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AR = resolve(repo, 'ar-app');
const rel = (p) => relative(repo, p).split('\\').join('/');
const sha384 = (p) => 'sha384-' + createHash('sha384').update(readFileSync(p)).digest('base64');

const PINS = JSON.parse(readFileSync(resolve(repo, 'scripts/vendor-libs/package.json'), 'utf8'));
const LOCK = JSON.parse(readFileSync(resolve(repo, 'scripts/vendor-libs/package-lock.json'), 'utf8'));

// What each licence must say: all four allow copying and redistribution as
// long as the notice ships with the code.
const LICENCE = {
    'chart.js': ['LICENSE.md', /^The MIT License \(MIT\)/],
    lucide: ['LICENSE', /^ISC License/],
    three: ['LICENSE', /^The MIT License/],
    'mind-ar': ['LICENSE', /^MIT License/],
};

function listed(dir, base = dir) {
    const out = [];
    for (const n of readdirSync(dir)) {
        const full = join(dir, n);
        if (statSync(full).isDirectory()) out.push(...listed(full, base));
        else out.push(relative(base, full).split('\\').join('/'));
    }
    return out;
}

/** The site's own pages and scripts: everything under ar-app/ but vendor/. */
function sources(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (name === 'vendor' || name === 'node_modules' || name.startsWith('.')) continue;
        if (statSync(p).isDirectory()) sources(p, out);
        else if (/\.(html|js|mjs|css|json)$/.test(name)) out.push(p);
    }
    return out;
}

const vendored = Object.entries(LIBS).map(([name, lib]) => {
    const base = resolve(AR, 'vendor', lib.dir);
    const versions = readdirSync(base).filter((n) => statSync(join(base, n)).isDirectory());
    const dir = join(base, versions[0] || '');
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    return { name, lib, versions, version: versions[0], dir, manifest };
});
const byDir = Object.fromEntries(vendored.map((v) => [v.lib.dir, v]));

test('every library LIBS names is pinned to an exact version, and nothing else is', () => {
    assert.deepEqual(Object.keys(PINS.dependencies).sort(), Object.keys(LIBS).sort());
    assert.ok(!PINS.devDependencies, 'no dev dependencies: nothing is installed from this file');
    assert.ok(!PINS.scripts, 'no install scripts');
    for (const [name, v] of Object.entries(PINS.dependencies)) assert.match(v, /^\d+\.\d+\.\d+$/, `${name}: an exact version`);
});

for (const v of vendored) {
    test(`${v.name}: one vendored version, the pinned one, copied from the locked tarball`, () => {
        assert.equal(v.versions.length, 1, `one version folder under vendor/${v.lib.dir}, found ${v.versions.join(', ')}`);
        assert.equal(PINS.dependencies[v.name], v.version, `scripts/vendor-libs/package.json pins ${v.name} to exactly the vendored version`);
        const entry = LOCK.packages[`node_modules/${v.name}`];
        assert.equal(entry.version, v.version, 'and the lock holds it');
        assert.match(entry.integrity, /^sha512-/);
        assert.equal(v.manifest.package, v.name);
        assert.equal(v.manifest.version, v.version);
        assert.equal(v.manifest.from, `npm ${v.name}@${v.version} (${entry.integrity})`,
            'the manifest names the registry integrity of the package it was copied from');
    });

    test(`${v.name}: the files on disk are the files the manifest lists, with its hashes`, () => {
        assert.deepEqual(Object.keys(v.manifest.files).sort(), Object.values(v.lib.files).sort(),
            'the files scripts/vendor-libs.mjs copies, no more');
        const onDisk = listed(v.dir).filter((f) => !KEPT.includes(f)).sort();
        assert.deepEqual(onDisk, Object.keys(v.manifest.files).sort(), `only the listed files in ${rel(v.dir)}`);
        for (const [f, h] of Object.entries(v.manifest.files)) {
            assert.match(h, /^sha384-[A-Za-z0-9+/]{64}$/, `${f}: a SHA-384 in SRI form`);
            assert.equal(sha384(join(v.dir, f)), h, `${rel(join(v.dir, f))} differs from its manifest hash`);
        }
    });

    test(`${v.name}: the licence ships beside the code`, () => {
        const [file, says] = LICENCE[v.name];
        assert.ok(v.manifest.files[file], `${file} is copied from the package`);
        assert.match(readFileSync(join(v.dir, file), 'utf8'), says);
        assert.match(readFileSync(join(v.dir, 'README.md'), 'utf8'), new RegExp(`${v.name.replace('.', '\\.')}@${v.version.replace(/\./g, '\\.')}`));
    });
}

test('every <script> tag that loads Chart.js or Lucide loads the vendored file with its hash', () => {
    const want = {
        'chart.umd.js': ['analytics/teacher-dashboard.html', 'teacher-dashboard/index.html'],
        'lucide.min.js': ['hub.html', 'teacher-dashboard/index.html'],
    };
    const found = { 'chart.umd.js': [], 'lucide.min.js': [] };
    for (const file of sources(AR).filter((p) => p.endsWith('.html'))) {
        const page = relative(AR, file).split('\\').join('/');
        const src = readFileSync(file, 'utf8');
        for (const m of src.matchAll(/<script\b[^>]*\bsrc="([^"]*vendor\/(chart\.js|lucide)\/[^"]*)"[^>]*>/g)) {
            const v = byDir[m[2]];
            const ref = /^((?:\.\.\/)*)vendor\/[^/]+\/([^/]+)\/([^"]+)$/.exec(m[1]);
            assert.ok(ref, `${page}: ${m[1]} (vendor/<lib>/<version>/<file>, relative like the page's other scripts)`);
            assert.equal(ref[1], '../'.repeat(page.split('/').length - 1), `${page}: ${m[1]} resolves from the page's folder`);
            assert.equal(ref[2], v.version, `${page}: ${m[1]} is not the vendored version`);
            assert.ok(v.manifest.files[ref[3]], `${page}: ${ref[3]} is not vendored`);
            assert.ok(m[0].includes(` integrity="${v.manifest.files[ref[3]]}"`), `${page}: ${ref[3]} without its integrity hash`);
            assert.ok(!/\b(async|defer)\b/.test(m[0]), `${page}: ${ref[3]} stays synchronous, as before`);
            found[ref[3]].push(page);
        }
    }
    for (const f of Object.keys(want)) assert.deepEqual(found[f].sort(), want[f].sort(), `the pages that load ${f}`);
});

test('every path into a vendored library names its version and one of its files', () => {
    let refs = 0;
    for (const file of sources(AR)) {
        const src = readFileSync(file, 'utf8');
        for (const m of src.matchAll(/vendor\/(chart\.js|lucide|three|mindar)\/([^/'"\s)]+)\/([^'"\s)]*)/g)) {
            const v = byDir[m[1]];
            assert.equal(m[2], v.version, `${rel(file)}: ${m[0]} is not the vendored version ${v.version}`);
            const files = [...Object.keys(v.manifest.files), ...KEPT];
            const path = m[3].replace(/[.,;:]+$/, '');   // the end of a sentence in a comment
            if (path === '' || path.endsWith('/')) {
                assert.ok(files.some((f) => f.startsWith(path)), `${rel(file)}: nothing vendored under ${m[0]}`);
            } else {
                assert.ok(files.includes(path), `${rel(file)}: ${m[0]} is not vendored`);
            }
            refs++;
        }
    }
    assert.ok(refs >= 8, `only ${refs} paths into vendor/ found`);
    // The old unversioned copies are gone.
    assert.ok(!existsSync(resolve(AR, 'vendor/chart.umd.min.js')));
    assert.ok(!existsSync(resolve(AR, 'vendor/lucide.min.js')));
});

const CDN = /\b(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com|esm\.sh|cdn\.skypack\.dev|ga\.jspm\.io)\b/;

test('no page or script of the site names a CDN', () => {
    const offenders = sources(AR).filter((p) => CDN.test(readFileSync(p, 'utf8')
        // A sentence about a CDN in a comment is fine; a URL is not.
        .replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')))
        .map(rel);
    assert.deepEqual(offenders, []);
    for (const f of ['analytics-dashboard/boot.js', 'hub/lucide-fallback.js', 'live-dashboard/chart-fallback.js', 'live-dashboard/lucide-fallback.js']) {
        assert.ok(!existsSync(resolve(AR, 'js/pages', f)), `js/pages/${f}, a CDN fallback, is back`);
    }
});

test('the Content-Security-Policy lets no CDN in', () => {
    const fb = JSON.parse(readFileSync(resolve(repo, 'firebase.json'), 'utf8'));
    const policies = fb.hosting.headers.flatMap((h) => h.headers)
        .filter((h) => /^Content-Security-Policy(-Report-Only)?$/.test(h.key));
    assert.equal(policies.length, 2, 'the enforced policy and the Report-Only one');
    for (const p of policies) assert.doesNotMatch(p.value, CDN, `${p.key} names a CDN`);
});

test('the vendored folders are cached for a year, as immutable', () => {
    const fb = JSON.parse(readFileSync(resolve(repo, 'firebase.json'), 'utf8'));
    const headers = fb.hosting.headers;
    for (const v of vendored) {
        const i = headers.findIndex((h) => h.source === `/vendor/${v.lib.dir}/**`);
        assert.notEqual(i, -1, `a header rule for /vendor/${v.lib.dir}/**`);
        assert.deepEqual(headers[i].headers, [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);
        // Hosting applies matching rules in order, so it must come after the
        // no-cache rules for every .js and .json file.
        assert.ok(i > headers.findIndex((h) => h.source === '**/*.js'), 'after the **/*.js rule');
        assert.ok(i > headers.findIndex((h) => h.source === '**/*.json'), 'after the **/*.json rule');
    }
    // The unversioned files at the top of vendor/ (qrcode.min.js) can change in
    // place, so no rule covers the whole folder.
    assert.ok(!headers.some((h) => h.source === '/vendor/**'));
});

test('three.js and MindAR stay out of the service worker\'s precache', () => {
    // They load when "See in 3D" or the camera is tapped; the fetch handler
    // caches them then, like any same-origin file.
    const sw = readFileSync(resolve(AR, 'sw.js'), 'utf8');
    const list = sw.slice(sw.indexOf('const CACHE_FILES'), sw.indexOf('];', sw.indexOf('const CACHE_FILES')));
    assert.ok(list.length > 100, 'found the precache list');
    assert.doesNotMatch(list, /'\/vendor\/(three|mindar)\//);
    // Cross-origin requests are left to the browser; vendor/ is same-origin.
    assert.match(sw, /if \(url\.origin !== self\.location\.origin\) \{\s*return;\s*\}/);
});
