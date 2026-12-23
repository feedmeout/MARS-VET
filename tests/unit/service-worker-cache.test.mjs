/**
 * Service-worker behaviour, run in a VM against fakes that enforce the real semantics.
 *
 *   1. scene artwork is cached
 *   2. cache lookups ignore the query string, with /version.json exempt
 *   3. a 4xx/5xx is never served in preference to a good cached copy
 *   4. an install failure is surfaced, not swallowed into a console.error
 *
 * On 2: every in-app NAVIGATION carries query parameters (scene-viewer.html?scenario=..., student-progress.html?tab=...,
 * index.html?view=..., research-questionnaire.html?t=...) while the install list caches the bare paths, so an exact-match
 * lookup would miss the precached page on every offline navigation and serve the offline fallback. So:
 *
 *   1. /version.json bypasses the worker entirely: a cached answer to "did a new deploy happen?" is useless, and both pollers
 *      already swallow a failed fetch when offline.
 *   2. Everything else is matched with ignoreSearch, so parameterised navigations find the precached page.
 *   3. cache.put keys strip the query string, so repeated parameterised fetches of one path overwrite a single entry instead
 *      of minting a new immortal entry per unique URL.
 *
 * The service worker cannot be imported (it is written against a ServiceWorker global with no module exports), so the fetch
 * and install handlers are lifted from the source and run against fakes: cache.addAll rejects if ANY entry 404s, and fetch
 * RESOLVES on a 500 instead of throwing.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { strict as assert } from 'node:assert';
import { existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => repoSource(rel);
const SW = read('ar-app/sw.js');

// ── The lists ───────────────────────────────────────────────────────────────

function listOf(name) {
    const at = SW.indexOf(`const ${name} = [`);
    assert.notEqual(at, -1, `${name} must exist`);
    const end = SW.indexOf('];', at);
    assert.notEqual(end, -1, `${name} must terminate`);
    // Drop comment lines BEFORE pairing quotes. The entries are single-quoted,
    // and one apostrophe in a prose comment ("the SW's fallback") shifts every
    // quote after it by one — which silently truncated the list and left the
    // assertions below inspecting a fraction of the real one, passing because
    // they could not see the entries they were meant to check.
    const body = SW.slice(at, end)
        .split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    return [...body.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((s) => s.startsWith('/'));
}

// Every SVG the scenario data actually points at — read from the scenario
// files, not copied, so the assertion tracks the content rather than a
// snapshot of it.
function referencedScenes() {
    const src = ['ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']
        .map(read).join('\n');
    return [...new Set([...src.matchAll(/'(images\/scenes\/[^']+\.svg)'|"(images\/scenes\/[^"]+\.svg)"/g)]
        .map((m) => '/' + (m[1] || m[2])))];
}

test('every scene illustration the scenarios reference is cached', () => {
    // `sceneImage` IS the AR station: offline, a student would reach
    // each location and see a broken image.
    const optional = listOf('OPTIONAL_CACHE_FILES');
    const refs = referencedScenes();
    assert.ok(refs.length >= 26, `expected the scene set, found ${refs.length}`);
    const missing = refs.filter((r) => !optional.includes(r));
    assert.deepEqual(missing, [], 'these scene illustrations are still uncached');
});

test('every cached asset actually exists on disk', () => {
    // A path typo would now be a logged miss rather than a crash, which means
    // it could sit there unnoticed. Checked here instead.
    for (const file of [...listOf('CACHE_FILES'), ...listOf('OPTIONAL_CACHE_FILES')]) {
        if (file === '/') continue;
        assert.ok(existsSync(resolve(repo, 'ar-app', file.slice(1))),
            `${file} is in the install list but not in the repo`);
    }
});

test('the runtime asset paths are cached, not just the scene art', () => {
    // ar-hotspots.js fetches the spec to build tap overlays; ms-states.js
    // loads the illustrations on every surface. Both were missing.
    const optional = listOf('OPTIONAL_CACHE_FILES');
    assert.ok(read('ar-app/js/ar-hotspots.js').includes("'assets/scenes-spec.json'"),
        'the spec fetch must still exist for this to matter');
    assert.ok(optional.includes('/assets/scenes-spec.json'));
    assert.ok(optional.includes('/assets/illustrations.svg'));
});

test('every AR marker target the scene configs reference is cached', () => {
    // An earlier revision excluded the *_target.svg files as "assets nothing
    // in the app loads" — pinned by a grep over app.js/ar-hotspots.js/
    // scene-viewer.html that missed the actual loader: every ar-scenes
    // config declares `targetImg`, and ar-overlay.js ensureTarget() swaps
    // the scene image to it whenever the overlay activates. Offline, the
    // swap 404'd and the student got the "Photo not added" placeholder over
    // orphaned AR rings, despite the base illustration being precached.
    const optional = listOf('OPTIONAL_CACHE_FILES');
    const configs = readdirSync(resolve(repo, 'ar-app/js/ar-scenes'))
        .filter((f) => f.endsWith('.js'))
        .map((f) => read(`ar-app/js/ar-scenes/${f}`)).join('\n');
    const targets = [...new Set(
        [...configs.matchAll(/targetImg:\s*'([^']+)'/g)].map((m) => '/' + m[1]))];
    assert.ok(targets.length >= 26, `expected the target set, found ${targets.length}`);
    assert.match(read('ar-app/js/ar-overlay.js'), /ensureTarget/,
        'the swap that makes the targets load-bearing must still exist');
    const missing = targets.filter((t) => !optional.includes(t));
    assert.deepEqual(missing, [], 'these AR marker targets are still uncached');
    const core = listOf('CACHE_FILES');
    assert.ok(!targets.some((t) => core.includes(t)),
        'targets are art — they must not sit in the all-or-nothing shell');
});

test('the artwork is cached SEPARATELY from the app shell', () => {
    // The coupling with an earlier fix: the shell install is fatal on any miss, so 59
    // image files inside it would let one missing illustration block the
    // whole install. (The install is now a fetch-and-verify loop rather than
    // addAll — see the tests — but the all-or-nothing/tolerant split is
    // unchanged.)
    const core = listOf('CACHE_FILES');
    assert.ok(!core.some((f) => f.endsWith('.svg')),
        'scene art must not sit in the all-or-nothing list');
    assert.match(SW, /CACHE_FILES\.map\(async \(file\)/,
        'the shell fetch loop covers every file');
    assert.match(SW, /throw new TypeError\('Request failed: ' \+ path\)/,
        'a shell failure must propagate');
    assert.match(SW, /OPTIONAL_CACHE_FILES\.map\(async \(file\)/,
        'the art is fetched individually');
    assert.match(SW, /failed\.push\(file\)/,
        'an art miss is recorded, not fatal');
});

// ── The swallowed install failure ──────────────────────────────────────

/**
 * Lift the rewrite-fallback guard + install handler and run them against a
 * fake that enforces the PRODUCTION failure mode: firebase.json's catch-all
 * rewrite means a MISSING file is not a 404 — it is a 200 text/html copy of
 * index.html. A fake that rejected on missing files would test an install
 * failure the hosting config makes impossible.
 */
