/**
 * The stations' 3D models in the camera view's 3D room (js/ar-depth.js).
 *
 * WHAT IT DRAWS. Each part of a station's room that has a model (the
 * manifest, assets/models/stations/models.json) is drawn as that model in
 * place of its flat cut-out. The model is fitted into the part's object on
 * the card (its box in the art's units), its front at the part's own depth,
 * reaching back as far as the room allows; at rest (seen straight through
 * the card) every point of the model lands where the print has it, so the
 * room at rest is still the card, and as the view turns the model shows its
 * sides. Each model is laid so that the room's own rule holds for every point
 * of it: a point at depth z moves s(z) = -z / (EYE_D - z) times the eye's
 * offset, as the room's layers do.
 *
 * THE FRONTS. The card's picture (or, while the camera sees the card, the
 * camera's own picture of it, as the room's other layers take it) is laid on
 * the surfaces the eye sees at rest: each point takes the picture where the
 * print has it, unless another part of the same model stands in front of it
 * there at rest (a depth map seen from the rest view). The rest of the model
 * (its sides, what a turn reveals) keeps the model's own colours. A light
 * from above and to the left in front, as the room's shadows have it, shades
 * the sides; a surface facing the eye is as bright as the print.
 *
 * HOW IT DRAWS. One WebGL canvas for the page (three.js 0.160.1, vendored),
 * as large as the room's canvas. The room draws back to front; a run of
 * parts with models is rendered there (each model on its own, so their order
 * is the room's), and copied into the room's canvas in its place, so the
 * parts in front of a model still cover it. What a part's art holds beyond
 * its model's outline (a second lamp, a glow, a label) stays flat at the
 * part's depth (`left`, ar-depth.js draws it).
 *
 * The maths are pure functions, exported for tests/unit/ar-models.test.mjs;
 * three.js is imported only when a station's models load.
 */

export const ART = { width: 1200, height: 800 };
export const C = { x: ART.width / 2, y: ART.height / 2 };
export const EYE_D = 1800;
// The light: from above and to the left, in front (the room's LIGHT, its
// shadows falling right and down on the wall). A surface facing the eye is as
// bright as the print; one turned away from the light keeps AMBIENT of it.
export const LIGHT = norm([-0.16, 0.3, 1]);
export const AMBIENT = 0.55;
// A surface takes the card's picture where it faces the eye at rest: fully
// from FRONT_FULL (the art-space normal's z, either way: a model's thin sheet
// may face the eye with its back), not at all below FRONT_NONE.
export const FRONT_NONE = 0.1, FRONT_FULL = 0.35;
// A point the model hides from itself at rest (more than REST_HIDE units
// behind the surface seen there) keeps the model's colours.
export const REST_HIDE = [1.5, 4];
// The outline of a model at rest, widened by EDGE units: the art within it is
// the model's, beyond it the part's own flat art stays (`left`). The widening
// takes only the art's own edge (its outline's last few units): where the art
// goes on past the model (a counter drawn down to the floor, its model on
// legs), the art stays to the model's very edge, so at rest no seam shows.
export const EDGE = 2;
// Where the art goes on past the model, it also reaches UNDER units in under
// the model's edge, so a face of the model a little behind its front (a
// counter's drawers behind its lip) opens no seam there as the view turns.
export const UNDER = 10;
// Where the print has nothing of the object (its art clear within CUT_REACH
// units), the model is cut away right through, so a turn never shows its
// inside where its front was cut, nor an edge that runs past the print's.
export const CUT_REACH = 3;
// The WebGL canvas: at most GL_MAX_PX pixels (the room's canvas may be
// larger on a large phone; the models then draw a little softer).
export const GL_MAX_PX = 2.2e6;

function norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

/** How far a point at depth z moves per unit of the eye's offset (ar-depth.js factor). */
export function factor(z, d = EYE_D) { return -z / (d - z); }

/**
 * The model's own box (bb: { min: [x, y, z], max: [x, y, z] }, y up, its front
 * towards +z) fitted to the part: x and y onto the object's box on the card
 * (art: [x, y, w, h], the art's units, y down), z from its front at zf back
 * `deep` units. Returns the art-space point (X, Y down, Z) of a model point.
 */
