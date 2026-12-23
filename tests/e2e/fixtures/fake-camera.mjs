/**
 * A fake camera for the camera AR mode's browser tests.
 *
 * Chromium can play a .y4m file as its camera (--use-file-for-fake-video-capture).
 * renderStationCardY4m() draws a station card the way it lies on the table —
 * the station's target art on white paper, filling most of the frame — into a
 * 640 x 480 frame and writes it as a one-frame YUV 4:2:0 file, which Chromium
 * loops. It returns where the art sits in the camera frame, so a test can
 * check that an overlay ring lands on its item.
 *
 * Only for tests: it writes into a temporary folder, which goes when the test
 * worker ends, and touches nothing else.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const CAMERA = { width: 640, height: 480 };

const folders = [];
function folder(name) {
    const dir = mkdtempSync(join(tmpdir(), name));
    folders.push(dir);
    return dir;
}
process.on('exit', () => {
    for (const dir of folders) {
        try { rmSync(dir, { recursive: true, force: true }); } catch { /* a browser still holds the file */ }
    }
});

/**
 * @param {import('@playwright/test').Page} page  any page on the local app server
 * @param {string} artPath  e.g. 'images/scenes/<id>_target.svg', relative to the app root
 * @param {{ scale?: number }} [opts]  art width as a share of the frame width
 */
export async function renderStationCardY4m(page, artPath, opts = {}) {
    const scale = opts.scale || 0.86;
    const out = await page.evaluate(async ({ src, W, H, scale }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        // A grey table round the white card, then the art on the card.
        g.fillStyle = '#6b6f75'; g.fillRect(0, 0, W, H);
        const aw = Math.round(W * scale), ah = Math.round(aw * 2 / 3);
        const ax = Math.round((W - aw) / 2), ay = Math.round((H - ah) / 2);
        g.fillStyle = '#ffffff'; g.fillRect(ax - 14, ay - 14, aw + 28 + 70, ah + 28);
        g.drawImage(img, ax, ay, aw, ah);
        const rgba = g.getImageData(0, 0, W, H).data;
        return { rgba: Array.from(rgba), art: { x: ax, y: ay, width: aw, height: ah } };
    }, { src: '/' + artPath, W: CAMERA.width, H: CAMERA.height, scale });

    const { width: W, height: H } = CAMERA;
    const rgba = out.rgba;
    const Y = Buffer.alloc(W * H), U = Buffer.alloc((W / 2) * (H / 2)), V = Buffer.alloc((W / 2) * (H / 2));
    for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4, r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
            Y[y * W + x] = Math.max(0, Math.min(255, Math.round(0.299 * r + 0.587 * g + 0.114 * b)));
        }
    }
    for (let y = 0; y < H; y += 2) {
        for (let x = 0; x < W; x += 2) {
            let r = 0, g = 0, b = 0;
            for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
                const i = ((y + dy) * W + (x + dx)) * 4; r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2];
            }
            r /= 4; g /= 4; b /= 4;
            const k = (y / 2) * (W / 2) + x / 2;
            U[k] = Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * g + 0.5 * b)));
            V[k] = Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * g - 0.081312 * b)));
        }
    }
    const header = Buffer.from(`YUV4MPEG2 W${W} H${H} F30:1 Ip A1:1 C420jpeg\n`);
    const frame = Buffer.concat([Buffer.from('FRAME\n'), Y, U, V]);
    const dir = folder('marsvet-cam-');
    const file = join(dir, 'card.y4m');
    writeFileSync(file, Buffer.concat([header, frame, frame]));
    return { file, art: out.art };
}

/**
 * A card held in a trembling hand: `seconds` of frames (looped by Chromium)
 * in which the card moves the way a phone held in the hand moves it, a 9 Hz
 * tremor, a slower sway and a little turn and scale, all periodic over the
 * loop so the loop has no jump. Each frame carries its number as a 16-bit
 * barcode in the top-left corner of the table (BARCODE), off the card, so a
 * test can tell which camera frame is on the screen.
 *
 * Returns { file, frames, fps }: frames[i] is the art's four corners in that
 * camera frame (top-left, top-right, bottom-right, bottom-left).
 * `amp` scales the whole movement (1: a typical hand at a card's distance).
 */
