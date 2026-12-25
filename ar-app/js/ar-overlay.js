// ar-overlay.js — AR vertical-slice overlay engine. It opens no camera itself:
// it draws on the scene illustration (the screen view), and js/camera-mode.js,
// the camera AR mode behind its switch (js/camera-ar-config.js), can lay the
// same overlay onto a tracked station card through ctx.camera.
//
// Turns a printed scene (first the Walk-in Cooler) into a genuinely *augmented* one: a
// guided sequence of animated overlays anchored onto fixed points of the
// illustration — a gauge climbing to a flashing 6 °C, ice growing on the
// coils, a sluggish fan, a stalled defrost timer, warm-air infiltration, and
// the worn gasket heat-shimmer + root-cause connectors — each a sequential,
// tappable, numbered hotspot with a bilingual callout, a removable guide
// bubble, and the "Begin inspection report" CTA.
//
// ROLE- AND CONDITION-AWARE. MARS-VET's learning design is a collaborative
// role-asymmetric jigsaw: under an ASYMMETRIC condition each role observes a
// different subset of the faults and the team shares to find the root cause,
// so the overlay reveals only the faults VISIBLE TO THE CURRENT ROLE (from
// the location's hotspot roleVisibility). Under a SYMMETRIC condition every
// role gets the COMPLETE fault set (ctx.condition; same info for everyone is
// that arm's defining property). Every numbered hotspot maps to a real
// observation — tapping it feeds the existing observation tracker + research
// export. With no/unknown role the full tour (all faults, gasket last) plays
// for demos.
//
// Data-driven: fault content (bilingual label / diagnosis / prompt / vocab)
// comes from the location's hotspots[]; motion values from
// window.AR_SLICE_SPEC (js/ar-overlay-spec.js, the only copy of that data),
// Direction A (calm/clinical). Pure CSS/transform animation, ~30fps target.
//
// Scene-agnostic: it runs on any scene registered in window.AR_SCENES —
// the built-ins in js/ar-scenes/*.js (every HVAC, tourism and Week-0
// location) and teacher-authored ones via CustomScenes.toEngineScene.

