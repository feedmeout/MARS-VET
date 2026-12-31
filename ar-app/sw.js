/**
 * MARS-VET Service Worker
 *
 * Provides offline capability for the pilot:
 * - Caches essential app files (all-or-nothing shell + best-effort artwork)
 * - Serves them network-first with a timeout, cache on failure
 *
 * It does NOT queue analytics (FirebaseService's localStorage queue and
 * Firestore persistence do that — see the message handler) and it does
 * not draw the offline indicator (js/offline-manager.js does).
 */

// CACHE_NAME is auto-bumped on every deploy by bump-version.mjs (the
// hosting predeploy hook in firebase.json). It tracks the current git
// short-SHA so a new build always invalidates the previous service-worker
// cache — no manual increment needed. The network-first fetch handler
// below still does the heavy lifting for content freshness; the bump is
// the safety net for the install list itself.
const CACHE_NAME = 'marsvet-2fa5f38';
const OFFLINE_QUEUE_NAME = 'marsvet-offline-queue';

// Files to cache for offline use
const CACHE_FILES = [
    '/',
    '/index.html',
    '/app.js',
    '/app-styles.css',
    '/icons.css',
    // The station page (role card, team brief, scene doorway, team block,
    // words) — cached with the app shell so an offline install never serves
    // the page without its model, renderer or styles.
    '/briefing-v3.css',
    '/js/brief-model.js',
    '/js/briefing-v3.js',
    // Pages the student flow navigates to. Without them the SW's offline
    // navigation fallback serves index.html in their place, silently
    // stranding the student back on the app entry.
    '/scene-viewer.html',
    '/student-progress.html',
    '/student-login.html',
    // The questionnaire was missing from CACHE_FILES, so an offline tap on
    // its link hit the navigation fallback below. It is a genuinely offline-
    // capable page: it queues a submission locally and flushes it on
    // reconnect, so caching it lets a student answer on a dead network.
    '/research-questionnaire.html',
    // The PAPER arm's kiosk, and the component that draws it. Cached for
    // the same reason as the questionnaire, and with the same
    // consequence in the same room if it were missing: the kiosk IS the paper arm's only in-lesson
    // process measure (paper_micro_surveys — the turn-balance and info-sharing
    // proxies), and it queues locally and flushes on reconnect exactly as the
    // questionnaire does. Every AR student page above was already cached, so on
    // a dead network the AR arm kept collecting and the paper arm silently
    // stopped — a medium asymmetry on data collection, not a convenience gap.
    // Every other dependency of the page was already here; only the two
    // entries below were missing.
    '/paper-survey.html',
    '/components/paper-micro-survey.js',
    // The kiosk pages' anonymous sign-in (paper-survey.html, research-questionnaire.html).
    '/js/kiosk-auth.js',
    // And the fallback itself, which is useless if it is not cached.
    '/offline.html',
    // Bundle-split scenario data: the canonical source of
    // truth lives at /scenarios-data.js but the deployed pages load
    // the three split files below instead. /scenarios-data.js is no longer
    // referenced from any HTML — keep it out of the cache list to save
    // ~1.7 MB of duplicate offline storage.
    '/scenarios-shared.js',
    '/scenarios-hvac.js',
    '/scenarios-tourism.js',
    '/manifest.json',
    '/firebase-config.js',
    // MV.fb.ensure, which starts Firebase: every page that loads
    // firebase-config.js loads it right after.
    '/js/fb/fb-init.js',
    // The Firebase SDK, served from this site since it was self-hosted
    // (vendor/firebase/<version>/). Every precached page that uses Firebase
    // loads these four as parser-blocking tags, so they are cached with the
    // shell; offline, a page without them stops at its first Firebase call.
    // The folder is versioned, so an upgrade changes these paths here too.
    // (Storage, the fifth file, is loaded on demand by teacher pages only.)
    '/vendor/firebase/12.14.0/firebase-app-compat.js',
    '/vendor/firebase/12.14.0/firebase-app-check-compat.js',
    '/vendor/firebase/12.14.0/firebase-auth-compat.js',
    '/vendor/firebase/12.14.0/firebase-firestore-compat.js',
    // Core JS modules
    // The «ΕΛ | EN» language switch of every student page, and its style.
    '/js/lang-switch.js',
    '/lang-switch.css',
    '/js/role-marker.js',
    '/js/contribution-types.js',
    '/js/condition-system.js',
    '/js/research-config.js',
    '/js/pseudonymised-ids.js',
    '/js/answer-match.js',
    // index.html loads answer-key.js for the revision phase's model answers, and
    // a parser-blocking script on a precached page has to be precached too or
    // the page dies at that tag offline.
    '/js/answer-key.js',
    '/js/cases-framework.js',
    '/js/collaboration-ui.js',
    '/js/narrative-branching.js',
    '/js/decision-text.js',
    '/js/recorder-seat.js',
    '/js/decision-system.js',
    '/js/rashomon-narrative.js',
    '/js/living-story.js',
    '/js/collab-scene.js',
    '/js/guide-lines.js',
    '/js/dialogue-system.js',
    '/js/vocab-popup.js',
    '/js/vocab.js',
    '/js/vocab-spec.json',
    // Session management
    '/js/session-timer.js',
    '/js/session-lock.js',
    '/js/ar-session-guard.js',
    '/js/phase-timer.js',
    '/js/team-composition.js',
    '/js/role-compliance.js',
    '/js/writing-task-timer.js',
    '/js/offline-manager.js',
    // Team management
    '/js/team-manager.js',
    '/js/role-rotation.js',
    '/js/subjects-registry.js',
    '/js/team-size.js',
    '/js/scenario-normalize.js',
    // Same-origin scripts that the precached student pages load as ordinary
    // parser-blocking <script src> tags, and that were never listed here.
    //
    // The cost was not merely "no offline support for the three scripts". An
    // UNCACHED request is the one branch of the fetch handler below with no
    // network timeout — it must wait, because there is nothing to fall back
    // to. A stalled connection (half-open socket, captive portal, the exact
    // case NETWORK_TIMEOUT_MS exists for) therefore hung the request for as
    // long as the socket stayed open, and because the script tags block the HTML
    // parser, NOTHING after them ever ran: app.js never booted, so the page
    // sat inert behind the browser's own spinner with no error, no watchdog
    // teardown and no recovery — and a reload did exactly the same thing.
    // Caching them moves every one of the scripts onto the timeout-guarded path.
    '/analytics/erasure-filter.js',
    // The worst of the three, because the app writes demo-mode.js into the
    // document itself: firebase-config.js document.write()s it whenever the
    // per-tab demo flag is set, making it parser-blocking on EVERY page of the
    // demo — the first thing a new visitor ever sees, and the one script that
    // no <script src> grep over the HTML would ever surface.
    '/js/demo-mode.js',
    // Written with it: demo-storage.js just before it on every demo page,
    // demo-walkthrough.js by it in a walkthrough tab. Parser-blocking too.
    '/js/demo-storage.js',
    '/js/demo-walkthrough.js',
    // App-shell modules index.html loads on every visit
    '/js/error-reporting.js',
    // The guest/declined rule. Precached deliberately: if guest-mode.js fails to
    // load, the analytics gates that ask it fall back to ConsentManager, which
    // does not exist on the AR page — the exact hole it was added to close.
    '/js/guest-mode.js',
    '/js/ui-dialogs.js',
    '/js/ms-states.js',
    '/js/tour.js',
    '/js/tour-steps.js',
    // AR scene viewer + per-location overlay configs
    '/js/ar-hotspots.js',
    '/js/custom-scenes.js',
    '/js/ar-overlay-spec.js',
    '/js/ar-overlay.js',
    '/js/option-order.js',
    '/js/ar-lively.js',
    '/js/ar-depth.js',
    // A teacher's scene in 3D: the object pool reads its picture. The models
    // and three.js are not precached: they load when "See in 3D" is tapped.
    '/js/object-pool.js',
    '/js/scene-3d.js',
    // Camera AR mode (behind its switch). MindAR and the station targets are
    // NOT precached: they load only when a station starts the camera, and a
    // camera that cannot load them falls back to the screen view.
    '/js/camera-ar-config.js',
    '/js/camera-mode.js',
    '/js/ar-scenes/hvac-refrigeration-01_condenser_unit.js',
    '/js/ar-scenes/hvac-refrigeration-01_walk_in_cooler.js',
    '/js/ar-scenes/hvac-refrigeration-02_compressor_unit.js',
    '/js/ar-scenes/hvac-refrigeration-02_freezer_interior.js',
    '/js/ar-scenes/hvac-refrigeration-03_customer_view.js',
    '/js/ar-scenes/hvac-refrigeration-03_technician_view.js',
    '/js/ar-scenes/hvac-refrigeration-04_indoor_units_area.js',
    '/js/ar-scenes/hvac-refrigeration-04_outdoor_unit_area.js',
    '/js/ar-scenes/hvac-refrigeration-05_repair-in-progress.js',
    '/js/ar-scenes/hvac-refrigeration-05_walk-in-cooler.js',
    '/js/ar-scenes/hvac-refrigeration-06_electrical-room.js',
    '/js/ar-scenes/hvac-refrigeration-06_server-room.js',
    '/js/ar-scenes/hvac-refrigeration-x1_condensing_unit.js',
    '/js/ar-scenes/hvac-refrigeration-x1_pipe_run.js',
    '/js/ar-scenes/tourism-01_tourism_01_loc1.js',
    '/js/ar-scenes/tourism-01_tourism_01_loc2.js',
    '/js/ar-scenes/tourism-02_tourism_02_loc1.js',
    '/js/ar-scenes/tourism-02_tourism_02_loc2.js',
    '/js/ar-scenes/tourism-03_tourism_03_loc1.js',
    '/js/ar-scenes/tourism-03_tourism_03_loc2.js',
    '/js/ar-scenes/tourism-04_tourism_04_loc1.js',
    '/js/ar-scenes/tourism-04_tourism_04_loc2.js',
    '/js/ar-scenes/tourism-05_tourism_05_loc1.js',
    '/js/ar-scenes/tourism-05_tourism_05_loc2.js',
    '/js/ar-scenes/tourism-06_tourism_06_loc1.js',
    '/js/ar-scenes/tourism-06_tourism_06_loc2.js',
    '/js/ar-scenes/tourism-x1_tourism_x1_loc1.js',
    '/js/ar-scenes/tourism-x1_tourism_x1_loc2.js',
    '/js/ar-scenes/week0-ministry-01_calibration_office.js',
    '/js/ar-scenes/week0-ministry-01_licensing_counter.js',
    // The page code that was inline before the Content-Security-Policy
    // refused inline script (firebase.json): every precached page loads its
    // handlers' file (js/actions/) and its own blocks (js/pages/) as ordinary
    // parser-blocking tags, after js/csp-report.js and js/event-actions.js.
    '/js/csp-report.js',
    '/js/event-actions.js',
    // The helpers every page shares (window.MV), loaded right after the
    // handlers file on every page.
    '/js/shared/mv-core.js',
    '/js/actions/index.js',
    '/js/pages/index/short-address.js',
    '/js/pages/index/camera-demo-report.js',
    '/js/pages/index/consent-decided.js',
    '/js/pages/index/me-panel.js',
    '/js/pages/index/help-request.js',
    '/js/pages/index/font-scale.js',
    '/js/pages/index/login-gate.js',
    '/js/pages/index/loading-notice.js',
    '/js/actions/scene-viewer.js',
    '/js/pages/scene-viewer/font-scale.js',
    '/js/pages/scene-viewer/scene-files.js',
    '/js/pages/scene-viewer/controller.js',
    '/js/actions/student-progress.js',
    '/js/pages/student-progress/back.js',
    '/js/pages/student-progress/progress.js',
    '/js/pages/student-progress/leaderboard.js',
    '/js/pages/student-progress/tabs.js',
    '/js/pages/student-progress/update-check.js',
    '/js/actions/student-login.js',
    '/js/pages/student-login/login.js',
    '/js/actions/research-questionnaire.js',
    '/js/pages/research-questionnaire/questionnaire.js',
    '/js/actions/paper-survey.js',
    '/js/pages/paper-survey/kiosk.js',
    '/js/actions/offline.js',
    '/js/pages/offline/language.js',
    // Leaderboard
    '/js/leaderboard-system.js',
    '/js/leaderboard-ui.js',
    // GDPR right-to-erasure
    '/js/data-erasure.js',
    // Login pages i18n
    '/js/login-i18n.js',
    // Student session join (classCode -> classSessions doc)
    '/js/session-join.js',
    // Student session resume (sticky banner + onSnapshot)
    '/js/session-resume.js',
    // Analytics
    '/analytics/la-module.js',
    '/analytics/firebase-service.js',
    // The consent choice kept with the account (js/consent-record.js)
    '/js/consent-record.js'
];

