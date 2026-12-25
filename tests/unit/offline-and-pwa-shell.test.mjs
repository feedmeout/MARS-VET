/**
 * The app shell when the network is not there.
 *
 * ── An uncached page does not become the entry screen ─────────────────
 *
 * The service worker's navigation fallback must not be
 *
 *     return caches.match('/index.html').then(idx => idx || 503)
 *
 * because ANY page it had not cached would then resolve to the app's front door: a
 * student who tapped the questionnaire link with no signal would be returned to the
 * start with no explanation. The SW's own precache comment names the shape ("Without
 * them the SW's offline navigation fallback serves index.html in their place,
 * silently leaving the student back on the app entry"), so the questionnaire is
 * precached (it is genuinely offline-capable: flushQueue queues a submission and
 * flushes it on reconnect) and the fallback is a real page that says what happened.
 *
 * ── Every page carries the PWA metas ─────────────────────────────────
 *
 * The service worker registers at scope '/', so it controls every page on the
 * origin. What is per-page is the manifest link, the iOS home-screen icon and the
 * theme colour, so installing from, or landing on, any page has all three, not
 * only index.html.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => repoSource(rel);
const exists = (rel) => existsSync(resolve(repo, rel));

const SW = read('ar-app/sw.js');
const OFFLINE = read('ar-app/offline.html');

// Every page a student or teacher can land on.
const PAGES = [
    'index.html', 'hub.html', 'student-login.html', 'student-progress.html',
    'scene-viewer.html', 'research-questionnaire.html', 'paper-survey.html',
    'teacher-login.html',
];

// ---------------------------------------------------------------------------
// The fallback is a real page.
// ---------------------------------------------------------------------------

test('the navigation fallback is not index.html', () => {
    // The fallback is a real page.
    const at = SW.indexOf('const offlineFallback = () => {');
    assert.notEqual(at, -1, 'the fallback was renamed');
    const body = SW.slice(at, SW.indexOf('\n    };', at));
    assert.match(body, /caches\.match\('\/offline\.html'\)/);
    const iOff = body.indexOf("caches.match('/offline.html')");
    const iIdx = body.indexOf("caches.match('/index.html')");
    assert.ok(iOff !== -1 && iOff < iIdx,
        'the offline page must be tried before the entry screen');
});

test('index.html survives as the SECOND fallback', () => {
    // If the offline page itself is somehow not cached, the old behaviour is
    // still better than a bare 503.
    const at = SW.indexOf('const offlineFallback = () => {');
    const body = SW.slice(at, SW.indexOf('\n    };', at));
    assert.match(body, /caches\.match\('\/index\.html'\)/);
    assert.match(body, /503/, 'and a 503 remains the last resort');
});

test('the offline page is precached', () => {
    // A fallback that is not cached cannot be served when the network is down,
    // which is the only time it is ever needed.
    const list = SW.slice(SW.indexOf('const CACHE_FILES = ['), SW.indexOf('];', SW.indexOf('const CACHE_FILES = [')));
    assert.match(list, /'\/offline\.html'/);
});

test('the questionnaire is precached too', () => {
    // The questionnaire page. It queues offline and flushes on reconnect,
    // so caching it means a student can actually answer on a dead network
    // rather than being bounced.
    const list = SW.slice(SW.indexOf('const CACHE_FILES = ['), SW.indexOf('];', SW.indexOf('const CACHE_FILES = [')));
    assert.match(list, /'\/research-questionnaire\.html'/);
});

test('the offline page exists', () => {
    assert.ok(exists('ar-app/offline.html'));
});

test('and it fetches NOTHING to render', () => {
    // It is displayed precisely when the network is unavailable. A stylesheet,
    // font or script it had to fetch would be the one thing guaranteed not to
    // arrive.
    // Its scripts (the language switch and the CSP reporter, kept out of the
    // page because the Content-Security-Policy refuses inline script) are
    // same-origin files the service worker precaches with the page itself,
    // so they arrive from the cache exactly when the page does.
    const precache = SW.slice(SW.indexOf('const CACHE_FILES = ['), SW.indexOf('];', SW.indexOf('const CACHE_FILES = [')));
    // The page as served, without its scripts written back into it.
    const served = readFileSync(resolve(repo, 'ar-app/offline.html'), 'utf8');
    const scripts = [...served.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0, 'the page still has its language switch');
    for (const [, attrs, body] of scripts) {
        const src = /\ssrc="([^"]+)"/.exec(attrs);
        assert.ok(src, 'no inline script (the policy refuses it)');
        assert.equal(body.trim(), '', 'a script with a src carries no code');
        assert.match(src[1], /^\/js\/[\w/.-]+\.js$/, `${src[1]}: a same-origin file, named from the site root`);
        assert.ok(precache.includes(`'${src[1]}'`), `${src[1]} is precached with the page`);
    }
    assert.ok(!/<link[^>]+rel=["']stylesheet/i.test(OFFLINE), 'no external stylesheet');
    assert.ok(!/@import/i.test(OFFLINE), 'no CSS @import');
    assert.ok(!/https?:\/\//i.test(OFFLINE.replace(/<!--[\s\S]*?-->/g, '')),
        'no absolute URL outside comments');
});

test('it says what happened, in both languages', () => {
    assert.match(OFFLINE, /You are offline/);
    assert.match(OFFLINE, /Είσαι εκτός σύνδεσης/);
    // And offers the two things worth offering.
    assert.match(OFFLINE, /location\.reload\(\)/, 'a retry');
    // Absolute, not relative: the fallback page is served as the response
    // body for WHATEVER URL failed, so a relative href resolved against a
    // subdirectory path (teacher-dashboard/, analytics/) pointed at a
    // nonexistent nested copy — which was itself uncached, so tapping
    // "Back to the app" just re-served the offline page.
    assert.match(OFFLINE, /href="\/index\.html"/, 'an absolute way back into the app');
});

test('it reads the same language key the app writes', () => {
    // A fallback that speaks a different language from the page the student
    // was trying to reach is its own small failure.
    assert.match(OFFLINE, /localStorage\.getItem\('marsvet_language'\)/);
    assert.match(OFFLINE, /catch \(e\) \{\}/, 'storage access must not throw here');
});

// A demo tab keeps its language under the demo's own prefix, so the page that
// says there is no line came up in English in a Greek demo.
// Fails against the unmodified tree: 1 of 1.
test('in a demo tab it speaks the language of the demo', () => {
    const source = readFileSync(resolve(repo, 'ar-app/js/pages/offline/language.js'), 'utf8');
    const demo = readFileSync(resolve(repo, 'ar-app/js/demo-storage.js'), 'utf8');
    const languageOf = (local, session) => {
        const store = (o) => ({ getItem: (k) => (k in o ? o[k] : null) });
        const document = { documentElement: { lang: 'el' }, getElementById: () => null };
        new Function('localStorage', 'sessionStorage', 'document', source)(store(local), store(session), document);
        return document.documentElement.lang;
    };
    const tabs = {
        'demo-open:': { 'marsvet-demo-mode': '1' },
        'demo-walk:': { 'marsvet-demo-mode': '1', 'marsvet-demo-walkthrough': '1' },
        'demo-cam:': { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' },
    };
    for (const [prefix, session] of Object.entries(tabs)) {
        assert.ok(demo.includes(`'${prefix}'`), `js/demo-storage.js still uses ${prefix}`);
        assert.equal(languageOf({ [prefix + 'marsvet_language']: 'el', marsvet_language: 'en' }, session), 'el', prefix);
        assert.equal(languageOf({ [prefix + 'marsvet_language']: 'en', marsvet_language: 'el' }, session), 'en', prefix);
    }
    assert.equal(languageOf({ marsvet_language: 'el' }, {}), 'el');
    assert.equal(languageOf({}, {}), 'en');
});

test('its claim about saved work is hedged correctly', () => {
    // "saved stays on your device" — not "your work is saved",
    // which offline.html cannot know. Same discipline as an earlier fix's deadline overlay.
    assert.match(OFFLINE, /saved stays on your device/);
    assert.ok(!/your work (has been|is) saved\b/i.test(OFFLINE),
        'the offline page must not assert a save it cannot verify');
});

// ---------------------------------------------------------------------------
// The install story is the same from every page.
// ---------------------------------------------------------------------------

for (const page of PAGES) {
    test(`${page} carries the PWA metas`, () => {
        const html = read('ar-app/' + page);
        assert.match(html, /<link rel="manifest" href="manifest\.json">/, 'manifest');
        assert.match(html, /<meta name="theme-color" content="#121A24">/, 'theme colour');
        assert.match(html, /rel="apple-touch-icon"/, 'iOS home-screen icon');
    });
}

test('the icon the metas point at actually exists', () => {
    // The fix landed apple-touch-icon.png for index.html; every page now
    // references it, so a rename would break eight pages instead of one.
    assert.ok(exists('ar-app/icons/apple-touch-icon.png'));
});

test('the manifest exists and is valid JSON with a root scope', () => {
    const m = JSON.parse(read('ar-app/manifest.json'));
    assert.equal(m.scope, '/');
    assert.ok(Array.isArray(m.icons) && m.icons.length > 0);
});

test('the service worker still registers at root scope', () => {
    // Root scope is why only the metas needed adding: one registration already
    // covers every page. If the scope ever narrows, each page would need its
    // own registration and the row would be wrong.
    const OM = read('ar-app/js/offline-manager.js');
    assert.match(OM, /navigator\.serviceWorker\.register\('\/sw\.js'/);
    assert.match(OM, /scope: '\/'/);
});
