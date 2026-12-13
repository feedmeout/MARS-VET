/**
 * js/object-pool.js, the pack-independent part of the object pool.
 *
 * Teachers drag drawn objects onto a scene and give each a motion; on save
 * the hub joins the background, the objects and their motions into ONE SVG
 * that students see through a plain <img>. What that promises, checked here:
 *   - the module knows no pack and no database (MARS-SET and MARS-PET are to
 *     reuse it with their own packs);
 *   - a manifest is checked, and file names never leave the pack's folder;
 *   - the joined SVG is well formed, carries the motion CSS and a still pose
 *     for reduced motion, keeps every id unique, and takes a photo only as an
 *     embedded image (never a link to elsewhere);
 *   - the data URL is safe in img.src and inside the print kit's src="", and
 *     an embedded photo keeps its size;
 *   - a reopened scene gets its background and its objects back.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, '..', '..', 'ar-app', 'js', 'object-pool.js');
const source = readFileSync(SRC, 'utf8');

function load(fetchImpl) {
    const win = { fetch: fetchImpl, atob: (s) => Buffer.from(s, 'base64').toString('binary') };
    const warnings = [];
    const ctx = { window: win, console: { log() {}, warn(...a) { warnings.push(a.join(' ')); } } };
    withMV(vm.createContext(ctx));
    vm.runInContext(source, ctx);
    return { OP: ctx.window.ObjectPool, warnings };
}

const { OP } = load();
const clone = (o) => JSON.parse(JSON.stringify(o));
const plain = (v) => JSON.parse(JSON.stringify(v));   // out of the vm realm

const GOOD = {
    id: 'demo-pack',
    name: { en: 'Demo', el: 'Δοκιμή' },
    objects: [
        { id: 'fan', name: { en: 'Fan', el: 'Ανεμιστήρας' }, file: 'fan.svg', width: 100, height: 120, motion: 'spin', size: 0.15 },
        { id: 'tap', name: { en: 'Tap', el: 'Βρύση' }, file: 'tap.svg', width: 100, height: 100, motion: 'drip', emit: [0.9, 0.8] },
    ],
};

// Small object files of the shape the pool ships: a gradient id, a moving part.
const FAN_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120" width="100" height="120">\n' +
    '  <!-- a fan -->\n  <defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>\n' +
    '  <rect x="45" y="60" width="10" height="60" fill="url(#g)"/>\n' +
    '  <g class="mv-part"><circle cx="50" cy="50" r="40" fill="none"/><path d="M50 50L50 12" stroke="#000"/></g>\n</svg>\n';
const TAP_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">' +
    '<defs><linearGradient id="g"><stop offset="0" stop-color="#ccc"/></linearGradient></defs>' +
    '<rect x="10" y="40" width="80" height="20" fill="url(#g)"/><use href="#g"/></svg>';
const SCENE_SVG = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" width="1200" height="800">' +
    '<defs><linearGradient id="g"><stop offset="0" stop-color="#abc"/></linearGradient></defs>' +
    '<rect width="1200" height="800" fill="url(#g)"/></svg>';
const PHOTO = 'data:image/jpeg;base64,' + Buffer.alloc(30000, 7).toString('base64');

const defs = () => {
    const [fan, tap] = GOOD.objects;
    return {
        fan: { ...fan, key: 'demo-pack/fan', pack: 'demo-pack', path: 'x/fan.svg' },
        tap: { ...tap, key: 'demo-pack/tap', pack: 'demo-pack', path: 'x/tap.svg' },
    };
};

/** Tag balance, enough to catch a broken join (the files hold no text). */
function wellFormed(xml) {
    const stack = [];
    for (const m of xml.matchAll(/<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g)) {
        if (!m[2]) continue;
        if (m[1]) { if (stack.pop() !== m[2]) return false; } else if (!m[4]) stack.push(m[2]);
    }
    return stack.length === 0;
}