// The artwork the app is built around, which was never cached.
//
// Every location in scenarios-hvac.js / scenarios-tourism.js carries
// `sceneImage: "images/scenes/<id>.svg"` — that illustration IS the AR
// station. None of them were in the install list, so an offline student
// reached each station and saw a broken image. The scenario-card thumbnails
// (app.js), the progress-page thumbnails (student-progress.html) and the
// empty-state illustrations (ms-states.js) were all broken the same way, and
// assets/scenes-spec.json — which ar-hotspots.js fetches to build the tap
// overlays — was missing too, so the hotspots themselves stopped working.
//
// SEPARATE from CACHE_FILES because the optional files are cached BEST-EFFORT. The list
// below is 76 files; folding them into the all-or-nothing addAll would mean
// one missing illustration blocks the entire app shell from installing, and
// The install step (below) now makes that a hard install failure rather than a silent one.
// Art degrades gracefully; the app shell does not.
//
// Both the 30 illustrations the scenario data references AND their 30
// sibling `*_target.svg` files are listed (the twelve scenarios and
// training, plus the library's extension scenes). The targets are not
// "assets nothing in the app loads": every
// ar-scenes config declares `targetImg`, and ar-overlay.js ensureTarget()
// swaps the scene image to it whenever the overlay activates. Offline, a
// missing target would 404, imgEl.onerror would fire the placeholder, and the student would get
// "Photo not added" with orphaned AR rings, even though the base
// illustration is precached.
const OPTIONAL_CACHE_FILES = [
    // Hotspot/overlay spec — fetched by ar-hotspots.js at runtime
    '/assets/scenes-spec.json',
    // Empty-state illustrations, used on every surface via ms-states.js
    '/assets/illustrations.svg',
    // Scene illustrations, one per location
    '/images/scenes/hvac-refrigeration-01_condenser_unit.svg',
    '/images/scenes/hvac-refrigeration-01_walk_in_cooler.svg',
    '/images/scenes/hvac-refrigeration-02_compressor_unit.svg',
    '/images/scenes/hvac-refrigeration-02_freezer_interior.svg',
    '/images/scenes/hvac-refrigeration-03_customer_view.svg',
    '/images/scenes/hvac-refrigeration-03_technician_view.svg',
    '/images/scenes/hvac-refrigeration-04_indoor_units_area.svg',
    '/images/scenes/hvac-refrigeration-04_outdoor_unit_area.svg',
    '/images/scenes/hvac-refrigeration-05_repair-in-progress.svg',
    '/images/scenes/hvac-refrigeration-05_walk-in-cooler.svg',
    '/images/scenes/hvac-refrigeration-06_electrical-room.svg',
    '/images/scenes/hvac-refrigeration-06_server-room.svg',
    '/images/scenes/hvac-refrigeration-x1_condensing_unit.svg',
    '/images/scenes/hvac-refrigeration-x1_pipe_run.svg',
    '/images/scenes/tourism-01_tourism_01_loc1.svg',
    '/images/scenes/tourism-01_tourism_01_loc2.svg',
    '/images/scenes/tourism-02_tourism_02_loc1.svg',
    '/images/scenes/tourism-02_tourism_02_loc2.svg',
    '/images/scenes/tourism-03_tourism_03_loc1.svg',
    '/images/scenes/tourism-03_tourism_03_loc2.svg',
    '/images/scenes/tourism-04_tourism_04_loc1.svg',
    '/images/scenes/tourism-04_tourism_04_loc2.svg',
    '/images/scenes/tourism-05_tourism_05_loc1.svg',
    '/images/scenes/tourism-05_tourism_05_loc2.svg',
    '/images/scenes/tourism-06_tourism_06_loc1.svg',
    '/images/scenes/tourism-06_tourism_06_loc2.svg',
    '/images/scenes/tourism-x1_tourism_x1_loc1.svg',
    '/images/scenes/tourism-x1_tourism_x1_loc2.svg',
    '/images/scenes/week0-ministry-01_calibration_office.svg',
    '/images/scenes/week0-ministry-01_licensing_counter.svg',
    // AR marker targets — ensureTarget() (ar-overlay.js) swaps the scene
    // image to the targets below on every built-in scene, so offline they are as
    // load-bearing as the illustrations above.
    '/images/scenes/hvac-refrigeration-01_condenser_unit_target.svg',
    '/images/scenes/hvac-refrigeration-01_walk_in_cooler_target.svg',
    '/images/scenes/hvac-refrigeration-02_compressor_unit_target.svg',
    '/images/scenes/hvac-refrigeration-02_freezer_interior_target.svg',
    '/images/scenes/hvac-refrigeration-03_customer_view_target.svg',
    '/images/scenes/hvac-refrigeration-03_technician_view_target.svg',
    '/images/scenes/hvac-refrigeration-04_indoor_units_area_target.svg',
    '/images/scenes/hvac-refrigeration-04_outdoor_unit_area_target.svg',
    '/images/scenes/hvac-refrigeration-05_repair-in-progress_target.svg',
    '/images/scenes/hvac-refrigeration-05_walk-in-cooler_target.svg',
    '/images/scenes/hvac-refrigeration-06_electrical-room_target.svg',
    '/images/scenes/hvac-refrigeration-06_server-room_target.svg',
    '/images/scenes/hvac-refrigeration-x1_condensing_unit_target.svg',
    '/images/scenes/hvac-refrigeration-x1_pipe_run_target.svg',
    '/images/scenes/tourism-01_tourism_01_loc1_target.svg',
    '/images/scenes/tourism-01_tourism_01_loc2_target.svg',
    '/images/scenes/tourism-02_tourism_02_loc1_target.svg',
    '/images/scenes/tourism-02_tourism_02_loc2_target.svg',
    '/images/scenes/tourism-03_tourism_03_loc1_target.svg',
    '/images/scenes/tourism-03_tourism_03_loc2_target.svg',
    '/images/scenes/tourism-04_tourism_04_loc1_target.svg',
    '/images/scenes/tourism-04_tourism_04_loc2_target.svg',
    '/images/scenes/tourism-05_tourism_05_loc1_target.svg',
    '/images/scenes/tourism-05_tourism_05_loc2_target.svg',
    '/images/scenes/tourism-06_tourism_06_loc1_target.svg',
    '/images/scenes/tourism-06_tourism_06_loc2_target.svg',
    '/images/scenes/tourism-x1_tourism_x1_loc1_target.svg',
    '/images/scenes/tourism-x1_tourism_x1_loc2_target.svg',
    '/images/scenes/week0-ministry-01_calibration_office_target.svg',
    '/images/scenes/week0-ministry-01_licensing_counter_target.svg',
    // The third-party boot watchdog. Best-effort, NOT part of the shell, and
    // the reasoning is worth stating because it went in the shell list first.
    //
    // The shell list is all-or-nothing: one missing entry fails the whole
    // install, leaving no offline capability at all. So a file only belongs
    // there if the app cannot boot offline without it. The watchdog is the
    // opposite — it exists for a network that accepts connections and then
    // DROPS packets, which leaves the parser stalled for ever. Offline is the
    // other case entirely: requests fail in milliseconds, the parser resumes,
    // and the watchdog stands itself down with nothing to report. Precisely
    // where the shell cache matters is where the watchdog is least needed.
    //
    // Putting it in the shell therefore bought almost nothing and added a new
    // way for the install to fail outright — the same trade already rejected
    // for the icons immediately below.
    '/js/boot-watchdog.js',
    // The paper kiosk's setup persistence, loaded beside the watchdog
    // at the top of paper-survey.html (the kiosk page is precached above, so
    // its every local dependency must be too — paper-arm-instrument).
    '/js/paper-kiosk-setup.js',
    '/js/paper-classes.js',
    // Tab and home-screen icons — every icon manifest.json declares, plus the
    // iOS touch icon. Best-effort rather than part of the shell: a missing
    // icon costs a blank tab, not a broken app, so it must not be able to
    // fail the install.
    '/icons/icon-192.svg',
    '/icons/icon-192.png',
    '/icons/icon-512.svg',
    '/icons/icon-512.png',
    '/icons/apple-touch-icon.png',
    // Thumbnail fallbacks for registry/custom subjects (app.js, student-progress.html)
    '/assets/scenes/hvac-condenser-rooftop.svg',
    '/assets/scenes/hvac-service-panel.svg',
    '/assets/scenes/hvac-walk-in-cooler.svg',
    '/assets/scenes/tourism-hotel-reception.svg',
    '/assets/scenes/tourism-kitchen-pass.svg',
    '/assets/scenes/tourism-restaurant-dining.svg'
];

