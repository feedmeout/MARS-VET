/**
 * A reload opens the station the student is at, after the AR view too.
 *
 * The AR view hands back index.html?resume=ar&scenario=…&location=0&writing=1,
 * the address stays in the bar, and a reload trusts it before the saved
 * pointer. A Recorder who sent the first report, went on to station 2 and
 * reloaded (or whose phone dropped the page) stood on the form of station 1
 * again, "Report 1 of 2". The address now moves on with the student.
 *
 * Fails against the unmodified tree: 2 of 3. The third holds the address the
 * AR view gives, with its report form, while the student is still there.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const REPORT = '?resume=ar&scenario=one&location=0&lang=el&role=recorder&writing=1';

/** The address bar; at() is a station on screen, reload() what the next page is asked to open. */
function phone(search) {
    const store = new Map();
    const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const window = { location: { pathname: '/index.html', search } };
    window.history = { replaceState: (state, title, url) => { window.location.search = url.slice(url.indexOf('?')); } };
    const load = (name) => loadMethod(APP, name, { window, localStorage });
    const app = { currentRole: 'recorder', _persistActiveScenario: load('_persistActiveScenario') };
    try { app._addressFollowsStation = load('_addressFollowsStation'); } catch (e) { /* not in the unmodified tree */ }
    return {
        window,
        at(id, index) { app.currentScenario = { id }; app.currentLocationIndex = index; app._persistActiveScenario(); },
        reload() {
            const page = {};
            load('checkURLParams').call(page);
            const p = page.pendingScenario;
            return p && [p.scenarioId, p.locationIndex, p.resume, p.writing];
        },
    };
}

test('a reload at station 2 opens station 2, not the first report again', () => {
    const p = phone(REPORT);
    p.at('one', 0);
    p.at('one', 1);
    assert.deepEqual(p.reload(), ['one', 1, 'ar', false]);
    assert.match(p.window.location.search, /lang=el&role=recorder/, 'the rest of the address stays');
    p.at('one', 0);
    assert.deepEqual(p.reload(), ['one', 0, 'ar', false]);
});

test('a reload in another story opens that story', () => {
    const p = phone(REPORT);
    p.at('two', 0);
    assert.deepEqual(p.reload(), ['two', 0, 'ar', false]);
});

test('at the station the AR view came back to, and without its address, nothing changes', () => {
    const p = phone(REPORT);
    p.at('one', 0);
    assert.equal(p.window.location.search, REPORT);
    assert.deepEqual(p.reload(), ['one', 0, 'ar', true]);
    const link = phone('?scenario=one&location=0');
    link.at('one', 1);
    assert.equal(link.window.location.search, '?scenario=one&location=0');
    const bare = phone('');
    bare.at('one', 1);
    assert.equal(bare.window.location.search, '');
});
