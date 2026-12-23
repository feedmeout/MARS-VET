/**
 * Every parser-blocking script on a precached student page is itself precached,
 * and the uncached wait has a ceiling.
 *
 * An uncached same-origin <script src> that stalls would freeze the demo on a
 * spinner a reload cannot clear:
 *
 *   1. The fetch handler races the network against NETWORK_TIMEOUT_MS *only* when a
 *      cached copy exists (there has to be something to serve instead). The UNCACHED
 *      branch must wait for the network, because it has nothing else to give.
 *   2. Waiting is fine for an image. It is not fine for a <script src>: that tag
 *      blocks the HTML parser, so while the request hangs every tag after it, app.js
 *      included, never executes.
 *   3. A stalled connection (half-open socket, captive portal, precisely what
 *      NETWORK_TIMEOUT_MS exists for) leaves fetch() pending instead of erroring, so
 *      the document never leaves readyState 'loading' and the page sits inert behind
 *      the browser's spinner: no app, no error, no recovery, and F5 reproduces it.
 *   4. The scripts on the precached student pages therefore all belong in
 *      CACHE_FILES, including /js/demo-mode.js: firebase-config.js document.write()s
 *      it whenever the per-tab demo flag is set, so it is parser-blocking on EVERY
 *      page of the demo, and no grep for <script src> over the HTML would find it.
 *
 * Both halves are pinned: the lists (so a script added to a precached page cannot
 * silently skip the cache) and the ceiling (so the unguarded wait cannot return).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const SW = read('ar-app/sw.js');

// Comment lines are dropped BEFORE the quote pairing. An apostrophe in prose
// ("the browser's spinner") otherwise shifts every following quote by one and
// silently truncates the list — which would make the assertions pass by
// simply not seeing the entries they are meant to check.
function listOf(name) {
    const at = SW.indexOf(`const ${name} = [`);
    assert.notEqual(at, -1, `${name} must exist`);
    const end = SW.indexOf('];', at);
    assert.notEqual(end, -1, `${name} must terminate`);
    const body = SW.slice(at, end)
        .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((s) => s.startsWith('/'));
}

const cached = () => new Set([...listOf('CACHE_FILES'), ...listOf('OPTIONAL_CACHE_FILES')]);

// The HTML pages the worker itself promises to serve offline. Derived from the
// cache list rather than hard-coded, so adding an offline page automatically
// brings its scripts under the assertion below.
const precachedPages = () => listOf('CACHE_FILES').filter((f) => f.endsWith('.html'));

// Same-origin render-blocking subresources a page pulls in: plain <script src>
// (no defer/async — those do not block the parser) and stylesheets.
function blockingRefs(html) {
    const out = [];
    for (const m of html.matchAll(/<script([^>]*)\ssrc="([^"]+)"([^>]*)>/g)) {
        const attrs = (m[1] || '') + (m[3] || '');
        if (/\b(defer|async|type="module")/.test(attrs)) continue;
        out.push(m[2]);
    }
    for (const m of html.matchAll(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"/g)) out.push(m[1]);
    for (const m of html.matchAll(/<link[^>]+href="([^"]+)"[^>]*rel="stylesheet"/g)) out.push(m[1]);
    return out
        .filter((h) => !/^(https?:)?\/\//.test(h) && !h.startsWith('data:') && !h.includes('${'))
        .map((h) => '/' + h.replace(/^\.?\//, '').split('?')[0]);
}

test('every parser-blocking script on a precached page is itself precached', () => {
    // A page the worker serves offline is only as
    // usable as the scripts it loads: an uncached one is both missing offline
    // AND able to freeze the parser on a stalled network.
    const have = cached();
    const missing = [];
    for (const page of precachedPages()) {
        const file = resolve(repo, 'ar-app', page.replace(/^\//, ''));
        if (!existsSync(file)) continue;
        // The page as served: its own code is in js/pages/ files it loads by
        // tag (the Content-Security-Policy refuses inline script), and each
        // of those must be precached too.
        for (const ref of blockingRefs(readFileSync(file, 'utf8'))) {
            if (!have.has(ref)) missing.push(`${page} loads ${ref}`);
        }
    }
    assert.deepEqual(missing, [],
        'these block the parser on a page promised offline, but are not cached');
});

test('the script firebase-config.js writes into the document is precached', () => {
    // The one no <script src> grep over the HTML would ever surface, and the
    // one the reported freeze actually hung on.
    const cfg = read('ar-app/firebase-config.js');
    const written = [...cfg.matchAll(/document\.write\('<script src="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(written.length > 0, 'the demo bootstrap must still be injected this way');
    const have = cached();
    for (const src of written) {
        assert.ok(have.has(src), `${src} is document.written (parser-blocking) but not cached`);
    }
});

test('the three scripts that fell through the hole are named in the list', () => {
    // Explicit, so removing one is a deliberate act with a failing test, not an
    // accident of refactoring the page that happens to load it.
    const have = cached();
    for (const f of ['/js/demo-mode.js', '/analytics/erasure-filter.js', '/js/team-size.js']) {
        assert.ok(have.has(f), `${f} must stay cached`);
    }
});

test('every newly cached file exists on disk', () => {
    // CACHE_FILES is all-or-nothing at install: one bad path and the worker
    // never installs at all, which would trade the original bug for a worse one.
    for (const f of ['/js/demo-mode.js', '/analytics/erasure-filter.js', '/js/team-size.js']) {
        assert.ok(existsSync(resolve(repo, 'ar-app', f.replace(/^\//, ''))), `${f} must exist`);
    }
});

// ── The ceiling on the uncached branch ──────────────────────────────────────

/**
 * The uncached branch, lifted from the source and run against fakes, so the
 * behaviour is demonstrated rather than asserted about by regex. `stalled`
 * models the real failure: a fetch that neither resolves nor rejects.
 */
