/**
 * Every page fetched the whole application shell instead of a tab icon.
 *
 * No page declared rel="icon", on any of the twelve. The icons themselves
 * already existed — the manifest and the iOS home-screen link both pointed at
 * them — but nothing had ever named one for the browser tab.
 *
 * WHAT WAS MEASURED, precisely, because the two halves have different standing:
 *
 *   • Confirmed against the deployment: GET /favicon.ico returns 200,
 *     text/html, 98537 bytes — the entire application shell. firebase.json
 *     rewrites "**" to /index.html, so the path a browser falls back to does
 *     not 404; it silently succeeds with a document no browser can parse as an
 *     image. That is what makes the defect worth fixing rather than shrugging at: a
 *     plain 404 would be cheap and would announce itself in the network panel,
 *     whereas a 200 leaves nothing in the app or its logs to notice.
 *
 *   • NOT measured here: that a real browser issues that fallback request on
 *     every page load. It is long-standing browser behaviour for a document
 *     with no icon link, but headless Chromium does not exercise it — the
 *     fallback is driven by the tab UI, so a headless run shows no such request
 *     either before or after the change. Only the DECLARED icon is observable
 *     in automation, and it is: one fetch of the named icon per page, including
 *     from the two pages a directory down.
 *
 * So the size of the win is inferred, not clocked; the defect — twelve pages
 * with no tab icon, and a fallback path that answers with the whole shell — is
 * measured.
 *
 * The assertions check the two things that actually break: that every page
 * declares an icon, and that the href RESOLVES FROM THAT PAGE'S OWN DIRECTORY.
 * Two pages live one level down, so a copy-pasted root-relative path would
 * leave exactly the original bug in place while looking correct in review.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP_DIR = resolve(repo, 'ar-app');

/** Every shipped HTML page, discovered rather than listed. */
function pages(dir = APP_DIR, out = [], depth = 0) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        const st = statSync(p);
        if (st.isDirectory()) {
            if (['node_modules', 'vendor', 'images', 'assets', 'icons'].includes(name)) continue;
            if (depth < 2) pages(p, out, depth + 1);
        } else if (name.endsWith('.html')) {
            out.push(p);
        }
    }
    return out;
}

const HTML = pages();
const rel = (p) => p.slice(APP_DIR.length + 1);

test('the pages are actually being discovered', () => {
    // A discovery bug here would make every assertion below vacuously true.
    assert.ok(HTML.length >= 10, 'expected the app\'s pages, found ' + HTML.length);
    for (const must of ['index.html', 'hub.html', 'student-login.html', 'demo.html']) {
        assert.ok(HTML.some((p) => rel(p) === must), must + ' was not discovered');
    }
});

test('every page declares a tab icon', () => {
    const missing = HTML.filter((p) => !/rel="icon"/.test(readFileSync(p, 'utf8'))).map(rel);
    assert.deepEqual(missing, [], 'pages with no rel="icon": ' + missing.join(', '));
});

test('every declared icon resolves from that page\'s own directory', () => {
    // The assertion that catches a copy-pasted path on the two nested pages.
    const broken = [];
    for (const p of HTML) {
        const src = readFileSync(p, 'utf8');
        for (const m of src.matchAll(/<link\s+rel="icon"[^>]*href="([^"]+)"/g)) {
            const href = m[1];
            if (/^(https?:)?\/\//.test(href) || href.startsWith('data:')) continue;
            const target = href.startsWith('/')
                ? join(APP_DIR, href.slice(1))
                : resolve(dirname(p), href);
            if (!existsSync(target)) broken.push(rel(p) + ' → ' + href);
        }
    }
    assert.deepEqual(broken, [], 'icon links that do not resolve:\n  ' + broken.join('\n  '));
});

