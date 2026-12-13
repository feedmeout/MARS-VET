/**
 * The DEMO bar takes its own room and does not cover the page.
 *
 * A label fixed in a bottom corner at z-index 2147483647 (the maximum) would sit
 * above everything on every page in demo mode. Letting taps through
 * (pointer-events:none) does not let anyone see what is underneath (option C of a
 * decision, Submit, the Undo strip, tabs, the text-size buttons), its "exit" would
 * be about 20 x 15 px in 11 px type, and axe fails its colours (92% opacity; the
 * link's #FFE3C8 reads 3.6:1).
 *
 * So: one slim bar, the first thing in the page (after a skip link), in the page's
 * flow, so it pushes the page down instead of covering it. It is fixed only on a
 * page whose body lays out in a row (the sign-in pages centre a card), and the body
 * is then padded by its height. White 13 px text on #8A4006; "Restart the demo" and
 * "Exit" are 44 px tall on a touch screen. The exit clears the demo's state.
 *
 * The layout half of the header tests at the end is measured in
 * e2e/narrow-viewport-layout.spec.mjs: a CSS rule can be present and still not do
 * what it claims, so those assertions are made against real boxes.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const DEMO = read('ar-app/js/demo-mode.js');
const INDEX = read('ar-app/index.html');
const CSS = read('ar-app/app-styles.css');

/** The ribbon builder's source. */
function ribbon() {
    const at = DEMO.indexOf('function ribbon() {');
    assert.notEqual(at, -1, 'the ribbon builder was renamed');
    return DEMO.slice(at, DEMO.indexOf('\n    }', at));
}

/** The bar's own stylesheet, its string pieces joined. */
function barCss() {
    const src = ribbon();
    const at = src.indexOf("el.innerHTML = '<style>'");
    assert.notEqual(at, -1, 'the bar carries its own <style>');
    const end = src.indexOf("+ '</style>'", at);
    assert.notEqual(end, -1);
    return [...src.slice(at + "el.innerHTML = '<style>'".length, end).matchAll(/'([^']*)'/g)].map((m) => m[1]).join('');
}

const rgb = (hex) => { const h = hex.replace('#', ''); const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h; return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)); };
const lum = ([r, g, b]) => { const c = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b); };
const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('the bar is the first thing in the page and in its flow, not over it', () => {
    const src = ribbon();
    assert.match(barCss(), /#marsvet-demo-ribbon\{position:relative;/, 'in the flow, not position:fixed');
    assert.doesNotMatch(src, /2147483647/, 'no longer above everything');
    assert.doesNotMatch(src, /pointer-events:none/, 'nothing to pass taps through to: it covers nothing');
    assert.match(src, /body\.insertBefore\(el, skip \? first\.nextSibling : body\.firstChild\);/, 'first in the page, after a skip link');
    assert.doesNotMatch(src, /body\.appendChild\(el\)/);
});

test('only a body that lays out in a row gets the bar fixed, and padded by its height', () => {
    const src = ribbon();
    assert.match(src, /\/flex\/\.test\(cs\.display\) && !\/column\/\.test\(cs\.flexDirection\)\) \|\| \/grid\/\.test\(cs\.display\)/);
    assert.match(src, /el\.classList\.add\('mv-demo-bar--fixed'\);\s*body\.style\.paddingTop = 'calc\(' \+ \(cs\.paddingTop \|\| '0px'\) \+ ' \+ var\(--mv-demo-bar-h, 0px\)\)';/);
    assert.match(src, /setProperty\('--mv-demo-bar-h', el\.offsetHeight \+ 'px'\)/, 'its height published for pages with a fixed header');
});

