/**
 * After "End session" the hub and the live dashboard said "Session ended.
 * Final submissions recorded." An End before the clock runs out files no
 * report that a team has not sent: the student app captures an unsent report
 * only when the lock is the deadline (app.js _lockOutLiveSession,
 * `atDeadline`). On the emulators, a team that had filled every blank of its
 * station-2 report but not sent it had no submission after End, while both
 * teacher surfaces said the final submissions were recorded.
 *
 * The message now says what happened, in English and Greek, the same on both
 * surfaces. The dictionaries are loaded and read; the premise is checked in
 * app.js, so the wording is looked at again if End ever starts filing reports.
 *
 * Fails against the unmodified tree: cases 1, 2 and 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

/** Run an i18n file in a bare page and return the dictionary it publishes. */
function dictionary(rel, globalName) {
    const win = {};
    const ctx = {
        window: win,
        document: {
            addEventListener() {}, removeEventListener() {}, readyState: 'loading',
            documentElement: { lang: 'en', setAttribute() {}, getAttribute() { return null; } },
            querySelectorAll: () => [], querySelector: () => null, getElementById: () => null,
        },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        navigator: { language: 'en' },
        console, setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(read(rel), ctx);
    const api = win[globalName];
    assert.ok(api && api.map, `${rel} must publish window.${globalName}.map`);
    return api.map;
}

const HUB_MAP = dictionary('ar-app/js/hub-i18n.js', 'HubI18n');
const DASH_MAP = dictionary('ar-app/teacher-dashboard/dashboard-i18n.js', 'DashboardI18n');
const CLAIMS_ALL_RECORDED = /final submissions|recorded|καταγράφηκαν/i;

for (const [n, label, entry] of [
    [1, 'the hub', HUB_MAP['hub.mc.session.endedMsg']],
    [2, 'the live dashboard', DASH_MAP['dash.do.ended']],
]) {
    test(`${n}. ${label} does not say every report was recorded after End`, () => {
        assert.ok(entry && entry.en && entry.el, 'the message needs English and Greek');
        assert.doesNotMatch(entry.en, CLAIMS_ALL_RECORDED);
        assert.doesNotMatch(entry.el, CLAIMS_ALL_RECORDED);
        assert.match(entry.en, /unsent reports were not handed in/);
        assert.match(entry.el, /[Ͱ-Ͽ]/, 'the Greek must be Greek');
        assert.match(entry.el, /δεν παραδόθηκαν/);
    });
}

test('3. both surfaces say the same thing, and the English fallbacks match the dictionaries', () => {
    const hub = HUB_MAP['hub.mc.session.endedMsg'];
    const dash = DASH_MAP['dash.do.ended'];
    assert.equal(dash.en, hub.en);
    assert.equal(dash.el, hub.el);
    assert.ok(read('ar-app/hub.html').includes(`'${hub.en}'`), 'hub.html fallback');
    assert.ok(read('ar-app/teacher-dashboard/dashboard.js').includes(`'${dash.en}'`), 'dashboard.js fallback');
});

test('4. premise: a teacher End before the deadline still files no unsent report', () => {
    const app = read('ar-app/app.js');
    const at = app.indexOf('_lockOutLiveSession(lockedDoc) {');
    assert.notEqual(at, -1, '_lockOutLiveSession must still exist');
    const body = app.slice(at, at + 6000);
    assert.match(body, /const atDeadline = /);
    assert.match(body, /if \(atDeadline && /,
        'the capture runs only at the deadline; if End starts filing reports, change the message again');
});