test('each page offers both an SVG and a raster icon', () => {
    // The SVG scales to any tab density; the PNG covers browsers that ignore
    // SVG favicons. Declaring only one of the two works, but leaves one family
    // of browsers back on the /favicon.ico fallback the fix addresses.
    for (const p of HTML) {
        const src = readFileSync(p, 'utf8');
        const links = [...src.matchAll(/<link\s+rel="icon"[^>]*>/g)].map((m) => m[0]);
        assert.ok(links.some((l) => /image\/svg\+xml/.test(l)), rel(p) + ' has no SVG icon');
        assert.ok(links.some((l) => /image\/png/.test(l)), rel(p) + ' has no PNG icon');
    }
});

test('the PNG icon declares its size', () => {
    // Without sizes a browser may download every candidate to compare them,
    // which partly defeats the point.
    for (const p of HTML) {
        const src = readFileSync(p, 'utf8');
        const png = [...src.matchAll(/<link\s+rel="icon"[^>]*image\/png[^>]*>/g)].map((m) => m[0]);
        assert.ok(png.length > 0, rel(p) + ' has no PNG icon link');
        assert.ok(png.some((l) => /sizes="\d+x\d+"/.test(l)), rel(p) + ' PNG icon has no sizes');
    }
});

test('the rewrite that made this silent is still there', () => {
    // If hosting ever stops rewriting unmatched paths, /favicon.ico would 404
    // loudly instead — the bug would change shape, and the explanation here would
    // otherwise be describing something that no longer happens.
    const fb = JSON.parse(readFileSync(resolve(repo, 'firebase.json'), 'utf8'));
    const rewrites = (fb.hosting && fb.hosting.rewrites) || [];
    assert.ok(rewrites.some((r) => r.source === '**' && r.destination === '/index.html'),
        'the catch-all rewrite is gone — re-read the note at the top of this file');
});

test('the icons are precached, and best-effort rather than shell-critical', () => {
    // The shell list is all-or-nothing: anything in it that 404s fails the
    // service-worker install outright. A missing tab icon must never be able to
    // do that, so the icons belong in the optional list.
    const SW = readFileSync(resolve(APP_DIR, 'sw.js'), 'utf8');
    const listOf = (name) => {
        const at = SW.indexOf('const ' + name + ' = [');
        assert.notEqual(at, -1, name + ' is gone from sw.js');
        return SW.slice(at, SW.indexOf('];', at));
    };
    const optional = listOf('OPTIONAL_CACHE_FILES');
    const shell = listOf('CACHE_FILES');
    for (const icon of ['/icons/icon-192.svg', '/icons/icon-192.png']) {
        assert.ok(optional.includes("'" + icon + "'"), icon + ' is not precached');
        assert.ok(!shell.includes("'" + icon + "'"),
            icon + ' is in the all-or-nothing shell list — a missing icon would ' +
            'fail the whole install');
    }
});

test('the precached icon paths exist on disk', () => {
    // The shell list rejects the install if a file is missing; the optional list
    // silently skips it. So a typo here fails quietly and forever.
    const SW = readFileSync(resolve(APP_DIR, 'sw.js'), 'utf8');
    const at = SW.indexOf('const OPTIONAL_CACHE_FILES = [');
    const list = SW.slice(at, SW.indexOf('];', at));
    const icons = [...list.matchAll(/'(\/icons\/[^']+)'/g)].map((m) => m[1]);
    assert.ok(icons.length >= 2, 'expected the icon entries, found ' + icons.length);
    for (const i of icons) {
        assert.ok(existsSync(join(APP_DIR, i.slice(1))), 'precached but missing on disk: ' + i);
    }
});

test('the iOS home-screen link was left alone', () => {
    // Different purpose, different sizes, already correct — and it is what
    // stops Add to Home Screen using a screenshot of the page. Regressing it
    // while adding tab icons would trade one visible defect for another.
    const withApple = HTML.filter((p) => /rel="apple-touch-icon"/.test(readFileSync(p, 'utf8')));
    assert.ok(withApple.length >= 8,
        'the iOS icon link disappeared from pages that had it (' + withApple.length + ' left)');
    for (const p of withApple) {
        const src = readFileSync(p, 'utf8');
        assert.match(src, /rel="apple-touch-icon"\s+sizes="180x180"/, rel(p));
    }
});