const ids = (svg) => [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

test('the module names no pack and no database', () => {
    assert.ok(!/marsvet/i.test(source.replace(/MARS-SET|MARS-PET/g, '')), 'the module must not name a pack');
    assert.ok(!/firestore|firebase|customScenes/i.test(source), 'the module must not touch the database');
});

test('validatePool accepts a good manifest and names each problem of a bad one', () => {
    assert.deepEqual(plain(OP.validatePool(GOOD)), []);
    const cases = [
        [(p) => { p.id = 'Demo Pack'; }, /pack id/],
        [(p) => { delete p.name.el; }, /pack name needs en and el/],
        [(p) => { p.objects = []; }, /no objects/],
        [(p) => { p.objects[1].id = 'fan'; }, /used twice/],
        [(p) => { p.objects[0].name = { en: 'Fan' }; }, /name needs en and el/],
        [(p) => { p.objects[0].file = '../fan.svg'; }, /plain \.svg file name/],
        [(p) => { p.objects[0].width = 0; }, /width must be a positive number/],
        [(p) => { p.objects[0].motion = 'explode'; }, /motion must be one of/],
        [(p) => { p.objects[1].emit = [0.5, 2]; }, /emit must be two fractions/],
        [(p) => { p.objects[0].size = 0.9; }, /size must be a fraction/],
        [(p) => { p.objects[0].pivot = 'middle'; }, /pivot must be one of/],
        [(p) => { p.groups = [{ id: 'lab', name: { en: 'Lab', el: 'Εργαστήριο' } }]; }, /group must be one of the pack's groups/],
        [(p) => { p.objects[0].group = 'lab'; }, /group given, but the pack has no groups/],
        [(p) => { p.groups = [{ id: 'Lab!', name: { en: 'Lab' } }]; }, /group 1: id must be/],
        [(p) => { p.groups = [{ id: 'lab', name: { en: 'Lab' } }]; }, /group 1: name needs en and el/],
        [(p) => { p.groups = [{ id: 'lab', name: { en: 'A', el: 'Α' } }, { id: 'lab', name: { en: 'B', el: 'Β' } }]; }, /used twice/],
        [(p) => { p.groups = []; }, /groups must be a list/],
    ];
    for (const [spoil, re] of cases) {
        const bad = clone(GOOD);
        spoil(bad);
        const problems = plain(OP.validatePool(bad));
        assert.ok(problems.some((p) => re.test(p)), `${re} not reported; got ${JSON.stringify(problems)}`);
    }
    assert.deepEqual(plain(OP.validatePool(null)), ['the manifest is not an object']);
    // Groups are optional; when a pack has them, every object names one.
    const grouped = clone(GOOD);
    grouped.groups = [{ id: 'fans', name: { en: 'Fans', el: 'Ανεμιστήρες' } }, { id: 'taps', name: { en: 'Taps', el: 'Βρύσες' } }];
    grouped.objects[0].group = 'fans';
    grouped.objects[1].group = 'taps';
    assert.deepEqual(plain(OP.validatePool(grouped)), []);
});

test('objectPath puts a file beside its manifest and refuses anything else', () => {
    assert.equal(OP.objectPath('assets/object-pool/demo-pack/pack.json?v=3', 'fan.svg'), 'assets/object-pool/demo-pack/fan.svg');
    for (const bad of ['../fan.svg', 'sub/fan.svg', '/fan.svg', 'fan.png', 'Fan.svg', 'fan..svg', 'fan.svg"x', '']) {
        assert.throws(() => OP.objectPath('assets/object-pool/demo-pack/pack.json', bad), /not a plain \.svg file name/, bad);
    }
});

test('parseSvg reads the viewBox and the inside, and refuses what is not an SVG', () => {
    const p = OP.parseSvg(FAN_SVG);
    assert.deepEqual(plain(p.viewBox), [0, 0, 100, 120]);
    assert.ok(p.inner.includes('class="mv-part"') && !p.inner.includes('<svg'));
    assert.throws(() => OP.parseSvg('<div></div>'), /not an SVG/);
    assert.throws(() => OP.parseSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), /viewBox/);
});

test('prefixIds prefixes every id and every reference to one, and nothing else', () => {
    const out = OP.prefixIds('<g id="a" data-id="keep"><rect fill="url(#a)"/><use href="#a"/><use xlink:href="#a"/></g>', 'o1-');
    assert.equal(out, '<g id="o1-a" data-id="keep"><rect fill="url(#o1-a)"/><use href="#o1-a"/><use xlink:href="#o1-a"/></g>');
});

test('composeScene joins a library scene and objects into one well-formed SVG with unique ids', () => {
    const d = defs();
    const svg = OP.composeScene({
        width: 1200, height: 800,
        base: { svg: SCENE_SVG, src: 'assets/scene-library/demo/lab.svg' },
        objects: [
            { def: d.fan, svg: FAN_SVG, x: 25, y: 50, w: 10, motion: 'spin' },
            { def: d.tap, svg: TAP_SVG, x: 75, y: 50, w: 10, motion: 'drip' },
            { def: d.fan, svg: FAN_SVG, x: 50, y: 20, w: 10, motion: 'none' },
        ],
    });
    assert.ok(wellFormed(svg), 'the joined SVG is not well formed');
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink" viewBox="0 0 1200 800" width="1200" height="800">/);
    assert.match(svg, /<style>[^<]*@keyframes mv-spin[^<]*@keyframes mv-drip[^<]*<\/style>/);
    // The still pose: reduced motion and print stop every motion.
    assert.match(svg, /@media \(prefers-reduced-motion:reduce\),print\{\.mv-o,\.mv-o \*\{animation:none!important\}/);
    assert.ok(svg.includes('<svg class="mv-base" data-src="assets/scene-library/demo/lab.svg"'));
    // Every id is unique, so the copies of one gradient never clash.
    const all = ids(svg);
    assert.equal(new Set(all).size, all.length, `duplicate ids: ${all}`);
    assert.deepEqual(all.sort(), ['b-g', 'o1-g', 'o2-g', 'o3-g']);
    assert.ok(svg.includes('fill="url(#o2-g)"') && svg.includes('href="#o2-g"'));
    // Motions: spin turns the object's own moving part; drip adds two drops at
    // the emit point; none adds neither.
    assert.equal((svg.match(/class="mv-m-spin"/g) || []).length, 1);
    assert.equal((svg.match(/class="mv-drop mv-d1"/g) || []).length, 1);
    assert.equal((svg.match(/class="mv-drop mv-d2"/g) || []).length, 1);
    assert.ok(svg.includes('translate(90 80)'), 'the drops start at the tap\'s emit point');
    // An object without a moving part moves as a whole.
    assert.match(svg, /data-obj="demo-pack\/tap"[^>]*><g><g class="mv-part"><defs>/);
    // Placement: the centre and width in percent, the height from the shape.
    assert.ok(svg.includes('<svg class="mv-o" data-obj="demo-pack/fan" x="240" y="328" width="120" height="144" viewBox="0 0 100 120" overflow="visible">'));
    // Comments and whitespace between tags are gone.
    assert.ok(!svg.includes('<!--') && !/>\s+</.test(svg));
});

test('the seven motions: each moves the right thing, about the right point', () => {
    assert.deepEqual(plain(OP.MOTIONS), ['none', 'blink', 'pulse', 'spin', 'sway', 'drip', 'steam', 'bubbles']);
    const d = defs();
    const plant = { ...d.fan, key: 'demo-pack/plant', pivot: 'bottom' };
    const hook = { ...d.fan, key: 'demo-pack/hook', pivot: 'top' };
    const place = (def, svg, motion) => ({ def, svg, x: 50, y: 50, w: 10, motion });
    const svg = OP.composeScene({ width: 1200, height: 800, base: { href: PHOTO }, objects: [
        place(d.fan, FAN_SVG, 'pulse'),
        place(plant, FAN_SVG, 'sway'),
        place(hook, FAN_SVG, 'pulse'),
        place(plant, FAN_SVG, 'spin'),
        place(d.fan, FAN_SVG, 'steam'),
        place(d.tap, TAP_SVG, 'bubbles'),
    ] });
    assert.ok(wellFormed(svg));
    const groups = [...svg.matchAll(/overflow="visible"><g( class="([^"]*)")?>/g)].map((m) => m[2] || '');
    // Pulse and sway take the object's own pivot; spin always turns about the
    // centre; the particle motions leave the part alone.
    assert.deepEqual(groups, ['mv-m-pulse', 'mv-m-sway mv-p-bottom', 'mv-m-pulse mv-p-top', 'mv-m-spin', '', '']);
    // Steam starts at the top centre and bubbles near the bottom unless the
    // object says otherwise; the tap names its own emit point.
    assert.equal((svg.match(/class="mv-puff mv-s[123]"/g) || []).length, 3);
    assert.ok(svg.includes('translate(50 0) scale(1)'), 'steam starts at the fan\'s top centre');
    assert.equal((svg.match(/class="mv-bub mv-b[1234]"/g) || []).length, 4);
    assert.ok(svg.includes('translate(90 80) scale(0.83)'), 'bubbles start at the tap\'s emit point');
    // Every motion has its keyframes, every pivot its rule, every particle a still pose.
    for (const k of ['mv-blink', 'mv-pulse', 'mv-spin', 'mv-sway', 'mv-drip', 'mv-steam', 'mv-bubble']) {
        assert.ok(svg.includes(`@keyframes ${k}{`), k);
    }
    for (const p of OP.PIVOTS) assert.ok(svg.includes(`.mv-p-${p} .mv-part{transform-origin:`), p);
    const still = svg.slice(svg.indexOf('@media (prefers-reduced-motion:reduce),print{'));
    for (const c of ['mv-d1', 'mv-d2', 'mv-s1', 'mv-s2', 'mv-s3', 'mv-b1', 'mv-b2', 'mv-b3', 'mv-b4']) {
        assert.ok(new RegExp(`\\.${c}\\{transform:`).test(still), `${c} has no still pose`);
    }
});

test('composeScene embeds a photo only as a data URL, and caps the objects', () => {
    const d = defs();
    const many = Array.from({ length: 20 }, (_, i) => ({ def: d.tap, svg: TAP_SVG, x: i * 5, y: 50, w: 5, motion: 'none' }));
    const svg = OP.composeScene({ width: 1280, height: 800, base: { href: PHOTO }, objects: many });
    assert.ok(wellFormed(svg));
    assert.ok(svg.includes(`<image class="mv-base" x="0" y="0" width="1280" height="800" preserveAspectRatio="none" xlink:href="${PHOTO}"/>`));
    assert.equal((svg.match(/class="mv-o"/g) || []).length, OP.MAX_OBJECTS);
    for (const href of ['https://example.org/a.jpg', 'javascript:alert(1)', 'data:image/svg+xml,<svg/>', 'data:image/jpeg;base64,abc"x']) {
        assert.throws(() => OP.composeScene({ width: 10, height: 10, base: { href }, objects: [] }), /embedded JPEG, PNG or WebP/, href);
    }
    assert.throws(() => OP.composeScene({ width: 10, height: 10, base: {}, objects: [] }), /needs a background/);
    assert.throws(() => OP.composeScene({ width: 0, height: 10, base: { href: PHOTO }, objects: [] }), /width and a height/);
});

test('composeScene holds positions and sizes in range', () => {
    const d = defs();
    const svg = OP.composeScene({ width: 1000, height: 1000, base: { href: PHOTO },
        objects: [{ def: d.tap, svg: TAP_SVG, x: 150, y: -20, w: 500, motion: 'blink' }] });
    // w is held to MAX_W percent, the centre to the picture.
    const w = OP.MAX_W / 100 * 1000;
    assert.ok(svg.includes(`x="${1000 - w / 2}" y="${0 - w / 2}" width="${w}" height="${w}"`), svg.slice(0, 600));
    assert.ok(svg.includes('class="mv-m-blink"'));
});

test('composePreview shows one object with room around it for its motion', () => {
    const svg = OP.composePreview(defs().tap, TAP_SVG, 'drip');
    assert.ok(wellFormed(svg));
    const pad = OP.PREVIEW_PAD * 100;
    assert.ok(svg.includes(`viewBox="${-pad} ${-pad} ${100 + 2 * pad} ${100 + 2 * pad}"`));
    assert.ok(svg.includes('<g class="mv-o">') && svg.includes('mv-drop mv-d1'));
});

test('toDataUrl is safe in a URL and in src="", round-trips, and keeps a photo at its size', () => {
    const d = defs();
    const svg = OP.composeScene({ width: 1280, height: 800, base: { href: PHOTO },
        objects: [{ def: d.fan, svg: FAN_SVG.replace('a fan', 'ένας ανεμιστήρας 🌀'), x: 50, y: 50, w: 10, motion: 'spin' }] });
    const url = OP.toDataUrl(svg);
    assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
    assert.ok(!/["'<>&#\s\\{}|^`]/.test(url), 'a character that breaks src="" or a URL is left raw');
    assert.equal(OP.fromDataUrl(url), svg);
    // The photo's base64 passes through unchanged, so it is not inflated.
    assert.ok(url.includes(PHOTO.slice(PHOTO.indexOf(',') + 1)));
    assert.ok(url.length < svg.length * 1.25, `${url.length} vs ${svg.length}`);
    // Non-ASCII text (none ships, but the encoder must not break on it).
    const withText = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><!-- é 🌀 --></svg>';
    assert.equal(OP.fromDataUrl(OP.toDataUrl(withText)), withText);
    // A base64 SVG data URL reads back too; anything else reads as nothing.
    assert.equal(OP.fromDataUrl('data:image/svg+xml;base64,' + Buffer.from('<svg/>').toString('base64')), '<svg/>');
    assert.equal(OP.fromDataUrl('data:image/jpeg;base64,AAAA'), '');
    assert.equal(OP.fromDataUrl(''), '');
});

test('a reopened picture gives back its background', () => {
    const lib = OP.composeScene({ width: 1200, height: 800, base: { svg: SCENE_SVG, src: 'assets/scene-library/demo/lab.svg' }, objects: [] });
    assert.equal(OP.baseSrc(lib), 'assets/scene-library/demo/lab.svg');
    assert.equal(OP.baseHref(lib), '');
    const photo = OP.composeScene({ width: 1280, height: 800, base: { href: PHOTO }, objects: [] });
    assert.equal(OP.baseHref(OP.fromDataUrl(OP.toDataUrl(photo))), PHOTO);
    assert.equal(OP.baseSrc(photo), '');
    assert.equal(OP.baseHref('<svg><image href="https://x/y.jpg"/></svg>'), '');
});

test('tidyPlaced keeps only well-formed placed objects, held in range', () => {
    const out = plain(OP.tidyPlaced([
        { pack: 'demo-pack', id: 'fan', x: 12.34, y: 150, w: 1, motion: 'spin' },
        { pack: 'demo-pack', id: 'tap', x: 'a', motion: 'explode' },
        { pack: '../x', id: 'fan', x: 1, y: 1, w: 10 },
        { pack: 'demo-pack' },
        null, 'fan',
    ]));
    assert.deepEqual(out, [
        { pack: 'demo-pack', id: 'fan', x: 12.3, y: 100, w: OP.MIN_W, motion: 'spin' },
        { pack: 'demo-pack', id: 'tap', x: 50, y: 50, w: 15, motion: 'none' },
    ]);
    assert.deepEqual(plain(OP.tidyPlaced(undefined)), []);
    const many = Array.from({ length: 30 }, () => ({ pack: 'demo-pack', id: 'fan' }));
    assert.equal(OP.tidyPlaced(many).length, OP.MAX_OBJECTS);
});

test('the pool search finds an object by its English or Greek name, whatever the case and accents', () => {
    const fan = { name: { en: 'Desk fan', el: 'Επιτραπέζιος ανεμιστήρας' } };
    const tap = { name: { en: 'Water tap', el: 'Βρύση' } };
    const find = (q) => [fan, tap].filter((d) => OP.matchesQuery(d, q)).map((d) => d.name.en);
    // Nothing typed (or only spaces) keeps every object.
    assert.deepEqual(find(''), ['Desk fan', 'Water tap']);
    assert.deepEqual(find('   '), ['Desk fan', 'Water tap']);
    assert.deepEqual(find(undefined), ['Desk fan', 'Water tap']);
    // English, any case, part of a word.
    assert.deepEqual(find('FAN'), ['Desk fan']);
    assert.deepEqual(find('ta'), ['Water tap']);
    // Greek with or without accents, in capitals, with a final sigma typed.
    assert.deepEqual(find('βρύση'), ['Water tap']);
    assert.deepEqual(find('βρυση'), ['Water tap']);
    assert.deepEqual(find('ΒΡΥΣΗ'), ['Water tap']);
    assert.deepEqual(find('επιτραπεζιος'), ['Desk fan']);
    // Every word must match, in either language and in any order.
    assert.deepEqual(find('fan desk'), ['Desk fan']);
    assert.deepEqual(find('desk  ανεμιστηρ'), ['Desk fan']);
    assert.deepEqual(find('desk tap'), []);
    assert.deepEqual(find('turtle'), []);
    // A broken definition is never a match for a real query, and never throws.
    assert.equal(OP.matchesQuery(null, 'fan'), false);
    assert.equal(OP.matchesQuery({}, 'fan'), false);
    assert.equal(OP.foldText('  Ά  ϊ  ς '), 'α ι σ');
});

test('loadPools keeps the good packs and skips a broken one with a warning', async () => {
    const grouped = clone(GOOD);
    grouped.id = 'grouped-pack';
    grouped.groups = [{ id: 'all-of-it', name: { en: 'All of it', el: 'Όλα' } }];
    grouped.objects.forEach((o) => { o.group = 'all-of-it'; });
    const files = {
        'p/good/pack.json': GOOD,
        'p/grouped/pack.json': grouped,
        'p/bad/pack.json': { id: 'bad', objects: [] },
    };
    const fetchImpl = async (url) => {
        const body = files[url];
        return body ? { ok: true, status: 200, json: async () => clone(body) } : { ok: false, status: 404 };
    };
    const { OP: op, warnings } = load(fetchImpl);
    const pools = await op.loadPools(['p/good/pack.json', 'p/grouped/pack.json', 'p/bad/pack.json', 'p/missing/pack.json']);
    assert.equal(pools.length, 2);
    assert.equal(pools[0].id, 'demo-pack');
    assert.deepEqual(plain(pools[0].objects.map((o) => [o.key, o.path, o.motion, o.size, o.group])), [
        ['demo-pack/fan', 'p/good/fan.svg', 'spin', 0.15, null],
        ['demo-pack/tap', 'p/good/tap.svg', 'drip', 0.15, null],
    ]);
    assert.deepEqual(plain(pools[0].groups), []);
    assert.deepEqual(plain(pools[1].groups), [{ id: 'all-of-it', name: { en: 'All of it', el: 'Όλα' } }]);
    assert.deepEqual(plain(pools[1].objects.map((o) => o.group)), ['all-of-it', 'all-of-it']);
    assert.equal(warnings.length, 2);
});
