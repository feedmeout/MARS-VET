/**
 * MARS-VET collaboration-reactive scene — the AR view's half of LivingStory.
 *
 * The manuscript: "The collaboration-reactive scene module recomputes the
 * collaboration-health score every thirty seconds by weighting
 * information-sharing progress at 70% and time-on-task at 30%. Accordingly,
 * it adjusts the AR scene, as productive collaboration enriches the
 * environment with denser content whereas uneven collaboration returns
 * sparseness, a fog overlay, and concerned dialogue nudges."
 *
 * js/living-story.js computes the score (70/30, every 30 s and on a share)
 * and dispatches 'living-story-health' on every recompute and
 * 'living-story-nudge' below 60. The scene viewer loads neither
 * collaboration-ui.js nor anything that reacted, so the AR view never
 * changed. The module maps the score to:
 *
 *   (a) a fog layer over the scene art: off at 60 and above, growing to
 *       FOG_MAX opacity as the score falls to 0. It drifts slowly; under
 *       prefers-reduced-motion it is a static layer with no animation and
 *       no transition;
 *   (b) a density level that shows or hides the DECORATIVE layers the
 *       module draws itself (a warm glow, light motes, a sheen): rich at 75
 *       and above shows all three, normal shows the glow, sparse (below 60)
 *       none. The layer sits under the hotspot dots (z-index 10) and the
 *       overlay's rings (20) with pointer-events off, so the required
 *       hotspots and rings are never hidden, dimmed or blocked;
 *   (c) a concerned nudge in the AR view: a small non-blocking notice
 *       (role="status") with the nudge LivingStory chose, titled by the NPC
 *       mood, dismissible, gone after NUDGE_SHOW_MS, and at most one per
 *       NUDGE_COOLDOWN_MS. A nudge the cooldown holds back is not
 *       acknowledged, so LivingStory logs living_story_nudge only for one a
 *       student was shown. The nudge and the guide character
 *       (js/dialogue-system.js, lines from js/guide-lines.js) are one voice:
 *       GuideVoice keeps one line on screen and one cooldown between a mood
 *       line, a nudge and an intervention, and a tick whose intervention is
 *       due (LivingStory.interventionDue) leaves the moment to it.
 *
 * Each scene-state change (density, or the fog in tenths) is logged as the
 * LA event `collab_scene_state`. The module acts only while LivingStory is
 * enabled and active — the AR_ASYMMETRIC arm, never on the training
 * scenario — and the paper arms never reach the AR page.
 */
