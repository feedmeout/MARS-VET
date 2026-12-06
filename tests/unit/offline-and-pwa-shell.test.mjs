/**
 * The app shell when the network is not there.
 *
 * ── Every uncached page silently became the entry screen ─────────────
 *
 * The service worker's navigation fallback was:
 *
 *     return caches.match('/index.html').then(idx => idx || 503)
 *
 * So ANY page it had not cached resolved to the app's front door. A student
 * who tapped the questionnaire link with no signal was returned to the start:
 * no error, no explanation, and no reason to think anything had failed except
 * that they were somewhere they had not asked to be. Twice in a row it reads
 * as the link being broken.
 *
 * The SW's own precache comment already knew the shape of the bug — "Without them
 * the SW's offline navigation fallback serves index.html in their place,
 * silently stranding the student back on the app entry" — and
 * research-questionnaire.html had been left off the list.
 *
 * Two things fixed: the questionnaire is precached (it is genuinely
 * offline-capable — flushQueue queues a submission and flushes it on reconnect), and
 * the fallback is a real page that says what happened.
 *
 * ── Only index.html carried the PWA metas ────────────────────────────
 *
 * The service worker registers at scope '/', so it already controls every page
 * on the origin. What was per-page and missing was the manifest link, the iOS
 * home-screen icon and the theme colour — so installing from, or landing on,
 * any page other than index.html lost all three.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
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

test('the navigation fallback is no longer index.html', () => {
    // The finding.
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
    // The page the finding named. It queues offline and flushes on reconnect,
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
    assert.ok(!/<script[^>]+src=/i.test(OFFLINE), 'no external script');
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

test('its claim about saved work is hedged correctly', () => {
    // "Anything you have ALREADY SAVED is safe" — not "your work is saved",
    // which offline.html cannot know. Same discipline as an earlier fix's deadline overlay.
    assert.match(OFFLINE, /already saved on your device is safe/);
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