export function fitter(bb, art, zf, deep) {
    const sx = art[2] / Math.max(1e-9, bb.max[0] - bb.min[0]);
    const sy = art[3] / Math.max(1e-9, bb.max[1] - bb.min[1]);
    const sz = deep / Math.max(1e-9, bb.max[2] - bb.min[2]);
    return {
        sx, sy, sz,
        point: (x, y, z) => [art[0] + (x - bb.min[0]) * sx, art[1] + (bb.max[1] - y) * sy, zf - (bb.max[2] - z) * sz],
        // A normal in art space (y down), unnormalised scale undone.
        normal: (nx, ny, nz) => norm([nx / sx, -ny / sy, nz / sz]),
    };
}

/**
 * An art-space point (X, Y down, Z) to the room's 3D space (x right, y up,
 * z out of the card), so that seen from the rest eye (EYE_D in front of the
 * card's centre) it lands at (X, Y) on the card: the room's layers are drawn
 * the same way (a layer at rest is the print).
 */
export function warp(X, Y, Z, d = EYE_D) {
    const f = (d - Z) / d;
    return [C.x + (X - C.x) * f, -(C.y + (Y - C.y) * f), Z];
}
/** An art-space normal (y down) at (X, Y, Z), carried through warp (its Jacobian's inverse transpose), y up. */
export function warpNormal(n, X, Y, Z, d = EYE_D) {
    const f = (d - Z) / d;
    const a = n[0] / f, b = n[1] / f, c = n[2] + (n[0] * (X - C.x) + n[1] * (Y - C.y)) / (d * f);
    return norm([a, -b, c]);
}

/** Where a point of 3D space lands on the card (the art's units, y down) seen from the eye at offset `eye`. */
export function project(p, eye, d = EYE_D) {
    const ex = C.x + eye.x, ey = -(C.y + eye.y), k = d / (d - p[2]);
    return [ex + (p[0] - ex) * k, -(ey + (p[1] - ey) * k)];
}

/**
 * The view from the eye at offset `eye` (the art's units, y down): the eye's
 * place in 3D space and the off-axis frustum at `near` that draws the card
 * exactly on the canvas (x 0 to 1200, y 0 to 800).
 */
export function frustum(eye, near, d = EYE_D) {
    const ex = C.x + eye.x, ey = C.y + eye.y, s = near / d;
    return { pos: [ex, -ey, d], left: -ex * s, right: (ART.width - ex) * s, top: ey * s, bottom: (ey - ART.height) * s };
}
/** The rest eye's frustum onto a rectangle of the card (R: { x, y, w, h }), for the depth map. */
export function restFrustum(R, near, d = EYE_D) {
    const s = near / d;
    return { pos: [C.x, -C.y, d], left: (R.x - C.x) * s, right: (R.x + R.w - C.x) * s, top: (C.y - R.y) * s, bottom: (C.y - R.y - R.h) * s };
}

/**
 * The model's place on the card for the eye at `eye` (the art's units): its
 * box on the card moved as its front (zf) and its back (zb) move, and by its
 * hover (h). Everything the model draws lies inside.
 */
export function screenRect(art, zf, zb, eye, h = { x: 0, y: 0 }, d = EYE_D) {
    const a = factor(zf, d), b = factor(zb, d);
    const dx0 = Math.min(a * eye.x, b * eye.x), dx1 = Math.max(a * eye.x, b * eye.x);
    const dy0 = Math.min(a * eye.y, b * eye.y), dy1 = Math.max(a * eye.y, b * eye.y);
    return { x: art[0] + dx0 + h.x, y: art[1] + dy0 + h.y, w: art[2] + dx1 - dx0, h: art[3] + dy1 - dy0 };
}

/** How much a surface whose art-space normal is n takes the card's picture (0 to 1). */
export function frontWeight(n) { return smoothstep(FRONT_NONE, FRONT_FULL, Math.abs(n[2])); }

/**
 * The shade of a surface with normal n (3D space, y up): 1 facing the eye,
 * brighter towards the light, AMBIENT turned from it.
 */
export function shade(n) {
    const d = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
    return AMBIENT + (1 - AMBIENT) * d / LIGHT[2];
}

const VERTEX = `
attribute vec2 artUv;
attribute float front;
varying vec2 vUv;
varying vec2 vArt;
varying float vFront;
varying vec3 vN;
varying float vZ;
void main() {
    vUv = uv; vArt = artUv; vFront = front; vN = normal;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vZ = w.z;
    gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAGMENT = `
