/**
 * A page's address typed without its ending: /demo, /camera-demo/, /hub.
 *
 * Hosting has no such file, and its catch-all rewrite (firebase.json, "**")
 * answers with index.html. A visitor who meant the demo therefore met the real
 * student app: the study's own consent form, and a live database behind it.
 *
 *   1. index.html's script for these addresses, run: it stops the page, then
 *      goes to the page the address names, with its query and its #fragment;
 *   2. every other address of the student app is left alone, and so are the
 *      pages themselves, which cannot loop;
 *   3. where the tag sits: after the boot watchdog, before Firebase, the
 *      consent form and every script that reads or writes the visitor's record,
 *      by a path that also holds at /demo/;
 *   4. the service worker, run: the same addresses are sent on without the
 *      network, page loads only, and everything else goes on as before;
 *   5. the two lists are one list, and each name on it is a page.
 *
 * Fails against the unmodified tree: 5 of 6 (the other addresses never moved).
 * Run via:  cd tests && node --test unit/short-address.test.mjs
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ar-app');
// As served: source.mjs would put the scripts back into the page.
const INDEX = readFileSync(resolve(app, 'index.html'), 'utf8');
const SW = readFileSync(resolve(app, 'sw.js'), 'utf8');
const ORIGIN = 'https://ar-vet.web.app';
const FILE = '/js/pages/index/short-address.js';
const PAGES = ['demo', 'camera-demo', 'hub', 'teacher-login', 'student-login'];
const OTHERS = ['/', '/index.html', '/demo.html', '/camera-demo.html', '/hub.html', '/demos', '/demo/x', '/x/demo',
    '/teacher-dashboard/', '/offline.html'];

/** index.html's script tags, in order, without the comments. */
const TAGS = [...INDEX.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length))
    .matchAll(/<script\b([^>]*)\bsrc="([^"]+)"([^>]*)>/g)]
    .map((m) => ({ at: m.index, src: m[2], attrs: m[1] + m[3] }));

/** Open `address` at index.html, as hosting does, and run the script for it. */
function open(address) {
    const { pathname, search, hash, href } = new URL(address, ORIGIN);
    const tag = TAGS.find((t) => new URL(t.src, href).pathname === FILE);
    if (!tag) return { did: [], hidden: false };
    const did = [];
    const root = { style: {} };
    const window = {
        stop: () => did.push('stop'),
        location: { pathname, search, hash, replace: (u) => did.push(u) },
    };
    runInNewContext(readFileSync(resolve(app, '.' + FILE), 'utf8'), { window, document: { documentElement: root } });
    return { did, hidden: root.style.visibility === 'hidden' };
}

/** The worker's answer to a request, and what it asked the network for. */
async function worker(address, { mode = 'navigate' } = {}) {
    const asked = [];
    let onFetch, answer;
    runInNewContext(SW, {
        self: { location: { origin: ORIGIN }, addEventListener: (type, fn) => { if (type === 'fetch') onFetch = fn; } },
        caches: { match: async () => undefined, open: async () => ({ put: async () => {} }) },
        fetch: async (r) => { asked.push(r.url); return new Response('page'); },
        URL, Response, console, setTimeout, clearTimeout,
    });
    onFetch({
        request: { url: new URL(address, ORIGIN).href, method: 'GET', mode, destination: mode === 'navigate' ? 'document' : '', headers: new Headers() },
        respondWith: (p) => { answer = p; },
    });
    const response = await answer;
    return { status: response.status, to: response.headers.get('location'), asked };
}

test('a page typed without its ending: the student app stops and the page opens, with what follows the address', () => {
    for (const [typed, to] of [
        ...PAGES.flatMap((p) => [[`/${p}`, `/${p}.html`], [`/${p}/`, `/${p}.html`]]),
        ['/camera-demo?station=hvac-refrigeration-01_walk_in_cooler&lang=el', '/camera-demo.html?station=hvac-refrigeration-01_walk_in_cooler&lang=el'],
        ['/camera-demo/?card=1', '/camera-demo.html?card=1'],
        ['/demo?lang=el#teacher', '/demo.html?lang=el#teacher'],
    ]) {
        // stop() after replace() would call off the move: the order counts.
        assert.deepEqual(open(typed), { did: ['stop', to], hidden: true }, typed);
    }
});

test('no other address moves, the pages themselves included', () => {
    for (const address of OTHERS) {
        assert.deepEqual(open(address), { did: [], hidden: false }, address);
    }
});

test('the script runs before anything of the student app, and is found at /demo/ too', () => {
    const i = TAGS.findIndex((t) => t.src === FILE);
    assert.ok(i > 0, 'index.html loads it by its absolute path: at /demo/ a relative one names no file');
    assert.doesNotMatch(TAGS[i].attrs, /\b(defer|async)\b/, 'it holds the parser');
    assert.deepEqual(TAGS.slice(0, i).map((t) => t.src), ['js/boot-watchdog.js', 'js/csp-report.js', 'js/event-actions.js'],
        'only the three scripts that must come first are above it');
    assert.ok(TAGS[i].at < INDEX.indexOf('id="consent-screen"'), 'no consent form yet');
});

test('the service worker sends the same addresses on, without the network', async () => {
    for (const p of PAGES) {
        for (const typed of [`/${p}`, `/${p}/`, `/${p}?lang=el&card=1`]) {
            assert.deepEqual(await worker(typed),
                { status: 302, to: `${ORIGIN}/${p}.html${new URL(typed, ORIGIN).search}`, asked: [] }, typed);
        }
    }
    for (const address of OTHERS) {
        assert.deepEqual(await worker(address), { status: 200, to: null, asked: [ORIGIN + address] }, address);
    }
    assert.deepEqual((await worker('/demo', { mode: 'cors' })).asked, [ORIGIN + '/demo'], 'page loads only');
});

test('an off-line install has the script', () => {
    assert.ok(SW.slice(SW.indexOf('const CACHE_FILES = ['), SW.indexOf('const OPTIONAL_CACHE_FILES')).includes(`'${FILE}',`));
});

test('the page and the worker keep one list, and every name on it is a page', () => {
    const list = (src) => (/\/\^\\\/\(([a-z|-]+)\)\\\/\?\$\//.exec(src) || [])[1];
    assert.deepEqual((list(SW) || '').split('|'), PAGES);
    assert.equal(list(readFileSync(resolve(app, '.' + FILE), 'utf8')), list(SW));
    for (const p of PAGES) assert.ok(existsSync(resolve(app, `${p}.html`)), `${p}.html`);
});
