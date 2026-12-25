/**
 * The camera view's 3D room.
 *
 * WHAT IT DRAWS. Once the card is pinned (js/camera-mode.js, the steady
 * view), the card's own art (its *_target.svg, the picture the tracker
 * found) is drawn again over it as a small lit room. The back wall stands
 * deep inside the card; the floor runs forward from the wall's foot to the
 * card's lower edge; each piece of furniture stands on the floor at its own
 * depth, a cut-out of the printed art with a dark edge (its thickness) and a
 * soft shadow on the wall behind it. Through a window the sky lies further
 * back still. At rest the room is the card: every part sits where the print
 * has it. Tilting the phone turns the view: the parts move against each
 * other as they would at their depths, seen through the card's edges as
 * through a window (a layer at depth z moves s(z) = -z / (EYE_D - z) times
 * the eye's offset), and the room's sides come into view in the shade. A few
 * parts move on their own: Inspector Pixel hovers with its rotors turning.
 * Nothing else is added: no new fact, no link between clues.
 *
 * THE LIVE PICTURE. The students' room is drawn from the card's art. For
 * phone tests (CameraARConfig.roomPicture), ?room=live cuts it from the
 * camera's own picture of the card while the camera sees it: each frame the
 * tracker posed is rectified onto the card's art on the GPU, and every layer
 * takes the camera's pixels on its surface the camera sees (its shape at
 * rest, less what stands in front of it). What a part hides, which no photo
 * holds, is filled with the camera's colours spread from round it. On an
 * iPhone each pose's small error moves that picture against the card from
 * frame to frame, and a wrong pose smears it dark: the room flickers and
 * shakes, so it stays a test. A card held on the screen (out of view) gets
 * the drawn room back, faded; so does a phone too slow to cut the picture,
 * unless ?room=forced keeps it. ?camdebug=1 shows which one runs, and why.
 *
 * THE TILT. The phone's motion sensors (deviceorientation: its orientation,
 * each reading turned into a rotation matrix, so the turn between two
 * readings is the same whatever angles the browser chose to report it in)
 * turn the view: a tilt of the phone turns it TILT_GAIN times as far, at most
 * TILT_MAX, as if looking through the card from a little to the side. A held
 * tilt drifts back to the front over RECENTRE_S, so the room never stays
 * askew and the sensors' drift never builds up. iPhones ask once for motion
 * access, from a button on the stage; without the sensors, or without the
 * permission, the view holds its rest. The tracker's angle never turns it:
 * on an iPhone that angle wavers from frame to frame, and a view that
 * follows it swings however it is smoothed. While the sensors and the
 * tracker both report, each axis is checked against the tracker's
 * (calibrate below), so a phone that reports one mirrored still turns the
 * view the right way. The hint to tilt the phone waits for the sensors.
 *
 * THE MODELS. Where CameraARConfig.models() turns them on, the parts with a
 * 3D model (assets/models/stations/models.json, made with Meshy from the
 * card's own art) are drawn as those models (js/ar-models.js, with the
 * vendored three.js), each fitted into its object on the card with its front
 * at the part's depth, so the room at rest is still the card and a turn
 * shows the models' sides. They wait for the student: at a station with
 * models, "Tap to see in 3D" shows on the stage on every phone (on an iPhone
 * the same tap asks for motion access), and the models load after the tap,
 * once per page. Until they are in, and wherever they cannot load, the part
 * is its flat cut-out. A phone too slow for them loses the models first and
 * the room only after.
 *
 * THE CLUES. Each clue's ring, reading, mark and lively effect stands at the
 * depth of the item it marks (AROverlay.cameraParallax), so it stays on its
 * item as the view turns. An open clue turns the view most of the way to the
 * front (FRONT_K), so the zoom shows the clue nearly as printed.
 *
 * THE TEACHERS' SCENES. The same room draws the 3D view of a scene a teacher
 * built in the Scene Builder, in the screen view (js/scene-3d.js drives it,
 * through ARDepth.kit): scenePlan() below makes its room from the scene's
 * own picture, the background on the picture itself and each object the
 * teacher placed standing out in front of it, drawn as its 3D model where
 * the object pool has one (assets/models/stock/models.json).
 *
 * WHERE IT RUNS. In the camera view only, on the pinned card, at stations
 * whose scene config has a `depth` block, where CameraARConfig.depth() says
 * so: 'all' in a camera-demo tab, 'students' elsewhere (only the blocks with
 * `students: true`: every station), 'none' with ?depth=off
 * or with DEPTH_ENABLED off. A phone too slow to draw it (the room's own
 * drawing slower than SLOW_DRAW_MS) gets today's view back for the station:
 * the room fades out. Under prefers-reduced-motion the room holds its rest
 * view.
 *
 * The scene config's `depth` block (docs/AR_SCENE_PLAYBOOK.md section 5f)
 * names the parts by the art's own section comments, so the art itself is
 * never changed. The parsing and planning, the depth maths and the tilt are
 * pure functions, exported for tests/unit/ar-depth.test.mjs.
 */
