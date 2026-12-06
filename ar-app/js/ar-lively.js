/**
 * Lively clues (owner's requests of 27 November 2026; every station since 28
 * November 2026).
 *
 * In the camera view the printed station card comes alive. Moving parts are
 * drawn over the printed art, lined up with it: the fan on the card spins, a
 * needle swings to its reading, a display shows its reading, a marker pen runs
 * over the lines of a document a clue is about, the items a clue counts light
 * up one by one, dashes run round an empty place, water ripples, a dimension
 * line measures a span, a phone records, a stamp lands on a record, what
 * thaws drips, a pin marks a place, liquid or vapour runs along its line,
 * flakes fall, dots turn where something is still pending, and the card's own
 * lamps, status lights and clock hands are alive. Each clue moves
 * the way its own label already says it is (the hotspot label and the reading
 * the card carries). Nothing here adds a fact the paper kit lacks, and no
 * effect points from one clue to another: linking the clues is the students'
 * task. A clue with no honest motion keeps its ordinary augmentation.
 *
 * WHERE IT RUNS. Only in the camera view (the overlay's ctx.camera), and only
 * where CameraARConfig.lively() says so: every block in a camera-demo tab
 * (camera-demo.html) unless the demo's "Lively clues" menu is off, or on a
 * local test server with ?lively=on; a student's session, the blocks opened
 * to students (`students: true`): the two Week 0 stations from 27 November
 * 2026 (seam LIVELY-WEEK0), every station from 28 November 2026 (seam
 * LIVELY-ALL). Never in the screen view; ?lively=off turns it off for a tab.
 *
 * WHICH STATIONS. A scene config opts in with a `lively` block, in its scene
 * coordinates (the 1200 x 800 card art):
 *     lively: {
 *         students: true,                               opened to students
 *         fans: [{ x, y, r }],                          the card's fans spin
 *         glows: [{ x, y, rx, ry, color, ... }],        its lamps and lights
 *         clocks: [{ x, y, r, from }],                  its clocks' second hands
 *         visuals: { <hotspot id>: { kind, base, extent, ... } }
 *     }
 * `kind` is one of KINDS below. `base: 'hide'` hides the clue's ordinary
 * augmentation (its reticle or shimmer) where the lively one takes its place;
 * without it the ordinary one stays. `extent` ({ w, h }, half-sizes) is the
 * region the camera view zooms onto when the clue is opened. Every station
 * has a `lively` block; camera-demo.js lists them as LIVELY_STATIONS, and
 * docs/AR_SCENE_PLAYBOOK.md section 5e gives each kind's fields.
 *
 * DRIVEN BY js/ar-overlay.js: attach() once the overlay is built, then every
 * frame fault(f, k) for each clue with its visibility k (0..1, the focused
 * reveal's own), and scene() for the card's own moving parts. Each effect
 * plays its entrance once per station visit, when it first shows. Under
 * prefers-reduced-motion every effect holds a still pose.
 */
