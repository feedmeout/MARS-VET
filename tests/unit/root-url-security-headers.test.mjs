/**
 * The front door shipped without its security headers.
 *
 * firebase.json attached X-Content-Type-Options, X-Frame-Options,
 * Referrer-Policy, Permissions-Policy, HSTS and the Report-Only CSP to the
 * source glob `**\/*.html` only. Firebase Hosting matches each headers[]
 * source against the ORIGINAL request path and applies every matching block
 * in file order (superstatic lib/middleware/headers.js: filter the blocks
 * whose glob minimatches the pathname, then res.setHeader in order, later
 * blocks overwriting). The request a student types — https://ar-vet.web.app/
 * — has pathname "/", and minimatch("/", "**\/*.html") is false, so the same
 * document served as /index.html with all six headers was served as "/" with
 * only the Cache-Control that its dedicated block carried. X-Frame-Options on
 * /index.html is trivially bypassed by framing "/", and the Report-Only CSP
 * that is meant to gather evidence for the post-pilot enforcement decision was
 * blind to the most common entry path.
 *
 * OBSERVED with the minimatch the hosting emulator itself uses:
 *   "/"           vs "**\/*.html" → false      "/" vs "/" → true
 *   "/index.html" vs "**\/*.html" → true
 *
 * FIXED: the existing "/" block now carries the same six headers, verbatim.
 * The tests resolve the headers the way Hosting does and compare the two
 * URLs of the same document.
 *
 * The security headers now come from one block on every path (directory
 * requests such as /teacher-dashboard/ and the nosniff on JS/CSS included),
 * with a narrow enforced Content-Security-Policy beside the Report-Only one.
 *
 * Fails against the unmodified tree: 2 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import minimatch from 'minimatch';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const FB = JSON.parse(readFileSync(resolve(repo, 'firebase.json'), 'utf8'));

/** Hosting's resolution: every matching block in order, later keys overwrite. */
function headersFor(pathname) {
    const out = {};
    for (const block of FB.hosting.headers) {
        if (!minimatch(pathname, block.source)) continue;
        for (const h of block.headers) out[h.key] = h.value;
    }
    return out;
}

const SECURITY = [
    'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy',
    'Permissions-Policy', 'Strict-Transport-Security',
    'Content-Security-Policy-Report-Only',
];

test('the premise — the root URL matches no *.html glob', () => {
    assert.equal(minimatch('/', '**/*.html'), false);
    assert.equal(minimatch('/index.html', '**/*.html'), true);
});

test('"/" carries every security header /index.html carries', () => {
    const root = headersFor('/');
    const index = headersFor('/index.html');
    for (const key of SECURITY) {
        assert.ok(index[key], `${key} must still be set on /index.html`);
        assert.equal(root[key], index[key], `${key} differs (or is missing) on "/"`);
    }
});

test('"/" revalidates like every other page, rather than re-downloading', () => {
    // It was no-store, as /index.html was: the student app's 111 KB entry
    // page went over the wire in full on every load, against the Spark
    // plan's 360 MB/day of Hosting transfer. no-cache still asks the origin
    // every time (a new deploy is a new page), but an unchanged one answers
    // 304; the service worker fetches it network-first either way. The page
    // carries no user data, so there was no privacy reason for no-store.
    assert.equal(headersFor('/')['Cache-Control'], 'no-cache, must-revalidate');
    assert.equal(headersFor('/index.html')['Cache-Control'], 'no-cache, must-revalidate',
        '/index.html takes **/*.html\'s rule');
});

test('the Report-Only policy stays as it is, beside a narrow enforced one', () => {
    // The Report-Only policy still gathers evidence; the enforced one carries
    // only the directives that break nothing.
    const root = headersFor('/');
    assert.ok(root['Content-Security-Policy-Report-Only']);
    assert.equal(root['Content-Security-Policy'],
        "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'");
    assert.doesNotMatch(root['Content-Security-Policy'], /default-src|script-src|unsafe-/,
        'a script policy would need the inline handlers rewritten first');
});

test('frame-ancestors mirrors X-Frame-Options', () => {
    const h = headersFor('/');
    assert.equal(h['X-Frame-Options'], 'SAMEORIGIN');
    assert.match(h['Content-Security-Policy'], /frame-ancestors 'self'/);
});

test('the security headers reach every path, not only pages', () => {
    for (const path of ['/', '/index.html', '/app.js', '/styles.css', '/version.json', '/sw.js',
        '/teacher-dashboard/dashboard.js', '/teacher-dashboard/', '/assets/icon.svg', '/anything/else']) {
        const h = headersFor(path);
        for (const key of [...SECURITY, 'Content-Security-Policy']) {
            assert.ok(h[key], `${key} missing on ${path}`);
        }
    }
});

test('the camera pages still allow the camera and keep their own cache rules', () => {
    assert.match(headersFor('/scene-viewer.html')['Permissions-Policy'], /camera=\(self\)/);
    assert.match(headersFor('/test-3d-cooler.html')['Permissions-Policy'], /camera=\(self\)/);
    assert.equal(headersFor('/sw.js')['Cache-Control'], 'no-cache, no-store, max-age=0, must-revalidate');
});