(function (global) {
    'use strict';

    var ART = { width: 1200, height: 800 };
    // The eye's distance from the card, in scene units (the card is 1200
    // wide): about a phone held 28 cm from a card 19 cm wide.
    var EYE_D = 1800;
    // At rest the room is seen a little from above and from the left
    // (REST, scene units: the eye's offset), so even a phone held still shows
    // a room in a box, its side and its floor.
    var REST = { x: -300, y: -210 };
    // A tilt of the phone turns the view TILT_GAIN times as far, at most
    // TILT_MAX (radians) from the rest view, and the eye stays within
    // EYE_MAX of straight on (radians), so a small tilt keeps the card in
    // the camera and still shows the room well.
    var TILT_GAIN = 2, TILT_MAX = 0.4, EYE_MAX = 0.45;
    // A held tilt drifts back to the rest view with this time constant (s);
    // the view eases toward the tilt with SMOOTH_S. An open clue takes the
    // view FRONT_K of the way (the rest view and the tilt both), easing over
    // FRONT_S, so the zoomed clue sits nearly as printed and still moves.
    var RECENTRE_S = 3.2, SMOOTH_S = 0.08, FRONT_S = 0.25, FRONT_K = 0.35;
    // The tracker's angle shakes by a fraction of a degree from frame to
    // frame: a change inside TRACK_DEAD (radians) is no turn when the
    // sensors' axes are checked against it (calibrate).
    var TRACK_DEAD = 0.007;
    // A step between two orientation readings larger than JUMP (radians) is
    // the browser re-basing its heading, not the hand. The phone's summed
    // turn is held within G_MAX, the turn that takes the view to its largest
    // (TILT_MAX / TILT_GAIN): a phone moved far (lowered, with the card kept
    // on the screen) starts back at once when it stops, and turns the view
    // back as soon as it turns back.
    var JUMP = 1, G_MAX = TILT_MAX / TILT_GAIN;
    // How far round the wall and the floor their edges are drawn on (scene
    // units), shaded as the room's sides, for the view's largest turn.
    var PAD = 240;
    // The lamps hang above and a little to the left, in front: a part's
    // shadow falls on the wall this far (per unit of depth between them).
    var LIGHT = { x: 0.16, y: 0.3 };
    // Raster scale (px per scene unit) of the room's layers.
    var RASTER_K = 1.5, RASTER_K_LOW = 1;
    // Too slow: the room's own drawing taking longer than SLOW_DRAW_MS (the
    // median of its last SLOW_N draws, after the first second). Not the
    // page's frame rate: the card tracker sets that (a frame-rate rule would take the room away from a phone
    // that draws it easily).
    var SLOW_DRAW_MS = 16, SLOW_N = 40;
    var FADE_MS = 300;
    // The live picture (a phone test's, ?room=live). While the camera
    // sees the card, each layer of the room is the camera's own picture of
    // the card cut to the art's shape: the picture is rectified onto the
    // card's art on the GPU at CAM_K px per scene unit, at most once per
    // CAM_MIN_MS. A held card (out of view) gets the drawn art back, faded
    // over FADE_MS. A phone that takes longer than CAM_CUT_MS to cut the
    // picture (the median of CAM_N cuts) keeps the drawn room.
    var CAM_K = 0.5, CAM_MIN_MS = 66, CAM_CUT_MS = 10, CAM_N = 15, CAM_EDGE = 2;
    // The stations' models: the manifest and the models beside it, and the
    // module that draws them (paths from the page, scene-viewer.html).
    var MODELS_DIR = 'assets/models/stations/', MODELS_MODULE = 'js/ar-models.js';

    // ── the art: a small parser for the scene SVGs ─────────────────────────
    //
    // The scene SVGs are written by hand in one plain style: elements,
    // attributes in double quotes, comments naming each section, text in
    // <text>. This reads them into a tree that serializes back to the same
    // text, so a layer is the art's own markup, never redrawn.

    var TOKEN = /<!--[\s\S]*?-->|<\/[a-zA-Z][^>]*>|<[a-zA-Z][^>]*>|[^<]+/g;

    function tokenTree(text) {
        var root = { t: 'el', tag: '#root', open: '', close: '', kids: [] };
        var stack = [root], m;
        TOKEN.lastIndex = 0;
        while ((m = TOKEN.exec(text))) {
            var s = m[0], top = stack[stack.length - 1];
            if (s.indexOf('<!--') === 0) top.kids.push({ t: 'comment', raw: s, text: s.slice(4, -3).trim() });
            // A closing tag (not text whose second character is a slash, "4/10").
            else if (s.charAt(0) === '<' && s.charAt(1) === '/') {
                top.close = s;
                if (stack.length > 1) stack.pop();
            } else if (s.charAt(0) === '<') {
                var tag = /^<([a-zA-Z][\w:-]*)/.exec(s)[1];
                var node = { t: 'el', tag: tag, open: s, close: '', kids: [], self: /\/>$/.test(s) };
                top.kids.push(node);
                if (!node.self) stack.push(node);
            } else top.kids.push({ t: 'text', raw: s });
        }
        return root;
    }

    function serialize(n) {
        if (n.t !== 'el') return n.raw;
        if (n.self) return n.open;
        var out = n.open;
        for (var i = 0; i < n.kids.length; i++) out += serialize(n.kids[i]);
        return out + n.close;
    }
    function elementKids(n) { return n.kids.filter(function (k) { return k.t === 'el'; }); }

    /**
     * The art as { head, defs, items }: head is the <svg ...> tag, defs its
     * <defs> markup, items every top-level element in order, each with the
     * text of the last top-level comment before it (its section) and its
     * index within that section.
     */
    function parseArt(text) {
        var tree = tokenTree(String(text || ''));
        var svg = null;
        for (var i = 0; i < tree.kids.length; i++) if (tree.kids[i].t === 'el' && tree.kids[i].tag === 'svg') { svg = tree.kids[i]; break; }
        if (!svg) return null;
        var out = { head: svg.open, defs: '', items: [] }, section = '', inSection = 0;
        svg.kids.forEach(function (k) {
            if (k.t === 'comment') { section = k.text; inSection = 0; return; }
            if (k.t !== 'el') return;
            if (k.tag === 'defs') { out.defs = serialize(k); return; }
            if (k.tag === 'title' || k.tag === 'desc') return;
            out.items.push({ node: k, section: section, at: inSection++, index: out.items.length });
        });
        return out;
    }

    // ── planning the room ───────────────────────────────────────────────────

    /** Depth to the parallax factor: how far a layer at depth z moves per unit of the eye's offset. */
    function factor(z, d) {
        var D = d || EYE_D;
        return -z / (D - z);
    }
    /** The parallax factor back to a depth. */
    function depthOf(s, d) {
        var D = d || EYE_D;
        return -s * D / (1 - s);
    }

    /**
     * The floor's parallax factor at height y: the wall's at the wall's foot
     * (wall.y), the floor's near edge's at the card's lower edge (`near`, a
     * depth: above 0 the floor comes forward out of the card, and what stands
     * at its front stands out in front of the card), straight between, so the
     * floor turns as one plane (an affine map) and a part standing on it at y
     * moves with the floor under it.
     */
    function floorFactor(y, wall, d, near) {
        var sw = factor(wall.z, d), sn = factor(near || 0, d);
        if (!(wall.y < ART.height)) return sw;                  // no floor: the wall down to the card's edge
        var yy = Math.max(wall.y, Math.min(ART.height, y));
        return sw + (sn - sw) * (yy - wall.y) / (ART.height - wall.y);
    }

    /** A part's parallax factor: its own depth (z), or the floor's where it stands (base). */
    function partFactor(p, cfg, d) {
        if (typeof p.z === 'number') return factor(p.z, d);
        if (typeof p.base === 'number') return floorFactor(p.base, cfg.wall, d, cfg.floorNear);
        return factor(cfg.wall.z, d);
    }

    function matchItems(items, sel) {
        if (!sel || typeof sel.section !== 'string') return [];
        // The start of a section comment, or with `exact` the whole of it
        // (a section "Floor" and another "Floor water puddle ...").
        var hit = items.filter(function (it) { return sel.exact ? it.section === sel.section : it.section.indexOf(sel.section) === 0; });
        if (Array.isArray(sel.pick)) hit = hit.filter(function (it) { return sel.pick.indexOf(it.at) !== -1; });
        // `nth`: which of the matching elements, in the art's order (three
        // sections that share one comment, "Pin", "Pin", "Pin").
        if (Array.isArray(sel.nth)) hit = hit.filter(function (it, i) { return sel.nth.indexOf(i) !== -1; });
        return hit;
    }

    /**
     * The room's layers, back to front, from the art and the scene's depth
     * block. Every top-level element of the art lands in exactly one layer
     * (or, split by `children`, in two), so the room at rest is the card.
     *
     *   wall    what comes before the floor in the art (the wall and what
     *           hangs flat on it), at the wall's depth, with the window's
     *           glass cut out (cfg.hole)
     *   floor   cfg.floor, turning as a plane from the wall's foot forward
     *   decal   what comes after the floor and is no part: drawn after the
     *           floor at the wall's depth (signs, light pools), hole cut too
     *   parts   cfg.parts, each at its depth, back to front
     *   front   cfg.front, on the card itself (the art's vignette)
     *
     * Returns { layers, problems }: problems lists selectors that match
     * nothing, or match an element twice.
     */
    function plan(art, cfg, d) {
        var problems = [];
        if (!art || !cfg || !cfg.wall) return { layers: [], problems: ['no art or no wall'] };
        var items = art.items;
        var owner = items.map(function () { return null; });     // whole element -> layer id
        var split = {};                                           // item index -> { part id: [kid indexes] }
        function claim(it, id) {
            if (owner[it.index] && owner[it.index] !== id) problems.push(it.section + ' #' + it.at + ' claimed by ' + owner[it.index] + ' and ' + id);
            owner[it.index] = id;
        }
        var floorIdx = null;
        (cfg.floor || []).forEach(function (sel) {
            var hit = matchItems(items, sel);
            if (!hit.length) problems.push('floor: no section "' + sel.section + '"');
            hit.forEach(function (it) { claim(it, 'floor'); if (floorIdx == null || it.index < floorIdx) floorIdx = it.index; });
        });
        (cfg.front || []).forEach(function (sel) {
            var hit = matchItems(items, sel);
            if (!hit.length) problems.push('front: no section "' + sel.section + '"');
            hit.forEach(function (it) { claim(it, 'front'); });
        });
        var parts = (cfg.parts || []).map(function (p, order) {
            var hit = matchItems(items, p);
            if (!hit.length) problems.push(p.id + ': no section "' + p.section + '"');
            if (Array.isArray(p.children)) {
                if (hit.length !== 1) problems.push(p.id + ': children of ' + hit.length + ' elements');
                hit.slice(0, 1).forEach(function (it) {
                    var sp = split[it.index] || (split[it.index] = {});
                    Object.keys(sp).forEach(function (other) {
                        sp[other].forEach(function (k) { if (p.children.indexOf(k) !== -1) problems.push(p.id + ': child ' + k + ' also in ' + other); });
                    });
                    sp[p.id] = p.children.slice();
                    if (owner[it.index]) problems.push(p.id + ': ' + it.section + ' is whole in ' + owner[it.index]);
                });
            } else hit.forEach(function (it) { claim(it, p.id); });
            return { p: p, order: order, items: hit };
        });
        // A wall down to the card's lower edge (wall.y 800) is a backdrop
        // with no floor (a desk seen from above, a board): everything on it
        // stands out at a depth of its own.
        if (floorIdx == null && cfg.wall.y < ART.height) problems.push('no floor');
        // What no selector names: the wall before the floor, decals after it.
        var bucket = { wall: [], floor: [], decal: [], front: [] };
        var partNodes = {};
        items.forEach(function (it) {
            var sp = split[it.index];
            if (sp) {
                var taken = [];
                Object.keys(sp).forEach(function (id) {
                    taken = taken.concat(sp[id]);
                    (partNodes[id] = partNodes[id] || []).push(subset(it.node, sp[id]));
                });
                var restKids = elementKids(it.node).map(function (k, i) { return i; }).filter(function (i) { return taken.indexOf(i) === -1; });
                if (restKids.length) bucket[floorIdx != null && it.index > floorIdx ? 'decal' : 'wall'].push(subset(it.node, restKids));
                return;
            }
            var id = owner[it.index];
            if (id === 'floor' || id === 'front') bucket[id].push(serialize(it.node));
            else if (id) (partNodes[id] = partNodes[id] || []).push(serialize(it.node));
            else bucket[floorIdx != null && it.index > floorIdx ? 'decal' : 'wall'].push(serialize(it.node));
        });
        var sw = factor(cfg.wall.z, d);
        var layers = [];
        parts.filter(function (x) { return x.p.behind; }).forEach(function (x) {
            layers.push(partLayer(x, cfg, partNodes[x.p.id] || [], d));
        });
        layers.push({ id: 'wall', kind: 'wall', s: sw, nodes: bucket.wall, hole: cfg.hole || null });
        layers.push({ id: 'floor', kind: 'floor', s: sw, nodes: bucket.floor });
        if (bucket.decal.length) layers.push({ id: 'decal', kind: 'decal', s: sw, nodes: bucket.decal, hole: cfg.hole || null });
        // The parts in front of the wall, back to front (a deeper part first;
        // equal depths keep the block's order).
        parts.filter(function (x) { return !x.p.behind; })
            .map(function (x) { return partLayer(x, cfg, partNodes[x.p.id] || [], d); })
            .sort(function (a, b) { return (b.s - a.s) || (a.order - b.order); })
            .forEach(function (l) { layers.push(l); });
        if (bucket.front.length) layers.push({ id: 'front', kind: 'front', s: 0, nodes: bucket.front });
        return { layers: layers, problems: problems };
    }

    function subset(node, keep) {
        var kids = elementKids(node), out = node.open;
        for (var i = 0; i < kids.length; i++) if (keep.indexOf(i) !== -1) out += serialize(kids[i]);
        return out + node.close;
    }

    function partLayer(x, cfg, nodes, d) {
        var p = x.p;
        return {
            id: p.id, kind: 'part', order: x.order, s: partFactor(p, cfg, d), nodes: nodes,
            behind: !!p.behind, box: p.box || null, thick: p.thick || 0, shadow: !!p.shadow, pad: p.pad || 0,
            extend: p.extend || null, hover: p.hover || null, spin: p.spin || null, clues: p.clues || []
        };
    }

    /** One layer as a standalone SVG: the art's own <svg> tag and <defs>, the layer's elements. */
    function layerSvg(art, layer, k) {
        var w = Math.round(ART.width * k), h = Math.round(ART.height * k);
        var head = art.head.replace(/^<svg\b/, '<svg width="' + w + '" height="' + h + '"');
        return head + art.defs + layer.nodes.join('') + '</svg>';
    }

    // ── which depth each clue and each point stands at ──────────────────────

    /**
     * The parallax factor of a point of the card: the frontmost part whose
     * box holds it, else the floor below the wall's foot, else the wall.
     */
    function factorAt(layers, cfg, x, y, d) {
        var best = null;
        layers.forEach(function (l) {
            if (l.kind !== 'part' || l.behind || !l.box) return;
            var b = l.box;
            if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && (best == null || l.s < best)) best = l.s;
        });
        if (best != null) return best;
        return y >= cfg.wall.y ? floorFactor(y, cfg.wall, d, cfg.floorNear) : factor(cfg.wall.z, d);
    }
    /**
     * A clue's factor: the part that names it, the wall for wallClues, the
     * floor where its anchor lies for floorClues (a mark on the floor itself),
     * else its anchor's.
     */
    function clueFactor(layers, cfg, f, d) {
        for (var i = 0; i < layers.length; i++) if (layers[i].clues && layers[i].clues.indexOf(f.id) !== -1) return layers[i].s;
        if (cfg.wallClues && cfg.wallClues.indexOf(f.id) !== -1) return factor(cfg.wall.z, d);
        var a = f.anchor || { x: ART.width / 2, y: ART.height / 2 };
        if (cfg.floorClues && cfg.floorClues.indexOf(f.id) !== -1) return floorFactor(a.y, cfg.wall, d, cfg.floorNear);
        return factorAt(layers, cfg, a.x, a.y, d);
    }
    /**
     * A point of a clue's (one of its lively effect's items, at x, y): its
     * clue's surface there. A part's clue moves with the part and a wall
     * clue with the wall, the whole of it; a floor clue's items lie on the
     * floor, each where the print has it, and the floor recedes, so each item
     * takes the floor's own factor at its y (the anchor's for the clue's ring).
     */
    function clueFactorAt(layers, cfg, f, x, y, d) {
        if (y != null && cfg.floorClues && cfg.floorClues.indexOf(f.id) !== -1) {
            return floorFactor(Math.max(y, cfg.wall.y), cfg.wall, d, cfg.floorNear);
        }
        return clueFactor(layers, cfg, f, d);
    }

    /** A station's key in the models' manifest: its scenario and location. */
    function modelKey(scene) {
        return scene && scene.scenarioId && scene.locationId ? scene.scenarioId + '_' + scene.locationId : null;
    }
    /**
     * The parts drawn as models: each part layer whose id has a model in the
     * station's entry of the manifest ({ part id: { file, art, deep } }), in
     * the room's order.
     */
    function modelParts(layers, entry) {
        if (!entry) return [];
        return layers.filter(function (l) { return l.kind === 'part' && Object.prototype.hasOwnProperty.call(entry, l.id); })
            .map(function (l) { return { layer: l, model: entry[l.id] }; });
    }

    // ── a teacher's scene (js/scene-3d.js) ──────────────────────────────────
    //
    // A scene a teacher built in the Scene Builder is one SVG picture
    // (js/object-pool.js, composeScene): the motions' CSS, the background (a
    // library scene's own markup or an embedded photo), then each object the
    // teacher placed, in order, as an <svg class="mv-o"> of its own. Its room:
    // the background is the wall, on the picture itself (depth 0: it never
    // moves), with no floor and no rim; each object stands out in front of it,
    // in the teacher's order, with a soft shadow on the picture. An object
    // with a 3D model is drawn as its model, its back SCENE_LIFT in front of
    // the picture and its front as far out as the model is deep for its width
    // (the model's own proportions), at most SCENE_DEEP_MAX; one without stands
    // flat at SCENE_FLAT_Z, with an edge SCENE_FLAT_THICK deep.
    var SCENE_LIFT = 24, SCENE_DEEP_MAX = 240, SCENE_FLAT_Z = 40, SCENE_FLAT_THICK = 10;

    function attrOf(open, name) {
        var m = new RegExp('\\s' + name + '="([^"]*)"').exec(open);
        return m ? m[1] : null;
    }

    /**
     * The room of a teacher's scene, from its picture (the SVG's text) and the
     * stock models' manifest ({ objects: { 'pack/id': { file, art, deep } } }:
     * art, where the model stands in the object's own picture as fractions of
     * its viewBox; deep, the model's depth per unit of its width).
     * Returns { art, layers, cfg, models, fit, problems }:
     *   art, layers  as parseArt() and plan() give them (layerSvg and
     *                buildRasters take them); each part keeps its object's
     *                key (pack/id), and its box (the object's place, the
     *                art's units) holds the clues on it (factorAt)
     *   cfg          the room's: the wall on the picture, no floor, no rim
     *   models       the parts drawn as models: [{ id, key, model: { file,
     *                art (the model's box on the card), deep } }]
     *   fit          the picture in the art's 1200 x 800: { W, H (its own
     *                size), s (art units per picture unit), ox } (contained,
     *                centred, at the top, as the page's <img> shows it)
     * The motions are held still, in the pose the picture shows under reduced
     * motion (a lamp on, drops falling): the room's layers are still images.
     */
    function scenePlan(text, man) {
        var problems = [], none = { layers: [], models: [], problems: problems };
        var tree = tokenTree(String(text || '')), root = null;
        for (var i = 0; i < tree.kids.length; i++) if (tree.kids[i].t === 'el' && tree.kids[i].tag === 'svg') { root = tree.kids[i]; break; }
        if (!root) { problems.push('not an SVG'); return none; }
        var vb = String(attrOf(root.open, 'viewBox') || '').trim().split(/[\s,]+/).map(Number);
        if (vb.length !== 4 || vb.some(function (v) { return !isFinite(v); }) || !(vb[2] > 0) || !(vb[3] > 0)) { problems.push('no viewBox'); return none; }
        var W = vb[2], H = vb[3];
        var s = Math.min(ART.width / W, ART.height / H), ox = (ART.width - W * s) / 2;
        var style = '', base = null, objs = [];
        root.kids.forEach(function (k) {
            if (k.t !== 'el') return;
            var cls = attrOf(k.open, 'class') || '';
            if (k.tag === 'style') style += serialize(k);
            else if (cls === 'mv-base' && !base) base = k;
            else if (k.tag === 'svg' && cls === 'mv-o') objs.push(k);
        });
        if (!base) { problems.push('no background'); return none; }
        var art = {
            head: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="' + vb.join(' ') +
                '" preserveAspectRatio="xMidYMin meet">',
            defs: style.replace('@media (prefers-reduced-motion:reduce),print{', '@media all{'),
            items: []
        };
        var layers = [{ id: 'wall', kind: 'wall', s: factor(0), nodes: [serialize(base)], hole: null }];
        var models = [], table = (man && man.objects) || {};
        objs.forEach(function (k, n) {
            var num = function (a) { return Number(attrOf(k.open, a)); };
            var x = num('x'), y = num('y'), w = num('width'), h = num('height');
            if (![x, y, w, h].every(isFinite) || !(w > 0) || !(h > 0)) { problems.push('object ' + (n + 1) + ': no place'); return; }
            var key = attrOf(k.open, 'data-obj') || '';
            var box = { x: ox + (x - vb[0]) * s, y: (y - vb[1]) * s, w: w * s, h: h * s };
            var id = 'o' + (n + 1), markup = serialize(k);
            var m = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : null;
            var fits = !!(m && m.file && Array.isArray(m.art) && m.art.length === 4 && m.art.every(isFinite) && m.art[2] > 0 && m.art[3] > 0);
            var z = SCENE_FLAT_Z, deep = 0, at = null;
            if (fits) {
                at = [box.x + m.art[0] * box.w, box.y + m.art[1] * box.h, m.art[2] * box.w, m.art[3] * box.h];
                // Its back SCENE_LIFT out, its front as far again as it is deep
                // for its width there (a point at depth z is drawn (EYE_D - z) /
                // EYE_D of its size: the art's width is the front's).
                var a = Math.max(0, Number(m.deep) || 0) * at[2];
                z = Math.min(SCENE_LIFT + SCENE_DEEP_MAX, (SCENE_LIFT + a) / (1 + a / EYE_D));
                deep = Math.max(2, z - SCENE_LIFT);
                models.push({ id: id, key: key, model: { file: m.file, art: at.map(function (v) { return +v.toFixed(1); }), deep: +deep.toFixed(1) } });
            }
            // Drops, steam and bubbles go past the object's box: its raster
            // takes room for them.
            var crop = null;
            if (/\bmv-(drop|puff|bub)\b/.test(markup)) {
                var cx0 = Math.max(0, box.x - 0.2 * box.w), cy0 = Math.max(0, box.y - 0.5 * box.h);
                var cx1 = Math.min(ART.width, box.x + 1.2 * box.w), cy1 = Math.min(ART.height, box.y + 1.5 * box.h);
                if (cx1 > cx0 && cy1 > cy0) crop = { x: cx0, y: cy0, w: cx1 - cx0, h: cy1 - cy0 };
            }
            layers.push({
                id: id, kind: 'part', order: n, s: factor(z), nodes: [markup], key: key,
                behind: false, box: box, crop: crop, thick: fits ? 0 : SCENE_FLAT_THICK, shadow: true, pad: 0,
                extend: null, hover: null, spin: null, clues: []
            });
        });
        return {
            art: art, layers: layers, cfg: { wall: { z: 0, y: ART.height }, rim: false },
            models: models, fit: { W: W, H: H, s: s, ox: ox }, problems: problems
        };
    }

    // ── the tilt ────────────────────────────────────────────────────────────

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

    /**
     * The phone's orientation (deviceorientation's alpha, beta, gamma in
     * degrees: turns about z, then the new x, then the new y) as a rotation
     * matrix whose columns are the device's axes.
     */
    function orientMatrix(alpha, beta, gamma) {
        var r = Math.PI / 180, a = (alpha || 0) * r, b = (beta || 0) * r, g = (gamma || 0) * r;
        var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
        // Rz(a) * Rx(b) * Ry(g)
        return [
            [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg],
            [sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg],
            [-cb * sg, sb, cb * cg]
        ];
    }
    /**
     * The small turn from orientation A to orientation B, about the device's
     * own axes (radians, right-handed): the matrices hold whatever angles the
     * browser chose to report them in (an upright phone's are ambiguous), so
     * the turn is the same on every browser.
     */
    function turnBetween(A, B) {
        var d = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
        for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) d[i][j] = A[0][i] * B[0][j] + A[1][i] * B[1][j] + A[2][i] * B[2][j];
        // The turn's axis times its angle (the angle itself, not its sine,
        // so a large step reads as large as it is).
        var ang = Math.acos(clamp((d[0][0] + d[1][1] + d[2][2] - 1) / 2, -1, 1)), sn = Math.sin(ang);
        var k = sn > 1e-9 ? ang / (2 * sn) : 0.5;
        return { x: (d[2][1] - d[1][2]) * k, y: (d[0][2] - d[2][0]) * k, z: (d[1][0] - d[0][1]) * k, angle: ang };
    }
    /**
     * A turn about the device's x and y axes as a turn about the screen's,
     * for a screen turned `angle` degrees (screen.orientation.angle: 90 with
     * the phone's top to the left).
     */
    function screenTurn(x, y, angle) {
        var a = (angle || 0) * Math.PI / 180;
        return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
    }

    /**
     * The camera's turn away from facing the card, from the tracker's pose
     * (MindAR's world matrix, column-major: the card in the camera's frame,
     * x right, y up, looking down -z): about the camera's x and y axes, in
     * the same sense as the gyroscope's turn of the phone.
     */
    function poseAngles(m) {
        if (!m || m.length < 16) return null;
        var nx = m[8], ny = m[9], nz = m[10], len = Math.hypot(nx, ny, nz);
        if (!(len > 1e-9)) return null;
        nx /= len; ny /= len; nz /= len;
        if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }      // the card's face toward the camera
        return { x: Math.atan2(ny, nz), y: Math.atan2(-nx, nz) };
    }

    /**
     * The eye's offset (scene units, y down) for a view turned by (ax, ay)
     * radians: looking through the card from the side the phone turned
     * from, as through a window. A turn of the phone's right edge away
     * (ay > 0) puts the eye to the left.
     */
    function eyeFor(ax, ay, d) {
        var D = d || EYE_D;
        var tx = clamp(ax * TILT_GAIN, -TILT_MAX, TILT_MAX), ty = clamp(ay * TILT_GAIN, -TILT_MAX, TILT_MAX);
        return { x: -D * Math.tan(ty), y: -D * Math.tan(tx) };
    }

    /**
     * One axis of the phone's sensors against the tracker's. Over stretches
     * where both turned about that axis: `signed` sums the products of their
     * turns, `mass` the products' sizes, `seen` how far the tracker turned
     * in all (radians), `n` how many stretches. Only when the tracker itself
     * saw a real turn (CAL_SEEN, over CAL_N stretches: its frame-to-frame
     * shake alone never decides) and the two clearly agree (+1) or clearly
     * turn opposite ways (-1, a browser that reports the axis mirrored, or a
     * screen turned the other way than it says): that sign. Else 0, not
     * known: the browser's own sense stands.
     */
    var CAL_SEEN = 0.2, CAL_N = 12, CAL_CLEAR = 0.7;
    function calibrate(signed, mass, seen, n) {
        if (!(seen > CAL_SEEN) || !(n >= CAL_N) || !(mass > 0) || Math.abs(signed) < CAL_CLEAR * mass) return 0;
        return signed > 0 ? 1 : -1;
    }

    /**
     * The eye's goal: the rest view `rest` plus the tilt's eye, within
     * EYE_MAX of straight on; with a clue open (front) FRONT_K of it.
     */
    function viewGoal(tiltEye, rest, front, d) {
        var lim = (d || EYE_D) * Math.tan(EYE_MAX);
        var g = { x: clamp(rest.x + tiltEye.x, -lim, lim), y: clamp(rest.y + tiltEye.y, -lim, lim) };
        if (front) { g.x *= FRONT_K; g.y *= FRONT_K; }
        return g;
    }

    /**
     * The view's turn over time, from the phone's motion sensors; without
     * them the view holds its rest. The tracker's poses only check the
     * sensors' axes (calibrate).
     *   orient(alpha, beta, gamma, angle, t)  a deviceorientation reading
     *   pose(world, t)                        a tracker pose
     *   sensing(t)                            -> whether the sensors report
     *   step(t, front)                        -> the eye's offset now (scene units);
     *                                            front: a clue is open (FRONT_K of the way)
     * opts.rest: the rest view (default REST).
     */
    function createTilt(opts) {
        var o = opts || {};
        var rest = o.rest || REST;
        var st = {
            R: null,                                              // the last orientation
            g: { x: 0, y: 0 }, gAt: null, gRaw: { x: 0, y: 0 },   // the phone's turn (leaky) and since the last pose
            p: null, pAt: null,                                   // the tracker's last angle, and when
            // per axis: signed and absolute sums, how far the tracker turned, stretches; its sign once known
            cal: { x: [0, 0, 0, 0], y: [0, 0, 0, 0] }, sign: { x: 1, y: 1 }, known: { x: false, y: false },
            eye: { x: rest.x, y: rest.y }, at: null, source: 'none'
        };
        var D = o.eyeD || EYE_D;
        function leak(v, dt) { var k = Math.exp(-dt / RECENTRE_S); v.x *= k; v.y *= k; }
        function sensing(t) { return st.gAt != null && t - st.gAt < 500; }
        return {
            orient: function (alpha, beta, gamma, angle, t) {
                if (beta == null || gamma == null) return;        // no sensor (a desktop's empty reading)
                var R = orientMatrix(alpha, beta, gamma);
                // The drift back to the front follows the clock, however late a reading comes.
                var dt = st.gAt == null ? 0 : Math.max(0, (t - st.gAt) / 1000);
                var prev = st.R;
                st.R = R; st.gAt = t;
                if (!prev) return;
                var w = turnBetween(prev, R);
                // A leap of more than a radian between two readings is the
                // browser re-basing its heading, no turn of the hand. A large
                // step that is not (a busy page reads late) is a real turn.
                if (w.angle > JUMP) return;
                var s = screenTurn(w.x, w.y, angle);
                st.g.x = clamp(st.g.x + s.x, -G_MAX, G_MAX); st.g.y = clamp(st.g.y + s.y, -G_MAX, G_MAX);
                st.gRaw.x += s.x; st.gRaw.y += s.y;
                if (dt > 0) leak(st.g, dt);
            },
            pose: function (world, t) {
                var a = poseAngles(world);
                if (!a) return;
                if (st.p && sensing(t) && st.pAt != null && t - st.pAt < 250) {
                    // Both turned over the same stretch: does each axis agree?
                    var turn = { x: a.x - st.p.x, y: a.y - st.p.y };
                    ['x', 'y'].forEach(function (ax) {
                        var tg = turn[ax], gg = st.gRaw[ax], c = st.cal[ax];
                        // Both must have turned (more than the tracker's shake), and not leapt.
                        if (st.known[ax] || Math.abs(gg) < 0.003 || Math.abs(tg) < TRACK_DEAD || Math.abs(tg) > 0.2) return;
                        c[0] += tg * gg; c[1] += Math.abs(tg * gg); c[2] += Math.abs(tg); c[3] += 1;
                        var sg = calibrate(c[0], c[1], c[2], c[3]);
                        if (sg) { st.sign[ax] = sg; st.known[ax] = true; }
                    });
                }
                st.gRaw.x = 0; st.gRaw.y = 0;
                st.p = a; st.pAt = t;
            },
            /** The tracker found the card again: the turn across the loss is no stretch to check. */
            reset: function () { st.p = null; st.pAt = null; },
            sensing: sensing,
            step: function (t, front) {
                var dt = st.at == null ? 0 : clamp((t - st.at) / 1000, 0, 0.1);
                st.at = t;
                var ax = 0, ay = 0;
                if (sensing(t)) {
                    ax = st.sign.x * st.g.x; ay = st.sign.y * st.g.y;
                    st.source = 'gyro';
                } else st.source = 'none';
                var goal = viewGoal(eyeFor(ax, ay, D), rest, front, D);
                var tau = front ? FRONT_S : SMOOTH_S;
                var k = dt > 0 ? 1 - Math.exp(-dt / tau) : 0;
                st.eye.x += (goal.x - st.eye.x) * k; st.eye.y += (goal.y - st.eye.y) * k;
                return { x: st.eye.x, y: st.eye.y };
            },
            state: function () {
                // map: each axis's sign, once one is known ('x' + or -, 'y' + or -, '?' not yet)
                var known = st.known.x || st.known.y;
                var map = known ? (st.known.x ? (st.sign.x > 0 ? 'x+' : 'x-') : 'x?') + ' ' + (st.known.y ? (st.sign.y > 0 ? 'y+' : 'y-') : 'y?') : null;
                return { source: st.source, map: map, eye: { x: st.eye.x, y: st.eye.y }, rest: { x: rest.x, y: rest.y } };
            }
        };
    }

    // ── drawing ─────────────────────────────────────────────────────────────

    function doc() { return global.document; }
    function canvas(w, h) {
        var c = doc().createElement('canvas');
        c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
        return c;
    }

    function loadSvgImage(text) {
        return new Promise(function (ok, no) {
            var url = null, img = new global.Image();
            try {
                url = global.URL.createObjectURL(new global.Blob([text], { type: 'image/svg+xml' }));
            } catch (e) { no(e); return; }
            img.onload = function () { ok({ img: img, done: function () { try { global.URL.revokeObjectURL(url); } catch (e) { /* gone */ } } }); };
            img.onerror = function () { try { global.URL.revokeObjectURL(url); } catch (e) { /* gone */ } no(new Error('layer art did not load')); };
            img.src = url;
        });
    }

    /**
     * Stretch a raster's outer rows and columns out into `pad` px on the given
     * sides, shaded darker outward: the room's sides, seen when the view turns.
     */
    function padRaster(src, pad, sides, shade) {
        var l = sides.left ? pad : 0, r = sides.right ? pad : 0, t = sides.top ? pad : 0, b = sides.bottom ? pad : 0;
        var w = src.width, h = src.height, out = canvas(w + l + r, h + t + b), g = out.getContext('2d');
        g.drawImage(src, l, t);
        if (l) g.drawImage(src, 0, 0, 1, h, 0, t, l, h);
        if (r) g.drawImage(src, w - 1, 0, 1, h, l + w, t, r, h);
        if (t) g.drawImage(out, 0, t, out.width, 1, 0, 0, out.width, t);
        if (b) g.drawImage(out, 0, t + h - 1, out.width, 1, 0, t + h, out.width, b);
        var dark = 'rgba(6,10,18,', s0 = shade == null ? 0.5 : shade;
        if (!(s0 > 0)) return { c: out, l: l, t: t };
        // Only over what is drawn there (source-atop): a floor's sides do
        // not darken the empty rows above it.
        g.globalCompositeOperation = 'source-atop';
        function band(x0, y0, x1, y1, w0, h0, w1, h1) {
            var gr = g.createLinearGradient(x0, y0, x1, y1);
            gr.addColorStop(0, dark + (s0 * 0.35) + ')'); gr.addColorStop(1, dark + s0 + ')');
            g.fillStyle = gr; g.fillRect(w0, h0, w1, h1);
        }
        if (l) band(l, 0, 0, 0, 0, 0, l, out.height);
        if (r) band(l + w, 0, out.width, 0, l + w, 0, r, out.height);
        if (t) band(0, t, 0, 0, 0, 0, out.width, t);
        if (b) band(0, t + h, 0, out.height, 0, t + h, out.width, b);
        return { c: out, l: l, t: t };
    }

    function cutHole(c, hole, k, ox, oy) {
        if (!hole) return;
        var g = c.getContext('2d');
        g.save();
        // A fully opaque fill (the context may still hold a shade's gradient).
        g.globalAlpha = 1;
        g.fillStyle = '#000';
        g.globalCompositeOperation = 'destination-out';
        roundRect(g, ox + hole.x * k, oy + hole.y * k, hole.w * k, hole.h * k, (hole.r || 0) * k);
        g.fill();
        g.restore();
    }
    function roundRect(g, x, y, w, h, r) {
        g.beginPath();
        g.moveTo(x + r, y);
        g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
        g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r);
        g.closePath();
    }

    /** Rows y0 to y1 (px) of a raster. */
    function rows(src, y0, y1) {
        var a = Math.max(0, Math.round(y0)), b = Math.min(src.height, Math.round(y1));
        var c = canvas(src.width, Math.max(1, b - a));
        c.getContext('2d').drawImage(src, 0, a, src.width, b - a, 0, 0, src.width, b - a);
        return c;
    }

    /** A copy of a part's raster, darkened: its edge, seen as the view turns. */
    function darkCopy(src, amount) {
        var c = canvas(src.width, src.height), g = c.getContext('2d');
        g.drawImage(src, 0, 0);
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = 'rgba(14,18,26,' + amount + ')';
        g.fillRect(0, 0, c.width, c.height);
        return c;
    }
    /** A part's soft shadow: its outline in black, blurred by drawing it small and back up. */
    function shadowOf(src, blurPx) {
        var steps = Math.max(1, Math.min(4, Math.round(Math.log(Math.max(2, blurPx)) / Math.log(2)) - 1));
        var cur = src, w = src.width, h = src.height;
        var base = canvas(w, h), bg = base.getContext('2d');
        bg.drawImage(src, 0, 0);
        bg.globalCompositeOperation = 'source-in';
        bg.fillStyle = '#000'; bg.fillRect(0, 0, w, h);
        cur = base;
        for (var i = 0; i < steps; i++) {
            var nw = Math.max(2, Math.round(cur.width / 2)), nh = Math.max(2, Math.round(cur.height / 2));
            var nc = canvas(nw, nh); nc.getContext('2d').drawImage(cur, 0, 0, nw, nh);
            cur = nc;
        }
        return cur;
    }

    // A layer's whole-card canvas, once its own part is copied out: shrunk at
    // once (an iPhone keeps a canvas's memory until it is), not left to wait
    // for the collector while the next layers draw.
    function drop(c) { c.width = 0; c.height = 0; }

    /**
     * Build the room's rasters from the art (fetched text) and the plan.
     * Resolves to { layers: [...with .ras], k }.
     */
    function buildRasters(art, planned, k) {
        var jobs = planned.layers.map(function (l) {
            if (!l.nodes.length) return Promise.resolve(null);
            // The card's own soft overlay (a vignette) needs no detail.
            var lk = l.kind === 'front' ? Math.min(k, 0.5) : k;
            return loadSvgImage(layerSvg(art, l, lk)).then(function (r) {
                var full = canvas(ART.width * lk, ART.height * lk);
                full.getContext('2d').drawImage(r.img, 0, 0, full.width, full.height);
                r.done();
                var pad = Math.round(PAD * k), wy = planned.cfg.wall.y;
                if (l.kind === 'wall') {
                    // The wall down to its foot (the floor covers the rest).
                    // A wall on the picture itself (depth 0: a teacher's
                    // scene) never moves, so it has no sides to show.
                    var wc = rows(full, 0, Math.min(ART.height, wy + 4) * k);
                    drop(full);
                    var pw = padRaster(wc, planned.cfg.wall.z ? pad : 0, { left: true, right: true, top: true, bottom: !(wy < ART.height) }, 0.55);
                    cutHole(pw.c, l.hole, k, pw.l, pw.t);
                    pw.y0 = 0;
                    l.ras = pw;
                } else if (l.kind === 'floor') {
                    // The floor from just above the wall's foot; on below the
                    // card's lower edge too where it comes forward out of it.
                    var fy = Math.max(0, wy - 2), fr = rows(full, fy * k, ART.height * k);
                    drop(full);
                    var pf = padRaster(fr, pad, { left: true, right: true, bottom: !!planned.cfg.floorNear }, 0.5);
                    pf.y0 = fy;
                    l.ras = pf;
                } else if (l.kind === 'decal') {
                    cutHole(full, l.hole, k, 0, 0);
                    l.ras = { c: full, l: 0, t: 0 };
                } else if (l.kind === 'front') {
                    l.ras = { c: full, l: 0, t: 0, k: lk };
                } else {
                    // A part: cropped to its box (margins for its edge and shadow),
                    // or to its crop where its art goes past the box.
                    var b = l.crop || l.box || { x: 0, y: 0, w: ART.width, h: ART.height };
                    // A margin for the edge and the shadow; none for a part
                    // drawn on round its box (its own edge is stretched out).
                    var m = l.pad ? 0 : 4, bx = Math.max(0, b.x - m), by = Math.max(0, b.y - m);
                    var bw = Math.min(ART.width - bx, b.w + 2 * m), bh = Math.min(ART.height - by, b.h + 2 * m);
                    var crop = canvas(bw * k, bh * k);
                    crop.getContext('2d').drawImage(full, bx * k, by * k, bw * k, bh * k, 0, 0, crop.width, crop.height);
                    drop(full);
                    var ras = { c: crop, l: 0, t: 0, x: bx, y: by, w: bw, h: bh };
                    if (l.extend && l.extend.bottom && l.box) {
                        // The part goes on below its box (a figure behind a
                        // counter): its lowest row stretched down, so no gap
                        // opens under it when the view turns.
                        var srcRow = Math.max(0, Math.round((l.box.y + l.box.h - by) * k) - 1);
                        var eb = Math.round(l.extend.bottom * k), ext = canvas(crop.width, srcRow + 1 + eb);
                        var eg = ext.getContext('2d');
                        eg.drawImage(crop, 0, 0, crop.width, srcRow + 1, 0, 0, crop.width, srcRow + 1);
                        eg.drawImage(crop, 0, srcRow, crop.width, 1, 0, srcRow + 1, crop.width, eb);
                        ras.c = ext; ras.h = ext.height / k;
                    }
                    if (l.pad) {
                        // Seen through a window: drawn on round its box, for
                        // the view's largest turn.
                        var pp = padRaster(ras.c, Math.round(l.pad * k), { left: true, right: true, top: true, bottom: true }, 0);
                        ras.c = pp.c; ras.x -= pp.l / k; ras.y -= pp.t / k;
                    }
                    if (l.thick) ras.edge = darkCopy(ras.c, 0.55);
                    if (l.shadow) ras.shadow = shadowOf(ras.c, (6 + 0.05 * Math.max(0, depthOf(l.s) - depthOf(planned.wallS))) * k);
                    l.ras = ras;
                }
                return l;
            });
        });
        return Promise.all(jobs).then(function () { return planned; });
    }

    /**
     * Draw the room into `g` (a 2D context whose transform maps scene units
     * to the canvas) for the eye's offset `eye`, at time `t` (seconds).
     * Layers and the draw order come from plan(); `opts.shade` false leaves
     * out the light's additions (shadows, edges, sides), for the tests'
     * comparison with the print.
     */
    function drawRoom(g, planned, eye, t, opts) {
        var o = opts || {}, shade = o.shade !== false;
        // The station's models (js/ar-models.js), once loaded and on: each
        // run of parts with a model is drawn as one, in its place.
        var M = o.models || null;
        g.clearRect(-PAD * 2, -PAD * 2, ART.width + PAD * 4, ART.height + PAD * 4);
        var layers = planned.layers;
        for (var i = 0; i < layers.length; i++) {
            var l = layers[i];
            if (!l.ras) continue;
            if (M && l.kind === 'part' && M.has(l)) {
                var run = [l];
                while (i + 1 < layers.length && layers[i + 1].ras && layers[i + 1].kind === 'part' && M.has(layers[i + 1])) run.push(layers[++i]);
                drawModels(g, planned, run, eye, t, o, M);
                continue;
            }
            drawLayer(g, planned, l, eye, t, o);
        }
        // The card's rim; a teacher's scene has none (its picture is no box).
        if (shade && planned.cfg.rim !== false) drawRim(g);
    }

    // A part's hover (Inspector Pixel): its offset at time t (the art's units).
    function hoverOf(l, t, o) {
        if (!l.hover || o.still) return { x: 0, y: 0 };
        var per = l.hover.period || 2.6, amp = l.hover.amp || 6;
        return { x: Math.sin(t * 2 * Math.PI / (per * 1.7) + 0.6) * amp * 0.35, y: Math.sin(t * 2 * Math.PI / per) * amp };
    }

    function drawLayer(g, planned, l, eye, t, o) {
        var r = l.ras, shade = o.shade !== false, k = planned.k;
        var wall = planned.cfg.wall, sw = planned.wallS;
        if (l.kind === 'floor') {
            // The floor turns as a plane: its back edge with the wall, its
            // near edge (the card's lower edge) at the floor's near depth.
            // Row y moves s(y) * eye, s(y) = a + b y straight between.
            var y0 = wall.y, span = ART.height - y0, sn = factor(planned.cfg.floorNear || 0);
            var b = (sn - sw) / span, a = sw - b * y0;
            g.save();
            g.transform(1, 0, b * eye.x, 1 + b * eye.y, a * eye.x, a * eye.y);
            drawBoth(g, r.c, camOf(o, l), -r.l / k, r.y0 - r.t / k, r.c.width / k, r.c.height / k);
            g.restore();
            return;
        }
        if (l.kind === 'part' && shade && r.shadow && !l.behind) drawShadow(g, l, eye, planned);
        var dx = l.s * eye.x, dy = l.s * eye.y;
        if (l.kind === 'part') {
            var h = hoverOf(l, t, o), hx = h.x, hy = h.y;
            if (shade && l.thick && r.edge) {
                // The part's thickness: copies of its darkened outline
                // behind it, each at its own depth.
                var z0 = depthOf(l.s), n = 4;
                for (var i = n; i >= 1; i--) {
                    var se = factor(z0 - l.thick * i / n);
                    g.drawImage(r.edge, r.x + se * eye.x + hx, r.y + se * eye.y + hy, r.c.width / k, r.c.height / k);
                }
            }
            drawBoth(g, r.c, camOf(o, l), r.x + dx + hx, r.y + dy + hy, r.c.width / k, r.c.height / k);
            if (l.spin && !o.still) drawRotors(g, l.spin, dx + hx, dy + hy, t);
            return;
        }
        var rk = r.k || k;
        drawBoth(g, r.c, camOf(o, l), -r.l / rk + dx, (r.y0 || 0) - r.t / rk + dy, r.c.width / rk, r.c.height / rk);
    }

    // A run of parts drawn as their models: their shadows on the wall, what
    // their art holds beyond the models' outlines (flat, at their depths),
    // the models, then Inspector Pixel's rotors. The models' own sides stand
    // in for the edge copies.
    function drawModels(g, planned, run, eye, t, o, M) {
        var shade = o.shade !== false, k = planned.k;
        var hovers = run.map(function (l) { return hoverOf(l, t, o); });
        run.forEach(function (l) { if (shade && l.ras.shadow && !l.behind) drawShadow(g, l, eye, planned); });
        run.forEach(function (l, i) {
            var r = l.ras, h = hovers[i], cam = camOf(o, l);
            if (!r.left) return;
            var lay = cam && o.cam.layers[l.id];
            drawBoth(g, r.left, lay && lay.left ? { c: lay.left, mix: cam.mix } : null, r.x + l.s * eye.x + h.x, r.y + l.s * eye.y + h.y, r.c.width / k, r.c.height / k);
        });
        if (!M.draw(g, run, eye, hovers, { shade: shade, cam: o.cam || null })) {
            // The models could not draw (the GPU's context lost): the flat parts.
            run.forEach(function (l) { drawLayer(g, planned, l, eye, t, o); });
            return;
        }
        run.forEach(function (l, i) {
            if (l.spin && !o.still) drawRotors(g, l.spin, l.s * eye.x + hovers[i].x, l.s * eye.y + hovers[i].y, t);
        });
    }

    // A part's shadow on the wall behind it, where the wall is (above its
    // foot), offset by the light for the depth between them.
    function drawShadow(g, l, eye, planned) {
        var r = l.ras, sw = planned.wallS, wall = planned.cfg.wall;
        var gap = Math.max(0, depthOf(l.s) - wall.z);
        var ox = LIGHT.x * gap, oy = LIGHT.y * gap;
        var alpha = clamp(0.42 - gap * 0.0006, 0.16, 0.42);
        g.save();
        g.beginPath();
        g.rect(-PAD * 2, -PAD * 2, ART.width + PAD * 4, wall.y + PAD * 2 + sw * eye.y);
        g.clip();
        g.globalAlpha = alpha;
        g.drawImage(r.shadow, r.x + ox + sw * eye.x, r.y + oy + sw * eye.y, r.c.width / planned.k, r.c.height / planned.k);
        g.restore();
    }

    // Inspector Pixel's rotors: a pale disc with a blade turning in it.
    function drawRotors(g, spin, dx, dy, t) {
        spin.forEach(function (sp, i) {
            var cx = sp.x + dx, cy = sp.y + dy, rx = (sp.rx || 7) * 1.35, ry = (sp.ry || 2.5) * 1.5;
            g.save();
            g.fillStyle = 'rgba(214,232,246,0.42)';
            g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill();
            var a = t * 2 * Math.PI * 9 + i * 1.3, c = Math.cos(a);
            g.strokeStyle = 'rgba(44,72,95,0.85)'; g.lineWidth = 1.8; g.lineCap = 'round';
            g.beginPath(); g.moveTo(cx - rx * c, cy - ry * 0.35 * Math.sin(a)); g.lineTo(cx + rx * c, cy + ry * 0.35 * Math.sin(a)); g.stroke();
            g.restore();
        });
    }

    // The card's edge as the opening of a box: a soft shade just inside it.
    function drawRim(g) {
        var w = ART.width, h = ART.height, e = 34;
        g.save();
        [[0, 0, 0, e, 0, 0, w, e], [0, h, 0, h - e, 0, h - e, w, e], [0, 0, e, 0, 0, 0, e, h], [w, 0, w - e, 0, w - e, 0, e, h]].forEach(function (q) {
            var gr = g.createLinearGradient(q[0], q[1], q[2], q[3]);
            gr.addColorStop(0, 'rgba(4,8,14,0.34)'); gr.addColorStop(1, 'rgba(4,8,14,0)');
            g.fillStyle = gr; g.fillRect(q[4], q[5], q[6], q[7]);
        });
        g.restore();
    }

    // ── the live picture: the room cut from the camera's picture of the card ──

    // A layer's picture this frame: the camera's (with its share of the
    // fade) where the room has one for it, else the drawn art alone.
    function camOf(o, l) {
        var c = o && o.cam;
        return c && c.mix > 0 && c.layers && c.layers[l.id] ? { c: c.layers[l.id].c, mix: c.mix } : null;
    }
    function drawBoth(g, art, cam, x, y, w, h) {
        if (!cam) { g.drawImage(art, x, y, w, h); return; }
        var a = g.globalAlpha;
        if (cam.mix < 1) { g.drawImage(art, x, y, w, h); g.globalAlpha = a * cam.mix; }
        g.drawImage(cam.c, x, y, w, h);
        g.globalAlpha = a;
    }

    /**
     * Where a layer takes the camera's picture: the card itself, and for a
     * part only its own box (a figure's extension below it, drawn from its
     * art, is not on the card). X0, Y0, W, H: the layer's raster in scene
     * units. Null where they do not meet.
     */
    function camRegion(l, X0, Y0, W, H) {
        var x0 = 0, y0 = 0, x1 = ART.width, y1 = ART.height;
        if (l.kind === 'part' && l.box) {
            x0 = Math.max(x0, l.box.x); y0 = Math.max(y0, l.box.y);
            x1 = Math.min(x1, l.box.x + l.box.w); y1 = Math.min(y1, l.box.y + l.box.h);
        }
        x0 = Math.max(x0, X0); y0 = Math.max(y0, Y0); x1 = Math.min(x1, X0 + W); y1 = Math.min(y1, Y0 + H);
        return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
    }

    // A layer's raster in scene units: where it lies at rest, and its size.
    function rasterRect(l, k) {
        var r = l.ras, rk = r.k || k;
        return { x: l.kind === 'part' ? r.x : -r.l / rk, y: l.kind === 'part' ? r.y : (r.y0 || 0) - r.t / rk,
            w: r.c.width / rk, h: r.c.height / rk };
    }

    /**
     * Each layer's surface the camera sees: the layer's shape at rest, less
     * everything drawn in front of it (the card's own vignette aside), within
     * the card, and for a part within its own box. A photo holds only the
     * front surface: what a part hides (the wall behind the furniture, a part
     * behind another) is not in it, so there the drawn art stays and comes
     * into view as the room turns. Canvases in each layer's raster rect at
     * CAM_K, made once per room.
     */
    function cameraSurfaces(planned) {
        var cw = Math.round(ART.width * CAM_K), ch = Math.round(ART.height * CAM_K);
        var occ = canvas(cw, ch), og = occ.getContext('2d'), out = {};
        var layers = planned.layers.filter(function (l) { return l.ras && l.kind !== 'front'; });
        for (var i = layers.length - 1; i >= 0; i--) {
            var l = layers[i], r = l.ras, rr = rasterRect(l, planned.k);
            var vw = Math.max(1, Math.round(rr.w * CAM_K)), vh = Math.max(1, Math.round(rr.h * CAM_K));
            var reg = camRegion(l, rr.x, rr.y, rr.w, rr.h);
            if (reg) {
                var v = canvas(vw, vh), vg = v.getContext('2d');
                vg.drawImage(r.c, 0, 0, vw, vh);
                // Less what stands in front, widened by CAM_EDGE px: the
                // photo's soft edge round a part is the part's, not the wall's.
                vg.globalCompositeOperation = 'destination-out';
                for (var ox = -CAM_EDGE; ox <= CAM_EDGE; ox += CAM_EDGE) {
                    for (var oy = -CAM_EDGE; oy <= CAM_EDGE; oy += CAM_EDGE) vg.drawImage(occ, -rr.x * CAM_K + ox, -rr.y * CAM_K + oy);
                }
                // Only within the card (and a part's box).
                vg.globalCompositeOperation = 'destination-in';
                vg.fillStyle = '#000';
                vg.fillRect((reg.x - rr.x) * CAM_K, (reg.y - rr.y) * CAM_K, reg.w * CAM_K, reg.h * CAM_K);
                vg.globalCompositeOperation = 'source-over';
                out[l.id] = v;
            }
            og.drawImage(r.c, rr.x * CAM_K, rr.y * CAM_K, rr.w * CAM_K, rr.h * CAM_K);
        }
        occ.width = 0; occ.height = 0;
        return out;
    }

    // One layer cut from the rectified picture `rect` (the card's art space
    // at CAM_K): the drawn layer as it is (its padding round the card, its
    // edges, what it hides), and over it the camera's pixels on its surface
    // the camera sees (`seen`, cameraSurfaces). Where the camera saw no card
    // the art shows.
    var camScratch = null;
    function maskLayer(l, k, rect, seen, reuse) {
        var r = l.ras, rr = rasterRect(l, k);
        var mw = Math.max(1, Math.round(rr.w * CAM_K)), mh = Math.max(1, Math.round(rr.h * CAM_K));
        var m = reuse && reuse.c.width === mw && reuse.c.height === mh ? reuse.c : canvas(mw, mh);
        var mg = m.getContext('2d');
        mg.globalCompositeOperation = 'source-over'; mg.globalAlpha = 1;
        mg.clearRect(0, 0, mw, mh);
        mg.drawImage(r.c, 0, 0, mw, mh);
        if (seen) {
            if (!camScratch) camScratch = canvas(mw, mh);
            else if (camScratch.width < mw || camScratch.height < mh) {
                camScratch.width = Math.max(camScratch.width, mw); camScratch.height = Math.max(camScratch.height, mh);
            }
            var tg = camScratch.getContext('2d');
            tg.globalCompositeOperation = 'source-over';
            tg.clearRect(0, 0, camScratch.width, camScratch.height);
            tg.drawImage(seen, 0, 0);
            tg.globalCompositeOperation = 'source-in';
            tg.drawImage(rect, -rr.x * CAM_K, -rr.y * CAM_K, ART.width * CAM_K, ART.height * CAM_K);
            tg.globalCompositeOperation = 'source-over';
            if (l.kind === 'part') mg.drawImage(camScratch, 0, 0, mw, mh, 0, 0, mw, mh);
            else {
                // The wall, the floor, the decals: what the furniture hides,
                // and their sides round the card, in the camera's own colours
                // spread from what it saw round them (blurred), within the
                // layer's shape; the camera's pixels over that.
                spreadFill(camScratch, mw, mh);
                var fg = camFill.getContext('2d');
                fg.globalCompositeOperation = 'destination-in';
                fg.drawImage(r.c, 0, 0, mw, mh);
                fg.globalCompositeOperation = 'source-over';
                mg.drawImage(camFill, 0, 0, mw, mh, 0, 0, mw, mh);
            }
        }
        return { c: m };
    }

    // The camera's pixels spread into the gaps between them, coarse to fine:
    // each gap takes the colour round it, as if out of focus (into camFill,
    // w x h, the source's own pixels on top).
    var camFill = null, camLevels = [];
    function spreadFill(src, w, h) {
        if (!camFill) camFill = canvas(w, h);
        if (camFill.width < w || camFill.height < h) { camFill.width = Math.max(camFill.width, w); camFill.height = Math.max(camFill.height, h); }
        var og = camFill.getContext('2d');
        og.globalCompositeOperation = 'source-over';
        og.clearRect(0, 0, camFill.width, camFill.height);
        [32, 16, 8, 4].forEach(function (step, i) {
            var lw = Math.max(1, Math.round(w / step)), lh = Math.max(1, Math.round(h / step));
            var lv = camLevels[i] || (camLevels[i] = canvas(lw, lh));
            if (lv.width !== lw || lv.height !== lh) { lv.width = lw; lv.height = lh; }
            var lg = lv.getContext('2d');
            lg.clearRect(0, 0, lw, lh);
            lg.drawImage(src, 0, 0, w, h, 0, 0, lw, lh);
            // The coarsest twice: their averaged cover builds up, so the gaps fill.
            og.drawImage(lv, 0, 0, w, h);
            if (i < 2) og.drawImage(lv, 0, 0, w, h);
        });
        og.drawImage(src, 0, 0, w, h, 0, 0, w, h);
    }

    // A part's camera picture less its model's outline (sil, on the part's
    // raster): what the camera saw beyond the model, drawn flat.
    function cutOutline(src, sil, reuse) {
        var c = reuse && reuse.width === src.width && reuse.height === src.height ? reuse : canvas(src.width, src.height);
        var g = c.getContext('2d');
        g.globalCompositeOperation = 'source-over';
        g.clearRect(0, 0, c.width, c.height);
        g.drawImage(src, 0, 0);
        g.globalCompositeOperation = 'destination-out';
        g.drawImage(sil, 0, 0, c.width, c.height);
        g.globalCompositeOperation = 'source-over';
        return c;
    }

    // The models' module (an ES module, with three.js through the page's
    // import map), loaded only when a station's models are wanted.
    function importModule(url) { return import(url); }

    /**
     * The camera's frame rectified onto the card's art (1200 x 800 scene
     * units at CAM_K), on the GPU: h maps art (x, y) to the frame's pixels
     * (the 8 numbers of a homography, the ninth 1). One WebGL canvas for the
     * page, made the first time it is needed; null where WebGL is missing.
     */
    var rectifierMade = false, rectifierOne = null;
    function rectifier() {
        if (rectifierMade) return rectifierOne;
        rectifierMade = true;
        try { rectifierOne = makeRectifier(); } catch (e) { rectifierOne = null; }
        return rectifierOne;
    }
    function makeRectifier() {
        var d = doc();
        if (!d) return null;
        var cv = d.createElement('canvas');
        cv.width = Math.round(ART.width * CAM_K); cv.height = Math.round(ART.height * CAM_K);
        var gl = cv.getContext('webgl', { alpha: true, antialias: false, depth: false, preserveDrawingBuffer: true });
        if (!gl) return null;
        var vs = 'attribute vec2 p;varying vec2 v;void main(){v=p*0.5+0.5;gl_Position=vec4(p,0.0,1.0);}';
        // Full precision where the phone's GPU has it: in half precision
        // (mediump, on phones) the art-to-frame maths is off by a pixel or
        // so, which blurs and shifts the picture. Desktop browsers, the
        // tests' included, compute mediump in full precision anyway.
        var fs = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
            'varying vec2 v;uniform sampler2D t;uniform mat3 H;uniform vec2 s;' +
            'void main(){vec3 q=H*vec3(v.x*' + ART.width.toFixed(1) + ',(1.0-v.y)*' + ART.height.toFixed(1) + ',1.0);' +
            'vec2 f=q.xy/q.z/s;if(q.z<=0.0||f.x<0.0||f.y<0.0||f.x>1.0||f.y>1.0){gl_FragColor=vec4(0.0);return;}' +
            'gl_FragColor=texture2D(t,f);}';
        function shader(type, src) {
            var o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o);
            return gl.getShaderParameter(o, gl.COMPILE_STATUS) ? o : null;
        }
        var a = shader(gl.VERTEX_SHADER, vs), b = shader(gl.FRAGMENT_SHADER, fs);
        if (!a || !b) return null;
        var pr = gl.createProgram();
        gl.attachShader(pr, a); gl.attachShader(pr, b); gl.linkProgram(pr);
        if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
        gl.useProgram(pr);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
        var at = gl.getAttribLocation(pr, 'p');
        gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
        var tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        var uH = gl.getUniformLocation(pr, 'H'), uS = gl.getUniformLocation(pr, 's');
        gl.viewport(0, 0, cv.width, cv.height);
        return {
            run: function (frame, h) {
                if (!frame || !frame.width || !h || gl.isContextLost()) return null;
                gl.bindTexture(gl.TEXTURE_2D, tex);
                gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
                // GLSL's mat3 is column-major: the homography's columns.
                gl.uniformMatrix3fv(uH, false, [h[0], h[3], h[6], h[1], h[4], h[7], h[2], h[5], 1]);
                gl.uniform2f(uS, frame.width, frame.height);
                gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
                gl.drawArrays(gl.TRIANGLES, 0, 6);
                return gl.isContextLost() ? null : cv;
            }
        };
    }

    // ── the controller camera-mode.js drives ────────────────────────────────

    // A room left behind gives its canvas memory back at once: iOS Safari
    // keeps a canvas's memory until the canvas is shrunk, and caps the page's
    // total, and every station now has a room.
    function release(p) {
        if (!p || !p.layers) return;
        p.layers.forEach(function (l) {
            var r = l && l.ras;
            if (!r) return;
            [r.c, r.edge, r.shadow, r.left, r.sil].forEach(function (cv) { if (cv) { cv.width = 0; cv.height = 0; } });
            l.ras = null;
        });
    }
    function releaseCam(layers) {
        if (!layers) return;
        Object.keys(layers).forEach(function (id) {
            [layers[id] && layers[id].c, layers[id] && layers[id].left].forEach(function (m) { if (m) { m.width = 0; m.height = 0; } });
        });
    }

    // How far a box on the screen keeps from the nearest clue's ring (a full
    // ring's 20 px round its centre, also while the ring is still growing in).
    // Below zero it lies on one.
    function ringGap(box, rings) {
        return Math.min.apply(null, rings.map(function (r) {
            var x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2, reach = Math.max(20, (r.right - r.left) / 2);
            return Math.hypot(x - clamp(x, box.left, box.right), y - clamp(y, box.top, box.bottom)) - reach;
        }));
    }

    function cfgModule() { return global.CameraARConfig || null; }
    function copy(lang, key) { var c = cfgModule(); return c && c.copy ? c.copy(lang, key) : ''; }

    function injectStyles() {
        var d = doc();
        if (!d || d.getElementById('ar-depth-styles')) return;
        var s = d.createElement('style'); s.id = 'ar-depth-styles';
        s.textContent = [
            '.cam-depth{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;opacity:0;transition:opacity ' + FADE_MS + 'ms ease}',
            '.cam-depth.is-on{opacity:1}',
            '.cam-3d-btn{position:absolute;left:8px;top:8px;z-index:3;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border:1px solid rgba(247,249,251,.35);border-radius:22px;background:rgba(13,93,193,.92);color:#fff;font:700 14px/1 "Commissioner",system-ui,sans-serif;cursor:pointer;pointer-events:auto;box-shadow:0 4px 14px rgba(0,0,0,.4)}',
            '.cam-3d-btn:focus-visible{outline:2px solid #5FCB99;outline-offset:2px}',
            // In a bottom corner while a clue's ring is under the top one
            // (placeButton); the caption keeps clear of the button in each.
            '.cam-chrome.is-3d-low .cam-3d-btn{top:auto;bottom:8px}',
            '.cam-chrome.is-3d-right .cam-3d-btn{left:auto;right:8px}',
            '.cam-chrome.is-3d-low .cam-caption{bottom:60px}',
            '.cam-stage.is-held.is-zoomed .cam-chrome.has-3d:not(.is-3d-low) .cam-caption{top:60px}',
            '.cam-3d-hint{position:absolute;left:50%;top:10px;transform:translateX(-50%);max-width:88%;padding:7px 12px;border-radius:9px;background:rgba(11,16,24,.86);color:#F7F9FB;border:1px solid rgba(247,249,251,.16);font:600 clamp(12px,3.3vw,14px)/1.3 "Commissioner",system-ui,sans-serif;text-align:center;opacity:0;transition:opacity .35s ease;pointer-events:none}',
            '.cam-3d-hint.is-on{opacity:1}',
            '@media (prefers-reduced-motion: reduce){.cam-depth,.cam-3d-hint{transition:none}}'
        ].join('\n');
        d.head.appendChild(s);
    }

    function screenAngle() {
        try {
            var so = global.screen && global.screen.orientation;
            if (so && typeof so.angle === 'number') return so.angle;
            if (typeof global.orientation === 'number') return (global.orientation + 360) % 360;
        } catch (e) { /* the default */ }
        return 0;
    }

    // An iPhone asks for motion access (one answer covers orientation and
    // motion), from a tap; other browsers send the readings without asking.
    function permissionAsker() {
        var DOE = global.DeviceOrientationEvent, DME = global.DeviceMotionEvent;
        if (DOE && typeof DOE.requestPermission === 'function') return DOE;
        if (DME && typeof DME.requestPermission === 'function') return DME;
        return null;
    }
    // Chrome 152 and later have the question too, but answer it from the
    // site's sensor setting (allowed, unless somebody changed it) and send the
    // readings without it. The setting can be read without a tap, and only
    // 'prompt' leaves something to ask. An iPhone does not know the name, so
    // there the question stands.
    var sensorsSettled = false;
    (function () {
        try {
            if (!permissionAsker()) return;
            global.navigator.permissions.query({ name: 'accelerometer' }).then(function (p) {
                sensorsSettled = p.state === 'granted' || p.state === 'denied';
            }, function () { /* not known here: ask */ });
        } catch (e) { /* no permissions to read: ask */ }
    })();
    function needsPermission() { return !sensorsSettled && !!permissionAsker(); }
    // The same question from the screen view's "See in 3D" (js/scene-3d.js),
    // straight from its tap: one answer holds for the page, the camera view's
    // room included. Resolves true where the readings come (granted, or no
    // question to ask), false where they do not.
    function askMotion() {
        var asker = permissionAsker();
        if (!asker || motionGranted) return global.Promise.resolve(true);
        try {
            return asker.requestPermission().then(function (stt) {
                if (stt === 'granted') motionGranted = true;
                return motionGranted;
            }, function () { return false; });
        } catch (e) { return global.Promise.resolve(false); }
    }
    // Once per page, not per station (every station has a room): an iPhone's
    // motion access, once granted, holds for the page, so the next station's
    // room listens at once, with no button; the hint shows once. The same
    // holds for the models: they wait for a tap on "Tap to see in 3D", and
    // once tapped, the next station's models load at once, with no button.
    // tapped3d: the button was tapped on this page, for whatever it showed
    // (the camera view's time reports it).
    var motionGranted = false, hintDone = false, modelsTapped = false, tapped3d = false;

    /**
     * opts: { host (the camera's anchor: the 600 x 400 card frame), before
     *         (the node the room goes before: the overlay's root comes after),
     *         chrome (the stage's fixed layer, for the button and the hint),
     *         scene (the scene config), lang, reduced, keepCam (?room=forced),
     *         models (CameraARConfig.models(): draw the parts that have
     *         a 3D model as their models) }
     * Returns the controller: frame(ts, info) every screen frame, setLang,
     * destroy, state(). Null when the scene has no depth block or the
     * browser lacks what the room needs.
     */
    function attach(opts) {
        var cfg = opts && opts.scene && opts.scene.depth;
        var d = doc();
        if (!cfg || !d || !opts.host || typeof global.Blob !== 'function' || !global.URL || !global.URL.createObjectURL) return null;
        var probe = d.createElement('canvas');
        if (!probe.getContext || !probe.getContext('2d')) return null;
        // The clues move with their parts by the CSS translate property: a
        // browser without it keeps the flat card (its clues could not follow).
        try { if (!(global.CSS && global.CSS.supports && global.CSS.supports('translate', '1px 2px'))) return null; } catch (e) { return null; }
        injectStyles();
        var lang = opts.lang || 'en', reduced = !!opts.reduced;
        // ?room=forced (a phone test): the camera's picture even where the slow rule would stop it.
        var keepCam = !!opts.keepCam;
        var el = d.createElement('canvas');
        el.className = 'cam-depth';
        el.setAttribute('aria-hidden', 'true');
        el.width = 600; el.height = 400;
        if (opts.before && opts.before.parentNode === opts.host) opts.host.insertBefore(el, opts.before.nextSibling);
        else opts.host.appendChild(el);
        var g = el.getContext('2d');
        var tilt = createTilt();
        var planned = null, building = null, failed = null, on = false, slow = false, dead = false;
        var lastDraw = null, lastEye = null, backing = 0, costs = [], visibleSince = null, drawn = 0;
        var hint = null, btn = null, corner = 0, placedAt = -1e9, hintShown = false, motionOn = false, asked = false, animate = false;
        // The live picture: the layers cut from the camera's newest frame,
        // its sequence, when it was cut, the fade (0 drawn, 1 live), why it
        // stopped for good (false, or 'slow', 'webgl', 'lost'), the cost.
        var camLayers = null, camSeq = null, camAt = -1e9, camMix = 0, camOff = false, camCosts = [], camBuilds = 0;
        var camFresh = false, lastTs = null, camSeen = null;
        // The models: the station's parts that have one (from the manifest,
        // waiting for the tap), their painter (js/ar-models.js) once loaded,
        // whether they are loading, why they failed, why they were turned
        // off ('slow').
        var mParts = null, painter = null, mLoading = false, mFailed = null, mOff = false, mCount = 0;

        function onOrient(e) {
            if (!e || e.beta == null || e.gamma == null) return;
            tilt.orient(e.alpha, e.beta, e.gamma, screenAngle(), global.performance.now());
        }
        function listen() {
            if (motionOn || dead) return;
            motionOn = true;
            global.addEventListener('deviceorientation', onOrient);
        }
        // "Tap to see in 3D": on an iPhone it asks for motion access (not
        // under reduced motion, where the room holds still), and at a station
        // with models it is what shows them, on every phone. One tap does both.
        function wantsMotion() { return !reduced && !motionOn && needsPermission(); }
        function wantsTap() { return !!mParts && !modelsTapped && !mFailed && !mOff; }
        function ensureButton() {
            if (btn || asked || !opts.chrome) return;
            asked = true;
            btn = d.createElement('button');
            btn.type = 'button'; btn.className = 'cam-3d-btn';
            btn.textContent = copy(lang, 'depthButton');
            btn.addEventListener('click', function (e) {
                e.stopPropagation();
                tapped3d = true;
                var asker = wantsMotion() ? permissionAsker() : null;
                var done = function () { if (btn && btn.parentNode) btn.parentNode.removeChild(btn); btn = null; clearCorner(); };
                // The iPhone's question first: it must come straight from the tap.
                if (asker) {
                    try {
                        asker.requestPermission().then(function (stt) {
                            done();
                            if (stt === 'granted') { motionGranted = true; listen(); }
                        }, done);
                    } catch (err) { done(); }
                }
                if (opts.models) { modelsTapped = true; startModels(); }
                if (!asker) done();
            });
            opts.chrome.appendChild(btn);
            opts.chrome.classList.add('has-3d');
        }
        function clearCorner() { if (opts.chrome) opts.chrome.classList.remove('has-3d', 'is-3d-low', 'is-3d-right'); }
        // On a narrow phone the button is over half the picture wide and lay
        // on the rings near its corner, which could then not be tapped. With
        // the whole card on the screen it goes to the first corner with no
        // ring under it: the top left one, the bottom left, the bottom right
        // ("Whole card" has the fourth). With a ring in each, it takes the one
        // that leaves the rings most room.
        function placeButton(now) {
            if (now - placedAt < 200) return;
            placedAt = now;
            var chrome = opts.chrome, stage = chrome.getBoundingClientRect(), b = btn.getBoundingClientRect();
            var left = stage.left + 8, right = stage.right - 8 - b.width, low = stage.bottom - 8 - b.height;
            var rings = [].map.call(opts.host.querySelectorAll('.arov-hotspot'), function (n) { return n.getBoundingClientRect(); });
            var gaps = [[left, stage.top + 8], [left, low], [right, low]].map(function (c) {
                return ringGap({ left: c[0], top: c[1], right: c[0] + b.width, bottom: c[1] + b.height }, rings);
            });
            if (gaps[corner] >= 0) return;
            var to = gaps.findIndex(function (g) { return g >= 0; });
            if (to === -1) to = gaps.indexOf(Math.max.apply(null, gaps));
            if (gaps[to] < Math.min(0, gaps[corner] + 6)) return;   // hardly better: it stays
            corner = to;
            chrome.classList.toggle('is-3d-low', corner > 0);
            chrome.classList.toggle('is-3d-right', corner === 2);
        }
        function showHint() {
            if (hintShown || hintDone || !opts.chrome || reduced) return;
            hintShown = true; hintDone = true;
            hint = d.createElement('div');
            hint.className = 'cam-3d-hint';
            hint.setAttribute('role', 'status');
            hint.textContent = copy(lang, 'depthHint');
            opts.chrome.appendChild(hint);
            global.setTimeout(function () { if (hint) hint.classList.add('is-on'); }, 30);
            global.setTimeout(function () { if (hint) hint.classList.remove('is-on'); }, 3800);
            global.setTimeout(function () { if (hint && hint.parentNode) hint.parentNode.removeChild(hint); hint = null; }, 4400);
        }
        if (!reduced && (!needsPermission() || motionGranted)) listen();

        function build() {
            if (building || planned || failed) return;
            var src = opts.scene.targetImg;
            building = global.fetch(src).then(function (r) {
                if (!r.ok) throw new Error('art ' + r.status);
                return r.text();
            }).then(function (text) {
                var art = parseArt(text);
                var p = plan(art, cfg);
                if (p.problems.length) throw new Error('depth plan: ' + p.problems.join('; '));
                var low = false;
                try { low = typeof global.navigator.deviceMemory === 'number' && global.navigator.deviceMemory <= 2; } catch (e) { low = false; }
                p.k = low ? RASTER_K_LOW : RASTER_K;
                p.cfg = cfg; p.wallS = factor(cfg.wall.z);
                return buildRasters(art, p, p.k);
            }).then(function (p) {
                if (dead) { release(p); return; }
                planned = p;
                animate = !reduced && p.layers.some(function (l) { return l.hover || l.spin; });
                lastDraw = null;
                loadModels();
            }, function (e) {
                failed = String(e && e.message || e);
            });
        }

        // The station's models, when they are on: the manifest's entry for
        // the station first (so the button knows the station has models),
        // then, once "Tap to see in 3D" is tapped, the module and the models
        // themselves. Until they are in, and if they fail, the parts stay flat.
        function loadModels() {
            if (!opts.models || mLoading || mParts || painter || mFailed || dead || !planned) return;
            var key = modelKey(opts.scene);
            if (!key) { mFailed = 'no station key'; return; }
            mLoading = true;
            global.fetch(MODELS_DIR + 'models.json').then(function (r) {
                if (!r.ok) throw new Error('models ' + r.status);
                return r.json();
            }).then(function (man) {
                mLoading = false;
                if (dead) return;
                var parts = modelParts(planned.layers, man && man.stations && man.stations[key]).filter(function (x) { return x.layer.ras; });
                if (!parts.length) throw new Error('no models for ' + key);
                mCount = parts.length;
                mParts = parts;
                startModels();
            }).then(null, function (e) {
                mLoading = false;
                mFailed = String(e && e.message || e);
            });
        }
        function startModels() {
            if (!mParts || !modelsTapped || mLoading || painter || mFailed || dead) return;
            mLoading = true;
            global.Promise.resolve().then(function () {
                return importModule(new global.URL(MODELS_MODULE, d.baseURI).href);
            }).then(function (mod) {
                return mod.createPainter({ parts: mParts, base: MODELS_DIR, k: planned.k, depthOf: depthOf, doc: d });
            }).then(function (p) {
                mLoading = false;
                if (dead || !p) { if (p) p.dispose(); return; }
                painter = p; lastDraw = null;
            }, function (e) {
                mLoading = false;
                mFailed = String(e && e.message || e);
            });
        }
        function modelsOn() { return painter && !mOff ? painter : null; }

        function setBacking(scale) {
            // The canvas is the card frame (600 x 400 CSS px), drawn at the
            // card's size on the screen (zoom included), within reason.
            var dpr = global.devicePixelRatio || 1;
            var want = clamp(scale * dpr, 1, 3.2);
            var px = 600 * want * 400 * want;
            if (px > 2.6e6) want = Math.sqrt(2.6e6 / (600 * 400));
            if (backing && Math.abs(want - backing) / backing < 0.12) return false;
            backing = want;
            el.width = Math.round(600 * want); el.height = Math.round(400 * want);
            return true;
        }

        function parallaxClues(eye) {
            var ov = global.AROverlay;
            if (!ov || typeof ov.cameraParallax !== 'function') return;
            if (!eye) { ov.cameraParallax(null); return; }
            ov.cameraParallax(function (f, x, y) {
                var s = f ? clueFactorAt(planned.layers, cfg, f, x, y) : factorAt(planned.layers, cfg, x, y);
                return [s * eye.x, s * eye.y];
            });
        }

        function setOn(v) {
            if (on === v) return;
            on = v;
            el.classList.toggle('is-on', v);
            if (!v) { parallaxClues(null); visibleSince = null; }
        }

        var api = {
            /**
             * Every screen frame. info: { show (the card is pinned or held),
             * pose (the tracker's newest pose: { world, seq } or null), front
             * (a clue is open), scale (on-screen px per card-frame px, zoom
             * included) }.
             */
            frame: function (ts, info) {
                if (dead) return;
                var now = ts == null ? global.performance.now() : ts;
                if (info.pose && info.pose.seq !== api._poseSeq) { api._poseSeq = info.pose.seq; tilt.pose(info.pose.world, now); }
                if (!info.show || slow) { setOn(false); return; }
                build();
                if (!planned) return;
                // The sensor setting may be read only after the room is made.
                if (!reduced && !motionOn && (!needsPermission() || motionGranted)) listen();
                // The hint waits for the button, for the manifest's answer on
                // whether the station has models (the button's other reason),
                // and for the motion sensors: without them a tilt turns nothing.
                if (wantsMotion() || wantsTap()) ensureButton();
                else if (!hintShown && !btn && tilt.sensing(now) && !(opts.models && !mParts && !mFailed) &&
                    visibleSince != null && now - visibleSince > 1600) showHint();
                if (btn && !info.front) placeButton(now);
                // Under reduced motion the room holds its rest view (a clue open: FRONT_K of it).
                var eye = reduced ? viewGoal({ x: 0, y: 0 }, REST, !!info.front) : tilt.step(now, !!info.front);
                if (api._eye) eye = { x: api._eye.x, y: api._eye.y };
                // The live picture: while the camera sees the card, the room
                // is cut from its newest frame; held, the drawn art fades back.
                var camGoal = 0;
                if (info.cam && info.cam.frame && info.cam.h && !camOff) {
                    if (info.cam.seq !== camSeq && now - camAt >= CAM_MIN_MS) { camSeq = info.cam.seq; camAt = now; buildCam(info.cam); }
                    if (camLayers && !camOff) camGoal = 1;
                }
                var dtm = lastTs == null ? 0 : Math.max(0, Math.min(100, now - lastTs));
                lastTs = now;
                var mix0 = camMix;
                camMix = reduced ? camGoal : (camGoal > camMix ? Math.min(camGoal, camMix + dtm / FADE_MS) : Math.max(camGoal, camMix - dtm / FADE_MS));
                var camMoved = camFresh || camMix !== mix0;
                camFresh = false;
                var resized = setBacking(info.scale || 1);
                var moving = !lastEye || Math.abs(eye.x - lastEye.x) > 0.25 || Math.abs(eye.y - lastEye.y) > 0.25;
                // Animations at up to 30 frames a second when nothing else moves.
                if (lastDraw != null && !resized && !moving && !camMoved && !(animate && now - lastDraw >= 32)) return;
                var sc = el.width / ART.width;
                g.setTransform(sc, 0, 0, sc, 0, 0);
                var d0 = global.performance.now();
                drawRoom(g, planned, eye, now / 1000, { still: reduced, cam: camMix > 0 ? { mix: camMix, layers: camLayers } : null, models: modelsOn() });
                if (on) watchSpeed(global.performance.now() - d0, now);
                lastDraw = now; drawn += 1;
                if (moving || resized || !lastEye) { lastEye = { x: eye.x, y: eye.y }; parallaxClues(eye); }
                if (!on) { setOn(true); visibleSince = now; }
            },
            /** The card was found again after a loss: the tracker's turn starts from the front. */
            found: function () { tilt.reset(); },
            /**
             * For the camera view's time (ar_camera_time): whether the room is
             * shown, its live picture's fade (1: cut from the camera), whether
             * its parts are drawn as their models, and whether the phone's
             * motion sensors turn it.
             */
            shown: function () {
                return { on: on, mix: camMix, models: !!(on && modelsOn()),
                    tilt: !!(on && !reduced && tilt.sensing(global.performance.now())) };
            },
            setLang: function (l) {
                lang = l === 'el' ? 'el' : 'en';
                if (btn) btn.textContent = copy(lang, 'depthButton');
                if (hint) hint.textContent = copy(lang, 'depthHint');
            },
            destroy: function () {
                dead = true;
                if (motionOn) global.removeEventListener('deviceorientation', onOrient);
                parallaxClues(null);
                [el, btn, hint].forEach(function (n) { if (n && n.parentNode) n.parentNode.removeChild(n); });
                clearCorner();
                if (painter) { painter.dispose(); painter = null; }
                release(planned);
                releaseCam(camLayers); camLayers = null;
                releaseCam(camSeen && Object.keys(camSeen).reduce(function (o, id) { o[id] = { c: camSeen[id] }; return o; }, {})); camSeen = null;
                planned = null;
                el.width = 0; el.height = 0;
            },
            state: function () {
                var ts = tilt.state();
                var sorted = costs.slice().sort(function (a, b) { return a - b; });
                return { ready: !!planned, failed: failed, on: on, slow: slow, source: ts.source, map: ts.map,
                    eye: { x: +ts.eye.x.toFixed(2), y: +ts.eye.y.toFixed(2) }, rest: ts.rest, drawn: drawn, layers: planned ? planned.layers.length : 0,
                    backing: +backing.toFixed(2), button: !!btn, motion: motionOn,
                    // the models: asked for, loading, how many parts, drawn, why they failed or were turned off
                    models: { want: !!opts.models, tapped: !!opts.models && modelsTapped, loading: mLoading, parts: mCount, on: !!modelsOn(), failed: mFailed, off: mOff },
                    drawMs: sorted.length ? +sorted[Math.floor(sorted.length / 2)].toFixed(1) : null,
                    // the live picture: its fade (1: cut from the camera), how often it was cut, why it
                    // stopped for good (false, 'slow', 'webgl', 'lost'), the cut's median cost (ms)
                    cam: { mix: +camMix.toFixed(2), builds: camBuilds, off: camOff,
                        ms: camCosts.length ? +camCosts.slice().sort(function (a, b) { return a - b; })[Math.floor(camCosts.length / 2)].toFixed(1) : null } };
            },
            // For the browser tests: draw the room at a given eye offset, with
            // or without the light's additions, into a canvas of their own.
            _render: function (eye, opts2) {
                if (!planned) return null;
                var c = canvas(ART.width, ART.height), cg = c.getContext('2d');
                drawRoom(cg, planned, eye || { x: 0, y: 0 }, 0, { shade: !(opts2 && opts2.shade === false), still: true,
                    models: opts2 && opts2.models === false ? null : modelsOn() });
                return c;
            },
            // For the browser tests: hold the view at an eye offset (scene
            // units), or null to give it back to the tilt.
            _eye: null,
            _tilt: tilt
        };

        // Cut every layer from the camera's frame (camera-mode.js passes the
        // frame the pose came from, and the art-to-frame homography).
        function buildCam(cam) {
            // A frame not drawn yet: no picture this time, the next one tries.
            if (!cam.frame.width || !cam.frame.height) return;
            var t0 = global.performance.now();
            var R = rectifier();
            if (!R) { camOff = 'webgl'; return; }               // no WebGL here
            var rect = R.run(cam.frame, cam.h);
            if (!rect) { camOff = 'lost'; return; }             // the GPU's context was lost
            if (!camSeen) camSeen = cameraSurfaces(planned);
            var next = camLayers || {};
            planned.layers.forEach(function (l) {
                if (!l.ras || l.kind === 'front' || !camSeen[l.id]) return;
                var prev = next[l.id], m = maskLayer(l, planned.k, rect, camSeen[l.id], prev);
                // A model's part: its front's picture changed (v), and what lies beyond its outline (left).
                m.v = (prev && prev.v || 0) + 1;
                if (l.ras.sil) m.left = cutOutline(m.c, l.ras.sil, prev && prev.left);
                next[l.id] = m;
            });
            camLayers = next; camBuilds += 1; camFresh = true;
            camCosts.push(global.performance.now() - t0);
            if (camCosts.length > CAM_N) camCosts.shift();
            if (!api._noSlow && !keepCam && camCosts.length >= CAM_N) {
                var s = camCosts.slice().sort(function (a, b) { return a - b; });
                if (s[Math.floor(s.length / 2)] > CAM_CUT_MS) camOff = 'slow';
            }
        }

        // The room's own drawing time (ms), not the page's frame rate: the
        // card tracker sets that, and a phone that draws the room easily may
        // still show few frames a second.
        function watchSpeed(ms, now) {
            if (visibleSince == null || now - visibleSince < 1000) return;
            costs.push(ms);
            if (costs.length > SLOW_N) costs.shift();
            if (api._noSlow || costs.length < SLOW_N) return;
            var sorted = costs.slice().sort(function (a, b) { return a - b; });
            if (sorted[Math.floor(sorted.length / 2)] > SLOW_DRAW_MS) {
                // The models go first; the room only if it is still too slow without them.
                if (modelsOn()) { mOff = 'slow'; costs = []; lastDraw = null; return; }
                slow = true; setOn(false);
            }
        }
        // Local tests only: a software-rendered browser is slow by nature.
        try { api._noSlow = !!(global.MARSVET_DEPTH_TEST_FAST === true && /^(127\.0\.0\.1|localhost)$/.test(global.location.hostname)); } catch (e) { api._noSlow = false; }
        return api;
    }

    var api = {
        attach: attach,
        /** Whether "Tap to see in 3D" was tapped on this page (the camera view's time reports it). */
        tapped: function () { return tapped3d; },
        // What js/scene-3d.js draws a teacher's scene with: the same room, tilt,
        // motion access and models as the camera view's.
        kit: {
            scenePlan: scenePlan, buildRasters: buildRasters, drawRoom: drawRoom, release: release,
            createTilt: createTilt, factorAt: factorAt, viewGoal: viewGoal, factor: factor, depthOf: depthOf,
            screenAngle: screenAngle, needsMotion: needsPermission, askMotion: askMotion,
            motionAllowed: function () { return !needsPermission() || motionGranted; },
            importModule: importModule, MODELS_MODULE: MODELS_MODULE,
            ART: ART, EYE_D: EYE_D, REST: REST, TILT_MAX: TILT_MAX, SMOOTH_S: SMOOTH_S,
            RASTER_K: RASTER_K, RASTER_K_LOW: RASTER_K_LOW, SLOW_DRAW_MS: SLOW_DRAW_MS, SLOW_N: SLOW_N, FADE_MS: FADE_MS
        },
        // The pure parts, for the unit tests.
        _logic: {
            parseArt: parseArt, serialize: serialize, plan: plan, layerSvg: layerSvg, factor: factor, depthOf: depthOf,
            floorFactor: floorFactor, partFactor: partFactor, factorAt: factorAt, clueFactor: clueFactor, clueFactorAt: clueFactorAt,
            orientMatrix: orientMatrix, turnBetween: turnBetween, screenTurn: screenTurn,
            poseAngles: poseAngles, eyeFor: eyeFor, calibrate: calibrate, createTilt: createTilt,
            viewGoal: viewGoal, camRegion: camRegion, cameraSurfaces: cameraSurfaces, CAM_K: CAM_K, CAM_CUT_MS: CAM_CUT_MS,
            modelKey: modelKey, modelParts: modelParts, MODELS_DIR: MODELS_DIR, MODELS_MODULE: MODELS_MODULE,
            scenePlan: scenePlan, SCENE_LIFT: SCENE_LIFT, SCENE_DEEP_MAX: SCENE_DEEP_MAX, SCENE_FLAT_Z: SCENE_FLAT_Z, SCENE_FLAT_THICK: SCENE_FLAT_THICK,
            ART: ART, EYE_D: EYE_D, REST: REST, TILT_GAIN: TILT_GAIN, TILT_MAX: TILT_MAX, EYE_MAX: EYE_MAX, FRONT_K: FRONT_K,
            RECENTRE_S: RECENTRE_S, PAD: PAD, SLOW_DRAW_MS: SLOW_DRAW_MS, SLOW_N: SLOW_N,
            TRACK_DEAD: TRACK_DEAD, CAL_SEEN: CAL_SEEN, CAL_N: CAL_N, CAL_CLEAR: CAL_CLEAR, JUMP: JUMP, G_MAX: G_MAX
        }
    };
    global.ARDepth = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
