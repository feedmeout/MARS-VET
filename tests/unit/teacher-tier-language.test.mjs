/**
 * Every teacher surface follows one language, from one layer.
 *
 * The rule this file pins is that THE TEACHER SURFACES AGREE: a half-translated hub shows a blend of English and Greek, and an
 * analytics dashboard that followed the STUDENT's stored choice while the hub around it stayed English would disagree with it. They agree
 * by resolving through one layer, js/i18n-core.js (window.MarsI18n):
 *
 *   - the stored choice under `marsvet_language` wins, on every page;
 *   - with nothing stored, a teacher page follows the browser's first language and stores nothing (so a teacher's first visit never
 *     decides a student's language);
 *   - the student app keeps English until a choice is made (docs/AR_SCENE_PLAYBOOK.md section 8).
 *
 * The blend itself is caught where it shows: tests/e2e/teacher-greek-coverage.spec.mjs fails on any English left on a Greek teacher page,
 * and tests/unit/teacher-i18n-tables.test.mjs on a key with no Greek.
 *
 * Dates follow the page too: Greek as el-GR, English in the browser's own English, and as in the UK on a browser that is not
 * English. Fails with the bare 'en' there: 1 (it is the US order, and 2 December read 12/2/2026 to a Greek teacher).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, repoSource } from './source.mjs';

const read = (rel) => repoSource(rel);

const HUB = hubSource();
const HUB_I18N = read('ar-app/js/hub-i18n.js');
const CORE = read('ar-app/js/i18n-core.js');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const ORCH = read('ar-app/teacher-dashboard/index.html');
const ORCH_JS = read('ar-app/teacher-dashboard/dashboard.js');
const LOGIN_PAGE = read('ar-app/teacher-login.html');
const LOGIN_I18N = read('ar-app/js/login-i18n.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A localStorage stub that records reads and writes. */
function storage(value) {
    const reads = [];
    const writes = [];
    let v = value;
    return {
        reads, writes,
        api: {
            getItem: (k) => { reads.push(k); return v; },
            setItem: (k, x) => { writes.push([k, x]); v = x; },
            removeItem() {},
        },
    };
}

/** Run the layer in a small window: a browser language, a stored value. */
function core({ languages = ['en-US'], stored = null, teacherPage = true } = {}) {
    const store = storage(stored);
    const events = [];
    const html = {
        lang: 'en',
        getAttribute: (n) => (n === 'data-mv-teacher-page' && teacherPage ? '' : null),
        hasAttribute: (n) => n === 'data-mv-teacher-page' && teacherPage,
        setAttribute() {},
    };
    const document = {
        readyState: 'complete',
        documentElement: html,
        querySelectorAll: () => [],
        querySelector: () => null,
        addEventListener() {},
        dispatchEvent: (e) => { events.push(e); return true; },
    };
    const win = {
        document,
        localStorage: store.api,
        navigator: { languages, language: languages[0] },
        addEventListener() {},
        CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
        console,
    };
    win.window = win;
    vm.createContext(win);
    vm.runInContext(CORE, win);
    return { I: win.MarsI18n, store, events, win };
}

// ---------------------------------------------------------------------------
// The layer: one rule for every teacher page.
// ---------------------------------------------------------------------------

test('a stored choice wins on every teacher page', () => {
    assert.equal(core({ languages: ['el-GR'], stored: 'en' }).I.lang(), 'en');
    assert.equal(core({ languages: ['en-US'], stored: 'el' }).I.lang(), 'el');
});

test('with nothing stored, a teacher page follows the browser’s first language', () => {
    assert.equal(core({ languages: ['el-GR', 'en-US'] }).I.lang(), 'el');
    assert.equal(core({ languages: ['el'] }).I.lang(), 'el');
    assert.equal(core({ languages: ['en-US', 'el'] }).I.lang(), 'en', 'the first language, not any');
    assert.equal(core({ languages: ['de-DE'] }).I.lang(), 'en', 'anything but Greek is English');
});

