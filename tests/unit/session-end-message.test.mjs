/**
 * After "End session" the hub and the live dashboard said "Session ended.
 * Final submissions recorded." while End filed no report a team had not
 * sent. End now hands in each team's unsent report as it stands, the way the
 * deadline does (app.js _lockOutLiveSession, `endedByTeacher`), so the
 * message says that sent reports are saved and unsent ones are handed in as
 * they stand, in English and Greek, the same on both surfaces. The
 * dictionaries are loaded and read; the premise is checked in app.js, so the
 * wording is looked at again if End ever stops handing reports in.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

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
const CLAIMS_ALL_RECORDED = /final submissions|recorded|καταγράφηκ/i;

for (const [n, label, entry] of [
    [1, 'the hub', HUB_MAP['hub.mc.session.endedMsg']],
    [2, 'the live dashboard', DASH_MAP['dash.do.ended']],
]) {
    test(`${n}. ${label} says sent reports are saved and unsent ones are handed in`, () => {
        assert.ok(entry && entry.en && entry.el, 'the message needs English and Greek');
        assert.doesNotMatch(entry.en, CLAIMS_ALL_RECORDED);
        assert.doesNotMatch(entry.el, CLAIMS_ALL_RECORDED);
        assert.match(entry.en, /unsent ones are handed in as they stand/);
        assert.match(entry.el, /[Ͱ-Ͽ]/, 'the Greek must be Greek');
        assert.match(entry.el, /παραδόθηκαν όπως ήταν/);
    });
}

test('3. both surfaces say the same thing, and the English fallbacks match the dictionaries', () => {
    const hub = HUB_MAP['hub.mc.session.endedMsg'];
    const dash = DASH_MAP['dash.do.ended'];
    assert.equal(dash.en, hub.en);
    assert.equal(dash.el, hub.el);
    assert.ok(hubSource().includes(`'${hub.en}'`), 'hub.html fallback');
    assert.ok(read('ar-app/teacher-dashboard/dashboard.js').includes(`'${dash.en}'`), 'dashboard.js fallback');
});

test('3b. the question before End says so too, in the same words in the hub and on the live page', () => {
    const hub = HUB_MAP['hub.mc.session.endConfirmMsg'];
    const dash = DASH_MAP['dash.endq.message'];
    assert.match(hub.en, /still open are handed in as they stand/);
    // The live page said that students can no longer send their reports, as if open ones were lost.
    for (const lang of ['en', 'el']) assert.ok(dash[lang].includes(hub[lang]), dash[lang]);
    assert.ok(read('ar-app/teacher-dashboard/dashboard.js').includes(`'${dash.en}'`), 'dashboard.js fallback');
});

test('4. premise: a teacher End hands the unsent reports in, as the deadline does', () => {
    const app = appSource();
    const at = app.indexOf('_lockOutLiveSession(lockedDoc) {');
    assert.notEqual(at, -1, '_lockOutLiveSession must still exist');
    const body = app.slice(at, at + 8000);
    assert.match(body, /const endedByTeacher = /);
    assert.match(body, /if \(\(atDeadline \|\| endedByTeacher\) && /,
        'the capture runs at the deadline and at End; if that changes, change the message again');
});