async function uncached({ destination, stalled = false, status = 200 }) {
    const start = SW.indexOf('if (!cached) {');
    const end = SW.indexOf('// Cached copy exists', start);
    assert.notEqual(start, -1, 'the uncached branch must still be there');
    // Lifted whole: `if (!cached) { … }` is balanced on its own, and running it
    // with `cached` undefined is exactly the branch under test.
    const idle = SW.slice(SW.indexOf('function idleTimeout('), SW.indexOf('const offlineFallback ='));
    const body = 'let onProgress;\n' + idle + SW.slice(start, end);

    const response = { ok: status >= 200 && status < 300, status, body: `network-${status}` };
    const fromNetwork = stalled ? new Promise(() => {}) : Promise.resolve(response);

    // eslint-disable-next-line no-new-func
    const fn = new Function(
        'cached', 'request', 'fromNetwork', 'offlineFallback', 'setTimeout',
        'UNCACHED_BLOCKING_TIMEOUT_MS', 'Symbol', 'Promise',
        `return (async () => { ${body} })();`
    );
    return fn(undefined, { destination }, fromNetwork,
        () => ({ ok: false, status: 503, body: 'offline-fallback' }),
        (cb, ms) => setTimeout(cb, ms), 30, Symbol, Promise);
}

test('a stalled script request gives up instead of freezing the parser forever', async () => {
    // The bug: the request's promise never settled, so the parser never resumed.
    const r = await uncached({ destination: 'script', stalled: true });
    assert.equal(r.body, 'offline-fallback');
});

test('a stalled stylesheet request is bounded too', async () => {
    const r = await uncached({ destination: 'style', stalled: true });
    assert.equal(r.body, 'offline-fallback');
});

test('a stalled navigation reaches the retry page before any script can run', async () => {
    const r = await Promise.race([
        uncached({ destination: 'document', stalled: true }),
        new Promise(resolve => setTimeout(() => resolve({ body: 'still waiting' }), 120)),
    ]);
    assert.equal(r.body, 'offline-fallback');
});

// A large script can take much longer than the limit on a school network.
// The browser must use the new script if bytes keep arriving after a release.
async function download(destination, cached, moving) {
    let handle;
    const self = {
        location: new URL('https://school.test/sw.js'),
        addEventListener(name, fn) { if (name === 'fetch') handle = fn; },
    };
    const caches = {
        match: async req => req === '/offline.html' ? new Response('retry page') : cached,
        open: async () => ({ put() {} }),
    };
    const stream = new ReadableStream({
        start(controller) {
            controller.enqueue(new Uint8Array(65536));
            if (!moving) return;
            let left = 7;
            const timer = setInterval(() => {
                controller.enqueue(new Uint8Array(65536));
                if (!--left) {
                    clearInterval(timer);
                    controller.close();
                }
            }, 20);
        },
    });
    const network = new Response(stream, { headers: { 'X-Release': 'new' } });
    runInNewContext(SW, {
        self, caches, URL, Response, console, fetch: async () => network, clearTimeout,
        setTimeout: (f, ms) => setTimeout(f, ms / 50),
    });
    const page = destination === 'document';
    const request = {
        url: self.location.origin + (page ? '/hub.html' : '/app.js'),
        method: 'GET', destination, mode: page ? 'navigate' : 'cors', headers: new Headers(),
    };
    let response;
    handle({ request, respondWith: p => { response = p; } });
    return Promise.race([
        response,
        new Promise(resolve => setTimeout(() => resolve(new Response('frozen')), 600)),
    ]);
}

test('a slow script with regular progress keeps its new release', async () => {
    const response = await download('script', new Response('old script'), true);
    assert.equal(response.headers.get('X-Release'), 'new');
    assert.equal((await response.arrayBuffer()).byteLength, 512 * 1024);
});

test('a stalled page and script fall back to their own cached copies', async () => {
    for (const dest of ['document', 'script']) {
        const response = await download(dest, new Response('saved ' + dest), false);
        assert.equal(await response.text(), 'saved ' + dest);
    }
});

test('a stalled first navigation gets the retry page and a script gets a failure', async () => {
    assert.equal(await (await download('document', null, false)).text(), 'retry page');
    assert.equal((await download('script', null, false)).status, 503);
});

test('a stalled IMAGE still waits — slow downloads must not be cut off', async () => {
    // The ceiling is a guard against a frozen page, not a performance knob.
    // Aborting a large asset mid-download on a slow school connection would
    // turn a slow load into a broken one, so only render-blocking types are
    // capped.
    const settled = await Promise.race([
        uncached({ destination: 'image', stalled: true }).then(() => 'settled'),
        new Promise((r) => setTimeout(() => r('still waiting'), 120)),
    ]);
    assert.equal(settled, 'still waiting');
});

test('a script that answers in time is served normally', async () => {
    // Freshness is not sacrificed: the cap only fires when nothing arrives.
    const r = await uncached({ destination: 'script' });
    assert.equal(r.body, 'network-200');
});

test('an uncached 404 still reaches the page', async () => {
    // Normal error handling must survive: swallowing a genuine 404 here would
    // hide real breakage behind a fake "offline".
    const r = await uncached({ destination: 'script', status: 404 });
    assert.equal(r.status, 404);
});