test('a first visit stores nothing, so it never decides a student’s language', () => {
    const c = core({ languages: ['el-GR'] });
    assert.equal(c.I.lang(), 'el');
    c.I.apply();
    assert.deepEqual(c.store.writes, []);
    // Tapping the option already in use changes nothing, and stores nothing.
    c.I.choose('el');
    assert.deepEqual(c.store.writes, []);
});

test('a choice is stored under the shared key and announced', () => {
    const c = core({ languages: ['el-GR'] });
    c.I.choose('en');
    assert.deepEqual(c.store.writes, [['marsvet_language', 'en']]);
    assert.equal(c.I.lang(), 'en');
    const ev = c.events.find((e) => e.type === 'marsvet-language-changed');
    assert.ok(ev, 'pages re-render their script-built parts on this event');
    assert.equal(ev.detail.lang, 'en');
});

test('Greek dates and times are on a 24-hour clock', () => {
    const c = core({ stored: 'el' });
    const t = c.I.formatTime(new Date(2026, 11, 2, 17, 34, 25));
    assert.match(t, /^17:34$/, t);
    const dt = c.I.formatDateTime(new Date(2026, 11, 2, 17, 34, 25));
    assert.ok(!/μ\.μ\.|π\.μ\./.test(dt), 'no «μ.μ.» in Greek: ' + dt);
    assert.match(dt, /17:34:25/);
});

test('a table is resolved through the layer, with {name} filled in', () => {
    const c = core({ stored: 'el' });
    c.I.addTable({ 'x.hello': { en: 'Hello {name}', el: 'Γεια σας, {name}' } }, 'test');
    assert.equal(c.I.t('x.hello', 'Hello {name}', { name: 'Μαρία' }), 'Γεια σας, Μαρία');
    assert.equal(c.I.t('x.missing', 'Fallback'), 'Fallback', 'a key no table defines shows its fallback');
    assert.ok(c.I.tables().includes('common'), 'the layer brings its common words');
});

// ---------------------------------------------------------------------------
// Every teacher surface resolves through the layer.
// ---------------------------------------------------------------------------

const at = (page, src) => page.indexOf(`<script src="${src}"></script>`);

test('the hub, both dashboards and the sign-in page load the layer and the switch', () => {
    for (const [name, page, prefix] of [
        ['hub.html', HUB, ''],
        ['teacher-dashboard/index.html', ORCH, '../'],
        ['analytics/teacher-dashboard.html', TD, '../'],
        ['teacher-login.html', LOGIN_PAGE, ''],
    ]) {
        assert.ok(at(page, prefix + 'js/i18n-core.js') > 0, `${name} loads js/i18n-core.js`);
        assert.ok(at(page, prefix + 'js/lang-switch.js') > 0, `${name} loads js/lang-switch.js`);
        assert.ok(page.includes(`<link rel="stylesheet" href="${prefix}lang-switch.css">`),
            `${name} draws the «ΕΛ | EN» switch`);
        assert.match(page, /class="mv-lang-switch[^"]*"[^>]*role="group"/, `${name} has the switch`);
    }
    // A table comes after the layer it joins.
    assert.ok(at(HUB, 'js/hub-i18n.js') > at(HUB, 'js/i18n-core.js'));
    assert.ok(at(ORCH, 'dashboard-i18n.js') > at(ORCH, '../js/i18n-core.js'));
    assert.ok(at(LOGIN_PAGE, 'js/login-i18n.js') > at(LOGIN_PAGE, 'js/i18n-core.js'));
});

test('the hub resolves its language through the layer, not a pin', () => {
    const src = code(HUB_I18N);
    assert.ok(!/function getLanguage\(\)\s*\{\s*return 'en';\s*\}/.test(src), 'the English-only pin is gone');
    assert.match(src, /window\.MarsI18n\.lang\(\)/);
    assert.match(src, /window\.MarsI18n\.addTable\(i18n, 'hub'\)/);
    assert.match(HUB, /data-on-click="window\.HubI18n && window\.HubI18n\.choose\('el'\)">ΕΛ</);
    assert.ok(!/Language toggle removed: the teacher hub is English-only/.test(HUB));
});