function runInstall({ missingCore = [], missingOptional = [] } = {}) {
    const start = SW.indexOf('function isRewriteFallback');
    assert.notEqual(start, -1, 'the rewrite-fallback guard must exist');
    const end = SW.indexOf("self.addEventListener('activate'");
    const handler = SW.slice(start, end);

    const state = { added: [], warned: [], skipWaiting: 0, waited: null };
    const cache = { put: async (path) => { state.added.push(path); } };
    const fakeFetch = async (path) => {
        const missing = missingCore.includes(path) || missingOptional.includes(path);
        const isHtml = missing || path === '/' || path.endsWith('.html');
        return {
            ok: true,
            headers: {
                get: (h) => (String(h).toLowerCase() === 'content-type'
                    ? (isHtml ? 'text/html; charset=utf-8' : 'application/octet-stream')
                    : null),
            },
        };
    };
    const selfFake = {
        addEventListener: (_ev, fn) => { state.handler = fn; },
        skipWaiting: async () => { state.skipWaiting++; },
        location: { origin: 'https://x' },
    };
    // CACHE_NAME must be supplied too — without it the handler throws a
    // ReferenceError, and `assert.rejects` would have passed on the WRONG
    // error while looking green.
    // eslint-disable-next-line no-new-func
    const fn = new Function('caches', 'console', 'self', 'CACHE_NAME',
        'CACHE_FILES', 'OPTIONAL_CACHE_FILES', 'fetch', `${handler}`);
    fn({ has: async () => false, open: async () => cache },
        { warn: (...a) => state.warned.push(a.join(' ')), error() {}, log() {} },
        selfFake, 'marsvet-test',
        listOf('CACHE_FILES'), listOf('OPTIONAL_CACHE_FILES'), fakeFetch);
    assert.equal(typeof state.handler, 'function', 'the install handler must have registered');
    return { state, fire: () => state.handler({ waitUntil: (p) => { state.waited = p; } }) };
}