(function (global) {
    'use strict';

    var SVGNS = 'http://www.w3.org/2000/svg';
    var KINDS = { dial: true, dust: true, debris: true, strain: true, stamp: true, count: true, screen: true, slot: true, ticket: true, loupe: true, glint: true,
        highlight: true, ripple: true, waves: true, measure: true, drips: true, pin: true, flow: true, flakes: true, pending: true };

    // ── helpers ─────────────────────────────────────────────────────────────
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function outCubic(t) { return 1 - Math.pow(1 - t, 3); }
    function inQuad(t) { return t * t; }
    function outBack(t) { var c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
    function svg(tag, attrs) {
        var n = global.document.createElementNS(SVGNS, tag);
        if (attrs) for (var k in attrs) n.setAttribute(k, String(attrs[k]));
        return n;
    }
    function f1(v) { return (Math.round(v * 10) / 10).toString(); }
    function clock() { return global.performance.now() / 1000; }
    // A small seeded generator: the dust and the leaves fall the same way on
    // every visit and in every test.
    function rng(seed) {
        var s = (seed >>> 0) || 1;
        return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    }
    function tr(o, lang) {
        if (o == null) return '';
        if (typeof o !== 'object') return String(o);
        return lang === 'el' ? (o.el || o.en || '') : (o.en || o.el || '');
    }

    // The dial's needle angle for a value, in SVG degrees (clockwise from +x).
    // A needle stops at its pins, so the value is held to the scale.
    function dialAngle(sp, v) {
        return sp.start + clamp((v - sp.min) / (sp.max - sp.min), 0, 1) * sp.sweep;
    }
    // The stamp's lines: "OVERDUE · 8 MO" reads as "OVERDUE" over "8 MO".
    function stampLines(text) {
        return String(text || '').split(/\s+·\s+/).filter(Boolean).slice(0, 2);
    }
    // A stamp line's type size (scene units), so the longer Greek words fit.
    function stampSize(text, width, max) {
        var n = Math.max(1, String(text || '').length);
        return Math.min(max, (width - 20) / (0.74 * n));
    }

    // ── the fan: the card's fan spins ───────────────────────────────────────
    // The printed blades are covered by the fan's dark disc and drawn again,
    // turning, with a fading trail for the blur; the guard and the hub sit in
    // front and stay still. `blade` is one blade for an 88-unit disc.
    var BLADE = 'M0 0 Q30 -62 70 -42 Q36 -6 0 0 Z';
    function buildFan(sp, layer) {
        var k = (sp.r || 88) / 88, n = sp.blades || 4;
        var g = svg('g', { 'class': 'arov-lv-fan', opacity: 0 });
        g.appendChild(svg('circle', { cx: sp.x, cy: sp.y, r: (sp.r || 88) + 1.5, fill: sp.disc || '#16191c' }));
        var pos = svg('g', { transform: 'translate(' + sp.x + ' ' + sp.y + ')' });
        var rot = svg('g');
        [[0, 1], [-10, 0.42], [-20, 0.2], [-30, 0.09]].forEach(function (tl) {
            var set = svg('g', { transform: 'rotate(' + tl[0] + ')', opacity: tl[1] });
            for (var i = 0; i < n; i++) {
                set.appendChild(svg('path', {
                    d: sp.blade || BLADE, transform: 'rotate(' + (i * 360 / n) + ') scale(' + k + ')',
                    fill: sp.bladeFill || '#2b3137', stroke: tl[0] === 0 ? (sp.bladeEdge || '#111417') : 'none', 'stroke-width': 1
                }));
            }
            rot.appendChild(set);
        });
        pos.appendChild(rot);
        g.appendChild(pos);
        var guard = svg('g', { fill: 'none', stroke: sp.guardStroke || '#9aa2aa', 'stroke-width': 2, opacity: 0.92 });
        (sp.guard || [80, 57, 33]).forEach(function (gr) { guard.appendChild(svg('circle', { cx: sp.x, cy: sp.y, r: gr * k })); });
        var a = 82 * k, d = 56 * k;
        guard.appendChild(svg('path', {
            d: 'M' + sp.x + ' ' + (sp.y - a) + 'V' + (sp.y + a) + 'M' + (sp.x - a) + ' ' + sp.y + 'H' + (sp.x + a) +
                'M' + (sp.x - d) + ' ' + (sp.y - d) + 'L' + (sp.x + d) + ' ' + (sp.y + d) +
                'M' + (sp.x + d) + ' ' + (sp.y - d) + 'L' + (sp.x - d) + ' ' + (sp.y + d)
        }));
        g.appendChild(guard);
        g.appendChild(svg('circle', { cx: sp.x, cy: sp.y, r: 13 * k, fill: '#4a525a', stroke: '#23282d', 'stroke-width': 2 }));
        g.appendChild(svg('circle', { cx: sp.x, cy: sp.y, r: 4 * k, fill: '#8a929a' }));
        layer.appendChild(g);
        return { g: g, rot: rot, rps: sp.rps || 1.4, ramp: 1.2 };
    }
    function renderFan(fx, k, ts, reduced) {
        // Under reduced motion the fan stays the print's own, still.
        if (reduced) { fx.g.setAttribute('opacity', '0'); return; }
        fx.g.setAttribute('opacity', f1(k));
        // It starts up when the card is found: full speed after `ramp` s.
        var turns = ts < fx.ramp ? fx.rps * ts * ts / (2 * fx.ramp) : fx.rps * (ts - fx.ramp / 2);
        fx.rot.setAttribute('transform', 'rotate(' + f1((turns * 360) % 360) + ')');
    }

    // ── dial: the needle swings to its reading ──────────────────────────────
    // The printed needle is covered by a patch of dial face (inside the scale
    // band, which stays the print's), the numerals the patch covers are drawn
    // again, and the needle swings from `from` to `value` with an overshoot,
    // then flutters as a pressure needle does.
    function buildDial(sp, layer) {
        var g = svg('g', { 'class': 'arov-lv-dial', opacity: 0 });
        g.appendChild(svg('circle', { cx: sp.x, cy: sp.y, r: sp.cover, fill: sp.face || '#f4f6f8' }));
        // Each numeral is placed by its group's translate, its text at 0,0:
        // Chromium paints text with large x/y in a 3-D transformed layer (the
        // card's) out of place at a phone's pixel density; a stamp's text,
        // placed this way, lands right.
        (sp.labels || []).forEach(function (l) {
            var lg = svg('g', { transform: 'translate(' + l.x + ' ' + l.y + ')' });
            var t = svg('text', {
                x: 0, y: 0, 'font-family': 'sans-serif', 'font-size': l.size || 9, fill: l.fill || '#333',
                'text-anchor': 'middle', 'font-weight': l.bold ? 'bold' : 'normal'
            });
            t.textContent = l.text;
            lg.appendChild(t);
            g.appendChild(lg);
        });
        var pos = svg('g', { transform: 'translate(' + sp.x + ' ' + sp.y + ')' });
        var rot = svg('g');
        rot.appendChild(svg('line', { x1: 0, y1: 0, x2: sp.needle, y2: 0, stroke: sp.needleColor || '#c0392b', 'stroke-width': 3, 'stroke-linecap': 'round' }));
        pos.appendChild(rot);
        g.appendChild(pos);
        g.appendChild(svg('circle', { cx: sp.x, cy: sp.y, r: 4.5, fill: '#222' }));
        layer.appendChild(g);
        return { g: g, rot: rot };
    }
    function dialValue(sp, ts, reduced) {
        if (reduced) return sp.value;
        var e = clamp(ts / 1.6, 0, 1);
        var v = sp.from + (sp.value - sp.from) * outBack(e);
        // flutter: how far the needle trembles once there, in about half the
        // scale's units (1 as on the 30 bar gauge; 0, a still needle).
        var fl = clamp((ts - 1.6) / 0.6, 0, 1) * (sp.flutter == null ? 1 : sp.flutter);
        return v + fl * (0.35 * Math.sin(ts * 7.3) + 0.18 * Math.sin(ts * 12.7 + 1));
    }
    function renderDial(fx, sp, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        fx.rot.setAttribute('transform', 'rotate(' + f1(dialAngle(sp, dialValue(sp, ts, reduced))) + ')');
    }

    // ── dust: dust settles on a dirty coil ──────────────────────────────────
    // Motes drift in from in front of the card (they shrink as they near the
    // coil) and settle into clumps that stay, while a film of grime builds
    // over the fins. Now and then another mote lands on a clump.
    function buildDust(sp, layer, uid) {
        var r = rng(sp.seed || 7), n = sp.n || 36;
        var g = svg('g', { 'class': 'arov-lv-dust', opacity: 0 });
        var defs = svg('defs'), gid = 'arov-lv-grime-' + uid;
        var lg = svg('linearGradient', { id: gid, x1: 0, x2: 0, y1: 0, y2: 1 });
        lg.appendChild(svg('stop', { offset: 0, 'stop-color': sp.grime || '#5f5140', 'stop-opacity': 0.35 }));
        lg.appendChild(svg('stop', { offset: 1, 'stop-color': sp.grime || '#5f5140', 'stop-opacity': 0.9 }));
        defs.appendChild(lg);
        g.appendChild(defs);
        var grime = svg('rect', { x: sp.x, y: sp.y, width: sp.w, height: sp.h, fill: 'url(#' + gid + ')', opacity: 0 });
        g.appendChild(grime);
        var motes = [];
        for (var i = 0; i < n; i++) {
            var lx = sp.x + 6 + r() * (sp.w - 12), ly = sp.y + 6 + Math.pow(r(), 0.7) * (sp.h - 12);
            var ang = r() * Math.PI * 2, dist = 40 + r() * 70;
            var s = 0.8 + r() * 0.9;
            var clump = svg('g', { transform: 'translate(' + f1(lx) + ' ' + f1(ly) + ') scale(' + s.toFixed(2) + ')', opacity: 0 });
            clump.appendChild(svg('circle', { cx: 0, cy: 0, r: 3.4, fill: '#6f6656' }));
            clump.appendChild(svg('circle', { cx: 2.8, cy: -1.5, r: 2.4, fill: '#8c8270' }));
            clump.appendChild(svg('circle', { cx: -2.4, cy: 1.7, r: 2.2, fill: '#5a5246' }));
            var fly = svg('circle', { cx: 0, cy: 0, r: 2.4, fill: '#cfc5b3', opacity: 0 });
            g.appendChild(clump);
            g.appendChild(fly);
            motes.push({
                clump: clump, fly: fly, lx: lx, ly: ly, s: s,
                sx: lx + Math.cos(ang) * dist, sy: ly + Math.sin(ang) * dist - 20,
                delay: i * (3.2 / n) + r() * 0.4, dur: 1.4 + r() * 0.9, cycle: 5 + r() * 4, sway: (r() - 0.5) * 10
            });
        }
        layer.appendChild(g);
        return { g: g, grime: grime, motes: motes, n: n };
    }
    function placeFly(m, p) {
        var x = m.sx + (m.lx - m.sx) * p + Math.sin(p * Math.PI * 2) * m.sway, y = m.sy + (m.ly - m.sy) * p;
        m.fly.setAttribute('transform', 'translate(' + f1(x) + ' ' + f1(y) + ') scale(' + (2.6 - 1.6 * p).toFixed(2) + ')');
        m.fly.setAttribute('opacity', (0.85 * Math.min(1, p * 4)).toFixed(2));
    }
    function renderDust(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var landed = 0;
        fx.motes.forEach(function (m) {
            if (reduced) { m.clump.setAttribute('opacity', '0.9'); m.fly.setAttribute('opacity', '0'); landed++; return; }
            var tl = ts - m.delay;
            if (tl < 0) { m.clump.setAttribute('opacity', '0'); m.fly.setAttribute('opacity', '0'); return; }
            if (tl < m.dur) { m.clump.setAttribute('opacity', '0'); placeFly(m, tl / m.dur); return; }
            landed++;
            var pop = clamp((tl - m.dur) / 0.25, 0, 1);
            m.clump.setAttribute('opacity', '0.9');
            m.clump.setAttribute('transform', 'translate(' + f1(m.lx) + ' ' + f1(m.ly) + ') scale(' + (m.s * (1.3 - 0.3 * pop)).toFixed(2) + ')');
            var c = (tl - m.dur) % m.cycle, gap = m.cycle - m.dur;
            if (c > gap) placeFly(m, (c - gap) / m.dur); else m.fly.setAttribute('opacity', '0');
        });
        fx.grime.setAttribute('opacity', (0.62 * landed / fx.n).toFixed(3));
    }

    // ── debris: leaves and dirt block a grille ──────────────────────────────
    // Leaves blow in and stick to the grille, tugged by the air the unit
    // draws; dirt lies along its foot; air arrives from below, meets the
    // leaves and turns away.
    var LEAF_COLOURS = ['#9a6b2f', '#7f8a35', '#a8552a', '#6e7a2c', '#b8863b', '#8c4a24'];
    function buildDebris(sp, layer) {
        var r = rng(sp.seed || 3), n = sp.leaves || 9;
        var g = svg('g', { 'class': 'arov-lv-debris', opacity: 0 });
        var dirt = svg('g', { opacity: 0 });
        for (var d = 0; d < 7; d++) {
            dirt.appendChild(svg('ellipse', {
                cx: f1(sp.x + 14 + r() * (sp.w - 28)), cy: f1(sp.y + sp.h - 5 - r() * 9),
                rx: f1(6 + r() * 9), ry: f1(2.5 + r() * 3), fill: d % 2 ? '#6b5638' : '#4a3a26', opacity: 0.92
            }));
        }
        g.appendChild(dirt);
        var leaves = [];
        for (var i = 0; i < n; i++) {
            var L = 13 + r() * 8, W = L * 0.42;
            var x = sp.x + 12 + (i + 0.2 + r() * 0.6) / n * (sp.w - 24), y = sp.y + 9 + r() * (sp.h - 18);
            var rot = -70 + r() * 140, col = LEAF_COLOURS[Math.floor(r() * LEAF_COLOURS.length)];
            var leaf = svg('g', { opacity: 0 });
            leaf.appendChild(svg('path', {
                d: 'M' + f1(-L) + ' 0 Q' + f1(-L / 2) + ' ' + f1(-W) + ' ' + f1(L) + ' 0 Q' + f1(-L / 2) + ' ' + f1(W) + ' ' + f1(-L) + ' 0 Z',
                fill: col, stroke: '#3b2a14', 'stroke-width': 0.8
            }));
            leaf.appendChild(svg('path', { d: 'M' + f1(-L * 1.25) + ' 0 L' + f1(L * 0.8) + ' 0', stroke: '#3b2a14', 'stroke-width': 0.9, opacity: 0.7 }));
            g.appendChild(leaf);
            leaves.push({ el: leaf, x: x, y: y, rot: rot, from: i % 2 ? 1 : -1, delay: i * 0.12, ph: r() * 6.28 });
        }
        var airs = [];
        for (var a = 0; a < 4; a++) {
            var ax = sp.x + sp.w * (0.2 + 0.2 * a);
            var arrow = svg('g', { opacity: 0 });
            arrow.appendChild(svg('path', { d: 'M0 24 L0 4', stroke: sp.air || '#9FC3EE', 'stroke-width': 3.2, 'stroke-linecap': 'round', fill: 'none' }));
            arrow.appendChild(svg('path', { d: 'M0 -5 L-6.5 6 L6.5 6 Z', fill: sp.air || '#9FC3EE' }));
            var curl = svg('path', {
                d: 'M' + f1(ax) + ' ' + f1(sp.y + sp.h + 3) + ' q' + (a % 2 ? 12 : -12) + ' -3 ' + (a % 2 ? 15 : -15) + ' 12',
                fill: 'none', stroke: sp.air || '#9FC3EE', 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0
            });
            g.appendChild(arrow);
            g.appendChild(curl);
            airs.push({ el: arrow, curl: curl, x: ax, phase: a * 0.27 });
        }
        layer.appendChild(g);
        return { g: g, dirt: dirt, leaves: leaves, airs: airs, top: sp.y + sp.h + 4, foot: Math.min(sp.y + sp.h + 66, sp.floor || 796) };
    }
    function renderDebris(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        fx.dirt.setAttribute('opacity', f1(reduced ? 1 : clamp(ts / 0.6, 0, 1)));
        fx.leaves.forEach(function (l) {
            var p = reduced ? 1 : outCubic(clamp((ts - l.delay) / 0.5, 0, 1));
            var x = l.x + l.from * 60 * (1 - p), y = l.y + 40 * (1 - p);
            var rot = l.rot + 90 * (1 - p) + (reduced ? 0 : 5 * Math.sin(ts * 6 + l.ph) * p);
            l.el.setAttribute('opacity', f1(Math.min(1, p * 2)));
            l.el.setAttribute('transform', 'translate(' + f1(x) + ' ' + f1(y) + ') rotate(' + f1(rot) + ')');
        });
        fx.airs.forEach(function (a) {
            if (reduced) {
                a.el.setAttribute('opacity', '0.8');
                a.el.setAttribute('transform', 'translate(' + f1(a.x) + ' ' + f1(fx.top + 4) + ')');
                a.curl.setAttribute('opacity', '0.8');
                return;
            }
            var c = ((ts * 0.9 + a.phase) % 1);
            var rise = clamp(c / 0.7, 0, 1), y = fx.foot - (fx.foot - fx.top) * outCubic(rise);
            a.el.setAttribute('transform', 'translate(' + f1(a.x) + ' ' + f1(y) + ')');
            a.el.setAttribute('opacity', f1(0.85 * Math.min(1, c * 6) * (1 - clamp((c - 0.7) / 0.15, 0, 1))));
            a.curl.setAttribute('opacity', f1(0.85 * clamp((c - 0.66) / 0.1, 0, 1) * (1 - clamp((c - 0.86) / 0.14, 0, 1))));
        });
    }

    // ── strain: a strained machine judders ──────────────────────────────────
    // An outline of the machine's body jolts twice and pauses, a laboured
    // rhythm, with motion marks flicking out on both sides at each jolt.
    function buildStrain(sp, layer) {
        var g = svg('g', { 'class': 'arov-lv-strain', opacity: 0 });
        var body = svg('g');
        body.appendChild(svg('rect', { x: sp.x, y: sp.y, width: sp.w, height: sp.h, rx: sp.rx || 0, fill: '#11151a', opacity: 0.22 }));
        body.appendChild(svg('rect', { x: sp.x, y: sp.y, width: sp.w, height: sp.h, rx: sp.rx || 0, fill: 'none', stroke: sp.color || '#FF7A6B', 'stroke-width': 2.5, opacity: 0.95 }));
        g.appendChild(body);
        var marks = [];
        [-1, 1].forEach(function (side) {
            var cx = side < 0 ? sp.x - 8 : sp.x + sp.w + 8, cy = sp.y + sp.h / 2;
            for (var i = 0; i < 3; i++) {
                var x = cx + side * i * 9, h = sp.h * (0.42 - i * 0.08);
                var m = svg('path', {
                    d: 'M' + f1(x) + ' ' + f1(cy - h) + ' Q' + f1(x + side * 6) + ' ' + f1(cy) + ' ' + f1(x) + ' ' + f1(cy + h),
                    fill: 'none', stroke: sp.color || '#FF7A6B', 'stroke-width': 3.2, 'stroke-linecap': 'round', opacity: 0
                });
                g.appendChild(m);
                marks.push({ el: m, side: side, i: i });
            }
        });
        layer.appendChild(g);
        return { g: g, body: body, marks: marks, beat: sp.beat || 1.05 };
    }
    // The laboured beat: two jolts, then a pause. Returns [shift, flash].
    function judder(ts, beat) {
        var c = ts % beat;
        var j = function (t0, amp) {
            var d = c - t0;
            return d < 0 ? 0 : amp * Math.sin(d * 55) * Math.exp(-d * 13);
        };
        var shift = j(0, 3.4) + j(0.3, 2.2);
        var flash = Math.max(c < 0.22 ? 1 - c / 0.22 : 0, (c >= 0.3 && c < 0.48) ? 0.7 * (1 - (c - 0.3) / 0.18) : 0);
        return [shift, flash];
    }
    function renderStrain(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var jd = reduced ? [0, 0.6] : judder(ts, fx.beat);
        fx.body.setAttribute('transform', 'translate(' + f1(jd[0]) + ' ' + f1(-Math.abs(jd[0]) * 0.3) + ')');
        fx.marks.forEach(function (m) {
            m.el.setAttribute('opacity', f1(jd[1] * (1 - m.i * 0.25)));
            m.el.setAttribute('transform', 'translate(' + f1(m.side * 4 * jd[1]) + ' 0)');
        });
    }

    // ── stamp: an OVERDUE stamp lands on a record ───────────────────────────
    // It falls onto the card (the scale shrinking faster as it nears, like a
    // hand bringing it down), lands with a small bounce and stays.
    function buildStamp(sp, layer, text, lang) {
        var g = svg('g', { 'class': 'arov-lv-stamp', opacity: 0 });
        var inner = svg('g');
        var col = sp.color || '#c62828', w = sp.w, h = sp.h;
        inner.appendChild(svg('rect', { x: -w / 2, y: -h / 2, width: w, height: h, rx: 5, fill: 'rgba(255,255,255,0.18)', stroke: col, 'stroke-width': 3, 'stroke-dasharray': '26 3 9 2' }));
        inner.appendChild(svg('rect', { x: -w / 2 + 4, y: -h / 2 + 4, width: w - 8, height: h - 8, rx: 3, fill: 'none', stroke: col, 'stroke-width': 1.2 }));
        var t1 = svg('text', { x: 0, y: 0, 'text-anchor': 'middle', fill: col, 'font-family': '"Arial Black","Arial",sans-serif', 'font-weight': 900, 'letter-spacing': 0.5 });
        var t2 = svg('text', { x: 0, y: 0, 'text-anchor': 'middle', fill: col, 'font-family': '"Arial Black","Arial",sans-serif', 'font-weight': 900, 'letter-spacing': 0.5 });
        inner.appendChild(t1);
        inner.appendChild(t2);
        g.appendChild(inner);
        layer.appendChild(g);
        var fx = { g: g, inner: inner, t1: t1, t2: t2, src: text, sp: sp };
        paintStamp(fx, lang);
        return fx;
    }
    function paintStamp(fx, lang) {
        var sp = fx.sp, lines = stampLines(tr(fx.src, lang));
        var s1 = stampSize(lines[0], sp.w, 22), s2 = lines[1] ? stampSize(lines[1], sp.w, 13) : 0;
        fx.t1.textContent = lines[0] || '';
        fx.t2.textContent = lines[1] || '';
        fx.t1.setAttribute('font-size', f1(s1));
        fx.t2.setAttribute('font-size', f1(s2));
        // Baselines: one line centred; two lines split around the middle.
        fx.t1.setAttribute('y', f1(lines[1] ? -1 : s1 * 0.36));
        fx.t2.setAttribute('y', f1(s2 * 0.36 + sp.h * 0.27));
    }
    function renderStamp(fx, k, ts, reduced) {
        var sp = fx.sp, p = reduced ? 1 : clamp(ts / 0.32, 0, 1);
        if (p <= 0) { fx.g.setAttribute('opacity', '0'); return; }
        var q = reduced ? 1 : clamp((ts - 0.32) / 0.25, 0, 1);
        var sc = (1 + 1.3 * (1 - inQuad(p))) * (1 - 0.05 * Math.sin(Math.PI * q) * (p >= 1 ? 1 : 0));
        var rot = (sp.rotate || -8) - 10 * (1 - p);
        fx.g.setAttribute('opacity', f1(k * Math.min(1, p * 3) * 0.92));
        fx.inner.setAttribute('transform', 'translate(' + sp.x + ' ' + sp.y + ') rotate(' + f1(rot) + ') scale(' + sc.toFixed(3) + ')');
    }

    // ── count: the items a clue counts light up, one after another ──────────
    // Each item (x, y its centre; w, h; rotate in degrees) gets a frame that
    // lights in turn, with its number beside it (badges), then all together;
    // the count is the clue's own reading ("4 boxes", "5 sections").
    function buildCount(sp, layer) {
        var col = sp.color || '#ffd97a';
        var g = svg('g', { 'class': 'arov-lv-count', opacity: 0 });
        var items = (sp.items || []).map(function (it, i) {
            var ig = svg('g', { transform: 'translate(' + it.x + ' ' + it.y + ') rotate(' + (it.rotate || 0) + ')' });
            var box = svg('rect', { x: f1(-it.w / 2 - 3), y: f1(-it.h / 2 - 3), width: f1(it.w + 6), height: f1(it.h + 6), rx: 3,
                fill: col, 'fill-opacity': 0, stroke: col, 'stroke-width': 2, opacity: 0.3 });
            ig.appendChild(box);
            var badge = null;
            if (sp.badges !== false) {
                // Above the item, or beside it (badgeSide 'left') where items sit close above one another.
                var bpos = sp.badgeSide === 'left' ? f1(-it.w / 2 - 12) + ' 0' : '0 ' + f1(-it.h / 2 - 13);
                badge = svg('g', { transform: 'translate(' + bpos + ')', opacity: 0 });
                badge.appendChild(svg('circle', { cx: 0, cy: 0, r: 7.5, fill: col, stroke: '#1d3043', 'stroke-width': 1.5 }));
                var t = svg('text', { x: 0, y: 3.4, 'text-anchor': 'middle', 'font-family': 'sans-serif', 'font-size': 10, 'font-weight': 'bold', fill: '#1d3043' });
                t.textContent = String(i + 1);
                badge.appendChild(t);
                ig.appendChild(badge);
            }
            g.appendChild(ig);
            return { box: box, badge: badge, ig: ig };
        });
        layer.appendChild(g);
        return { g: g, items: items, step: sp.step || 0.45 };
    }
    function renderCount(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var n = fx.items.length, period = n * fx.step + 1.8, c = reduced ? n * fx.step + 0.1 : ts % period;
        var all = c >= n * fx.step && c < n * fx.step + 1.1;
        fx.items.forEach(function (it, i) {
            var on = all || (c >= i * fx.step && c < i * fx.step + fx.step + 0.15);
            it.box.setAttribute('opacity', on ? '1' : '0.3');
            it.box.setAttribute('fill-opacity', on ? '0.22' : '0');
            if (it.badge) it.badge.setAttribute('opacity', (reduced || c >= i * fx.step) && c < n * fx.step + 1.1 ? '1' : '0');
        });
    }

    // ── screen: a display shows its clue's reading, blinking ────────────────
    // An opaque screen over the printed one (x, y, w, h, rx) with the lines in
    // LCD red (lines: [{ text: {en, el}, size }]); it blinks as an error does.
    function buildScreen(sp, layer, lang) {
        var g = svg('g', { 'class': 'arov-lv-screen', opacity: 0 });
        g.appendChild(svg('rect', { x: sp.x, y: sp.y, width: sp.w, height: sp.h, rx: sp.rx || 4, fill: sp.bg || '#181b22' }));
        var txt = svg('g', {});
        var n = (sp.lines || []).length, lh = sp.h / (n + 1);
        var lines = (sp.lines || []).map(function (l, i) {
            var t = svg('text', { x: f1(sp.x + sp.w / 2), y: f1(sp.y + lh * (i + 1) + (l.size || 12) * 0.35), 'text-anchor': 'middle',
                'font-family': 'ui-monospace,Menlo,Consolas,monospace', 'font-weight': 'bold', 'font-size': l.size || 12, fill: sp.color || '#ff5a4a', 'letter-spacing': 1 });
            txt.appendChild(t);
            return { el: t, src: l.text, size: l.size || 12 };
        });
        g.appendChild(txt);
        layer.appendChild(g);
        // blink: false, a display that only shows its reading (an info clue, not an alarm).
        var fx = { g: g, txt: txt, lines: lines, w: sp.w, steady: sp.blink === false };
        paintScreen(fx, lang);
        return fx;
    }
    function paintScreen(fx, lang) {
        fx.lines.forEach(function (l) {
            var text = tr(l.src, lang);
            l.el.textContent = text;
            // Long words (the Greek) narrow to fit the screen.
            var fit = (fx.w - 10) / (0.62 * Math.max(1, text.length));
            l.el.setAttribute('font-size', f1(Math.min(l.size, fit)));
        });
    }
    function renderScreen(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        fx.txt.setAttribute('opacity', reduced || fx.steady || (ts % 1.15) < 0.85 ? '1' : '0.12');
    }

    // ── slot: dashes run round an empty place ───────────────────────────────
    function buildSlot(sp, layer) {
        var col = sp.color || '#ffd97a';
        var g = svg('g', { 'class': 'arov-lv-slot', opacity: 0 });
        // rotate (degrees, about the place's centre): a place drawn turned on the card.
        if (sp.rotate) g.setAttribute('transform', 'rotate(' + sp.rotate + ' ' + f1(sp.x + sp.w / 2) + ' ' + f1(sp.y + sp.h / 2) + ')');
        var glow = svg('rect', { x: sp.x, y: sp.y, width: sp.w, height: sp.h, rx: sp.rx || 5, fill: col, 'fill-opacity': 0.12 });
        var ants = svg('rect', { x: sp.x, y: sp.y, width: sp.w, height: sp.h, rx: sp.rx || 5, fill: 'none', stroke: col, 'stroke-width': 3.2, 'stroke-dasharray': '8 5' });
        g.appendChild(glow); g.appendChild(ants);
        layer.appendChild(g);
        return { g: g, glow: glow, ants: ants };
    }
    function renderSlot(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        fx.ants.setAttribute('stroke-dashoffset', reduced ? '0' : f1(-(ts * 26) % 13));
        fx.glow.setAttribute('fill-opacity', reduced ? '0.15' : (0.08 + 0.14 * (0.5 + 0.5 * Math.sin(ts * 3))).toFixed(3));
    }

    // ── ticket: a ticket slides out of its slot, with its number ────────────
    // (x, y): the top centre where the ticket hangs; slotY: the slot's lower
    // edge (the ticket shows below it only); text: what it reads.
    function buildTicket(sp, layer, uid) {
        var g = svg('g', { 'class': 'arov-lv-ticket', opacity: 0 });
        var defs = svg('defs'), cid = 'arov-lv-tk-' + uid;
        var cp = svg('clipPath', { id: cid });
        cp.appendChild(svg('rect', { x: sp.x - sp.w * 2, y: sp.slotY, width: sp.w * 4, height: sp.h * 3 }));
        defs.appendChild(cp);
        g.appendChild(defs);
        var clip = svg('g', { 'clip-path': 'url(#' + cid + ')' });
        var tk = svg('g');
        tk.appendChild(svg('rect', { x: -sp.w / 2, y: 0, width: sp.w, height: sp.h, rx: 3, fill: '#fffdf3', stroke: '#cbc4ae', 'stroke-width': 1.8 }));
        tk.appendChild(svg('line', { x1: -sp.w / 2, y1: 8, x2: sp.w / 2, y2: 8, stroke: '#cbc4ae', 'stroke-width': 1.2, 'stroke-dasharray': '3 2' }));
        var t = svg('text', { x: 0, y: 21, 'text-anchor': 'middle', 'font-family': 'ui-monospace,Menlo,Consolas,monospace', 'font-size': 13, 'font-weight': 'bold', fill: '#33261a' });
        t.textContent = sp.text || '';
        tk.appendChild(t);
        clip.appendChild(tk);
        g.appendChild(clip);
        layer.appendChild(g);
        return { g: g, tk: tk, sp: sp };
    }
    function renderTicket(fx, k, ts, reduced) {
        var sp = fx.sp, p = reduced ? 1 : outCubic(clamp((ts - 0.2) / 0.6, 0, 1));
        fx.g.setAttribute('opacity', f1(k));
        var y = sp.y - (sp.h + 6) * (1 - p);
        var swing = reduced ? 0 : (p >= 1 ? 4 * Math.sin((ts - 0.8) * 4) * Math.exp(-(ts - 0.8) * 1.3) + 1.2 * Math.sin(ts * 1.4) : 0);
        fx.tk.setAttribute('transform', 'translate(' + sp.x + ' ' + f1(y) + ') rotate(' + f1((sp.rotate || 0) + swing) + ')');
    }

    // ── loupe: a magnifier shows what is engraved on an item ────────────────
    // A lens (x, y, r) beside the item, a line to it (to: {x, y}), and the
    // engraving inside: the clue's own observation, split at its dash.
    function buildLoupe(sp, layer, src, lang) {
        var g = svg('g', { 'class': 'arov-lv-loupe', opacity: 0 });
        var line = svg('line', { x1: sp.x, y1: sp.y, x2: sp.to.x, y2: sp.to.y, stroke: '#c9a44a', 'stroke-width': 2, 'stroke-dasharray': '4 3' });
        g.appendChild(line);
        var lens = svg('g');
        lens.appendChild(svg('circle', { cx: 0, cy: 0, r: sp.r, fill: '#4a331b', stroke: '#c9a44a', 'stroke-width': 3.5 }));
        lens.appendChild(svg('circle', { cx: 0, cy: 0, r: sp.r - 5, fill: 'none', stroke: '#8f6c40', 'stroke-width': 1.2 }));
        var t1 = svg('text', { x: 0, y: 0, 'text-anchor': 'middle', 'font-family': 'Georgia,serif', 'font-weight': 'bold', fill: '#f2d58a' });
        var t2 = svg('text', { x: 0, y: 0, 'text-anchor': 'middle', 'font-family': 'Georgia,serif', 'font-style': 'italic', fill: '#f2d58a' });
        lens.appendChild(t1); lens.appendChild(t2);
        lens.appendChild(svg('path', { d: 'M' + f1(-sp.r * 0.62) + ' ' + f1(-sp.r * 0.42) + ' A' + f1(sp.r * 0.8) + ' ' + f1(sp.r * 0.8) + ' 0 0 1 ' + f1(-sp.r * 0.1) + ' ' + f1(-sp.r * 0.74),
            fill: 'none', stroke: '#fff', 'stroke-width': 2.5, 'stroke-linecap': 'round', opacity: 0.35 }));
        g.appendChild(lens);
        layer.appendChild(g);
        var fx = { g: g, lens: lens, t1: t1, t2: t2, src: src, sp: sp };
        paintLoupe(fx, lang);
        return fx;
    }
    function loupeLines(text) {
        var clean = String(text || '').replace(/[«»“”"]/g, '').trim();
        var parts = clean.split(/\s+[—–-]\s+/);
        return parts.length > 1 ? [parts[0] + ' —', parts.slice(1).join(' — ')] : [clean, ''];
    }
    function paintLoupe(fx, lang) {
        var r = fx.sp.r, lines = loupeLines(tr(fx.src, lang));
        var s1 = Math.min(12, (2 * r - 14) / (0.66 * Math.max(1, lines[0].length)));
        var s2 = Math.min(10, (2 * r - 10) / (0.52 * Math.max(1, lines[1].length)));
        fx.t1.textContent = lines[0]; fx.t2.textContent = lines[1];
        fx.t1.setAttribute('font-size', f1(s1)); fx.t2.setAttribute('font-size', f1(s2));
        fx.t1.setAttribute('y', f1(lines[1] ? -2 : s1 * 0.35));
        fx.t2.setAttribute('y', f1(s2 + 3));
    }
    function renderLoupe(fx, k, ts, reduced) {
        var sp = fx.sp, p = reduced ? 1 : outCubic(clamp(ts / 0.45, 0, 1));
        fx.g.setAttribute('opacity', f1(k * p));
        var bob = reduced ? 0 : 2 * Math.sin(ts * 1.6);
        fx.lens.setAttribute('transform', 'translate(' + sp.x + ' ' + f1(sp.y + bob) + ') scale(' + (0.6 + 0.4 * p).toFixed(3) + ')');
    }

    // ── glint: twinkles on something new, never touched ─────────────────────
    function buildGlint(sp, layer) {
        var g = svg('g', { 'class': 'arov-lv-glint', opacity: 0 });
        var stars = (sp.points || []).map(function (pt, i) {
            var s = pt.s || 7, q = s * 0.22;
            var st = svg('path', {
                d: 'M0 ' + (-s) + ' L' + q + ' ' + (-q) + ' L' + s + ' 0 L' + q + ' ' + q + ' L0 ' + s + ' L' + (-q) + ' ' + q + ' L' + (-s) + ' 0 L' + (-q) + ' ' + (-q) + ' Z',
                fill: '#fffbe8', opacity: 0
            });
            g.appendChild(st);
            return { el: st, x: pt.x, y: pt.y, ph: i * 1.7 };
        });
        layer.appendChild(g);
        return { g: g, stars: stars };
    }
    function renderGlint(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        fx.stars.forEach(function (st) {
            var v = reduced ? 0.8 : Math.pow(Math.max(0, Math.sin(ts * 2.1 + st.ph)), 4);
            st.el.setAttribute('opacity', v.toFixed(3));
            st.el.setAttribute('transform', 'translate(' + st.x + ' ' + st.y + ') scale(' + (0.4 + 0.6 * v).toFixed(3) + ') rotate(' + (reduced ? 0 : f1(ts * 40 % 90)) + ')');
        });
    }

    // ── highlight: a marker pen runs over the lines a clue is about ─────────
    // Each item (x, y its centre; w, h; rotate in degrees) is swept with a
    // translucent marker stroke from its left end, one after another; the
    // strokes stay a while, breathing, then fade and are drawn again. For
    // the lines of a document, a board or a screen: what the clue is about
    // is marked where the print has it, and nothing is written on it.
    function highlightCycle(n, step) { return n * step + 5.2; }
    // How far item i's stroke has run (0..1) and how strong it is (0..1), at ts.
    function highlightAt(ts, i, n, step, reduced) {
        if (reduced) return [1, 1];
        var period = highlightCycle(n, step), c = ts % period;
        var run = outCubic(clamp((c - i * step) / 0.5, 0, 1));
        var fade = 1 - clamp((c - (period - 0.3)) / 0.3, 0, 1);
        return [run, fade];
    }
    function buildHighlight(sp, layer) {
        var col = sp.color || '#ffe14d';
        var g = svg('g', { 'class': 'arov-lv-highlight', opacity: 0 });
        var items = (sp.items || []).map(function (it) {
            var ig = svg('g', { transform: 'translate(' + it.x + ' ' + it.y + ') rotate(' + (it.rotate || 0) + ')' });
            var r = svg('rect', { x: f1(-it.w / 2), y: f1(-it.h / 2), width: 0, height: f1(it.h), rx: f1(Math.min(3, it.h / 3)), fill: col, opacity: 0.5 });
            ig.appendChild(r);
            g.appendChild(ig);
            return { r: r, w: it.w, ig: ig };
        });
        layer.appendChild(g);
        return { g: g, items: items, step: sp.step || 0.35 };
    }
    function renderHighlight(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var n = fx.items.length, breathe = reduced ? 0.56 : 0.5 + 0.12 * (0.5 + 0.5 * Math.sin(ts * 2.2));
        fx.items.forEach(function (it, i) {
            var at = highlightAt(ts, i, n, fx.step, reduced);
            it.r.setAttribute('width', f1(it.w * at[0]));
            it.r.setAttribute('opacity', (breathe * at[1]).toFixed(3));
        });
    }

    // ── ripple: water on a floor or in a tray, drops landing on it ─────────
    // Rings spread over the water (x, y where the drops land; rx, ry the
    // water's half-sizes), one after another; with `from` ({ x, y }) a drop
    // falls there first from what drips. The water's sheen stays faint.
    // Ring i of n at ts: [scale 0..1, opacity], or null between drops.
    function rippleAt(ts, i, period, drop, reduced) {
        if (reduced) return i === 0 ? [0.6, 0.5] : null;
        var c = ts % period, t0 = (drop ? 0.35 : 0) + i * 0.3;
        var p = (c - t0) / 1.3;
        if (p < 0 || p > 1) return null;
        return [0.15 + 0.85 * outCubic(p), 0.85 * (1 - p)];
    }
    function buildRipple(sp, layer) {
        var col = sp.color || '#d6ecff';
        var g = svg('g', { 'class': 'arov-lv-ripple', opacity: 0 });
        g.appendChild(svg('ellipse', { cx: sp.x, cy: sp.y, rx: sp.rx, ry: sp.ry, fill: col, opacity: 0.16 }));
        var rings = [];
        for (var i = 0; i < (sp.n || 3); i++) {
            var e = svg('ellipse', { cx: sp.x, cy: sp.y, rx: 1, ry: 1, fill: 'none', stroke: col, 'stroke-width': 2.2, opacity: 0 });
            g.appendChild(e);
            rings.push(e);
        }
        var drop = sp.from ? svg('ellipse', { cx: sp.from.x, cy: sp.from.y, rx: 2.6, ry: 3.6, fill: col, opacity: 0 }) : null;
        if (drop) g.appendChild(drop);
        layer.appendChild(g);
        return { g: g, rings: rings, drop: drop, sp: sp, period: sp.period || 2.6 };
    }
    function renderRipple(fx, k, ts, reduced) {
        var sp = fx.sp;
        fx.g.setAttribute('opacity', f1(k));
        fx.rings.forEach(function (e, i) {
            var at = rippleAt(ts, i, fx.period, !!fx.drop, reduced);
            if (!at) { e.setAttribute('opacity', '0'); return; }
            e.setAttribute('rx', f1(sp.rx * at[0]));
            e.setAttribute('ry', f1(sp.ry * at[0]));
            e.setAttribute('opacity', at[1].toFixed(3));
        });
        if (fx.drop && reduced) fx.drop.setAttribute('opacity', '0');
        else if (fx.drop) {
            var c = ts % fx.period, p = clamp(c / 0.35, 0, 1);
            fx.drop.setAttribute('opacity', reduced || c >= 0.35 ? '0' : '0.9');
            fx.drop.setAttribute('cy', f1(sp.from.y + (sp.y - sp.from.y) * inQuad(p)));
            fx.drop.setAttribute('cx', f1(sp.from.x + (sp.x - sp.from.x) * p));
        }
    }

    // ── waves: a device sends out sound (a recording, a ringing phone) ─────
    // Arcs spread from the device (x, y) out to r, toward `dir` degrees (0 to
    // the right, clockwise) over `spread` degrees, on both sides with `both`;
    // with `rec` ({ x, y }) a red dot blinks on it, as on a recorder.
    // Arc i of n at ts: [radius 0..1, opacity], or null.
    function wavesAt(ts, i, n, reduced) {
        if (reduced) return [(i + 1) / (n + 1), 0.6];
        var p = ((ts / 1.6) + i / n) % 1;
        return [0.25 + 0.75 * p, 0.85 * Math.sin(Math.PI * p)];
    }
    function arcPath(x, y, r, dir, spread) {
        var a0 = (dir - spread / 2) * Math.PI / 180, a1 = (dir + spread / 2) * Math.PI / 180;
        return 'M' + f1(x + r * Math.cos(a0)) + ' ' + f1(y + r * Math.sin(a0)) +
            ' A' + f1(r) + ' ' + f1(r) + ' 0 0 1 ' + f1(x + r * Math.cos(a1)) + ' ' + f1(y + r * Math.sin(a1));
    }
    function buildWaves(sp, layer) {
        var col = sp.color || '#9FE0FF';
        var g = svg('g', { 'class': 'arov-lv-waves', opacity: 0 });
        var sides = sp.both ? [sp.dir || 0, (sp.dir || 0) + 180] : [sp.dir || 0];
        var arcs = [];
        for (var i = 0; i < (sp.n || 3); i++) {
            sides.forEach(function (d) {
                var a = svg('path', { d: '', fill: 'none', stroke: col, 'stroke-width': 3, 'stroke-linecap': 'round', opacity: 0 });
                g.appendChild(a);
                arcs.push({ el: a, i: i, dir: d });
            });
        }
        var dot = sp.rec ? svg('circle', { cx: sp.rec.x, cy: sp.rec.y, r: sp.rec.r || 4.5, fill: '#ff3b30', opacity: 0 }) : null;
        if (dot) g.appendChild(dot);
        layer.appendChild(g);
        return { g: g, arcs: arcs, dot: dot, sp: sp, n: sp.n || 3 };
    }
    function renderWaves(fx, k, ts, reduced) {
        var sp = fx.sp;
        fx.g.setAttribute('opacity', f1(k));
        fx.arcs.forEach(function (a) {
            var at = wavesAt(ts, a.i, fx.n, reduced);
            a.el.setAttribute('d', arcPath(sp.x, sp.y, (sp.r0 || 8) + (sp.r - (sp.r0 || 8)) * at[0], a.dir, sp.spread || 70));
            a.el.setAttribute('opacity', at[1].toFixed(3));
        });
        if (fx.dot) fx.dot.setAttribute('opacity', reduced || (ts % 1) < 0.6 ? '0.95' : '0.15');
    }

    // ── measure: a dimension line across what the clue measures ────────────
    // From (x1, y1) to (x2, y2): the line draws out from its middle to both
    // ends, where ticks stand across it, then its dashes run as a tape
    // measure's would; the measured value is the clue's own, on its tag.
    // How far the line has drawn out from its middle (0..1), at ts.
    function measureAt(ts, reduced) { return reduced ? 1 : outCubic(clamp(ts / 0.7, 0, 1)); }
    function buildMeasure(sp, layer) {
        var col = sp.color || '#ffd97a';
        var g = svg('g', { 'class': 'arov-lv-measure', opacity: 0 });
        var dx = sp.x2 - sp.x1, dy = sp.y2 - sp.y1, len = Math.max(1, Math.hypot(dx, dy));
        var nx = -dy / len * 9, ny = dx / len * 9;
        var under = svg('line', { x1: sp.x1, y1: sp.y1, x2: sp.x2, y2: sp.y2, stroke: '#1d2733', 'stroke-width': 5.5, 'stroke-linecap': 'round', opacity: 0.55 });
        var line = svg('line', { x1: sp.x1, y1: sp.y1, x2: sp.x2, y2: sp.y2, stroke: col, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-dasharray': '10 5' });
        var ticks = svg('path', {
            d: 'M' + f1(sp.x1 - nx) + ' ' + f1(sp.y1 - ny) + 'L' + f1(sp.x1 + nx) + ' ' + f1(sp.y1 + ny) +
                'M' + f1(sp.x2 - nx) + ' ' + f1(sp.y2 - ny) + 'L' + f1(sp.x2 + nx) + ' ' + f1(sp.y2 + ny),
            stroke: col, 'stroke-width': 3.2, 'stroke-linecap': 'round', fill: 'none', opacity: 0
        });
        g.appendChild(under); g.appendChild(line); g.appendChild(ticks);
        layer.appendChild(g);
        return { g: g, under: under, line: line, ticks: ticks, sp: sp };
    }
    function renderMeasure(fx, k, ts, reduced) {
        var sp = fx.sp, p = measureAt(ts, reduced), mx = (sp.x1 + sp.x2) / 2, my = (sp.y1 + sp.y2) / 2;
        fx.g.setAttribute('opacity', f1(k));
        [fx.under, fx.line].forEach(function (l) {
            l.setAttribute('x1', f1(mx + (sp.x1 - mx) * p)); l.setAttribute('y1', f1(my + (sp.y1 - my) * p));
            l.setAttribute('x2', f1(mx + (sp.x2 - mx) * p)); l.setAttribute('y2', f1(my + (sp.y2 - my) * p));
        });
        fx.ticks.setAttribute('opacity', p >= 1 ? '1' : '0');
        fx.line.setAttribute('stroke-dashoffset', reduced ? '0' : f1(-(ts * 18) % 15));
    }

    // ── drips: what thaws drips ─────────────────────────────────────────────
    // Under each point ({ x, y, len, color }) a drop swells and falls len
    // units, one point after another, the drop in its own colour (melted ice
    // cream, wet cardboard). [radius, fall 0..1, opacity] of point i at ts.
    function dripAt(ts, i, n, period, reduced) {
        if (reduced) return [2.2, 0, 0.8];
        var c = ((ts + i * (period / Math.max(1, n)) * 0.73) % period + period) % period;
        if (c < 0.9) return [0.6 + 2 * (c / 0.9), 0, 0.9];
        if (c < 1.4) {
            var p = (c - 0.9) / 0.5;
            return [2.6, p * p, 0.9 * (1 - clamp((p - 0.7) / 0.3, 0, 1))];
        }
        return [0, 0, 0];
    }
    function buildDrips(sp, layer) {
        var g = svg('g', { 'class': 'arov-lv-drips', opacity: 0 });
        var drops = (sp.points || []).map(function (pt) {
            var e = svg('ellipse', { cx: pt.x, cy: pt.y, rx: 2, ry: 2.6, fill: pt.color || sp.color || '#dfe9f0', stroke: 'rgba(0,0,0,0.3)', 'stroke-width': 0.6, opacity: 0 });
            g.appendChild(e);
            return { el: e, pt: pt };
        });
        layer.appendChild(g);
        return { g: g, drops: drops, period: sp.period || 2.2 };
    }
    function renderDrips(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var n = fx.drops.length;
        fx.drops.forEach(function (d, i) {
            var at = dripAt(ts, i, n, fx.period, reduced);
            d.el.setAttribute('rx', f1(at[0] * 0.8));
            d.el.setAttribute('ry', f1(at[0] * (1 + 0.4 * at[1])));
            d.el.setAttribute('cy', f1(d.pt.y + at[0] + (d.pt.len || 16) * at[1]));
            d.el.setAttribute('opacity', at[0] > 0 ? f1(at[2]) : '0');
        });
    }

    // ── pin: a place the clue notes ─────────────────────────────────────────
    // A map pin drops onto the place (its tip at x, y; head r, height h) and
    // bobs gently there. [landed 0..1, bob] at ts.
    function pinAt(ts, reduced) {
        if (reduced) return [1, 0];
        var p = clamp(ts / 0.5, 0, 1);
        return [outBack(p), ts > 0.5 ? Math.sin((ts - 0.5) * 3) * 2.2 : 0];
    }
    function buildPin(sp, layer) {
        var col = sp.color || '#2a7fd6', r = sp.r || 9, h = sp.h || 26, cy = -h + r;
        var g = svg('g', { 'class': 'arov-lv-pin', opacity: 0 });
        var shadow = svg('ellipse', { cx: sp.x, cy: sp.y, rx: f1(r * 0.7), ry: f1(r * 0.25), fill: '#000', opacity: 0.25 });
        var body = svg('g');
        body.appendChild(svg('path', {
            d: 'M0 0 C' + f1(-r * 0.35) + ' ' + f1(-h * 0.45) + ' ' + f1(-r) + ' ' + f1(cy + r * 0.1) + ' ' + f1(-r) + ' ' + f1(cy) +
                ' A' + r + ' ' + r + ' 0 1 1 ' + r + ' ' + f1(cy) +
                ' C' + r + ' ' + f1(cy + r * 0.1) + ' ' + f1(r * 0.35) + ' ' + f1(-h * 0.45) + ' 0 0 Z',
            fill: col, stroke: '#10243a', 'stroke-width': 1.2
        }));
        body.appendChild(svg('circle', { cx: 0, cy: f1(cy), r: f1(r * 0.42), fill: '#fff' }));
        g.appendChild(shadow);
        g.appendChild(body);
        layer.appendChild(g);
        return { g: g, body: body, shadow: shadow, sp: sp };
    }
    function renderPin(fx, k, ts, reduced) {
        var at = pinAt(ts, reduced), sp = fx.sp;
        fx.g.setAttribute('opacity', f1(k * Math.min(1, reduced ? 1 : ts / 0.15)));
        var lift = (1 - at[0]) * 40 + Math.abs(at[1]);
        fx.body.setAttribute('transform', 'translate(' + sp.x + ' ' + f1(sp.y - lift) + ')');
        fx.shadow.setAttribute('opacity', (0.25 * (1 - Math.min(1, lift / 30))).toFixed(3));
    }

    // ── flow: what runs along a pipe or a hose ─────────────────────────────
    // Dashes run along the line through `path` ([x, y] pairs) from its first
    // point toward its last and end there: liquid arriving at a valve that
    // lets nothing through, vapour leaving a cylinder by its top valve.
    function flowOffset(ts, speed, reduced) { return reduced ? 0 : -(ts * (speed || 36)) % 16; }
    function buildFlow(sp, layer) {
        var d = 'M' + sp.path.map(function (p) { return f1(p[0]) + ' ' + f1(p[1]); }).join(' L');
        var g = svg('g', { 'class': 'arov-lv-flow', opacity: 0 });
        var w = sp.width || 3.2;
        var under = svg('path', { d: d, fill: 'none', stroke: '#10202e', 'stroke-width': f1(w + 2.4), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': '7 9', opacity: 0.4 });
        var over = svg('path', { d: d, fill: 'none', stroke: sp.color || '#9FE0FF', 'stroke-width': f1(w), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': '7 9' });
        g.appendChild(under);
        g.appendChild(over);
        layer.appendChild(g);
        return { g: g, under: under, over: over, speed: sp.speed };
    }
    function renderFlow(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var o = f1(flowOffset(ts, fx.speed, reduced));
        fx.under.setAttribute('stroke-dashoffset', o);
        fx.over.setAttribute('stroke-dashoffset', o);
    }

    // ── flakes: what flakes off falls ───────────────────────────────────────
    // Dark flakes (n) come off the item's lower edge (x to x + w at y) and
    // fall `fall` units, tumbling and fading, one after another. [fall 0..1,
    // opacity, turn] of flake i at ts, or null while it waits.
    function flakeAt(ts, i, n, reduced) {
        if (reduced) return null;
        var period = 2.4, p = (((ts + i * period / Math.max(1, n)) % period) / 1.6);
        if (p > 1) return null;
        return [p, 0.95 * (1 - p), p * 220 * (i % 2 ? 1 : -1)];
    }
    function buildFlakes(sp, layer) {
        var r = rng(sp.seed || 11), n = sp.n || 6;
        var g = svg('g', { 'class': 'arov-lv-flakes', opacity: 0 });
        var flakes = [];
        for (var i = 0; i < n; i++) {
            var s = 1.6 + r() * 1.8;
            var e = svg('path', { d: 'M' + f1(-s) + ' 0 L0 ' + f1(-s * 0.6) + ' L' + f1(s) + ' ' + f1(s * 0.3) + ' L' + f1(s * 0.2) + ' ' + f1(s * 0.8) + ' Z', fill: sp.color || '#1c140c', opacity: 0 });
            g.appendChild(e);
            flakes.push({ el: e, x: sp.x + r() * sp.w, y: sp.y, drift: (r() - 0.5) * 14 });
        }
        layer.appendChild(g);
        return { g: g, flakes: flakes, fall: sp.fall || 30 };
    }
    function renderFlakes(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var n = fx.flakes.length;
        fx.flakes.forEach(function (fl, i) {
            var at = flakeAt(ts, i, n, reduced);
            if (!at) {
                // Waiting (or under reduced motion, a few hang still under the item).
                fl.el.setAttribute('opacity', reduced && i < 3 ? '0.8' : '0');
                fl.el.setAttribute('transform', 'translate(' + f1(fl.x) + ' ' + f1(fl.y + (reduced ? 4 + 3 * i : 0)) + ')');
                return;
            }
            fl.el.setAttribute('opacity', at[1].toFixed(3));
            fl.el.setAttribute('transform', 'translate(' + f1(fl.x + fl.drift * at[0]) + ' ' + f1(fl.y + fx.fall * at[0] * at[0]) + ') rotate(' + f1(at[2]) + ')');
        });
    }

    // ── pending: what is still to be done ───────────────────────────────────
    // A ring of eight dots (x, y, r) where a bright dot runs round, as a page
    // waiting on something: a check not yet made, arrangements not yet in
    // place. The head dot's index at ts.
    function pendingStep(ts, n, reduced) { return reduced ? 0 : Math.floor(ts * 8) % n; }
    function buildPending(sp, layer) {
        var col = sp.color || '#ffd97a', n = 8, r = sp.r || 10;
        var g = svg('g', { 'class': 'arov-lv-pending', opacity: 0 });
        g.appendChild(svg('circle', { cx: sp.x, cy: sp.y, r: f1(r + 4), fill: sp.bg || 'rgba(16,22,30,0.6)' }));
        var dots = [];
        for (var i = 0; i < n; i++) {
            var a = i / n * Math.PI * 2 - Math.PI / 2;
            var dot = svg('circle', { cx: f1(sp.x + r * Math.cos(a)), cy: f1(sp.y + r * Math.sin(a)), r: f1(Math.max(1.4, r * 0.2)), fill: col, opacity: 0.25 });
            g.appendChild(dot);
            dots.push(dot);
        }
        layer.appendChild(g);
        return { g: g, dots: dots };
    }
    function renderPending(fx, k, ts, reduced) {
        fx.g.setAttribute('opacity', f1(k));
        var n = fx.dots.length, head = pendingStep(ts, n, reduced);
        fx.dots.forEach(function (dot, i) {
            var age = (head - i + n) % n;
            dot.setAttribute('opacity', reduced ? '0.7' : (age === 0 ? '1' : age === 1 ? '0.7' : age === 2 ? '0.45' : '0.22'));
        });
    }

    // ── clocks: the card's clock keeps ticking ─────────────────────────────
    // A thin second hand (x, y the clock's centre; r its length) ticks round
    // once a minute from `from` seconds past, over the printed hands, which
    // stay at the time the card shows.
    function clockAngle(ts, from, reduced) {
        return (((from || 0) + (reduced ? 0 : Math.floor(ts))) % 60) * 6;
    }
    function buildClock(sp, layer) {
        var col = sp.color || '#e0463a';
        var g = svg('g', { 'class': 'arov-lv-clock', opacity: 0 });
        var pos = svg('g', { transform: 'translate(' + sp.x + ' ' + sp.y + ')' });
        var rot = svg('g');
        rot.appendChild(svg('line', { x1: 0, y1: f1(sp.r * 0.22), x2: 0, y2: f1(-sp.r), stroke: col, 'stroke-width': 1.6, 'stroke-linecap': 'round' }));
        rot.appendChild(svg('circle', { cx: 0, cy: 0, r: 2.6, fill: col }));
        pos.appendChild(rot);
        g.appendChild(pos);
        layer.appendChild(g);
        return { g: g, rot: rot, sp: sp };
    }
    function renderClock(fx, ts, reduced) {
        fx.g.setAttribute('opacity', '1');
        fx.rot.setAttribute('transform', 'rotate(' + clockAngle(ts, fx.sp.from, reduced) + ')');
    }

    // ── glows: the card's own lights (lamps, an indicator), softly alive ────
    function buildGlow(sp, layer, uid) {
        var gid = 'arov-lv-glow-' + uid;
        var defs = svg('defs'), rg = svg('radialGradient', { id: gid });
        rg.appendChild(svg('stop', { offset: 0, 'stop-color': sp.color || '#ffe9a8', 'stop-opacity': 1 }));
        rg.appendChild(svg('stop', { offset: 1, 'stop-color': sp.color || '#ffe9a8', 'stop-opacity': 0 }));
        defs.appendChild(rg);
        var g = svg('g', { 'class': 'arov-lv-glow', opacity: 0 });
        g.appendChild(defs);
        g.appendChild(svg('ellipse', { cx: sp.x, cy: sp.y, rx: sp.rx, ry: sp.ry || sp.rx, fill: 'url(#' + gid + ')' }));
        layer.appendChild(g);
        return { g: g, sp: sp };
    }
    function renderGlow(fx, ts, reduced) {
        var sp = fx.sp, lo = sp.min == null ? 0.15 : sp.min, hi = sp.max == null ? 0.4 : sp.max;
        var v = reduced ? (lo + hi) / 2 : (sp.blink ? ((ts % (sp.period || 1.2)) < (sp.period || 1.2) * 0.55 ? hi : lo)
            : lo + (hi - lo) * (0.5 + 0.5 * Math.sin(ts * 2 * Math.PI / (sp.period || 3) + (sp.phase || 0))));
        fx.g.setAttribute('opacity', v.toFixed(3));
    }

    // The point halfway along a line through [x, y] points.
    function pathMiddle(path) {
        var len = 0, i;
        for (i = 1; i < path.length; i++) len += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
        var half = len / 2;
        for (i = 1; i < path.length; i++) {
            var a = path[i - 1], b = path[i], s = Math.hypot(b[0] - a[0], b[1] - a[1]);
            if (s >= half && s > 0) return { x: a[0] + (b[0] - a[0]) * half / s, y: a[1] + (b[1] - a[1]) * half / s };
            half -= s;
        }
        return { x: path[path.length - 1][0], y: path[path.length - 1][1] };
    }

    // ── where each moving piece of an effect stands ─────────────────────────
    // The camera view's 3D room moves each piece with its clue's surface where
    // the piece stands (js/ar-overlay.js, cameraParallax): a marker's or a
    // count's items one by one (on a paper lying on the floor, the floor
    // recedes under them), any other effect whole, by its centre.
    function piecePoints(sp) {
        if (sp.items) return sp.items.map(function (it) { return { x: it.x, y: it.y }; });
        if (sp.points && sp.points.length) {
            var sx = 0, sy = 0;
            sp.points.forEach(function (p) { sx += p.x; sy += p.y; });
            return [{ x: sx / sp.points.length, y: sy / sp.points.length }];
        }
        if (sp.kind === 'measure') return [{ x: (sp.x1 + sp.x2) / 2, y: (sp.y1 + sp.y2) / 2 }];
        if (sp.kind === 'ticket') return [{ x: sp.x, y: sp.y + sp.h / 2 }];
        // A flow by the point halfway along its line; flakes by the edge they come off.
        if (sp.kind === 'flow') return [pathMiddle(sp.path)];
        if (sp.kind === 'flakes') return [{ x: sp.x + sp.w / 2, y: sp.y }];
        if (sp.w != null && sp.kind !== 'stamp') return [{ x: sp.x + sp.w / 2, y: sp.y + sp.h / 2 }];
        return [{ x: sp.x, y: sp.y }];
    }

    // ── base augmentation: hide it where the lively one takes its place ─────
    var KEEP = { hotspot: true, data: true, gauge: true, val: true };
    function hideNode(n) {
        if (!n || typeof n !== 'object') return;
        if (Array.isArray(n)) { n.forEach(function (x) { hideNode(x && (x.g || x.el) ? (x.g || x.el) : x); }); return; }
        if (typeof n.setAttribute === 'function') n.setAttribute('display', 'none');
        if (n.style) n.style.display = 'none';
    }
    function hideBase(f) {
        var d = f.dom || {};
        Object.keys(d).forEach(function (key) { if (!KEEP[key]) hideNode(d[key]); });
    }

    function injectStyles() {
        var doc = global.document;
        if (!doc || !doc.head || (doc.getElementById && doc.getElementById('arov-lv-styles'))) return;
        var s = doc.createElement('style');
        s.id = 'arov-lv-styles';
        // The overlay draws its own strokes at a fixed width on screen; the
        // lively parts are the card's own, so their strokes scale with it.
        s.textContent = '.arov-vec .arov-lv,.arov-vec .arov-lv *{vector-effect:none}';
        doc.head.appendChild(s);
    }

    // ── attach ──────────────────────────────────────────────────────────────
    var uidSeq = 0;
    /**
     * opts: { scene (the scene config), faults (the overlay's clue list),
     *         vec (the overlay's SVG layer), reduced, lang }
     * Returns null when the scene has nothing lively; else the controller the
     * overlay drives: fault(f, k), scene(), setLang(lang), destroy().
     */
    function attach(opts) {
        var cfg = opts && opts.scene && opts.scene.lively;
        if (!cfg || !opts.vec || !global.document) return null;
        injectStyles();
        var vec = opts.vec, reduced = !!opts.reduced, lang = opts.lang || 'en', uid = ++uidSeq;
        var under = svg('g', { 'class': 'arov-lv arov-lv-under' });
        var over = svg('g', { 'class': 'arov-lv arov-lv-over' });
        // The card's own moving parts go under every augmentation, the clues'
        // lively effects over their ordinary ones.
        if (typeof vec.insertBefore === 'function' && vec.firstChild) vec.insertBefore(under, vec.firstChild);
        else vec.appendChild(under);
        vec.appendChild(over);

        var fans = (cfg.fans || []).map(function (sp) { return { fx: buildFan(sp, under), sp: sp, since: null }; });
        var glows = (cfg.glows || []).map(function (sp, i) { return { fx: buildGlow(sp, under, uid + '-g' + i), sp: sp, since: null }; });
        var clocks = (cfg.clocks || []).map(function (sp) { return { fx: buildClock(sp, under), sp: sp, since: null }; });
        var byId = {};
        (opts.faults || []).forEach(function (f) {
            var sp = cfg.visuals && cfg.visuals[f.id];
            if (!sp || !KINDS[sp.kind]) return;
            var fx;
            if (sp.kind === 'dial') fx = buildDial(sp, over);
            else if (sp.kind === 'dust') fx = buildDust(sp, over, uid + '-' + f.n);
            else if (sp.kind === 'debris') fx = buildDebris(sp, over);
            else if (sp.kind === 'strain') fx = buildStrain(sp, over);
            else if (sp.kind === 'count') fx = buildCount(sp, over);
            else if (sp.kind === 'screen') fx = buildScreen(sp, over, lang);
            else if (sp.kind === 'slot') fx = buildSlot(sp, over);
            else if (sp.kind === 'ticket') fx = buildTicket(sp, over, uid + '-' + f.n);
            else if (sp.kind === 'loupe') fx = buildLoupe(sp, over, sp.text || f.observed, lang);
            else if (sp.kind === 'glint') fx = buildGlint(sp, over);
            else if (sp.kind === 'highlight') fx = buildHighlight(sp, over);
            else if (sp.kind === 'ripple') fx = buildRipple(sp, over);
            else if (sp.kind === 'waves') fx = buildWaves(sp, over);
            else if (sp.kind === 'measure') fx = buildMeasure(sp, over);
            else if (sp.kind === 'drips') fx = buildDrips(sp, over);
            else if (sp.kind === 'pin') fx = buildPin(sp, over);
            else if (sp.kind === 'flow') fx = buildFlow(sp, over);
            else if (sp.kind === 'flakes') fx = buildFlakes(sp, over);
            else if (sp.kind === 'pending') fx = buildPending(sp, over);
            else fx = buildStamp(sp, over, sp.text || (f.mark && f.mark.text) || f.reading, lang);
            if (sp.base === 'hide') hideBase(f);
            if (sp.extent) f.livelyExtent = { w: sp.extent.w, h: sp.extent.h };
            byId[f.id] = { sp: sp, fx: fx, since: null };
        });

        function since(item, k) {
            // Once per station visit: an effect's entrance plays the first
            // time it shows and is not replayed when a clue is closed.
            if (k > 0 && item.since == null) item.since = clock();
            return item.since == null ? 0 : clock() - item.since;
        }
        return {
            kinds: Object.keys(byId).map(function (id) { return byId[id].sp.kind; }),
            fault: function (f, k) {
                var it = byId[f.id];
                if (!it) return;
                var ts = since(it, k), sp = it.sp;
                if (sp.kind === 'dial') renderDial(it.fx, sp, k, ts, reduced);
                else if (sp.kind === 'dust') renderDust(it.fx, k, ts, reduced);
                else if (sp.kind === 'debris') renderDebris(it.fx, k, ts, reduced);
                else if (sp.kind === 'strain') renderStrain(it.fx, k, ts, reduced);
                else if (sp.kind === 'count') renderCount(it.fx, k, ts, reduced);
                else if (sp.kind === 'screen') renderScreen(it.fx, k, ts, reduced);
                else if (sp.kind === 'slot') renderSlot(it.fx, k, ts, reduced);
                else if (sp.kind === 'ticket') renderTicket(it.fx, k, ts, reduced);
                else if (sp.kind === 'loupe') renderLoupe(it.fx, k, ts, reduced);
                else if (sp.kind === 'glint') renderGlint(it.fx, k, ts, reduced);
                else if (sp.kind === 'highlight') renderHighlight(it.fx, k, ts, reduced);
                else if (sp.kind === 'ripple') renderRipple(it.fx, k, ts, reduced);
                else if (sp.kind === 'waves') renderWaves(it.fx, k, ts, reduced);
                else if (sp.kind === 'measure') renderMeasure(it.fx, k, ts, reduced);
                else if (sp.kind === 'drips') renderDrips(it.fx, k, ts, reduced);
                else if (sp.kind === 'pin') renderPin(it.fx, k, ts, reduced);
                else if (sp.kind === 'flow') renderFlow(it.fx, k, ts, reduced);
                else if (sp.kind === 'flakes') renderFlakes(it.fx, k, ts, reduced);
                else if (sp.kind === 'pending') renderPending(it.fx, k, ts, reduced);
                else renderStamp(it.fx, k, ts, reduced);
            },
            scene: function () {
                fans.forEach(function (fan) { renderFan(fan.fx, 1, since(fan, 1), reduced); });
                glows.forEach(function (gl) { renderGlow(gl.fx, since(gl, 1), reduced); });
                clocks.forEach(function (ck) { renderClock(ck.fx, since(ck, 1), reduced); });
            },
            // The camera view's 3D room (js/ar-depth.js, through the
            // overlay's cameraParallax) moves a clue's effect with its item:
            // each piece ({ node, x, y }) with the clue's surface at x, y,
            itemNodes: function (id) {
                var it = byId[id];
                if (!it || !it.fx || !it.fx.g) return [];
                var pts = piecePoints(it.sp);
                if (it.sp.items && it.fx.items && it.fx.items.length === pts.length) {
                    return it.fx.items.map(function (x, i) { return { node: x.ig, x: pts[i].x, y: pts[i].y }; });
                }
                return [{ node: it.fx.g, x: pts[0].x, y: pts[0].y }];
            },
            // and the card's own moving parts with what they sit on.
            sceneNodes: function () {
                return fans.concat(glows, clocks).map(function (x) { return { node: x.fx.g, x: x.sp.x, y: x.sp.y }; });
            },
            setLang: function (l) {
                lang = l || 'en';
                Object.keys(byId).forEach(function (id) {
                    var it = byId[id];
                    if (it.sp.kind === 'stamp') paintStamp(it.fx, lang);
                    else if (it.sp.kind === 'screen') paintScreen(it.fx, lang);
                    else if (it.sp.kind === 'loupe') paintLoupe(it.fx, lang);
                });
            },
            destroy: function () {
                [under, over].forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
                byId = {}; fans = []; glows = []; clocks = [];
            }
        };
    }

    var api = {
        attach: attach,
        KINDS: KINDS,
        // The pure parts, for the unit tests.
        _logic: { dialAngle: dialAngle, dialValue: dialValue, stampLines: stampLines, stampSize: stampSize, judder: judder, rng: rng, loupeLines: loupeLines,
            highlightAt: highlightAt, highlightCycle: highlightCycle, rippleAt: rippleAt, wavesAt: wavesAt, arcPath: arcPath, measureAt: measureAt,
            clockAngle: clockAngle, piecePoints: piecePoints, pathMiddle: pathMiddle,
            dripAt: dripAt, pinAt: pinAt, flowOffset: flowOffset, flakeAt: flakeAt, pendingStep: pendingStep }
    };
    global.ARLively = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
