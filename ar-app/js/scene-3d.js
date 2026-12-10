/**
 * The 3D view of a teacher's scene, in the screen view.
 *
 * WHAT IT SHOWS. A scene a teacher built in the Scene Builder is one picture
 * (js/object-pool.js joins the background and the objects the teacher placed
 * on it). Where the picture holds objects, the bar's "See in 3D" turns it
 * into a room (js/ar-depth.js plans and draws it: scenePlan()): the
 * background stays where it is and each object stands out in front of it,
 * drawn as its 3D model where the object pool has one
 * (assets/models/stock/models.json, js/ar-models.js), as a flat cut-out where
 * it has none. Tilting the phone turns the view (its motion sensors, as in
 * the stations' camera view); on a computer the mouse over the picture does.
 * The dots and the rings on an object move with it. "Picture" brings the
 * flat picture back. Under reduced motion the room holds its rest view.
 *
 * ONE LAYER. The room's canvas takes the picture's place, in the picture's
 * own frame, and the picture hides while it shows; the button sits in the
 * bar, and the one-line hint at the top of the findings panel, in the page's
 * flow, never over the scene.
 *
 * TIME. Where the view's time went at a visit is logged as ar_scene_3d_time
 * {scenario, location, role, visit, shown_s, models_s, turn_s, tapped_3d,
 * final}: the seconds the 3D view was shown, of them the seconds its objects
 * were drawn as their models and the seconds it was being turned (the
 * phone's motion sensors reporting, or the mouse over the picture), and
 * whether "See in 3D" was tapped on the page by then. Each visit reports its
 * running totals when the view is turned off and when the page is hidden,
 * and once more when the student leaves the scene (final); its last report
 * counts. A visit that never showed the view reports once, at its end, with
 * no time: the view was offered and not used.
 *
 * The switch is CameraARConfig.scene3d() (js/camera-ar-config.js).
 *
 * API (window.Scene3D):
 *   offer(o)    on every load of a location (scene-viewer.html). o: { image
 *               (the location's picture where it is a teacher's, else null),
 *               wrapper, img, button, label, panel, dock (the findings panel
 *               and the guide's slot in it: the hint goes after the slot),
 *               info: { scenarioId, locationIndex, role }, entryKey (the
 *               visit: the same key and picture keep the view, as a language
 *               flip does), lang }
 *   leave()     the view off and gone, its time logged (another location)
 *   setLang(l)  the button's and the hint's words
 *   tapped()    whether "See in 3D" was tapped on the page
 *   state()     for the tests
 */