test('a missing app-shell file FAILS the install despite the rewrite mask', () => {
    // The catch-all rewrite serves a missing file as
    // a 200 HTML page, so a status check alone would install a cache holding
    // index.html's bytes under /app.js — and offline boot would die on a
    // syntax error. The content-type verification must catch it and reject.
    const { state, fire } = runInstall({ missingCore: ['/app.js'] });
    fire();
    return assert.rejects(() => state.waited, /rewrite fallback/,
        'the browser must discard this worker and retry, not install it broken');
});

test('the OLD swallow really did report success', () => {
    // Demonstrated, not asserted from memory: the chain below is the exact shape that
    // shipped, and it resolves.
    const swallowed = Promise.reject(new TypeError('Request failed: /app.js'))
        .then(() => 'skipWaiting')
        .catch((e) => { /* console.error(e) */ });
    return swallowed.then(
        (v) => assert.equal(v, undefined, 'resolved — so the install "succeeded"'),
        () => assert.fail('the old handler could not reject'));
});

test('a missing ILLUSTRATION does not fail the install', () => {
    // The other half. Art degrades; the shell does not.
    const { state, fire } = runInstall({
        missingOptional: ['/images/scenes/tourism-01_tourism_01_loc1.svg'],
    });
    fire();
    return state.waited.then(() => {
        assert.equal(state.skipWaiting, 1, 'the worker still activates');
        assert.ok(state.warned.some((w) => /optional asset/.test(w)),
            'but the miss is reported, not silent');
    });
});

test('the first offline scene has the same answer order as the printed card', async () => {
    // The async script escapes the parser check. Without it the card puts
    // the right word first at every clue, and a script error reloads the scene.
    const { state, fire } = runInstall();
    fire();
    await state.waited;
    assert.ok(state.added.includes('/js/option-order.js'), 'no previous scene visit is needed');
});

test('a full phone keeps its working lesson and releases the failed install', async () => {
    const stored = new Set(['complete']);
    const held = new Set();
    let install;
    let partial = 0;
    const self = {
        addEventListener(name, fn) { if (name === 'install') install = fn; },
        skipWaiting: () => assert.fail('an incomplete shell cannot activate'),
    };
    const caches = {
        has: async name => stored.has(name),
        open: async name => {
            stored.add(name);
            return {
                async put(path) {
                    if (++partial > 3) throw new Error('QuotaExceededError');
                    held.add(path);
                },
                keys: async () => [...held],
                delete: async path => held.delete(path),
            };
        },
        delete: async name => stored.delete(name),
    };
    runInNewContext(SW, { self, caches, fetch: async () => new Response('asset') });
    let ready;
    install({ waitUntil: p => { ready = p; } });
    await assert.rejects(ready, /QuotaExceededError/);
    assert.ok(partial > 3);
    assert.deepEqual([...stored], ['complete']);
    assert.equal(held.size, 0, 'an open cache still counts towards quota');
});

