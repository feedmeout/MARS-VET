/**
 * The lesson clock is on the screen after a return from the AR view.
 *
 * The app opens the saved scene and starts the class clock before
 * DOMContentLoaded, and the clock's element was made only at that event: it
 * came after the app had put the clock in its place, and stayed hidden. The
 * student went on without a clock until the next change of screen.
 *
 * Fails against the unmodified tree: 1 of 1. Passes with the fix: 1 of 1.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { appSource, loadMethod, repoSource } from './source.mjs';

const noop = () => {};

test('the class clock that starts before DOMContentLoaded is shown on the station page', async () => {
    const els = new Map();
    const element = (id) => ({ id, style: { display: 'none' }, classList: { add: noop, remove: noop, toggle: noop }, parentElement: null,
        setAttribute: noop, querySelector: () => null, appendChild(c) { c.parentElement = this; } });
    const slot = element('slot');
    const body = Object.assign(element('body'), { insertAdjacentHTML(where, html) {
        for (const [, id] of html.matchAll(/id="([^"]+)"/g)) els.set(id, Object.assign(element(id), { parentElement: body }));
    } });
    const ready = [];
    const document = { body, hidden: false, documentElement: { getAttribute: () => 'en' },
        addEventListener: (type, f) => { if (type === 'DOMContentLoaded') ready.push(f); },
        getElementById: (id) => els.get(id) || null, querySelector: () => null, querySelectorAll: () => [] };
    const localStorage = { getItem: () => null, setItem: noop, removeItem: noop };
    const window = { localStorage, addEventListener: noop };
    vm.runInContext(repoSource('ar-app/js/session-timer.js'), vm.createContext({ window, document, localStorage,
        console: { log: noop, warn: noop, error: noop }, setInterval: () => 1, clearInterval: noop, setTimeout: noop }));

    // The app opens the saved scene: the class clock starts and the station
    // page takes it in.
    await new Promise((resolve) => {
        const app = new Proxy({
            _isPaperStudent: () => false,
            _resolveConditionAuthoritative: async () => {},
            maybeResumeARScene() {
                window.SessionTimer.startShared(Date.now() - 60000, 45 * 60000);
                loadMethod(appSource(), '_relocateChromeIntoScreen', { window, document })
                    .call({}, { querySelector: (q) => (q === '.session-timer-slot' ? slot : null), lastElementChild: null });
                resolve();
            }
        }, { get: (o, k) => (k in o ? o[k] : noop) });
        loadMethod(appSource(), 'init', { window, localStorage, document, console: { log: noop, warn: noop, error: noop },
            MV_BOOT_STALE_LOCAL_TIMER: false, updateLanguageToggleUI: noop, setTimeout: noop, setInterval: noop }).call(app);
    });
    ready.forEach((f) => f());

    const clock = els.get('session-timer-container');
    assert.equal(clock.parentElement, slot);
    assert.equal(clock.style.display, 'flex');
});
