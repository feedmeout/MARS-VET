/**
 * The serve-side rewrite-mask guard skipped fetch()/XHR requests.
 *
 * Hosting's catch-all rewrite turns a deleted or renamed file into a 200
 * text/html copy of index.html. The install and cache-write paths already
 * refused that mask through isRewriteFallback(); the cached-branch of the
 * fetch handler applied its own inline check, gated on
 * `dest && dest !== 'document'` — and a request made with fetch() has
 * request.destination === '' (Fetch spec), so for assets/scenes-spec.json
 * (ar-hotspots.js) and js/vocab-spec.json (app.js) the check was bypassed.
 * `usable` stayed true on the rewrite's 200, and the app shell's HTML was
 * handed to JSON.parse in preference to the perfectly good cached JSON.
 *
 * OBSERVED by lifting the race verbatim and feeding it an ok 200 with a
 * text/html content-type: destination 'script' → cached copy served;
 * destination '' → the HTML served.
 *
 * FIXED: the serve side now calls the same isRewriteFallback() the other
 * three call sites use (path-based exemption for '/' and *.html, content-type
 * check for everything else), on every non-`document` destination including
 * ''. It stays existence-guarded because the harness lifts the block with
 * none of `request`, `url`, the helper or Response headers in scope.
 *
 * NOT changed: navigations (destination 'document') and HTML paths still
 * return the network's HTML — that IS the page — and the behaviour for
 * 4xx/5xx is untouched (service-worker-cache.test.mjs).
 *
 * Fails against the unmodified tree: 1 of 4.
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
const SW = read('ar-app/sw.js');

/** The real isRewriteFallback, lifted. */
function helper() {
    const start = SW.indexOf('function isRewriteFallback');
    assert.notEqual(start, -1);
    const end = SW.indexOf('\n}', start);
    // eslint-disable-next-line no-new-func
    return new Function(`${SW.slice(start, end + 2)}; return isRewriteFallback;`)();
}

/** The race, lifted like service-worker-cache.test.mjs but with the request in scope. */
async function serve({ contentType, pathname, destination, mode = 'cors' }) {
    const start = SW.indexOf('const TIMED_OUT = Symbol');
    const end = SW.indexOf('})());', start);
    assert.notEqual(start, -1);
    const body = SW.slice(start, end);
    const response = {
        ok: true, status: 200, body: `network:${contentType}`,
        headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? contentType : null) },
    };
    const cached = { ok: true, status: 200, body: 'cached' };
    // eslint-disable-next-line no-new-func
    const fn = new Function('fromNetwork', 'cached', 'setTimeout', 'NETWORK_TIMEOUT_MS',
        'Symbol', 'Promise', 'request', 'url', 'isRewriteFallback',
        `return (async () => { ${body} })();`);
    return fn(Promise.resolve(response), cached, setTimeout, 4000, Symbol, Promise,
        { destination, mode }, { pathname }, helper());
}

test('a fetch() request (destination "") gets the cached JSON, not the rewrite mask', async () => {
    // The finding: js/vocab-spec.json deleted by a deploy, a good copy on disk.
    const r = await serve({ contentType: 'text/html; charset=utf-8',
        pathname: '/js/vocab-spec.json', destination: '' });
    assert.equal(r.body, 'cached');
});

test('a script request still gets the cached copy over the mask', async () => {
    const r = await serve({ contentType: 'text/html; charset=utf-8',
        pathname: '/app.js', destination: 'script' });
    assert.equal(r.body, 'cached');
});

test('a real JSON answer still wins — freshness is not sacrificed', async () => {
    const r = await serve({ contentType: 'application/json',
        pathname: '/js/vocab-spec.json', destination: '' });
    assert.equal(r.body, 'network:application/json');
});

test('a navigation keeps the network HTML — that is the page', async () => {
    const r = await serve({ contentType: 'text/html; charset=utf-8',
        pathname: '/scene-viewer.html', destination: 'document', mode: 'navigate' });
    assert.equal(r.body, 'network:text/html; charset=utf-8');
    const d = await serve({ contentType: 'text/html; charset=utf-8',
        pathname: '/teacher-dashboard/', destination: 'document', mode: 'navigate' });
    assert.equal(d.body, 'network:text/html; charset=utf-8');
});
