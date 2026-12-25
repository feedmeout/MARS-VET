/**
 * Next and Previous take the focus to the station they open.
 *
 * The two buttons stand at the foot of the station page and the next station
 * opens at its top, on the same screen. showScreen moves the focus to a new
 * screen's heading but leaves it on a control of the screen already up, so a
 * student on the keyboard saw the top of the new station while their next Tab
 * went on from its foot, past everything in it, and a screen reader said
 * nothing.
 *
 *  1. Next and Previous leave the focus on the station's title.
 *  2. Unchanged: a redraw of the same screen takes the focus off nothing.
 *
 * Fails against the unmodified tree: 1 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const noop = () => {};

/** The station page of station `at` of three, with the focus on `button`. */
function stationPage(at) {
    const document = { body: { id: 'body', blur: noop } };
    const el = (id) => ({
        id, attrs: {},
        hasAttribute(k) { return k in this.attrs; }, setAttribute(k, v) { this.attrs[k] = v; },
        focus() { document.activeElement = this; },
        blur() { if (document.activeElement === this) document.activeElement = document.body; },
    });
    const title = el('location-name'), button = el('next-location-btn');
    const screen = {
        ...el('ar-screen'),
        classList: { active: true, add() { this.active = true; }, remove() { this.active = false; }, contains() { return this.active; } },
        contains: (n) => n === title || n === button,
        querySelector: () => title,
    };
    document.activeElement = button;
    document.getElementById = (id) => (id === 'ar-screen' ? screen : null);
    document.querySelectorAll = (sel) => (sel === '.screen' ? [screen] : []);
    const scope = { document, window: { scrollTo: noop }, requestAnimationFrame: (f) => f() };
    const app = {
        currentLocationIndex: at, currentScenario: { locations: [{}, {}, {}] },
        _isPaperStudent: () => false, _flushDraftAutosave: noop, _flushDraftPublish: noop, _refreshLocationNav: noop,
        _relocateChromeIntoScreen: noop, renderCurrentLocation: noop,
        showScreen: loadMethod(APP, 'showScreen', scope), navigateLocation: loadMethod(APP, 'navigateLocation', scope),
    };
    return { app, focus: () => document.activeElement.id };
}

test('1. Next and Previous leave the focus on the title of the station they open', () => {
    for (const direction of [1, -1]) {
        const p = stationPage(1);
        p.app.navigateLocation(direction);
        assert.equal(p.app.currentLocationIndex, 1 + direction);
        assert.equal(p.focus(), 'location-name');
    }
});

test('2. a redraw of the same screen, or no station to go to, leaves the focus where it is', () => {
    const redraw = stationPage(1);
    redraw.app.showScreen('ar-screen');
    assert.equal(redraw.focus(), 'next-location-btn');
    const last = stationPage(2);
    last.app.navigateLocation(1);
    assert.equal(last.app.currentLocationIndex, 2);
    assert.equal(last.focus(), 'next-location-btn');
});