#include <packing>
#define CUT_ALPHA 0.08
uniform sampler2D map;
uniform sampler2D artMap;
uniform sampler2D camMap;
uniform sampler2D restDepth;
uniform float camMix;
uniform float useRest;
uniform float restNear;
uniform float restFar;
uniform float eyeD;
uniform vec3 light;
uniform float ambient;
uniform float lit;
uniform vec2 hide;
uniform float cut;
uniform vec2 reach;
varying vec2 vUv;
varying vec2 vArt;
varying float vFront;
varying vec3 vN;
varying float vZ;
// The art's most opaque within reach of p.
float near(vec2 p) {
    float a = texture2D(artMap, p).a;
    a = max(a, texture2D(artMap, p + vec2(reach.x, 0.0)).a);
    a = max(a, texture2D(artMap, p - vec2(reach.x, 0.0)).a);
    a = max(a, texture2D(artMap, p + vec2(0.0, reach.y)).a);
    a = max(a, texture2D(artMap, p - vec2(0.0, reach.y)).a);
    a = max(a, texture2D(artMap, p + 0.7 * reach).a);
    a = max(a, texture2D(artMap, p - 0.7 * reach).a);
    a = max(a, texture2D(artMap, p + 0.7 * vec2(reach.x, -reach.y)).a);
    a = max(a, texture2D(artMap, p - 0.7 * vec2(reach.x, -reach.y)).a);
    return a;
}
void main() {
    vec3 base = texture2D(map, vUv).rgb;
    vec4 pic = texture2D(artMap, vArt);
    if (camMix > 0.0) pic = mix(pic, texture2D(camMap, vArt), camMix);
    float seen = 1.0;
    if (useRest > 0.5) {
        float zs = eyeD + perspectiveDepthToViewZ(texture2D(restDepth, vArt).x, restNear, restFar);
        seen = 1.0 - smoothstep(hide.x, hide.y, zs - vZ);
    }
    // What the eye sees of the model at rest is the print's own art, its
    // transparency included (a shelf's half-clear back shows the wall behind,
    // as printed). Where the print has nothing of the object there (between
    // a shelf's boards, round its outline), the model is cut away: at rest it
    // covers exactly what the print shows. Where the print has nothing of the
    // object within reach, the model goes, right through and whichever way it
    // faces, so a turn never shows its inside or an edge the print does not
    // have. The rest (its sides, what a turn reveals) keeps the model's own
    // colours.
    float w = clamp(vFront * seen, 0.0, 1.0);
    if (cut > 0.5 && pic.a < CUT_ALPHA && (w > 0.5 || near(vArt) < CUT_ALPHA)) discard;
    vec3 col = cut > 0.5 ? mix(base, pic.rgb, w) : mix(base, pic.rgb, w * pic.a);
    float alpha = cut > 0.5 ? mix(1.0, pic.a, w) : 1.0;
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    float sh = ambient + (1.0 - ambient) * max(dot(n, light), 0.0) / light.z;
    col *= mix(1.0, min(sh, 1.15), lit);
    gl_FragColor = vec4(col * alpha, alpha);
}`;

// One WebGL canvas and renderer for the page, made when the first station's
// models load, kept for the next (a station left gives its models back).
let shared = null;

async function three() {
    const [THREE, gltf, mesh] = await Promise.all([
        import('three'),
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/libs/meshopt_decoder.module.js'),
    ]);
    return { THREE, GLTFLoader: gltf.GLTFLoader, MeshoptDecoder: mesh.MeshoptDecoder };
}

function renderer(T, doc) {
    if (shared && !shared.lost) return shared;
    const canvas = doc.createElement('canvas');
    canvas.width = 2; canvas.height = 2;
    const r = new T.WebGLRenderer({ canvas, alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default' });
    r.autoClear = false;
    r.setPixelRatio(1);
    r.outputColorSpace = T.LinearSRGBColorSpace;
    const one = { r, canvas, lost: false, w: 0, h: 0 };
    canvas.addEventListener('webglcontextlost', () => { one.lost = true; });
    shared = one;
    return one;
}

/**
 * Load a station's models and make its painter.
 *   parts   [{ layer (the room's part layer, with .ras), model ({ file, art, deep }) }]
 *   base    the models' folder (a URL ending in /)
 *   k       the room's raster scale (px per unit)
 *   depthOf the room's factor-to-depth (ar-depth.js)
 *   doc     the document
 * Resolves to the painter: has(layer), draw(g, run, eye, hovers, o),
 * state(), dispose(). Each part's layer gets ras.sil (its model's outline
 * at rest, widened by EDGE) and ras.left (its art beyond that outline).
 */
export async function createPainter(opts) {
    const { THREE: T, GLTFLoader, MeshoptDecoder } = await three();
    const doc = opts.doc || globalThis.document;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const R = renderer(T, doc);
    const view = new T.PerspectiveCamera();
    const restCam = new T.PerspectiveCamera();
    const lightV = new T.Vector3(LIGHT[0], LIGHT[1], LIGHT[2]);
    const items = new Map();
    let dead = false;

    // Each file once: a station may show one model at several parts (three outdoor units).
    const files = new Map();
    const fetchOnce = (f) => { if (!files.has(f)) files.set(f, loader.loadAsync(opts.base + f)); return files.get(f); };
    const loaded = await Promise.all(opts.parts.map((p) => fetchOnce(p.model.file).then((g) => ({ p, g }))));
    if (dead) return null;
    for (const { p, g } of loaded) items.set(p.layer, build(p, g));

    function build(p, gltf) {
        const l = p.layer, m = p.model, k = opts.k;
        let src = null;
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o) => { if (o.isMesh && !src) src = o; });
        const geo = src.geometry, mw = src.matrixWorld, nm = new T.Matrix3().getNormalMatrix(mw);
        const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv, n = pos.count;
        const v = new T.Vector3(), w = new T.Vector3();
        const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
        const bb = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
        for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(mw);
            P[3 * i] = v.x; P[3 * i + 1] = v.y; P[3 * i + 2] = v.z;
            for (let a = 0; a < 3; a++) { bb.min[a] = Math.min(bb.min[a], P[3 * i + a]); bb.max[a] = Math.max(bb.max[a], P[3 * i + a]); }
            if (nor) { w.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); N[3 * i] = w.x; N[3 * i + 1] = w.y; N[3 * i + 2] = w.z; }
            else N[3 * i + 2] = 1;
        }
        const zf = opts.depthOf(l.s), zb = zf - m.deep;
        const fit = fitter(bb, m.art, zf, m.deep);
        // The part's raster (and the camera's picture of it) covers this rectangle.
        const rr = { x: l.ras.x, y: l.ras.y, w: l.ras.c.width / k, h: l.ras.c.height / k };
        const pos2 = new Float32Array(n * 3), nor2 = new Float32Array(n * 3), art = new Float32Array(n * 2), front = new Float32Array(n), flat = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
            const q = fit.point(P[3 * i], P[3 * i + 1], P[3 * i + 2]);
            const na = fit.normal(N[3 * i], N[3 * i + 1], N[3 * i + 2]);
            const wp = warp(q[0], q[1], q[2]), wn = warpNormal(na, q[0], q[1], q[2]);
            pos2.set(wp, 3 * i); nor2.set(wn, 3 * i);
            art[2 * i] = (q[0] - rr.x) / rr.w; art[2 * i + 1] = 1 - (q[1] - rr.y) / rr.h;
            front[i] = frontWeight(na);
            flat[2 * i] = (q[0] - rr.x) * k; flat[2 * i + 1] = (q[1] - rr.y) * k;
        }
        const g2 = new T.BufferGeometry();
        g2.setAttribute('position', new T.BufferAttribute(pos2, 3));
        g2.setAttribute('normal', new T.BufferAttribute(nor2, 3));
        if (uv) {
            const U = new Float32Array(n * 2);
            for (let i = 0; i < n; i++) { U[2 * i] = uv.getX(i); U[2 * i + 1] = uv.getY(i); }
            g2.setAttribute('uv', new T.BufferAttribute(U, 2));
        }
        g2.setAttribute('artUv', new T.BufferAttribute(art, 2));
        g2.setAttribute('front', new T.BufferAttribute(front, 1));
        const index = geo.index ? Array.from(geo.index.array) : null;
        if (index) g2.setIndex(index);
        g2.computeBoundingSphere();

        // The outline at rest (each triangle where the print has it), widened at
        // the art's own edge: the art within it is the model's; beyond it the
        // part keeps its own art, flat.
        const sil = outline(doc, l.ras.c, flat, index, n, EDGE * k, UNDER * k);
        const left = doc.createElement('canvas');
        left.width = l.ras.c.width; left.height = l.ras.c.height;
        const lg = left.getContext('2d');
        lg.drawImage(l.ras.c, 0, 0);
        lg.globalCompositeOperation = 'destination-out';
        lg.drawImage(sil, 0, 0);
        l.ras.sil = sil; l.ras.left = left;

        const map = (src.material && src.material.map) || null;
        if (map) { map.colorSpace = T.NoColorSpace; map.needsUpdate = true; }
        const artTex = new T.CanvasTexture(l.ras.c);
        artTex.colorSpace = T.NoColorSpace;
        artTex.minFilter = T.LinearFilter; artTex.generateMipmaps = false;
        const blank = new T.DataTexture(new Uint8Array([200, 200, 200, 255]), 1, 1);
        blank.needsUpdate = true;
        // Two passes, sharing one set of uniforms: the model's depth first, then
        // its colour on the nearest surface only, blended (premultiplied) over
        // what is clear, so a half-clear front shows the room behind it, never
        // the model's own back.
        const uniforms = {
            map: { value: map || blank }, artMap: { value: artTex }, camMap: { value: artTex }, restDepth: { value: null },
            camMix: { value: 0 }, useRest: { value: 0 }, restNear: { value: 1 }, restFar: { value: 2 }, eyeD: { value: EYE_D },
            light: { value: lightV }, ambient: { value: AMBIENT }, lit: { value: 1 }, hide: { value: new T.Vector2(REST_HIDE[0], REST_HIDE[1]) },
            cut: { value: 0 }, reach: { value: new T.Vector2(CUT_REACH / rr.w, CUT_REACH / rr.h) },
        };
        const material = new T.ShaderMaterial({
            vertexShader: VERTEX, fragmentShader: FRAGMENT, side: T.DoubleSide, uniforms,
            transparent: true, depthWrite: false, depthFunc: T.LessEqualDepth,
            blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
            blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
        });
        const depthMat = new T.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, side: T.DoubleSide, uniforms, colorWrite: false });
        const mesh = new T.Mesh(g2, material);
        mesh.frustumCulled = false;
        const scene = new T.Scene();
        scene.add(mesh);

        // The depth map from the rest view: which surface the eye sees at rest at each point of the part's art.
        let rest = null;
        try {
            const rw = clamp(Math.round(rr.w), 16, 512), rh = clamp(Math.round(rr.h), 16, 512);
            const target = new T.WebGLRenderTarget(rw, rh, { depthBuffer: true });
            target.depthTexture = new T.DepthTexture(rw, rh);
            const near = Math.max(1, EYE_D - zf - 30), far = EYE_D - zb + 30;
            const fr = restFrustum(rr, near);
            restCam.position.set(fr.pos[0], fr.pos[1], fr.pos[2]);
            restCam.updateMatrixWorld();
            restCam.projectionMatrix.makePerspective(fr.left, fr.right, fr.top, fr.bottom, near, far);
            restCam.projectionMatrixInverse.copy(restCam.projectionMatrix).invert();
            const was = R.r.getRenderTarget();
            R.r.setRenderTarget(target);
            R.r.setScissorTest(false);
            R.r.setClearColor(0x000000, 0);
            R.r.clear(true, true, false);
            scene.overrideMaterial = depthMat;
            R.r.render(scene, restCam);
            scene.overrideMaterial = null;
            R.r.setRenderTarget(was);
            material.uniforms.restDepth.value = target.depthTexture;
            material.uniforms.useRest.value = 1;
            material.uniforms.cut.value = 1;
            material.uniforms.restNear.value = near; material.uniforms.restFar.value = far;
            rest = target;
        } catch (e) { rest = null; }

        return { l, m, mesh, scene, material, depthMat, artTex, camTex: null, camSrc: null, camV: -1, rest, blank, map, zf, zb, art: m.art, fz: (EYE_D - zf) / EYE_D };
    }

    function size(W, H) {
        let w = W, h = H;
        if (w * h > GL_MAX_PX) { const s = Math.sqrt(GL_MAX_PX / (w * h)); w = Math.round(w * s); h = Math.round(h * s); }
        if (w !== R.w || h !== R.h) { R.r.setSize(w, h, false); R.w = w; R.h = h; }
        return { w, h };
    }

    function camFor(it, cam) {
        const u = it.material.uniforms;
        const lay = cam && cam.mix > 0 && cam.layers && cam.layers[it.l.id];
        if (!lay || !lay.c || !lay.c.width) { u.camMix.value = 0; return; }
        if (it.camSrc !== lay.c) {
            if (it.camTex) it.camTex.dispose();
            it.camTex = new T.CanvasTexture(lay.c);
            it.camTex.colorSpace = T.NoColorSpace;
            it.camTex.minFilter = T.LinearFilter; it.camTex.generateMipmaps = false;
            it.camSrc = lay.c; it.camV = lay.v;
        } else if (it.camV !== lay.v) { it.camTex.needsUpdate = true; it.camV = lay.v; }
        u.camMap.value = it.camTex; u.camMix.value = cam.mix;
    }

    const painter = {
        has: (l) => items.has(l),
        /**
         * Render a run of model parts (back to front) for the eye at `eye`,
         * each moved by its hover (hovers[i], the art's units), into the
         * room's canvas g (whose transform maps the art's units to it) at
         * their place. o: { shade (false: no light, the tests' print
         * comparison), cam ({ mix, layers }: the camera's picture) }.
         */
        draw(g, run, eye, hovers, o) {
            if (dead || R.lost) return false;
            const W = g.canvas.width, H = g.canvas.height, sz = size(W, H), sc = sz.w / ART.width;
            const near = 20, fr = frustum(eye, near);
            view.position.set(fr.pos[0], fr.pos[1], fr.pos[2]);
            view.updateMatrixWorld();
            view.projectionMatrix.makePerspective(fr.left, fr.right, fr.top, fr.bottom, near, 6000);
            view.projectionMatrixInverse.copy(view.projectionMatrix).invert();
            // Where the run draws, in the WebGL canvas's pixels.
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            run.forEach((l, i) => {
                const it = items.get(l), h = hovers[i] || { x: 0, y: 0 };
                const b = screenRect(it.art, it.zf, it.zb, eye, h);
                x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
            });
            const px0 = clamp(Math.floor(x0 * sc) - 2, 0, sz.w), py0 = clamp(Math.floor(y0 * sc) - 2, 0, sz.h);
            const px1 = clamp(Math.ceil(x1 * sc) + 2, 0, sz.w), py1 = clamp(Math.ceil(y1 * sc) + 2, 0, sz.h);
            if (px1 <= px0 || py1 <= py0) return true;
            const r = R.r;
            r.setRenderTarget(null);
            r.setViewport(0, 0, sz.w, sz.h);
            r.setScissor(px0, sz.h - py1, px1 - px0, py1 - py0);
            r.setScissorTest(true);
            r.setClearColor(0x000000, 0);
            r.clear(true, true, false);
            run.forEach((l, i) => {
                const it = items.get(l), h = hovers[i] || { x: 0, y: 0 };
                it.mesh.position.set(h.x * it.fz, -h.y * it.fz, 0);
                it.material.uniforms.lit.value = o && o.shade === false ? 0 : 1;
                camFor(it, o && o.cam);
                it.scene.overrideMaterial = it.depthMat;
                r.render(it.scene, view);
                it.scene.overrideMaterial = null;
                r.render(it.scene, view);
                r.clearDepth();
            });
            r.setScissorTest(false);
            g.save();
            g.setTransform(1, 0, 0, 1, 0, 0);
            const k = W / sz.w;
            g.drawImage(R.canvas, px0, py0, px1 - px0, py1 - py0, px0 * k, py0 * k, (px1 - px0) * k, (py1 - py0) * k);
            g.restore();
            return true;
        },
        state: () => ({ models: items.size, lost: !!R.lost }),
        dispose() {
            dead = true;
            items.forEach((it) => {
                it.mesh.geometry.dispose(); it.material.dispose(); it.depthMat.dispose(); it.artTex.dispose(); it.blank.dispose();
                if (it.map) it.map.dispose();
                if (it.camTex) it.camTex.dispose();
                if (it.rest) { it.rest.depthTexture.dispose(); it.rest.dispose(); }
                [it.l.ras && it.l.ras.sil, it.l.ras && it.l.ras.left].forEach((c) => { if (c) { c.width = 0; c.height = 0; } });
                if (it.l.ras) { it.l.ras.sil = null; it.l.ras.left = null; }
            });
            items.clear();
        },
    };
    return painter;
}

/**
 * A model's outline at rest on its part's raster (ras, the part's art):
 * every triangle filled where the print has it (flat: each point's place in
 * px), widened by `grow` px where the art itself ends within the widening
 * (its outline's rim, which the model stands in for); where the art goes on
 * past the model, the outline stays the model's own, so the art not covered
 * by the model meets it without a seam, and reaches `under` px in under the
 * model's edge there.
 */
function outline(doc, ras, flat, index, n, grow, under) {
    const w = ras.width, h = ras.height;
    const make = () => { const c = doc.createElement('canvas'); c.width = w; c.height = h; return c; };
    const path = new Path2D();
    // Every triangle wound the same way, so that the nonzero fill leaves no
    // hole where a front and a back triangle overlap.
    const tri = (a, b, d) => {
        const ax = flat[2 * a], ay = flat[2 * a + 1], bx = flat[2 * b], by = flat[2 * b + 1], dx = flat[2 * d], dy = flat[2 * d + 1];
        const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
        path.moveTo(ax, ay);
        if (area >= 0) { path.lineTo(bx, by); path.lineTo(dx, dy); } else { path.lineTo(dx, dy); path.lineTo(bx, by); }
        path.closePath();
    };
    if (index) for (let i = 0; i + 2 < index.length; i += 3) tri(index[i], index[i + 1], index[i + 2]);
    else for (let i = 0; i + 2 < n; i += 3) tri(i, i + 1, i + 2);
    const sil = make(), g = sil.getContext('2d');
    g.fillStyle = '#000';
    g.fill(path, 'nonzero');
    if (!(grow > 0)) return sil;
    const fill = make();
    fill.getContext('2d').drawImage(sil, 0, 0);
    g.strokeStyle = '#000';
    g.lineJoin = 'round';
    g.lineWidth = 2 * grow;
    g.stroke(path);
    // The art well inside its own outline: its opacity, made firm (a glow's
    // too), worn down by a little more than the widening from where it ends.
    const firm = (dst, src) => { const x = dst.getContext('2d'); x.clearRect(0, 0, w, h); for (let i = 0; i < 4; i++) x.drawImage(src, 0, 0); };
    const a = make(), inner = make(), ig = inner.getContext('2d');
    firm(a, ras);
    ig.drawImage(a, 0, 0);
    ig.globalCompositeOperation = 'destination-in';
    const r = grow + 1, q = r * Math.SQRT1_2;
    [[r, 0], [-r, 0], [0, r], [0, -r], [q, q], [-q, -q], [q, -q], [-q, q]].forEach(([dx, dy]) => ig.drawImage(a, dx, dy));
    firm(a, inner);
    // There, beyond the model's own outline, the art stays the part's...
    const ag = a.getContext('2d');
    ag.globalCompositeOperation = 'destination-out';
    ag.drawImage(fill, 0, 0);
    // ... and reaches in under the model's edge next to it.
    if (under > 0) {
        ig.globalCompositeOperation = 'copy';
        ig.drawImage(a, 0, 0);
        ig.globalCompositeOperation = 'source-over';
        [under / 2, under].forEach((d) => {
            const e = d * Math.SQRT1_2;
            [[d, 0], [-d, 0], [0, d], [0, -d], [e, e], [-e, -e], [e, -e], [-e, e]].forEach(([dx, dy]) => ig.drawImage(a, dx, dy));
        });
        ig.globalCompositeOperation = 'destination-in';
        ig.drawImage(fill, 0, 0);
        ag.globalCompositeOperation = 'source-over';
        ag.drawImage(inner, 0, 0);
    }
    g.globalCompositeOperation = 'destination-out';
    g.drawImage(a, 0, 0);
    g.globalCompositeOperation = 'source-over';
    [fill, a, inner].forEach((c) => { c.width = 0; c.height = 0; });
    return sil;
}