// A response the SPA rewrite manufactured for a MISSING file.
//
// firebase.json's catch-all rewrite (`** → /index.html`) turns every unknown
// path into a 200 text/html copy of the app shell, so a renamed or deleted
// file never 404s. That voids the naive install-integrity design: addAll
// only rejects on network errors and non-ok statuses, so it would happily
// "succeed" while caching index.html's bytes under a JS module's URL — and
// offline boot would then die on a syntax error instead of the deliberate
// hard install failure below. For any path that is not itself an HTML page,
// an HTML content-type therefore means "the file does not exist".
function isRewriteFallback(path, response) {
    if (path === '/' || path.endsWith('.html')) return false;
    const type = (response.headers.get('content-type') || '').toLowerCase();
    return type.includes('text/html');
}

// Install event - cache essential files
//
// The app-shell failure is no longer swallowed, and a missing
// file is detected even though the SPA rewrite masks it as a 200.
//
// The old handler ended in `.catch(error => console.error(...))`, which
// turned any rejection into a RESOLVED waitUntil: the worker installed and
// activated with a half-populated cache, then reported itself
// offline-capable. A student who went offline discovered the missing pieces
// one blank screen at a time. Letting the install reject is the correct
// behaviour: the browser discards the worker and retries on a later
// navigation, so a transient deploy race heals itself instead of being
// baked in until the next CACHE_NAME bump.
self.addEventListener('install', event => {
    event.waitUntil((async () => {
        // The app shell — all or nothing, and VERIFIED. Every file is
        // fetched and inspected before ANY of them is cached; one missing
        // (or rewrite-masked) file fails the whole install.
        const shell = await Promise.all(CACHE_FILES.map(async (file) => {
            const path = file.startsWith('/') ? file : '/' + file;
            const resp = await fetch(path);
            if (!resp || !resp.ok) {
                throw new TypeError('Request failed: ' + path);
            }
            if (isRewriteFallback(path, resp)) {
                throw new TypeError('Missing file (rewrite fallback): ' + path);
            }
            return [path, resp];
        }));
        const existing = await caches.has(CACHE_NAME);
        const cache = await caches.open(CACHE_NAME);
        const writes = await Promise.allSettled(shell.map(([path, resp]) => cache.put(path, resp)));
        const failure = writes.find(write => write.status === 'rejected');
        if (failure) {
            // Entries in an open cache still use space after its name is deleted.
            if (!existing) {
                const keys = await cache.keys();
                await Promise.all(keys.map(key => cache.delete(key)));
                await caches.delete(CACHE_NAME);
            }
            throw failure.reason;
        }

        // The artwork, cached individually and tolerantly. A missing
        // illustration degrades one station's appearance; it must not cost
        // the whole install. The rewrite-fallback check applies here too —
        // caching the app shell's HTML under an SVG's URL helps nobody.
        const failed = [];
        await Promise.all(OPTIONAL_CACHE_FILES.map(async (file) => {
            try {
                const resp = await fetch(file);
                if (!resp || !resp.ok || isRewriteFallback(file, resp)) {
                    failed.push(file);
                    return;
                }
                await cache.put(file, resp);
            } catch (e) {
                failed.push(file);
            }
        }));
        if (failed.length) {
            console.warn(`[SW] ${failed.length} optional asset(s) not cached:`, failed);
        }

        await self.skipWaiting();
    })());
});