(function (global) {
    'use strict';

    var MANIFEST = 'assets/models/stock/models.json', MODELS_BASE = 'assets/models/stock/';
    // The canvas's pixels at most (the camera view's room keeps to the same).
    var MAX_PX = 2.6e6;
    // The hint shows HINT_WAIT_MS after the view; it goes once the view has
    // been turned HINT_TURNED scene units from its rest (shown HINT_MIN_MS at
    // least, so a mouse already over the picture leaves time to read it), or
    // after HINT_MS.
    var HINT_WAIT_MS = 1200, HINT_MIN_MS = 4000, HINT_MS = 12000, HINT_TURNED = 120;

    // The view at the current location; whether "See in 3D" was tapped on the
    // page; whether the hint has shown on the page (once); the stock models'
    // manifest, fetched once.
    var cur = null, tappedPage = false, hintDone = false, manifestP = null;

    function kit() { var D = global.ARDepth; return D && D.kit ? D.kit : null; }
    function cfg() { return global.CameraARConfig || null; }
    function copy(lang, key) { var c = cfg(); return c && typeof c.copy === 'function' ? c.copy(lang, key) : ''; }
    function switchOn() { var c = cfg(); return !!(c && typeof c.scene3d === 'function' && c.scene3d()); }
    function modelsWanted() { var c = cfg(); return !!(c && typeof c.scene3dModels === 'function' && c.scene3dModels()); }
    function media(q) { try { return !!(global.matchMedia && global.matchMedia(q).matches); } catch (e) { return false; } }
    function now() { return global.performance && global.performance.now ? global.performance.now() : Date.now(); }

    /** The picture's SVG text where the Scene Builder joined objects into it; else ''. */
    function pictureOf(image) {
        if (typeof image !== 'string' || image.indexOf('data:image/svg+xml') !== 0) return '';
        var OP = global.ObjectPool;
        var text = OP && typeof OP.fromDataUrl === 'function' ? OP.fromDataUrl(image) : '';
        return /<svg\b[^>]*\sclass="mv-o"/.test(text) ? text : '';
    }

    /** Whether the browser has what the view needs (the camera view's room needs the same). */
    function supported() {
        var d = global.document;
        if (!d || !kit() || typeof global.Blob !== 'function' || !global.URL || typeof global.URL.createObjectURL !== 'function' ||
            typeof global.requestAnimationFrame !== 'function' || typeof global.fetch !== 'function') return false;
        try {
            var c = d.createElement('canvas');
            if (!c.getContext || !c.getContext('2d')) return false;
            // The dots and the rings move with their objects by the CSS translate property.
            return !!(global.CSS && global.CSS.supports && global.CSS.supports('translate', '1px 2px'));
        } catch (e) { return false; }
    }

    // Without the manifest (offline, say) every object stands out flat; the
    // next scene asks again.
    function loadManifest() {
        if (!manifestP) {
            manifestP = global.fetch(MANIFEST).then(function (r) {
                if (!r.ok) throw new Error('stock models ' + r.status);
                return r.json();
            }).then(null, function () { manifestP = null; return null; });
        }
        return manifestP;
    }

    function injectStyles(d) {
        if (!d || d.getElementById('scene-3d-styles')) return;
        var s = d.createElement('style');
        s.id = 'scene-3d-styles';
        s.textContent = [
            '.s3d-canvas{position:absolute;left:0;top:0;pointer-events:none;opacity:0;transition:opacity ' + kit().FADE_MS + 'ms ease}',
            '.s3d-canvas.is-on{opacity:1}',
            // The dots follow their objects at once; their own transition eases only their look.
            '.scene-image-wrapper.s3d-on .scene-hotspot{transition:all .2s ease,translate 0s}',
            // The hint: one line at the top of the findings panel, as the camera's notice there.
            '.s3d-hint{position:relative;flex:none;margin:0 0 8px;padding:9px 34px 9px 12px;border-radius:9px;background:rgba(11,16,24,.95);color:#F7F9FB;border:1px solid rgba(247,249,251,.16);border-left:4px solid #0D5DC1;font:500 clamp(12px,3.2vw,14px)/1.3 "Commissioner",system-ui,sans-serif}',
            '.s3d-hint .s3d-msg{display:block;text-align:justify}',
            '.s3d-hint .s3d-x{position:absolute;top:6px;right:6px;width:26px;height:26px;border:0;border-radius:50%;background:rgba(247,249,251,.16);color:#F7F9FB;font:700 15px/1 sans-serif;cursor:pointer}',
            '.s3d-hint .s3d-x:focus-visible{outline:2px solid #5FCB99;outline-offset:2px}',
            // While a panel has the space under the scene, the hint steps aside with the findings.
            '#inspection-findings.has-layer>.s3d-hint{display:none}',
            '@media (pointer:coarse){.s3d-hint{padding-right:50px}.s3d-hint .s3d-x{top:0;right:0;width:44px;height:44px;border-radius:8px;background:radial-gradient(circle,rgba(247,249,251,.16) 0 13px,transparent 13.5px)}}',
            '@media (prefers-reduced-motion: reduce){.s3d-canvas{transition:none}}'
        ].join('\n');
        d.head.appendChild(s);
    }

    // A dot's centre in the wrapper (CSS px): the page places each at a share
    // of the wrapper (left and top in %), its centre there.
    function dotPoint(n, cw, ch) {
        var l = n.style.left, t = n.style.top;
        if (/%$/.test(l) && /%$/.test(t)) return { x: parseFloat(l) / 100 * cw, y: parseFloat(t) / 100 * ch };
        return isFinite(n.offsetLeft) ? { x: n.offsetLeft, y: n.offsetTop } : null;
    }

    function controller(o, text) {
        var K = kit(), d = global.document, ART = K.ART, REST = K.REST;
        var lang = o.lang === 'el' ? 'el' : 'en';
        var reduced = media('(prefers-reduced-motion: reduce)');
        // A computer's mouse turns the view where there is one (a pointer that hovers).
        var mouse = media('(hover: hover) and (pointer: fine)');
        var tilt = K.createTilt();
        // want: the student's choice (the button); on: the room shown.
        var want = false, on = false, dead = false, slow = false;
        var planned = null, building = false, failed = null;
        // The models: their painter once loaded, whether they are loading, why
        // they failed or were turned off ('slow'), how many objects have one.
        var painter = null, mLoading = false, mFailed = null, mOff = false, mCount = 0;
        var el = null, g = null, raf = 0, hideTimer = 0, backing = 0, layoutKey = '';
        // box: the canvas in the wrapper, { left, top (CSS px), px (CSS px per scene unit) }.
        var box = null;
        var listening = false, ptr = null, eye = { x: REST.x, y: REST.y }, eyeAt = null, lastEye = null, lastDraw = null, dirty = true;
        var hint = null, hintAt = 0, shownAt = null;
        var costs = [], drawn = 0, acctAt = null;
        var times = { shown: 0, models: 0, turn: 0 }, logged = 0, reported = false;
        var visit = String(o.entryKey) + '@' + Math.round(Date.now() / 1000);
        var api = { entryKey: o.entryKey, image: o.image, button: o.button };

        function paintButton() {
            var b = o.button;
            if (!b) return;
            b.hidden = !!(slow || failed);
            b.classList.toggle('is-on', want);
            if (o.label) o.label.textContent = copy(lang, want ? 'toScreen' : 'scene3dButton');
            var ic = b.querySelector('.micon');
            if (ic) ic.className = 'micon ' + (want ? 'micon-image' : 'micon-box');
        }

        function onOrient(e) {
            if (!e || e.beta == null || e.gamma == null) return;
            tilt.orient(e.alpha, e.beta, e.gamma, K.screenAngle(), now());
        }
        function listen() {
            if (listening || dead) return;
            listening = true;
            global.addEventListener('deviceorientation', onOrient);
        }
        function unlisten() {
            if (!listening) return;
            listening = false;
            global.removeEventListener('deviceorientation', onOrient);
        }
        // The mouse over the picture: where it is, from -1 to 1 across the room.
        function onMove(e) {
            if (!e || e.pointerType !== 'mouse' || !el || !on) return;
            var r = el.getBoundingClientRect();
            if (!(r.width > 0 && r.height > 0)) return;
            var u = (e.clientX - r.left) / r.width * 2 - 1, v = (e.clientY - r.top) / r.height * 2 - 1;
            ptr = u < -1 || u > 1 || v < -1 || v > 1 ? null : { u: u, v: v };
        }
        function onLeave(e) { if (!e || e.pointerType === 'mouse') ptr = null; }
        o.wrapper.addEventListener('pointermove', onMove);
        o.wrapper.addEventListener('pointerleave', onLeave);

        function toggle() {
            if (dead || slow || failed) return;
            if (want) { turnOff(); return; }
            want = true;
            tappedPage = true;
            // The iPhone's question first: it must come straight from the tap.
            // One answer holds for the page, the camera view's room included.
            if (!reduced) {
                if (K.motionAllowed()) listen();
                else K.askMotion().then(function (ok) { if (ok && want && !dead) listen(); });
            }
            paintButton();
            build();
            loop();
        }
        function turnOff() {
            want = false;
            unlisten();
            ptr = null;
            removeHint();
            show(false);
            paintButton();
            logTime(false);
        }

        function build() {
            if (building || planned || failed || dead) return;
            building = true;
            loadManifest().then(function (man) {
                if (dead) return null;
                var p = K.scenePlan(text, man);
                if (p.layers.length < 2) throw new Error('scene plan: ' + (p.problems.join('; ') || 'no objects'));
                var low = false;
                try { low = typeof global.navigator.deviceMemory === 'number' && global.navigator.deviceMemory <= 2; } catch (e) { low = false; }
                p.k = low ? K.RASTER_K_LOW : K.RASTER_K;
                p.wallS = K.factor(p.cfg.wall.z);
                return K.buildRasters(p.art, p, p.k);
            }).then(function (p) {
                building = false;
                if (!p) return;
                if (dead) { K.release(p); return; }
                planned = p; dirty = true;
                loadModels();
            }, function (e) {
                building = false;
                // The room cannot be drawn: the picture stays, and the button goes.
                failed = String(e && e.message || e);
                if (!dead) { want = false; unlisten(); paintButton(); }
            });
        }

        // The objects' models, when they are on: the module (three.js) and the
        // models load once the room is built. Until they are in, and if they
        // fail, the objects stand out flat.
        function loadModels() {
            if (!planned || painter || mLoading || mFailed || dead || !modelsWanted()) return;
            var parts = [];
            planned.models.forEach(function (m) {
                planned.layers.forEach(function (l) { if (l.id === m.id && l.ras) parts.push({ layer: l, model: m.model }); });
            });
            if (!parts.length) return;
            mLoading = true; mCount = parts.length;
            global.Promise.resolve().then(function () {
                return K.importModule(new global.URL(K.MODELS_MODULE, d.baseURI).href);
            }).then(function (mod) {
                return mod.createPainter({ parts: parts, base: MODELS_BASE, k: planned.k, depthOf: K.depthOf, doc: d });
            }).then(function (p) {
                mLoading = false;
                if (dead || !p) { if (p) p.dispose(); return; }
                painter = p; dirty = true;
            }, function (e) {
                mLoading = false;
                mFailed = String(e && e.message || e);
            });
        }
        function modelsOn() { return painter && !mOff ? painter : null; }

        function makeCanvas() {
            el = d.createElement('canvas');
            el.className = 's3d-canvas';
            el.setAttribute('aria-hidden', 'true');
            el.width = 2; el.height = 2;
            var after = o.img && o.img.parentNode === o.wrapper ? o.img : null;
            o.wrapper.insertBefore(el, after ? after.nextSibling : o.wrapper.firstChild);
            g = el.getContext('2d');
            backing = 0; layoutKey = '';
        }

        // The canvas over the room's 1200 x 800 scene units, laid where the
        // page's <img> shows the picture (contained, centred, at the top);
        // its pixels as many as it has on the screen (the zoom included),
        // within MAX_PX. True when the canvas moved or took new pixels.
        function layout() {
            var w = o.wrapper, cw = w.clientWidth, ch = w.clientHeight;
            if (!cw || !ch) return false;
            var f = planned.fit, S1 = Math.min(cw / f.W, ch / f.H), px = S1 / f.s;
            var key = cw + 'x' + ch, moved = key !== layoutKey;
            if (moved) {
                layoutKey = key;
                box = { left: (cw - f.W * S1) / 2 - f.ox * px, top: 0, px: px };
                el.style.left = box.left.toFixed(2) + 'px'; el.style.top = '0px';
                el.style.width = (ART.width * px).toFixed(2) + 'px'; el.style.height = (ART.height * px).toFixed(2) + 'px';
            }
            var r = w.getBoundingClientRect(), zoom = r.width > 0 ? Math.max(1, r.width / cw) : 1;
            var q = box.px * zoom * (global.devicePixelRatio || 1);
            if (ART.width * ART.height * q * q > MAX_PX) q = Math.sqrt(MAX_PX / (ART.width * ART.height));
            if (!backing || Math.abs(q - backing) / backing >= 0.12) {
                backing = q;
                el.width = Math.round(ART.width * q); el.height = Math.round(ART.height * q);
                return true;
            }
            return moved;
        }

        // The view's eye now (scene units): the phone's tilt while its
        // sensors report, else the mouse's place over the picture, eased as
        // the tilt eases, else the rest view.
        function eyeNow(t) {
            if (api._eye) return { x: api._eye.x, y: api._eye.y };
            if (reduced) return K.viewGoal({ x: 0, y: 0 }, REST, false);
            if (listening && tilt.sensing(t)) {
                var e = tilt.step(t, false);
                eye.x = e.x; eye.y = e.y; eyeAt = t;
                return { x: eye.x, y: eye.y };
            }
            var L = K.EYE_D * Math.tan(K.TILT_MAX);
            var goal = K.viewGoal(ptr ? { x: ptr.u * L, y: ptr.v * L } : { x: 0, y: 0 }, REST, false);
            var dt = eyeAt == null ? 0 : Math.max(0, Math.min(0.1, (t - eyeAt) / 1000));
            eyeAt = t;
            var k = dt > 0 ? 1 - Math.exp(-dt / K.SMOOTH_S) : 0;
            eye.x += (goal.x - eye.x) * k; eye.y += (goal.y - eye.y) * k;
            return { x: eye.x, y: eye.y };
        }
        function turning(t) { return !reduced && ((listening && tilt.sensing(t)) || !!ptr); }

        // The dots and the rings stand where their objects are: each moves as
        // the object under it does (on the picture itself, not at all). e
        // null puts them all back; reset: the rings' offsets are set afresh
        // (the canvas moved, so their pixels changed).
        function follow(e, reset) {
            var w = o.wrapper, cw = w.clientWidth, ch = w.clientHeight;
            var dots = w.querySelectorAll('.scene-hotspot');
            for (var i = 0; i < dots.length; i++) {
                var n = dots[i], v = '';
                var p = e && box && planned ? dotPoint(n, cw, ch) : null;
                if (p) {
                    var s = K.factorAt(planned.layers, planned.cfg, (p.x - box.left) / box.px, (p.y - box.top) / box.px);
                    var dx = s * e.x * box.px, dy = s * e.y * box.px;
                    if (Math.abs(dx) >= 0.01 || Math.abs(dy) >= 0.01) v = dx.toFixed(2) + 'px ' + dy.toFixed(2) + 'px';
                }
                if (n._s3d !== v) { n._s3d = v; n.style.translate = v; }
            }
            var ov = global.AROverlay;
            if (!ov || typeof ov.cameraParallax !== 'function') return;
            if (reset || !e) ov.cameraParallax(null);
            if (!e || !planned) return;
            var f = planned.fit;
            // A ring's place in the picture's own units (the overlay's), in the room's and back.
            ov.cameraParallax(function (fault, x, y) {
                var s = K.factorAt(planned.layers, planned.cfg, f.ox + x * f.s, y * f.s);
                return [s * e.x / f.s, s * e.y / f.s];
            });
        }

        function show(v) {
            if (!el || v === on) return;
            on = v;
            global.clearTimeout(hideTimer);
            o.wrapper.classList.toggle('s3d-on', v);
            if (v) {
                el.classList.add('is-on');
                // The room is the picture now, for a screen reader too.
                el.removeAttribute('aria-hidden');
                el.setAttribute('role', 'img');
                if (o.img && o.img.alt) el.setAttribute('aria-label', o.img.alt);
                shownAt = now();
                // The picture hides once the room has faded in over it.
                hideTimer = global.setTimeout(function () { if (on && o.img) o.img.style.visibility = 'hidden'; }, reduced ? 0 : K.FADE_MS);
            } else {
                if (o.img) o.img.style.visibility = '';
                el.classList.remove('is-on');
                el.setAttribute('aria-hidden', 'true');
                el.removeAttribute('role');
                shownAt = null; lastDraw = null; lastEye = null;
                follow(null, true);
            }
        }

        function loop() { if (!raf && !dead) raf = global.requestAnimationFrame(frame); }
        function frame(ts) {
            raf = 0;
            if (dead) return;
            var t = ts == null ? now() : ts;
            // The view's time: screen frames stop while the page is hidden,
            // and one frame counts half a second at most.
            if (on) {
                if (acctAt != null) {
                    var dt = Math.max(0, Math.min(500, t - acctAt));
                    times.shown += dt;
                    if (modelsOn()) times.models += dt;
                    if (turning(t)) times.turn += dt;
                }
                acctAt = t;
            } else acctAt = null;
            if (!want) return;
            loop();
            if (!planned) return;
            if (!el) makeCanvas();
            var resized = layout();
            if (!box) return;
            var e = eyeNow(t);
            var moving = !lastEye || Math.abs(e.x - lastEye.x) > 0.25 || Math.abs(e.y - lastEye.y) > 0.25;
            if (lastDraw == null || resized || moving || dirty) {
                var sc = el.width / ART.width;
                g.setTransform(sc, 0, 0, sc, 0, 0);
                var t0 = now();
                K.drawRoom(g, planned, e, t / 1000, { models: modelsOn() });
                if (on) watchSpeed(now() - t0, t);
                lastDraw = t; drawn += 1; dirty = false;
                lastEye = { x: e.x, y: e.y };
            }
            // Every frame: the page may have made its dots or rings afresh (a language flip).
            follow(e, resized);
            if (!on && want) show(true);
            hintStep(t, e);
        }

        // The room's own drawing time (ms): too slow on a phone, the models
        // go first, then the view itself (the button goes with it).
        function watchSpeed(ms, t) {
            if (shownAt == null || t - shownAt < 1000) return;
            costs.push(ms);
            if (costs.length > K.SLOW_N) costs.shift();
            if (api._noSlow || costs.length < K.SLOW_N) return;
            var sorted = costs.slice().sort(function (a, b) { return a - b; });
            if (sorted[Math.floor(sorted.length / 2)] > K.SLOW_DRAW_MS) {
                if (modelsOn()) { mOff = 'slow'; costs = []; dirty = true; return; }
                slow = true;
                turnOff();
            }
        }

        // The hint, once per page: how to turn the view, on a phone once its
        // sensors report, on a computer with a mouse at once.
        function hintStep(t, e) {
            if (hint) {
                var turned = Math.abs(e.x - REST.x) + Math.abs(e.y - REST.y) > HINT_TURNED;
                if ((turned && t - hintAt > HINT_MIN_MS) || t - hintAt > HINT_MS) removeHint();
                return;
            }
            if (hintDone || reduced || !on || shownAt == null || t - shownAt < HINT_WAIT_MS || !o.panel || api._eye) return;
            var key = listening && tilt.sensing(t) ? 'scene3dHintTilt' : (mouse ? 'scene3dHintMouse' : null);
            if (key) showHint(key, t);
        }
        function showHint(key, t) {
            hintDone = true;
            var n = d.createElement('div');
            n.className = 's3d-hint';
            n.setAttribute('role', 'status');
            var msg = d.createElement('span');
            msg.className = 's3d-msg';
            msg.textContent = copy(lang, key);
            var x = d.createElement('button');
            x.type = 'button'; x.className = 's3d-x'; x.textContent = '×';
            x.setAttribute('aria-label', copy(lang, 'dismiss'));
            x.addEventListener('click', function (ev) { ev.stopPropagation(); removeHint(); });
            n.appendChild(msg); n.appendChild(x);
            n._key = key;
            var dock = o.dock && o.dock.parentNode === o.panel ? o.dock : null;
            o.panel.insertBefore(n, dock ? dock.nextSibling : o.panel.firstChild);
            hint = n; hintAt = t;
        }
        function removeHint() {
            if (hint && hint.parentNode) hint.parentNode.removeChild(hint);
            hint = null;
        }

        function logTime(final) {
            // New time only; a visit with none reports at its end, once.
            if (reported ? times.shown === logged : !(times.shown > 0 || final)) return;
            logged = times.shown; reported = true;
            try {
                if (global.LA && typeof global.LA.logEvent === 'function') {
                    global.LA.logEvent('ar_scene_3d_time', {
                        scenario: o.info && o.info.scenarioId, location: o.info && o.info.locationIndex, role: o.info && o.info.role,
                        visit: visit,
                        shown_s: +(times.shown / 1000).toFixed(1), models_s: +(times.models / 1000).toFixed(1),
                        turn_s: +(times.turn / 1000).toFixed(1), tapped_3d: tappedPage, final: !!final
                    });
                }
            } catch (e) { /* telemetry never blocks the view */ }
        }

        api.toggle = toggle;
        api.logTime = logTime;
        api.setLang = function (l) {
            lang = l === 'el' ? 'el' : 'en';
            paintButton();
            if (hint) {
                hint.querySelector('.s3d-msg').textContent = copy(lang, hint._key);
                hint.querySelector('.s3d-x').setAttribute('aria-label', copy(lang, 'dismiss'));
            }
        };
        api.destroy = function () {
            if (dead) return;
            logTime(true);
            dead = true; want = false;
            if (raf) { global.cancelAnimationFrame(raf); raf = 0; }
            global.clearTimeout(hideTimer);
            unlisten();
            o.wrapper.removeEventListener('pointermove', onMove);
            o.wrapper.removeEventListener('pointerleave', onLeave);
            removeHint();
            if (o.img) o.img.style.visibility = '';
            o.wrapper.classList.remove('s3d-on');
            follow(null, true);
            if (painter) { painter.dispose(); painter = null; }
            if (planned) K.release(planned);
            planned = null;
            if (el) {
                if (el.parentNode) el.parentNode.removeChild(el);
                el.width = 0; el.height = 0; el = null;
            }
            if (o.button) { o.button.hidden = true; o.button.classList.remove('is-on'); }
        };
        api.state = function () {
            var sorted = costs.slice().sort(function (a, b) { return a - b; });
            var t = now();
            return {
                want: want, on: on, ready: !!planned, failed: failed, slow: slow, layers: planned ? planned.layers.length : 0,
                // the models: asked for, loading, how many objects have one, drawn, why they failed or were turned off
                models: { want: modelsWanted(), loading: mLoading, parts: mCount, on: !!modelsOn(), failed: mFailed, off: mOff },
                eye: { x: +eye.x.toFixed(2), y: +eye.y.toFixed(2) },
                source: reduced ? 'still' : (listening && tilt.sensing(t) ? 'gyro' : (ptr ? 'mouse' : 'none')),
                listening: listening, reduced: reduced, mouse: mouse, drawn: drawn, backing: +backing.toFixed(3),
                box: box ? { left: +box.left.toFixed(2), top: box.top, px: +box.px.toFixed(4) } : null,
                hint: hint ? hint._key : null, visit: visit,
                drawMs: sorted.length ? +sorted[Math.floor(sorted.length / 2)].toFixed(1) : null,
                times: { shown: +(times.shown / 1000).toFixed(1), models: +(times.models / 1000).toFixed(1), turn: +(times.turn / 1000).toFixed(1) }
            };
        };
        // For the browser tests: draw the room at an eye offset into a canvas
        // of their own (1200 x 800), with or without the models and the
        // light's additions (the shadows, the flat objects' edges).
        api._render = function (at, opts) {
            if (!planned) return null;
            var c = d.createElement('canvas');
            c.width = ART.width; c.height = ART.height;
            K.drawRoom(c.getContext('2d'), planned, at || { x: 0, y: 0 }, 0, {
                models: opts && opts.models === false ? null : modelsOn(), shade: !(opts && opts.shade === false) });
            return c;
        };
        // For the browser tests: hold the view at an eye offset (scene units), or null.
        api._eye = null;
        // Local tests only: a software-rendered browser is slow by nature.
        try { api._noSlow = !!(global.MARSVET_DEPTH_TEST_FAST === true && /^(127\.0\.0\.1|localhost)$/.test(global.location.hostname)); } catch (e) { api._noSlow = false; }

        paintButton();
        return api;
    }

    /** Off and gone, the visit's time logged. */
    function leave() {
        if (!cur) return;
        var c = cur;
        cur = null;
        c.destroy();
    }

    function wire(button) {
        if (!button || button._s3dWired) return;
        button._s3dWired = true;
        button.addEventListener('click', function () { if (cur && cur.button === button) cur.toggle(); });
    }

    function offer(o) {
        o = o || {};
        if (cur && o.image && cur.entryKey === o.entryKey && cur.image === o.image) { cur.setLang(o.lang); return; }
        leave();
        if (!o.button) return;
        o.button.hidden = true;
        if (!o.wrapper || !switchOn() || !supported()) return;
        var text = pictureOf(o.image);
        if (!text) return;
        injectStyles(global.document);
        wire(o.button);
        cur = controller(o, text);
    }

    // The page hidden (a closed tab, another app): the visit's running time,
    // while the session can still log it; left, its last report.
    if (global.document && global.document.addEventListener) {
        global.document.addEventListener('visibilitychange', function () {
            if (global.document.visibilityState === 'hidden' && cur) cur.logTime(false);
        });
    }
    if (global.addEventListener) global.addEventListener('pagehide', function () { if (cur) cur.logTime(true); });

    var api = {
        offer: offer,
        leave: leave,
        setLang: function (l) { if (cur) cur.setLang(l); },
        tapped: function () { return tappedPage; },
        state: function () { return cur ? cur.state() : null; },
        // For the browser tests: the current view's own hooks (_eye, _render).
        _view: function () { return cur; },
        // The pure parts, for the unit tests.
        _logic: { pictureOf: pictureOf, dotPoint: dotPoint, MANIFEST: MANIFEST, MODELS_BASE: MODELS_BASE, MAX_PX: MAX_PX }
    };
    global.Scene3D = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
