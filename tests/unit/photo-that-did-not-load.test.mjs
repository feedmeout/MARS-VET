// A station's picture that does not load on a bad line: the page said "Photo not added", as if the teacher had put none,
// and never asked for it again. Now it says that the photo did not load and asks again by itself.
// Fails against the unmodified tree: 5 of 6 (the station with no photo is as it was).
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { repoSource } from './source.mjs';

const VIEWER = repoSource('ar-app/js/pages/scene-viewer/controller.js');
const FROM = VIEWER.indexOf('// ── Placeholder on image error ──'), TO = VIEWER.indexOf('// ── The findings count ──');
assert.ok(FROM > 0 && TO > FROM, 'the part of the page that draws the empty picture has moved');

/** The page's own part for a picture that fails, over a picture, a clue and a clock of the test. */
function page(locations) {
    const listeners = {}, timers = [], asked = [], clue = { className: 'scene-hotspot observed' };
    const element = () => ({ className: '', style: {}, children: [], textContent: '',
        appendChild(c) { this.children.push(c); c.remove = () => { this.children = this.children.filter((x) => x !== c); }; } });
    const wrapperEl = Object.assign(element(), { children: [clue],
        querySelector(q) { return this.children.find((c) => '.' + c.className === q) || null; } });
    let src = locations[0].sceneImage || '';
    const on = (type, fn) => (listeners[type] = listeners[type] || []).push(fn);
    const imgEl = { style: {}, addEventListener: on, getAttribute: () => src, get src() { return src; }, set src(v) { src = v; asked.push(v); } };
    const window = { addEventListener: on };
    const at = new Function('window', 'document', 'imgEl', 'wrapperEl', 'locations', 't', 'setTimeout', 'clearTimeout',
        `var currentLocation = 0, currentLang = 'en';\n${VIEWER.slice(FROM, TO)}\nreturn function (i) { currentLocation = i; };`)(
        window, { createElement: element }, imgEl, wrapperEl, locations, (k) => k,
        (fn, ms) => timers.push({ fn, ms }), (id) => { if (timers[id - 1]) timers[id - 1].fn = () => {}; });
    return {
        at, timers, asked, listeners, imgEl, clue, wrapperEl,
        fail: () => window.showPlaceholder(), fire: (type) => (listeners[type] || []).forEach((fn) => fn()),
        words: () => { const ph = wrapperEl.querySelector('.placeholder'); return ph && ph.children.at(-1).textContent; }
    };
}
const photo = { name: 'Cooler', sceneImage: 'https://example.org/a.jpg' };

test('a photo that did not load is not called a photo the teacher did not add', () => {
    const p = page([photo]);
    p.fail();
    assert.equal(p.words(), 'photoNotLoaded');
    for (const key of ['photoNotAdded', 'photoNotLoaded']) assert.equal(VIEWER.split(key + ": '").length - 1, 2, key + ' is not in both languages');
});

test('a station with no photo keeps its words, and nothing is asked for', () => {
    const p = page([{ name: 'Cooler' }]);
    p.fail(); p.fire('online');
    assert.deepEqual([p.words(), p.timers.length, p.asked.length], ['photoNotAdded', 0, 0]);
});

test('it asks again after a few seconds, and the photo takes its place with the clues as they were', () => {
    const p = page([photo]);
    p.fail();
    assert.equal(p.timers.length, 1);
    assert.ok(p.timers[0].ms >= 2000 && p.timers[0].ms <= 10000);
    p.timers[0].fn();
    assert.deepEqual(p.asked, [photo.sceneImage]);
    p.fire('load');
    assert.deepEqual([p.words(), p.imgEl.style.display], [null, 'block']);
    assert.deepEqual(p.wrapperEl.children, [p.clue]);
    p.fire('online');
    assert.equal(p.asked.length, 1, 'a photo that is there is asked for again');
});

test('it asks when the connection returns, a few times at most, with one listener', () => {
    const p = page([photo]);
    p.fail();
    p.timers[0].fn(); p.fail();
    for (let i = 0; i < 10; i++) { p.fire('online'); p.fail(); }
    assert.deepEqual([p.asked.length, p.timers.length], [4, 1]);
    assert.deepEqual([p.listeners.online.length, p.listeners.load.length], [1, 1]);
});

test('a late photo of the station just left does not show at a station without one', () => {
    const p = page([photo, { name: 'Unit' }]);
    p.fail(); p.timers[0].fn();
    p.at(1); p.fail();
    p.fire('load');
    assert.deepEqual([p.words(), p.imgEl.style.display], ['photoNotAdded', 'none']);
    p.fire('online');
    assert.equal(p.asked.length, 1);
});

test('the drawing that the AR overlay put in the place of the photo is the one asked for again', () => {
    const p = page([photo]), drawing = '/assets/illustrations/a_target.svg';
    p.imgEl.src = drawing;
    p.fail(); p.timers[0].fn();
    assert.deepEqual(p.asked, [drawing, drawing]);
    p.fire('load');
    assert.deepEqual([p.words(), p.imgEl.style.display], [null, 'block']);
});