// Activate event - clean up old caches
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(cacheNames => {
                return Promise.all(
                    cacheNames
                        .filter(name => name !== CACHE_NAME)
                        .map(name => {
                            return caches.delete(name);
                        })
                );
            })
            .then(() => {
                return self.clients.claim();
            })
    );
});

// A cached copy takes over only after this much time without progress.
const NETWORK_TIMEOUT_MS = 4000;

// The ceiling for an UNCACHED render-blocking subresource (see the fetch
// handler). Deliberately much longer than NETWORK_TIMEOUT_MS: there is no
// cached copy to fall back to, so cutting the network off early turns a slow
// load into a broken one. The ceiling is a last-resort guard against a frozen page,
// not a performance tuning knob — it sits just past boot-watchdog.js's 9s
// grace so the explanatory panel lands first.
const UNCACHED_BLOCKING_TIMEOUT_MS = 10000;

// A page's address typed without its ending: /demo, /camera-demo/, /hub.
// Hosting answers it with the student app, whose head sends it on to the page
// it names (js/pages/index/short-address.js, the same list).
const SHORT_ADDRESS = /^\/(demo|camera-demo|hub|teacher-login|student-login)\/?$/;

// Network-first. Pages, scripts and styles restart the limit on each chunk.
// The fetch can still refresh the cache after a timeout.
self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);

    // Skip non-GET requests (analytics POSTs, etc.)
    if (request.method !== 'GET') {
        return;
    }

    // Skip cross-origin requests (fonts, reCAPTCHA). Every script library is
    // same-origin now (vendor/<lib>/<version>/, the Firebase SDK included) and
    // goes through the handler below; three.js and MindAR are not precached,
    // so the first tap on "See in 3D" or the camera fetches them from the
    // network and caches them for the next time.
    if (url.origin !== self.location.origin) {
        return;
    }

    // The deploy-detection poll bypasses the worker entirely. hub.html
    // and student-progress.html fetch version.json?_=<timestamp> precisely to
    // learn whether a NEW build exists; any cached answer to that question is
    // useless by definition, and serving one under the ignoreSearch lookup
    // below would delay the update badge. Both pollers already swallow a
    // failed fetch (offline), so passing through costs nothing.
    if (url.pathname === '/version.json') {
        return;
    }

    // Sent on from here, a short address works off line too: the page it names
    // is then looked up in the cache like any other. The browser carries the
    // #fragment over a redirect by itself.
    const short = request.mode === 'navigate' && SHORT_ADDRESS.exec(url.pathname);
    if (short) {
        event.respondWith(Response.redirect(`${url.origin}/${short[1]}.html${url.search}`, 302));
        return;
    }

    // Network fetch that also refreshes the cache in the background.
    //
    // The cache key strips the query string. Hosting is purely static (the
    // only rewrite is the SPA catch-all), so /page?a=1 and /page?a=2 are the
    // same bytes — but a query-sensitive key stored each variant separately,
    // and the version.json?_=<timestamp> poll (student-progress.html, hub.html)
    // minted a brand-new immortal cache entry on every poll for the life of
    // the CACHE_NAME. One path, one entry.
    const cacheKey = url.origin + url.pathname;
    let onProgress;
    const fromNetwork = fetch(request).then(async networkResponse => {
        // Once the parser starts, it cannot switch to a different copy.
        if (networkResponse.body && (request.mode === 'navigate' ||
                ['document', 'script', 'style'].includes(request.destination))) {
            const reader = networkResponse.clone().body.getReader();
            if (onProgress) onProgress();
            try {
                for (;;) {
                    const chunk = await reader.read();
                    if (chunk.done) break;
                    if (chunk.value.byteLength && onProgress) onProgress();
                }
            } finally {
                reader.releaseLock();
            }
        }
        // The rewrite-fallback guard (see isRewriteFallback above) keeps a
        // deleted file's masked 200-HTML response from poisoning the runtime
        // cache under a JS/CSS/SVG URL.
        if (networkResponse && networkResponse.ok &&
            (networkResponse.type === 'basic' || networkResponse.type === 'default') &&
            !isRewriteFallback(url.pathname, networkResponse)) {
            const responseClone = networkResponse.clone();
            caches.open(CACHE_NAME)
                .then(cache => cache.put(cacheKey, responseClone))
                .catch(err => console.warn('[SW] cache.put failed:', err));
        }
        return networkResponse;
    });

    function idleTimeout(ms, result) {
        return new Promise(resolve => {
            let timer;
            const stop = () => { clearTimeout(timer); onProgress = null; };
            onProgress = () => {
                clearTimeout(timer);
                timer = setTimeout(() => { stop(); resolve(result); }, ms);
            };
            onProgress();
            fromNetwork.then(stop, stop);
        });
    }

    const offlineFallback = () => {
        const acceptHeader = request.headers.get('Accept') || '';
        if (request.mode === 'navigate' || acceptHeader.includes('text/html')) {
            // The navigation fallback served /index.html, so any page we had not cached
            // silently became the app's entry screen. A student who tapped the
            // questionnaire link with no signal was returned to the start with
            // no error and no reason to think anything had failed; twice in a
            // row it reads as the link being broken.
            //
            // /offline.html says what happened and offers a retry. index.html
            // stays as the second fallback: if the offline page itself is
            // somehow not cached, falling back to index.html is still better than a
            // bare 503.
            return caches.match('/offline.html')
                .then(off => off || caches.match('/index.html'))
                .then(page => page || new Response('Offline', { status: 503, statusText: 'Service Unavailable' }));
        }
        return new Response('Offline', { status: 503, statusText: 'Service Unavailable' });
    };

    event.respondWith((async () => {
        // ignoreSearch: every in-app navigation carries query parameters
        // (scene-viewer.html?scenario=…, student-progress.html?tab=…,
        // index.html?view=…, research-questionnaire.html?t=…) while the
        // install list caches the bare paths. An exact match therefore
        // missed the precached page on every offline navigation and served
        // the offline fallback instead — the one journey the worker exists
        // to keep working.
        const cached = await caches.match(request, { ignoreSearch: true });

        // Nothing cached → we must use the network; only fall back when it fails.
        //
        // "Fails" has to include "never answers". A stalled connection leaves
        // fetch() pending indefinitely, and for a SCRIPT or STYLESHEET that is
        // not a slow load but a frozen page: both block the HTML parser, so
        // every tag after them — app.js included — never executes and the
        // document never leaves readyState 'loading'. The user sees the
        // browser's spinner forever, and reloading repeats it exactly.
        //
        // So render-blocking subresources get a ceiling. Everything else
        // (images, media, fetch/XHR) keeps waiting as before: those degrade on
        // their own and must not be cut off mid-download on a slow-but-working
        // school connection. The ceiling sits just past the boot watchdog's
        // 9s grace, so the panel that explains the delay appears first and the
        // page then carries on rather than staying frozen behind it.
        //
        // The background fetch is NOT cancelled — it still resolves and still
        // populates the cache, so the next load has the file locally.
        if (!cached) {
            const blocksParser = request.mode === 'navigate' ||
                ['document', 'script', 'style'].includes(request.destination);
            if (!blocksParser) {
                try { return await fromNetwork; }
                catch (e) { return offlineFallback(); }
            }
            const STALLED = Symbol('stalled');
            const cap = idleTimeout(UNCACHED_BLOCKING_TIMEOUT_MS, STALLED);
            try {
                const winner = await Promise.race([fromNetwork, cap]);
                if (winner === STALLED) return offlineFallback();
                return winner;
            } catch (e) {
                return offlineFallback();
            }
        }

        // Cached copy exists → return the network response if it arrives within
        // the timeout, otherwise serve the cache immediately (the background
        // fetch keeps updating the cache). A network error also yields cache.
        //
        // A 404 or a 500 is a RESOLVED promise, not a rejection. The old
        // race therefore handed the error page straight to the student in
        // preference to a perfectly good cached copy: one flaky deploy, one
        // captive portal, or one 502 from the CDN and the app broke on a
        // device that had everything it needed on disk. Note the caching side
        // already got the status check right (`networkResponse.ok` gates cache.put above);
        // only the serving side did not.
        //
        // Deliberately serving the cache over a genuine 404 too: in a school
        // PWA a transient error dwarfs the odds of a resource being
        // intentionally deleted mid-lesson, and the next successful fetch
        // refreshes the entry anyway.
        const TIMED_OUT = Symbol('timeout');
        const FAILED = Symbol('failed');
        const timeout = idleTimeout(NETWORK_TIMEOUT_MS, TIMED_OUT);
        try {
            const winner = await Promise.race([fromNetwork.catch(() => FAILED), timeout]);
            let usable = winner && winner !== TIMED_OUT && winner !== FAILED && winner.ok;
            // Hosting rewrites every unmatched path to /index.html with a
            // 200, so a module deleted or renamed by a deploy comes back as
            // the app shell — ok:true, and the ok gate above waves it
            // through in preference to the perfectly good cached copy. For
            // anything that is not itself an HTML page, an HTML response IS
            // that rewrite mask, never the file: serve the cache instead.
            // The same isRewriteFallback() rule the install and cache-write
            // paths use — and it covers fetch()/XHR requests, whose
            // `destination` is '' (the scenes-spec and vocab-spec JSON), which
            // a destination-based check silently skipped.
            // (Existence-guarded: the unit harness lifts the block
            // verbatim with neither `request`, `url`, isRewriteFallback nor
            // Response headers in scope.)
            const dest = (typeof request !== 'undefined' && request && request.destination) || '';
            const path = (typeof url !== 'undefined' && url && url.pathname) || '';
            if (usable && dest !== 'document' &&
                typeof isRewriteFallback === 'function' &&
                winner.headers && typeof winner.headers.get === 'function' &&
                isRewriteFallback(path, winner)) {
                usable = false;
            }
            return usable ? winner : cached;
        } catch (e) {
            return cached;
        }
    })());
});