test('its text is 12 px or more and reads 4.5:1 or more', () => {
    const css = barCss();
    const font = /#marsvet-demo-ribbon\{[^}]*font:\d{3} (\d+)px\//.exec(css);
    assert.ok(font && Number(font[1]) >= 12, 'bar text ' + (font && font[1]) + ' px');
    const bg = /#marsvet-demo-ribbon\{[^}]*background:(#[0-9A-Fa-f]{6});/.exec(css)[1];
    const fg = /#marsvet-demo-ribbon\{[^}]*;color:(#[0-9A-Fa-f]{3,6});/.exec(css)[1];
    const link = /#marsvet-demo-ribbon a\{[^}]*;color:(#[0-9A-Fa-f]{3,6});/.exec(css)[1];
    assert.ok(ratio(fg, bg) >= 4.5, `text ${ratio(fg, bg).toFixed(2)}:1`);
    assert.ok(ratio(link, bg) >= 4.5, `links ${ratio(link, bg).toFixed(2)}:1`);
    assert.doesNotMatch(css, /opacity/, 'no see-through bar');
});

test('"Restart the demo" and "Exit" are 44 px tall on a touch screen', () => {
    assert.match(barCss(), /@media \(pointer:coarse\)\{#marsvet-demo-ribbon\{min-height:44px\}#marsvet-demo-ribbon a\{min-height:44px;line-height:44px;min-width:44px\}\}/);
    assert.match(ribbon(), /<a href="#" id="marsvet-demo-exit">Exit<\/a>/);
});

test('the exit handler is still bound and still clears demo state', () => {
    // The bar must not break the one interaction it has for every visitor.
    const src = ribbon();
    assert.match(src, /getElementById\('marsvet-demo-exit'\)/);
    assert.match(src, /addEventListener\('click'/);
    assert.match(src, /removeItem\('marsvet-demo-mode'\)/);
});

// ---------------------------------------------------------------------------
// The markup and rule the measured test depends on.
// ---------------------------------------------------------------------------

test('the writing header is marked as mounting the toggle', () => {
    const at = INDEX.indexOf('<div id="writing-screen" class="screen">');
    assert.notEqual(at, -1);
    const head = INDEX.slice(at, at + 1400);
    assert.match(head, /<div class="header header--has-lang" role="banner">/);
    assert.match(head, /lang-toggle-slot/, 'the marker must describe a header that really mounts it');
});

test('only headers that mount the toggle drop the reservation', () => {
    // .header keeps padding-right:64px for the screens where the toggle
    // floats fixed at the viewport corner; removing it globally would put the
    // floating toggle back on top of those headers' own content.
    assert.match(CSS, /\.header \{[^}]*padding-right: 64px/s,
        'the base reservation must remain for floating-toggle screens');
    const at = CSS.indexOf('.header.header--has-lang {');
    assert.notEqual(at, -1, 'the modifier rule is missing');
    const rule = CSS.slice(at, CSS.indexOf('}', at));
    assert.match(rule, /padding-right: 0;/);
    assert.match(rule, /flex-wrap: wrap;/, 'a header that wraps beats one that clips');
});

test('the modifier out-specifies the base rule', () => {
    // .header.header--has-lang (0,2,0) vs .header (0,1,0). If the modifier
    // were ever written as a bare class it would lose and the clip returns.
    assert.ok(!/^\.header--has-lang \{/m.test(CSS),
        'the modifier must be qualified with .header to win');
});

test('the two .header banners that mount the toggle carry the marker', () => {
    // The audit found one screen that mounts the toggle inline (writing). The
    // scenario list mounts it too (fixed at the corner, it would stand over the
    // list's first Play). A third needs the marker as well, and
    // the test failing is how we learn.
    const marked = (INDEX.match(/class="header header--has-lang"/g) || []).length;
    assert.equal(marked, 2, 'expected the writing and the scenario-list headers');
    for (const id of ['writing-screen', 'scenario-screen']) {
        const at = INDEX.indexOf(`<div id="${id}" class="screen">`);
        assert.notEqual(at, -1, id);
        const open = `<div id="${id}" class="screen">`;
        const screen = INDEX.slice(at, INDEX.indexOf('class="screen">', at + open.length));
        const head = screen.slice(screen.indexOf('header header--has-lang'));
        assert.match(screen, /header header--has-lang/, id + ' is marked');
        assert.ok(head.indexOf('lang-toggle-slot') !== -1 && head.indexOf('lang-toggle-slot') < head.indexOf('role="banner"') + 3000,
            id + ': a marked header must actually contain a slot');
    }
});