(function (global) {
    'use strict';

    var FOG_FROM = 60;          // below the score the fog begins
    var FOG_MAX = 0.5;          // the densest fog (score 0); the art stays readable
    var RICH_FROM = 75;         // at or above: the dense, enriched scene
    var NUDGE_COOLDOWN_MS = 90 * 1000;
    var NUDGE_SHOW_MS = 9000;

    var STRINGS = {
        worried:   { en: 'Your guide looks very worried', el: 'Ο οδηγός σου φαίνεται πολύ ανήσυχος' },
        concerned: { en: 'Your guide looks concerned',    el: 'Ο οδηγός σου φαίνεται ανήσυχος' },
        neutral:   { en: 'Your guide has a suggestion',   el: 'Ο οδηγός σου έχει μια πρόταση' },
        dismiss:   { en: 'Dismiss',                       el: 'Κλείσιμο' }
    };

    function pick(o, lang) {
        return (lang === 'el' ? o.el : o.en) || o.en;
    }

    /**
     * The scene state for a collaboration-health score.
     * @param {number} score - 0..100
     * @returns {{score:number, fog:number, density:string, concerned:boolean}|null}
     */
    function sceneState(score) {
        if (typeof score !== 'number' || !isFinite(score)) return null;
        var s = Math.max(0, Math.min(100, score));
        var fog = s >= FOG_FROM ? 0 : Math.round(((FOG_FROM - s) / FOG_FROM) * FOG_MAX * 100) / 100;
        var density = s >= RICH_FROM ? 'rich' : (s >= FOG_FROM ? 'normal' : 'sparse');
        return { score: s, fog: fog, density: density, concerned: s < FOG_FROM };
    }

    /** Same scene, for logging: the density and the fog in tenths. */
    function sameScene(a, b) {
        return !!(a && b && a.density === b.density && Math.round(a.fog * 10) === Math.round(b.fog * 10));
    }

    /** The one-voice rule shared with the guide character, when loaded. */
    function voice() {
        var V = global.GuideVoice;
        return (V && typeof V.may === 'function' && typeof V.claim === 'function'
            && typeof V.release === 'function') ? V : null;
    }

    /** The NPC mood a score reads as (LivingStory.getNPCMood's bands). */
    function moodFor(score) {
        var LS = global.LivingStory;
        try {
            if (LS && typeof LS.getNPCMood === 'function') {
                var m = LS.getNPCMood(score);
                if (m && m.mood) return m.mood;
            }
        } catch (e) { /* fall through to the bands */ }
        return score < 20 ? 'worried' : (score < 50 ? 'concerned' : 'neutral');
    }

    var CSS = [
        '.cs-layer{position:absolute;inset:0;pointer-events:none;z-index:5;overflow:hidden}',
        '.cs-deco{position:absolute;inset:0;opacity:0;transition:opacity 1.2s ease}',
        '.cs-layer[data-density="rich"] .cs-deco-glow,.cs-layer[data-density="rich"] .cs-deco-motes,.cs-layer[data-density="rich"] .cs-deco-sheen,.cs-layer[data-density="normal"] .cs-deco-glow{opacity:1}',
        '.cs-deco-glow{background:radial-gradient(ellipse at 50% 28%,rgba(255,220,160,.20),rgba(255,220,160,0) 62%);mix-blend-mode:screen}',
        '.cs-deco-motes{background-image:radial-gradient(circle,rgba(255,244,220,.55) 0 1.5px,transparent 2px),radial-gradient(circle,rgba(255,244,220,.35) 0 1px,transparent 1.5px);background-size:140px 120px,90px 110px;background-position:0 0,45px 60px;animation:cs-motes 30s linear infinite}',
        '@keyframes cs-motes{to{background-position:0 -120px,45px -50px}}',
        '.cs-deco-sheen{background:linear-gradient(115deg,rgba(255,255,255,0) 38%,rgba(255,255,255,.09) 50%,rgba(255,255,255,0) 62%);background-size:300% 100%;animation:cs-sheen 14s ease-in-out infinite alternate}',
        '@keyframes cs-sheen{from{background-position:100% 0}to{background-position:0 0}}',
        '.cs-fog{position:absolute;inset:-10%;opacity:0;transition:opacity 1.5s ease;background:radial-gradient(ellipse at 20% 30%,rgba(214,222,230,.95),rgba(214,222,230,0) 55%),radial-gradient(ellipse at 75% 65%,rgba(205,214,224,.9),rgba(205,214,224,0) 58%),linear-gradient(rgba(198,207,217,.55),rgba(198,207,217,.55));background-size:160% 160%,170% 170%,100% 100%;animation:cs-fog-drift 40s ease-in-out infinite alternate}',
        '@keyframes cs-fog-drift{from{background-position:0% 0%,100% 100%,0 0}to{background-position:100% 50%,0% 40%,0 0}}',
        // Reduced motion: the fog stays, as a static layer.
        '.cs-reduced .cs-deco,.cs-reduced .cs-fog,.cs-nudge.cs-reduced{animation:none!important;transition:none!important}',
        '@media (prefers-reduced-motion: reduce){.cs-deco,.cs-fog,.cs-nudge{animation:none!important;transition:none!important}}',
        '.cs-nudge{position:absolute;top:8px;left:8px;z-index:40;max-width:min(320px,calc(100% - 16px));box-sizing:border-box;background:rgba(11,16,24,.92);border:1px solid rgba(247,249,251,.16);border-left:4px solid #D9A04E;border-radius:8px;padding:8px 34px 8px 10px;color:#F7F9FB;font:500 13px/1.35 "Commissioner",system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.45);pointer-events:none;opacity:1;transition:opacity .3s ease}',
        // In the page's flow under the guide's slot (opts.noticeAfter), not over the scene.
        '.cs-nudge.cs-inline{position:relative;top:auto;left:auto;z-index:auto;max-width:none;margin:0 0 8px;box-shadow:none;flex:none}',
        '.cs-nudge-title{font-weight:700;color:#F3C77E;margin-bottom:2px}',
        '.cs-nudge-text{text-align:justify}',
        '.cs-nudge-text:lang(el){-webkit-hyphens:auto;hyphens:auto}',
        '.cs-nudge-x{position:absolute;top:5px;right:5px;width:24px;height:24px;padding:0;border:0;border-radius:50%;background:rgba(247,249,251,.14);color:#F7F9FB;font:700 15px/1 "Commissioner",sans-serif;cursor:pointer;pointer-events:auto}',
        '.cs-nudge-x:focus-visible{outline:2px solid #5FCB99;outline-offset:2px}',
        // A 44 px target on a touch screen (it was 24 px: user test, 2 Dec
        // 2026); the round mark keeps its size in the middle of it.
        '@media (pointer:coarse){.cs-nudge{padding-right:46px}.cs-nudge-x{top:0;right:0;width:44px;height:44px;border-radius:8px;background:radial-gradient(circle,rgba(247,249,251,.14) 0 12px,transparent 12.5px)}}'
    ].join('\n');

    function injectStyles(doc) {
        if (doc.getElementById('cs-styles')) return;
        var s = doc.createElement('style');
        s.id = 'cs-styles';
        s.textContent = CSS;
        doc.head.appendChild(s);
    }

    function prefersReduced(win) {
        try { return !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); }
        catch (e) { return false; }
    }

    function el(doc, tag, cls) {
        var n = doc.createElement(tag);
        if (cls) n.className = cls;
        return n;
    }

    /**
     * Arm the scene. Idempotent per wrapper: a second call returns the
     * controller already attached.
     *
     * @param {Object} opts
     * @param {Element} opts.wrapperEl - the zoomed scene wrapper (layers go inside)
     * @param {Element} [opts.noticeHost] - where the nudge sits (the scene container)
     * @param {Element} [opts.noticeAfter] - a child of noticeHost the nudge goes
     *   right after, in the host's flow (the AR view: the guide's slot at the
     *   top of the findings panel, since 8 Dec 2026, so no note sits over the
     *   scene); it then takes the class cs-inline
     * @param {function(): boolean} [opts.quiet] - true while the nudge must not
     *   show (the AR view: a panel or a menu has the space); a nudge then is
     *   not delivered, so LivingStory logs none a student could not see
     * @param {string} [opts.lang] - 'en' | 'el'
     * @param {function(): {scenarioId:string, locationIndex:number}} [opts.context]
     * @param {boolean} [opts.reducedMotion] - defaults to the media query
     * @param {Document} [opts.doc]
     * @param {function(): number} [opts.now]
     * @param {function} [opts.setTimeout]
     * @param {function} [opts.clearTimeout]
     * @returns {Object|null} the controller
     */
    function attach(opts) {
        var o = opts || {};
        var doc = o.doc || global.document;
        var wrapper = o.wrapperEl;
        if (!doc || !wrapper) return null;
        if (wrapper.__collabScene) return wrapper.__collabScene;
        var host = o.noticeHost || wrapper;
        var after = (o.noticeAfter && o.noticeAfter.parentNode === host) ? o.noticeAfter : null;
        var now = o.now || function () { return Date.now(); };
        var later = o.setTimeout || function (fn, ms) { return global.setTimeout(fn, ms); };
        var cancel = o.clearTimeout || function (id) { global.clearTimeout(id); };
        var lang = o.lang === 'el' ? 'el' : 'en';
        var reduced = (typeof o.reducedMotion === 'boolean') ? o.reducedMotion : prefersReduced(global);

        injectStyles(doc);
        var layer = el(doc, 'div', 'cs-layer' + (reduced ? ' cs-reduced' : ''));
        layer.setAttribute('aria-hidden', 'true');
        ['glow', 'motes', 'sheen'].forEach(function (k) {
            layer.appendChild(el(doc, 'div', 'cs-deco cs-deco-' + k));
        });
        var fog = layer.appendChild(el(doc, 'div', 'cs-fog'));
        wrapper.appendChild(layer);

        var state = null;
        var lastNudgeAt = null;
        var notice = null;
        var noticeMood = null;
        var hideTimer = null;

        function running() {
            var LS = global.LivingStory;
            return !!(LS && typeof LS.isEnabled === 'function' && LS.isEnabled()
                && typeof LS.isActive === 'function' && LS.isActive());
        }

        function log(next, prev) {
            var LA = global.LA;
            if (!LA || typeof LA.logEvent !== 'function') return;
            var ctx = {};
            try { ctx = (typeof o.context === 'function' && o.context()) || {}; } catch (e) { ctx = {}; }
            try {
                LA.logEvent('collab_scene_state', {
                    scenario_id: ctx.scenarioId || null,
                    location_index: (typeof ctx.locationIndex === 'number') ? ctx.locationIndex : null,
                    health: next.score,
                    density: next.density,
                    fog: next.fog,
                    previous_density: prev ? prev.density : null,
                    previous_fog: prev ? prev.fog : null
                });
            } catch (e) { /* telemetry never blocks the scene */ }
        }

        /** Apply a health detail. Returns true when the scene state changed. */
        function onHealth(detail) {
            if (!running()) return false;
            var next = sceneState(detail && detail.health);
            if (!next) return false;
            fog.style.opacity = String(next.fog);
            layer.setAttribute('data-density', next.density);
            wrapper.setAttribute('data-collab-density', next.density);
            var changed = !sameScene(state, next);
            if (changed) log(next, state);
            state = next;
            return changed;
        }

        function closeNotice() {
            if (hideTimer !== null) { cancel(hideTimer); hideTimer = null; }
            if (notice && notice.parentNode) notice.parentNode.removeChild(notice);
            notice = null;
            var V = voice();
            if (V) V.release(closeNotice);
        }

        function paintNotice() {
            if (!notice) return;
            notice.__title.textContent = pick(STRINGS[noticeMood] || STRINGS.concerned, lang);
            notice.__x.setAttribute('aria-label', pick(STRINGS.dismiss, lang));
        }

        /**
         * Show LivingStory's nudge in the AR view. Returns true and
         * acknowledges the dispatch (detail.delivered) when shown.
         */
        function onNudge(detail) {
            if (!running() || !detail || !detail.nudge || !detail.nudge.text) return false;
            try { if (typeof o.quiet === 'function' && o.quiet()) return false; } catch (e) { /* shown as before */ }
            var t = now();
            if (lastNudgeAt !== null && (t - lastNudgeAt) < NUDGE_COOLDOWN_MS) return false;
            // One voice with the guide character (GuideVoice): not over a
            // guide line or an open dialogue, not inside the cooldown a
            // mood line or an intervention started, and not on a tick whose
            // intervention is about to speak.
            var V = voice();
            if (V && !V.may('nudge', t)) return false;
            var LS = global.LivingStory;
            var score = (typeof detail.health === 'number') ? detail.health : (state ? state.score : 50);
            if (LS && typeof LS.interventionDue === 'function' && LS.interventionDue(score, t)) return false;
            lastNudgeAt = t;
            closeNotice();
            noticeMood = detail.nudge.type === 'encouragement'
                ? 'neutral'
                : moodFor(typeof detail.health === 'number' ? detail.health : (state ? state.score : 50));
            if (noticeMood !== 'worried' && noticeMood !== 'concerned') noticeMood = 'neutral';
            var n = el(doc, 'div', 'cs-nudge cs-nudge-' + noticeMood + (reduced ? ' cs-reduced' : '') + (after ? ' cs-inline' : ''));
            n.setAttribute('role', 'status');
            n.setAttribute('aria-live', 'polite');
            var title = el(doc, 'div', 'cs-nudge-title');
            var text = el(doc, 'div', 'cs-nudge-text');
            text.textContent = String(detail.nudge.text);
            var x = el(doc, 'button', 'cs-nudge-x');
            x.setAttribute('type', 'button');
            x.textContent = '×';
            x.addEventListener('click', function (e) {
                if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
                closeNotice();
            });
            n.appendChild(title);
            n.appendChild(text);
            n.appendChild(x);
            n.__title = title;
            n.__x = x;
            notice = n;
            paintNotice();
            if (after && after.parentNode === host) host.insertBefore(n, after.nextSibling);
            else host.appendChild(n);
            hideTimer = later(closeNotice, NUDGE_SHOW_MS);
            if (V) V.claim('nudge', NUDGE_SHOW_MS, closeNotice, t);
            detail.delivered = true;
            return true;
        }

        function setLang(next) {
            lang = next === 'el' ? 'el' : 'en';
            paintNotice();
        }

        function onHealthEvent(e) { onHealth(e && e.detail); }
        function onNudgeEvent(e) { onNudge(e && e.detail); }
        doc.addEventListener('living-story-health', onHealthEvent);
        doc.addEventListener('living-story-nudge', onNudgeEvent);

        var controller = {
            onHealth: onHealth,
            onNudge: onNudge,
            setLang: setLang,
            state: function () { return state; },
            notice: function () { return notice; },
            layer: layer,
            destroy: function () {
                doc.removeEventListener('living-story-health', onHealthEvent);
                doc.removeEventListener('living-story-nudge', onNudgeEvent);
                closeNotice();
                if (layer.parentNode) layer.parentNode.removeChild(layer);
                wrapper.__collabScene = null;
            }
        };
        wrapper.__collabScene = controller;
        return controller;
    }

    var CollabScene = {
        FOG_FROM: FOG_FROM,
        FOG_MAX: FOG_MAX,
        RICH_FROM: RICH_FROM,
        NUDGE_COOLDOWN_MS: NUDGE_COOLDOWN_MS,
        NUDGE_SHOW_MS: NUDGE_SHOW_MS,
        STRINGS: STRINGS,
        CSS: CSS,
        sceneState: sceneState,
        sameScene: sameScene,
        attach: attach
    };

    global.CollabScene = CollabScene;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = CollabScene;
    }
})(typeof window !== 'undefined' ? window : globalThis);