// Handle sync events for offline queue
self.addEventListener('sync', event => {
    if (event.tag === 'marsvet-sync') {
        event.waitUntil(processOfflineQueue());
    }
});

// Process offline queue
async function processOfflineQueue() {
    try {
        const cache = await caches.open(OFFLINE_QUEUE_NAME);
        const requests = await cache.keys();

        for (const request of requests) {
            try {
                const cachedData = await cache.match(request);
                if (cachedData) {
                    const data = await cachedData.json();

                    // An entry that does not carry the fetch shape can
                    // never succeed here. An old QUEUE_ANALYTICS wrote raw
                    // analytics events with no url/method/body, and each would
                    // throw, be caught, and stay in the cache forever.
                    // Nothing writes them now, and the activate handler
                    // above deletes the offline-queue cache (every cache but CACHE_NAME)
                    // on the first activation of any new build, so nothing
                    // from an older build survives to reach the check. Kept
                    // as the guard for a cache caches.open() re-creates
                    // empty: drop rather than retry on every reconnect.
                    if (!data || typeof data.url !== 'string' || !data.url) {
                        await cache.delete(request);
                        continue;
                    }

                    // Attempt to send the queued data
                    const response = await fetch(data.url, {
                        method: data.method,
                        headers: data.headers,
                        body: JSON.stringify(data.body)
                    });

                    if (response.ok) {
                        // Remove from queue on success
                        await cache.delete(request);
                    }
                }
            } catch (error) {
                console.error('[SW] Failed to process queued item:', error);
            }
        }
    } catch (error) {
        console.error('[SW] Queue processing error:', error);
    }
}