(function (global) {
    'use strict';

    var SPEC = global.AR_SLICE_SPEC;
    if (!SPEC) { console.warn('[AROverlay] no AR_SLICE_SPEC — engine inert'); return; }

    // ── Scene config ────────────────────────────────────────────────────────
    // The engine is scene-agnostic. Each scene self-registers into window.AR_SCENES
    // via js/ar-scenes/*.js (neutral target image + visual map). The vars below
    // are resolved from the registry at activation; see docs/AR_SCENE_PLAYBOOK.md.
    var TARGET_IMG = null, VISUALS = {}, COILS = { x: 0, y: 0 }, KEEPCLEAR = [];

    var SCENE = SPEC.scene.coordinateSpace || { width: 1200, height: 800 };
    var DIR = SPEC.motionParams.directionA;            // direction A — calm/clinical (default)

    function sceneFor(ctx) {
        var reg = global.AR_SCENES; if (!ctx || !reg) return null;
        var byScn = reg[ctx.scenarioId]; if (!byScn) return null;
        return (ctx.locationIndex != null && byScn[ctx.locationIndex]) || (ctx.locationId && byScn[ctx.locationId]) || null;
    }

    // timeline shape (seconds) — total scales with the role's fault count
    var INTRO_END = 6.0, PER_FAULT = 7.0, REPORT = 4.5;

    var STATUS = {
        danger: { line: '#B3261E', fg: '#FF7A6B' },
        info: { line: '#11657D', fg: '#6FD0DE' },
        beacon: { line: '#0D5DC1', fg: '#9FC3EE' },
        success: { line: '#1F7A4D', fg: '#5FCB99' }
    };

    var COLLAB = { // shown to roles that DON'T see the root cause — reinforces the jigsaw
        en: 'Share what you found with your team to find the cause.',
        el: 'Μοιράσου με την ομάδα όσα βρήκες, για να βρεθεί η αιτία.'
    };

    // ── helpers ─────────────────────────────────────────────────────────────
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function outCubic(t) { return 1 - Math.pow(1 - t, 3); }
    function outBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
    function appearK(lt, dur) { return outCubic(clamp(lt / (dur || 0.5), 0, 1)); }
    // a jagged lightning-bolt path of length ~len from a centre, seeded for variety
    function zigzag(cx, cy, len, seed) {
        var ang = seed * 2.3 + 0.6, dx = Math.cos(ang), dy = Math.sin(ang);
        var x = cx + dx * 6, y = cy + dy * 6, d = 'M' + x.toFixed(1) + ' ' + y.toFixed(1), step = len / 4;
        for (var i = 1; i <= 4; i++) {
            var perp = (i % 2 ? 1 : -1) * (5 + ((seed * 7 + i * 3) % 5));
            x += dx * step - dy * perp; y += dy * step + dx * perp;
            d += ' L' + x.toFixed(1) + ' ' + y.toFixed(1);
        }
        return d;
    }
    // a small filled arrowhead — tip at (tx,ty) pointing along unit vector (ux,uy), size s
    function flowArrow(tx, ty, ux, uy, s) {
        var pxx = -uy, pyy = ux;
        var b1x = tx - ux * s + pxx * s * 0.55, b1y = ty - uy * s + pyy * s * 0.55;
        var b2x = tx - ux * s - pxx * s * 0.55, b2y = ty - uy * s - pyy * s * 0.55;
        return 'M' + tx.toFixed(1) + ' ' + ty.toFixed(1) + 'L' + b1x.toFixed(1) + ' ' + b1y.toFixed(1) + 'L' + b2x.toFixed(1) + ' ' + b2y.toFixed(1) + 'Z';
    }
    function px(x) { return (x / SCENE.width * 100) + '%'; }
    function py(y) { return (y / SCENE.height * 100) + '%'; }
    function el(tag, cls) { var n = document.createElement(tag); if (cls) n.className = cls; return n; }
    var SVGNS = 'http://www.w3.org/2000/svg';
    function svg(tag, attrs) { var n = document.createElementNS(SVGNS, tag); if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]); return n; }
    function tr(o) { return S.lang === 'el' ? (o && (o.el || o.en) || '') : (o && (o.en || o.el) || ''); } // active language
    // A ring's name is its number, as the scene shows it: "Clue 3". The
    // longer "Inspect fault 3: Worn door gasket on bottom edge" would read the
    // answer aloud to a screen reader before the student had looked; the
    // findings card says what the clue is once it is
    // opened. "Clue" and "Στοιχείο" are the findings card's own words.
    function ringName(f) { return (S.lang === 'el' ? 'Στοιχείο ' : 'Clue ') + f.n; }
    // A mark/readout tag's text is a bilingual {en,el} object (every built-in
    // tag, and teacher-authored custom scenes); a plain string still renders
    // as-is. Resolve to the active language. (Standalone fn so it's safe
    // where `tr` is shadowed by a local — e.g. the thermal block's radius var.)
    function markText(f) { var t = f && f.mark && f.mark.text; return (t == null) ? '' : (typeof t === 'object' ? tr(t) : t); }

    // ── state ───────────────────────────────────────────────────────────────
    var S = {
        active: false, ctx: null, reduced: false, lang: 'en',
        t: 0, raf: null, startTs: null, pinned: null, pinTs: null, guideRemoved: false,
        faults: [], duration: 45, hasRoot: false,
        revealed: {}, delegated: {}, logged: {},
        root: null, dom: {}, hotspots: {}, crystals: [],
        // camera frame (ctx.camera): where the root lives, and whether the
        // card has been found yet at this station
        cam: null, awaitLock: false,
        // the camera view's live card: its clock (s), its start, and whether
        // the frame being painted is a live one (render → renderFault)
        liveTs: null, liveClock: 0, liveRender: false,
        // the lively clues' controller (js/ar-lively.js), in a camera-demo tab only
        lively: null
    };

    // ── stylesheet ──────────────────────────────────────────────────────────
    function injectStyles() {
        if (document.getElementById('arov-styles')) return;
        var s = el('style'); s.id = 'arov-styles';
        s.textContent = [
            '.arov-root{position:absolute;left:0;top:0;overflow:visible;pointer-events:none;z-index:20;font-family:"Commissioner",system-ui,sans-serif}',
            // Only the dots the overlay actually replaced with a ring.
            // A teacher-authored scene emits visuals for its ANIMATED hotspots
            // only, so a blanket hide left every un-animated clue with no ring
            // and no dot: unobservable, and the report gate could never
            // complete. See tagRingDots.
            '.arov-on .scene-hotspot[data-arov-ring]{display:none!important}',
            '.arov-vec{position:absolute;inset:0;width:100%;height:100%;overflow:visible}',
            '.arov-vec *{vector-effect:non-scaling-stroke}',
            '.arov-vec .arov-art,.arov-vec .arov-art *{vector-effect:none}',
            '.arov-wash{position:absolute;inset:0;pointer-events:none;opacity:0;mix-blend-mode:screen;background:radial-gradient(ellipse at 50% 45%,rgba(13,93,193,0.30),rgba(13,93,193,0) 70%)}',
            '.arov-spot{position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .5s ease}',
            // Type floor for the labels drawn ON the scene: 11px. The clamps
            // bottom out at 11px (2vw of a 360px screen is only 7.2px on a
            // phone). Only the floors are raised:
            // a label whose cap is 11px is a fixed 11px, the
            // render exactly as before. Ring geometry does not depend on type
            // (a ring is a fixed 40px box), and the chip/tag/nudge collision
            // passes measure the rendered boxes at fit() time. The interface
            // around the scene holds the 12px floor (app-styles.css html).
            // gauge
            '.arov-gauge{position:absolute;transform:translate(-50%,-50%) scale(.9);opacity:0;display:flex;align-items:center;gap:5px;pointer-events:none;will-change:transform,opacity}',
            '.arov-gauge .v{font:700 clamp(13px,4.2vw,22px)/1 "JetBrains Mono",monospace;color:#F7F9FB;background:rgba(11,16,24,.92);border:2px solid #B3261E;border-radius:5px;padding:5px 8px;white-space:nowrap}',
            '.arov-gauge.is-hot .v{color:#FF7A6B;animation:arov-flash 1s ease-in-out infinite}',
            '.arov-gauge .chip{font:700 11px/1.1 "Commissioner",sans-serif;color:#0B1018;background:#5FCB99;border-radius:4px;padding:3px 6px;text-align:left;white-space:nowrap}',
            '@keyframes arov-flash{0%,100%{box-shadow:0 0 6px rgba(179,38,30,.5),0 6px 18px rgba(0,0,0,.45)}50%{box-shadow:0 0 22px rgba(179,38,30,.95),0 6px 18px rgba(0,0,0,.45)}}',
            // ice haze
            '.arov-haze{position:absolute;transform:translate(-50%,-50%);border-radius:50%;opacity:0;filter:blur(5px);background:radial-gradient(ellipse,rgba(190,225,242,.55),rgba(190,225,242,0) 70%);pointer-events:none}',
            // fan rpm + timer + infiltration chips
            '.arov-tag{position:absolute;transform:translate(-50%,0);opacity:0;white-space:nowrap;pointer-events:none;font:700 clamp(11px,2.4vw,13px)/1 "JetBrains Mono",monospace;color:#0B1018;border-radius:4px;padding:3px 7px}',
            '.arov-rotor{transform-origin:0 0;animation:arov-spin 4.5s linear infinite}',
            '@keyframes arov-spin{to{transform:rotate(360deg)}}',
            '.arov-shimmer{animation:arov-rise 1.5s ease-in-out infinite}',
            '@keyframes arov-rise{0%{transform:translateY(4px);opacity:.35}50%{transform:translateY(-6px);opacity:1}100%{transform:translateY(4px);opacity:.35}}',
            // hotspots
            '.arov-hotspot{position:absolute;transform:translate(-50%,-50%) scale(0);pointer-events:auto;cursor:pointer;width:40px;height:40px;border:0;padding:0;background:transparent;-webkit-tap-highlight-color:transparent}',
            '.arov-hotspot .ring{position:absolute;left:50%;top:50%;width:40px;height:40px;transform:translate(-50%,-50%);border-radius:50%;border:2px solid rgba(13,93,193,.55)}',
            '.arov-hotspot.is-active .ring{animation:arov-pulse 2.4s ease-out infinite}',
            // Settled scene: every not-yet-observed ring keeps a soft radar pulse
            // so it stays noticeable without any background re-scan (lead request).
            '.arov-settled .arov-hotspot:not(.is-logged) .ring{animation:arov-pulse 2.6s ease-out infinite}',
            '@keyframes arov-pulse{0%{box-shadow:0 0 0 0 rgba(13,93,193,.45)}70%,100%{box-shadow:0 0 0 13px rgba(13,93,193,0)}}',
            '.arov-hotspot .dot{position:absolute;left:50%;top:50%;width:30px;height:30px;transform:translate(-50%,-50%);border-radius:50%;background:#0D5DC1;border:3px solid #F7F9FB;box-shadow:0 6px 18px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;color:#fff;font:700 14px/1 "JetBrains Mono",monospace}',
            '.arov-hotspot.is-pinned .dot{outline:3px solid #F7F9FB;outline-offset:3px}',
            // logged state — a clear "the observation is recorded" cue (re-tapping only re-opens its info)
            '.arov-hotspot.is-logged .dot{background:#1F7A4D}',
            '.arov-hotspot.is-logged .ring{border-color:rgba(95,203,153,.55);animation:none!important}',
            '.arov-hotspot .check{position:absolute;right:-4px;top:-4px;width:17px;height:17px;border-radius:50%;background:#5FCB99;border:2px solid #F7F9FB;color:#0B1018;font:800 11px/1 sans-serif;display:none;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.4)}',
            '.arov-hotspot.is-logged .check{display:flex}',
            // callout (anchored inside the top of the frame so it's visible on any letterboxing)
            // visibility:hidden as well as opacity:0: the hidden card's
            // .cox close button declares pointer-events:auto, which re-enables
            // hit-testing under the card's pointer-events:none — an invisible
            // 22px button floating over the findings band that swallowed taps
            // (including on the "Begin inspection report" button's right end).
            // visibility disables hit-testing for descendants regardless of
            // their own pointer-events; it transitions discretely so the
            // .25s fade-out is preserved.
            '.arov-callout{position:fixed;left:50%;bottom:var(--arov-dock-bottom,96px);transform:translateX(-50%);width:min(92vw,440px);z-index:90;opacity:0;visibility:hidden;pointer-events:none;background:rgba(11,16,24,.95);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(247,249,251,.16);border-left:4px solid #0D5DC1;border-radius:9px;padding:10px 12px;text-align:left;box-shadow:0 8px 24px rgba(0,0,0,.55);transition:opacity .25s ease,visibility .25s}',
            '.arov-callout .hd{display:flex;align-items:center;gap:6px;margin-bottom:4px;padding-right:22px}',
            // Close (×) — the only interactive part of an otherwise pass-through card.
            '.arov-callout .cox{position:absolute;top:5px;right:6px;width:22px;height:22px;padding:0;border:none;border-radius:50%;background:rgba(247,249,251,.16);color:#F7F9FB;font:700 15px/1 "Commissioner",sans-serif;cursor:pointer;pointer-events:auto;display:flex;align-items:center;justify-content:center}',
            '.arov-callout .cox:hover{background:rgba(247,249,251,.30)}',
            '.arov-callout .n{font:700 12px/1 "JetBrains Mono",monospace;color:#fff;background:#0D5DC1;border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;flex:0 0 auto}',
            '.arov-callout .rc{font:700 12px/1 "Commissioner",sans-serif;letter-spacing:.06em;color:#0B1018;border-radius:3px;padding:2px 5px}',
            '.arov-callout .vc{margin-left:auto;font:600 12px/1 "JetBrains Mono",monospace;border-radius:4px;padding:2px 7px}',
            '.arov-callout .p1{font:700 clamp(12px,3.4vw,15px)/1.25 "Commissioner",sans-serif;color:#F7F9FB}',
            '.arov-callout .sec{border-top:1px dotted rgba(247,249,251,.22);margin-top:5px;padding-top:4px}',
            '.arov-callout .p2{font:500 12px/1.25 "Commissioner",sans-serif;color:rgba(247,249,251,.74)}',
            '.arov-callout .s2{font:400 italic 12px/1.2 "Commissioner",sans-serif;color:rgba(247,249,251,.5);margin-top:2px}',
            // guide (anchored inside the bottom-left of the frame)
            '.arov-guide{position:absolute;left:3%;bottom:3.5%;top:auto;width:clamp(190px,60%,330px);opacity:0;pointer-events:none;display:flex;gap:7px;align-items:flex-end;transition:opacity .3s ease}',
            '.arov-guide .face{flex:0 0 auto;width:30px;height:30px;border-radius:50%;background:#121A24;border:1px solid rgba(247,249,251,.16);display:flex;align-items:center;justify-content:center;font-size:16px}',
            '.arov-guide .bub{position:relative;background:rgba(11,16,24,.88);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(247,249,251,.16);border-radius:6px 12px 12px 3px;padding:7px 24px 7px 10px}',
            // text-align:justify removed. The guide bubble is the narrowest
            // measure in the app (clamp(190px,60%,330px) minus padding and the
            // avatar ≈ 259px, ~37 characters) and it measured the WORST:
            // 16.2x the natural space width in English — a 59px gap inside a
            // 259px bubble — and 4.2x in Greek. See app-styles.css
            // .task-instruction for the method and the rest of the sweep.
            '.arov-guide .g1{font:700 clamp(12px,3vw,13px)/1.25 "Commissioner",sans-serif;color:#F7F9FB}',
            '.arov-guide .g2{font:500 italic 12px/1.2 "Commissioner",sans-serif;color:rgba(247,249,251,.6);margin-top:2px}',
            '.arov-guide .x{position:absolute;top:3px;right:5px;width:16px;height:16px;border:0;border-radius:50%;cursor:pointer;background:rgba(247,249,251,.14);color:#F7F9FB;font:700 12px/1 sans-serif;pointer-events:auto}',
            // CTA
            // white-space:nowrap — an abs-positioned box near the right edge shrink-wraps to the
            // remaining width and would fold the button label into 3 lines when placeCTA()
            // slides the CTA off-centre; translate(-50%) pulls the full-width box back inside.
            // visibility:hidden while off: pointer-events:none makes only
            // MOUSE clicks inert — the invisible button stayed keyboard-
            // focusable (Tab + Enter fired onReport with zero clues observed,
            // bypassing the all-clues gate) and screen readers announced it.
            // visibility removes it from the tab order and the a11y tree; the
            // 0s .45s visibility delay preserves the fade-out, and layout
            // measurement (placeCTA/deconflict*) still sees the hidden box.
            '.arov-cta{position:absolute;left:50%;bottom:6%;top:auto;transform:translate(-50%,0);opacity:0;visibility:hidden;text-align:center;pointer-events:none;white-space:nowrap;transition:opacity .45s ease,visibility 0s .45s}',
            '.arov-cta.is-on{visibility:visible;transition:opacity .45s ease}',
            '.arov-cta button{pointer-events:none;cursor:pointer;border:0;color:#fff;background:#0D5DC1;border-radius:4px;font:800 clamp(12px,3.6vw,17px)/1 "Commissioner",sans-serif;padding:11px 20px;box-shadow:0 6px 18px rgba(0,0,0,.45)}',
            '.arov-cta.is-on button{pointer-events:auto;animation:arov-glow 1.4s ease-in-out infinite}',
            '@keyframes arov-glow{0%,100%{box-shadow:0 0 12px rgba(13,93,193,.4),0 6px 18px rgba(0,0,0,.45)}50%{box-shadow:0 0 26px rgba(13,93,193,.85),0 6px 18px rgba(0,0,0,.45)}}',
            // collaboration nudge (inside the top of the frame) for roles that don\'t see the root cause
            '.arov-collab{position:absolute;left:50%;top:3%;bottom:auto;transform:translate(-50%,0);width:clamp(190px,82%,320px);opacity:0;text-align:center;background:rgba(11,16,24,.88);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(247,249,251,.16);border-left:4px solid #0D5DC1;border-radius:9px;padding:8px 11px;pointer-events:none;transition:opacity .25s ease}',
            '.arov-collab .c1{font:700 clamp(12px,3vw,13px)/1.3 "Commissioner",sans-serif;color:#9FC3EE}',
            '.arov-collab .c2{font:500 italic 12px/1.2 "Commissioner",sans-serif;color:rgba(247,249,251,.6);margin-top:2px}',
            // On a touch screen the two closes are 44 px targets (the
            // guide's close is 16 px and the callout's 22 px otherwise);
            // each keeps its small round look, drawn in the middle of the
            // larger box. The rings keep their 40 px box (docs/OPERATIONS.md,
            // a decision). Text on the cards is 12 px at least (the labels
            // drawn on the scene keep 11 px).
            '@media (pointer:coarse){'
                + '.arov-callout .hd{padding-right:40px}'
                + '.arov-callout .cox{top:0;right:0;width:44px;height:44px;border-radius:8px;background:radial-gradient(circle,rgba(247,249,251,.16) 0 11px,transparent 11.5px)}'
                + '.arov-guide .bub{padding-right:40px}'
                + '.arov-guide .x{top:-6px;right:-6px;width:44px;height:44px;background:radial-gradient(circle,rgba(247,249,251,.14) 0 8px,transparent 8.5px)}'
                + '}',
            '.arov-reduced .arov-rotor,.arov-reduced .arov-shimmer,.arov-reduced .arov-hotspot .ring,.arov-reduced .arov-gauge.is-hot .v,.arov-reduced .arov-cta.is-on button{animation:none!important}',
            // Camera frame (js/camera-mode.js): the root is laid out in a fixed
            // 600x400 frame and then mapped onto the tracked card. Its text
            // takes the sizes the screen view reaches at 600 px and wider (the
            // caps of the clamps above), whatever the phone's own width, so the
            // chip boxes the ring passes measure are the 600 px ones. A ring
            // keeps the 40 px tap target on screen however small the card
            // appears (--arov-ring-k, set from the card's on-screen scale).
            '.arov-cam .arov-gauge .v{font-size:22px}',
            '.arov-cam .arov-tag{font-size:13px}',
            '.arov-cam .arov-guide .g1,.arov-cam .arov-collab .c1{font-size:13px}',
            '.arov-cam .arov-cta button{font-size:17px}',
            '.arov-cam .arov-hotspot{width:calc(40px * var(--arov-ring-k,1));height:calc(40px * var(--arov-ring-k,1))}',
            // The ring's 40 px stays the tap target; what is drawn is a little
            // smaller (--arov-ring-vk), so it covers less of the readings, and
            // the rings stay above them.
            '.arov-cam .arov-hotspot .ring,.arov-cam .arov-hotspot .dot{transform:translate(-50%,-50%) scale(var(--arov-ring-vk,1))}',
            '.arov-cam .arov-hotspot{z-index:3}',
            '.arov-cam .arov-data{z-index:2}',
            // Camera view only: until the first ring tap at the station, the
            // first open ring sends out a wide white beacon, so a first-time
            // student sees where to tap. The guide character speaks in the
            // findings panel there (scene-viewer.html), so the in-frame guide
            // line stays off the card.
            '.arov-cam .arov-hotspot.is-beacon .ring::after{content:"";position:absolute;inset:-3px;border-radius:50%;border:3px solid #F7F9FB;box-shadow:0 0 10px rgba(13,93,193,.9);pointer-events:none;animation:arov-beacon 1.5s ease-out infinite}',
            '@keyframes arov-beacon{0%{transform:scale(1);opacity:.95}100%{transform:scale(2.3);opacity:0}}',
            '.arov-reduced .arov-hotspot.is-beacon .ring::after{animation:none;transform:scale(1.3)}',
            '.arov-cam .arov-guide{display:none}',
            // Camera view: each clue's reading on the card, where its label
            // would be (buildDataTags), and its expected value once the clue is
            // open. Drawn readable on screen however small the card appears
            // (--arov-tag-k, from the card's on-screen scale, as the rings).
            '.arov-data{display:flex;flex-direction:column;align-items:center;gap:3px;transform:translate(-50%,-50%) scale(var(--arov-tag-k,1));color:#F7F9FB;background:rgba(11,16,24,.9);border:1px solid rgba(247,249,251,.22);border-left-width:3px;border-radius:5px;padding:4px 8px;box-shadow:0 3px 10px rgba(0,0,0,.45);transition:opacity .35s ease}',
            '.arov-data .dv{font:700 13px/1.1 "JetBrains Mono",monospace}',
            '.arov-data .dx{display:none;font:600 11px/1.2 "Commissioner",sans-serif;color:rgba(247,249,251,.8)}',
            '.arov-data .dxk{font-weight:800;color:#F3C77E;text-transform:uppercase;letter-spacing:.06em;margin-right:4px}',
            '.arov-data.is-open .dx{display:block}'
        ].join('\n');
        document.head.appendChild(s);
    }

    // ── build the role's fault set from the location's hotspots ─────────────
    // The rings ask THE visibility predicate, ARHotspots.isVisibleTo
    // (js/ar-hotspots.js, loaded before the engine), the one the markers
    // and the tracker's required-observation count use: under a SYMMETRIC
    // condition every role sees the COMPLETE fault set, under an ASYMMETRIC
    // one the roleVisibility jigsaw applies, and the rendered rings equal
    // the markers in both arms by construction. Two inputs are the engine's
    // own and become a condition value here: a caller that passes no
    // condition (legacy/demo) keeps the role-filtered default (AR_ASYM, the
    // scene viewer's default arm), and a non-student role (none, observer,
    // teacher) plays the full tour (a shared value).
    // `seatRoles` (optional): every role the student's seat holds — a team of
    // two or three pairs roles (TeamComposition.seatsFor) — so a paired seat
    // sees the rings of either role.
    function visibleToRole(h, role, condition, seatRoles) {
        var tour = !role || role === 'observer' || role === 'teacher';
        var visibility = tour ? 'TOUR_SHARED'
            : ((typeof condition === 'string' && condition) ? condition : 'AR_ASYM');
        var seat = (Array.isArray(seatRoles) && seatRoles.length) ? seatRoles : role;
        return global.ARHotspots.isVisibleTo(h, seat, visibility);
    }
    function buildFaults(hotspots, role, condition, seatRoles) {
        var list = (hotspots || []).filter(function (h) { return VISUALS[h.id] && visibleToRole(h, role, condition, seatRoles); });
        list = list.map(function (h) {
            var v = VISUALS[h.id];
            return {
                id: h.id, n: 0, anim: v.anim, anchor: v.anchor, status: v.status, root: !!v.root, fan: v.fan || null,
                ringOff: v.ringOff || { x: 0, y: 0 }, readout: v.readout || null, mark: v.mark || null, art: v.art || null,
                label: h.label || { en: h.id, el: h.id },
                diag: h.expectedDiagnosis || { en: '', el: '' },
                prompt: h.observationPrompt || { en: '', el: '' },
                vocab: h.vocabularyLink || '',
                // Inspection-findings data (authored in the scene config): the
                // reading value + the observed/expected contrast, plus the
                // observation-level `judge` (question + the two plausible calls,
                // anomaly first). Bilingual {en,el} or null. Observation-level
                // only — never the diagnosis.
                reading: v.reading || null, observed: v.observed || null, expected: v.expected || null,
                judge: v.judge || null,
                // Finding-builder (ESP language activity): vocab term + gloss + a
                // cloze finding sentence. Bilingual {en,el} or null.
                note: v.note || null
            };
        }).sort(function (a, b) { return VISUALS[a.id].order - VISUALS[b.id].order; });
        list.forEach(function (f, i) { f.n = i + 1; f.t0 = INTRO_END + i * PER_FAULT; f.t1 = f.t0 + PER_FAULT; });
        return list;
    }

    // ── DOM ─────────────────────────────────────────────────────────────────
    function build() {
        var root = el('div', 'arov-root'); S.root = root;
        var logged = S.dom.logged = root.appendChild(el('span'));
        logged.hidden = true;
        logged.id = 'arov-logged';
        logged.textContent = S.lang === 'el' ? 'Καταγράφηκε' : 'Logged';
        S.dom.spot = root.appendChild(el('div', 'arov-spot'));
        S.dom.wash = root.appendChild(el('div', 'arov-wash'));

        var vec = svg('svg', { class: 'arov-vec', viewBox: '0 0 ' + SCENE.width + ' ' + SCENE.height, preserveAspectRatio: 'none' });
        root.appendChild(vec); S.dom.vec = vec;

        // intro brackets + sweep
        var brk = svg('g', { stroke: '#0D5DC1', 'stroke-width': '4', fill: 'none', 'stroke-linecap': 'round', opacity: '0' });
        var P = { x: 24, y: 16, w: SCENE.width - 48, h: SCENE.height - 32 };
        S.dom.corners = [[P.x, P.y, 1, 1], [P.x + P.w, P.y, -1, 1], [P.x, P.y + P.h, 1, -1], [P.x + P.w, P.y + P.h, -1, -1]]
            .map(function (c) { var p = svg('path'); brk.appendChild(p); return { path: p, c: c }; });
        vec.appendChild(brk); S.dom.brk = brk;
        S.dom.sweep = vec.appendChild(svg('line', { x1: 0, x2: SCENE.width, y1: 0, y2: 0, stroke: '#0D5DC1', 'stroke-width': '3', opacity: '0' }));

        // connectors + arrow marker (only if root cause is in the current role's set)
        var defs = svg('defs');
        var mk = svg('marker', { id: 'arov-head', markerWidth: '9', markerHeight: '9', refX: '6', refY: '3', orient: 'auto' });
        mk.appendChild(svg('path', { d: 'M0 0L6 3L0 6Z', fill: '#0D5DC1' })); defs.appendChild(mk); vec.appendChild(defs);
        if (S.hasRoot && VISUALS.worn_door_gasket && VISUALS.temp_display_warning) {  // gasket→coils→temp connectors (Walk-in Cooler only)
            var gk = VISUALS.worn_door_gasket.anchor, tg = VISUALS.temp_display_warning.anchor;
            var con = svg('g', { opacity: '0' });
            con.appendChild(svg('path', { d: 'M' + gk.x + ' ' + gk.y + ' Q' + ((gk.x + COILS.x) / 2) + ' ' + (gk.y - 120) + ' ' + COILS.x + ' ' + (COILS.y + 24), fill: 'none', stroke: '#0D5DC1', 'stroke-width': '3', 'stroke-dasharray': '7 7', 'marker-end': 'url(#arov-head)' }));
            con.appendChild(svg('path', { d: 'M' + COILS.x + ' ' + COILS.y + ' Q' + ((COILS.x + tg.x) / 2) + ' ' + (COILS.y - 60) + ' ' + tg.x + ' ' + (tg.y + 24), fill: 'none', stroke: '#0D5DC1', 'stroke-width': '3', 'stroke-dasharray': '7 7', 'marker-end': 'url(#arov-head)' }));
            vec.appendChild(con); S.dom.connectors = con;
        }


        // per-fault visuals + numbered hotspot + (single, shared) callout
        S.faults.forEach(function (f) { buildFaultVisual(f, vec, root); });

        var co = el('div', 'arov-callout');
        co.innerHTML = '<button class="cox" aria-label="Close">×</button><div class="hd"><span class="n"></span><span class="rc"></span><span class="vc"></span></div><div class="p1"></div><div class="sec"><div class="p2"></div></div>';
        // Localized close label — was hardcoded English in Greek sessions.
        co.querySelector('.cox').setAttribute('aria-label', S.lang === 'el' ? 'Κλείσιμο' : 'Close');
        // Explicit dismiss for the info card. The card is otherwise
        // pointer-events:none (so it never blocks a tap on the art beneath it);
        // only the × button is interactive. Re-tapping the same hotspot or tapping
        // empty space also closes it (onHotspotTap / onBackgroundTap) — the × is
        // the discoverable affordance for it. Drop the pin AND suppress the
        // auto-tour card until the next hotspot tap, so it stays closed.
        co.querySelector('.cox').addEventListener('click', function (e) {
            e.stopPropagation();
            S.calloutDismissed = true;
            if (S.pinned) unpin(); else render(S.pinned ? midOf(byId(S.pinned)) : S.t);
        });
        // Append the readable info card to <body>, NOT to root (which lives
        // inside the zoom/pan-transformed wrapper). A transformed ancestor would
        // capture even position:fixed, so the card must sit outside it to stay
        // viewport-stable while the student zooms/pans. Removed in deactivate().
        document.body.appendChild(co); S.dom.callout = co;

        var guide = el('div', 'arov-guide');
        guide.innerHTML = '<div class="face"><span class="micon micon-graduation-cap" aria-hidden="true"></span></div><div class="bub"><button class="x" aria-label="Hide guide">×</button><div class="g1"></div></div>';
        // Localized dismiss label — was hardcoded English in Greek sessions.
        guide.querySelector('.x').setAttribute('aria-label', S.lang === 'el' ? 'Απόκρυψη οδηγού' : 'Hide guide');
        guide.querySelector('.x').addEventListener('click', function (e) { e.stopPropagation(); S.guideRemoved = true; guide.style.display = 'none'; });
        root.appendChild(guide); S.dom.guide = guide;

        var cta = el('div', 'arov-cta');
        if (S.suppressCallout) cta.style.display = 'none';   // The viewer reserves no space for this button.
        cta.innerHTML = '<button></button>';
        // Populate now (like the collab nudge below) so the button has its real box at
        // fit()-time, when deconflictTags() measures it to lift mark chips off it (mobile).
        cta.querySelector('button').textContent = S.lang === 'el' ? 'Ξεκίνα την αναφορά ελέγχου' : 'Begin inspection report';
        cta.querySelector('button').addEventListener('click', function (e) { e.stopPropagation(); onReport(); });
        root.appendChild(cta); S.dom.cta = cta;

        // Not in a host with its own inspection surface (suppressCallout, the
        // AR view): there the panel under the scene says it with its
        // all-done line, and nothing sits over the scene. The camera demo keeps it on the picture.
        if (!S.hasRoot && !S.suppressCallout) {
            var cb = el('div', 'arov-collab');
            cb.innerHTML = '<div class="c1"></div>';
            // Populate now so the nudge has its real (wrapped) box at fit()-time, when
            // deconflictRings() measures it to keep numbered rings clear of it (mobile).
            cb.querySelector('.c1').textContent = tr(COLLAB);
            root.appendChild(cb); S.dom.collab = cb;
        }

        return root;
    }

    // One node of a clue's `art`: [tag, attributes, [children]].
    function artNode(a) {
        var n = svg(a[0], a[1]);
        (a[2] || []).forEach(function (c) { n.appendChild(artNode(c)); });
        return n;
    }
    function buildFaultVisual(f, vec, root) {
        var a = f.anchor;
        f.dom = {};
        // What the neutral picture leaves out and the clue's own words name (foam
        // on a joint, a gap left open): drawn on the item itself, under its marks,
        // while the clue is open. In scene units, as on the printed picture.
        if (f.art) {
            f.dom.art = svg('g', { 'class': 'arov-art', opacity: '0' });
            f.art.forEach(function (n) { f.dom.art.appendChild(artNode(n)); });
            vec.appendChild(f.dom.art);
        }
        if (f.anim === 'gauge') {
            // readout is parameterised so the same gauge serves any out-of-range instrument
            // (temperature, pressure, …); defaults reproduce the Walk-in Cooler thermometer.
            var rd = f.readout || { from: 4, to: 6, unit: '°C', decimals: 1 };
            var dec = rd.decimals != null ? rd.decimals : 1;
            var at = VISUALS[f.id].dataAt || a;
            var g = el('div', 'arov-gauge'); g.style.left = px(at.x); g.style.top = py(at.y);
            var gv = el('div', 'v'); gv.textContent = rd.from.toFixed(dec) + (rd.unit || '');
            // Chip accepts a bilingual {en,el} object — the sibling
            // readouts localise but the TARGET chip rendered English in Greek
            // sessions; the stored source lets setLang refresh it in place.
            // Inline lookup, not tr(): the module-level tr() is shadowed in
            // buildFaultVisual() by the thermal-radius `var tr` (see the
            // aria-label site below, same workaround).
            var chipSrc = rd.chip || { en: 'TARGET<br>2–4°C', el: 'ΣΤΟΧΟΣ<br>2–4°C' };
            var chip = el('div', 'chip');
            chip.innerHTML = (typeof chipSrc === 'object')
                ? ((S.lang === 'el' ? (chipSrc.el || chipSrc.en) : (chipSrc.en || chipSrc.el)) || '')
                : chipSrc;
            chip._i18n = chipSrc;
            g.appendChild(gv); g.appendChild(chip); root.appendChild(g); f.dom.gauge = g; f.dom.val = gv;
        } else if (f.anim === 'ice') {
            f.dom.crystals = [];
            for (var i = 0; i < 9; i++) {
                var sx = 280 + i * 24, sy = 238 + (i % 2) * 6;
                var cg = svg('g', { transform: 'translate(' + sx + ' ' + sy + ')', opacity: '0' });
                var cr = svg('g', { stroke: '#DCEEF6', 'stroke-width': '1.6', 'stroke-linecap': 'round', fill: 'none', filter: 'drop-shadow(0 0 3px rgba(170,210,235,.95))' });
                cr.appendChild(svg('path', { d: 'M0 -15V15M-13 -8L13 8M13 -8L-13 8' }));
                cg.appendChild(cr); vec.appendChild(cg); f.dom.crystals.push({ g: cg, delay: i * 0.12 });
            }
            var haze = el('div', 'arov-haze'); haze.style.left = px(360); haze.style.top = py(232); haze.style.width = '20%'; haze.style.height = '12%';
            root.appendChild(haze); f.dom.haze = haze;
            if (f.fan) {
                var fanG = svg('g', { transform: 'translate(' + f.fan.x + ' ' + f.fan.y + ')', opacity: '0' });
                fanG.appendChild(svg('circle', { cx: 0, cy: 0, r: 33, fill: 'rgba(11,16,24,.45)', stroke: 'rgba(111,208,222,.5)', 'stroke-width': '2' }));
                var rotor = svg('g', { class: 'arov-rotor' });
                for (var bi = 0; bi < 5; bi++) {            // 5 angled blades read as a fan, not a wedge
                    rotor.appendChild(svg('path', { d: 'M0 -5 C 9 -10 13 -23 6 -30 C 1 -24 -3 -13 0 -5 Z', fill: 'rgba(111,208,222,.5)', stroke: '#6FD0DE', 'stroke-width': '1.4', transform: 'rotate(' + (bi * 72) + ')' }));
                }
                fanG.appendChild(rotor);
                fanG.appendChild(svg('circle', { cx: 0, cy: 0, r: 5, fill: '#6FD0DE' }));
                vec.appendChild(fanG); f.dom.fan = fanG;
                var rpm = el('div', 'arov-tag'); rpm.style.left = px(f.fan.x); rpm.style.top = py(f.fan.y + 50); rpm.style.background = '#6FD0DE';
                root.appendChild(rpm); f.dom.rpm = rpm;
            }
        } else if (f.anim === 'timer') {
            // right-anchored to the panel's right edge (never spills past the scene border)
            // and dropped below the hotspot so it clears the temperature gauge on small/letterboxed scales
            var tg2 = el('div', 'arov-tag'); tg2.style.left = px(1062); tg2.style.top = py(a.y + 54); tg2.style.background = '#9FC3EE'; tg2.style.transform = 'translate(-100%,-50%)';
            root.appendChild(tg2); f.dom.timer = tg2;
        } else if (f.anim === 'infil') {
            // warm-air shimmer + inflow arrows at the door threshold
            var sh = svg('g'); vec.appendChild(sh); f.dom.shimmer = [];
            for (var k = 0; k < 3; k++) {
                var w0 = svg('g', { transform: 'translate(' + (a.x - 28 + k * 28) + ' ' + (a.y - 10) + ')', opacity: '0' });
                w0.appendChild(svg('path', { class: 'arov-shimmer', d: 'M0 0 C-6 8 6 14 0 22 C-4 27 4 30 0 34', fill: 'none', stroke: '#9FC3EE', 'stroke-width': '2.4', 'stroke-linecap': 'round', filter: 'drop-shadow(0 0 4px rgba(13,93,193,.8))', style: 'animation-delay:' + (k * 0.25) + 's' }));
                sh.appendChild(w0); f.dom.shimmer.push(w0);
            }
            f.dom.puddle = vec.appendChild(svg('ellipse', { cx: a.x, cy: a.y + 22, rx: 60, ry: 12, fill: 'rgba(106,138,162,.5)', opacity: '0' }));
        } else if (f.anim === 'gasket') {
            var sg = svg('g'); vec.appendChild(sg); f.dom.shimmer = [];
            for (var m = 0; m < 3; m++) {
                var w1 = svg('g', { transform: 'translate(' + (a.x - 28 + m * 28) + ' ' + (a.y - 12) + ')', opacity: '0' });
                w1.appendChild(svg('path', { class: 'arov-shimmer', d: 'M0 0 C-6 8 6 14 0 22 C-4 27 4 30 0 34', fill: 'none', stroke: '#9FC3EE', 'stroke-width': '2.4', 'stroke-linecap': 'round', filter: 'drop-shadow(0 0 4px rgba(13,93,193,.8))', style: 'animation-delay:' + (m * 0.25) + 's' }));
                sg.appendChild(w1); f.dom.shimmer.push(w1);
            }
        } else if (f.anim === 'mark') {
            // AR scan-reticle: corner brackets that lock onto the target, a sweeping scan line,
            // and a soft glow — a genuine "the system is analysing the target" augmentation, not a static
            // highlight ring. Optional short in-world readout tag. `r` is the target half-size;
            // `w`/`h` are optional per-axis half-extents for rectangular targets (placards,
            // panels, signs are rarely square — a square reticle on a 200×160 placard floats
            // 16px off its top and bottom edges). Both default to `r`.
            var mcol = STATUS[f.status] || STATUS.info, mr = (f.mark && f.mark.r) || 44;
            var mw = (f.mark && f.mark.w != null) ? f.mark.w : mr;
            var mh = (f.mark && f.mark.h != null) ? f.mark.h : mr;
            f.markR = mr; f.markW = mw; f.markH = mh;
            var mg = svg('g', { opacity: '0' }); f.dom.mark = mg;
            // Tilted target art (a pinned card drawn at an angle) gets a tilted
            // reticle: rotate the whole reticle group about the anchor so the
            // brackets/scan/glow follow the card's lean instead of sitting as an
            // axis-aligned box across a slanted card. The readout chip is a
            // separate HTML node and stays horizontal (legibility). Per-frame
            // render only touches opacity (mg) + child transforms, so the group's
            // base transform is never overwritten.
            f.markRot = (f.mark && f.mark.rotate) || 0;
            if (f.markRot) mg.setAttribute('transform', 'rotate(' + f.markRot + ' ' + a.x + ' ' + a.y + ')');
            // soft glow behind the target — capped: at placard scale it reads as a halo, but
            // scaled 1:1 onto a big reticle (whole machine / large panel) it becomes an opaque
            // colour stain over the art, so large targets get a dimmer, bounded glow.
            var glowK = clamp(70 * 70 / (mw * mh), 0.32, 1);
            mg.appendChild(svg('ellipse', { cx: a.x, cy: a.y, rx: mw * 0.95, ry: mh * 0.95, fill: mcol.line, opacity: (0.22 * glowK).toFixed(3), style: 'filter:blur(10px)' }));
            // four animated corner brackets (group, scaled in render to "lock on")
            var brG = svg('g'); f.dom.markBr = brG;
            var L = Math.min(mw, mh) * 0.42;  // bracket arm length
            [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) {
                var cx = a.x + c[0] * mw, cy = a.y + c[1] * mh;
                brG.appendChild(svg('path', {
                    d: 'M' + (cx - c[0] * L) + ' ' + cy + ' L' + cx + ' ' + cy + ' L' + cx + ' ' + (cy - c[1] * L),
                    fill: 'none', stroke: mcol.fg, 'stroke-width': '3', 'stroke-linecap': 'round'
                }));
            });
            mg.appendChild(brG);
            // sweeping scan line (translated vertically each frame)
            f.dom.markScan = svg('line', { x1: a.x - mw, x2: a.x + mw, y1: a.y, y2: a.y, stroke: mcol.fg, 'stroke-width': '2', opacity: '0.7' });
            mg.appendChild(f.dom.markScan);
            vec.appendChild(mg);
            if (f.mark && f.mark.text) {
                var mt = el('div', 'arov-tag'); mt.textContent = markText(f); mt._i18n = f.mark.text; mt.style.background = mcol.fg;
                mt.style.left = px(a.x + (f.mark.dx || 0)); mt.style.top = py(a.y + (f.mark.dy != null ? f.mark.dy : -(mh + 18)));
                mt.style.transform = 'translate(-50%,-50%)';
                root.appendChild(mt); f.dom.markTag = mt;
            }
        } else if (f.anim === 'thermal') {
            // Thermal-camera heat map: concentric hot-to-cool bands centred on the source, breathing
            // to read as a live infrared scan, with a temperature readout tag. `r` = outer radius.
            var tr = (f.mark && f.mark.r) || 90, tx = a.x, ty = a.y;
            var tgid = 'arov-th-' + (f.n || Math.round(a.x));
            var defs = svg('defs');
            var rg = svg('radialGradient', { id: tgid, cx: '0.5', cy: '0.5', r: '0.5' });
            rg.appendChild(svg('stop', { offset: '0', 'stop-color': '#FFF1B8' }));
            rg.appendChild(svg('stop', { offset: '0.35', 'stop-color': '#F2933B' }));
            rg.appendChild(svg('stop', { offset: '0.7', 'stop-color': '#B3261E' }));
            rg.appendChild(svg('stop', { offset: '1', 'stop-color': '#11657D', 'stop-opacity': '0' }));
            defs.appendChild(rg);
            var tgrp = svg('g', { opacity: '0' }); tgrp.appendChild(defs); f.dom.thermal = tgrp;
            f.dom.thermalBlob = svg('circle', { cx: tx, cy: ty, r: tr, fill: 'url(#' + tgid + ')', style: 'mix-blend-mode:screen' });
            tgrp.appendChild(f.dom.thermalBlob);
            tgrp.appendChild(svg('circle', { cx: tx, cy: ty, r: tr, fill: 'none', stroke: '#F2933B', 'stroke-width': '1.5', 'stroke-dasharray': '6 5', opacity: '0.7' }));
            vec.appendChild(tgrp);
            if (f.mark && f.mark.text) {
                var tt = el('div', 'arov-tag'); tt.textContent = markText(f); tt._i18n = f.mark.text; tt.style.background = '#F2933B';
                tt.style.left = px(tx + (f.mark.dx || 0)); tt.style.top = py(ty + (f.mark.dy != null ? f.mark.dy : -(tr + 18)));
                tt.style.transform = 'translate(-50%,-50%)';
                root.appendChild(tt); f.dom.thermalTag = tt;
            }
        } else if (f.anim === 'electrical') {
            // Electrical fault: bracketed box + flickering lightning-bolt arcs (burnt contactor,
            // arcing terminal, shorted wiring).
            // Rectangular extents via mark.w/mark.h (same contract as the mark
            // reticle) so the box can hug a non-square component; mark.r stays
            // the square fallback. Bolt radius follows the smaller half-extent.
            var ec = STATUS[f.status] || STATUS.danger, err = (f.mark && f.mark.r) || 40;
            var eW = (f.mark && f.mark.w != null) ? f.mark.w : err;
            var eH = (f.mark && f.mark.h != null) ? f.mark.h : err;
            var eg = svg('g', { opacity: '0' }); f.dom.elec = eg; f.markR = Math.min(eW, eH);
            // Match the box to tilted panel art (see the mark primitive's rotate note).
            f.markRot = (f.mark && f.mark.rotate) || 0;
            if (f.markRot) eg.setAttribute('transform', 'rotate(' + f.markRot + ' ' + a.x + ' ' + a.y + ')');
            eg.appendChild(svg('rect', { x: a.x - eW, y: a.y - eH, width: 2 * eW, height: 2 * eH, rx: 4, fill: ec.line, 'fill-opacity': '0.14', stroke: ec.fg, 'stroke-width': '2', 'stroke-dasharray': '5 4' }));
            f.dom.bolts = [];
            for (var ei = 0; ei < 3; ei++) {
                var bolt = svg('path', { d: zigzag(a.x, a.y, f.markR * 0.85, ei), fill: 'none', stroke: '#FFE7A8', 'stroke-width': '2.4', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', filter: 'drop-shadow(0 0 4px rgba(255,210,90,.95))', opacity: '0' });
                eg.appendChild(bolt); f.dom.bolts.push({ el: bolt, seed: ei });
            }
            vec.appendChild(eg);
            if (f.mark && f.mark.text) {
                var et2 = el('div', 'arov-tag'); et2.textContent = markText(f); et2._i18n = f.mark.text; et2.style.background = ec.fg;
                et2.style.left = px(a.x + (f.mark.dx || 0)); et2.style.top = py(a.y + (f.mark.dy != null ? f.mark.dy : -(eH + 18)));
                et2.style.transform = 'translate(-50%,-50%)'; root.appendChild(et2); f.dom.elecTag = et2;
            }
        } else if (f.anim === 'leak') {
            // Fluid leak / low level: a drip that forms and falls on a loop into a growing pool
            // (oil/refrigerant/water leak, low sight-glass). mark.fall = drop distance, dir 1=down.
            // mark.color = what drips, where it is not the alert's colour (leak spray's foam);
            // mark.pool false = it falls away, onto nothing that the picture shows.
            var lc = STATUS[f.status] || STATUS.info, ldir = (f.mark && f.mark.dir) || 1, lfall = (f.mark && f.mark.fall) || 46;
            var lg = svg('g', { opacity: '0' }); f.dom.leak = lg; f.dom.leakFall = lfall; f.dom.leakDir = ldir;
            f.dom.leakPool = svg('ellipse', { cx: a.x, cy: a.y + lfall * ldir, rx: 8, ry: 4, fill: lc.line, opacity: (f.mark && f.mark.pool === false) ? '0' : '0.55' });
            lg.appendChild(f.dom.leakPool);
            f.dom.leakDrip = svg('circle', { cx: a.x, cy: a.y, r: 5, fill: (f.mark && f.mark.color) || lc.fg, filter: 'drop-shadow(0 0 3px rgba(111,208,222,.8))' });
            lg.appendChild(f.dom.leakDrip);
            vec.appendChild(lg);
            if (f.mark && f.mark.text) {
                var lt2 = el('div', 'arov-tag'); lt2.textContent = markText(f); lt2._i18n = f.mark.text; lt2.style.background = lc.fg;
                lt2.style.left = px(a.x + (f.mark.dx || 0)); lt2.style.top = py(a.y + (f.mark.dy != null ? f.mark.dy : -52));
                lt2.style.transform = 'translate(-50%,-50%)'; root.appendChild(lt2); f.dom.leakTag = lt2;
            }
        } else if (f.anim === 'vibration') {
            // Mechanical strain: concentric arcs radiating outward in repeating pulses (laboured
            // compressor, loose mount, bearing wear).
            var vc = STATUS[f.status] || STATUS.danger, vrr = (f.mark && f.mark.r) || 50;
            var vg = svg('g', { opacity: '0' }); f.dom.vib = vg; f.dom.vibR = vrr; f.dom.vibRings = [];
            for (var vi = 0; vi < 3; vi++) {
                var vr = svg('circle', { cx: a.x, cy: a.y, r: 10, fill: 'none', stroke: vc.fg, 'stroke-width': '2.5', opacity: '0' });
                vg.appendChild(vr); f.dom.vibRings.push({ el: vr, phase: vi / 3 });
            }
            vg.appendChild(svg('circle', { cx: a.x, cy: a.y, r: 6, fill: vc.fg }));
            vec.appendChild(vg);
            if (f.mark && f.mark.text) {
                var vt = el('div', 'arov-tag'); vt.textContent = markText(f); vt._i18n = f.mark.text; vt.style.background = vc.fg;
                vt.style.left = px(a.x + (f.mark.dx || 0)); vt.style.top = py(a.y + (f.mark.dy != null ? f.mark.dy : -(vrr + 22)));
                vt.style.transform = 'translate(-50%,-50%)'; root.appendChild(vt); f.dom.vibTag = vt;
            }
        } else if (f.anim === 'airflow') {
            // Airflow obstruction: parallel streamlines flow toward the anchor and break into
            // turbulent scatter where they strike the obstruction (blocked cold-aisle / duct / vent).
            // Reusable across HVAC scenes. mark: { r, text?, dir? }  dir ∈ up|down|left|right.
            var afc = STATUS[f.status] || STATUS.info, afr = (f.mark && f.mark.r) || 90;
            var adir = (f.mark && f.mark.dir) || 'up';
            var uvm = ({ up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] })[adir] || [0, -1];
            var pvm = [-uvm[1], uvm[0]];                 // perpendicular (across the flow)
            f.markR = afr; f.dom.airLines = []; f.dom.airScatter = [];
            var ag = svg('g', { opacity: '0' }); f.dom.air = ag;
            var nL = 5, gp = afr * 0.42;
            for (var aL = 0; aL < nL; aL++) {
                var ofA = (aL - (nL - 1) / 2) * gp;
                var bx = a.x + pvm[0] * ofA, by = a.y + pvm[1] * ofA;                  // lane at the obstruction
                var sxA = bx - uvm[0] * afr * 1.7, syA = by - uvm[1] * afr * 1.7;      // upstream start
                var ln = svg('line', {
                    x1: sxA, y1: syA, x2: bx, y2: by, stroke: afc.fg, 'stroke-width': '3',
                    'stroke-linecap': 'round', 'stroke-dasharray': '11 13',
                    filter: 'drop-shadow(0 0 3px rgba(13,93,193,.5))'
                });
                ag.appendChild(ln); f.dom.airLines.push({ el: ln, phase: aL * 0.2 });
                ag.appendChild(svg('path', { d: flowArrow(bx, by, uvm[0], uvm[1], afr * 0.18), fill: afc.fg, opacity: '0.95' }));
            }
            for (var aS = 0; aS < 4; aS++) {            // turbulence curls fanning ± perpendicular
                var sgnA = aS % 2 ? 1 : -1, sp = (Math.floor(aS / 2) + 1) * afr * 0.42;
                var exT = a.x + pvm[0] * sp * sgnA + uvm[0] * afr * 0.28, eyT = a.y + pvm[1] * sp * sgnA + uvm[1] * afr * 0.28;
                var cxT = a.x + pvm[0] * sp * sgnA * 0.5, cyT = a.y + pvm[1] * sp * sgnA * 0.5;
                var arc = svg('path', {
                    d: 'M' + a.x + ' ' + a.y + ' Q' + cxT.toFixed(1) + ' ' + cyT.toFixed(1) + ' ' + exT.toFixed(1) + ' ' + eyT.toFixed(1),
                    fill: 'none', stroke: afc.fg, 'stroke-width': '2.4', 'stroke-linecap': 'round',
                    opacity: '0', filter: 'drop-shadow(0 0 3px rgba(13,93,193,.5))'
                });
                ag.appendChild(arc); f.dom.airScatter.push({ el: arc, phase: aS * 0.22 });
            }
            vec.appendChild(ag);
            if (f.mark && f.mark.text) {
                var atg = el('div', 'arov-tag'); atg.textContent = markText(f); atg._i18n = f.mark.text; atg.style.background = afc.fg;
                var adfx = a.x - uvm[0] * (afr * 1.7 + 26), adfy = a.y - uvm[1] * (afr * 1.7 + 26);
                atg.style.left = px(f.mark.dx != null ? a.x + f.mark.dx : adfx);
                atg.style.top = py(f.mark.dy != null ? a.y + f.mark.dy : adfy);
                atg.style.transform = 'translate(-50%,-50%)'; root.appendChild(atg); f.dom.airTag = atg;
            }
        }
        // numbered hotspot — offset so the ring sits BESIDE its machine, not over it
        // (① below the thermometer, ② above the evaporator, ③ below the defrost panel)
        var off = f.ringOff || { x: 0, y: 0 };
        // ringX0/ringY0 = the AUTHORED position; ringX/ringY = the EFFECTIVE position after
        // fit()-time deconfliction (they differ only when a ring would sit under the collab
        // nudge on a narrow viewport). Recomputed from the authored pair on every fit().
        f.ringX0 = a.x + off.x; f.ringY0 = a.y + off.y;
        f.ringX = f.ringX0; f.ringY = f.ringY0;
        var b = el('button', 'arov-hotspot'); b.style.left = px(f.ringX); b.style.top = py(f.ringY);
        // Its name is its number (ringName), never its label: the label is
        // the answer the student is there to find.
        b.setAttribute('aria-label', ringName(f)); b.style.display = 'none';
        var ring = el('div', 'ring'), dot = el('div', 'dot'); dot.textContent = String(f.n);
        var ck = el('div', 'check'); ck.textContent = '✓';
        b.appendChild(ring); b.appendChild(dot); b.appendChild(ck);
        b.addEventListener('click', function (e) { e.stopPropagation(); onHotspotTap(f); });
        root.appendChild(b); f.dom.hotspot = b;
    }

    // ── render at time t ────────────────────────────────────────────────────
    function render(t) {
        var reduced = S.reduced, reportStart = S.duration - REPORT;
        var active = S.pinned ? byId(S.pinned) : null;
        if (!active) for (var i = 0; i < S.faults.length; i++) { var f = S.faults[i]; if (t >= f.t0 && t < f.t1) { active = f; break; } }

        // intro — the "scan-in" reticle (corner brackets + sweep + wash). It
        // should play ONCE on entry, not re-instantiate on every tour loop
        // (the lead's "scanner box-corner thingy re-instantiates" report).
        // After the first full cycle S.introDone
        // latches and we freeze the intro's input time PAST all its fade-outs
        // (brackets end ~6.2s, wash ~7.2s — so INTRO_END alone is not enough),
        // keeping the intro elements fully off while the looping tour + numbered
        // pins (driven by the real, still-wrapping S.t) carry on unchanged.
        var introT = S.introDone ? (INTRO_END + 4) : t;
        var snap = reduced ? 0 : (1 - outBack(clamp((introT - 2.3) / 0.6, 0, 1))) * 26;
        S.dom.brk.setAttribute('opacity', reduced ? 0 : clamp((introT - 0.4) / 0.5, 0, 1) * (1 - clamp((introT - 5.4) / 0.8, 0, 1)));
        S.dom.corners.forEach(function (o) {
            var x = o.c[0] - o.c[2] * snap, y = o.c[1] - o.c[3] * snap, sx = o.c[2], sy = o.c[3];
            o.path.setAttribute('d', 'M' + x + ' ' + (y + sy * 34) + ' L' + x + ' ' + y + ' L' + (x + sx * 34) + ' ' + y);
        });
        var showSweep = !reduced && introT > 0.2 && introT < 3.6;
        S.dom.sweep.setAttribute('opacity', showSweep ? 0.8 : 0);
        if (showSweep) { var sp = clamp((introT - 0.2) / 3.0, 0, 1) * SCENE.height; S.dom.sweep.setAttribute('y1', sp); S.dom.sweep.setAttribute('y2', sp); }
        S.dom.wash.style.opacity = reduced ? 0 : outCubic(clamp((introT - 4.6) / 1.4, 0, 1)) * (1 - clamp((introT - 6.2) / 1.0, 0, 1));

        // spotlight
        if (active && !reduced) {
            var a = active.anchor;
            S.dom.spot.style.background = 'radial-gradient(circle at ' + (a.x / SCENE.width * 100) + '% ' + (a.y / SCENE.height * 100) + '%, rgba(8,12,20,0) 0%, rgba(8,12,20,0) 34%, rgba(8,12,20,' + DIR.spotlightDepth + ') 100%)';
            S.dom.spot.style.opacity = clamp((t - INTRO_END) / 1.0, 0, 1);
        } else { S.dom.spot.style.opacity = 0; }

        // per-fault visuals. The camera view's live card: once the card is
        // found and the scan-in has played, every clue's augmentation plays
        // on the card together, each on its own clock (liveTime), until a
        // clue is opened; the focused reveal below then shows that one.
        var live = liveCard();
        S.liveRender = live;
        S.faults.forEach(function (f) { renderFault(f, live ? liveTime(f) : t, reduced); });
        S.liveRender = false;
        if (S.lively) S.lively.scene();                  // the card's own moving parts (its fan)
        // Camera view: the readings on the card. All of them on the live
        // card, the open clue's alone (with its expected value) while one is open.
        if (S.cam) S.faults.forEach(function (f) {
            var d = f.dom.data;
            if (!d) return;
            d.style.opacity = (S.pinned ? S.pinned === f.id : live) ? 1 : 0;
            d.classList.toggle('is-open', S.pinned === f.id);
        });

        // connectors (root cause), revealed shortly after the gasket beat opens.
        // They are part of the root fault's augmentation, so while some OTHER
        // fault is pinned they hide with it.
        if (S.dom.connectors) {
            var gk = byId('worn_door_gasket'); var lg = t - gk.t0;
            // Focused reveal: the connectors are the gasket's augmentation, so they
            // are visible only during the gasket's own beat or while it is pinned.
            var connOn = S.pinned === 'worn_door_gasket' ||
                (!S.pinned && t >= gk.t0 && t < gk.t1 + 0.5);
            S.dom.connectors.setAttribute('opacity', connOn ? (reduced ? 0.85 : appearK(lg - 1.6, 1.0) * 0.85) : 0);
        }

        // hotspots: all of the role's rings appear together once the intro completes (quick stagger)
        // and stay tappable thereafter — so marking one never hides the others. Pinning a fault
        // freezes the timeline at its mid-point, which is always past the reveal, so every ring stays.
        // Camera view: the first open ring carries the beacon until the first ring tap.
        var beacon = (S.cam && (S.settled || reduced) && !S.pinned && !S.tapped)
            ? (S.faults.filter(function (f) { return !S.logged[f.id]; })[0] || null) : null;
        S.faults.forEach(function (f, i) {
            var b = f.dom.hotspot, rv = INTRO_END + i * 0.18, show = reduced || t >= rv - 0.05;
            if (!show) { b.style.display = 'none'; return; }
            b.style.display = '';
            var e = reduced ? 1 : outBack(clamp((t - rv) / 0.45, 0, 1));
            b.style.transform = 'translate(-50%,-50%) scale(' + Math.max(0, e) + ')';
            b.classList.toggle('is-active', !!active && active.id === f.id);
            b.classList.toggle('is-pinned', S.pinned === f.id);
            var logged = !!S.logged[f.id];
            if (logged !== b.classList.contains('is-logged')) {
                b.classList.toggle('is-logged', logged);
                if (logged) b.setAttribute('aria-describedby', 'arov-logged');
                else b.removeAttribute('aria-describedby');
            }
            b.classList.toggle('is-beacon', beacon === f);
        });

        // Settled state drives the gentle ring pulse (CSS) — off while a clue is
        // pinned so focus stays on the inspected augmentation.
        if (S.root) S.root.classList.toggle('arov-settled', !!(S.settled && !S.pinned));

        renderCallout(active, t, reduced);
        renderGuide(t, reduced, active, reportStart);

        // CTA + collaboration nudge are held back until the student has observed
        // EVERY clue (all rings logged). The settled scene stays clean — just the
        // pulsing rings — until then, when the "begin report" affordance and the
        // team nudge fade in (CSS transition). Hidden while a clue is pinned so
        // they never sit over the inspected augmentation. (Was: shown at the
        // timeline's report beat; the scene now settles right after the intro, so
        // observation completion — not elapsed time — is the right trigger.)
        // The report CTA normally hides while a fault is pinned (the diagnosis
        // card owns the bottom margin then). In loupe mode (suppressCallout)
        // there IS no card and pinning is invisible, so a pinned-but-complete
        // state would wrongly swallow the CTA — drop the pin requirement when
        // the callout is suppressed so completion alone surfaces it.
        var complete = t >= INTRO_END && allObserved() && (!S.pinned || S.suppressCallout);
        // When the host owns its own inspection surface (suppressCallout — the
        // scene-viewer findings band), that band also owns the "Begin inspection
        // report" CTA, so suppress the on-scene one (two identical buttons would
        // be clutter). The collaboration nudge still shows (it isn't duplicated).
        var endShow = complete && !S.suppressCallout;
        if (endShow) {
            S.dom.cta.style.opacity = 1;
            S.dom.cta.style.transform = 'translate(-50%,0) scale(1)';
            S.dom.cta.classList.add('is-on');
            // §8 single-language (research integrity): the CTA shows ONLY the active
            // language — never both at once (a bilingual edge would be a confound).
            S.dom.cta.querySelector('button').textContent = S.lang === 'el' ? 'Ξεκίνα την αναφορά ελέγχου' : 'Begin inspection report';
        } else { S.dom.cta.style.opacity = 0; S.dom.cta.classList.remove('is-on'); }

        // collaboration nudge (top margin) for roles without the root cause
        if (S.dom.collab) {
            S.dom.collab.style.opacity = complete ? 1 : 0;
            if (complete) { S.dom.collab.querySelector('.c1').textContent = tr(COLLAB); }
        }

        if (!reduced) S.faults.forEach(function (f) {
            if (!S.revealed[f.id] && t >= f.t0) { S.revealed[f.id] = true; logEvent('ar_overlay_fault_revealed', { faultId: f.id, order: f.n }); }
        });
    }

    function renderFault(f, t, reduced) {
        // While a fault is pinned (tapped ring), the timeline sits frozen at
        // that fault's mid-beat — a time PAST every earlier fault's window.
        // Inspecting one observation must show that one alone: every OTHER
        // fault renders at a pre-reveal time, the same code path that keeps
        // late faults invisible during the intro. `reduced` is cleared for
        // those faults so the static reduced-motion state cannot force them
        // visible.
        if (S.pinned && S.pinned !== f.id) { t = f.t0 - 1; reduced = false; }
        // Focused reveal (cognitive-load guard): a fault's augmentation is on
        // screen only during ITS OWN beat — or while its ring is pinned — never
        // accumulated. The old cumulative reveal stacked every reticle, chip and
        // heat-map by the end of the tour (and at the report beat), burying the
        // scene under all augmentations at once. The numbered rings remain as
        // the persistent map; tapping one re-opens just that augmentation.
        // LINGER carries the outgoing fault through the next beat's entrance.
        var LINGER = 0.5;
        if (S.pinned !== f.id && (t < f.t0 - 0.2 || t >= f.t1 + LINGER)) { t = f.t0 - 1; reduced = false; }
        var a = f.anchor, lt = t - f.t0, shown = reduced || t >= f.t0 - 0.2;
        if (S.lively) S.lively.fault(f, shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0);
        if (f.dom.art) f.dom.art.setAttribute('opacity', shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0);
        if (f.anim === 'gauge') {
            if (!shown) { f.dom.gauge.style.opacity = 0; return; }
            var ent = reduced ? 1 : appearK(lt, 0.4), climb = reduced ? 1 : clamp(lt / 1.8, 0, 1);
            var grd = f.readout || { from: 4, to: 6, unit: '°C', decimals: 1 }, gdec = grd.decimals != null ? grd.decimals : 1;
            f.dom.val.textContent = (grd.from + (grd.to - grd.from) * outCubic(climb)).toFixed(gdec) + (grd.unit || '');
            f.dom.gauge.style.opacity = ent;
            f.dom.gauge.style.transform = 'translate(-50%,-50%) scale(' + (0.9 + 0.1 * ent) + ')';
            f.dom.gauge.classList.toggle('is-hot', reduced || climb >= 1);
        } else if (f.anim === 'ice') {
            f.dom.crystals.forEach(function (c) {
                var g = reduced ? 1 : outCubic(clamp((lt - c.delay) / 1.1, 0, 1));
                c.g.setAttribute('opacity', g);
                c.g.setAttribute('transform', c.g.getAttribute('transform').replace(/ scale\([^)]*\)/, '') + ' scale(' + (0.3 + 0.7 * g) + ')');
            });
            f.dom.haze.style.opacity = (reduced ? 1 : appearK(lt, 1.2)) * 0.8 * (DIR.iceIntensity || 0.7);
            if (f.dom.fan) {
                f.dom.fan.setAttribute('opacity', shown ? (reduced ? 1 : appearK(lt, 0.4)) : 0);
                f.dom.rpm.style.opacity = shown ? (reduced ? 1 : appearK(lt, 0.4)) : 0;
                f.dom.rpm.textContent = Math.round(420 * (reduced ? 1 : clamp(lt / 1.2, 0, 1))) + (S.lang === 'el' ? ' RPM · ΧΑΜΗΛΕΣ' : ' RPM · LOW');
            }
        } else if (f.anim === 'timer') {
            var e2 = shown ? (reduced ? 1 : appearK(lt, 0.4)) : 0;
            f.dom.timer.style.opacity = e2;
            // "8/25 min": the last defrost ran only 8 of the required 25 minutes.
            // (Was '8′/25′' — the prime marks read as feet, which confused the lead.)
            f.dom.timer.textContent = S.lang === 'el' ? 'ΑΠΟΨΥΞΗ 8/25 λεπ.' : 'DEFROST 8/25 min';
        } else if (f.anim === 'infil') {
            var e3 = shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0;
            f.dom.shimmer.forEach(function (w) { w.setAttribute('opacity', e3 * (DIR.shimmerIntensity || 0.5) + (reduced ? 0.4 : 0)); });
            f.dom.puddle.setAttribute('opacity', e3 * 0.6);
        } else if (f.anim === 'gasket') {
            var e4 = shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0;
            f.dom.shimmer.forEach(function (w) { w.setAttribute('opacity', e4 * (DIR.shimmerIntensity || 0.5) + (reduced ? 0.4 : 0)); });
        } else if (f.anim === 'mark') {
            var em = shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0;
            f.dom.mark.setAttribute('opacity', em);
            // brackets "lock on": scale from 1.35 → 1.0 over the first ~0.6s, then hold
            var lock = reduced ? 1 : outCubic(clamp(lt / 0.6, 0, 1));
            var sc = 1.35 - 0.35 * lock, mx = a.x, my = a.y;
            f.dom.markBr.setAttribute('transform', 'translate(' + (mx * (1 - sc)) + ' ' + (my * (1 - sc)) + ') scale(' + sc.toFixed(3) + ')');
            // scan line sweeps top→bottom of the target box, repeating. On the
            // camera view's live card it waits for the clue to be opened: a
            // dozen sweeping lines repainted every frame is cost for little.
            if (f.dom.markScan) {
                var still = S.liveRender && S.pinned !== f.id;
                var sweep = (reduced || still) ? 0 : ((Math.sin(t * 1.8) )); // -1..1
                f.dom.markScan.setAttribute('y1', my + sweep * f.markH);
                f.dom.markScan.setAttribute('y2', my + sweep * f.markH);
                f.dom.markScan.setAttribute('opacity', ((reduced || still) ? 0 : 0.6) * em);
            }
            if (f.dom.markTag) f.dom.markTag.style.opacity = em;
        } else if (f.anim === 'thermal') {
            var et = shown ? (reduced ? 1 : appearK(lt, 0.6)) : 0;
            f.dom.thermal.setAttribute('opacity', et * 0.92);
            // breathe the hot core so it reads as a live infrared feed
            var breathe = reduced ? 1 : (1 + 0.06 * Math.sin(t * 2.2));
            if (f.dom.thermalBlob) {
                var baseR = (f.mark && f.mark.r) || 90;
                f.dom.thermalBlob.setAttribute('r', (baseR * breathe).toFixed(1));
            }
            if (f.dom.thermalTag) f.dom.thermalTag.style.opacity = et;
        } else if (f.anim === 'electrical') {
            var ee = shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0;
            f.dom.elec.setAttribute('opacity', ee);
            f.dom.bolts.forEach(function (bo, i) {
                var s = Math.sin(t * 11 + i * 2.1);
                bo.el.setAttribute('opacity', ee * (reduced ? 0.9 : (s > 0.2 ? 1 : 0.08)));
                if (!reduced && s > 0.95) bo.el.setAttribute('d', zigzag(f.anchor.x, f.anchor.y, f.markR * 0.85, bo.seed + Math.floor(t * 4)));
            });
            if (f.dom.elecTag) f.dom.elecTag.style.opacity = ee;
        } else if (f.anim === 'leak') {
            var le = shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0;
            f.dom.leak.setAttribute('opacity', le);
            var ph = reduced ? 0.7 : ((t % 1.4) / 1.4);
            f.dom.leakDrip.setAttribute('cy', f.anchor.y + f.dom.leakFall * f.dom.leakDir * ph);
            f.dom.leakDrip.setAttribute('opacity', le * (reduced ? 1 : (1 - ph * 0.4)));
            var grow = reduced ? 1 : clamp(lt / 4, 0.35, 1);
            f.dom.leakPool.setAttribute('rx', (8 + 26 * grow).toFixed(1));
            f.dom.leakPool.setAttribute('ry', (4 + 5 * grow).toFixed(1));
            if (f.dom.leakTag) f.dom.leakTag.style.opacity = le;
        } else if (f.anim === 'vibration') {
            var ve = shown ? (reduced ? 1 : appearK(lt, 0.5)) : 0;
            f.dom.vib.setAttribute('opacity', ve);
            f.dom.vibRings.forEach(function (r) {
                var p = reduced ? 0.6 : ((t * 0.7 + r.phase) % 1);
                r.el.setAttribute('r', (10 + (f.dom.vibR - 10) * p).toFixed(1));
                r.el.setAttribute('opacity', ve * (reduced ? 0.5 : (1 - p)));
            });
            if (f.dom.vibTag) f.dom.vibTag.style.opacity = ve;
        } else if (f.anim === 'airflow') {
            var ea = shown ? (reduced ? 1 : appearK(lt, 0.6)) : 0;
            f.dom.air.setAttribute('opacity', ea);
            f.dom.airLines.forEach(function (L) {                 // dashes scroll toward the obstruction
                var doff = reduced ? 0 : -((t * 42 + L.phase * 24) % 24);
                L.el.setAttribute('stroke-dashoffset', doff.toFixed(1));
            });
            f.dom.airScatter.forEach(function (s) {               // turbulence curls shed and fade
                var p = reduced ? 0.5 : ((t * 0.9 + s.phase) % 1);
                s.el.setAttribute('opacity', ea * (reduced ? 0.5 : (0.25 + 0.75 * (1 - p))));
            });
            if (f.dom.airTag) f.dom.airTag.style.opacity = ea;
        }
    }

    function renderCallout(active, t, reduced) {
        var co = S.dom.callout;
        // Host-provided inspection surface (the scene-viewer Inspection Loupe)
        // takes over tap output. In that mode the foot-docked callout is
        // suppressed entirely — it is the floating card that revealed the
        // diagnosis (active.diag = expectedDiagnosis), which the loupe must
        // never show. expectedDiagnosis still flows to the writing/report task
        // via ARHotspots; it just stops being painted on the scene.
        // Every hide mirrors opacity with visibility so the hidden
        // card's .cox close button (pointer-events:auto) cannot keep
        // swallowing taps meant for the surface beneath (see injectStyles).
        if (S.suppressCallout) { if (co) { co.style.opacity = 0; co.style.visibility = 'hidden'; } return; }
        if (!active) { co.style.opacity = 0; co.style.visibility = 'hidden'; return; }
        // Closed via the card's × — stay hidden until the student taps a hotspot again.
        if (S.calloutDismissed && !S.pinned) { co.style.opacity = 0; co.style.visibility = 'hidden'; return; }
        var lt = t - active.t0, ent = reduced ? 1 : appearK(lt - 0.3, 0.45);
        if (ent <= 0.02) { co.style.opacity = 0; co.style.visibility = 'hidden'; return; }
        var col = STATUS[active.status] || STATUS.beacon;
        co.style.borderLeftColor = col.line;
        co.querySelector('.n').textContent = String(active.n);
        var rc = co.querySelector('.rc');
        if (active.root) { rc.style.display = ''; rc.textContent = S.lang === 'el' ? 'ΒΑΣΙΚΗ ΑΙΤΙΑ' : 'ROOT CAUSE'; rc.style.background = col.fg; } else { rc.style.display = 'none'; }
        var vc = co.querySelector('.vc'); vc.textContent = active.vocab; vc.style.display = active.vocab ? '' : 'none'; vc.style.color = col.fg; vc.style.border = '1px solid ' + col.line;
        co.querySelector('.p1').textContent = tr(active.label);
        co.querySelector('.p2').textContent = tr(active.diag);
        // The callout is a fixed, foot-docked panel (CSS owns its position), re-parented
        // out of the zoom/pan-transformed wrapper so it stays viewport-stable.
        co.style.opacity = ent;
        co.style.visibility = 'visible';
    }

    // A fault's REAL content half-extents in scene units — the box its augmentation
    // (and the art it frames) actually occupies, per primitive. The callout placer and
    // the CTA placer must never cover the box; the old generic 95×50 box let the
    // diagnosis card sit on top of big reticles, in-world readout tags and gauge
    // readouts (e.g. covering the very diary the card describes).
    function faultExtents(f) {
        // A lively clue (js/ar-lively.js) covers the region its scene config gives.
        if (f.livelyExtent) return f.livelyExtent;
        var r = (f.mark && f.mark.r) || 44;
        var w = (f.mark && f.mark.w != null) ? f.mark.w : r;
        var h = (f.mark && f.mark.h != null) ? f.mark.h : r;
        switch (f.anim) {
            case 'mark': case 'electrical': return { w: w + 8, h: h + 8 };
            case 'thermal': case 'vibration': return { w: r + 8, h: r + 8 };
            case 'airflow': return { w: r * 1.45, h: r * 1.45 };       // streamlines reach ~1.7r upstream
            case 'leak': return { w: 40, h: ((f.mark && f.mark.fall) || 46) + 24 };
            case 'gauge': return { w: 110, h: 40 };                    // readout + target chip row
            case 'ice': return { w: 130, h: 60 };                      // crystal band + haze
            case 'infil': case 'gasket': return { w: 70, h: 55 };      // shimmer columns
            case 'timer': return { w: 95, h: 50 };
            default: return { w: 95, h: 50 };
        }
    }

    // (Removed) placeCallout / visibleTagRects — a ~135-line collision solver
    // that picked a floating position for the diagnosis card. It never ran: no
    // revision in the module's history ever called it. What ships instead is
    // deliberate — the card is a FIXED, foot-docked panel whose position CSS
    // owns (`.arov-callout{position:fixed;bottom:var(--arov-dock-bottom)}`,
    // published by scene-viewer from the bottom bar's real height), re-parented
    // out of the zoom/pan wrapper so it stays viewport-stable.
    //
    // faultExtents below stays: placeCTA scores against it, and so do the tag
    // and ring deconfliction passes. Those are the passes that consume a
    // scene's authored keepClear boxes.

    function renderGuide(t, reduced, active, reportStart) {
        var g = S.dom.guide;
        if (S.guideRemoved) { g.style.opacity = 0; return; }
        // Off for the host (quietGuide): out of the page, so its dismiss
        // button is out of the tab order too.
        if (S.quietGuide) { g.style.opacity = 0; g.style.display = 'none'; return; }
        if (g.style.display === 'none') g.style.display = '';
        // While a fault is pinned the diagnosis card is the one reading
        // surface — a second text bubble alongside it is clutter, and on a
        // letterboxed phone the guide's bottom-left zone is exactly where
        // the card's bar slot needs to land. Hidden, not removed: unpinning
        // repaints whatever frame the timeline is on — and since rings only
        // become tappable once the scan-in has settled, that is the settled
        // frame, where the report beat below keeps the guide hidden.
        if (S.pinned) { g.style.opacity = 0; return; }
        var k = reduced ? 1 : outCubic(clamp((t - 4.6) / 0.6, 0, 1));
        var line = null;
        if (t >= reportStart && !S.pinned) {
            // report beat: hide so the CTA owns the bottom margin. The loop
            // parks the settled frame here (S.duration - REPORT + 0.6), so in
            // practice the guide is on screen only from ~4.6 s to INTRO_END of
            // the scan-in.
            g.style.opacity = 0; return;
        } else if (active) {
            // A fault window (t0..t1) opens only after INTRO_END, and the
            // loop settles at INTRO_END — so the branch is reached only when
            // the clock is seeked into a fault window (the _seek test hook).
            line = { a: tr(active.prompt) };
        } else if (t >= INTRO_END - 1) {
            // between intro and first fault, or a role with no faults: nudge collaboration
            line = { a: tr(COLLAB) };
        } else if (t >= 4.6) {
            // Scene-agnostic: the engine also runs on tourism scenes, so the
            // guide line must not name HVAC equipment.
            line = { a: S.lang === 'el' ? 'Έλεγξε τον χώρο.' : 'Inspect the scene.' };
        }
        if (!line || k <= 0.02) { g.style.opacity = 0; return; }
        g.querySelector('.g1').textContent = line.a;
        g.style.opacity = k;
    }

    function byId(id) { for (var i = 0; i < S.faults.length; i++) if (S.faults[i].id === id) return S.faults[i]; return null; }

    // Hide only the dots the overlay actually drew a ring over. A scene
    // config may cover SOME of a location's hotspots — custom-scenes.js
    // toEngineScene emits visuals for animated hotspots only — and the
    // blanket rule above must not hide the rest too, which would leave those clues with
    // neither a ring nor a dot. A student could not observe them at all, so
    // the tracker and the report gate never reached complete, and the AR arm
    // silently had fewer observable clues than the paper arm for the same
    // station. Re-tagged on every (re)activation because loadLocation rebuilds
    // the dots on a language flip.
    function tagRingDots(ctx) {
        if (!ctx || !ctx.wrapperEl) return;
        var dots = ctx.wrapperEl.querySelectorAll('.scene-hotspot[data-hotspot-id]');
        for (var i = 0; i < dots.length; i++) {
            if (byId(dots[i].getAttribute('data-hotspot-id'))) dots[i].setAttribute('data-arov-ring', '');
            else dots[i].removeAttribute('data-arov-ring');
        }
    }
    // Every clue inspected? Gates the end-of-scene CTA + collaboration nudge so
    // they appear only once the student has logged all the rings.
    function allObserved() { return S.faults.length > 0 && S.faults.every(function (f) { return !!S.logged[f.id]; }); }

    // ── interaction ─────────────────────────────────────────────────────────
    function onHotspotTap(f) {
        // A hotspot tap always re-engages the info card (clears a prior × dismiss).
        S.calloutDismissed = false;
        S.tapped = true;                                  // the camera view's beacon has done its job
        // Option B (deferMark): a tap FOCUSES the clue in the findings band — it
        // does NOT mark/green it. The student's logged verdict is what marks it
        // observed (the band clicks the hidden .scene-hotspot then), and the
        // ring greens off that ARHotspots state (synced below in maybeActivate).
        // Legacy mode (no deferMark): the first tap records the observation
        // (once — it can't be un-logged) by clicking the hidden .scene-hotspot.
        if (!S.deferMark && !S.delegated[f.id]) {
            S.delegated[f.id] = true; S.logged[f.id] = true;
            if (S.ctx && S.ctx.wrapperEl) {
                var node = S.ctx.wrapperEl.querySelector('.scene-hotspot[data-hotspot-id="' + f.id + '"]');
                if (node) { try { node.click(); } catch (e) { } }
            }
        }
        // Camera view: the first tap on a ring the findings panel opened
        // ("Next clue", cameraPin) keeps it open, as a first tap does on the
        // screen: the student is opening the clue the card already asks about.
        var keep = !!(S.cam && S.pinFromPanel === f.id && S.pinned === f.id);
        S.pinFromPanel = null;
        if (keep) { /* stays open */ }
        else if (S.pinned === f.id) { unpin(); }
        else { pin(f); }
        // Hand the tapped fault to the host's findings panel: the registered
        // point (normalised to the scene coordinate space) + that hotspot's
        // reading / observed / expected and its `judge` (question + the two
        // calls). A tap always (re)focuses the panel; the diagnosis callout is
        // suppressed in the panel mode, so the band is the tap-output surface.
        if (S.ctx && typeof S.ctx.onInspect === 'function' && SCENE && SCENE.width && SCENE.height) {
            try {
                S.ctx.onInspect({
                    id: f.id, nx: f.anchor.x / SCENE.width, ny: f.anchor.y / SCENE.height,
                    reading: f.reading, observed: f.observed, expected: f.expected, judge: f.judge, note: f.note
                });
            } catch (e) { }
        }
        logEvent('ar_overlay_hotspot_tap', { faultId: f.id, pinned: S.pinned === f.id });
    }
    function midOf(f) { return (f.t0 + f.t1) / 2; }
    // Pin a fault for inspection. Paint it immediately (synchronous, so the tap
    // gives instant feedback and tests/measure read a settled frame), then KEEP
    // the rAF loop running. Freezing the timeline on one frame would leave
    // oscillating augmentations — the electrical bolts, the mark scan line, the
    // thermal breathe — stuck on whatever phase midOf() happened to hit, which
    // for the bolts is the near-invisible trough: it read as "the animation
    // died after I tapped". The loop's pinned branch (below) keeps the motion
    // alive while holding the tour in place.
    function pin(f) {
        S.pinned = f.id; S.pinTs = null;
        render(midOf(f));
        if (S.cam) refreshFocus();                       // the camera view zooms onto it
        if (!S.reduced && !S.raf) S.raf = requestAnimationFrame(loop);
    }
    // Un-pin and resume the auto-tour from exactly where it paused (S.t is left
    // untouched while pinned, so unpin() neither rewinds nor jumps).
    function unpin() {
        S.pinFromPanel = null;
        if (!S.pinned) return;
        S.pinned = null; S.pinTs = null;
        if (S.reduced) { rerenderIfStatic(); return; }
        // Once the scan-in has settled, an un-pin returns to the static settled
        // frame (not the old auto-tour) and the loop stays parked; in the
        // camera view the live card plays on.
        if (S.settled) {
            render(S.duration - REPORT + 0.6); pause();
            if (liveCard()) S.raf = requestAnimationFrame(loop);
            return;
        }
        S.startTs = performance.now() - S.t * 1000;
        if (!S.raf) S.raf = requestAnimationFrame(loop);
    }
    // Under reduced motion there is no rAF loop (resume() bails), so an
    // un-pin must repaint the settled frame itself or the pin-focused frame
    // would linger with every other fault hidden.
    function rerenderIfStatic() { if (S.active && S.reduced) render(S.duration - REPORT + 0.6); }
    function onBackgroundTap() { unpin(); }
    function onReport() { logEvent('ar_overlay_cta', {}); if (S.ctx && typeof S.ctx.onReport === 'function') S.ctx.onReport(); }

    // ── timeline ────────────────────────────────────────────────────────────
    function loop(ts) {
        if (!S.active) return;
        if (S.startTs == null) S.startTs = ts;
        if (S.pinned) {
            // Pinned: hold the tour position (don't touch S.t) but let the
            // pinned fault's own motion keep playing. Park a live clock inside
            // the fault's settled window — past its appear-ramp, before the
            // report beat — so the looping parts of its animation (bolt flicker,
            // scan sweep, IR breathe) advance while the focused-reveal still
            // shows that fault alone.
            var pf = byId(S.pinned);
            if (pf) {
                if (S.pinTs == null) S.pinTs = ts;
                var base = pf.t0 + 1.5, span = Math.max(0.6, (pf.t1 - 0.1) - base);
                render(base + ((ts - S.pinTs) / 1000) % span);
            }
            S.raf = requestAnimationFrame(loop);   // keep the pinned clue animating
            return;
        }
        if (S.settled) {
            // Camera view: the live card keeps every clue playing (while the
            // card is out of view the overlay is hidden, so nothing is drawn).
            if (liveCard()) {
                if (S.liveTs == null) S.liveTs = ts;
                S.liveClock = (ts - S.liveTs) / 1000;
                if (!S.root || S.root.style.visibility !== 'hidden') render(S.t);
                S.raf = requestAnimationFrame(loop);
                return;
            }
            // Settled: the scene holds a static frame; the numbered rings pulse
            // via CSS. No rAF needed — pin() restarts the loop to animate a
            // tapped clue, unpin() re-paints the static frame.
            S.raf = null;
            return;
        }
        var raw = (ts - S.startTs) / 1000;
        if (raw >= INTRO_END) {
            // The scan-in has played its one pass → SETTLE. Hold the
            // all-rings-revealed end-frame (numbered rings + CTA + collaboration
            // nudge, no augmentations, no spotlight) and stop the loop, so the
            // scene never re-scans/re-establishes itself. The end-frame is the same
            // static frame reduced-motion shows. The student now taps rings to
            // inspect each clue; nothing re-animates in the background.
            S.settled = true; S.introDone = true;
            S.t = S.duration - REPORT + 0.6;          // park the clock on the settled frame
            render(S.t);                              // so a lang/re-render repaints it, not the intro
            S.raf = liveCard() ? requestAnimationFrame(loop) : null;   // the camera view's live card plays on
            return;
        }
        S.t = raw;                                   // play the scan-in once
        render(raw);
        S.raf = requestAnimationFrame(loop);
    }
    function pause() { if (S.raf) { cancelAnimationFrame(S.raf); S.raf = null; } }

    // ── the camera view's live card ─────────────────────────────────────────
    // The camera view shows the card's own augmentation, not only numbered rings
    // until a ring is tapped (else the card would never look augmented).
    // is found and the scan-in has played, every clue's augmentation plays on
    // the card together, with its reading (buildDataTags), until a clue is
    // opened. The screen view keeps the focused reveal.
    function liveCard() {
        return !!(S.active && S.cam && !S.awaitLock && (S.settled || S.reduced) && !S.pinned);
    }
    // A clue's own clock on the live card: inside its beat, past its entrance,
    // looping as the pinned clue's does, offset per clue so they do not pulse
    // in step. Under reduced motion it holds the settled pose.
    function liveTime(f) {
        var base = f.t0 + 1.5, span = Math.max(0.6, (f.t1 - 0.1) - base);
        return base + (S.reduced ? 0 : ((S.liveClock + f.n * 0.37) % span));
    }
    function resume() { if (!S.active || S.reduced) return; if (!S.raf) { S.startTs = performance.now() - S.t * 1000; S.raf = requestAnimationFrame(loop); } }

    // ── activation ──────────────────────────────────────────────────────────
    function isGated(ctx) { return !!sceneFor(ctx); }

    function maybeActivate(ctx) {
        var cfg = sceneFor(ctx);
        if (!cfg) { deactivate(); return; }
        // If we're already active on a DIFFERENT scene/location (in-app navigation), tear the old
        // overlay down first — otherwise it keeps the previous scene's faults over the new art.
        if (S.active && S.ctx && (S.ctx.scenarioId !== ctx.scenarioId || S.ctx.locationIndex !== ctx.locationIndex || S.ctx.locationId !== ctx.locationId)) {
            deactivate();
        }
        TARGET_IMG = cfg.targetImg; VISUALS = cfg.visuals; COILS = cfg.coils || COILS;
        // Author-declared keep-clear zones (scene coords): background-art props
        // — device panels, memos, signage drawn into the scene SVG — that the
        // placement passes can't otherwise see. Consumed by placeCTA (the
        // report call-to-action), deconflictTags (the in-world readout chips)
        // and the fit()-time ring heal, so none of them lands on painted art.
        KEEPCLEAR = Array.isArray(cfg.keepClear) ? cfg.keepClear : [];
        // Per-scene coordinate space. Built-in scenes share the slice
        // spec's 1200×800; teacher-authored scenes pass their image's natural
        // dimensions so anchors map 1:1 onto the uploaded photo. Reassigned
        // before build()/fit()/render run, which all read the SCENE module var.
        SCENE = cfg.coordinateSpace || (SPEC.scene && SPEC.scene.coordinateSpace) || { width: 1200, height: 800 };
        S.ctx = ctx; S.lang = ctx.lang || 'en';
        // When the host routes tap output to its own inspection surface (the
        // loupe), suppress the foot-docked diagnosis callout. Re-read every
        // (re)activation so an in-app navigation keeps the mode.
        S.suppressCallout = !!ctx.suppressCallout;
        // A host that says what to do in its own words (scene-viewer.html)
        // turns the scan-in caption off: quietGuide. Re-read every
        // activation, like suppressCallout.
        S.quietGuide = !!ctx.quietGuide;
        // Option B: a ring tap focuses the clue in the findings band but does
        // NOT mark it — the logged verdict marks it (the band clicks the hidden
        // .scene-hotspot). The ring then greens off ARHotspots state, synced via
        // the subscription set up at first activation below. deferMark only
        // engages when the scene authors `judge` data (the band has calls to
        // make); scenes without judgments keep the legacy tap-marks path so the
        // student can still log + complete. Computed from S.faults, so on a
        // re-activation (faults already built) it's resolved here too.
        S._deferReq = !!ctx.deferMark;
        if (S.active) {
            S.deferMark = S._deferReq && S.faults.some(function (f) { return !!f.judge; });
            ensureTarget(ctx); tagRingDots(ctx); render(S.pinned ? midOf(byId(S.pinned)) : S.t); return;
        }

        injectStyles();
        S.reduced = prefersReduced();
        S.faults = buildFaults(ctx.hotspots, ctx.role, ctx.condition, ctx.seatRoles);
        if (!S.faults.length) { return; }                       // nothing visual for the role
        // Engage deferMark (tap focuses, verdict marks) only when the scene
        // authors judgments; otherwise keep the legacy tap-marks path.
        S.deferMark = S._deferReq && S.faults.some(function (f) { return !!f.judge; });
        S.hasRoot = S.faults.some(function (f) { return f.root; });
        S.duration = INTRO_END + S.faults.length * PER_FAULT + REPORT;

        ensureTarget(ctx);
        ctx.wrapperEl.classList.add('arov-on');
        tagRingDots(ctx);
        var root = build();
        if (S.reduced) root.classList.add('arov-reduced');
        // Camera frame (js/camera-mode.js passes ctx.camera): the root goes
        // into the camera's anchor element, which carries the card's
        // transform, and waits there, unseen and unstarted, until the card is
        // found (cameraFound below). Without ctx.camera nothing here runs and
        // the screen view is exactly as it was.
        S.cam = (ctx.camera && ctx.camera.host) ? ctx.camera : null;
        S.awaitLock = !!S.cam;
        if (S.cam) {
            root.classList.add('arov-cam');
            root.style.visibility = 'hidden';
            S.cam.host.appendChild(root);
            if (S.cam.tapEl) S.cam.tapEl.addEventListener('click', onBackgroundTap);
            buildDataTags();
        } else {
            ctx.wrapperEl.appendChild(root);
        }
        // Lively clues (js/ar-lively.js): the card's own parts move with its
        // clues. Camera view only. CameraARConfig.lively() says which blocks
        // run in this tab: 'all' (a camera-demo tab), 'students' (only a block
        // the station opens to students, `students: true`), or 'none'.
        S.lively = null;
        var lvMode = (global.CameraARConfig && typeof global.CameraARConfig.lively === 'function') ? global.CameraARConfig.lively() : 'none';
        if (S.cam && global.ARLively && cfg.lively && (lvMode === 'all' || (lvMode === 'students' && cfg.lively.students === true))) {
            S.lively = global.ARLively.attach({ scene: cfg, faults: S.faults, vec: S.dom.vec, reduced: S.reduced, lang: S.lang });
        }
        // Empty-space taps land on the WRAPPER, not root: .arov-root is
        // pointer-events:none, so a listener there could never fire and the
        // documented "tap empty space to close the pin" affordance was dead.
        // Every interactive overlay child (rings, callout ×, guide ×, CTA)
        // stops propagation, so anything bubbling up to the wrapper IS background.
        ctx.wrapperEl.addEventListener('click', onBackgroundTap);
        S.active = true; S.t = 0; S.startTs = null; S.pinned = null; S.revealed = {}; S.delegated = {}; S.logged = {}; S.calloutDismissed = false; S.introDone = false; S.settled = false;
        // Per-scene, like the callout dismissal above: hiding the guide on one
        // station must not hide the next station's scan-in guide too.
        S.guideRemoved = false;
        S.tapped = false; S.pinFromPanel = null;          // the camera view's beacon and "Next clue" pin
        // Reflect observations already recorded (e.g. restored from a prior visit) as done,
        // and don't re-fire their underlying mark.
        try {
            var _ost = global.ARHotspots && global.ARHotspots.getObservationState();
            if (_ost && _ost.items) _ost.items.forEach(function (it) { if (it.marked) { S.logged[it.id] = true; S.delegated[it.id] = true; } });
        } catch (e) { }
        // Option B: keep the ring-green in lockstep with ARHotspots. When the
        // findings band logs (or changes) a verdict it marks/unmarks the hidden
        // .scene-hotspot; the subscription below mirrors that into S.logged so the
        // ring greens on the VERDICT, not the tap, and the report gate follows.
        if (S.deferMark && global.ARHotspots && typeof global.ARHotspots.subscribe === 'function' && !S._deferSub) {
            S._deferSub = true;
            global.ARHotspots.subscribe(function (snap) {
                if (!S.active || !snap || !snap.items) return;
                var changed = false;
                snap.items.forEach(function (it) {
                    var was = !!S.logged[it.id];
                    if (it.marked && !was) { S.logged[it.id] = true; S.delegated[it.id] = true; changed = true; }
                    else if (!it.marked && was) { S.logged[it.id] = false; changed = true; }
                });
                if (changed) render(S.pinned ? midOf(byId(S.pinned)) : S.t);
            });
        }
        fit();
        try {
            S._ro = new ResizeObserver(fit); S._ro.observe(ctx.wrapperEl);
            // The labels too: their web font can arrive after this layout and
            // change their width (Safari has no event for a late font). A
            // label that counts while it plays is left out.
            Array.prototype.forEach.call(S.root.querySelectorAll('.arov-tag'), function (n) {
                if (n._i18n || n.classList.contains('arov-data')) S._ro.observe(n);
            });
        } catch (e) { }
        global.addEventListener('resize', fit);
        // view: which view the station opened in. 'camera' is the camera AR
        // mode (its fallback to the screen view logs ar_camera_fallback and a
        // second activation with 'screen'); rows without it predate the field
        // and were all in the screen view. lively: whether the station's
        // lively clues ran (the LIVELY-WEEK0 seam reads it); rows without it
        // predate the field and had none. depth: whether the camera view
        // drew the station as a 3D room (js/ar-depth.js; the DEPTH-WEEK0 seam
        // reads it); rows without it predate the field and had none. hold:
        // whether the camera view kept the card on the screen once found
        // (js/camera-mode.js; the CAMERA-HOLD seam reads it); rows without it
        // predate the field and went back to the search when the card was lost.
        logEvent('ar_overlay_activated', { scenario: ctx.scenarioId, location: ctx.locationIndex, role: ctx.role, faults: S.faults.length, hasRoot: S.hasRoot, direction: SPEC.meta.chosenDirection, reduced: S.reduced, view: S.cam ? 'camera' : 'screen', lively: !!S.lively, depth: !!(S.cam && S.cam.depth), hold: !!(S.cam && S.cam.hold) });
        if (S.awaitLock) return;                          // camera frame: cameraFound() starts it
        if (S.reduced) render(S.duration - REPORT + 0.6); else S.raf = requestAnimationFrame(loop);
    }

    // ── camera frame: the scan and lock beats ───────────────────────────────
    // The spec's beats (js/ar-overlay-spec.js) say which tracking event drives
    // them: `scan` (camera image only, no overlay) runs while the card is not
    // found, `lock` (the brackets snapping onto the card) starts when it is.
    // So the first cameraFound() plays the intro from the lock beat's start,
    // and a later loss only hides the overlay: revealed rings, logged clues
    // and a pinned clue all stay as they were for when the card comes back.
    function beatStart(id, fallback) {
        var beats = (SPEC && SPEC.beats) || [];
        for (var i = 0; i < beats.length; i++) if (beats[i] && beats[i].id === id && typeof beats[i].start === 'number') return beats[i].start;
        return fallback;
    }
    function cameraFound() {
        if (!S.active || !S.cam || !S.root) return;
        S.root.style.visibility = '';
        if (!S.awaitLock) return;                         // a re-found card keeps its state
        S.awaitLock = false;
        if (S.reduced) { render(S.duration - REPORT + 0.6); return; }
        S.t = beatStart('lock', 2.5);
        S.startTs = performance.now() - S.t * 1000;
        if (!S.raf) S.raf = requestAnimationFrame(loop);
    }
    function cameraLost() {
        if (!S.active || !S.cam || !S.root) return;
        S.root.style.visibility = 'hidden';
    }
    // The card's on-screen scale (on-screen px per frame px). Rings scale up
    // to keep their 40 px tap target when the card appears small.
    function cameraRingScale(s) {
        if (!S.root || !S.cam) return;
        var k = (s > 0 && isFinite(s)) ? Math.max(1, 1 / s) : 1;
        S.root.style.setProperty('--arov-ring-k', k.toFixed(3));
        S.root.style.setProperty('--arov-ring-vk', Math.max(1, 0.8 * k).toFixed(3));
        // The readings on the card keep 11 px type on screen (their 13 px
        // drawn at the card's scale), like the rings keep their 40 px.
        var tk = (s > 0 && isFinite(s)) ? Math.max(1, 11 / (13 * s)) : 1;
        S.root.style.setProperty('--arov-tag-k', tk.toFixed(3));
    }

    // The 3D views: the camera view's 3D room (js/ar-depth.js), and a
    // teacher's scene seen in 3D in the screen view (js/scene-3d.js). Each
    // clue's ring, reading, mark and lively effect stands at the depth of the
    // item it marks, so as the view turns it moves with its item. at(f, x, y)
    // -> [dx, dy] in scene units, for a clue f (x, y its anchor) or, with f
    // null, for one of the card's own lively parts at x, y; at null puts
    // everything back. HTML parts move by the CSS `translate` property (it
    // adds to their own transform), SVG parts inside a group of their own
    // (data-plx).
    function cameraParallax(at) {
        if (!S.active || !S.root) return;
        var k = (parseFloat(S.root.style.width) || (S.cam && S.cam.width) || SCENE.width) / SCENE.width;   // px per scene unit
        S.faults.forEach(function (f) {
            var d = at ? at(f, f.anchor.x, f.anchor.y) : null;
            plxNodes(f).forEach(function (n) { plxShift(n, d, k); });
            // A lively effect moves with its clue's surface where it stands
            // (each item of a marker or a count where its own line is: on a
            // paper lying on the floor, the floor recedes under it).
            if (S.lively && typeof S.lively.itemNodes === 'function') {
                S.lively.itemNodes(f.id).forEach(function (p) { plxShift(p.node, at ? at(f, p.x, p.y) : null, k); });
            }
        });
        if (S.lively && typeof S.lively.sceneNodes === 'function') {
            S.lively.sceneNodes().forEach(function (p) { plxShift(p.node, at ? at(null, p.x, p.y) : null, k); });
        }
    }
    function plxNodes(f) {
        var out = [];
        function add(n) {
            if (!n) return;
            if (Array.isArray(n)) { n.forEach(add); return; }
            if (n.nodeType !== 1 || !n.parentNode) return;
            var p = n.parentNode;
            // Only a clue's outermost parts: a part inside another moves with it.
            if (p === S.root || p === S.dom.vec || (p.getAttribute && p.getAttribute('data-plx') === '1')) out.push(n);
            else if (n.namespaceURI === SVGNS && p.namespaceURI === SVGNS && p.getAttribute && /\barov-lv\b/.test(p.getAttribute('class') || '')) out.push(n);
        }
        Object.keys(f.dom || {}).forEach(function (key) { add(f.dom[key]); });
        if (S.lively && typeof S.lively.nodes === 'function') add(S.lively.nodes(f.id));
        return out;
    }
    function plxShift(n, d, k) {
        if (!n || !n.parentNode) return;
        var dx = d ? (+d[0] || 0) : 0, dy = d ? (+d[1] || 0) : 0;
        var key = dx.toFixed(2) + ',' + dy.toFixed(2);
        if (n._plx === key) return;
        n._plx = key;
        if (n.namespaceURI === SVGNS) {
            var w = n.parentNode;
            if (!(w.getAttribute && w.getAttribute('data-plx') === '1')) {
                if (!dx && !dy) return;
                w = svg('g', { 'data-plx': '1' });
                n.parentNode.insertBefore(w, n);
                w.appendChild(n);
            }
            if (dx || dy) w.setAttribute('transform', 'translate(' + dx.toFixed(2) + ' ' + dy.toFixed(2) + ')');
            else w.removeAttribute('transform');
        } else {
            n.style.translate = (dx || dy) ? (dx * k).toFixed(2) + 'px ' + (dy * k).toFixed(2) + 'px' : '';
        }
    }

    function fit() {
        if (!S.root || !S.ctx || !S.ctx.wrapperEl) return;
        if (S.cam) { fitCameraFrame(); return; }
        var w = S.ctx.wrapperEl.clientWidth, h = S.ctx.wrapperEl.clientHeight;
        if (!w || !h) return;
        // A teacher's scene in 3D (js/scene-3d.js) moves the rings with their
        // objects (cameraParallax): their offsets are lifted while the passes
        // below measure, as fitCameraFrame lifts the camera view's.
        var plxMoved = Array.prototype.filter.call(S.root.querySelectorAll('*'), function (n) { return !!(n.style && n.style.translate); });
        var plxKept = plxMoved.map(function (n) { var v = n.style.translate; n.style.translate = ''; return v; });
        try {
            var scale = Math.min(w / SCENE.width, h / SCENE.height);
            var fw = SCENE.width * scale, fh = SCENE.height * scale;
            // Top-align the overlay root (was vertically centred) to match the scene
            // image's object-position:top, so a letterboxed portrait frame puts all
            // the spare room in ONE band BELOW the scene — where the callout docks —
            // instead of a dead gap above. Height-constrained frames have fh==h, so
            // top stays 0 and desktop/landscape are unchanged.
            S.root.style.left = ((w - fw) / 2) + 'px'; S.root.style.top = '0px';
            S.root.style.width = fw + 'px'; S.root.style.height = fh + 'px';
            // chips back to authored spots so placeCTA scores layout boxes, not stale nudges
            var tags = S.root.querySelectorAll('.arov-tag, .arov-gauge');
            for (var i = 0; i < tags.length; i++) { tags[i].style.marginLeft = '0px'; tags[i].style.marginTop = '0px'; }
            placeCTA();          // CTA slot first (authored boxes), then chips and rings yield to it
            placeNudge();        // nudge next — rings deconflict against its REAL box below
            deconflictTags();
            deconflictRings();
            clearTagsOfRings();
        } finally {
            plxMoved.forEach(function (n, i) { n.style.translate = plxKept[i]; });
        }
    }

    // The camera frame's layout: the passes above, run in the frame the
    // camera module gives (600 x 400, the frame the screen view has in a
    // 600 px window) with the card's transform lifted while they measure.
    // Every pass reads getBoundingClientRect, and a transformed box would hand
    // them the card's shape on screen instead of the frame. The frame has no
    // letterbox bars, as in the screen view at 600 px, so the report CTA and
    // the collaboration nudge take their in-frame slots and every ring lands
    // where it lands there. The nudge is then moved to the camera's chrome
    // layer, because in the camera view it stays fixed on screen.
    function fitCameraFrame() {
        var cam = S.cam, w = cam.width, h = cam.height;
        if (!w || !h) return;
        // The camera view's zoom wraps the card too (camera-mode.js): lifted
        // with the card's transform, or every box would come back scaled.
        var saved = cam.host.style.transform;
        var zoomSaved = cam.zoomEl ? cam.zoomEl.style.transform : '';
        cam.host.style.transform = 'none';
        if (cam.zoomEl) cam.zoomEl.style.transform = 'none';
        // The 3D room's offsets (cameraParallax) are lifted too.
        var plxMoved = Array.prototype.filter.call(S.root.querySelectorAll('*'), function (n) { return !!(n.style && n.style.translate); });
        var plxKept = plxMoved.map(function (n) { var v = n.style.translate; n.style.translate = ''; return v; });
        if (S.dom.collab && S.dom.collab.parentNode !== S.root) S.root.appendChild(S.dom.collab);
        try {
            var scale = Math.min(w / SCENE.width, h / SCENE.height);
            var fw = SCENE.width * scale, fh = SCENE.height * scale;
            S.root.style.left = ((w - fw) / 2) + 'px'; S.root.style.top = '0px';
            S.root.style.width = fw + 'px'; S.root.style.height = fh + 'px';
            var tags = S.root.querySelectorAll('.arov-tag, .arov-gauge');
            for (var i = 0; i < tags.length; i++) { tags[i].style.marginLeft = '0px'; tags[i].style.marginTop = '0px'; }
            placeCTA();
            placeNudge();
            deconflictTags();
            deconflictRings();
            clearTagsOfRings();
            measureFocus();
        } finally {
            cam.host.style.transform = saved;
            if (cam.zoomEl) cam.zoomEl.style.transform = zoomSaved;
            plxMoved.forEach(function (n, i) { n.style.translate = plxKept[i]; });
            if (S.dom.collab && cam.chromeHost) cam.chromeHost.appendChild(S.dom.collab);
        }
    }

    // The region each clue's augmentation covers in the camera frame (frame
    // px): its authored extents (faultExtents), its ring and its readout
    // chips as just laid out, with the transforms lifted. The camera view
    // zooms onto the pinned clue's region (cameraFocus below). The root
    // cause's connectors are left out: they cross the whole card, and the
    // zoom is there to make the clue itself readable.
    function measureFocus() {
        var rr = S.root.getBoundingClientRect();
        if (!(rr.width > 0)) { S.focus = null; return; }
        var k = rr.width / SCENE.width;                    // frame px per scene unit
        var ox = parseFloat(S.root.style.left) || 0, oy = parseFloat(S.root.style.top) || 0;
        var ringR = 20 / k;                                // a ring's 40 px, in scene units
        var out = {};
        S.faults.forEach(function (f) {
            var e = faultExtents(f), a = f.anchor;
            var b = { x0: a.x - e.w, y0: a.y - e.h, x1: a.x + e.w, y1: a.y + e.h };
            var grow = function (x0, y0, x1, y1) {
                b.x0 = Math.min(b.x0, x0); b.y0 = Math.min(b.y0, y0); b.x1 = Math.max(b.x1, x1); b.y1 = Math.max(b.y1, y1);
            };
            var rx = f.ringX != null ? f.ringX : a.x, ry = f.ringY != null ? f.ringY : a.y;
            grow(rx - ringR, ry - ringR, rx + ringR, ry + ringR);
            if (f.fan) grow(f.fan.x - 40, f.fan.y - 40, f.fan.x + 40, f.fan.y + 70);
            var d = f.dom || {};
            [d.gauge, d.markTag, d.thermalTag, d.elecTag, d.leakTag, d.vibTag, d.airTag, d.rpm, d.timer, d.haze, d.data].forEach(function (n) {
                if (!n || typeof n.getBoundingClientRect !== 'function') return;
                var r = n.getBoundingClientRect();
                if (!(r.width > 0 && r.height > 0)) return;
                grow((r.left - rr.left) / k, (r.top - rr.top) / k, (r.right - rr.left) / k, (r.bottom - rr.top) / k);
            });
            out[f.id] = { x: ox + b.x0 * k, y: oy + b.y0 * k, w: (b.x1 - b.x0) * k, h: (b.y1 - b.y0) * k };
        });
        S.focus = out;
    }

    // Measure the regions again as the chips stand now (a clue just opened;
    // the chips' fonts may have loaded since the frame was laid out), with
    // the card's and the zoom's transforms lifted for the moment it takes.
    function refreshFocus() {
        var cam = S.cam;
        if (!cam || !S.root) return;
        var saved = cam.host.style.transform;
        var zoomSaved = cam.zoomEl ? cam.zoomEl.style.transform : '';
        cam.host.style.transform = 'none';
        if (cam.zoomEl) cam.zoomEl.style.transform = 'none';
        try { measureFocus(); } finally {
            cam.host.style.transform = saved;
            if (cam.zoomEl) cam.zoomEl.style.transform = zoomSaved;
        }
    }

    // Camera view: each clue's reading on the card (the reading and expected
    // value its scene config already gives the findings panel), so the card
    // carries what the paper cannot show. It takes the place of the clue's
    // own label where there is one (the reading says the same, with the
    // value); a gauge or a defrost timer shows its own reading already.
    var DATA_SKIP = { gauge: true, timer: true };
    function buildDataTags() {
        S.faults.forEach(function (f) {
            if (DATA_SKIP[f.anim] || !f.reading || f.dom.data) return;
            var old = f.dom.markTag || f.dom.thermalTag || f.dom.elecTag || f.dom.leakTag || f.dom.vibTag || f.dom.airTag;
            if (old && old.parentNode) old.parentNode.removeChild(old);
            var d = el('div', 'arov-tag arov-data');
            // Above the item, or below it when its ring sits above, so the
            // reading and the ring do not cover each other.
            var e = faultExtents(f), off = f.ringOff || { x: 0, y: 0 };
            var x = f.anchor.x, y = (off.y < -e.h * 0.5) ? f.anchor.y + e.h + 18 : f.anchor.y - e.h - 18;
            // A clue with a fan readout of its own (the evaporator's "420 RPM"):
            // the reading goes under that readout, not over it.
            if (f.fan && f.dom.rpm) { x = f.fan.x; y = f.fan.y + 140; }
            // Some clues need room for evidence outside the reticle.
            var at = VISUALS[f.id].dataAt;
            if (at) { x = at.x; y = at.y; }
            d.style.left = px(x); d.style.top = py(Math.max(24, Math.min(SCENE.height - 24, y)));
            var col = STATUS[f.status] || STATUS.info;
            d.style.borderLeftColor = col.fg;
            var dx = el('span', 'dx');
            dx.appendChild(el('b', 'dxk'));
            dx.appendChild(el('span', 'dxv'));
            d.appendChild(el('span', 'dv'));
            d.appendChild(dx);
            S.root.appendChild(d);
            f.dom.data = d;
            paintDataTag(f);
        });
    }
    function paintDataTag(f) {
        var d = f.dom.data;
        if (!d) return;
        d.querySelector('.dv').textContent = tr(f.reading);
        d.querySelector('.dxk').textContent = S.lang === 'el' ? 'αναμενόμενο' : 'expected';
        d.querySelector('.dxv').textContent = tr(f.expected);
    }

    // Camera view: the open clue's region (frame px), or null when no clue is
    // open. js/camera-mode.js reads it every frame to zoom.
    function cameraFocus() {
        if (!S.active || !S.cam || !S.pinned || !S.focus) return null;
        return S.focus[S.pinned] || null;
    }
    // Camera view: open a clue (the findings panel's "Next clue", so the zoom
    // shows the clue the panel asks about) or close the open one (null; the
    // camera view's "Whole card"). Not a ring tap: nothing is logged.
    function cameraPin(id) {
        if (!S.active || !S.cam) return;
        if (!id) { unpin(); return; }
        var f = byId(id);
        if (!f || S.pinned === f.id) return;
        S.calloutDismissed = false;
        pin(f);
        S.pinFromPanel = f.id;
    }

    // The box the letterbox checks measure against: the wrapper on screen,
    // the frame itself in the camera view (it has no bars).
    function layoutBox() {
        return (S.cam ? S.root : S.ctx.wrapperEl).getBoundingClientRect();
    }

    // The collaboration nudge's authored slot is inside the frame top (3%),
    // where it covers scene art and displaces numbered rings on small frames.
    // On a letterboxed viewport the bar above the frame is guaranteed-empty
    // screen space — centre the nudge there instead. deconflictRings measures
    // the nudge's real box, so rings keep their authored spots when the nudge
    // leaves the frame. Recomputed from the stylesheet slot every fit(), so
    // it never compounds across resizes.
    function placeNudge() {
        var n = S.dom.collab;
        if (!n || !S.root || !S.ctx || !S.ctx.wrapperEl) return;
        n.style.top = '';                                   // authored slot before measuring
        var rr = S.root.getBoundingClientRect(), wb = layoutBox();
        if (!rr.height) return;
        var freeAbove = rr.top - wb.top, nh = n.offsetHeight || 0;
        if (!nh || freeAbove < nh + 8) return;              // no bar / doesn't fit — keep the in-frame slot
        n.style.top = Math.round(-(freeAbove + nh) / 2) + 'px';
    }

    // The report CTA is chrome, not evidence — it must never bury a piece of the
    // scene the learner still needs (a document with its own reticle, a readout
    // chip, a numbered ring). The authored slot is bottom-centre; when that slot
    // overlaps any fault's content box / chip / ring, slide along the bottom edge
    // to the least-covering slot (centre → right → left). Recomputed from scratch
    // every fit(), so it adapts per scene and per viewport without compounding.
    function placeCTA() {
        if (!S.dom.cta || !S.root) return;
        var rr = S.root.getBoundingClientRect();
        var W = rr.width, H = rr.height;
        if (!W || !H) return;
        var sx = W / SCENE.width, sy = H / SCENE.height;
        var btn = S.dom.cta.querySelector('button');
        var bw = (btn && btn.offsetWidth) || 220, bh = (btn && btn.offsetHeight) || 42;
        // A letterboxed frame (portrait phone) gives the CTA a guaranteed-empty slot in
        // the bar below the scene: fully visible, covers no evidence, no ring can be
        // under it. Otherwise fall through to sliding along the frame's bottom edge.
        if (S.ctx && S.ctx.wrapperEl) {
            var wbb = layoutBox();
            var fb = wbb.bottom - rr.bottom;
            if (fb >= bh + 10) {
                S.dom.cta.style.left = '50%';
                S.dom.cta.style.bottom = (-(Math.min(fb - 2, bh + 10)) / H * 100).toFixed(2) + '%';
                return;
            }
            S.dom.cta.style.bottom = '6%';   // authored slot (reset if a resize removed the bar)
        }
        var obs = [];
        for (var i = 0; i < S.faults.length; i++) {
            var f = S.faults[i], fe = faultExtents(f);
            obs.push({ x: (f.anchor.x - fe.w) * sx, y: (f.anchor.y - fe.h) * sy, w: 2 * fe.w * sx, h: 2 * fe.h * sy });
            if (f.ringX0 != null) obs.push({ x: f.ringX0 * sx - 24, y: f.ringY0 * sy - 24, w: 48, h: 48 });
        }
        var chips = S.root.querySelectorAll('.arov-tag, .arov-gauge');
        for (var c = 0; c < chips.length; c++) {
            var b = fullScaleBox(chips[c], chips[c].getBoundingClientRect());
            if (b.width && b.height) obs.push({ x: b.left - rr.left, y: b.top - rr.top, w: b.width, h: b.height });
        }
        // Author-declared keep-clear art (gauge dials, placards, memos): the report
        // button is chrome too — it must not bury a placard any more than a ring.
        for (var kz = 0; kz < KEEPCLEAR.length; kz++) {
            var z = KEEPCLEAR[kz];
            if (z && z.w && z.h) obs.push({ x: z.x * sx, y: z.y * sy, w: z.w * sx, h: z.h * sy });
        }
        function score(cx) {
            var x = cx - bw / 2, y = H * 0.94 - bh, s = 0;
            for (var j = 0; j < obs.length; j++) {
                var o = obs[j];
                var ox = Math.max(0, Math.min(x + bw, o.x + o.w) - Math.max(x, o.x));
                var oy = Math.max(0, Math.min(y + bh, o.y + o.h) - Math.max(y, o.y));
                s += ox * oy;
            }
            return s;
        }
        var slots = [W * 0.5, W - 12 - bw / 2, 12 + bw / 2];
        var best = slots[0], bs = Infinity;
        for (var k = 0; k < slots.length; k++) {
            var sc = score(slots[k]) + k * 0.001;
            if (sc < bs) { bs = sc; best = slots[k]; }
            if (sc < 1) break;
        }
        S.dom.cta.style.left = (best / W * 100).toFixed(2) + '%';
    }

    // A gauge readout is built at scale(.9) and locks to scale(1.0) during its
    // beat (renderFault's entrance), so a box measured at fit()-time under-reads
    // the box the learner actually sees by ~11% — enough for a readout near the
    // frame edge to spill a few px out of frame at its beat, and for a ring that
    // fit() thought was clear to sit on the readout when it scales up. Inflate a
    // measured gauge box to its full-scale size (transform-origin is the element
    // centre, so the real box grows symmetrically). Non-gauge boxes pass through.
    function fullScaleBox(el, b) {
        if (!el.classList || !el.classList.contains('arov-gauge')) return b;
        var gx = (b.width / 0.9 - b.width) / 2, gy = (b.height / 0.9 - b.height) / 2;
        return {
            left: b.left - gx, top: b.top - gy, right: b.right + gx, bottom: b.bottom + gy,
            width: b.width / 0.9, height: b.height / 0.9
        };
    }

    // Keep mark-text chips (.arov-tag) inside the frame and clear of the report CTA.
    // A chip is a fixed-size DOM box pinned to an authored scene coordinate; on a narrow
    // (phone) frame a chip near an edge spills past the scene image, and a chip near the
    // bottom-centre lands under the "Begin inspection report" button at the report beat.
    // We nudge with a margin offset (the authored left/top% stay put) recomputed from
    // scratch every fit() so it never compounds. Chips already clear — e.g. every tourism
    // scene — are not touched.
    /**
     * The box of a piece of chrome, but ONLY while it is really on
     * screen.
     *
     * The guide banner is hidden by animating `opacity` to 0, not by
     * `display:none`, so it keeps a full bounding box the whole time. Treating
     * that box as an obstacle would push chips away from empty space for the
     * entire pinned / report beat, which is its own bug — so visibility is
     * read, not assumed.
     * @private
     */
    function visibleBox(elem) {
        if (!elem) return null;
        var b = elem.getBoundingClientRect();
        if (!b.width || !b.height) return null;
        try {
            var cs = (typeof getComputedStyle === 'function') ? getComputedStyle(elem) : null;
            if (cs) {
                if (cs.display === 'none' || cs.visibility === 'hidden') return null;
                if (parseFloat(cs.opacity) <= 0.05) return null;
            }
        } catch (e) { /* no computed style — fall back to the box */ }
        return b;
    }

    function deconflictTags() {
        if (!S.root) return;
        var tags = S.root.querySelectorAll('.arov-tag, .arov-gauge');
        if (!tags.length) return;
        var rr = S.root.getBoundingClientRect();
        if (!rr.width || !rr.height) return;
        var M = 4, ctaBox = null;
        if (S.dom.cta) { var cb = S.dom.cta.getBoundingClientRect(); if (cb.width && cb.height) ctaBox = cb; }
        // The tutor's speech bubble was in NEITHER avoidance pass.
        //
        // The row reads "Week-0 hotspots overlap the banner text" and points at
        // scenarios-data.js. That is the wrong file twice over: Week-0 renders
        // from js/ar-scenes/week0-ministry-01_*.js anchors (its siblings say in
        // as many words that the data's sceneX/Y is stale), and the defect is
        // not in any coordinate.
        //
        // The tag pass lifted chips off `S.dom.cta` and nothing else; the ring
        // escape below knows about the CTA and the collab nudge. The guide —
        // bottom-left, up to 60% wide — appears in neither. Week-0 is where
        // it showed: `ministry_plant` sits at (150, 650), bottom-left,
        // directly underneath the guide.
        //
        // WHEN THE DEFECT ACTUALLY BITES: the guide is visible only during the
        // scan-in (~4.6 s to INTRO_END); the settled frame hides it (see
        // renderGuide). fit() runs at activation (t = 0, guide still
        // transparent) and on resize/ResizeObserver, so visibleBox() below
        // is null on every fit() except a resize landing inside that window
        // — which is exactly when a chip or ring could sit on the text.
        //
        // Kept as SEPARATE boxes rather than merged into one bounding rect:
        // the CTA is bottom-centre and the guide bottom-left, so their union
        // would span nearly the whole bottom strip and lift chips far higher
        // than anything actually obstructs them.
        var chrome = [];
        if (ctaBox) chrome.push(ctaBox);
        var guideBox = visibleBox(S.dom.guide);
        if (guideBox) chrome.push(guideBox);
        // Authored keep-clear art in viewport px — a chip LIFTED off the CTA must not
        // land on a gauge dial / placard (the same rule the ring escapes follow).
        var sx = (rr.width || 1) / SCENE.width, sy = (rr.height || 1) / SCENE.height, art = [];
        for (var kz = 0; kz < KEEPCLEAR.length; kz++) {
            var z = KEEPCLEAR[kz];
            if (z && z.w && z.h) art.push({ l: rr.left + z.x * sx, t: rr.top + z.y * sy, r: rr.left + (z.x + z.w) * sx, b: rr.top + (z.y + z.h) * sy });
        }
        function onArt(l, t, w, h) {
            for (var ai = 0; ai < art.length; ai++) {
                var zb = art[ai];
                if (Math.min(l + w, zb.r) - Math.max(l, zb.l) > 2 && Math.min(t + h, zb.b) - Math.max(t, zb.t) > 2) return true;
            }
            return false;
        }
        for (var i = 0; i < tags.length; i++) { tags[i].style.marginLeft = '0px'; tags[i].style.marginTop = '0px'; }
        for (var j = 0; j < tags.length; j++) {
            var t = tags[j], b = fullScaleBox(t, t.getBoundingClientRect()), dx = 0, dy = 0;
            if (b.left < rr.left + M) dx = (rr.left + M) - b.left;            // spilling left → pull right
            else if (b.right > rr.right - M) dx = (rr.right - M) - b.right;   // spilling right → pull left
            if (b.top < rr.top + M) dy = (rr.top + M) - b.top;
            else if (b.bottom > rr.bottom - M) dy = (rr.bottom - M) - b.bottom;
            // The FIRST piece of chrome the chip actually sits on.
            // One at a time, using the existing single-obstacle geometry
            // unchanged: the CTA case behaves exactly as before, and the guide
            // now gets the same treatment instead of none.
            var l0 = b.left + dx, r0 = b.right + dx, tp0 = b.top + dy, bt0 = b.bottom + dy;
            var cta_ = null;
            for (var ci = 0; ci < chrome.length; ci++) {
                var ch = chrome[ci];
                if (Math.min(r0, ch.right) - Math.max(l0, ch.left) > 0 &&
                    Math.min(bt0, ch.bottom) - Math.max(tp0, ch.top) > 0) { cta_ = ch; break; }
            }
            if (cta_) {                                                       // lift a chip off it
                var cta = cta_;   // the obstacle the chip hit; NOT the outer box
                var l = b.left + dx, r = b.right + dx, tp = b.top + dy, bt = b.bottom + dy;
                if (Math.min(r, cta.right) - Math.max(l, cta.left) > 0 && Math.min(bt, cta.bottom) - Math.max(tp, cta.top) > 0) {
                    var dyUp = (cta.top - 2) - b.bottom;                      // up to sit just above the CTA…
                    if (b.top + dyUp < rr.top + M) dyUp = (rr.top + M) - b.top; // …but never off the top
                    var bw = b.right - b.left, bh = b.bottom - b.top;
                    if (onArt(l, b.top + dyUp, bw, bh)) {
                        // the lifted chip would bury keep-clear art — slide sideways
                        // past the button instead (nearest side first, in-frame, art-free)
                        var dxL = (cta.left - 4) - b.right, dxR = (cta.right + 4) - b.left;
                        var leftFirst = (l + r) / 2 < (cta.left + cta.right) / 2;
                        var picked = null;
                        var opts = leftFirst ? [dxL, dxR] : [dxR, dxL];
                        for (var oi = 0; oi < opts.length; oi++) {
                            var nl = b.left + opts[oi];
                            if (nl < rr.left + M || nl + bw > rr.right - M) continue;
                            if (onArt(nl, tp, bw, bh)) continue;
                            picked = opts[oi]; break;
                        }
                        if (picked != null) dx = picked; else dy = dyUp;      // no clear side — keep the lift
                    } else dy = dyUp;
                }
            }
            if (dx) t.style.marginLeft = Math.round(dx) + 'px';
            if (dy) t.style.marginTop = Math.round(dy) + 'px';
        }
    }

    // Keep numbered rings clear of the fixed chrome they'd otherwise hide behind:
    // the collaboration nudge (top-centre banner), the report CTA (bottom slot) and
    // the in-world readout chips. All measured (viewport-aware) and re-run on every
    // fit()/resize. Rings recompute from their AUTHORED position, so the pass never
    // compounds; displacement is the minimum that clears the obstacle.
    // Every escape position is ALSO validated against the scene's authored
    // keep-clear art (gauge dials, placards, memos — the KEEPCLEAR boxes the
    // callout solver already routes around): a ring displaced off the chrome
    // must never be parked ON the very content the learner has to read (the
    // field screenshots: the CTA pass lifted ring 1 just above the report
    // button, then the chip pass lifted it again — straight onto the
    // pressure-gauge dial). A final art pass heals rings that would still
    // land on a keep-clear box. Teacher-authored scenes carry no keepClear,
    // so all of the art handling degrades to the plain chrome deconfliction there.
    function deconflictRings() {
        if (!S.root || !S.faults || !S.faults.length) return;
        var rr = S.root.getBoundingClientRect(), W = rr.width, H = rr.height;
        if (!W || !H) return;
        var sx = W / SCENE.width, sy = H / SCENE.height;
        var RH = 20, M = 7, CL = 2 * RH + 4;   // ring half-size + breathing room; CL = centre-to-centre clearance
        // Authored keep-clear art in root px (scaled exactly as placeCTA does).
        var art = [];
        for (var az = 0; az < KEEPCLEAR.length; az++) {
            var z = KEEPCLEAR[az];
            if (z && z.w && z.h) art.push({ l: z.x * sx, t: z.y * sy, r: (z.x + z.w) * sx, b: (z.y + z.h) * sy });
        }
        function artAt(cx, cy) {   // px² of a ring box over keep-clear art at the given centre (≤2px touches ignored)
            var s = 0;
            for (var ai = 0; ai < art.length; ai++) {
                var zb = art[ai];
                var ox = Math.min(cx + RH, zb.r) - Math.max(cx - RH, zb.l);
                var oy = Math.min(cy + RH, zb.b) - Math.max(cy - RH, zb.t);
                if (ox > 2 && oy > 2) s += ox * oy;
            }
            return s;
        }
        // Start every ring from its AUTHORED position (so the pass never compounds across resizes).
        var P = S.faults.filter(function (f) { return f.ringX0 != null && f.dom.hotspot; })
            .map(function (f) { return { f: f, cx: f.ringX0 * sx, cy: f.ringY0 * sy }; });
        function ringBelow(self, cx, cy) {   // the lowest other-ring centre the given position collides with, else null
            var hit = null;
            for (var i = 0; i < P.length; i++) {
                if (P[i] === self) continue;
                if (Math.abs(P[i].cx - cx) < CL && Math.abs(P[i].cy - cy) < CL) hit = (hit == null) ? P[i].cy : Math.max(hit, P[i].cy);
            }
            return hit;
        }
        var collabB = null;   // kept for the proximity-leash pass below
        if (S.dom.collab) {
            var nb = S.dom.collab.getBoundingClientRect();
            var n = collabB = { l: nb.left - rr.left, t: nb.top - rr.top, r: nb.right - rr.left, b: nb.bottom - rr.top };
            P.forEach(function (p) {
                var hitX = (p.cx + RH + M > n.l) && (p.cx - RH - M < n.r);
                var hitY = (p.cy + RH + M > n.t) && (p.cy - RH - M < n.b);
                if (!(hitX && hitY)) return;                  // not under the nudge — leave as authored
                var cy = n.b + RH + M;                         // drop to just below the nudge…
                for (var k = 0; k < P.length; k++) {           // …then past any ring it would land on (bounded)
                    var oc = ringBelow(p, p.cx, cy);
                    if (oc == null) break;
                    cy = oc + CL;
                }
                var lx = n.l - RH - M, rx = n.r + RH + M;
                var sxp = (p.cx - n.l < n.r - p.cx) ? lx : rx, sxq = (sxp === lx) ? rx : lx;
                // prefer an escape that stays inside the frame AND off the keep-clear art…
                if (cy + RH <= H - 2 && !artAt(p.cx, cy)) { p.cy = cy; return; }
                if (sxp - RH >= 2 && sxp + RH <= W - 2 && !artAt(sxp, p.cy)) { p.cx = sxp; return; }
                if (sxq - RH >= 2 && sxq + RH <= W - 2 && !artAt(sxq, p.cy)) { p.cx = sxq; return; }
                // …no art-free spot (cramped frame): fall back to frame-bound-only escapes
                if (cy + RH <= H - 2) { p.cy = cy; return; }   // commit only if it stays inside the frame
                if (sxp - RH >= 2 && sxp + RH <= W - 2) p.cx = sxp;
                else if (lx - RH >= 2) p.cx = lx;
                else if (rx + RH <= W - 2) p.cx = rx;
            });
        }
        // Rings clear of the report CTA: the button appears at the report beat while every
        // ring is still tappable, so a ring in its slot would be buried under it (e.g. a
        // ring offset toward the bottom-centre of the scene). Push the minimum distance up
        // (the CTA hugs the bottom edge), sideways if there is no room above.
        var ctaB = null;   // kept for the art pass below
        if (S.dom.cta) {
            var cb = S.dom.cta.getBoundingClientRect();
            if (cb.width && cb.height) {
                var q = ctaB = { l: cb.left - rr.left, t: cb.top - rr.top, r: cb.right - rr.left, b: cb.bottom - rr.top };
                P.forEach(function (p) {
                    var hitX = (p.cx + RH > q.l) && (p.cx - RH < q.r);
                    var hitY = (p.cy + RH > q.t) && (p.cy - RH < q.b);
                    if (!(hitX && hitY)) return;
                    var up = q.t - RH - M;                       // just above the button
                    var sNear = (p.cx < (q.l + q.r) / 2) ? q.l - RH - M : q.r + RH + M;
                    var sFar = (p.cx < (q.l + q.r) / 2) ? q.r + RH + M : q.l - RH - M;
                    // prefer a landing spot off the keep-clear art (lifting "just above
                    // the button" is exactly what parked ring 1 beside the gauge readout)
                    if (up - RH >= 2 && !artAt(p.cx, up)) { p.cy = up; return; }
                    if (sNear - RH >= 2 && sNear + RH <= W - 2 && !artAt(sNear, p.cy)) { p.cx = sNear; return; }
                    if (sFar - RH >= 2 && sFar + RH <= W - 2 && !artAt(sFar, p.cy)) { p.cx = sFar; return; }
                    if (up - RH >= 2) { p.cy = up; return; }     // no art-free spot — old behaviour
                    if (sNear - RH >= 2 && sNear + RH <= W - 2) p.cx = sNear;
                });
            }
        }
        // Rings clear of the GUIDE BANNER, which the ring pass knew nothing
        // about. It handled the collab nudge and the report CTA; the tutor's
        // speech bubble sits bottom-left at up to 60% width and was never an
        // obstacle, so a ring authored in that corner landed on the teaching
        // text. Week-0 is where it showed: `ministry_plant` is authored at
        // (150, 650) — bottom-left, underneath it.
        //
        // Same shape as the CTA pass above, and the same preference order: up
        // first (the guide hugs the bottom edge), then sideways, art-free
        // landings preferred. visibleBox() rather than a bare rect because the
        // guide is hidden by animating opacity to 0 — it keeps its box while
        // pinned and through the report beat, and treating that as an obstacle
        // would shove rings away from empty space. As in deconflictTags, the
        // guide is only on screen during the scan-in, so the box is null on
        // every fit() except a resize inside that window.
        var gvb = visibleBox(S.dom.guide);
        if (gvb) {
            var gq = { l: gvb.left - rr.left, t: gvb.top - rr.top,
                       r: gvb.right - rr.left, b: gvb.bottom - rr.top };
            P.forEach(function (p) {
                var hitX = (p.cx + RH > gq.l) && (p.cx - RH < gq.r);
                var hitY = (p.cy + RH > gq.t) && (p.cy - RH < gq.b);
                if (!(hitX && hitY)) return;
                var up = gq.t - RH - M;
                var sNear = (p.cx < (gq.l + gq.r) / 2) ? gq.l - RH - M : gq.r + RH + M;
                var sFar = (p.cx < (gq.l + gq.r) / 2) ? gq.r + RH + M : gq.l - RH - M;
                if (up - RH >= 2 && !artAt(p.cx, up)) { p.cy = up; return; }
                if (sNear - RH >= 2 && sNear + RH <= W - 2 && !artAt(sNear, p.cy)) { p.cx = sNear; return; }
                if (sFar - RH >= 2 && sFar + RH <= W - 2 && !artAt(sFar, p.cy)) { p.cx = sFar; return; }
                if (up - RH >= 2) { p.cy = up; return; }
                if (sNear - RH >= 2 && sNear + RH <= W - 2) p.cx = sNear;
            });
        }
        // Rings clear of in-world readout chips (both visible through the whole timeline,
        // and a ring on a chip makes the readout unreadable). Minimum push along the axis
        // of least penetration, kept inside the frame.
        var chips = S.root.querySelectorAll('.arov-tag, .arov-gauge');
        var chipRects = [];   // kept for the art pass below
        for (var ci = 0; ci < chips.length; ci++) {
            var tb = fullScaleBox(chips[ci], chips[ci].getBoundingClientRect());
            if (!tb.width || !tb.height) continue;
            var g = { l: tb.left - rr.left, t: tb.top - rr.top, r: tb.right - rr.left, b: tb.bottom - rr.top };
            chipRects.push(g);
            P.forEach(function (p) {
                var ox = Math.min(p.cx + RH, g.r) - Math.max(p.cx - RH, g.l);
                var oy = Math.min(p.cy + RH, g.b) - Math.max(p.cy - RH, g.t);
                if (ox <= 2 || oy <= 2) return;             // touching is fine; only a real overlap moves a ring
                var nx = (p.cx < (g.l + g.r) / 2) ? g.l - RH - M : g.r + RH + M;
                var ny = (p.cy < (g.t + g.b) / 2) ? g.t - RH - M : g.b + RH + M;
                var fx = (p.cx < (g.l + g.r) / 2) ? g.r + RH + M : g.l - RH - M;   // the chip's far side
                var fy = (p.cy < (g.t + g.b) / 2) ? g.b + RH + M : g.t - RH - M;
                var okX = nx - RH >= 2 && nx + RH <= W - 2;
                var okY = ny - RH >= 2 && ny + RH <= H - 2;
                // Prefer a push whose LANDING spot is off the keep-clear art: minimum
                // push along the axis of least penetration first, then the other axis,
                // then the chip's far side on each (the chip pass is what lifts
                // ring 1 off the "22 bar" readout without putting it on the gauge dial).
                var cands = (ox < oy)
                    ? [[nx, p.cy, okX], [p.cx, ny, okY],
                       [fx, p.cy, fx - RH >= 2 && fx + RH <= W - 2], [p.cx, fy, fy - RH >= 2 && fy + RH <= H - 2]]
                    : [[p.cx, ny, okY], [nx, p.cy, okX],
                       [p.cx, fy, fy - RH >= 2 && fy + RH <= H - 2], [fx, p.cy, fx - RH >= 2 && fx + RH <= W - 2]];
                for (var k = 0; k < cands.length; k++) {
                    if (cands[k][2] && !artAt(cands[k][0], cands[k][1])) { p.cx = cands[k][0]; p.cy = cands[k][1]; return; }
                }
                // No art-free in-frame landing (cramped frame) — old behaviour: push along
                // the axis of least penetration, other axis when that leaves the frame.
                if (ox < oy) { if (okX) p.cx = nx; else if (okY) p.cy = ny; }
                else { if (okY) p.cy = ny; else if (okX) p.cx = nx; }
            });
        }
        // Rings clear of the keep-clear art itself. Scenes author every ring beside its
        // machine (§5d) and a unit gate keeps it that way, but runtime displacement above
        // can only *prefer* art-free spots, and teacher-edited configs may regress — heal
        // any ring still parked on a keep-clear box with the minimum push whose landing
        // is in-frame, art-free and off the chrome/chips already deconflicted above.
        // When no such spot exists (smallest phone frames) the ring stays put — the same
        // graceful floor placeCTA accepts.
        art.forEach(function (zb) {
            P.forEach(function (p) {
                var ox = Math.min(p.cx + RH, zb.r) - Math.max(p.cx - RH, zb.l);
                var oy = Math.min(p.cy + RH, zb.b) - Math.max(p.cy - RH, zb.t);
                if (ox <= 2 || oy <= 2) return;             // touching is fine
                var nx = (p.cx < (zb.l + zb.r) / 2) ? zb.l - RH - M : zb.r + RH + M;
                var ny = (p.cy < (zb.t + zb.b) / 2) ? zb.t - RH - M : zb.b + RH + M;
                var fx = (p.cx < (zb.l + zb.r) / 2) ? zb.r + RH + M : zb.l - RH - M;
                var fy = (p.cy < (zb.t + zb.b) / 2) ? zb.b + RH + M : zb.t - RH - M;
                var clear = function (cx, cy) {
                    if (cx - RH < 2 || cx + RH > W - 2 || cy - RH < 2 || cy + RH > H - 2) return false;
                    if (artAt(cx, cy)) return false;
                    if (ctaB && (cx + RH > ctaB.l) && (cx - RH < ctaB.r) && (cy + RH > ctaB.t) && (cy - RH < ctaB.b)) return false;
                    for (var gi = 0; gi < chipRects.length; gi++) {
                        var gb = chipRects[gi];
                        if (Math.min(cx + RH, gb.r) - Math.max(cx - RH, gb.l) > 2 &&
                            Math.min(cy + RH, gb.b) - Math.max(cy - RH, gb.t) > 2) return false;
                    }
                    // …and not on another ring: a heal that lands on a neighbour just
                    // hands the problem to the ring-ring separation below, which may
                    // shove one of the pair straight back onto the art it escaped.
                    for (var ri = 0; ri < P.length; ri++) {
                        if (P[ri] === p) continue;
                        if (Math.abs(P[ri].cx - cx) < CL && Math.abs(P[ri].cy - cy) < CL) return false;
                    }
                    return true;
                };
                // Minimum push along the axis of least penetration, the other axis,
                // the box's far sides — then the four corners (tiled-card scenes often
                // have a free spot only diagonally past the obstacle's corner).
                var cands = (ox < oy) ? [[nx, p.cy], [p.cx, ny], [fx, p.cy], [p.cx, fy]]
                    : [[p.cx, ny], [nx, p.cy], [p.cx, fy], [fx, p.cy]];
                cands.push([nx, ny], [nx, fy], [fx, ny], [fx, fy]);
                for (var k = 0; k < cands.length; k++) {
                    if (clear(cands[k][0], cands[k][1])) { p.cx = cands[k][0]; p.cy = cands[k][1]; return; }
                }
            });
        });
        // Generic ring-ring separation. A ring BOX is a constant 40px square while
        // its position scales with the frame, so a narrow (phone) viewport can
        // collapse a pair that's clear on desktop. Any two boxes that still overlap
        // are pushed apart along their axis of least penetration, just past clear
        // plus a little breathing room (SEP). The later fault (higher order, higher
        // index) yields, so an earlier fault keeps its authored spot — a per-scene
        // ringOff therefore stays an honoured base position and only the residual
        // collision is healed. Triggered solely on a real box overlap (matching the
        // geometry harness), so pairs already clear are never disturbed. Bounded
        // passes keep it deterministic, and P is rebuilt from authored coords every
        // fit() so the separation never compounds across resizes.
        var BOX = 40, TOL = 2, SEP = 46;
        for (var pass = 0; pass < 4; pass++) {
            var moved = false;
            for (var i = 0; i < P.length; i++) for (var j = i + 1; j < P.length; j++) {
                var a = P[i], b = P[j], dx = b.cx - a.cx, dy = b.cy - a.cy;
                if (!(BOX - Math.abs(dx) > TOL && BOX - Math.abs(dy) > TOL)) continue;   // boxes clear
                // Art-aware yield: the later ring moves when its landing is in-frame,
                // but if that landing sits on keep-clear art and moving the EARLIER
                // ring instead is in-frame and art-free, move that one — separation
                // must not shove a ring back onto the art the passes above cleared.
                if (Math.abs(dx) > Math.abs(dy)) {                  // less overlap on X → separate on X
                    var s = (dx >= 0 ? 1 : -1) * (SEP - Math.abs(dx));
                    var okB = b.cx + s - RH >= 2 && b.cx + s + RH <= W - 2;
                    var okA = a.cx - s - RH >= 2 && a.cx - s + RH <= W - 2;
                    if (okB && artAt(b.cx + s, b.cy) && okA && !artAt(a.cx - s, a.cy)) a.cx -= s;
                    else if (okB) b.cx += s; else a.cx -= s;
                } else {                                            // separate on Y
                    s = (dy >= 0 ? 1 : -1) * (SEP - Math.abs(dy));
                    var okBy = b.cy + s - RH >= 2 && b.cy + s + RH <= H - 2;
                    var okAy = a.cy - s - RH >= 2 && a.cy - s + RH <= H - 2;
                    if (okBy && artAt(b.cx, b.cy + s) && okAy && !artAt(a.cx, a.cy - s)) a.cy -= s;
                    else if (okBy) b.cy += s; else a.cy -= s;
                }
                moved = true;
            }
            if (!moved) break;
        }
        // PROXIMITY LEASH. The passes above each take the FIRST clear escape,
        // and their candidate lists include an obstacle's far side — for a
        // wide obstacle that is the other end of the frame, which is how a
        // ring ended up across the screen from the feature it augments (the
        // numbered ring's whole job is to sit close by its content). After
        // every pass has run, any ring that drifted beyond the leash from its
        // AUTHORED spot searches outward from that spot — nearest radius
        // first — for a landing that is in-frame and clear of the art, the
        // collab nudge, the report CTA, the readout chips, and other rings.
        // Only when nothing nearer is genuinely free does the far position
        // stand (the same graceful floor the passes above accept).
        var LEASH = Math.max(150, Math.min(W, H) * 0.3);
        var leashClear = function (self, cx, cy) {
            if (cx - RH < 2 || cx + RH > W - 2 || cy - RH < 2 || cy + RH > H - 2) return false;
            if (artAt(cx, cy)) return false;
            var boxes = [];
            if (collabB) boxes.push(collabB);
            if (ctaB) boxes.push(ctaB);
            for (var gi = 0; gi < chipRects.length; gi++) boxes.push(chipRects[gi]);
            for (var bi = 0; bi < boxes.length; bi++) {
                var bb = boxes[bi];
                // Same tolerance as the passes above: ≤2px touches are fine.
                var pox = Math.min(cx + RH, bb.r) - Math.max(cx - RH, bb.l);
                var poy = Math.min(cy + RH, bb.b) - Math.max(cy - RH, bb.t);
                if (pox > 2 && poy > 2) return false;
            }
            for (var ri = 0; ri < P.length; ri++) {
                if (P[ri] === self) continue;
                if (Math.abs(P[ri].cx - cx) < CL && Math.abs(P[ri].cy - cy) < CL) return false;
            }
            return true;
        };
        P.forEach(function (p) {
            var ax = p.f.ringX0 * sx, ay = p.f.ringY0 * sy;
            var curD = Math.hypot(p.cx - ax, p.cy - ay);
            if (curD <= LEASH) return;   // already close — leave it
            // Dense outward search: cramped phone frames often have their only
            // free pocket in a diagonal gap a coarse probe would miss. Radii
            // extend past the leash (saturated small frames) up to twice the
            // leash — but never to a radius that would not IMPROVE on the
            // pass's own landing, so the result is the provably nearest free
            // spot or the original one.
            var RADII = [0];
            for (var rv = 46; rv < LEASH * 2; rv += 24) RADII.push(rv);
            var ANGLES = [];
            for (var av = 0; av < 16; av++) ANGLES.push(av * Math.PI / 8);
            for (var di = 0; di < RADII.length; di++) {
                if (RADII[di] >= curD) break;   // cannot improve on the current spot
                for (var ai = 0; ai < ANGLES.length; ai++) {
                    var cx = ax + Math.cos(ANGLES[ai]) * RADII[di];
                    var cy = ay + Math.sin(ANGLES[ai]) * RADII[di];
                    if (leashClear(p, cx, cy)) { p.cx = cx; p.cy = cy; return; }
                    if (RADII[di] === 0) break;   // radius 0 has one candidate
                }
            }
            // nothing nearer the authored spot is free — the pushed position stands
        });
        P.forEach(function (p) {
            p.f.ringX = p.cx / sx; p.f.ringY = p.cy / sy;
            p.f.dom.hotspot.style.left = px(p.f.ringX); p.f.dom.hotspot.style.top = py(p.f.ringY);
        });
    }

    // A label a ring still covers goes to the nearest free place. The ring pass
    // moves rings off the labels, but on a phone's frame, with all of a
    // station's clues shown, its later steps (rings off the art, rings off each
    // other) can bring a ring back onto one, and the label then could not be
    // read. Free means inside the frame, off every ring and off the report
    // button; near the label, a place off the scene's keep-clear art comes
    // first. A label no ring covers is not touched.
    function clearTagsOfRings() {
        if (!S.root || !S.faults || !S.faults.length) return;
        var rr = S.root.getBoundingClientRect(), W = rr.width, H = rr.height;
        if (!W || !H) return;
        var sx = W / SCENE.width, sy = H / SCENE.height, RH = 20, M = 4, NEAR = 60, FAR = 110;
        var rings = S.faults.filter(function (f) { return f.ringX != null && f.dom.hotspot; })
            .map(function (f) { return { l: f.ringX * sx - RH, t: f.ringY * sy - RH, r: f.ringX * sx + RH, b: f.ringY * sy + RH }; });
        var art = KEEPCLEAR.filter(function (z) { return z && z.w && z.h; })
            .map(function (z) { return { l: z.x * sx, t: z.y * sy, r: (z.x + z.w) * sx, b: (z.y + z.h) * sy }; });
        var cb = S.dom.cta ? S.dom.cta.getBoundingClientRect() : null;
        var cta = cb && cb.width && cb.height ? [{ l: cb.left - rr.left, t: cb.top - rr.top, r: cb.right - rr.left, b: cb.bottom - rr.top }] : [];
        function hits(boxes, l, t, w, h, gap) {
            for (var i = 0; i < boxes.length; i++) {
                var o = boxes[i];
                if (Math.min(l + w, o.r) - Math.max(l, o.l) > -gap && Math.min(t + h, o.b) - Math.max(t, o.t) > -gap) return true;
            }
            return false;
        }
        var tags = S.root.querySelectorAll('.arov-tag');
        for (var j = 0; j < tags.length; j++) {
            var b = tags[j].getBoundingClientRect(), l = b.left - rr.left, t = b.top - rr.top;
            // Touching is fine (≤2px), as in the passes above.
            if (!b.width || !b.height || !hits(rings, l, t, b.width, b.height, -2)) continue;
            var best = null, bestAt = Infinity;
            for (var dy = -FAR; dy <= FAR; dy += 5) for (var dx = -FAR; dx <= FAR; dx += 5) {
                var d = Math.hypot(dx, dy), nl = l + dx, nt = t + dy;
                if (d > FAR || nl < M || nt < M || nl + b.width > W - M || nt + b.height > H - M) continue;
                if (hits(rings, nl, nt, b.width, b.height, 2) || hits(cta, nl, nt, b.width, b.height, 0)) continue;
                var at = d + (d <= NEAR && !hits(art, nl, nt, b.width, b.height, 0) ? 0 : FAR);
                if (at < bestAt) { bestAt = at; best = { x: dx, y: dy }; }
            }
            if (!best) continue;
            tags[j].style.marginLeft = Math.round((parseFloat(tags[j].style.marginLeft) || 0) + best.x) + 'px';
            tags[j].style.marginTop = Math.round((parseFloat(tags[j].style.marginTop) || 0) + best.y) + 'px';
        }
    }

    function ensureTarget(ctx) {
        // A scene config may omit targetImg (teacher-authored custom
        // scenes keep their uploaded photo — there is no neutral redraw to
        // swap in). Only swap when a target image is declared.
        if (!TARGET_IMG) return;
        if (ctx.imgEl && ctx.imgEl.getAttribute('src') !== TARGET_IMG) { S._origSrc = ctx.imgEl.getAttribute('src'); ctx.imgEl.src = TARGET_IMG; }
    }

    function deactivate() {
        if (!S.active) return;
        pause();
        if (S.lively) { S.lively.destroy(); S.lively = null; }
        try { if (S._ro) S._ro.disconnect(); } catch (e) { } S._ro = null;
        global.removeEventListener('resize', fit);
        if (S.root && S.root.parentNode) S.root.parentNode.removeChild(S.root);
        // The callout is parented to <body> (not root), so remove it explicitly.
        if (S.dom && S.dom.callout && S.dom.callout.parentNode) S.dom.callout.parentNode.removeChild(S.dom.callout);
        // Camera frame: the nudge sits on the camera's chrome layer, and the
        // background-tap listener on its tap surface.
        if (S.cam) {
            if (S.dom && S.dom.collab && S.dom.collab.parentNode) S.dom.collab.parentNode.removeChild(S.dom.collab);
            if (S.cam.tapEl) S.cam.tapEl.removeEventListener('click', onBackgroundTap);
        }
        S.cam = null; S.awaitLock = false; S.focus = null; S.tapped = false; S.pinFromPanel = null;
        if (S.ctx && S.ctx.wrapperEl) {
            S.ctx.wrapperEl.classList.remove('arov-on');
            // The background-tap listener lives on the wrapper (root is
            // pointer-events:none); the wrapper outlives the overlay, so
            // drop it or re-activation stacks handlers.
            S.ctx.wrapperEl.removeEventListener('click', onBackgroundTap);
        }
        if (S.ctx && S.ctx.imgEl) S.ctx.imgEl.style.filter = '';
        S.active = false; S.root = null; S.dom = {}; S.hotspots = {}; S.faults = []; S.pinned = null; S.pinTs = null; S.ctx = null;
    }

    function setLang(lang) {
        S.lang = lang || 'en';
        // Refresh any bilingual in-world readout tags in place (they're
        // built once with textContent; an already-active scene isn't rebuilt
        // on a language flip, so re-resolve from each tag's stored source).
        if (S.root) {
            S.dom.logged.textContent = S.lang === 'el' ? 'Καταγράφηκε' : 'Logged';
            var tags = S.root.querySelectorAll('.arov-tag');
            for (var i = 0; i < tags.length; i++) {
                var o = tags[i]._i18n;
                if (o && typeof o === 'object') tags[i].textContent = tr(o);
            }
            // Gauge chips carry <br>, so innerHTML — not the tag loop.
            var chips = S.root.querySelectorAll('.arov-gauge .chip');
            for (var ci = 0; ci < chips.length; ci++) {
                var cSrc = chips[ci]._i18n;
                if (cSrc && typeof cSrc === 'object') chips[ci].innerHTML = tr(cSrc);
            }
            // Ring aria-labels were set once at build — a screen-reader
            // student who toggled mid-scene kept hearing the old language.
            if (Array.isArray(S.faults)) {
                S.faults.forEach(function (f) {
                    if (!f || !f.dom || !f.dom.hotspot) return;
                    f.dom.hotspot.setAttribute('aria-label', ringName(f));
                });
            }
            // The nudge wraps differently per language — refresh its text now
            // (render only rewrites it at the report beat) and re-centre it in
            // the letterbox bar with the new height.
            if (S.dom.collab) {
                S.dom.collab.querySelector('.c1').textContent = tr(COLLAB);
                placeNudge();
            }
            // The labels changed width, so the frame is laid out again; the
            // camera's has its readings to put in the new language first (the
            // zoom regions come from the layout).
            if (S.cam) S.faults.forEach(paintDataTag);
            fit();
            if (S.lively) S.lively.setLang(S.lang);
        }
        // Close buttons live outside S.root (the callout is body-parented).
        if (S.dom.callout) {
            var cox = S.dom.callout.querySelector('.cox');
            if (cox) cox.setAttribute('aria-label', S.lang === 'el' ? 'Κλείσιμο' : 'Close');
        }
        if (S.dom.guide) {
            var gx = S.dom.guide.querySelector('.x');
            if (gx) gx.setAttribute('aria-label', S.lang === 'el' ? 'Απόκρυψη οδηγού' : 'Hide guide');
        }
        if (S.active) render(S.pinned ? midOf(byId(S.pinned)) : S.t);
    }
    function prefersReduced() {
        if (document.body && document.body.classList && document.body.classList.contains('scene-still')) return true;
        try { return global.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
    }

    function refreshMotion() {
        var reduced = prefersReduced();
        if (!S.active || S.reduced === reduced) return;
        pause();
        S.reduced = reduced;
        S.root.classList.toggle('arov-reduced', reduced);
        // Keep the open clue and skip the scan when motion resumes.
        S.settled = true; S.introDone = true;
        S.t = S.duration - REPORT + 0.6;
        render(S.pinned ? midOf(byId(S.pinned)) : S.t);
        if (!S.awaitLock) resume();
    }
    function logEvent(name, data) { try { if (global.LA && typeof global.LA.logEvent === 'function') global.LA.logEvent(name, data); } catch (e) { } }

    // Register a scene config at runtime (teacher-authored scenes are
    // synthesised from their customScenes doc rather than shipped as a
    // js/ar-scenes/*.js file). Same shape the built-in files self-register.
    function registerScene(entry) {
        if (!entry || !entry.scenarioId) return;
        var R = (global.AR_SCENES = global.AR_SCENES || {});
        var k = (R[entry.scenarioId] = R[entry.scenarioId] || {});
        if (entry.locationIndex != null) k[entry.locationIndex] = entry;
        if (entry.locationId) k[entry.locationId] = entry;
    }

    global.AROverlay = {
        refreshMotion: refreshMotion,
        maybeActivate: maybeActivate, deactivate: deactivate, setLang: setLang, isGated: isGated, _sceneFor: sceneFor,
        registerScene: registerScene,
        // Camera frame (js/camera-mode.js). Inert unless the active scene was
        // activated with ctx.camera.
        cameraFound: cameraFound, cameraLost: cameraLost, cameraRingScale: cameraRingScale,
        cameraFocus: cameraFocus, cameraPin: cameraPin, cameraParallax: cameraParallax,
        // Whether the last activation took the camera frame (it does not
        // when the role has nothing to draw at the station).
        cameraActive: function () { return !!(S.active && S.cam); },
        _seek: function (t) { if (!S.active) return; S.pinned = null; S.pinTs = null; pause(); S.t = t; render(t); },
        _play: function () { resume(); },
        _state: S
    };
})(typeof window !== 'undefined' ? window : this);
