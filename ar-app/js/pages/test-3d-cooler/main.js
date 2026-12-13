// Part of test-3d-cooler.html, loaded by its <script> tag where the code used to sit
// inline (the Content-Security-Policy in firebase.json refuses inline script).
        import * as THREE from 'three';
        import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

        // The card's picture and tracker target, in the art's own units (1200 by 800).
        const CARD = {
            w: 1200, h: 800,
            art: 'images/scenes/hvac-refrigeration-01_walk_in_cooler_target.svg',
            mind: 'assets/mind/hvac-refrigeration-01_walk_in_cooler.mind',
        };
        // Each piece: its outline on the card (x, y, width, height), how far it
        // stands out of the card (a share of the model's own depth) and the
        // colour of its sides. The frost particles stay printed. The depths
        // are halved for the shelves and the evaporator: the
        // further a model stands out, the more it swings with the tracker.
        const PIECES = [
            { id: 'door',       box: [97.5, 237.5, 245, 450.5], depth: 0.35, side: '#8a9099' },
            { id: 'evaporator', box: [258.5, 154.5, 243, 91],   depth: 0.45, side: '#3b434d' },
            { id: 'display',    box: [653.5, 154.5, 133, 83],   depth: 0.3,  side: '#1d2127' },
            { id: 'control',    box: [898.5, 168.5, 173, 133],  depth: 0.4,  side: '#2a2d33' },
            { id: 'shelving',   box: [378, 288, 444, 404],      depth: 0.45, side: '#9c7a55' },
        ];
        const SHARP = 2;   // the card's picture is drawn at twice its size, so each front stays sharp

        // The station's clue layer, as the station draws it over this card on
        // a phone (the readings come from
        // js/ar-scenes/hvac-refrigeration-01_walk_in_cooler.js): the three
        // numbered markers, the readings beside them and the reading on the
        // control panel's own display (the 6.0 °C readout covers the
        // thermometer's, as on the station). Places and sizes are in the
        // card's units; each sits on the front of the piece named.
        const MARKS = [
            { n: 1, at: [731, 236], on: 'display' },
            { n: 2, at: [351, 60],  on: 'evaporator' },
            { n: 3, at: [997, 284], on: 'control' },
        ];
        const TAGS = [
            { lines: ['6.0°C'],          look: 'readout', at: [672, 147], size: [167, 70],  on: 'display' },
            { lines: ['TARGET', '2–4°C'], look: 'target',  at: [823, 147], size: [108, 56],  on: 'display' },
            { lines: ['420 RPM · LOW'],  look: 'fan',     at: [451, 238], size: [225, 34],  on: 'evaporator' },
            { lines: ['FROST on coil'],  look: 'frost',   at: [451, 308], size: [322, 57],  on: 'evaporator' },
            { lines: ['DEFROST 8/25 min'], look: 'defrost', at: [935, 231], size: [274, 37], on: 'control' },
        ];
        const SCREENS = [
            { text: 'DEFROST: 8 min', box: [910, 182, 150, 34], on: 'control' },
        ];
        const LOOKS = {
            readout: { bg: '#1e1f24', fg: '#ff5b4d', edge: '#d9443a', mono: true },
            target:  { bg: '#8fdca8', fg: '#10291a' },
            fan:     { bg: '#a6e3f0', fg: '#0e2a33', mono: true },
            frost:   { bg: '#14181d', fg: '#f2f5f7', bar: '#5fd4ec', mono: true },
            defrost: { bg: '#bccbf7', fg: '#18213d', mono: true },
        };

        // The station's animations on the 3D scene. When the scene appears the
        // readout climbs from 5.6 to 6.0 °C (the scene's readout, 5.6 to 6)
        // and the fan reading counts up to 420 RPM in 1.2 s (js/ar-overlay.js);
        // the fan turns slowly, frost glints on the coil at the scene's own
        // points (js/ar-scenes/hvac-refrigeration-01_walk_in_cooler.js) and
        // the markers pulse.
        const COUNTERS = {
            readout: { dur: 2.0, text: (p) => [(5.6 + 0.4 * p).toFixed(1) + '°C'] },
            fan:     { dur: 1.2, text: (p) => [Math.round(420 * p) + ' RPM · LOW'] },
        };
        const FAN = { at: [440, 216], r: 24, on: 'evaporator', turnsPerSecond: 0.6 };
        const GLINTS = { on: 'evaporator', points: [[296, 212, 7], [348, 228, 6], [392, 204, 8], [478, 226, 6]] };

        const PARAMS = new URLSearchParams(location.search);
        // For checking the steadying on a computer: ?debug=1 keeps where a
        // corner of the card and the top of the shelves land on the screen for
        // each pose shown (window.__test3dTrack).
        const TRACK = PARAMS.get('debug') === '1' ? (window.__test3dTrack = []) : null;

        const $ = (id) => document.getElementById(id);
        const say = (text) => { $('status').textContent = text; };

        // The card's own picture, drawn at SHARP times its size.
        async function cardPicture() {
            const svg = (await (await fetch(CARD.art)).text())
                .replace('<svg ', `<svg width="${CARD.w * SHARP}" height="${CARD.h * SHARP}" `);
            const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
            const img = new Image();
            img.src = url;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = CARD.w * SHARP; c.height = CARD.h * SHARP;
            c.getContext('2d').drawImage(img, 0, 0);
            URL.revokeObjectURL(url);
            return c;
        }

        // The five pieces, placed where the card draws them. The card is 1 wide
        // and centred on 0 (the tracker's units), x to the right, y up and z out
        // of the card towards the viewer.
        async function buildPieces(picture) {
            const loader = new GLTFLoader();
            const group = new THREE.Group();
            const frontZ = {};          // how far each piece's front stands out of the card
            const k = 1 / CARD.w;
            for (const p of PIECES) {
                say(`Loading the ${p.id} model…`);
                const gltf = await loader.loadAsync(`assets/models/cooler/${p.id}.glb`);
                let geo = null;
                gltf.scene.traverse((o) => { if (o.isMesh && !geo) geo = o.geometry; });
                geo.computeVertexNormals();
                geo.computeBoundingBox();
                const bb = geo.boundingBox;
                const size = bb.getSize(new THREE.Vector3());
                const mid = bb.getCenter(new THREE.Vector3());

                // The card's picture projected straight onto the front, and
                // how much each point faces the front (1) or a side (0).
                const pos = geo.attributes.position, nor = geo.attributes.normal;
                const uv = new Float32Array(pos.count * 2), front = new Float32Array(pos.count);
                for (let i = 0; i < pos.count; i++) {
                    uv[2 * i] = (pos.getX(i) - bb.min.x) / size.x;
                    uv[2 * i + 1] = (pos.getY(i) - bb.min.y) / size.y;
                    front[i] = THREE.MathUtils.smoothstep(nor.getZ(i), 0.35, 0.8);
                }
                geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
                geo.setAttribute('front', new THREE.BufferAttribute(front, 1));

                const [x, y, w, h] = p.box;
                const crop = document.createElement('canvas');
                crop.width = Math.round(w * SHARP); crop.height = Math.round(h * SHARP);
                crop.getContext('2d').drawImage(picture, x * SHARP, y * SHARP, w * SHARP, h * SHARP, 0, 0, crop.width, crop.height);
                const map = new THREE.CanvasTexture(crop);
                map.colorSpace = THREE.SRGBColorSpace;
                map.anisotropy = 4;

                const material = new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0.05, flatShading: true });
                const sideColor = new THREE.Color(p.side);
                material.onBeforeCompile = (shader) => {
                    shader.uniforms.sideColor = { value: sideColor };
                    shader.vertexShader = 'attribute float front;\nvarying float vFront;\n' + shader.vertexShader
                        .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFront = front;');
                    shader.fragmentShader = 'uniform vec3 sideColor;\nvarying float vFront;\n' + shader.fragmentShader
                        .replace('#include <map_fragment>', [
                            '#ifdef USE_MAP',
                            '\tvec4 texel = texture2D( map, vMapUv );',
                            '\tdiffuseColor.rgb = mix( sideColor, texel.rgb, clamp( vFront, 0.0, 1.0 ) * texel.a );',
                            '#endif',
                        ].join('\n'));
                };

                const mesh = new THREE.Mesh(geo, material);
                const sx = (w * k) / size.x, sy = (h * k) / size.y, sz = p.depth * (sx + sy) / 2;
                mesh.scale.set(sx, sy, sz);
                const cx = (x + w / 2) * k - 0.5, cy = (CARD.h / 2 - (y + h / 2)) * k;
                mesh.position.set(cx - mid.x * sx, cy - mid.y * sy, -bb.min.z * sz);
                mesh.name = p.id;
                group.add(mesh);
                frontZ[p.id] = size.z * sz;
            }
            group.userData.frontZ = frontZ;
            group.userData.anim = addClues(group, frontZ, picture);
            return group;
        }

        // A label drawn on a canvas, four canvas pixels to each card unit.
        function labelCanvas(lines, [w, h], look) {
            const S = 4, c = document.createElement('canvas');
            c.width = Math.round(w * S); c.height = Math.round(h * S);
            const g = c.getContext('2d');
            const r = Math.min(c.height / 2, 7 * S);
            const box = (x, y, w, h) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };
            g.fillStyle = look.bg;
            box(0, 0, c.width, c.height); g.fill();
            if (look.edge) { g.lineWidth = 3 * S; g.strokeStyle = look.edge; box(1.5 * S, 1.5 * S, c.width - 3 * S, c.height - 3 * S); g.stroke(); }
            if (look.bar) { g.fillStyle = look.bar; g.fillRect(0, 0, 6 * S, c.height); }
            const family = look.mono ? 'ui-monospace, Menlo, Consolas, monospace' : 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
            const inset = (look.bar ? 10 : 6) * S;
            let px = (c.height / lines.length) * (lines.length > 1 ? 0.72 : 0.62);
            g.font = `700 ${px}px ${family}`;
            const widest = Math.max(...lines.map((t) => g.measureText(t).width));
            if (widest > c.width - 2 * inset) { px *= (c.width - 2 * inset) / widest; g.font = `700 ${px}px ${family}`; }
            g.fillStyle = look.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
            const cx = look.bar ? (c.width + 6 * S) / 2 : c.width / 2;
            lines.forEach((t, i) => g.fillText(t, cx, c.height * (i + 0.5) / lines.length));
            return c;
        }

        function markCanvas(n) {
            const c = document.createElement('canvas');
            c.width = c.height = 256;
            const g = c.getContext('2d');
            g.fillStyle = 'rgba(120, 150, 255, 0.35)'; g.beginPath(); g.arc(128, 128, 124, 0, 2 * Math.PI); g.fill();
            g.fillStyle = '#ffffff'; g.beginPath(); g.arc(128, 128, 96, 0, 2 * Math.PI); g.fill();
            g.fillStyle = '#2b5fd0'; g.beginPath(); g.arc(128, 128, 80, 0, 2 * Math.PI); g.fill();
            g.fillStyle = '#ffffff'; g.font = '700 104px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
            g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 128, 134);
            return c;
        }

        function texture(canvas) {
            const t = new THREE.CanvasTexture(canvas);
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = 4;
            return t;
        }

        function glintCanvas() {
            const c = document.createElement('canvas');
            c.width = c.height = 128;
            const g = c.getContext('2d');
            const glow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
            glow.addColorStop(0, 'rgba(255, 255, 255, 1)'); glow.addColorStop(0.25, 'rgba(210, 240, 255, 0.6)'); glow.addColorStop(1, 'rgba(210, 240, 255, 0)');
            g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
            g.fillStyle = '#ffffff';
            g.beginPath(); g.moveTo(64, 0); g.lineTo(70, 58); g.lineTo(128, 64); g.lineTo(70, 70); g.lineTo(64, 128); g.lineTo(58, 70); g.lineTo(0, 64); g.lineTo(58, 58); g.closePath(); g.fill();
            return c;
        }

        function ringCanvas() {
            const c = document.createElement('canvas');
            c.width = c.height = 256;
            const g = c.getContext('2d');
            g.strokeStyle = 'rgba(150, 175, 255, 1)'; g.lineWidth = 14;
            g.beginPath(); g.arc(128, 128, 112, 0, 2 * Math.PI); g.stroke();
            return c;
        }

        // The markers and readings face the viewer and stay on top, as on the
        // station; the control panel's reading lies on its display. Returns
        // what runs the animations: restart() when the scene appears, and
        // step(now) before each drawing.
        function addClues(group, frontZ, picture) {
            const k = 1 / CARD.w;
            const at = ([x, y], z) => new THREE.Vector3(x * k - 0.5, (CARD.h / 2 - y) * k, z);
            for (const s of SCREENS) {
                const [x, y, w, h] = s.box;
                const look = { bg: '#101215', fg: '#ff5b4d', mono: true };
                const plane = new THREE.Mesh(new THREE.PlaneGeometry(w * k, h * k),
                    new THREE.MeshBasicMaterial({ map: texture(labelCanvas([s.text], [w, h], look)) }));
                plane.position.copy(at([x + w / 2, y + h / 2], frontZ[s.on] + 0.004));
                group.add(plane);
            }
            const counted = [];
            for (const t of TAGS) {
                const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(labelCanvas(t.lines, t.size, LOOKS[t.look])), depthTest: false, depthWrite: false }));
                sprite.scale.set(t.size[0] * k, t.size[1] * k, 1);
                sprite.position.copy(at(t.at, frontZ[t.on] + 0.02));
                sprite.renderOrder = 10;
                group.add(sprite);
                if (COUNTERS[t.look]) counted.push({ sprite, tag: t, count: COUNTERS[t.look], shown: t.lines.join('|') });
            }
            const rings = [];
            for (const m of MARKS) {
                const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(markCanvas(m.n)), depthTest: false, depthWrite: false }));
                sprite.scale.set(98 * k, 98 * k, 1);
                sprite.position.copy(at(m.at, frontZ[m.on] + 0.03));
                sprite.renderOrder = 11;
                group.add(sprite);
                const ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(ringCanvas()), depthTest: false, depthWrite: false, transparent: true }));
                ring.position.copy(sprite.position);
                ring.renderOrder = 10;
                group.add(ring);
                rings.push(ring);
            }

            // The fan: the card's own fan, cut out round and turned.
            const [fx, fy] = FAN.at, fr = FAN.r;
            const cut = document.createElement('canvas');
            cut.width = cut.height = Math.round(2 * fr * SHARP);
            const cg = cut.getContext('2d');
            cg.beginPath(); cg.arc(cut.width / 2, cut.height / 2, cut.width / 2, 0, 2 * Math.PI); cg.clip();
            cg.drawImage(picture, (fx - fr) * SHARP, (fy - fr) * SHARP, 2 * fr * SHARP, 2 * fr * SHARP, 0, 0, cut.width, cut.height);
            const fan = new THREE.Mesh(new THREE.CircleGeometry(fr * k, 40), new THREE.MeshBasicMaterial({ map: texture(cut), transparent: true }));
            fan.position.copy(at(FAN.at, frontZ[FAN.on] + 0.003));
            group.add(fan);

            const glints = GLINTS.points.map(([x, y, size], i) => {
                const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture(glintCanvas()), depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
                sprite.position.copy(at([x, y], frontZ[GLINTS.on] + 0.006));
                sprite.renderOrder = 9;
                sprite.userData = { size: 3.2 * size * k, phase: i * 1.7 };
                group.add(sprite);
                return sprite;
            });

            let t0 = performance.now(), last = t0;
            return {
                restart() { t0 = performance.now(); },
                step(now) {
                    const t = (now - t0) / 1000, dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
                    last = now;
                    for (const c of counted) {
                        const lines = c.count.text(Math.min(1, t / c.count.dur));
                        const key = lines.join('|');
                        if (key === c.shown) continue;
                        c.shown = key;
                        c.sprite.material.map.image = labelCanvas(lines, c.tag.size, LOOKS[c.tag.look]);
                        c.sprite.material.map.needsUpdate = true;
                    }
                    fan.rotation.z -= dt * 2 * Math.PI * FAN.turnsPerSecond;
                    for (const g of glints) {
                        const a = Math.pow(Math.max(0, Math.sin(now / 1000 * 2.2 + g.userData.phase)), 3);
                        g.material.opacity = a;
                        g.scale.setScalar(g.userData.size * (0.6 + 0.4 * a));
                    }
                    const beat = (now / 1600) % 1;
                    for (const r of rings) {
                        r.scale.setScalar((98 + 70 * beat) * k);
                        r.material.opacity = 0.7 * (1 - beat);
                    }
                },
            };
        }

        function addLights(scene) {
            scene.add(new THREE.HemisphereLight(0xffffff, 0x8a97a3, 1.8));
            const sun = new THREE.DirectionalLight(0xffffff, 1.6);
            sun.position.set(0.4, 0.9, 1.4);
            scene.add(sun);
        }

        function showStage() {
            $('intro').hidden = true;
            $('stage').hidden = false;
        }

        function failed(err) {
            console.error(err);
            $('stage').hidden = true;
            $('intro').hidden = false;
            $('start').disabled = false;
            $('note').hidden = false;
            $('note').textContent = 'The test could not start: ' + (err && err.message ? err.message : String(err)) + '.';
            say('Stopped.');
        }

        // The camera view, as at the stations (js/camera-mode.js, "steady
        // view", and js/ar-depth.js, the 3D room's tilt).
        // Drawn from the tracker's pose, the models would shake, move in and out
        // and pulse on an iPhone, however that pose was
        // steadied: a card a few centimetres wide does not give its tilt and
        // distance steadily enough for models standing out of it. The stations
        // hold still on a phone, so the page works as they do. Once
        // found, the card is pinned in one place on the screen: each camera
        // frame (the very frame the tracker read, so the card's outline fits
        // it) is laid on the card's plane, rectified, so that the card lands
        // there, with the table round it shaded. The models stand on that
        // place, seen through the card as through a window, from an eye that
        // the phone's motion sensors move: tilting the phone turns the view to
        // their sides. The tracker's pose only says where the card is in the
        // camera image, so the models never shake with it. When the card
        // leaves the camera, it stays on the screen with the models, drawn
        // from its own picture (the stations' hold), and pointing the camera
        // at the card again shows it live. The camera image is drawn in 3D (on the GPU,
        // as the stations' 3D room cuts it): warped whole as an element, as
        // the station warps it, a steep view sent the far table past the
        // horizon, and the picture vanished or flipped.
        const PIN_FILL = 0.94, PIN_SHADE = 0.22, MARGIN = 0.5;
        const HH = CARD.h / CARD.w / 2;

        /** Where the pinned card sits: PIN_FILL of the stage, centred (stage pixels, clockwise from the top left). */
        function pinQuad(sw, sh) {
            const w = Math.min(sw * PIN_FILL, sh * PIN_FILL * CARD.w / CARD.h), h = w * CARD.h / CARD.w;
            const x = (sw - w) / 2, y = (sh - h) / 2;
            return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
        }

        // The tilt, as the stations' 3D room has it (js/ar-depth.js, "the
        // tilt", with its constants). The eye stands EYE_D from the card, at
        // rest a little above it and to the left (REST; the art's units, y
        // down), so a phone held still shows the models' sides too. A tilt of
        // the phone turns the view TILT_GAIN times as far, at most TILT_MAX,
        // and a held tilt drifts back to the rest view over RECENTRE_S.
        // Without the motion sensors (or without the permission) the view
        // follows the card's angle as the tracker measures it, its shake
        // inside TRACK_DEAD ignored. Each axis of the sensors is checked
        // against the tracker's, so a phone that reports one mirrored still
        // turns the view the right way.
        const EYE_D = 1800, REST = { x: -300, y: -210 };
        const TILT_GAIN = 2, TILT_MAX = 0.4, EYE_MAX = 0.45;
        const RECENTRE_S = 3.2, SMOOTH_S = 0.08, TRACK_DEAD = 0.007, TRACK_S = 0.3;
        const JUMP = 1, G_MAX = TILT_MAX / TILT_GAIN;
        const CAL_SEEN = 0.2, CAL_N = 12, CAL_CLEAR = 0.7;
        const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
        function orientMatrix(alpha, beta, gamma) {
            const r = Math.PI / 180, a = (alpha || 0) * r, b = (beta || 0) * r, g = (gamma || 0) * r;
            const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
            return [
                [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg],
                [sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg],
                [-cb * sg, sb, cb * cg],
            ];
        }
        function turnBetween(A, B) {
            const d = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
            for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) d[i][j] = A[0][i] * B[0][j] + A[1][i] * B[1][j] + A[2][i] * B[2][j];
            const ang = Math.acos(clamp((d[0][0] + d[1][1] + d[2][2] - 1) / 2, -1, 1)), sn = Math.sin(ang);
            const k = sn > 1e-9 ? ang / (2 * sn) : 0.5;
            return { x: (d[2][1] - d[1][2]) * k, y: (d[0][2] - d[2][0]) * k, z: (d[1][0] - d[0][1]) * k, angle: ang };
        }
        function screenTurn(x, y, angle) {
            const a = (angle || 0) * Math.PI / 180;
            return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
        }
        function poseAngles(m) {
            if (!m || m.length < 16) return null;
            let nx = m[8], ny = m[9], nz = m[10];
            const len = Math.hypot(nx, ny, nz);
            if (!(len > 1e-9)) return null;
            nx /= len; ny /= len; nz /= len;
            if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
            return { x: Math.atan2(ny, nz), y: Math.atan2(-nx, nz) };
        }
        function eyeFor(ax, ay) {
            const tx = clamp(ax * TILT_GAIN, -TILT_MAX, TILT_MAX), ty = clamp(ay * TILT_GAIN, -TILT_MAX, TILT_MAX);
            return { x: -EYE_D * Math.tan(ty), y: -EYE_D * Math.tan(tx) };
        }
        function calibrate(signed, mass, seen, n) {
            if (!(seen > CAL_SEEN) || !(n >= CAL_N) || !(mass > 0) || Math.abs(signed) < CAL_CLEAR * mass) return 0;
            return signed > 0 ? 1 : -1;
        }
        function viewGoal(tiltEye) {
            const lim = EYE_D * Math.tan(EYE_MAX);
            return { x: clamp(REST.x + tiltEye.x, -lim, lim), y: clamp(REST.y + tiltEye.y, -lim, lim) };
        }
        function createTilt() {
            const st = {
                R: null, g: { x: 0, y: 0 }, gAt: null, gRaw: { x: 0, y: 0 },
                p: null, pRef: null, pAt: null, pHeld: null,
                cal: { x: [0, 0, 0, 0], y: [0, 0, 0, 0] }, sign: { x: 1, y: 1 }, known: { x: false, y: false },
                eye: { x: REST.x, y: REST.y }, at: null, source: 'none',
            };
            const leak = (v, dt) => { const k = Math.exp(-dt / RECENTRE_S); v.x *= k; v.y *= k; };
            return {
                orient(alpha, beta, gamma, angle, t) {
                    if (beta == null || gamma == null) return;
                    const R = orientMatrix(alpha, beta, gamma);
                    const dt = st.gAt == null ? 0 : Math.max(0, (t - st.gAt) / 1000);
                    const prev = st.R;
                    st.R = R; st.gAt = t;
                    if (!prev) return;
                    const w = turnBetween(prev, R);
                    if (w.angle > JUMP) return;      // the browser re-basing its heading, no turn of the hand
                    const s = screenTurn(w.x, w.y, angle);
                    st.g.x = clamp(st.g.x + s.x, -G_MAX, G_MAX); st.g.y = clamp(st.g.y + s.y, -G_MAX, G_MAX);
                    st.gRaw.x += s.x; st.gRaw.y += s.y;
                    if (dt > 0) leak(st.g, dt);
                },
                pose(world, t) {
                    const a = poseAngles(world);
                    if (!a) return;
                    const gyroLive = st.gAt != null && t - st.gAt < 500;
                    if (st.p && gyroLive && st.pAt != null && t - st.pAt < 250) {
                        const turn = { x: a.x - st.p.x, y: a.y - st.p.y };
                        for (const ax of ['x', 'y']) {
                            const tg = turn[ax], gg = st.gRaw[ax], c = st.cal[ax];
                            if (st.known[ax] || Math.abs(gg) < 0.003 || Math.abs(tg) < TRACK_DEAD || Math.abs(tg) > 0.2) continue;
                            c[0] += tg * gg; c[1] += Math.abs(tg * gg); c[2] += Math.abs(tg); c[3] += 1;
                            const sg = calibrate(c[0], c[1], c[2], c[3]);
                            if (sg) { st.sign[ax] = sg; st.known[ax] = true; }
                        }
                    }
                    st.gRaw.x = 0; st.gRaw.y = 0;
                    const dt = st.pAt == null ? 0 : clamp((t - st.pAt) / 1000, 0, 0.5);
                    st.p = a; st.pAt = t;
                    if (!st.pHeld) st.pHeld = { x: a.x, y: a.y };
                    for (const ax of ['x', 'y']) {
                        if (a[ax] - st.pHeld[ax] > TRACK_DEAD) st.pHeld[ax] = a[ax] - TRACK_DEAD;
                        else if (a[ax] - st.pHeld[ax] < -TRACK_DEAD) st.pHeld[ax] = a[ax] + TRACK_DEAD;
                    }
                    if (!st.pRef) st.pRef = { x: st.pHeld.x, y: st.pHeld.y };
                    const k = 1 - Math.exp(-dt / RECENTRE_S);
                    st.pRef.x += (st.pHeld.x - st.pRef.x) * k; st.pRef.y += (st.pHeld.y - st.pRef.y) * k;
                },
                reset() { st.p = null; st.pRef = null; st.pHeld = null; st.pAt = null; },
                step(t) {
                    const dt = st.at == null ? 0 : clamp((t - st.at) / 1000, 0, 0.1);
                    st.at = t;
                    const gyroLive = st.gAt != null && t - st.gAt < 500;
                    let ax = 0, ay = 0;
                    if (gyroLive) {
                        ax = st.sign.x * st.g.x; ay = st.sign.y * st.g.y;
                        st.source = 'gyro';
                    } else if (st.pHeld && st.pRef && st.pAt != null && t - st.pAt < 800) {
                        ax = st.pHeld.x - st.pRef.x; ay = st.pHeld.y - st.pRef.y;
                        st.source = 'tracker';
                    } else st.source = 'none';
                    const goal = viewGoal(eyeFor(ax, ay));
                    const k = dt > 0 ? 1 - Math.exp(-dt / (st.source === 'tracker' ? TRACK_S : SMOOTH_S)) : 0;
                    st.eye.x += (goal.x - st.eye.x) * k; st.eye.y += (goal.y - st.eye.y) * k;
                    return { x: st.eye.x, y: st.eye.y };
                },
            };
        }
        function screenAngle() {
            const so = window.screen && window.screen.orientation;
            if (so && typeof so.angle === 'number') return so.angle;
            if (typeof window.orientation === 'number') return (window.orientation + 360) % 360;
            return 0;
        }
        // An iPhone asks for motion access (one answer covers orientation and
        // motion), and only from a tap: the Start button's, asked before
        // anything else so that the tap still counts. Other browsers send the
        // readings without asking.
        function askMotion() {
            const asker = [window.DeviceOrientationEvent, window.DeviceMotionEvent]
                .find((E) => E && typeof E.requestPermission === 'function');
            if (!asker) return Promise.resolve(true);
            try {
                return asker.requestPermission().then((s) => s === 'granted', () => false);
            } catch (err) {
                return Promise.resolve(false);
            }
        }

        // The view through the pinned card, as through a window: the eye at
        // (eye.x, eye.y) in front of the card's centre, EYE_D away (the art's
        // units, y down), looking straight at the card's plane, and the
        // card's plane drawn exactly on its pinned place, wherever the eye is.
        function windowView(view, pin, sw, sh, eye) {
            const x0 = pin[0][0], y0 = pin[0][1], w = pin[1][0] - pin[0][0];
            const ex = eye.x / CARD.w, ey = -eye.y / CARD.w, ez = EYE_D / CARD.w;
            const near = 0.05, far = 20, s = near / ez;
            view.position.set(ex, ey, ez);
            view.updateMatrixWorld();
            view.projectionMatrix.makePerspective(
                (-0.5 - x0 / w - ex) * s, (-0.5 + (sw - x0) / w - ex) * s,
                (HH + y0 / w - ey) * s, (HH - (sh - y0) / w - ey) * s, near, far);
            view.projectionMatrixInverse.copy(view.projectionMatrix).invert();
        }

        // The camera's lens. MindAR takes every camera to see 45 degrees from
        // the top of its picture to the bottom, a zoomed-in view. A phone's
        // main camera sees about 70 degrees across the long side of its
        // picture (24 to 26 mm equivalent), so MindAR's focal length is 1.7
        // times too long with the phone upright, and 1.3 times sideways. With
        // the wrong lens no pose can match the card's perspective: filmed by a
        // simulated phone camera, the card's outline came out up to 12 pixels
        // off. So the tracker gets the focal length of a phone's main camera,
        // 0.72 of the picture's long side, before it is given the card; the
        // outline then lands within about a pixel. The steady view pins the
        // card by that outline, and without the motion sensors the view
        // follows the card's angle as the tracker measures it.
        const FOCAL = 0.72;
        function setLens(Controller) {
            const addTargets = Controller.prototype.addImageTargetsFromBuffer;
            if (addTargets.withLens) return;
            const withLens = function (buffer) {
                const f = FOCAL * Math.max(this.inputWidth, this.inputHeight);
                this.projectionTransform[0][0] = this.projectionTransform[1][1] = f;
                this.projectionMatrix = this._glProjectionMatrix({
                    projectionTransform: this.projectionTransform,
                    width: this.inputWidth, height: this.inputHeight, near: 10, far: 100000,
                });
                return addTargets.call(this, buffer);
            };
            withLens.withLens = true;
            Controller.prototype.addImageTargetsFromBuffer = withLens;
        }

        // Where a corner of the card and the top of the shelves land on the
        // screen (?debug=1), each screen frame while the card is pinned.
        function track(view, shelfTop) {
            const PM = new THREE.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
            const at = (x, y, z) => { const p = new THREE.Vector3(x, y, z).applyMatrix4(PM); return [p.x, p.y]; };
            TRACK.push({ t: performance.now(), base: at(-0.5, HH, 0), top: at(...shelfTop) });
            if (TRACK.length > 5000) TRACK.shift();
        }

        // The camera image on the card's plane: a grid over the card and
        // MARGIN round it (lines on the card's edges, so the shade stops
        // there), each point taking the camera image's pixel where the
        // tracker sees it. The table round the card is shaded to PIN_SHADE
        // (linear light; about half as bright on the screen); a point the
        // camera does not see, or behind it, is left out.
        function cameraCard(frame) {
            const xs = [], ys = [];
            const run = (a, b, n, out) => { for (let i = 0; i < n; i++) out.push(a + (b - a) * i / n); };
            run(-0.5 - MARGIN, -0.5, 4, xs); run(-0.5, 0.5, 16, xs); run(0.5, 0.5 + MARGIN, 4, xs); xs.push(0.5 + MARGIN);
            run(-HH - MARGIN, -HH, 4, ys); run(-HH, HH, 12, ys); run(HH, HH + MARGIN, 4, ys); ys.push(HH + MARGIN);
            const pos = [], uv = [], color = [], index = [];
            for (const y of ys) for (const x of xs) {
                pos.push(x, y, -0.001);
                uv.push(0, 0);
                const on = Math.abs(x) <= 0.5 + 1e-9 && Math.abs(y) <= HH + 1e-9 ? 1 : PIN_SHADE;
                color.push(on, on, on, 0);
            }
            const nx = xs.length;
            for (let r = 0; r + 1 < ys.length; r++) for (let c = 0; c + 1 < nx; c++) {
                const a = r * nx + c, b = a + 1, d = a + nx, e = d + 1;
                index.push(a, b, e, a, e, d);
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
            geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
            geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
            geo.setIndex(index);
            const map = new THREE.CanvasTexture(frame);
            map.colorSpace = THREE.SRGBColorSpace;
            map.generateMipmaps = false;
            map.minFilter = THREE.LinearFilter;
            const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, toneMapped: false }));
            mesh.renderOrder = -1;
            mesh.frustumCulled = false;
            mesh.visible = false;
            return mesh;
        }

        function steadyView(mindar, anchor, pieces, picture, tilt) {
            const ctrl = mindar.controller, video = mindar.video, stage = $('stage');
            const applyPose = ctrl.onUpdate;     // MindARThree's own: it moves the anchor, and says found or lost
            const view = new THREE.PerspectiveCamera();
            const frontZ = pieces.userData.frontZ || {};
            const shelf = PIECES.find((p) => p.id === 'shelving').box;
            const shelfTop = [shelf[0] / CARD.w - 0.5, (CARD.h / 2 - shelf[1]) / CARD.w, frontZ.shelving || 0];
            const frame = document.createElement('canvas');
            const pending = document.createElement('canvas');
            const card = cameraCard(frame);
            // Held, the card's own picture takes the camera image's place.
            const artMap = new THREE.CanvasTexture(picture);
            artMap.colorSpace = THREE.SRGBColorSpace;
            const art = new THREE.Mesh(new THREE.PlaneGeometry(1, 2 * HH), new THREE.MeshBasicMaterial({ map: artMap, toneMapped: false }));
            art.position.z = -0.001;
            art.renderOrder = -1;
            art.visible = false;
            mindar.scene.add(card, art);
            const e = new THREE.Matrix4();
            let next = null, pinned = false, held = false;
            // Each grid point's place in the camera image: the tracker's pose
            // through MindARThree's own camera onto the stage, where the video
            // lies (it covers the stage), then into the video's own picture.
            const layCard = (sw, sh) => {
                const m = e.multiplyMatrices(mindar.camera.projectionMatrix, anchor.group.matrix).elements;
                const left = parseFloat(video.style.left) || 0, top = parseFloat(video.style.top) || 0;
                const width = parseFloat(video.style.width) || sw, height = parseFloat(video.style.height) || sh;
                const P = card.geometry.attributes.position, U = card.geometry.attributes.uv, C = card.geometry.attributes.color;
                for (let i = 0; i < P.count; i++) {
                    const x = P.getX(i), y = P.getY(i);
                    const cx = m[0] * x + m[4] * y + m[12], cy = m[1] * x + m[5] * y + m[13], cw = m[3] * x + m[7] * y + m[15];
                    let u = 0, w = 0, seen = 0;
                    if (cw > 1e-6) {
                        const px = (cx / cw + 1) / 2 * sw, py = (1 - cy / cw) / 2 * sh;
                        u = (px - left) / width; w = 1 - (py - top) / height;
                        seen = u >= 0 && u <= 1 && w >= 0 && w <= 1 ? 1 : 0;
                    }
                    U.setXY(i, u, w);
                    C.setW(i, seen);
                }
                U.needsUpdate = true;
                C.needsUpdate = true;
            };
            ctrl.onUpdate = (d) => {
                if (!d || d.type !== 'updateMatrix') { applyPose(d); return; }
                // When the tracker misses a frame but has not given the card up
                // yet, MindAR repeats the last pose it found. That pose belongs to
                // an earlier frame, and on this one the card would be laid by the
                // wrong outline, so the screen keeps the last pair until a fresh
                // pose comes.
                const state = ctrl.trackingStates && ctrl.trackingStates[d.targetIndex];
                if (d.worldMatrix && state && !state.isTracking) return;
                if (!d.worldMatrix) {
                    // Lost: the card holds on the screen, with the models.
                    next = null;
                    held = true;
                    applyPose(d);
                    return;
                }
                const src = ctrl.inputLoader && ctrl.inputLoader.context && ctrl.inputLoader.context.canvas;
                // The tracker's frame keeps the size the camera had at the
                // start. Once the phone has been turned between upright and
                // sideways, MindAR draws each camera frame into it a quarter
                // turned (and turns the pose to fit the video); the frame is
                // turned back here, so the view works both ways up.
                const W = video.videoWidth, H = video.videoHeight;
                const sized = video.width === W && video.height === H;   // MindARThree has caught up with the turn
                const straight = src && sized && src.width === W && src.height === H;
                const turned = src && sized && W !== H && src.width === H && src.height === W;
                if (!straight && !turned) return;      // the camera image changing size as the phone turns
                if (pending.width !== W || pending.height !== H) {
                    pending.width = W; pending.height = H;
                }
                const g = pending.getContext('2d');
                if (turned) {
                    g.setTransform(1, 0, 0, 1, W / 2, H / 2);
                    g.rotate(-Math.PI / 2);
                    g.drawImage(src, -src.width / 2, -src.height / 2);
                    g.setTransform(1, 0, 0, 1, 0, 0);
                } else {
                    g.drawImage(src, 0, 0);
                }
                next = d;
            };
            return function step(now) {
                const sw = stage.clientWidth, sh = stage.clientHeight, pin = pinQuad(sw, sh);
                if (next) {
                    const d = next;
                    next = null;
                    applyPose(d);
                    tilt.pose(d.worldMatrix, now);
                    if (frame.width !== pending.width || frame.height !== pending.height) {
                        frame.width = pending.width; frame.height = pending.height;
                        card.material.map.dispose();
                    }
                    frame.getContext('2d').drawImage(pending, 0, 0);
                    card.material.map.needsUpdate = true;
                    layCard(sw, sh);
                    held = false;
                    if (!pinned) {
                        // From now on the screen is the pinned card: the WebGL
                        // canvas turns opaque over the live video (which keeps
                        // playing for the tracker).
                        pinned = true;
                        pieces.visible = true;
                        mindar.renderer.setClearColor(0x0b1018, 1);
                    }
                }
                card.visible = pinned && !held;
                art.visible = pinned && held;
                windowView(view, pin, sw, sh, tilt.step(now));
                if (TRACK && pinned) track(view, shelfTop);
                return view;
            };
        }

        // The camera: the models stand on the pinned card.
        async function startCamera(motion) {
            $('start').disabled = true;
            $('note').hidden = true;
            try {
                const { MindARThree } = await import('mindar-image-three');
                const picture = await cardPicture();
                const pieces = await buildPieces(picture);
                showStage();
                const tilt = createTilt();
                if (await motion) {
                    window.addEventListener('deviceorientation', (e) => {
                        if (e && e.beta != null && e.gamma != null) tilt.orient(e.alpha, e.beta, e.gamma, screenAngle(), performance.now());
                    });
                }
                setLens((await import('../../../vendor/mindar/1.2.5/controller-mGt1s8dJ.js')).C);
                const mindar = new MindARThree({
                    container: $('stage'),
                    imageTargetSrc: CARD.mind,
                    uiLoading: 'no', uiScanning: 'no', uiError: 'no',
                    filterMinCF: 1, filterBeta: 1000,
                });
                const { renderer, scene } = mindar;
                addLights(scene);
                pieces.visible = false;
                scene.add(pieces);
                const anchor = mindar.addAnchor(0);
                const anim = pieces.userData.anim;
                anchor.onTargetFound = () => { anim.restart(); tilt.reset(); say('Card found. Tilt the phone to see the sides.'); };
                anchor.onTargetLost = () => say('The card stays on the screen. Point the camera at it again to see it live.');
                say('Starting the camera…');
                await mindar.start();
                mindar.resize();             // the camera view again, now with the lens set
                const steady = steadyView(mindar, anchor, pieces, picture, tilt);
                say('Point the camera at the walk-in cooler card.');
                renderer.setAnimationLoop((now) => {
                    const view = steady(now);
                    anim.step(now);
                    renderer.render(scene, view);
                });
            } catch (err) {
                failed(err);
            }
        }

        // Without the camera: the same models on the card's picture, turning slowly.
        async function startPreview() {
            try {
                const picture = await cardPicture();
                const pieces = await buildPieces(picture);
                showStage();
                const stage = $('stage');
                const renderer = new THREE.WebGLRenderer({ antialias: true });
                renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
                stage.appendChild(renderer.domElement);
                const scene = new THREE.Scene();
                scene.background = new THREE.Color(0x1b2228);
                addLights(scene);
                const cardTex = new THREE.CanvasTexture(picture);
                cardTex.colorSpace = THREE.SRGBColorSpace;
                const card = new THREE.Mesh(new THREE.PlaneGeometry(1, CARD.h / CARD.w), new THREE.MeshBasicMaterial({ map: cardTex }));
                const board = new THREE.Group();
                board.add(card, pieces);
                board.rotation.x = -0.55;
                scene.add(board);
                const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 20);
                const fit = () => {
                    const r = stage.getBoundingClientRect();
                    renderer.setSize(r.width, r.height);
                    camera.aspect = r.width / r.height;
                    // Far enough back that the whole card fits across the screen, a phone held upright included.
                    const d = Math.max(1.45, 0.62 / (Math.tan(THREE.MathUtils.degToRad(20)) * camera.aspect));
                    camera.position.set(0, 0.17 * d, d);
                    camera.lookAt(0, 0, 0);
                    camera.updateProjectionMatrix();
                };
                fit();
                window.addEventListener('resize', fit);
                const t0 = performance.now();
                const turn = PARAMS.get('turn');
                const anim = pieces.userData.anim;
                anim.restart();
                renderer.setAnimationLoop((now) => {
                    board.rotation.y = turn !== null ? Number(turn) : Math.sin((now - t0) / 2500) * 0.6;
                    anim.step(now);
                    renderer.render(scene, camera);
                });
                say('Preview without the camera. The card turns slowly.');
                window.__test3dReady = true;
            } catch (err) {
                failed(err);
            }
        }

        $('start').addEventListener('click', () => startCamera(askMotion()));
        if (new URLSearchParams(location.search).get('preview') === '1') startPreview();
