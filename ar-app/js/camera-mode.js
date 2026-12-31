/**
 * Camera AR mode for the student AR view (scene-viewer.html).
 *
 * Behind the camera safety switch (js/camera-ar-config.js). With the switch
 * off, forStation() returns null for every station and nothing below runs:
 * the scene viewer shows the screen view it always has and never asks for the
 * camera.
 *
 * With the switch on, every station of a built-in scenario opens in the
 * camera. The student points the phone at the printed station card (the
 * hub's "Station cards"), MindAR image tracking (vendor/mindar/1.2.5, loaded
 * only now) locks onto the card's art, and the overlay the screen view shows
 * (js/ar-overlay.js) is laid onto the paper: rings, readout tags and gauges
 * ride on the card, the report button and the collaboration nudge stay fixed
 * on screen. The overlay is the same activation as the screen view's, with
 * the same hotspots, role, seat and condition, so role filtering, condition
 * rules, the share button and the telemetry are the screen view's own.
 *
 * The screen view stays in the code unchanged and appears only as an
 * automatic fallback, with a short notice and a "Try camera again" button:
 *   unavailable  the browser has no getUserMedia
 *   denied       the camera permission is refused
 *   error        the camera or MindAR fails to start (or the camera stops)
 *   no_lock      the card is not found within 10 s of the camera going live
 *                (tracking running on the camera image); only before the
 *                first lock at a station
 * After the first lock the card stays on the screen (the hold,
 * CameraARConfig.hold()). When the camera
 * loses it for longer than LOSS_GRACE_MS, the card stays in its pinned
 * place, drawn from its own picture (its target art), with its clues and,
 * at a station that has one, the 3D room still turning with the phone's
 * tilt: the student can lower or move the phone freely. Pointing the
 * camera at the card again shows it live. With the hold off (?hold=off),
 * losing the card shows "Point at the station card" and keeps the overlay
 * state (revealed items, pins). Every new station starts with the camera
 * again.
 *
 * On a phone the card fills a third of the screen, so a clue's augmentation
 * is a few millimetres across. A tapped clue (the overlay's pinned clue,
 * AROverlay.cameraFocus) therefore zooms the camera view onto it: the video
 * and the overlay scale together (the .cam-zoom wrapper), up to ZOOM_MAX
 * times, and follow the clue while the card moves. Un-pinning it (the ring
 * again, a tap beside it, "Whole card", the next clue) zooms back out. If
 * the card leaves the view while a clue is open, the view holds at once: the
 * card's own picture (its target art) takes the place of the video under the
 * clue, so a student who lowers the phone to answer still sees it, until the
 * card is found again (with the hold off, also until the clue is closed).
 *
 * Only demos and opted-in local tests have the camera button at usable stations.
 * The choice holds for the tab (CameraARConfig.wanted()), and each press
 * logs ar_camera_choice {scenario, location, role, on} (choose()).
 *
 * The cards the camera knows (owner's request, 11 December 2026): besides
 * the station's own card, the scenario's other stations' cards, and in the
 * camera demo every station's. The tracker starts on the station's own card
 * alone, as it always did, so it locks as fast; the others load meanwhile
 * and join it, merged into one MindAR target file with the station's own
 * first, the next time the card is not live in the camera (searching or held
 * on the screen). Each frame of the search then tries the station's own card
 * and, in turn, SEARCH_OTHERS of the others. Another station's card is never
 * drawn on. In class (and the ordinary demo) the caption says whose card it
 * is and where the team is ("The card in the camera is for Station 2. Your
 * team is at Station 1."), and the 10-s rule waits while it is in view: the
 * camera works, the student holds the wrong card. In the camera demo a card
 * seen for OTHER_DWELL_MS opens its station (info.onCard). Each sighting logs
 * ar_camera_other_card {scenario, location, role, card_scenario,
 * card_location}, the same scenario, location and role fields as
 * ar_camera_fallback; card_location is the other card's 0-based station.
 *
 * Each fallback logs one event,
 * ar_camera_fallback {scenario, location, role, reason}, the same scenario,
 * location and role fields ar_overlay_activated carries. Where the camera
 * view's time went at a station is logged as ar_camera_time {scenario, location,
 * role, visit, live_s, held_s, search_s, room_s, picture_s, models_s, tilt_s,
 * tapped_3d, final}: the seconds with the card live in the camera, held on the
 * screen (the hold) and searched for; of them, the seconds the 3D room was
 * shown, and of those the seconds the room was cut from the camera's own
 * picture of the card (none but in a phone test's ?room=live: the students'
 * room is drawn), the seconds its parts were drawn as their 3D models, and the
 * seconds the phone's motion sensors turned it; and whether "See in 3D"
 * was tapped on the page by then. Each station visit reports its running
 * totals when the page is hidden and once more when the camera view ends
 * (final); its last report counts.
 *
 * Frames stay on the device: the video is read by MindAR in the page and
 * nothing is stored or uploaded.
 *
 * The decisions (which station gets the camera, what each failure means,
 * when the 10-s rule applies) are pure functions and a small state machine
 * with injected effects, exported for tests/unit/camera-ar-session.test.mjs.
 */