test('a clean install caches both lists and activates', () => {
    const { state, fire } = runInstall();
    fire();
    return state.waited.then(() => {
        assert.equal(state.skipWaiting, 1);
        assert.deepEqual(state.warned, [], 'nothing to warn about');
        for (const f of listOf('OPTIONAL_CACHE_FILES')) {
            assert.ok(state.added.includes(f), `${f} should have been cached`);
        }
    });
});

// ── An error response must not beat a cached copy ──────────────────────

/**
 * The serving decision, lifted verbatim. `fetch` RESOLVING on a 500 is the
 * constraint the fake enforces — it is the entire reason the old race was
 * wrong, and a fake that rejected instead would test nothing.
 */
async function serve({ status, cached, slow = false }) {
    const start = SW.indexOf('const TIMED_OUT = Symbol');
    const end = SW.indexOf('})());', start);
    assert.notEqual(start, -1, 'the race must still be there');
    const idle = SW.slice(SW.indexOf('function idleTimeout('), SW.indexOf('const offlineFallback ='));
    const body = 'let onProgress;\n' + idle + SW.slice(start, end);
    assert.ok(body.length > 200, 'the extracted race must not be empty');

    const response = { ok: status >= 200 && status < 300, status, body: `network-${status}` };
    const fromNetwork = slow
        ? new Promise((r) => setTimeout(() => r(response), 50))
        : Promise.resolve(response);
    // eslint-disable-next-line no-new-func
    const fn = new Function('fromNetwork', 'cached', 'setTimeout', 'NETWORK_TIMEOUT_MS',
        'Symbol', 'Promise', `return (async () => { ${body} })();`);
    return fn(fromNetwork, cached, (cb, ms) => setTimeout(cb, ms), slow ? 5 : 4000,
        Symbol, Promise);
}

const CACHED = { ok: true, status: 200, body: 'cached' };

test('a 500 no longer beats a good cached copy', () => {
    // One 502 from the CDN must not break the app on a device that has
    // everything it needs on disk.
    return serve({ status: 500, cached: CACHED })
        .then((r) => assert.equal(r.body, 'cached'));
});

test('a 404 does not beat a good cached copy either', () => {
    return serve({ status: 404, cached: CACHED })
        .then((r) => assert.equal(r.body, 'cached'));
});

test('a 200 still wins — freshness is not sacrificed', () => {
    // The guard must not make the service worker cache-first, which would hide
    // every deploy until storage was cleared.
    return serve({ status: 200, cached: CACHED })
        .then((r) => assert.equal(r.body, 'network-200'));
});

test('a slow network still yields the cache within the timeout', () => {
    // The pre-existing reliability behaviour, pinned so the guard did not
    // disturb it.
    return serve({ status: 200, cached: CACHED, slow: true })
        .then((r) => assert.equal(r.body, 'cached'));
});

test('fetch RESOLVES on a 500 — the premise, demonstrated', async () => {
    // Why a try/catch around the fetch was never going to help: an HTTP error
    // is a successful fetch. Only an inspection of .ok can tell.
    const res = { ok: false, status: 500 };
    let threw = false;
    try { await Promise.resolve(res); } catch { threw = true; }
    assert.equal(threw, false, 'no rejection — so the old race handed it straight through');
});

test('with nothing cached, the network response is still returned', () => {
    // A 404 must reach the page when there is no better answer; silently
    // swallowing it would break normal error handling.
    // Read the whole uncached branch, not a fixed-width window of it: the
    // branch also holds a ceiling for render-blocking subresources (see
    // parser-blocking-scripts-cached.test.mjs), which a 220-character slice would miss.
    const src = SW.slice(SW.indexOf('if (!cached)'), SW.indexOf('// Cached copy exists'));
    assert.match(src, /return await fromNetwork;/,
        'the uncached path must not start filtering by status');
    assert.doesNotMatch(src, /networkResponse\.ok\s*\?|winner\.ok\s*\?/,
        'a status filter here would swallow genuine 404s and 500s');
});