export const BARCODE = { x: 8, y: 8, cell: 8, bits: 16 };
export async function renderShakyCardY4m(page, artPath, opts = {}) {
    const fps = opts.fps || 30, seconds = opts.seconds || 2, amp = opts.amp == null ? 1 : opts.amp;
    const scale = opts.scale || 0.7;
    const n = Math.round(fps * seconds);
    const { width: W, height: H } = CAMERA;
    await page.evaluate(async ({ src, W, H, scale, BC }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const aw = Math.round(W * scale), ah = Math.round(aw * 2 / 3);
        const card = document.createElement('canvas');
        card.width = aw + 28; card.height = ah + 28;
        const cg = card.getContext('2d');
        cg.fillStyle = '#ffffff'; cg.fillRect(0, 0, card.width, card.height);
        cg.drawImage(img, 14, 14, aw, ah);
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        window.__shake = { card, c, g: c.getContext('2d', { willReadFrequently: true }), aw, ah, BC };
    }, { src: '/' + artPath, W, H, scale, BC: BARCODE });

    const TAU = Math.PI * 2;
    const motion = (t) => ({
        dx: amp * (3.0 * Math.sin(TAU * 9 * t) + 7 * Math.sin(TAU * 1 * t + 0.3) + 1.5 * Math.sin(TAU * 4.5 * t + 1.1)),
        dy: amp * (2.5 * Math.sin(TAU * 9 * t + 1.3) + 5 * Math.sin(TAU * 0.5 * t + 0.7) + 1.2 * Math.sin(TAU * 3.5 * t + 0.4)),
        rot: amp * (0.25 * Math.sin(TAU * 9 * t + 0.6) + 0.6 * Math.sin(TAU * 1 * t + 2.0)) * Math.PI / 180,
        k: 1 + amp * 0.006 * Math.sin(TAU * 1.5 * t),
    });
    const header = Buffer.from(`YUV4MPEG2 W${W} H${H} F${fps}:1 Ip A1:1 C420jpeg\n`);
    const chunks = [header];
    const frames = [];
    for (let i = 0; i < n; i++) {
        const mo = motion(i / fps);
        const out = await page.evaluate(({ i, mo, W, H }) => {
            const { card, g, aw, ah, BC } = window.__shake;
            g.setTransform(1, 0, 0, 1, 0, 0);
            g.fillStyle = '#6b6f75'; g.fillRect(0, 0, W, H);
            const cx = W / 2 + mo.dx, cy = H / 2 + mo.dy;
            const cos = Math.cos(mo.rot) * mo.k, sin = Math.sin(mo.rot) * mo.k;
            g.setTransform(cos, sin, -sin, cos, cx, cy);
            g.drawImage(card, -card.width / 2, -card.height / 2);
            g.setTransform(1, 0, 0, 1, 0, 0);
            // The frame number, white for 1 and black for 0, on a mid-grey strip.
            g.fillStyle = '#808080'; g.fillRect(BC.x - 4, BC.y - 4, BC.cell * BC.bits + 8, BC.cell + 8);
            for (let b = 0; b < BC.bits; b++) {
                g.fillStyle = (i >> b) & 1 ? '#ffffff' : '#000000';
                g.fillRect(BC.x + b * BC.cell, BC.y, BC.cell, BC.cell);
            }
            const corners = [[-aw / 2, -ah / 2], [aw / 2, -ah / 2], [aw / 2, ah / 2], [-aw / 2, ah / 2]]
                .map(([x, y]) => [cx + cos * x - sin * y, cy + sin * x + cos * y]);
            const d = g.getImageData(0, 0, W, H).data;
            const Y = new Uint8Array(W * H), U = new Uint8Array(W * H / 4), V = new Uint8Array(W * H / 4);
            for (let p = 0, q = 0; p < W * H; p++, q += 4) Y[p] = Math.round(0.299 * d[q] + 0.587 * d[q + 1] + 0.114 * d[q + 2]);
            for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
                let r = 0, gg = 0, b = 0;
                for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const q = ((y + oy) * W + x + ox) * 4; r += d[q]; gg += d[q + 1]; b += d[q + 2]; }
                r /= 4; gg /= 4; b /= 4;
                const k = (y / 2) * (W / 2) + x / 2;
                U[k] = Math.max(0, Math.min(255, Math.round(128 - 0.168736 * r - 0.331264 * gg + 0.5 * b)));
                V[k] = Math.max(0, Math.min(255, Math.round(128 + 0.5 * r - 0.418688 * gg - 0.081312 * b)));
            }
            const all = new Uint8Array(W * H * 3 / 2);
            all.set(Y, 0); all.set(U, W * H); all.set(V, W * H + W * H / 4);
            let bin = '';
            for (let s = 0; s < all.length; s += 0x8000) bin += String.fromCharCode.apply(null, all.subarray(s, s + 0x8000));
            return { yuv: btoa(bin), corners };
        }, { i, mo, W, H });
        chunks.push(Buffer.from('FRAME\n'), Buffer.from(out.yuv, 'base64'));
        frames.push(out.corners);
    }
    const dir = folder('marsvet-shake-');
    const file = join(dir, 'shaky-card.y4m');
    writeFileSync(file, Buffer.concat(chunks));
    return { file, frames, fps };
}

/** Chromium switches for a fake camera playing `file`. */
export function fakeCameraArgs(file, { allow = true } = {}) {
    return [
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-video-capture=${file}`,
        allow ? '--use-fake-ui-for-media-stream' : '--deny-permission-prompts',
        // tfjs (MindAR) needs a WebGL context; headless Chromium gets it from SwiftShader.
        '--enable-unsafe-swiftshader',
        '--use-angle=swiftshader',
    ];
}