(function (global) {
    'use strict';

    var NO_LOCK_MS = 10000;
    // The camera and the tracker have START_MS to start; the browser's
    // question, whether the page may use the camera, waits PROMPT_MS.
    var START_MS = 20000, PROMPT_MS = 120000;
    // The overlay's layout frame: the frame the screen view has in a 600 px
    // window, where every ring sits at its 600 px place (ar-overlay.js
    // fitCameraFrame). The card's art is 1200 x 800, twice the frame.
    var FRAME = { width: 600, height: 400 };
    var ART = { width: 1200, height: 800 };
    var MINDAR_URL = 'vendor/mindar/1.2.5/mindar-image.prod.js';
    // Zoom to the clue: the pinned clue's region fills about ZOOM_FILL of the
    // camera view, at most ZOOM_MAX times the card's size (zoom multiplies the
    // hand's shake and the camera's 640 px), eased with a ZOOM_TAU-second
    // time constant on the way in, out and while following the card.
    var ZOOM_MAX = 2.5, ZOOM_FILL = 0.78, ZOOM_TAU = 0.14;
    // The steady view pins the card (see "steady view" below): once found,
    // the card is drawn in one fixed place, PIN_FILL of the stage's width or
    // height (whichever binds), centred, however the phone moves. It glides
    // there from where the camera sees it over PIN_MS. Round it, the camera
    // image is covered with the stage's dark (PIN_SHADE, 0 to 1): each pose's
    // small error moves that image against the still card, and any of it left
    // in view flickers round the card's edges on a phone.
    var PIN_FILL = 0.94, PIN_MS = 350, PIN_SHADE = 1;
    // No pose for this long while the view shows the tracker's frames: it
    // stalled, and the live video comes back. RELEASE_MS: when the card is
    // lost, the pin eases back to the camera image over this long.
    var STALL_MS = 750, RELEASE_MS = 250;
    // After a turn the tracker restarts once the camera image has held one
    // size this long (a turning phone reports in-between sizes), at most
    // TURN_MAX_MS after the turn.
    var TURN_SETTLE_MS = 300, TURN_MAX_MS = 2000;
    // A loss this short keeps everything as it is, on the tracker's last
    // frame: a tilt that takes the card's edge out of the camera for a
    // moment changes nothing. A longer one holds the card on the screen (the
    // hold) or, with the hold off, goes back to the search (at once, unless
    // the 3D room shows). HOLD_TELL_MS: how long the line saying that the
    // card stays shows, the first time it is held at a station.
    var LOSS_GRACE_MS = 900, HOLD_TELL_MS = 3500;
    // MindAR smooths each pose itself (a One Euro filter, per matrix entry).
    // With the steady view the pose must fit its own frame as closely as
    // possible (the steadying does the smoothing), so it is taken raw: a
    // cutoff of 1 per ms passes everything. Measured on a shaking test video,
    // the overlay sat closer to its item raw than smoothed (1.30 px against
    // 1.38 px on average zoomed in, 2.1 px against 4.5 px at worst).
    var TRACKER_RAW = { minCF: 1, beta: 1000 };
    // The camera's lens. MindAR takes every camera to see 45 degrees from the
    // top of its picture to the bottom, a zoomed-in view. A phone's main
    // camera sees about 70 degrees across the long side of its picture (24
    // to 26 mm equivalent), so MindAR's focal length is 1.7 times too long
    // with the phone upright and 1.3 times sideways, and no pose can match
    // the card's perspective: filmed by a simulated phone camera, the card's
    // outline came out up to 12 pixels off. So the tracker gets a phone main
    // camera's focal length, LENS_FOCAL of the picture's long side, before it
    // is given the card (as the 3D test page does); the outline then lands
    // within about a pixel. ?lens=mindar keeps MindAR's own, to compare.
    var LENS_FOCAL = 0.72;
    // The other stations' cards (see "the cards the camera knows" above).
    // MindAR tries every card it knows in each frame of its search until one
    // matches: in a desktop browser a frame with no card in it took 28 ms to
    // search with one card and 0.79 s with all 30. So each frame tries the
    // station's own card and SEARCH_OTHERS of the others, in turn. In the
    // camera demo a card seen for OTHER_DWELL_MS opens its station (a card
    // glimpsed in passing does not).
    var SEARCH_OTHERS = 3, OTHER_DWELL_MS = 700;
    // A stopped tracker's GPU tensors are freed this long after (end()).
    var TENSORS_FREE_MS = 3000;
    var MANIFEST_URL = 'assets/mind/manifest.json';
    var STUDENT_ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    var REASONS = ['unavailable', 'denied', 'error', 'no_lock'];

    function cfg() { return global.CameraARConfig || null; }
    function enabled() { var c = cfg(); return !!(c && c.enabled()); }
    // Where the camera can run in this tab at all, and whether a station
    // opens in it: a demo or test choice, else the switch
    // (CameraARConfig.available and wanted). A config without them answers with enabled(), as before.
    function available() { var c = cfg(); return !!(c && (typeof c.available === 'function' ? c.available() : c.enabled())); }
    function wanted() { var c = cfg(); return !!(c && (typeof c.wanted === 'function' ? c.wanted() : c.enabled())); }
    function holdOn() { var c = cfg(); return !!(c && typeof c.hold === 'function' && c.hold()); }
    // The stations' 3D models in the room (CameraARConfig.models).
    function modelsOn() { var c = cfg(); return !!(c && typeof c.models === 'function' && c.models()); }
    function lensOn() {
        try { return !/[?&]lens=mindar(?:&|$)/.test(String(global.location && global.location.search || '')); } catch (e) { return true; }
    }
    /**
     * Give a MindAR controller a phone main camera's focal length (LENS_FOCAL
     * of its input's long side), before it is given the card: its projection
     * as MindAR's constructor makes it, with that focal length.
     */
    function setLens(ctrl) {
        var f = LENS_FOCAL * Math.max(ctrl.inputWidth, ctrl.inputHeight);
        ctrl.projectionTransform[0][0] = ctrl.projectionTransform[1][1] = f;
        ctrl.projectionMatrix = ctrl._glProjectionMatrix({
            projectionTransform: ctrl.projectionTransform,
            width: ctrl.inputWidth, height: ctrl.inputHeight, near: 10, far: 100000
        });
    }
    // The line saying that the card stays shows once per page (every station
    // keeps its card), the first time a card is held.
    var heldTold = false;
    function copy(lang, key) { var c = cfg(); return c ? c.copy(lang, key) : ''; }

    // ── decisions ───────────────────────────────────────────────────────

    /**
     * Whether the tab wants the camera and the station fits.
     */
    function eligible(info) {
        if (!info || !wanted()) return false;
        return stationFits(info);
    }

    /**
     * Whether the camera could run at a station: the camera mode available
     * in the tab and the station fit for it.
     */
    function usable(info) { return !!info && available() && stationFits(info); }

    /**
     * The station itself: a built-in scene with neutral target art
     * (teacher-authored scenes have no printed card), a student role (a
     * teacher or observer preview keeps the screen view) and not a paper arm.
     */
    function stationFits(info) {
        if (STUDENT_ROLES.indexOf(info.role) === -1) return false;
        if (typeof info.condition === 'string' && info.condition.indexOf('PAPER') === 0) return false;
        var scene = info.scene;
        return !!(scene && typeof scene.targetImg === 'string' && /^images\/scenes\/.+_target\.svg$/.test(scene.targetImg));
    }

    /** The station's compiled target, next to the others in assets/mind/. */
    function mindUrlFor(scenarioId, locationId) {
        return 'assets/mind/' + scenarioId + '_' + locationId + '.mind';
    }

    // The camera demo's tab (CameraARConfig.cameraDemo): a card of another
    // station opens it there.
    function demoTab() { var c = cfg(); return !!(c && typeof c.cameraDemo === 'function' && c.cameraDemo()); }

    // Every station's compiled target (assets/mind/manifest.json), once per page.
    var manifestPromise = null;
    function loadManifest() {
        if (typeof global.fetch !== 'function') return Promise.resolve(null);
        if (!manifestPromise) {
            try {
                manifestPromise = global.fetch(MANIFEST_URL).then(function (r) {
                    if (!r.ok) throw new Error('manifest ' + r.status);
                    return r.json();
                });
            } catch (e) { manifestPromise = Promise.reject(e); }
            manifestPromise.catch(function () { manifestPromise = null; });
        }
        return manifestPromise;
    }

    /**
     * The other cards the camera knows at a station, in the order it tries
     * them: the scenario's other stations, then, where `all` (the camera
     * demo), every other station. Each is { key, scenarioId, locationId,
     * locationIndex, mind } from the manifest.
     */
    function otherCards(manifest, scenarioId, locationId, all) {
        var targets = (manifest && manifest.targets) || {}, own = scenarioId + '_' + locationId;
        var near = [], far = [];
        Object.keys(targets).sort().forEach(function (k) {
            var t = targets[k];
            if (!t || k === own || typeof t.mind !== 'string') return;
            var e = { key: k, scenarioId: t.scenarioId, locationId: t.locationId, locationIndex: t.locationIndex, mind: t.mind };
            if (t.scenarioId === scenarioId) near.push(e);
            else if (all) far.push(e);
        });
        near.sort(function (a, b) { return a.locationIndex - b.locationIndex; });
        return near.concat(far);
    }

    // A compiled target file is one MessagePack map, { v, dataList: [card] }:
    // 82 (a map of two), a1 76 ("v"), the version (one byte), a8 "dataList",
    // 91 (a list of one), then the card.
    var MIND_KEYS = [0x82, 0xa1, 0x76, -1, 0xa8, 0x64, 0x61, 0x74, 0x61, 0x4c, 0x69, 0x73, 0x74, 0x91];
    function mindCard(bytes, version) {
        if (!bytes || bytes.length <= MIND_KEYS.length) return null;
        for (var i = 0; i < MIND_KEYS.length; i++) {
            var want = MIND_KEYS[i] === -1 ? version : MIND_KEYS[i];
            if (bytes[i] !== want) return null;
        }
        return bytes.subarray(MIND_KEYS.length);
    }

    /**
     * One MindAR target file made of several, the cards in their order. The
     * cards' bytes are joined under one list as they are: decoding 30 cards
     * and encoding them again would hold a phone's page for a second or so.
     * A file laid out otherwise goes through MindAR's own Compiler.
     */
    function mergeTargets(mod, buffers) {
        var bytes = buffers.map(function (b) { return new Uint8Array(b); });
        var version = bytes[0] && bytes[0].length > 3 && bytes[0][3] <= 0x7f ? bytes[0][3] : -2;
        var cards = bytes.map(function (b) { return mindCard(b, version); });
        if (cards.every(Boolean) && cards.length < 0x10000) {
            var n = cards.length, head = n < 16 ? [0x90 | n] : [0xdc, n >> 8, n & 0xff];
            var size = MIND_KEYS.length - 1 + head.length;
            cards.forEach(function (c) { size += c.length; });
            var out = new Uint8Array(size), at = MIND_KEYS.length - 1;
            out.set(bytes[0].subarray(0, at), 0);
            out.set(head, at); at += head.length;
            cards.forEach(function (c) { out.set(c, at); at += c.length; });
            return out.buffer;
        }
        var all = [];
        buffers.forEach(function (b) { all = all.concat(new mod.Compiler().importData(b)); });
        var cc = new mod.Compiler();
        cc.data = all;
        return cc.exportData();
    }

    /** What a refused or failed getUserMedia means for the student. */
    function reasonForCameraError(err) {
        var name = err && err.name;
        if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied';
        return 'error';
    }

    /**
     * One station's camera run. `fx` carries every effect:
     *   hasCamera()                    is getUserMedia there at all
     *   openCamera(asking)             -> Promise<stream>; asking() says that the
     *                                     browser's permission question is on the screen
     *   startTracking(stream, events)  -> Promise<{stop()}>; events.found(),
     *                                     events.lost(), events.failed(err),
     *                                     events.other(key), events.otherLost(key)
     *   setTimeout / clearTimeout
     *   onPrompt, onStarting, onLive, onLock(first), onLost, onFallback(reason),
     *   onOther(key), onOtherLost(key)  another station's card in view, then gone
     * start() runs it once; stop() abandons it (a new station, a retry).
     */
    function createSession(fx) {
        var state = 'idle', everLocked = false, done = false, timer = null, tracker = null, stream = null;
        var restarting = false, again = false, restarts = 0, otherKey = null;
        function clearTimer() { if (timer != null) { fx.clearTimeout(timer); timer = null; } }
        function release() {
            clearTimer();
            if (tracker) { try { tracker.stop(); } catch (e) { /* already gone */ } tracker = null; }
        }
        function fail(reason) {
            if (done) return;
            done = true; release(); state = 'fallback';
            fx.onFallback(reason, stream);
        }
        // A camera or a tracker that does not start.
        function armStart(ms) { clearTimer(); timer = fx.setTimeout(function () { fail('error'); }, ms); }
        // The 10-s rule: no lock this long after the camera went live (or
        // after another station's card left the view) is a fallback.
        function armNoLock() {
            if (everLocked || timer != null) return;
            timer = fx.setTimeout(function () { timer = null; if (!everLocked) fail('no_lock'); }, fx.noLockMs || NO_LOCK_MS);
        }
        var events = {
            found: function () {
                if (done) return;
                var first = !everLocked;
                everLocked = true; clearTimer(); state = 'locked';
                fx.onLock(first);
            },
            lost: function () {
                if (done || !everLocked) return;   // before the first lock the 10-s rule decides
                state = 'lost';
                fx.onLost();
            },
            failed: function () { fail('error'); },
            // Another station's card: the camera works and the student holds
            // the wrong card, so the 10-s rule waits until it leaves the view.
            other: function (key) {
                if (done || !key || otherKey === key) return;
                otherKey = key;
                if (!everLocked) clearTimer();
                if (fx.onOther) fx.onOther(key);
            },
            otherLost: function (key) { if (!done && key && otherKey === key) otherGone(); }
        };
        function otherGone() {
            var key = otherKey;
            otherKey = null;
            if (state === 'searching' && tracker) armNoLock();
            if (fx.onOtherLost) fx.onOtherLost(key);
        }
        function track(s) {
            return fx.startTracking(s, events).then(function (t) {
                if (done) { try { t.stop(); } catch (e) { /* gone */ } return; }
                tracker = t;
                if (state === 'starting') { clearTimer(); state = 'searching'; }
                fx.onLive();
                armNoLock();
            }, function () { fail('error'); });
        }
        var session = {
            start: function () {
                if (state !== 'idle') return;
                if (!fx.hasCamera()) { fail('unavailable'); return; }
                state = 'starting';
                armStart(START_MS);
                fx.onPrompt();
                // The browser's own question is on the screen: nothing stalls
                // while the student reads it, so its answer gets PROMPT_MS and
                // the camera's own time to start runs from the answer.
                var opened, asked = false;
                try {
                    opened = Promise.resolve(fx.openCamera(function () {
                        if (!done && state === 'starting') { asked = true; armStart(PROMPT_MS); }
                    }));
                } catch (e) { opened = Promise.reject(e); }
                opened.then(function (s) {
                    if (done) {
                        if (s !== liveStream) s.getTracks().forEach(function (t) { t.stop(); });
                        return null;
                    }
                    stream = s;
                    if (asked) armStart(START_MS);
                    fx.onStarting(s);
                    return track(s);
                }, function (err) { fail(reasonForCameraError(err)); })
                    .catch(function () { fail('error'); });
            },
            // The phone turned: the tracker restarts on the new image size.
            // Nothing falls back; after the first lock the card counts as lost
            // until it is found again. The old tracker stops at once; the new
            // one starts when the camera image holds its new size (fx.settle:
            // a turning phone reports in-between sizes). One restart at a
            // time: asked again while one is starting, it runs once more when
            // that one is up, so two trackers never run together.
            restart: function () {
                if (done || !stream) return;
                if (tracker) { try { tracker.stop(); } catch (e) { /* gone */ } tracker = null; }
                // The stopped tracker no longer says when another card leaves.
                if (otherKey) otherGone();
                if (everLocked) { state = 'lost'; fx.onLost(); }
                if (restarting) { again = true; return; }
                restarting = true; again = false; restarts += 1;
                Promise.resolve(fx.settle ? fx.settle() : null)
                    // A turn reported while the image settled is in the size it settled on.
                    .then(function () { again = false; return done ? null : track(stream); })
                    .then(function () {
                        restarting = false;
                        if (!done && again) session.restart();
                    }, function () { restarting = false; fail('error'); });
            },
            stop: function () { done = true; release(); state = 'stopped'; },
            state: function () { return state; },
            locked: function () { return everLocked; },
            restarts: function () { return restarts; },
            restarting: function () { return restarting; },
            // Another station's card in view (its key), or null.
            other: function () { return otherKey; }
        };
        return session;
    }

    // ── geometry ────────────────────────────────────────────────────────

    // A point of the card's art (pixels, top-left origin) through MindAR's
    // column-major world and projection matrices, to video pixels. MindAR's
    // model space has y up from the bottom edge (controller._glModelViewMatrix).
    function projectArt(u, v, world, proj, vw, vh) {
        var x = u, y = ART.height - v;
        var ex = world[0] * x + world[4] * y + world[12];
        var ey = world[1] * x + world[5] * y + world[13];
        var ez = world[2] * x + world[6] * y + world[14];
        var ew = world[3] * x + world[7] * y + world[15];
        var cx = proj[0] * ex + proj[4] * ey + proj[8] * ez + proj[12] * ew;
        var cy = proj[1] * ex + proj[5] * ey + proj[9] * ez + proj[13] * ew;
        var cw = proj[3] * ex + proj[7] * ey + proj[11] * ez + proj[15] * ew;
        if (!(cw > 1e-6)) return null;                     // behind the camera
        return { x: (cx / cw + 1) / 2 * vw, y: (1 - cy / cw) / 2 * vh };
    }

    // The 3x3 homography taking the frame's four corners to four points.
    function homography(src, dst) {
        var A = [], b = [];
        for (var i = 0; i < 4; i++) {
            var x = src[i][0], y = src[i][1], X = dst[i][0], Y = dst[i][1];
            A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.push(X);
            A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.push(Y);
        }
        var n = 8;
        for (var c = 0; c < n; c++) {
            var p = c;
            for (var r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
            if (Math.abs(A[p][c]) < 1e-12) return null;
            var t = A[c]; A[c] = A[p]; A[p] = t; var tb = b[c]; b[c] = b[p]; b[p] = tb;
            for (var r2 = c + 1; r2 < n; r2++) {
                var f = A[r2][c] / A[c][c];
                for (var k = c; k < n; k++) A[r2][k] -= f * A[c][k];
                b[r2] -= f * b[c];
            }
        }
        var h = new Array(n);
        for (var i2 = n - 1; i2 >= 0; i2--) {
            var s = b[i2];
            for (var j = i2 + 1; j < n; j++) s -= A[i2][j] * h[j];
            h[i2] = s / A[i2][i2];
        }
        return h;   // [a, b, c, d, e, f, g, h]: X = (a x + b y + c) / (g x + h y + 1)
    }

    /**
     * The CSS transform that lays the 600 x 400 frame onto the card as it
     * appears in the stage, and the card's on-screen scale. `cover` is how
     * the video is drawn in the stage (scale and offset of object-fit: cover).
     */
    function cardTransform(world, proj, video, cover) {
        var corners = [[0, 0], [ART.width, 0], [ART.width, ART.height], [0, ART.height]];
        var dst = [];
        for (var i = 0; i < 4; i++) {
            var p = projectArt(corners[i][0], corners[i][1], world, proj, video.width, video.height);
            if (!p) return null;
            dst.push([p.x * cover.scale + cover.left, p.y * cover.scale + cover.top]);
        }
        var src = [[0, 0], [FRAME.width, 0], [FRAME.width, FRAME.height], [0, FRAME.height]];
        var h = homography(src, dst);
        if (!h) return null;
        var m = [h[0], h[3], 0, h[6], h[1], h[4], 0, h[7], 0, 0, 1, 0, h[2], h[5], 0, 1];
        var top = Math.hypot(dst[1][0] - dst[0][0], dst[1][1] - dst[0][1]);
        var bottom = Math.hypot(dst[2][0] - dst[3][0], dst[2][1] - dst[3][1]);
        return {
            css: 'matrix3d(' + m.map(function (v) { return +v.toFixed(8); }).join(',') + ')',
            scale: ((top + bottom) / 2) / FRAME.width,
            corners: dst,
            h: h
        };
    }

    // The card's art to the camera frame it was seen in (the tracker's input
    // pixels): the 3D room cuts its layers from that picture (js/ar-depth.js).
    // The homography's 8 numbers (the ninth 1), or null.
    function artToFrame(pose) {
        var corners = [[0, 0], [ART.width, 0], [ART.width, ART.height], [0, ART.height]], pts = [];
        for (var i = 0; i < 4; i++) {
            var p = projectArt(corners[i][0], corners[i][1], pose.world, pose.proj, pose.input.width, pose.input.height);
            if (!p) return null;
            pts.push([p.x, p.y]);
        }
        return homography(corners, pts);
    }

    /** object-fit: cover for a video of vw x vh in a stage of sw x sh. */
    function coverFit(vw, vh, sw, sh) {
        var s = Math.max(sw / vw, sh / vh);
        return { scale: s, left: (sw - vw * s) / 2, top: (sh - vh * s) / 2, width: vw * s, height: vh * s };
    }

    /** A frame point (600 x 400 px) through the card's homography: stage pixels. */
    function applyH(h, x, y) {
        var w = h[6] * x + h[7] * y + 1;
        if (!(Math.abs(w) > 1e-9)) return null;
        return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
    }

    /**
     * Where the zoom goes for a clue. `box` is the clue's region in the frame
     * (x, y, w, h in frame pixels); through the card's homography it becomes
     * a box on the stage, and the zoom makes that box fill `fill` of the
     * stage, from 1 (the card as it is) up to `max`. Returns { z, cx, cy },
     * the zoom and the stage point (at zoom 1) to bring to the centre, or
     * null when the box does not project.
     */
    function zoomTarget(box, h, sw, sh, opts) {
        if (!box || !h || !(sw > 0) || !(sh > 0)) return null;
        var max = (opts && opts.max) || ZOOM_MAX, fill = (opts && opts.fill) || ZOOM_FILL;
        var pts = [[box.x, box.y], [box.x + box.w, box.y], [box.x + box.w, box.y + box.h], [box.x, box.y + box.h]];
        var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (var i = 0; i < 4; i++) {
            var p = applyH(h, pts[i][0], pts[i][1]);
            if (!p || !isFinite(p.x) || !isFinite(p.y)) return null;
            x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
            y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
        }
        var bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
        var z = Math.max(1, Math.min(max, Math.min(sw * fill / bw, sh * fill / bh)));
        return { z: z, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    }

    /**
     * The translation that puts stage point (cx, cy) at the centre at zoom z.
     * With `box` (at zoom 1: the video's cover box, or the pinned card's
     * place) it is held so that, along each side where the scaled box is at
     * least as large as the stage, it still covers the stage: a clue near the
     * card's edge sits off-centre rather than beside an empty band. Where the
     * scaled box is smaller than the stage (the pinned card, not zoomed in),
     * the box is centred.
     */
    function zoomPan(z, cx, cy, sw, sh, box) {
        var tx = sw / 2 - z * cx, ty = sh / 2 - z * cy;
        if (box) {
            if (z * box.width >= sw) tx = Math.min(-z * box.left, Math.max(sw - z * (box.left + box.width), tx));
            else tx = sw / 2 - z * (box.left + box.width / 2);
            if (z * box.height >= sh) ty = Math.min(-z * box.top, Math.max(sh - z * (box.top + box.height), ty));
            else ty = sh / 2 - z * (box.top + box.height / 2);
        }
        return { tx: tx, ty: ty };
    }

    // ── steady view: the pinned card ────────────────────────────────────
    //
    // Two things shook the camera view. The overlay was laid on the newest
    // camera image with the card's pose from an older one (the tracker takes
    // a few hundredths of a second per frame), so it slid against the card at
    // the speed of the hand's tremor. And the whole picture moved with the
    // hand, magnified by the zoom.
    //
    // So the view shows the very frame each pose was computed from (MindAR's
    // own input frame: the overlay cannot slide against it), and pins the
    // card: each frame is warped (a homography, perspective included) so that
    // the card lands on one fixed place on the stage, whatever the hand does.
    // The overlay is laid on that place, so it does not move at all, and the
    // camera image round the card is covered. A similarity inside an 8 % margin
    // that gave way at the edge was not enough: a hand's ordinary sway already
    // passed it and the picture showed no visible difference.

    /** object-fit: cover, drawn `k` times bigger about the stage's centre. */
    function stageFit(vw, vh, sw, sh, k) {
        var f = coverFit(vw, vh, sw, sh);
        if (!(k > 1)) return f;
        return { scale: f.scale * k, width: f.width * k, height: f.height * k,
            left: sw / 2 + (f.left - sw / 2) * k, top: sh / 2 + (f.top - sh / 2) * k };
    }
    function copyQuad(q) { return q.map(function (p) { return [p[0], p[1]]; }); }
    function quadBox(q) {
        var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (var i = 0; i < q.length; i++) {
            x0 = Math.min(x0, q[i][0]); x1 = Math.max(x1, q[i][0]);
            y0 = Math.min(y0, q[i][1]); y1 = Math.max(y1, q[i][1]);
        }
        return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
    }
    function lerpQuad(a, b, k) {
        return a.map(function (p, i) { return [p[0] + (b[i][0] - p[0]) * k, p[1] + (b[i][1] - p[1]) * k]; });
    }
    function easeOut(k) { return 1 - Math.pow(1 - k, 3); }

    /** Where the pinned card sits: its 3:2 art, PIN_FILL of the stage, centred. */
    function pinQuad(sw, sh) {
        var w = Math.min(sw * PIN_FILL, sh * PIN_FILL * ART.width / ART.height), h = w * ART.height / ART.width;
        var x = (sw - w) / 2, y = (sh - h) / 2;
        return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    }

    /**
     * A homography (homography()'s 8 numbers) as a 3 x 3 matrix, and back as
     * CSS. `shift(h, ox, oy)`: the same map for an element whose own origin
     * sits at (ox, oy) on the stage, so its CSS transform (origin 0 0) is
     * T(-o) H T(o).
     */
    function h3(h) { return [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]]; }
    function shift(H, ox, oy) {
        var g = H[2][0], k = H[2][1], w = g * ox + k * oy + H[2][2];
        return [[H[0][0] - ox * g, H[0][1] - ox * k, H[0][0] * ox + H[0][1] * oy + H[0][2] - ox * w],
            [H[1][0] - oy * g, H[1][1] - oy * k, H[1][0] * ox + H[1][1] * oy + H[1][2] - oy * w],
            [g, k, w]];
    }
    function css3d(H) {
        var w = H[2][2];
        var m = [H[0][0] / w, H[1][0] / w, 0, H[2][0] / w, H[0][1] / w, H[1][1] / w, 0, H[2][1] / w, 0, 0, 1, 0, H[0][2] / w, H[1][2] / w, 0, 1];
        return 'matrix3d(' + m.map(function (v) { return +v.toFixed(8); }).join(',') + ')';
    }
    function applyH3(H, x, y) {
        var w = H[2][0] * x + H[2][1] * y + H[2][2];
        return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w];
    }

    // ── browser effects ─────────────────────────────────────────────────

    var mindarModule = null;
    function loadMindAR() {
        if (!mindarModule) {
            mindarModule = import(new URL(MINDAR_URL, global.location.href).href)
                .catch(function (e) { mindarModule = null; throw e; });
        }
        return mindarModule;
    }

    function hasCamera() {
        var md = global.navigator && global.navigator.mediaDevices;
        return !!(md && typeof md.getUserMedia === 'function');
    }

    var liveStream = null;   // kept across stations so a new station does not re-open the camera
    function streamIsLive(s) {
        try { return !!s && s.getVideoTracks().some(function (t) { return t.readyState === 'live'; }); } catch (e) { return false; }
    }
    function stopStream() {
        if (!liveStream) return;
        try { liveStream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* gone */ }
        liveStream = null;
    }
    function openCamera() {
        if (streamIsLive(liveStream)) return Promise.resolve(liveStream);
        return global.navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } }
        });
    }

    /** Whether the browser will ask (so the pre-prompt line is worth showing): 'prompt' where it says so, true where it cannot say. */
    function permissionMayPrompt() {
        try {
            if (!global.navigator.permissions || !global.navigator.permissions.query) return Promise.resolve(true);
            var q = global.navigator.permissions.query({ name: 'camera' });
            var timeout = new Promise(function (ok) { global.setTimeout(function () { ok(null); }, 300); });
            return Promise.race([q, timeout]).then(function (st) { return st && st.state === 'prompt' ? 'prompt' : !(st && st.state === 'granted'); }, function () { return true; });
        } catch (e) { return Promise.resolve(true); }
    }

    // Each frame of the search tries the station's own card (index 0) and
    // SEARCH_OTHERS of the others, in turn (see SEARCH_OTHERS). MindAR asks
    // its own _detectAndMatch for the cards a frame tries; the controller's
    // is narrowed here.
    function searchInTurn(cc) {
        var n = cc.markerDimensions ? cc.markerDimensions.length : 1;
        if (n <= 1 + SEARCH_OTHERS || typeof cc._detectAndMatch !== 'function') return;
        var orig = cc._detectAndMatch, turn = 0;
        cc._detectAndMatch = function (input, idx) {
            var pick = [], rest = [];
            (idx || []).forEach(function (i) { (i === 0 ? pick : rest).push(i); });
            if (rest.length <= SEARCH_OTHERS) return orig.call(cc, input, idx);
            for (var j = 0; j < SEARCH_OTHERS; j++) pick.push(rest[(turn + j) % rest.length]);
            turn = (turn + SEARCH_OTHERS) % rest.length;
            return orig.call(cc, input, pick);
        };
    }

    // MindAR on the stage's video. Resolves once tracking runs, on the
    // station's own card. The other cards it knows (opts.cards: { list,
    // merged, onMerged }) load meanwhile, merged with the station's own,
    // first (onMerged keeps them for a restart, which starts on them at
    // once); swap() then starts the tracker again on them all, on the same
    // video. The camera view calls it only while the card is not live.
    function startMindTracking(video, mindUrl, events, onPose, opts) {
        var stopped = false, ctrl = null, visible = false, other = null, keys = [mindUrl], mod = null, waiting = null;
        var filter = (opts && opts.filter) || {};
        var cards = (opts && opts.cards) || null;
        function make(buf) {
            var cc = new mod.Controller({
                inputWidth: video.width, inputHeight: video.height, maxTrack: 1,
                filterMinCF: filter.minCF == null ? null : filter.minCF, filterBeta: filter.beta == null ? null : filter.beta,
                onUpdate: function (d) {
                    if (stopped || cc !== ctrl || !d || d.type !== 'updateMatrix') return;
                    // Another station's card: named, never drawn on.
                    var k = d.targetIndex || 0;
                    if (k !== 0) {
                        var key = keys[k] || null;
                        if (d.worldMatrix) {
                            if (key && other !== key) { other = key; if (events.other) events.other(key); }
                        } else if (key && other === key) {
                            other = null; if (events.otherLost) events.otherLost(key);
                        }
                        return;
                    }
                    if (d.worldMatrix) {
                        // The frame this pose was computed from: MindAR draws each
                        // camera frame onto its input canvas, then tracks it, and
                        // reports before it loads the next one. The steady view
                        // shows that frame, so the overlay cannot slide against it.
                        var src = null;
                        try { src = cc.inputLoader && cc.inputLoader.context && cc.inputLoader.context.canvas; } catch (e) { src = null; }
                        onPose(d.worldMatrix, cc.getProjectionMatrix(), { width: cc.inputWidth, height: cc.inputHeight }, src || null);
                        if (!visible) { visible = true; events.found(); }
                    } else if (visible) {
                        visible = false; events.lost();
                    }
                }
            });
            try {
                if (opts && opts.lens) setLens(cc);
                var added = cc.addImageTargetsFromBuffer(buf);
                if (!added || !added.dimensions || !added.dimensions.length) throw new Error('no target in ' + mindUrl);
            } catch (e) { end(cc); throw e; }
            searchInTurn(cc);
            return cc;
        }
        // MindAR's dispose leaves its tracker's tensors (each card's tracking
        // picture, about 0.4 MB) on the GPU. A station can hold every card,
        // and the camera demo makes a tracker station after station, so they
        // are freed here once the stopped loop cannot reach them: it ends at
        // its next frame, or waits for the terminated worker's answer, which
        // never comes.
        function end(cc) {
            if (!cc) return;
            try { cc.dispose(); } catch (e) { /* gone */ }
            try { if (cc.worker) cc.worker.terminate(); } catch (e) { /* gone */ }
            var tr = cc.tracker;
            if (!tr) return;
            global.setTimeout(function () {
                ['featurePointsListT', 'imagePixelsListT', 'imagePropertiesListT'].forEach(function (k) {
                    (tr[k] || []).forEach(function (t) { try { if (t && typeof t.dispose === 'function') t.dispose(); } catch (e) { /* gone */ } });
                });
            }, TENSORS_FREE_MS);
        }
        async function fetchCards(list) {
            var bufs = [];
            for (var i = 0; i < list.length && !stopped; i += 4) {
                var batch = await Promise.all(list.slice(i, i + 4).map(function (t) {
                    return global.fetch(t.mind).then(function (r) { return r.ok ? r.arrayBuffer() : null; }, function () { return null; });
                }));
                bufs.push(...batch);
            }
            return bufs;
        }
        return Promise.all([loadMindAR(), fetch(mindUrl).then(function (r) {
            if (!r.ok) throw new Error('target ' + r.status);
            return r.arrayBuffer();
        })]).then(function (res) {
            if (stopped) return { stop: function () {} };
            mod = res[0];
            var own = res[1];
            var start = cards && cards.merged ? cards.merged : null;
            ctrl = make(start ? start.buffer : own);
            keys = start ? start.keys : [mindUrl];
            ctrl.dummyRun(video);
            ctrl.processVideo(video);
            // The other cards, once per station: merged with its own, first.
            // A card that does not load is left out.
            if (!start && cards && cards.list) {
                Promise.resolve(cards.list).then(function (list) {
                    if (stopped || !list || !list.length) return null;
                    return fetchCards(list).then(function (bufs) {
                        if (stopped) return;
                        var ks = [mindUrl], bs = [own];
                        bufs.forEach(function (b, i) { if (b) { ks.push(list[i].key); bs.push(b); } });
                        if (ks.length < 2) return;
                        waiting = { buffer: mergeTargets(mod, bs), keys: ks };
                        if (typeof cards.onMerged === 'function') cards.onMerged(waiting);
                    });
                }).catch(function () { /* the station's own card only */ });
            }
            return {
                stop: function () { stopped = true; end(ctrl); },
                size: function () { return { width: ctrl.inputWidth, height: ctrl.inputHeight }; },
                // How many cards the tracker knows, and whether more wait for swap().
                cards: function () { return keys.length; },
                ready: function () { return !!waiting && !stopped; },
                // The tracker again, on every card, the video kept as it plays.
                swap: function () {
                    if (!waiting || stopped) return false;
                    var m = waiting, old = ctrl, next;
                    waiting = null;
                    try { next = make(m.buffer); } catch (e) { return false; }
                    if (other) { var o = other; other = null; if (events.otherLost) events.otherLost(o); }
                    ctrl = next; keys = m.keys;
                    end(old);
                    if (visible) { visible = false; events.lost(); }
                    ctrl.processVideo(video);
                    return true;
                }
            };
        });
    }

    // The stream on the stage's video; resolves once it has frames.
    function attachVideo(v, stream) {
        // A restart after a turn: the stream already plays here. Attaching it
        // again would reload the video (a black flash on some phones), so the
        // video keeps playing and only its new size is taken.
        if (v.srcObject === stream && v.videoWidth) {
            v.width = v.videoWidth; v.height = v.videoHeight;
            return Promise.resolve();
        }
        v.srcObject = stream;
        return new Promise(function (ok, no) {
            var settled = false;
            var go = function () {
                if (settled || !v.videoWidth) return;
                settled = true;
                v.width = v.videoWidth; v.height = v.videoHeight;
                ok();
            };
            v.addEventListener('loadedmetadata', go);
            var p = v.play();
            if (p && p.catch) p.catch(function () { /* a muted inline video may autoplay; a refusal shows as no frames */ });
            global.setTimeout(function () { if (!settled) { settled = true; no(new Error('no camera frames')); } }, 8000);
            go();
        });
    }

    // The browser effects, in one place so tests can stand in for the
    // camera and the tracker (tests/unit/camera-ar-session.test.mjs).
    var deps = {
        hasCamera: hasCamera,
        permissionMayPrompt: permissionMayPrompt,
        openCamera: openCamera,
        attachVideo: attachVideo,
        startTracking: startMindTracking
    };

    // ── the stage ───────────────────────────────────────────────────────

    function injectStyles() {
        if (document.getElementById('cam-ar-styles')) return;
        var s = document.createElement('style'); s.id = 'cam-ar-styles';
        s.textContent = [
            '.cam-on #zoom-ctrl{display:none!important}',
            '.cam-stage{position:absolute;inset:0;z-index:25;background:#0B1018;overflow:hidden;touch-action:manipulation}',
            // The zoom wrapper: video and card move and scale as one.
            // No will-change here: a layer kept at the scale it was first
            // drawn at would show the zoomed clue stretched and soft.
            '.cam-zoom{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:0 0}',
            '.cam-video{position:absolute;left:0;top:0;object-fit:fill;pointer-events:none;transition:opacity .25s ease;transform-origin:0 0}',
            // The steady view's frame: the camera image each pose was computed
            // from. It replaces the live video at once while the card is
            // tracked (both show the same scene), and fades back out when the
            // card is lost, as the live video fades back in.
            // The live video stays visible under it (the frame covers it
            // exactly): a video kept at opacity 0 for a whole tracked stretch
            // might be decoded more lazily by a phone's browser, and the
            // tracker reads it.
            '.cam-frame{position:absolute;left:0;top:0;opacity:0;pointer-events:none;transition:opacity .25s ease;transform-origin:0 0}',
            // The pinned card's shade (updatePin): its shadow covers the stage
            // round the card, so the camera image moving there draws no eye.
            '.cam-shade{position:absolute;left:0;top:0;width:0;height:0;opacity:0;pointer-events:none;border-radius:2px;box-shadow:0 0 0 200vmax #0B1018}',
            '.cam-stage.is-synced .cam-frame{opacity:1;transition:none}',
            '.cam-stage.is-held .cam-frame{opacity:0;transition:opacity .25s ease}',
            '.cam-anchor{position:absolute;left:0;top:0;width:' + FRAME.width + 'px;height:' + FRAME.height + 'px;transform-origin:0 0;pointer-events:none;will-change:transform}',
            // The card's picture, under the overlay, seen only while the view holds.
            '.cam-art{position:absolute;left:0;top:0;width:100%;height:100%;opacity:0;pointer-events:none;-webkit-user-select:none;user-select:none;transition:opacity .25s ease}',
            '.cam-stage.is-held .cam-video{opacity:0}',
            '.cam-stage.is-held .cam-art{opacity:1}',
            '.cam-chrome{position:absolute;inset:0;pointer-events:none;z-index:2}',
            // ?camdebug=1 only (startDebug): the readout for phone tests.
            '.cam-debug{position:absolute;right:6px;bottom:6px;z-index:4;max-width:calc(100% - 12px);font:600 12px/1.3 ui-monospace,Menlo,Consolas,monospace;color:#B8F5C8;background:rgba(0,0,0,.72);padding:4px 6px;border-radius:4px;white-space:pre-wrap;pointer-events:none}',
            '.cam-out{position:absolute;top:8px;right:8px;display:none;align-items:center;min-height:44px;padding:0 16px;border:1px solid rgba(247,249,251,.3);border-radius:22px;background:rgba(11,16,24,.86);color:#F7F9FB;font:700 14px/1 "Commissioner",system-ui,sans-serif;cursor:pointer;pointer-events:auto;box-shadow:0 4px 14px rgba(0,0,0,.4)}',
            '.cam-stage.is-zoomed .cam-out{display:inline-flex}',
            '.cam-out:focus-visible{outline:2px solid #5FCB99;outline-offset:2px}',
            '@media (prefers-reduced-motion: reduce){.cam-video,.cam-frame,.cam-art{transition:none}}',
            '.cam-reticle{position:absolute;left:12%;top:14%;right:12%;bottom:18%;border:2px dashed rgba(159,195,238,.8);border-radius:10px;opacity:0;transition:opacity .3s ease}',
            '.cam-stage.is-scanning .cam-reticle{opacity:1;animation:cam-pulse 1.6s ease-in-out infinite}',
            '@keyframes cam-pulse{0%,100%{opacity:.45}50%{opacity:1}}',
            // max-content: centred by left 50%, the line would otherwise wrap at half the stage.
            '.cam-caption{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);width:max-content;max-width:92%;text-align:center;background:rgba(11,16,24,.88);color:#F7F9FB;border:1px solid rgba(247,249,251,.16);border-radius:9px;padding:8px 12px;font:600 clamp(12px,3.4vw,15px)/1.3 "Commissioner",system-ui,sans-serif}',
            '.cam-caption:empty{display:none}',
            // While the view holds a clue (zoomed onto it), the line moves to
            // the top-left corner, clear of the clue at the centre and of
            // "Whole card". Held whole, the card leaves the bottom free.
            '.cam-stage.is-held .cam-caption{padding:6px 10px;font-size:12px}',
            '.cam-stage.is-held.is-zoomed .cam-caption{left:8px;top:8px;bottom:auto;transform:none;max-width:calc(100% - 150px);text-align:left;padding:6px 10px;font-size:12px}',
            '.cam-notice{position:absolute;left:50%;top:10px;transform:translateX(-50%);z-index:40;width:min(92%,460px);display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:rgba(11,16,24,.95);color:#F7F9FB;border:1px solid rgba(247,249,251,.16);border-left:4px solid #0D5DC1;border-radius:9px;padding:9px 34px 9px 12px;font:500 clamp(12px,3.2vw,14px)/1.3 "Commissioner",system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.5)}',
            '.cam-notice.cam-notice--inline{position:relative;left:auto;top:auto;transform:none;z-index:auto;width:auto;margin:0 0 8px;box-shadow:none;flex:none}',
            '.cam-notice .cam-msg{flex:1 1 200px;text-align:justify}',
            '.cam-notice .cam-msg:lang(el){-webkit-hyphens:auto;hyphens:auto}',
            '.cam-notice .cam-retry{flex:0 0 auto;border:0;border-radius:6px;background:#0D5DC1;color:#fff;font:700 13px/1 "Commissioner",system-ui,sans-serif;padding:10px 12px;min-height:40px;cursor:pointer}',
            '.cam-notice .cam-x{position:absolute;top:6px;right:6px;width:26px;height:26px;border:0;border-radius:50%;background:rgba(247,249,251,.16);color:#F7F9FB;font:700 15px/1 sans-serif;cursor:pointer}',
            // 44 px targets on a touch screen: "Try
            // again" and the close, which keeps its round mark at its size.
            '@media (pointer:coarse){.cam-notice{padding-right:50px}.cam-notice .cam-retry{min-height:44px}.cam-notice .cam-x{top:0;right:0;width:44px;height:44px;border-radius:8px;background:radial-gradient(circle,rgba(247,249,251,.16) 0 13px,transparent 13.5px)}}'
        ].join('\n');
        document.head.appendChild(s);
    }

    function el(tag, cls) { var n = document.createElement(tag); if (cls) n.className = cls; return n; }

    // ── the controller the scene viewer talks to ─────────────────────────

    var cur = null;          // { key, session, stage, ..., fallback }
    var lang = 'en';
    var notice = null;
    var spec = function () { return global.AR_SLICE_SPEC || null; };

    function beatCaption(id) {
        var beats = (spec() && spec().beats) || [];
        for (var i = 0; i < beats.length; i++) {
            if (beats[i] && beats[i].id === id && beats[i].caption) return lang === 'el' ? (beats[i].caption.el || beats[i].caption.en) : beats[i].caption.en;
        }
        return '';
    }

    // While another station's card is in the camera, the line names it,
    // whatever the view would say otherwise.
    function setCaption(text) {
        if (!cur || !cur.caption) return;
        if (cur.otherKey) text = otherLine(cur);
        cur.caption.textContent = text || '';
    }

    // ── another station's card ──────────────────────────────────────────
    function otherEntry(c, key) {
        var list = c.others || [];
        for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
        return null;
    }
    // In class (and the ordinary demo) the card's station and the team's;
    // in the camera demo the card's station opens.
    function otherLine(c) {
        var t = otherEntry(c, c.otherKey);
        if (!t) return '';
        if (c.opens) return copy(lang, 'openingCard');
        return copy(lang, 'otherCard').replace('{n}', String(t.locationIndex + 1)).replace('{m}', String(c.info.locationIndex + 1));
    }
    function showOther(c, key) {
        var t = otherEntry(c, key);
        if (!t || cur !== c || !c.stage) return;
        c.otherKey = key;
        logOther(c.info, t);
        setCaption(otherLine(c));
        if (!c.opens) return;
        if (c.otherTimer) global.clearTimeout(c.otherTimer);
        c.otherTimer = global.setTimeout(function () {
            c.otherTimer = null;
            if (cur === c && c.otherKey === key) c.info.onCard(t);
        }, OTHER_DWELL_MS);
    }
    function hideOther(c, key) {
        if (c.otherKey !== key) return;
        c.otherKey = null;
        if (c.otherTimer) { global.clearTimeout(c.otherTimer); c.otherTimer = null; }
        if (cur === c && c.stage) restoreCaption(c);
    }
    // The line the view had before the other card came, in the language now.
    function restoreCaption(c) {
        var st = c.session.state();
        if (c.held) setCaption(!c.hold || c.telling ? copy(lang, 'held') : '');
        else if (st === 'searching' || st === 'lost') setCaption(beatCaption('scan'));
        else if (st === 'starting') setCaption(copy(lang, 'starting'));
        else setCaption('');
    }

    function buildStage(container, artSrc) {
        injectStyles();
        var stage = el('div', 'cam-stage');
        stage.setAttribute('role', 'region');
        stage.setAttribute('aria-label', copy(lang, 'stageLabel'));
        var zoom = el('div', 'cam-zoom');
        var video = el('video', 'cam-video');
        video.muted = true; video.setAttribute('muted', ''); video.setAttribute('playsinline', ''); video.setAttribute('autoplay', '');
        // The steady view's frame (drawn only once a pose brings one).
        var frame = el('canvas', 'cam-frame');
        frame.setAttribute('aria-hidden', 'true');
        var anchor = el('div', 'cam-anchor');
        // The card's own picture (the art the tracker looks for), under the
        // overlay root, which the overlay appends after it.
        var art = el('img', 'cam-art');
        art.alt = ''; art.setAttribute('aria-hidden', 'true'); art.draggable = false;
        if (artSrc) art.src = artSrc;
        anchor.appendChild(art);
        // The pinned card's shade: a box on the card's place whose shadow
        // covers the camera image round it (updatePin).
        var shade = el('div', 'cam-shade');
        shade.setAttribute('aria-hidden', 'true');
        zoom.appendChild(video); zoom.appendChild(frame); zoom.appendChild(shade); zoom.appendChild(anchor);
        var chrome = el('div', 'cam-chrome');
        var reticle = el('div', 'cam-reticle');
        var caption = el('div', 'cam-caption');
        caption.setAttribute('role', 'status');
        caption.setAttribute('aria-live', 'polite');
        var out = el('button', 'cam-out');
        out.type = 'button'; out.textContent = copy(lang, 'zoomOut');
        // Closes the clue, as a second tap on its ring does: the zoom follows.
        out.addEventListener('click', function (e) {
            e.stopPropagation();
            if (global.AROverlay && global.AROverlay.cameraPin) global.AROverlay.cameraPin(null);
        });
        chrome.appendChild(reticle); chrome.appendChild(caption); chrome.appendChild(out);
        stage.appendChild(zoom); stage.appendChild(chrome);
        container.appendChild(stage);
        container.classList.add('cam-on');
        if (global.document && global.document.body) global.document.body.classList.add('cam-active');
        return { stage: stage, zoom: zoom, video: video, frame: frame, shade: shade, anchor: anchor, art: art, chrome: chrome, caption: caption, out: out };
    }

    /**
     * Whether a station's camera view draws the 3D room (js/ar-depth.js):
     * its scene config has a `depth` block and CameraARConfig.depth() opens
     * it in this tab ('all': every block; 'students': only a block with
     * `students: true`; 'none').
     */
    function depthFor(scene) {
        var c = cfg();
        if (!scene || !scene.depth || !c || typeof c.depth !== 'function') return false;
        var mode = c.depth();
        return mode === 'all' || (mode === 'students' && scene.depth.students === true);
    }

    // The 3D room for this frame: shown on the pinned card (gliding there
    // included) and on a held clue, at the card's size on the screen. In a
    // phone test of the live picture (?room=live), while the camera sees the
    // card (the frame each pose came from is shown, not held) it gets that
    // frame and the art-to-frame homography: the room is cut from the
    // camera's own picture of the card.
    function depthFrame(c, ts) {
        var show = c.pinMode === 'pinned' || c.pinMode === 'locking' || !!c.held;
        var drawn = c.pinDisp ? quadBox(c.pinDisp).width / FRAME.width : (c.card ? c.card.scale : 1);
        c.depth.frame(ts, {
            show: show,
            pose: c.pose ? { world: c.pose.world, seq: c.pose.seq } : null,
            front: !!overlayFocus(),
            scale: drawn * (c.zoom ? c.zoom.z : 1),
            cam: c.picture !== 'drawn' && c.synced && !c.held && c.camH && c.frameEl ? { frame: c.frameEl, h: c.camH, seq: c.camSeq } : null
        });
    }

    // ?camdebug=1 (forStation): twice a second, what the camera view is
    // doing. The build is the service worker's cache name (the app version
    // this phone runs); tracker and screen rates are per second; "gave" is
    // how often the steady view had to let the card move (the image edge).
    function startDebug(c, chrome) {
        var box = el('div', 'cam-debug');
        box.setAttribute('aria-hidden', 'true');
        chrome.appendChild(box);
        c.debugBox = box;
        c._frames = 0;
        var build = '?';
        try {
            if (global.caches && global.caches.keys) {
                global.caches.keys().then(function (ks) {
                    var m = ks.filter(function (k) { return /^marsvet-/.test(k); });
                    build = m.length ? m.join(',').replace(/marsvet-/g, '') : 'none';
                }, function () { build = 'n/a'; });
            } else build = 'n/a';
        } catch (e) { build = 'n/a'; }
        var last = { t: global.performance.now(), poses: 0, frames: 0 };
        (function tick() {
            if (!c.stage || c.debugBox !== box) return;
            var now = global.performance.now(), dt = Math.max(0.001, (now - last.t) / 1000);
            var poses = c._poseSeq || 0, frames = c._frames || 0;
            var v = c.video, st = c.session ? c.session.state() : '-';
            var input = c.pose && c.pose.input ? c.pose.input.width + 'x' + c.pose.input.height : '-';
            var ua = String((global.navigator && global.navigator.userAgent) || '');
            var dev = /iPhone|iPad|iPod/.test(ua) ? 'iOS' : (/Android/.test(ua) ? 'Android' : 'other');
            box.textContent = [
                'build ' + build + ' · ' + dev + ' · dpr ' + (global.devicePixelRatio || 1),
                'session ' + st + ' · restarts ' + (c.session && c.session.restarts ? c.session.restarts() : 0),
                'steady ' + (c.steadyOff ? 'off' : (c.synced ? 'synced' : 'live')) + ' · pin ' + (c.steadyOff ? 'off' : (c.pinMode || 'none')),
                'tracker ' + ((poses - last.poses) / dt).toFixed(1) + '/s · screen ' + ((frames - last.frames) / dt).toFixed(0) + '/s',
                'video ' + (v ? v.videoWidth + 'x' + v.videoHeight : '-') + ' · input ' + input,
                'stage ' + (c.stage ? c.stage.clientWidth + 'x' + c.stage.clientHeight : '-') + ' · zoom ' + (c.zoom ? c.zoom.z.toFixed(2) : '1'),
                '3d ' + depthLine(c),
                'models ' + modelsLine(c),
                'picture ' + pictureLine(c)
            ].join('\n');
            last = { t: now, poses: poses, frames: frames };
            global.setTimeout(tick, 500);
        })();
    }

    // ?camdebug=1: the 3D models (asked for or not, loading, drawn, failed, turned off as too slow).
    function modelsLine(c) {
        var s = c.depth && c.depth.state(), m = s && s.models;
        if (!m || !m.want) return 'off';
        if (m.failed) return 'failed: ' + m.failed;
        if (m.off) return 'off (' + m.off + ')';
        return (m.on ? 'on' : (m.loading ? 'loading' : (m.tapped ? 'waiting' : 'waiting for the tap'))) + ' · ' + m.parts + ' parts' + (s.drawMs != null ? ' · draw ' + s.drawMs + 'ms' : '');
    }

    // ?camdebug=1: what the 3D room is doing (its tilt source, the eye's
    // offset in scene units, whether a sensor axis was found mirrored).
    function depthLine(c) {
        if (!c.depth) return 'off';
        var s = c.depth.state();
        if (s.failed) return 'failed: ' + s.failed;
        if (s.slow) return 'off (too slow)';
        return (s.ready ? (s.on ? 'on' : 'ready') : 'loading') + ' · tilt ' + s.source + (s.map ? ' (axes ' + s.map + ')' : '') +
            ' · eye ' + Math.round(s.eye.x) + ',' + Math.round(s.eye.y) + (s.drawMs != null ? ' · draw ' + s.drawMs + 'ms' : '') +
            (s.button ? ' · button' : '') + (s.motion ? ' · motion' : '');
    }

    // ?camdebug=1: where the room's picture comes from, the camera's (the
    // live picture, cut while the camera sees the card) or the card's drawn
    // art, and why it is drawn; the cut's median cost and the cuts so far.
    function pictureLine(c) {
        var s = c.depth && c.depth.state(), p = s && s.cam;
        if (!p) return '-';
        var why = c.picture === 'drawn' ? 'as shipped' : (p.off ? p.off : (c.held ? 'held' : ''));
        var src = p.mix >= 1 ? 'camera' : (p.mix > 0 ? 'fading ' + p.mix.toFixed(2) : 'drawn' + (why ? ' (' + why + ')' : ''));
        return src + (c.picture === 'forced' ? ' · forced' : '') + (p.ms != null ? ' · cut ' + p.ms + 'ms' : '') + ' · cuts ' + p.builds;
    }

    // Where the room's picture comes from in this tab (CameraARConfig.roomPicture):
    // 'drawn' as shipped, 'live' (?room=live) or 'forced' (?room=forced).
    function pictureFor() {
        var c = cfg();
        var m = c && typeof c.roomPicture === 'function' ? c.roomPicture() : 'drawn';
        return m === 'live' || m === 'forced' ? m : 'drawn';
    }

    function removeStage(c) {
        if (!c || !c.stage) return;
        c.debugBox = null;
        if (c.graceTimer) { global.clearTimeout(c.graceTimer); c.graceTimer = null; }
        if (c.tellTimer) { global.clearTimeout(c.tellTimer); c.tellTimer = null; }
        if (c.otherTimer) { global.clearTimeout(c.otherTimer); c.otherTimer = null; }
        if (c.depth) { try { c.depth.destroy(); } catch (e) { /* gone */ } c.depth = null; }
        if (c.raf) { global.cancelAnimationFrame(c.raf); c.raf = null; }
        if (c.stage.parentNode) c.stage.parentNode.removeChild(c.stage);
        if (c.container) c.container.classList.remove('cam-on');
        if (global.document && global.document.body) global.document.body.classList.remove('cam-active');
        c.stage = null;
    }

    function hideNotice() { if (notice && notice.parentNode) notice.parentNode.removeChild(notice); notice = null; }

    function showNotice(container, reason, onRetry) {
        hideNotice();
        injectStyles();
        var n = el('div', 'cam-notice');
        n.setAttribute('role', 'status');
        n.dataset.reason = reason;
        var msg = el('span', 'cam-msg'); msg.textContent = copy(lang, 'fallback_' + reason);
        var retry = el('button', 'cam-retry'); retry.type = 'button'; retry.textContent = copy(lang, 'retry');
        var x = el('button', 'cam-x'); x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', copy(lang, 'dismiss'));
        retry.addEventListener('click', function (e) { e.stopPropagation(); hideNotice(); onRetry(); });
        x.addEventListener('click', function (e) { e.stopPropagation(); hideNotice(); });
        n.appendChild(msg); n.appendChild(retry); n.appendChild(x);
        // One layer at a time: on the AR view the
        // notice sits at the top of the findings panel, in the page's flow,
        // never over the scene; elsewhere (the camera demo) over the scene as
        // before.
        var doc = global.document;
        var panel = doc && doc.getElementById ? doc.getElementById('inspection-findings') : null;
        if (panel) {
            n.classList.add('cam-notice--inline');
            var dock = doc.getElementById('cam-guide-dock');
            panel.insertBefore(n, dock && dock.parentNode === panel ? dock.nextSibling : panel.firstChild);
        } else {
            container.appendChild(n);
        }
        notice = n;
    }

    // Per frame: draw the camera image as cover, lay the overlay frame onto
    // the card, pin the card (the steady view), and move the zoom.
    function frameLoop(c, ts) {
        c.raf = global.requestAnimationFrame(function (t) { frameLoop(c, t); });
        if (c.debug) c._frames = (c._frames || 0) + 1;
        var v = c.video;
        if (!v || !v.videoWidth || !c.stage) return;
        // The other cards, once loaded, join the tracker while the card is
        // not live in the camera: the swap starts the tracker again, which
        // would lose a card it sees for a moment.
        if (c.tracker && typeof c.tracker.ready === 'function' && c.tracker.ready() && viewKind(c) !== 'live' &&
            !(c.session.restarting && c.session.restarting())) c.tracker.swap();
        // Where the camera view's time goes (ar_camera_time). Screen frames
        // stop while the page is hidden, and one frame counts half a second
        // at most, so a stalled page adds nothing.
        if (ts != null) {
            if (c._acctAt != null) {
                var dt = Math.max(0, Math.min(500, ts - c._acctAt));
                c.times[viewKind(c)] += dt;
                // Of that, the time the 3D room was shown, and of that the
                // time it was cut from the camera's own picture of the card
                // (the live picture, at least half faded in), the time its
                // parts were drawn as their models, and the time the phone's
                // motion sensors turned it.
                var room = c.depth && typeof c.depth.shown === 'function' ? c.depth.shown() : null;
                if (room && room.on) {
                    c.times.room += dt;
                    if (room.mix >= 0.5) c.times.picture += dt;
                    if (room.models) c.times.models += dt;
                    if (room.tilt) c.times.tilt += dt;
                }
            }
            c._acctAt = ts;
        }
        var sw = c.stage.clientWidth, sh = c.stage.clientHeight;
        var key = [sw, sh, v.videoWidth, v.videoHeight].join('x');
        var moved = c._fitKey !== key;
        if (moved) {
            c._fitKey = key;
            var fit = stageFit(v.videoWidth, v.videoHeight, sw, sh, 1);
            c.fit = fit;
            [v, c.frameEl].forEach(function (n) {
                if (!n) return;
                n.style.left = fit.left + 'px'; n.style.top = fit.top + 'px';
                n.style.width = fit.width + 'px'; n.style.height = fit.height + 'px';
            });
        }
        if (c.trackSize && (v.videoWidth !== c.trackSize.width || v.videoHeight !== c.trackSize.height)) {
            // The phone turned and the camera image swapped its sides: track
            // the new image size (the pose of the old one no longer applies).
            c.trackSize = { width: v.videoWidth, height: v.videoHeight };
            v.width = v.videoWidth; v.height = v.videoHeight;
            c.pose = null; c.card = null; c.camH = null;
            unsync(c);
            if (c.hold && (c.held || c.pinMode === 'pinned' || c.pinMode === 'locking')) {
                // The card stays on the screen through the turn, in its place
                // on the turned screen, until the camera finds it again.
                c.pinMode = 'pinned';
                if (!c.held) enterHeld(c);
            } else {
                c.pinMode = null;
                // A held clue has no pose to sit at any more: back to the camera
                // image, so the student can aim (the restart shows the search).
                if (c.held) exitHeld(c);
            }
            // A restart already under way waits for the image to settle and
            // takes the size it settles on: no second one.
            if (!c.session.restarting()) c.session.restart();
            return;
        }
        if (c.pose && (c.pose !== c._drawn || moved)) {
            var fresh = c.pose !== c._drawn;
            c._drawn = c.pose;
            var t = cardTransform(c.pose.world, c.pose.proj, c.pose.input, stageFit(c.pose.input.width, c.pose.input.height, sw, sh, 1));
            if (t) {
                c.card = t;
                if (c.steadyOff) c.anchor.style.transform = t.css;
                else if (c.pinMode == null || c.pinMode === 'releasing') {
                    // Found: the card glides from where it is (or from where
                    // the release has carried it) to its pinned place.
                    c.pinFrom = c.pinMode === 'releasing' && c.pinDisp ? copyQuad(c.pinDisp) : copyQuad(t.corners);
                    c.pinMode = 'locking'; c.pinAt = global.performance.now();
                }
                // The frame this pose came from, in the same frame of the
                // screen as the pose itself. A pose without its frame (it
                // could not be copied) goes on the live video instead, rather
                // than on an older frame.
                if (fresh) {
                    if (c.pose.framed) { showFrame(c); c.camH = artToFrame(c.pose); c.camSeq = c.pose.seq; }
                    else { unsync(c); c.camH = null; }
                }
            }
        }
        // The tracker stopped reporting without saying the card is gone (a
        // lost graphics context, a crash): back to the live video rather than
        // a frozen frame. (A card it reported lost keeps its last frame until
        // the hold or the search takes over.)
        if (c.synced && !c.held && c.pose && c.session.state() === 'locked' && global.performance.now() - c.pose.at > STALL_MS) unsync(c);
        updateHeld(c);
        updatePin(c, sw, sh);
        updateZoom(c, ts, sw, sh);
        if (c.depth) depthFrame(c, ts);
    }

    // The pin for this frame. pinMode: null (the camera image as it is),
    // 'locking' (gliding to the pinned place), 'pinned', 'releasing' (the
    // card was lost: gliding back to where the camera last saw it). The
    // camera image and the tracker's frame are warped so the card lands on
    // the place drawn this frame (c.pinDisp); the overlay is laid on that
    // place; the shade covers the stage round it.
    function updatePin(c, sw, sh) {
        if (c.steadyOff || !c.fit) return;
        var D = pinQuad(sw, sh), now = global.performance.now(), disp = null, shade = 0, src = null, k;
        if (c.pinMode === 'locking' && c.card) {
            k = c.reduced ? 1 : Math.max(0, Math.min(1, (now - c.pinAt) / PIN_MS));
            disp = lerpQuad(c.pinFrom, D, easeOut(k)); shade = easeOut(k); src = c.card.corners;
            if (k >= 1) c.pinMode = 'pinned';
        } else if (c.pinMode === 'pinned' && (c.card || c.held)) {
            // Held after a turn, the card has no camera corners: its place only.
            disp = D; shade = 1; src = c.card ? c.card.corners : null;
        } else if (c.pinMode === 'releasing' && c.pinTo) {
            k = c.reduced ? 1 : Math.max(0, Math.min(1, (now - c.pinAt) / RELEASE_MS));
            disp = lerpQuad(c.pinFrom, c.pinTo, easeOut(k)); shade = 1 - easeOut(k); src = c.pinTo;
            if (k >= 1) { c.pinMode = null; disp = null; }
        } else {
            c.pinMode = null;
        }
        c.pinDisp = disp;
        var img = '', anchor = null, sh8 = null;
        if (disp && src) {
            var hs = homography(src, disp);
            if (hs) {
                c.pinH = h3(hs);                                   // stage -> stage: where the camera image is drawn
                img = css3d(shift(c.pinH, c.fit.left, c.fit.top));
            }
        }
        if (disp && (img || !src)) {
            sh8 = homography([[0, 0], [FRAME.width, 0], [FRAME.width, FRAME.height], [0, FRAME.height]], disp);
            if (sh8) anchor = css3d(h3(sh8));
        }
        if (!img) c.pinH = null;
        c.pinFrameH = sh8;                                         // the overlay frame onto the drawn card
        if (img !== c._pinCss) {
            c._pinCss = img;
            [c.video, c.frameEl].forEach(function (n) { if (n) n.style.transform = img; });
        }
        if (anchor && anchor !== c._anchorCss) { c._anchorCss = anchor; c.anchor.style.transform = anchor; }
        if (!anchor && c.card && c._anchorCss !== c.card.css) { c._anchorCss = c.card.css; c.anchor.style.transform = c.card.css; }
        if (c.shade) {
            // The box sits a pixel inside the card's place, so the shade's
            // edge lies under the card and no hairline of the camera image
            // shows along the card's edge.
            var b = disp ? quadBox(disp) : null;
            var sk = b ? [b.left, b.top, b.width, b.height].map(function (x) { return x.toFixed(1); }).join(',') + '|' + shade.toFixed(3) : '';
            if (sk !== c._shadeKey) {
                c._shadeKey = sk;
                if (b) {
                    c.shade.style.left = (b.left + 1) + 'px'; c.shade.style.top = (b.top + 1) + 'px';
                    c.shade.style.width = Math.max(0, b.width - 2) + 'px'; c.shade.style.height = Math.max(0, b.height - 2) + 'px';
                }
                c.shade.style.opacity = b ? String(+(shade * PIN_SHADE).toFixed(3)) : '0';
            }
        }
    }

    // A pose arrived with the camera frame it was computed from: keep a copy
    // (MindAR draws the next frame over its own) until the screen's next frame.
    function keepFrame(c, src) {
        if (!src || c.steadyOff || !c.video || src.width !== c.video.videoWidth || src.height !== c.video.videoHeight) return false;
        try {
            var p = c._pending;
            if (!p) { p = c._pending = document.createElement('canvas'); c._pendingCtx = p.getContext('2d'); }
            if (!c._pendingCtx) return false;
            if (p.width !== src.width || p.height !== src.height) { p.width = src.width; p.height = src.height; }
            c._pendingCtx.drawImage(src, 0, 0);
            return true;
        } catch (e) { return false; }
    }
    function showFrame(c) {
        var f = c.frameEl, p = c._pending;
        if (!f || !p) return;
        try {
            if (!c._frameCtx) c._frameCtx = f.getContext('2d');
            if (!c._frameCtx) return;
            if (f.width !== p.width || f.height !== p.height) { f.width = p.width; f.height = p.height; }
            c._frameCtx.drawImage(p, 0, 0);
            if (!c.synced) { c.synced = true; c.stage.classList.add('is-synced'); }
        } catch (e) { /* the live camera image stays */ }
    }
    // Back to the live camera image (the card is lost, or the camera turned).
    function unsync(c) {
        if (c.synced) { c.synced = false; if (c.stage) c.stage.classList.remove('is-synced'); }
    }

    function overlayFocus() {
        try { return (global.AROverlay && global.AROverlay.cameraFocus) ? global.AROverlay.cameraFocus() : null; } catch (e) { return null; }
    }

    // The zoom eases toward the open clue (or back to 1). Pinned, the clue
    // sits still, so the zoom does too. Rings keep their 40 px tap target at
    // the card's size on screen, zoom included, so they do not balloon when
    // the view zooms in.
    function updateZoom(c, ts, sw, sh) {
        var focus = overlayFocus();
        var h = c.pinFrameH || (c.card ? c.card.h : null);
        var goal = (focus && h) ? zoomTarget(focus, h, sw, sh) : null;
        var at = c.zoom || (c.zoom = { z: 1, cx: sw / 2, cy: sh / 2 });
        var to = goal || { z: 1, cx: sw / 2, cy: sh / 2 };
        var dt = (c._zts == null || ts == null) ? 0 : Math.max(0, Math.min(0.1, (ts - c._zts) / 1000));
        if (ts != null) c._zts = ts;
        var k = c.reduced ? 1 : (dt > 0 ? 1 - Math.exp(-dt / ZOOM_TAU) : 0);
        at.z += (to.z - at.z) * k; at.cx += (to.cx - at.cx) * k; at.cy += (to.cy - at.cy) * k;
        if (!goal && Math.abs(at.z - 1) < 0.004) { at.z = 1; at.cx = sw / 2; at.cy = sh / 2; }
        // Zoomed, the view stays on the card: pinned, on the card's place; as
        // the camera sees it, on the camera image (while the view holds, the
        // video is hidden: nothing to keep covered).
        var bound = c.pinDisp ? quadBox(c.pinDisp) : (c.held ? null : c.fit);
        var pan = zoomPan(at.z, at.cx, at.cy, sw, sh, bound);
        var css = (at.z === 1 && Math.abs(pan.tx) < 0.01 && Math.abs(pan.ty) < 0.01) ? ''
            : 'translate(' + pan.tx.toFixed(2) + 'px,' + pan.ty.toFixed(2) + 'px) scale(' + at.z.toFixed(4) + ')';
        c._pan = pan;
        if (css !== c._zoomCss) { c._zoomCss = css; c.zoomEl.style.transform = css; }
        if (!!focus !== c._zoomed) { c._zoomed = !!focus; c.stage.classList.toggle('is-zoomed', !!focus); }
        var drawn = c.pinDisp ? quadBox(c.pinDisp).width / FRAME.width : (c.card ? c.card.scale : 0);
        var s = drawn * at.z;
        // The card's layer (will-change:transform, it moves every frame) is
        // kept at the scale it was drawn at, which would leave the zoomed
        // clue stretched and soft. Once the zoom settles at a new size, drop
        // will-change for one frame, so the card is drawn again at its size.
        if (s > 0 && Math.abs(at.z - to.z) < 0.01) {
            if (c._redrawing) { c._redrawing = false; c._drawnS = s; c.anchor.style.willChange = ''; }
            else if (!c._drawnS || Math.abs(s - c._drawnS) / c._drawnS > 0.15) { c._redrawing = true; c.anchor.style.willChange = 'auto'; }
        }
        if (s > 0 && (!c._ringS || Math.abs(s - c._ringS) / c._ringS > 0.02)) {
            c._ringS = s;
            if (global.AROverlay && global.AROverlay.cameraRingScale) global.AROverlay.cameraRingScale(s);
        }
    }

    // The card left the view (or a clue was opened while it was out of view):
    // hold the clue on the card's picture. With the hold off, closing the
    // clue lets go; with it on, the card stays.
    function updateHeld(c) {
        var focus = overlayFocus();
        var lost = c.session && c.session.state() === 'lost';
        if (!c.held && lost && focus && c.card) enterHeld(c);
        else if (c.held && !focus && !c.hold) { exitHeld(c); if (lost) scanState(c); }
    }
    function enterHeld(c) {
        c.held = true;
        if (c.graceTimer) { global.clearTimeout(c.graceTimer); c.graceTimer = null; }
        c.stage.classList.remove('is-scanning');
        c.stage.classList.add('is-held');
        // With the hold, the line saying that the card stays shows the first
        // time on the page only, for HOLD_TELL_MS; without it, while a clue is held.
        if (!c.hold) setCaption(copy(lang, 'held'));
        else if (!heldTold) {
            heldTold = true; c.telling = true;
            setCaption(copy(lang, 'held'));
            c.tellTimer = global.setTimeout(function () {
                c.tellTimer = null; c.telling = false;
                if (cur === c && c.held) setCaption('');
            }, HOLD_TELL_MS);
        } else setCaption('');
        // After the first lock this only shows the overlay again.
        if (global.AROverlay && global.AROverlay.cameraFound) global.AROverlay.cameraFound();
    }
    function exitHeld(c) {
        c.held = false;
        if (c.tellTimer) { global.clearTimeout(c.tellTimer); c.tellTimer = null; }
        c.telling = false;
        c.stage.classList.remove('is-held');
        setCaption('');
    }
    function scanState(c) {
        // The search shows the live camera image as it is: the pin eases
        // back to where the camera last saw the card (a snap would jolt).
        if ((c.pinMode === 'pinned' || c.pinMode === 'locking') && c.pinDisp && c.card) {
            c.pinMode = 'releasing'; c.pinFrom = copyQuad(c.pinDisp); c.pinTo = copyQuad(c.card.corners);
            c.pinAt = global.performance.now();
        } else if (c.pinMode !== 'releasing') c.pinMode = null;
        unsync(c);
        if (c.stage) c.stage.classList.add('is-scanning');
        setCaption(beatCaption('scan'));
        if (global.AROverlay && global.AROverlay.cameraLost) global.AROverlay.cameraLost();
    }

    // What the camera view shows now, for its time: the card live (tracked,
    // or inside the short loss that changes nothing), held on the screen, or
    // the camera searching for it.
    function viewKind(c) {
        if (c.held) return 'held';
        return (c.session && c.session.state() === 'locked') || c.graceTimer ? 'live' : 'search';
    }
    // Whether "See in 3D" was tapped on this page (js/ar-depth.js).
    function tapped3d() {
        try { return !!(global.ARDepth && typeof global.ARDepth.tapped === 'function' && global.ARDepth.tapped()); } catch (e) { return false; }
    }
    function logTime(c, final) {
        if (!c || !c.times) return;
        var t = c.times, total = t.live + t.held + t.search;
        if (!(total > 0) || total === c._loggedTotal) return;
        c._loggedTotal = total;
        try {
            if (global.LA && typeof global.LA.logEvent === 'function') {
                global.LA.logEvent('ar_camera_time', {
                    scenario: c.info.scenarioId, location: c.info.locationIndex, role: c.info.role, visit: c.visit,
                    live_s: +(t.live / 1000).toFixed(1), held_s: +(t.held / 1000).toFixed(1),
                    search_s: +(t.search / 1000).toFixed(1),
                    room_s: +(t.room / 1000).toFixed(1), picture_s: +(t.picture / 1000).toFixed(1),
                    models_s: +(t.models / 1000).toFixed(1), tilt_s: +(t.tilt / 1000).toFixed(1),
                    tapped_3d: tapped3d(), final: !!final
                });
            }
        } catch (e) { /* telemetry never blocks the view */ }
    }

    function logFallback(info, reason) {
        try {
            if (global.LA && typeof global.LA.logEvent === 'function') {
                global.LA.logEvent('ar_camera_fallback', {
                    scenario: info.scenarioId, location: info.locationIndex, role: info.role, reason: reason
                });
            }
        } catch (e) { /* telemetry never blocks the view */ }
    }

    // Another station's card in the camera: one event per sighting (see
    // "the cards the camera knows" at the top).
    function logOther(info, t) {
        try {
            if (global.LA && typeof global.LA.logEvent === 'function') {
                global.LA.logEvent('ar_camera_other_card', {
                    scenario: info.scenarioId, location: info.locationIndex, role: info.role,
                    card_scenario: t.scenarioId, card_location: t.locationIndex
                });
            }
        } catch (e) { /* telemetry never blocks the view */ }
    }

    // The AR view's camera button: one
    // event per press, ar_camera_choice {scenario, location, role, on}, with
    // the same scenario, location and role fields as ar_camera_fallback.
    function logChoice(info, on) {
        try {
            if (global.LA && typeof global.LA.logEvent === 'function') {
                global.LA.logEvent('ar_camera_choice', {
                    scenario: info.scenarioId, location: info.locationIndex, role: info.role, on: !!on
                });
            }
        } catch (e) { /* telemetry never blocks the view */ }
    }

    /**
     * The scene viewer asks, for every overlay activation, whether this
     * station opens in the camera. Returns the overlay's camera frame
     * (pass as ctx.camera) and a start() to call once the overlay is
     * activated with it; or null for the screen view.
     *
     * info: { scenarioId, locationId, locationIndex, role, condition, scene,
     *         container, entryKey, onFallback(reason), onRetry(), onCard(t) }
     * entryKey changes on every genuine station entry (not a language
     * re-render): a new entry always starts with the camera. In the camera
     * demo, onCard opens the station of a card the camera sees
     * (t: { key, scenarioId, locationId, locationIndex }).
     */
    function forStation(info) {
        if (!eligible(info) || !info.container) {
            // A station with no card (or the switch off): the screen view, and
            // the camera is released if an earlier station had it open.
            leave(); hideNotice(); stopStream();
            return null;
        }
        if (cur && cur.entryKey === info.entryKey) {
            if (cur.fallback) return null;                 // stays on screen until "Try camera again"
            if (cur.stage) return cur.frame;               // same station, same camera run
        }
        leave();
        hideNotice();
        var c = { entryKey: info.entryKey, info: info, container: info.container, fallback: null, started: false, held: false };
        // The camera view's time at this visit (ms) and the visit's id in ar_camera_time.
        c.times = { live: 0, held: 0, search: 0, room: 0, picture: 0, models: 0, tilt: 0 };
        c.visit = String(info.entryKey) + '@' + Math.round(Date.now() / 1000);
        var parts = buildStage(info.container, info.scene && info.scene.targetImg);
        c.stage = parts.stage; c.zoomEl = parts.zoom; c.video = parts.video; c.frameEl = parts.frame; c.shade = parts.shade; c.anchor = parts.anchor; c.caption = parts.caption; c.out = parts.out;
        try { c.reduced = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { c.reduced = false; }
        // ?steady=off: the view as it was before the steady view, to compare.
        try { c.steadyOff = /[?&]steady=off(?:&|$)/.test(String(global.location && global.location.search || '')); } catch (e) { c.steadyOff = false; }
        // The hold (CameraARConfig.hold()): once found, the card stays on the
        // screen when the camera loses it. Not with ?steady=off, which has no
        // pinned place to keep it in.
        c.hold = !c.steadyOff && holdOn();
        // zoomEl: the overlay lifts its transform too while it measures (ar-overlay.js fitCameraFrame).
        // hold tells the overlay (ar_overlay_activated's `hold`).
        c.frame = { host: parts.anchor, chromeHost: parts.chrome, tapEl: parts.stage, zoomEl: parts.zoom, width: FRAME.width, height: FRAME.height, hold: c.hold };
        // The 3D room (js/ar-depth.js): the card's own art at depth, on the
        // pinned card, at a station that has one where this tab opens it. Not
        // with ?steady=off: the room stands on the pinned card. frame.depth
        // tells the overlay (ar_overlay_activated's `depth`).
        c.depth = null;
        c.picture = pictureFor();
        if (!c.steadyOff && depthFor(info.scene) && global.ARDepth && typeof global.ARDepth.attach === 'function') {
            try {
                c.depth = global.ARDepth.attach({ host: parts.anchor, before: parts.art, chrome: parts.chrome, bar: document.querySelector('.bottom-controls'), scene: info.scene, lang: lang, reduced: c.reduced,
                    keepCam: c.picture === 'forced', models: modelsOn() });
            } catch (e) { c.depth = null; }
            if (c.depth) c.frame.depth = true;
        }
        var mindUrl = mindUrlFor(info.scenarioId, info.locationId);
        // The other cards the camera knows here (see "the cards the camera
        // knows" at the top): the scenario's other stations, and in the
        // camera demo every station, which a card seen there opens.
        c.opens = demoTab() && typeof info.onCard === 'function';
        c.others = [];
        c.othersP = loadManifest().then(function (m) {
            c.others = otherCards(m, info.scenarioId, info.locationId, c.opens);
            return c.others;
        }, function () { return []; });
        // ?camdebug=1: a small readout on the stage of what this phone's
        // camera view is doing, for phone tests. Never on a
        // student's address.
        try { c.debug = /[?&]camdebug=1(?:&|$)/.test(String(global.location && global.location.search || '')); } catch (e) { c.debug = false; }
        if (c.debug) startDebug(c, parts.chrome);
        c.session = createSession({
            noLockMs: NO_LOCK_MS,
            setTimeout: function (f, ms) { return global.setTimeout(f, ms); },
            clearTimeout: function (t) { global.clearTimeout(t); },
            // After a turn: once the camera image holds one size.
            settle: function () {
                var v = c.video, t0 = global.performance.now(), key = null, since = t0;
                return new Promise(function (ok) {
                    (function poll() {
                        if (cur !== c || !c.stage) { ok(); return; }
                        var now = global.performance.now(), k = v.videoWidth + 'x' + v.videoHeight;
                        if (k !== key) { key = k; since = now; }
                        if ((v.videoWidth && now - since >= TURN_SETTLE_MS) || now - t0 >= TURN_MAX_MS) { ok(); return; }
                        global.setTimeout(poll, 50);
                    })();
                });
            },
            hasCamera: function () { return deps.hasCamera(); },
            openCamera: function (asking) {
                return deps.permissionMayPrompt().then(function (ask) {
                    if (cur === c) setCaption(ask ? copy(lang, 'prePrompt') : copy(lang, 'starting'));
                    if (ask === 'prompt') asking();
                    return deps.openCamera();
                });
            },
            startTracking: function (stream, events) {
                var v = c.video;
                return deps.attachVideo(v, stream).then(function () {
                    // A camera that stops (another app takes it, the device
                    // sleeps it) is a camera failure, not a lost card.
                    if (c.endedHooked !== stream) {
                        c.endedHooked = stream;
                        stream.getVideoTracks().forEach(function (t) { t.addEventListener('ended', function () { events.failed(new Error('camera stopped')); }); });
                    }
                    c.trackSize = { width: v.width, height: v.height };
                    // The other cards: merged once, then kept for a restart.
                    var cards = { list: c.othersP, merged: c.merged || null, onMerged: function (m) { c.merged = m; } };
                    return deps.startTracking(v, mindUrl, events, function (world, proj, input, frame) {
                        c._poseSeq = (c._poseSeq || 0) + 1;
                        c.pose = { world: world, proj: proj, input: input, at: global.performance.now(),
                            seq: c._poseSeq, framed: keepFrame(c, frame) };
                    }, c.steadyOff ? { cards: cards } : { filter: TRACKER_RAW, lens: lensOn(), cards: cards });
                }).then(function (t) { c.tracker = t; return t; });
            },
            onPrompt: function () { setCaption(''); },
            onStarting: function (s) { liveStream = s; setCaption(copy(lang, 'starting')); },
            onLive: function () {
                if (c.liveAt == null) c.liveAt = global.performance.now();
                if (c.stage) c.stage.classList.add('is-scanning');
                setCaption(beatCaption('scan'));
                if (!c.raf) frameLoop(c);
            },
            onLock: function (first) {
                if (first) c.lockAt = global.performance.now();
                // Found again inside the 3D room's grace: nothing was let go.
                if (c.graceTimer) { global.clearTimeout(c.graceTimer); c.graceTimer = null; }
                if (c.depth && !first) c.depth.found();
                // Found again: the next pose pins the card (frameLoop); a
                // clue held on the card's picture stays where it is pinned.
                if (c.held) exitHeld(c);
                if (c.stage) c.stage.classList.remove('is-scanning');
                setCaption(first ? beatCaption('lock') : '');
                if (first) global.setTimeout(function () { if (cur === c && c.session.state() === 'locked') setCaption(''); }, 1800);
                if (global.AROverlay && global.AROverlay.cameraFound) global.AROverlay.cameraFound();
            },
            onLost: function () {
                if (!c.stage || c.held) return;                 // held already (a turn while held)
                // A clue is open: hold it on the card's picture instead.
                if (overlayFocus() && c.card) { enterHeld(c); return; }
                // A short loss (a tilt that takes the card's edge out of the
                // camera) keeps it all in place, on the last frame. One that
                // lasts holds the card on the screen or, with the hold off,
                // goes back to the search (then the grace is the 3D room's only).
                var pinned = c.pinMode === 'pinned' || c.pinMode === 'locking';
                var grace = c.hold ? pinned : !!(c.depth && c.pinMode === 'pinned' && c.depth.state().on);
                if (grace) {
                    if (c.graceTimer) global.clearTimeout(c.graceTimer);
                    c.graceTimer = global.setTimeout(function () {
                        c.graceTimer = null;
                        if (cur !== c || !c.stage || c.session.state() !== 'lost' || c.held) return;
                        if (c.hold || (overlayFocus() && c.card)) { enterHeld(c); return; }
                        scanState(c);
                    }, LOSS_GRACE_MS);
                    return;
                }
                scanState(c);
            },
            onOther: function (key) { showOther(c, key); },
            onOtherLost: function (key) { hideOther(c, key); },
            onFallback: function (reason) {
                c.fallback = reason;
                stopStream();
                logFallback(info, reason);
                logTime(c, true);
                // Out of the current call stack: the scene viewer answers by
                // re-activating the overlay in the screen view, and a failure
                // can be reported from inside that very activation (no camera).
                global.setTimeout(function () {
                    if (cur !== c) return;                 // the student moved on meanwhile
                    removeStage(c);
                    if (typeof info.onFallback === 'function') info.onFallback(reason);
                    showNotice(info.container, reason, function () { retry(); });
                }, 0);
            }
        });
        c.start = function () { if (c.started) return; c.started = true; c.session.start(); };
        cur = c;
        return c.frame;
    }

    /** Back to the camera for the current station (the notice's button). */
    function retry() {
        if (!cur) return;
        var info = cur.info;
        cur = null;
        if (typeof info.onRetry === 'function') info.onRetry();
    }

    /** Leave the camera (another station, a non-camera scene, page exit). */
    function leave() {
        if (!cur) return;
        logTime(cur, true);
        try { cur.session.stop(); } catch (e) { /* gone */ }
        removeStage(cur);
        cur = null;
    }

    function startCurrent() { if (cur && cur.start) cur.start(); }

    /**
     * The demo or test camera button opens the camera or returns to
     * the screen view. The choice holds for the tab (CameraARConfig.setChoice)
     * and logs ar_camera_choice. Off leaves the camera at once (its time is
     * logged and the stream stops). Either way the scene viewer then
     * re-activates the station, which asks forStation again.
     */
    function choose(on, info) {
        var c = cfg();
        if (c && typeof c.setChoice === 'function') c.setChoice(!!on);
        if (info) logChoice(info, !!on);
        hideNotice();
        if (!on) { leave(); stopStream(); }
    }

    function setLang(l) {
        lang = l === 'el' ? 'el' : 'en';
        if (cur && cur.depth) cur.depth.setLang(lang);
        if (cur && cur.stage) {
            cur.stage.setAttribute('aria-label', copy(lang, 'stageLabel'));
            if (cur.out) cur.out.textContent = copy(lang, 'zoomOut');
            var st = cur.session.state();
            if (cur.otherKey) setCaption(otherLine(cur));
            else if (cur.held) setCaption(!cur.hold || cur.telling ? copy(lang, 'held') : '');
            else if (st === 'searching' || st === 'lost') setCaption(beatCaption('scan'));
            else if (st === 'starting') setCaption(copy(lang, 'starting'));
            else if (st === 'prompting' && cur.caption.textContent) setCaption(copy(lang, 'prePrompt'));
        }
        if (notice) {
            var msg = notice.querySelector('.cam-msg'), btn = notice.querySelector('.cam-retry'), x = notice.querySelector('.cam-x');
            if (msg) msg.textContent = copy(lang, 'fallback_' + notice.dataset.reason);
            if (btn) btn.textContent = copy(lang, 'retry');
            if (x) x.setAttribute('aria-label', copy(lang, 'dismiss'));
        }
    }

    if (global.addEventListener) {
        global.addEventListener('pagehide', function () { leave(); stopStream(); });
    }
    // The page hidden (a closed tab, another app): the visit's running time,
    // while the session can still log it (it ends on pagehide).
    if (global.document && global.document.addEventListener) {
        global.document.addEventListener('visibilitychange', function () {
            if (global.document.visibilityState === 'hidden' && cur && cur.stage) logTime(cur, false);
        });
    }

    var api = {
        enabled: enabled,
        forStation: forStation,
        start: startCurrent,
        retry: retry,
        leave: leave,
        // The AR view's camera button.
        usable: usable,
        choose: choose,
        setLang: setLang,
        // Where the current station's run stands (tests read the timings:
        // the camera going live, the first lock, both performance.now()).
        state: function () {
            return cur ? { entryKey: cur.entryKey, fallback: cur.fallback, session: cur.session.state(), locked: cur.session.locked(),
                liveAt: cur.liveAt == null ? null : cur.liveAt, lockAt: cur.lockAt == null ? null : cur.lockAt,
                // the view's zoom (1 = the whole card) and whether it holds a clue on the card's picture
                zoom: cur.zoom ? +cur.zoom.z.toFixed(3) : 1, held: !!cur.held,
                // whether the card stays on the screen after the scan (CameraARConfig.hold())
                hold: !!cur.hold,
                // where the camera view's time went at this visit (s): live, held, search;
                // of it, the 3D room shown (room), and of that cut from the camera's picture
                // (picture), its parts drawn as their models (models), turned by the motion sensors (tilt)
                times: cur.times ? { live: +(cur.times.live / 1000).toFixed(1), held: +(cur.times.held / 1000).toFixed(1),
                    search: +(cur.times.search / 1000).toFixed(1), room: +(cur.times.room / 1000).toFixed(1),
                    picture: +(cur.times.picture / 1000).toFixed(1), models: +(cur.times.models / 1000).toFixed(1),
                    tilt: +(cur.times.tilt / 1000).toFixed(1) } : null,
                // how many times the tracker restarted for a turned phone
                restarts: cur.session.restarts ? cur.session.restarts() : 0,
                // the steady view: 'synced' (the frame each pose came from, pinned),
                // 'live' (the live camera image: searching, or no frame from the tracker), or 'off'
                steady: cur.steadyOff ? 'off' : (cur.synced ? 'synced' : 'live'),
                // whether the card is pinned in its place on the stage (or gliding there)
                pinned: cur.pinMode === 'pinned' || cur.pinMode === 'locking',
                // the 3D room (js/ar-depth.js), or null where the station has none
                depth: cur.depth ? cur.depth.state() : null,
                // where the room's picture comes from in this tab: 'drawn', 'live' (?room=live), 'forced' (?room=forced)
                picture: cur.picture || 'drawn',
                // another station's card in the camera (its key) and how many cards the tracker knows
                otherCard: cur.otherKey || null,
                cards: cur.tracker && typeof cur.tracker.cards === 'function' ? cur.tracker.cards() : 1 } : null;
        },
        // For the browser tests' shake measurements: the card's corners on the
        // stage as the camera sees it in the shown frame (q), where the view
        // draws it (s), the warp from the one to the other (H, 3 x 3, stage to
        // stage; null when the camera image is drawn as it is) and the zoom.
        // Read-only copies.
        _steady: function () {
            if (!cur || !cur.card) return null;
            var pan = cur._pan || { tx: 0, ty: 0 };
            return { seq: cur.pose ? cur.pose.seq : 0, q: copyQuad(cur.card.corners), s: cur.pinDisp ? copyQuad(cur.pinDisp) : null,
                H: cur.pinH ? cur.pinH.map(function (r) { return r.slice(); }) : null, z: cur.zoom ? cur.zoom.z : 1, tx: pan.tx, ty: pan.ty,
                fit: cur.fit ? { scale: cur.fit.scale, left: cur.fit.left, top: cur.fit.top } : null,
                pin: cur.pinMode || null, synced: !!cur.synced, held: !!cur.held };
        },
        // For the browser tests of the 3D room: its controller (js/ar-depth.js).
        _depth: function () { return cur ? cur.depth : null; },
        // For tests/unit/camera-ar-session.test.mjs: the browser effects to
        // stand in for, and the pure parts.
        _deps: deps,
        _logic: {
            eligible: eligible, usable: usable, stationFits: stationFits, mindUrlFor: mindUrlFor, reasonForCameraError: reasonForCameraError,
            createSession: createSession, projectArt: projectArt, homography: homography,
            cardTransform: cardTransform, coverFit: coverFit, applyH: applyH, zoomTarget: zoomTarget, zoomPan: zoomPan,
            stageFit: stageFit, pinQuad: pinQuad, h3: h3, shift: shift, css3d: css3d, applyH3: applyH3,
            lerpQuad: lerpQuad, quadBox: quadBox, depthFor: depthFor, artToFrame: artToFrame, LOSS_GRACE_MS: LOSS_GRACE_MS, HOLD_TELL_MS: HOLD_TELL_MS,
            pictureLine: pictureLine, pictureFor: pictureFor,
            otherCards: otherCards, mergeTargets: mergeTargets, searchInTurn: searchInTurn,
            SEARCH_OTHERS: SEARCH_OTHERS, OTHER_DWELL_MS: OTHER_DWELL_MS,
            NO_LOCK_MS: NO_LOCK_MS, FRAME: FRAME, ART: ART, REASONS: REASONS, STUDENT_ROLES: STUDENT_ROLES,
            ZOOM_MAX: ZOOM_MAX, ZOOM_FILL: ZOOM_FILL, ZOOM_TAU: ZOOM_TAU,
            PIN_FILL: PIN_FILL, PIN_MS: PIN_MS, PIN_SHADE: PIN_SHADE, RELEASE_MS: RELEASE_MS
        }
    };
    global.CameraAR = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