test('the analytics dashboard resolves its language through the layer', () => {
    const from = TD.indexOf('function tdReadLang()');
    assert.notEqual(from, -1);
    const body = TD.slice(from, TD.indexOf('\n        }', from));
    assert.match(body, /MarsI18n/);
    assert.ok(!/localStorage/.test(body), 'it does not read the key itself; the layer does');
});

test('the live dashboard resolves its strings through the layer', () => {
    assert.match(code(ORCH_JS), /\bdashT\(/);
    assert.match(read('ar-app/teacher-dashboard/dashboard-i18n.js'), /MarsI18n\.addTable\(/);
    assert.match(ORCH, /data-i18n=/);
});

test('the teacher sign-in page follows the browser on a first visit, like the hub', () => {
    assert.match(LOGIN_PAGE, /<html lang="en" data-mv-teacher-page>/);
    assert.match(code(LOGIN_I18N), /hasAttribute\('data-mv-teacher-page'\)/);
    assert.match(LOGIN_PAGE, /data-lang="el" lang="el" aria-label="Ελληνικά"[^>]*data-on-click="window\.LoginI18n && window\.LoginI18n\.choose\('el'\)">ΕΛ</);
    assert.ok(!/data-lang-toggle/.test(LOGIN_PAGE), 'the single toggle button went');
});

// ---------------------------------------------------------------------------
// The student app is NOT affected.
// ---------------------------------------------------------------------------

/** Run login-i18n.js as a page does, with or without the teacher mark. */
function signInLanguage({ stored = null, teacherPage = false, languages = ['el-GR'] }) {
    const c = core({ languages, stored, teacherPage });
    vm.runInContext(LOGIN_I18N, c.win);
    return c.win.LoginI18n.getLanguage();
}

test('the student pages keep English until a choice is made, even on a Greek browser', () => {
    assert.equal(signInLanguage({ teacherPage: false, languages: ['el-GR'] }), 'en');
    assert.equal(signInLanguage({ teacherPage: false, stored: 'el' }), 'el', 'a stored choice still wins');
});

test('the same file follows the browser only on the teacher sign-in page', () => {
    assert.equal(signInLanguage({ teacherPage: true, languages: ['el-GR'] }), 'el');
    assert.equal(signInLanguage({ teacherPage: true, languages: ['en-GB'] }), 'en');
    assert.equal(signInLanguage({ teacherPage: true, stored: 'en', languages: ['el-GR'] }), 'en');
});

test('the student pages do not load the teacher layer', () => {
    for (const page of ['index.html', 'student-login.html', 'scene-viewer.html', 'student-progress.html',
        'paper-survey.html', 'research-questionnaire.html']) {
        assert.ok(!read('ar-app/' + page).includes('i18n-core.js'), page + ' keeps its own default');
    }
});

test('the shared key is still the one the student app reads', () => {
    assert.match(code(LOGIN_I18N), /STORAGE_KEY = 'marsvet_language'/);
    assert.match(code(CORE), /STORAGE_KEY = 'marsvet_language'/);
    assert.match(code(TD), /TD_LANG_KEY = 'marsvet_language'/);
});

test('an English page on a Greek browser writes the day first, on a 24-hour clock', () => {
    const at = '2026-12-02T10:35:00Z';
    const greek = core({ languages: ['el-GR'], stored: 'en' }).I;
    assert.equal(greek.locale(), 'en-GB');
    assert.equal(greek.formatDate(at), '02/12/2026');
    assert.match(greek.formatTime(at), /^\d\d:35$/);
    assert.equal(core({ languages: ['en-US'], stored: 'en' }).I.locale(), 'en-US', 'an English browser keeps its own');
    assert.equal(core({ languages: ['el-GR'], stored: 'el' }).I.formatDate(at), '2/12/2026');
});