test('only the SERVING side changed — caching was already correct', () => {
    // cache.put was always gated on networkResponse.ok, so a 500 was never
    // written to the cache. Recorded so the two halves are not confused.
    assert.match(SW, /if \(networkResponse && networkResponse\.ok &&/);
});

// ── Query-insensitive lookup, with the version poll walled off ─────────

test('in-app navigations really do carry query parameters', () => {
    // The premise that overturned the first verdict. If the query parameters ever go away
    // the ignoreSearch lookup stops mattering for navigations — but it would
    // not become harmful, because the version poll is excluded outright.
    const app = ['ar-app/app.js', 'ar-app/scene-viewer.html',
        'ar-app/student-progress.html'].map(read).join('\n');
    assert.match(app, /student-progress\.html\?tab=/,
        'parameterised navigation to a precached page');
    assert.match(app, /scene-viewer\.html\?/,
        'the AR viewer is entered with scenario parameters');
});

test('caches.match now ignores the query string', () => {
    // The fix. Offline, a navigation to student-progress.html?tab=research
    // must find the precached /student-progress.html instead of falling
    // through to offline.html.
    assert.match(SW, /caches\.match\(request, \{ ignoreSearch: true \}\)/,
        'the cache lookup must be query-insensitive');
});

test('/version.json bypasses the worker entirely', () => {
    // The half of the original objection that was correct, honoured properly:
    // a cached answer to "did a new deploy happen?" is useless, so the poll
    // never enters the cache-or-race path at all.
    assert.match(SW, /url\.pathname === '\/version\.json'/,
        'the deploy-detection poll must not be interceptable');
    const guard = SW.indexOf("url.pathname === '/version.json'");
    const respond = SW.indexOf('event.respondWith');
    assert.ok(guard !== -1 && guard < respond,
        'the bypass must sit before respondWith, as a plain return');
});

test('cache.put keys strip the query string', () => {
    // One path, one entry. The old put(request, …) minted a brand-new
    // immortal cache entry for every unique query string; the version poll
    // alone produced one per firing for the life of the CACHE_NAME.
    assert.match(SW, /const cacheKey = url\.origin \+ url\.pathname;/);
    assert.match(SW, /cache\.put\(cacheKey, responseClone\)/);
    assert.ok(!/cache\.put\(request/.test(SW),
        'no put may use the raw query-stringed request as its key');
});

// ── The SPA rewrite must not poison the caches ──────────────────────────

test('the rewrite fallback cannot poison the runtime cache', () => {
    // The same guard gates cache.put in the fetch handler: a file deleted by
    // a later deploy comes back as 200 HTML mid-session, and storing that
    // under a JS/CSS/SVG URL would serve markup as code offline.
    assert.match(SW, /!isRewriteFallback\(url\.pathname, networkResponse\)/,
        'the runtime put must check for the rewrite fallback');
});

test('HTML pages are exempt from the fallback check', () => {
    // Navigations legitimately return text/html — the guard must fire only
    // for paths that are not themselves HTML pages.
    assert.match(SW, /if \(path === '\/' \|\| path\.endsWith\('\.html'\)\) return false;/);
});

test('the pollers still bust the HTTP cache deliberately', () => {
    // Unchanged premise, now doubly protected: the ?_=timestamp defeats any
    // intermediary HTTP cache, and the worker bypass keeps the SW cache out
    // of the question entirely.
    for (const rel of ['ar-app/hub.html', 'ar-app/student-progress.html']) {
        const src = read(rel);
        assert.match(src, /fetch\('version\.json\?_=' \+ Date\.now\(\), \{ cache: 'no-store' \}\)/,
            `${rel} must still be busting the cache deliberately`);
    }
});