// Handle messages from the main app
self.addEventListener('message', event => {
    // QUEUE_ANALYTICS is gone.
    //
    // Its only sender was offline-manager's queueForSync(), which had zero
    // callers repo-wide, so nothing ever arrived here. And if anything had,
    // it would have been retained forever: processOfflineQueue below does
    //     fetch(data.url, { method: data.method, body: JSON.stringify(data.body) })
    // while the payload was a raw analytics event with no url, method or
    // body — every item throwing, being caught, and never draining.
    //
    // Offline analytics are held by FirebaseService's own queue (persisted to
    // localStorage, re-sent on reconnect) and by Firestore's IndexedDB
    // persistence. Neither needs the service worker, and a broken third
    // path standing behind a "your work is safe" promise was worse than none.
    //
    // The message handler is the worker's public surface: any same-origin client can
    // postMessage anything (null, a string), so the shape is checked before
    // it is read rather than thrown on.
    if (!event.data || typeof event.data !== 'object') return;
    if (event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    } else if (event.data.type === 'GET_CACHE_STATUS') {
        // Report cache status back to app — on the reply port it sent, if any
        const port = event.ports && event.ports[0];
        if (!port) return;
        getCacheStatus().then(status => {
            port.postMessage(status);
        });
    }
});

// Queue data for offline sync
// queueData() removed with QUEUE_ANALYTICS above: its only caller was
// that message handler, and its only sender had no callers of its own. The
// cache it wrote to (OFFLINE_QUEUE_NAME) is deleted by the activate handler
// on every new build and is only ever re-created empty, by the caches.open()
// calls in processOfflineQueue above and getCacheStatus below — so
// queuedForSync reports 0.
// Get cache status
async function getCacheStatus() {
    try {
        const cache = await caches.open(CACHE_NAME);
        const keys = await cache.keys();

        const offlineQueue = await caches.open(OFFLINE_QUEUE_NAME);
        const queuedItems = await offlineQueue.keys();

        return {
            cached: keys.length,
            queuedForSync: queuedItems.length,
            cacheVersion: CACHE_NAME
        };
    } catch (error) {
        return {
            error: error.message
        };
    }
}
