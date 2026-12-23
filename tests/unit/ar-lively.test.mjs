/**
 * Lively clues (js/ar-lively.js): the station cards' own items move with
 * their clues in the camera view.
 *
 * Pins where they may run (CameraARConfig.lively: every block in a
 * camera-demo tab, or a local test server asked with ?lively=on; a student,
 * the blocks opened to students, which is every station, seam LIVELY-ALL), the
 * maths the effects use, every block's clues, kinds and places on the card, the
 * condenser unit's and the Week 0 stations' placement data against their
 * printed art, and the page wiring (the scene viewer, the service worker, the
 * demo's menu and badge). What the overlay draws, and when, is pinned in
 * camera-ar-session.test.mjs; every station's effects in a browser in
 * tests/e2e/camera-depth-rooms.spec.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

// The gate, as a tab on `host`, at an address ending in `search`, with the
// session flags `flags`, sees it.
function gate({ host = 'ar-vet.web.app', search = '', flags = {} } = {}) {
    const store = { ...flags };
    const win = {
        location: { hostname: host, search, href: `https://${host}/scene-viewer.html${search}` },
        sessionStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
        console: { log() {}, warn() {} },
    };
    win.window = win;
    vm.createContext(win);
    vm.runInContext(read('ar-app/js/camera-ar-config.js'), win);
    return win.CameraARConfig.lively();
}
const CAMERA_DEMO = { 'marsvet-demo-mode': '1', 'marsvet-camera-demo': '1' };
// Values made in a vm context carry that context's prototypes: compare plain copies.
const plain = (x) => JSON.parse(JSON.stringify(x));

const L = (() => {
    const c = { console: { log() {}, warn() {} } };
    c.window = c;
    vm.createContext(c);
    vm.runInContext(read('ar-app/js/ar-lively.js'), c);
    return c.ARLively;
})();

// Every built-in scene config, once per location.
const SCENES = (() => {
    const c = { console: { log() {}, warn() {} } };
    c.window = c;
    vm.createContext(c);
    for (const f of readdirSync(resolve(repo, 'ar-app/js/ar-scenes')).filter((n) => n.endsWith('.js')).sort()) {
        vm.runInContext(read('ar-app/js/ar-scenes/' + f), c);
    }
    const out = [];
    for (const byScn of Object.values(c.window.AR_SCENES)) {
        for (const [k, e] of Object.entries(byScn)) if (k === e.locationId) out.push(e);
    }
    return out;
})();
const CONDENSER = SCENES.find((e) => e.scenarioId === 'hvac-refrigeration-01' && e.locationId === 'condenser_unit');
const W = 1200, H = 800;

test('which lively blocks run: all of them in a camera-demo tab or a local server that asks; a student, only those opened to students', () => {
    assert.equal(gate(), 'students', 'a student on the live host: the blocks opened to students only');
    assert.equal(gate({ search: '?lively=on' }), 'students', 'the live host ignores ?lively=on');
    assert.equal(gate({ flags: { 'marsvet-demo-mode': '1' } }), 'students', 'the ordinary demo, as a student');
    assert.equal(gate({ flags: { 'marsvet-camera-demo': '1' } }), 'students', 'the camera-demo flag alone (no demo backend)');
    assert.equal(gate({ flags: CAMERA_DEMO }), 'all', 'a camera-demo tab');
    assert.equal(gate({ flags: CAMERA_DEMO, search: '?scenario=hvac-refrigeration-01&lively=off' }), 'none', 'the demo\'s menu turned off');
    assert.equal(gate({ search: '?lively=off' }), 'none', '?lively=off anywhere');
    assert.equal(gate({ host: '127.0.0.1' }), 'students', 'a local server that does not ask');
    assert.equal(gate({ host: '127.0.0.1', search: '?lively=on' }), 'all', 'a local server that asks');
    assert.equal(gate({ host: 'localhost', search: '?role=critic&lively=on' }), 'all');
    assert.equal(gate({ host: '127.0.0.1', search: '?lively=onward' }), 'students', 'only the exact flag');
});

test('every station opens its lively clues to students, and the export says so', () => {
    const all = SCENES.map((e) => e.scenarioId + '_' + e.locationId).sort();
    const open = SCENES.filter((e) => e.lively && e.lively.students === true).map((e) => e.scenarioId + '_' + e.locationId).sort();
    assert.equal(all.length, 30, 'the thirty stations');
    assert.deepEqual(open, all, 'opening a station to students changes what the AR classes see: the owner\'s decision, with an export seam');
    // The seam LIVELY-ALL (after LIVELY-WEEK0, the two Week 0 stations).
    const seams = read('ar-app/analytics/export-seams.js');
    const at = seams.indexOf("id: 'LIVELY-ALL',");
    assert.ok(at > 0, 'the LIVELY-ALL seam is there');
    const block = seams.slice(at, seams.indexOf('notFolded', at));
    assert.match(block, /data\.lively/);
    assert.match(block, /affectedConditions: \['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'not_assigned'\]/);
    assert.match(block, /fixCommittedUtc: '2026-11-28'/);
});

test('the marker pen: each line is swept in turn, held, faded and swept again; drawn and still under reduced motion', () => {
    const { highlightAt, highlightCycle } = L._logic;
    const n = 3, step = 0.35, period = highlightCycle(n, step);
    assert.deepEqual(plain(highlightAt(0, 0, n, step, false)), [0, 1], 'nothing drawn at the start');
    assert.ok(highlightAt(0.25, 0, n, step, false)[0] > 0.5, 'the first line runs');
    assert.equal(highlightAt(0.25, 1, n, step, false)[0], 0, 'before the second');
    for (let i = 0; i < n; i++) assert.equal(highlightAt(i * step + 0.5, i, n, step, false)[0], 1, 'line ' + (i + 1) + ' swept in half a second');
    assert.ok(highlightAt(period - 0.01, 0, n, step, false)[1] < 0.1, 'faded at the end of the cycle');
    assert.deepEqual(plain(highlightAt(period + 0.6, 0, n, step, false)), [1, 1], 'and drawn again');
    assert.deepEqual(plain(highlightAt(7.3, 2, n, step, true)), [1, 1], 'reduced motion: every line drawn, still');
});

test('water ripples: rings spread one after another from where the drop lands, then rest until the next drop', () => {
    const { rippleAt } = L._logic;
    assert.equal(rippleAt(0.1, 0, 2.6, true, false), null, 'the drop is still falling');
    const a = rippleAt(0.5, 0, 2.6, true, false);
    assert.ok(a && a[0] > 0.15 && a[0] < 1 && a[1] > 0.5, 'the first ring spreads as the drop lands');
    assert.equal(rippleAt(0.5, 1, 2.6, true, false), null, 'the second comes after it');
    const late = rippleAt(0.35 + 1.29, 0, 2.6, true, false);
    assert.ok(late[0] > 0.99 && late[1] < 0.01, 'a ring fades as it reaches the water\'s edge');
    assert.equal(rippleAt(2.5, 0, 2.6, true, false), null, 'then rest');
    assert.ok(rippleAt(2.6 + 0.5, 0, 2.6, true, false), 'and the next drop');
    assert.deepEqual(plain(rippleAt(1.7, 0, 2.6, true, true)), [0.6, 0.5], 'reduced motion: one still ring');
    assert.equal(rippleAt(1.7, 1, 2.6, true, true), null);
});

test('sound waves grow from the device and fade in and out; the dimension line draws out; the clock ticks once a second', () => {
    const { wavesAt, arcPath, measureAt, clockAngle } = L._logic;
    for (let t = 0; t < 5; t += 0.07) {
        for (let i = 0; i < 3; i++) {
            const [r, o] = wavesAt(t, i, 3, false);
            assert.ok(r >= 0.25 && r <= 1 && o >= 0 && o <= 0.85 + 1e-9, 'an arc within bounds at ' + t.toFixed(2));
        }
    }
    assert.ok(wavesAt(0, 0, 3, false)[1] < 0.01, 'an arc starts unseen');
    assert.deepEqual(plain(wavesAt(4, 1, 3, true)), [0.5, 0.6], 'reduced motion: still arcs');
    assert.equal(arcPath(100, 100, 20, 180, 60), 'M82.7 110 A20 20 0 0 1 82.7 90', 'an arc toward dir, spread either side');
    assert.equal(measureAt(0, false), 0);
    assert.ok(measureAt(0.35, false) > 0.5);
    assert.equal(measureAt(0.7, false), 1, 'drawn in 0.7 s');
    assert.equal(measureAt(0, true), 1, 'reduced motion: drawn');
    assert.equal(clockAngle(0, 12, false), 72, 'set at 12 s');
    assert.equal(clockAngle(0.99, 12, false), 72, 'a tick, not a sweep');
    assert.equal(clockAngle(1, 12, false), 78);
    assert.equal(clockAngle(48, 12, false), 0, 'round once a minute');
    assert.equal(clockAngle(30, 12, true), 72, 'reduced motion: still');
});

test('drips swell and fall in turn; a pin drops and bobs; a flow runs on; flakes fall and wait; a pending ring turns; all still under reduced motion', () => {
    const { dripAt, pinAt, flowOffset, flakeAt, pendingStep, pathMiddle } = L._logic;
    const d0 = dripAt(0.2, 0, 3, 2.2, false);
    assert.ok(d0[0] > 0.6 && d0[1] === 0, 'a drop swells');
    const d1 = dripAt(1.15, 0, 3, 2.2, false);
    assert.ok(d1[1] > 0 && d1[1] < 1, 'then falls');
    assert.deepEqual(plain(dripAt(1.8, 0, 3, 2.2, false)), [0, 0, 0], 'then is gone until the next');
    assert.notDeepEqual(plain(dripAt(0.2, 1, 3, 2.2, false)), plain(d0), 'the next point at another moment');
    assert.deepEqual(plain(dripAt(5, 2, 3, 2.2, true)), [2.2, 0, 0.8], 'reduced motion: a still drop');
    assert.ok(Math.abs(pinAt(0, false)[0]) < 1e-9, 'the pin starts above its place');
    assert.ok(Math.abs(pinAt(0.5, false)[0] - 1) < 1e-9, 'and lands in half a second');
    let bob = 0;
    for (let t = 0.6; t < 4; t += 0.05) bob = Math.max(bob, Math.abs(pinAt(t, false)[1]));
    assert.ok(bob > 1 && bob <= 2.2 + 1e-9, 'it bobs a little: ' + bob.toFixed(2));
    assert.deepEqual(plain(pinAt(3, true)), [1, 0], 'reduced motion: landed and still');
    const o = flowOffset(1, 36, false);
    assert.ok(o < 0 && o > -16, 'the dashes run forward along the line');
    assert.equal(flowOffset(1, 36, true), 0, 'reduced motion: still dashes');
    assert.deepEqual(plain(pathMiddle([[0, 0], [10, 0], [10, 10]])), { x: 10, y: 0 }, 'halfway along an L');
    assert.equal(flakeAt(1.7, 0, 6, false), null, 'a flake waits between falls');
    const f = flakeAt(0.8, 0, 6, false);
    assert.ok(f[0] > 0.4 && f[0] < 0.6 && f[1] > 0.3, 'it falls, fading');
    assert.equal(flakeAt(0.8, 0, 6, true), null, 'reduced motion: none falls');
    assert.equal(pendingStep(0, 8, false), 0);
    assert.equal(pendingStep(0.25, 8, false), 2);
    assert.equal(pendingStep(1, 8, false), 0, 'round once a second');
    assert.equal(pendingStep(0.6, 8, true), 0, 'reduced motion: still');
});

test('only two clues keep just their box, on purpose: a stopped compressor and a bone-dry coil', () => {
    const left = [];
    for (const e of SCENES) {
        for (const [id, v] of Object.entries(e.visuals)) if (v.anim === 'mark' && !(e.lively && e.lively.visuals && e.lively.visuals[id])) left.push(id);
    }
    assert.deepEqual(left.sort(), ['dry_evaporator_coils', 'silent_compressor'], 'motion there would say the opposite of the clue');
});

test('a still needle (flutter 0) rests on its reading; a steady screen (blink: false) stays lit; a slot may be turned', () => {
    const { dialValue } = L._logic;
    for (let t = 2.2; t < 12; t += 0.37) assert.ok(Math.abs(dialValue({ from: 2.5, value: 0.5, flutter: 0 }, t, false) - 0.5) < 1e-9);
    let dev = 0;
    for (let t = 2.2; t < 12; t += 0.37) dev = Math.max(dev, Math.abs(dialValue({ from: 2.5, value: 0.5, flutter: 0.25 }, t, false) - 0.5));
    assert.ok(dev > 0.01 && dev < 0.15, 'a quarter of the flutter: ' + dev.toFixed(3));
    const src = read('ar-app/js/ar-lively.js');
    assert.match(src, /steady: sp\.blink === false/);
    assert.match(src, /reduced \|\| fx\.steady \|\| \(ts % 1\.15\) < 0\.85/);
    assert.match(src, /if \(sp\.rotate\) g\.setAttribute\('transform', 'rotate\('/);
});

test('the magnifier reads the clue\'s own words, in either language, in two lines', () => {
    const { loupeLines } = L._logic;
    const stamp = SCENES.find((e) => e.locationId === 'licensing_counter').visuals.stavroulas_stamp.observed;
    assert.deepEqual(plain(loupeLines(stamp.en)), ['APPROVED —', 'pending checklist']);
    assert.deepEqual(plain(loupeLines(stamp.el)), ['ΕΓΚΡΙΝΕΤΑΙ —', 'εκκρεμεί λίστα ελέγχου']);
    assert.deepEqual(plain(loupeLines('just words')), ['just words', '']);
});

test('the suction gauge shows half a bar on paper and in the room, with no second reading in the picture', () => {
    const room = SCENES.find((entry) => entry.visuals.hvac05_suction_pressure_low);
    const sp = room.lively.visuals.hvac05_suction_pressure_low;
    const { dialAngle, dialValue } = L._logic;
    const value = room.visuals.hvac05_suction_pressure_low.readout.to;
    assert.equal(value, 0.5);
    assert.equal(dialValue(sp, 8, true), value);
    const kit = read('ar-app/' + room.targetImg.replace('_target.svg', '.svg'));
    const needle = /<line x1="0" y1="0" x2="(-?\d+)" y2="(-?[\d.]+)"\/>/.exec(kit);
    assert.ok(needle);
    const angle = 360 + Math.atan2(+needle[2], +needle[1]) * 180 / Math.PI;
    assert.ok(Math.abs(angle - dialAngle(sp, value)) < 0.5);
    const target = read('ar-app/' + room.targetImg);
    assert.doesNotMatch(target, /<line x1="0" y1="0" x2="-?\d+" y2="-?[\d.]+"\/>/);
});

test('the dial: zero bottom left, 15 at the top, stopped at its pins; 22 bar points into the red zone', () => {
    const sp = CONDENSER.lively.visuals.elevated_high_pressure;
    const { dialAngle } = L._logic;
    assert.equal(dialAngle(sp, 0), 135);
    assert.equal(dialAngle(sp, 15), 270);
    assert.equal(dialAngle(sp, 30), 405);
    assert.equal(dialAngle(sp, -4), 135, 'the needle stops at its pin');
    assert.equal(dialAngle(sp, 99), 405, 'and at the other');
    // The printed red zone runs from the tick at 315 degrees (20 bar) to the end.
    const a = dialAngle(sp, 22);
    assert.ok(a > 315 && a < 405, 'in the red: ' + a);
    for (const file of [CONDENSER.targetImg, CONDENSER.targetImg.replace('_target.svg', '.svg')]) {
        const needle = read('ar-app/' + file).match(/<line x1="60" y1="55" x2="([\d.]+)" y2="([\d.]+)" stroke="#c0392b"/);
        const angle = 360 + Math.atan2(+needle[2] - 55, +needle[1] - 60) * 180 / Math.PI;
        assert.ok(Math.abs(angle - a) < 1, file + ' points to 22 bar');
    }
});

test('the needle swings from the normal reading to 22 bar with a small overshoot, then flutters around it', () => {
    const sp = CONDENSER.lively.visuals.elevated_high_pressure;
    const { dialValue } = L._logic;
    assert.equal(dialValue(sp, 0, false), sp.from, 'it starts at ' + sp.from + ' bar');
    assert.equal(dialValue(sp, 7, true), 22, 'reduced motion: still, on the reading');
    let peak = 0;
    for (let t = 0; t < 1.6; t += 0.01) peak = Math.max(peak, dialValue(sp, t, false));
    assert.ok(peak > 22 && peak < 23.5, 'a small overshoot: ' + peak.toFixed(2));
    for (let t = 2.2; t < 20; t += 0.37) {
        const v = dialValue(sp, t, false);
        assert.ok(Math.abs(v - 22) < 0.6, 'it stays on 22 bar: ' + v.toFixed(2) + ' at ' + t.toFixed(2));
    }
    // No jump where the swing hands over to the flutter.
    let last = dialValue(sp, 1.5, false);
    for (let t = 1.51; t < 2.4; t += 0.01) {
        const v = dialValue(sp, t, false);
        assert.ok(Math.abs(v - last) < 0.12, 'smooth at ' + t.toFixed(2));
        last = v;
    }
});

test('the stamp reads its clue\'s own tag in two lines, in either language, and fits the record', () => {
    const { stampLines, stampSize } = L._logic;
    const sp = CONDENSER.lively.visuals.service_history_gap;
    const tag = CONDENSER.visuals.service_history_gap.mark.text;
    assert.deepEqual(plain(stampLines(tag.en)), ['OVERDUE', '5 MO']);
    assert.deepEqual(plain(stampLines(tag.el)), ['ΕΚΠΡΟΘΕΣΜΟ', '5 Μ.']);
    assert.deepEqual(plain(stampLines('CHECKED')), ['CHECKED'], 'one line when the tag has no separator');
    for (const lang of ['en', 'el']) {
        for (const [line, max] of stampLines(tag[lang]).map((l, i) => [l, i ? 13 : 22])) {
            const s = stampSize(line, sp.w, max);
            assert.ok(s * 0.74 * line.length <= sp.w - 20 + 1e-9, `${lang} "${line}" fits the stamp`);
            assert.ok(s >= 12, `${lang} "${line}" stays legible: ${s.toFixed(1)}`);
        }
    }
});

test('the strained compressor judders twice and pauses: a laboured beat', () => {
    const { judder } = L._logic;
    const beat = CONDENSER.lively.visuals.laboured_compressor.beat || 1.05;
    let moved = 0, still = 0;
    for (let t = 0; t < beat * 4; t += 0.005) {
        const [shift, flash] = judder(t, beat), c = t % beat;
        if (c > 0.75) { assert.ok(Math.abs(shift) < 0.05 && flash === 0, 'the pause, at ' + c.toFixed(3)); still++; }
        if (Math.abs(shift) > 1) moved++;
        assert.ok(Math.abs(shift) < 4, 'a judder, not a leap');
    }
    assert.ok(moved > 20, 'it moves: ' + moved);
    assert.ok(still > 20, 'and rests: ' + still);
});

test('the dust and the leaves fall the same way every time (a seeded generator)', () => {
    const a = L._logic.rng(7), b = L._logic.rng(7), c = L._logic.rng(8);
    const sa = [a(), a(), a()], sb = [b(), b(), b()], sc = [c(), c(), c()];
    assert.deepEqual(plain(sa), plain(sb));
    assert.notDeepEqual(sa, sc);
    for (const v of sa) assert.ok(v >= 0 && v < 1);
});

test('a lively block names its own station\'s clues, known kinds, and stays on the card', () => {
    const lively = SCENES.filter((e) => e.lively);
    assert.ok(lively.length >= 1, 'the condenser unit at least');
    const inside = (x, y, w, h, what) => {
        assert.ok(x >= 0 && y >= 0 && x + w <= W && y + h <= H, what + ' stays on the card: ' + [x, y, w, h].join(','));
    };
    for (const e of lively) {
        const key = e.scenarioId + '_' + e.locationId;
        for (const fan of e.lively.fans || []) inside(fan.x - fan.r, fan.y - fan.r, 2 * fan.r, 2 * fan.r, key + ' fan');
        for (const gl of e.lively.glows || []) inside(gl.x - gl.rx, gl.y - (gl.ry || gl.rx), 2 * gl.rx, 2 * (gl.ry || gl.rx), key + ' glow');
        for (const ck of e.lively.clocks || []) inside(ck.x - ck.r, ck.y - ck.r, 2 * ck.r, 2 * ck.r, key + ' clock');
        for (const [id, sp] of Object.entries(e.lively.visuals || {})) {
            const what = key + ' ' + id;
            assert.ok(e.visuals[id], what + ' is one of the station\'s clues');
            assert.ok(L.KINDS[sp.kind], what + ': a known kind (' + sp.kind + ')');
            if (sp.base != null) assert.ok(sp.base === 'hide' || sp.base === 'keep', what + ': base');
            if (sp.kind === 'dial') inside(sp.x - sp.cover, sp.y - sp.cover, 2 * sp.cover, 2 * sp.cover, what);
            else if (sp.kind === 'stamp') inside(sp.x - sp.w / 2, sp.y - sp.h / 2, sp.w, sp.h, what);
            else if (sp.kind === 'count' || sp.kind === 'highlight') {
                assert.ok(sp.items.length > 0, what + ': items');
                sp.items.forEach((it, i) => {
                    assert.ok(it.w > 0 && it.h > 0, what + ' item ' + (i + 1) + ': a size');
                    inside(it.x - it.w / 2, it.y - it.h / 2, it.w, it.h, what + ' item ' + (i + 1));
                });
            } else if (sp.kind === 'ripple') {
                inside(sp.x - sp.rx, sp.y - sp.ry, 2 * sp.rx, 2 * sp.ry, what);
                if (sp.from) inside(sp.from.x, sp.from.y, 0, 0, what + ' (its drop)');
            } else if (sp.kind === 'waves') {
                inside(sp.x - sp.r, sp.y - sp.r, 2 * sp.r, 2 * sp.r, what);
                if (sp.rec) inside(sp.rec.x, sp.rec.y, 0, 0, what + ' (its dot)');
            } else if (sp.kind === 'measure') {
                inside(sp.x1, sp.y1, 0, 0, what + ' (start)');
                inside(sp.x2, sp.y2, 0, 0, what + ' (end)');
            } else if (sp.kind === 'drips') {
                sp.points.forEach((p, i) => inside(p.x, p.y, 0, p.len || 16, what + ' drip ' + (i + 1)));
            } else if (sp.kind === 'flow') {
                assert.ok(sp.path.length >= 2, what + ': a line');
                sp.path.forEach((p, i) => inside(p[0], p[1], 0, 0, what + ' point ' + (i + 1)));
            } else if (sp.kind === 'flakes') {
                inside(sp.x, sp.y, sp.w, sp.fall || 30, what);
            } else if (sp.kind === 'pin') {
                inside(sp.x - (sp.r || 9), sp.y - (sp.h || 26), 2 * (sp.r || 9), sp.h || 26, what);
            } else if (sp.kind === 'pending') {
                const r = (sp.r || 10) + 4;
                inside(sp.x - r, sp.y - r, 2 * r, 2 * r, what);
            }
            else if (sp.kind === 'glint') sp.points.forEach((pt, i) => inside(pt.x - pt.s, pt.y - pt.s, 2 * pt.s, 2 * pt.s, what + ' glint ' + (i + 1)));
            else if (sp.kind === 'ticket') inside(sp.x - sp.w / 2, sp.y, sp.w, sp.h, what);
            else if (sp.kind === 'loupe') { inside(sp.x - sp.r, sp.y - sp.r, 2 * sp.r, 2 * sp.r, what); inside(sp.to.x, sp.to.y, 0, 0, what + ' (its line)'); }
            else inside(sp.x, sp.y, sp.w, sp.h, what);
        }
    }
});

test('the camera demo badges exactly the stations that have a lively block, and each has a station card', () => {
    const m = /var LIVELY_STATIONS = \{([^}]*)\};/.exec(read('ar-app/js/camera-demo.js'));
    assert.ok(m, 'camera-demo.js: LIVELY_STATIONS moved');
    const listed = [...m[1].matchAll(/'([a-z0-9_-]+)':\s*true/g)].map((x) => x[1]).sort();
    const have = SCENES.filter((e) => e.lively).map((e) => e.scenarioId + '_' + e.locationId).sort();
    assert.deepEqual(listed, have);
    const manifest = JSON.parse(read('ar-app/assets/mind/manifest.json'));
    for (const k of listed) assert.ok(manifest.targets[k], k + ' has a station card');
});

test('the condenser unit\'s moving parts sit on its printed art', () => {
    const art = read('ar-app/images/scenes/hvac-refrigeration-01_condenser_unit_target.svg');
    const v = CONDENSER.lively.visuals;
    // The fan: the dark disc its blades turn in.
    assert.match(art, /<circle cx="600" cy="292" r="88" fill="#16191c"\/>/);
    assert.deepEqual(plain(CONDENSER.lively.fans), [{ x: 600, y: 292, r: 88 }]);
    // The dial: centre (800+60, 510+55); the patch covers the printed needle.
    assert.match(art, /<g transform="translate\(800,510\)">\s*<rect width="120" height="130"[^>]*\/>\s*<circle cx="60" cy="55" r="38"/);
    assert.deepEqual([v.elevated_high_pressure.x, v.elevated_high_pressure.y], [860, 565]);
    const needle = /<line x1="60" y1="55" x2="([\d.]+)" y2="([\d.]+)" stroke="#c0392b"/.exec(art);
    assert.ok(needle, 'the printed needle');
    assert.ok(Math.hypot(+needle[1] - 60, +needle[2] - 55) < v.elevated_high_pressure.cover, 'under the patch');
    // The numerals the patch covers are drawn again where the print has them.
    assert.match(art, /<text x="60" y="41">15<\/text>/);
    assert.match(art, /<text x="60" y="71"[^>]*>bar<\/text>/);
    assert.deepEqual(plain(v.elevated_high_pressure.labels.map((l) => [l.text, l.x, l.y])), [['15', 860, 551], ['bar', 860, 581]]);
    // The fins: 18 of them from x 46 (+440) to 342.6 + 16.3 (+440), y 44-240 (+450).
    assert.match(art, /<g transform="translate\(440,450\)">/);
    assert.match(art, /<rect x="46\.0" y="44" width="16\.3" height="196"/);
    assert.match(art, /<rect x="342\.6" y="44" width="16\.3" height="196"/);
    const d = v.dirty_condenser_coils;
    assert.ok(Math.abs(d.x - 486) < 1 && Math.abs(d.x + d.w - 798.9) < 1 && d.y === 494 && d.y + d.h === 690);
    // The grille, the record and the compressor drum.
    assert.match(art, /<g transform="translate\(260,680\)">\s*<rect width="220" height="48"/);
    assert.deepEqual([v.blocked_air_intake.x, v.blocked_air_intake.y, v.blocked_air_intake.w, v.blocked_air_intake.h], [260, 680, 220, 48]);
    assert.match(art, /<g transform="translate\(940,670\)">\s*<rect width="180" height="80"[^>]*\/>\s*<rect x="0" y="0" width="180" height="20"/);
    const s = v.service_history_gap;
    assert.ok(s.x - s.w / 2 >= 940 && s.x + s.w / 2 <= 1120 && s.y - s.h / 2 >= 690 && s.y + s.h / 2 <= 750, 'the stamp lands on the record\'s body, under its header');
    assert.match(art, /<g transform="translate\(140,620\)">/);
    assert.match(art, /<rect x="18" y="26" width="148" height="64" rx="20"/);
    assert.deepEqual([v.laboured_compressor.x, v.laboured_compressor.y, v.laboured_compressor.w, v.laboured_compressor.h, v.laboured_compressor.rx], [158, 646, 148, 64, 20]);
});

test('the Week 0 stations\' moving parts sit on their printed art', () => {
    const co = SCENES.find((e) => e.locationId === 'calibration_office'), lc = SCENES.find((e) => e.locationId === 'licensing_counter');
    const art1 = read('ar-app/images/scenes/week0-ministry-01_calibration_office_target.svg');
    const art2 = read('ar-app/images/scenes/week0-ministry-01_licensing_counter_target.svg');
    const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} against ${b}`);
    const rot = (ox, oy, deg, x, y) => { const r = deg * Math.PI / 180; return [ox + x * Math.cos(r) - y * Math.sin(r), oy + x * Math.sin(r) + y * Math.cos(r)]; };
    // Calibration office. The empty frame, dashed on the print.
    assert.match(art1, /<rect x="158" y="238" width="74" height="56" rx="5" fill="#28405a" stroke="#ffd97a" stroke-width="3" stroke-dasharray="8 5"\/>/);
    assert.deepEqual(plain(co.lively.visuals.licence_wall), { kind: 'slot', base: 'hide', x: 158, y: 238, w: 74, h: 56, rx: 5 });
    // The BUREAU-TRON's screen, under its error.
    assert.match(art1, /<rect x="891" y="351" width="148" height="52" rx="5" fill="#181b22"\/>/);
    const scr = co.lively.visuals.bureau_tron_jam;
    assert.deepEqual([scr.x, scr.y, scr.w, scr.h], [891, 351, 148, 52]);
    assert.deepEqual(plain(scr.lines.map((l) => l.text.en)), ['ERROR 4.4', 'TEAMWORK-REQUIRED'], 'the clue\'s reading and observation');
    assert.equal(scr.lines[0].text.el, co.visuals.bureau_tron_jam.reading.el, 'in Greek, the reading as the findings band has it');
    // The clipboard's four signature boxes.
    assert.match(art1, /<g transform="translate\(526,418\) rotate\(-5\)">/);
    co.lively.visuals.inspectors_clipboard.items.forEach((it, i) => {
        const c = rot(526, 418, -5, 13 + 26 * i + 8, 30);
        near(it.x, c[0], 0.15, 'box ' + (i + 1) + ' x'); near(it.y, c[1], 0.15, 'box ' + (i + 1) + ' y');
        assert.deepEqual([it.w, it.h, it.rotate], [16, 12, -5]);
    });
    // The watering log's four signed lines.
    assert.match(art1, /<g transform="translate\(206,630\) rotate\(7\)">/);
    co.lively.visuals.ministry_plant.items.forEach((it, i) => {
        const c = rot(206, 630, 7, 38, 24 + 11 * i);
        near(it.x, c[0], 0.15, 'line ' + (i + 1) + ' x'); near(it.y, c[1], 0.15, 'line ' + (i + 1) + ' y');
    });
    // Licensing counter. The form's five sections.
    assert.match(art2, /<g transform="translate\(600,516\) rotate\(-3\)">/);
    lc.lively.visuals.licence_form.items.forEach((it, i) => {
        const c = rot(600, 516, -3, 0, -9 + 13 * i);
        near(it.x, c[0], 0.15, 'section ' + (i + 1) + ' x'); near(it.y, c[1], 0.15, 'section ' + (i + 1) + ' y');
    });
    // The dangling ticket, under the dispenser's slot.
    assert.match(art2, /<g transform="translate\(1008,396\)">/);
    assert.match(art2, /<rect x="-21" y="16" width="42" height="13" rx="5" fill="#8e3a30"\/>/);
    assert.match(art2, /<g transform="translate\(0,42\) rotate\(5\)">\s*<rect x="-22" y="0" width="44" height="30"/);
    const tk = lc.lively.visuals.queue_dispenser;
    assert.deepEqual([tk.x, tk.y, tk.w, tk.h, tk.rotate, tk.slotY], [1008, 438, 44, 30, 5, 396 + 16 + 13]);
    assert.ok(/4/.test(tk.text) && /4/.test(lc.visuals.queue_dispenser.reading.en), 'the ticket\'s number is the reading\'s');
    // The magnifier's line ends on the stamp's handle; the bell's glints on its dome.
    assert.match(art2, /<g transform="translate\(312,428\)">/);
    const lp = lc.lively.visuals.stavroulas_stamp;
    assert.ok(Math.abs(lp.to.x - 312) < 12 && lp.to.y > 428 - 10 - 40 && lp.to.y < 428, 'the line ends on the handle');
    assert.match(art2, /<g transform="translate\(150,316\)">/);
    for (const pt of lc.lively.visuals.complaints_bell.points) assert.ok(Math.hypot(pt.x - 150, pt.y - 340) < 30, 'a glint on the bell');
});

test('the scene viewer loads it after the overlay, the service worker keeps it, the demo has its menu', () => {
    const sv = read('ar-app/scene-viewer.html');
    const o = sv.indexOf('<script src="js/ar-overlay.js"></script>');
    const l = sv.indexOf('<script src="js/ar-lively.js"></script>');
    assert.ok(o > 0 && l > o, 'scene-viewer.html loads js/ar-lively.js after js/ar-overlay.js');
    assert.match(read('ar-app/sw.js'), /'\/js\/ar-lively\.js',/);
    assert.match(read('ar-app/camera-demo.html'), /<select id="cd-lively">\s*<option value="on" data-el="Ναι, κινούμενα στοιχεία">[^<]+<\/option>\s*<option value="off" data-el="Όχι, στατικά στοιχεία">[^<]+<\/option>/);
    const js = read('ar-app/js/camera-demo.js');
    assert.match(js, /pref\('camera-demo-lively', 'on'\)/, 'on in the demo unless turned off');
    assert.match(js, /if \(lively === 'off'\) p\.set\('lively', 'off'\);/, 'off reaches the station\'s address');
});
