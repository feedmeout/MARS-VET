/**
 * window.MV, the helpers every page shares (ar-app/js/shared/mv-core.js).
 *
 * The helpers were copies in the files that used them: the guarded read of a
 * stored JSON value, the HTML escapers, the CSV cell writers of the exports and
 * the translators over LoginI18n and the pages' own tables. Each file now
 * calls the one copy in mv-core.js, with options where a copy had rules of its
 * own. These cases pin:
 *
 *   1. MV itself: the shape of the namespace and the safeParseStored alias,
 *      each option of MV.html.escape and MV.csv.cell, and each mode of
 *      MV.i18n.makeT;
 *   2. each page's translator against its copy as it was before it moved to
 *      MV.i18n.makeT, over a grid of tables, languages, keys and fallbacks: the
 *      same text for every one (the escapers and the CSV writers have their
 *      byte-exact goldens: html-escapers-golden and csv-writers-golden);
 *   3. that every page loads mv-core.js before the first script that uses MV,
 *      that the service worker caches it for offline use, and that the
 *      research archive's CSV writer never uses MV.csv, as its tables are
 *      checked against the study files' checksums.
 *
 * Fails against the unmodified tree: the cases of part 1 and the load-order
 * and cache cases of part 3 (mv-core.js did not exist). The parity cases of
 * part 2 run the copies as they were, so they hold there too, as they should;
 * so does the research archive case.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync, existsSync, readFileSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { createRequire } from 'node:module';
import { REPO, repoSource, appSource, loadFn, loadMethod, loadUmd, loadMV, MV_CORE } from './source.mjs';

const MV = loadMV();

// ── 1. MV itself ─────────────────────────────────────────────────────────────

test('MV has its four parts, and safeParseStored is MV.json.parseStored', () => {
    const ctx = loadUmd(MV_CORE);
    assert.deepEqual(Object.keys(ctx.MV).sort(), ['csv', 'html', 'i18n', 'json']);
    assert.equal(typeof ctx.MV.html.opener, 'function');
    assert.equal(typeof ctx.MV.json.parseStored, 'function');
    assert.equal(typeof ctx.MV.html.escape, 'function');
    assert.equal(typeof ctx.MV.csv.cell, 'function');
    for (const k of ['makeT', 'keyIfNoFallback', 'loginMap', 'loginLang', 'loginT']) {
        assert.equal(typeof ctx.MV.i18n[k], 'function', 'MV.i18n.' + k);
    }
    assert.equal(ctx.safeParseStored, ctx.MV.json.parseStored);
    // Node gets the same object from require, for the tests.
    const required = createRequire(import.meta.url)(resolve(REPO, MV_CORE));
    assert.deepEqual(Object.keys(required).sort(), ['csv', 'html', 'i18n', 'json']);
});

test('MV.json.parseStored reads the localStorage of the page it runs on', () => {
    const p = loadMV({ localStorage: { getItem: (k) => ({ a: '[1]', b: '{"x":1}', c: 'oops' }[k] ?? null) } }).json.parseStored;
    assert.deepEqual(JSON.parse(JSON.stringify(p('a', []))), [1]);
    assert.deepEqual(JSON.parse(JSON.stringify(p('b', {}))), { x: 1 });
    assert.deepEqual(JSON.parse(JSON.stringify(p('c', []))), []);
    assert.equal(p('none', 'fallback'), 'fallback');
});

test('MV.html.escape: the five characters by default, and less with options', () => {
    const e = MV.html.escape;
    const all = `<a href="x">Tom & Jerry's</a>`;
    assert.equal(e(all), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;');
    assert.equal(e(all, { apostrophe: false }), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry\'s&lt;/a&gt;');
    assert.equal(e(all, { quote: false }), '&lt;a href="x"&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;');
    assert.equal(e(all, { quote: false, apostrophe: false }), '&lt;a href="x"&gt;Tom &amp; Jerry\'s&lt;/a&gt;');
    // null and undefined are blank, unless written as String() writes them.
    assert.equal(e(null), '');
    assert.equal(e(undefined), '');
    assert.equal(e(null, { nullText: true }), 'null');
    assert.equal(e(undefined, { nullText: true }), 'undefined');
    // Anything else is text: numbers, false, an object.
    assert.equal(e(0), '0');
    assert.equal(e(false), 'false');
    assert.equal(e({}), '[object Object]');
    // Already-escaped text is escaped again, as the copies did.
    assert.equal(e('&amp;'), '&amp;amp;');
    // Handed to .map(), the index in the place of opts changes nothing.
    assert.deepEqual(['<', '"', "'"].map(e), ['&lt;', '&quot;', '&#39;']);
});

test('MV.html.opener: Safari leaves focus on the page after a click, so a card goes back to the control clicked', () => {
    let onClick = null;
    const body = { isConnected: true };
    const document = { body, activeElement: body, addEventListener: (type, fn, capture) => { if (type === 'click' && capture) onClick = fn; } };
    const button = { isConnected: true, closest: () => button };
    const field = { isConnected: true };
    const now = { t: 1000 };
    const { MV: mv } = loadUmd(MV_CORE, { document, Date: { now: () => now.t } });
    assert.equal(typeof onClick, 'function', 'the click is heard before any handler runs');
    assert.equal(mv.html.opener(), body, 'no click yet: the page');
    onClick({ target: button });
    assert.equal(mv.html.opener(), button, 'Safari: focus stayed on the page, the button clicked');
    document.activeElement = field;
    assert.equal(mv.html.opener(), field, 'what has focus wins');
    document.activeElement = body;
    now.t += 3000;
    assert.equal(mv.html.opener(), body, 'a click 3 s old no longer counts');
    now.t -= 3000;
    button.isConnected = false;
    assert.equal(mv.html.opener(), body, 'a button no longer on the page is never the opener');
});

test('MV.csv.cell: the formula guard, the quoting, and each writer\'s options', () => {
    const c = MV.csv.cell;
    // The default (data-export.js escapeCSV, the leaderboard).
    assert.equal(c('plain'), 'plain');
    assert.equal(c(null), '');
    assert.equal(c(undefined), '');
    assert.equal(c(-3), '-3', 'a number stays a number');
    assert.equal(c(NaN), '');
    assert.equal(c(Infinity), '');
    assert.equal(c(true), 'true');
    for (const s of ['=1', '+1', '-1', '@x', '\tx']) assert.equal(c(s), "'" + s, JSON.stringify(s));
    assert.equal(c('\rx'), '"\'\rx"', 'a leading CR is guarded, and the CR quotes the cell');
    assert.equal(c(' =1'), ' =1', 'only the first character counts');
    assert.equal(c('a,b'), '"a,b"');
    assert.equal(c('say "hi"'), '"say ""hi"""');
    assert.equal(c('a\nb'), '"a\nb"');
    assert.equal(c('a\rb'), '"a\rb"');
    assert.equal(c('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"', 'guarded, then quoted');
    assert.equal(c(['=a', 'b']), '"\'=a,b"', 'an array is one cell');
    // numbers: 'text' (erasure requests, team export, gradebook).
    assert.equal(c(-3, { numbers: 'text' }), "'-3");
    assert.equal(c(NaN, { numbers: 'text' }), 'NaN');
    assert.equal(c(7, { numbers: 'text' }), '7');
    // booleans (research analytics export, erasure requests).
    assert.equal(c(true, { booleans: ['TRUE', 'FALSE'] }), 'TRUE');
    assert.equal(c(false, { booleans: ['yes', 'no'] }), 'no');
    // nullText and quote: 'always' (the gradebook).
    const grade = { quote: 'always', numbers: 'text', nullText: true };
    assert.equal(c(null, grade), '"null"');
    assert.equal(c('A', grade), '"A"');
    assert.equal(c('=1', grade), '"\'=1"');
    // quoteCR: false (the team export).
    assert.equal(c('a\rb', { quoteCR: false }), 'a\rb');
    assert.equal(c('a\nb', { quoteCR: false }), '"a\nb"');
    // numericOnly (data-export.js csvNumber).
    const n = (v) => c(v, { numericOnly: true });
    assert.equal(n(3.5), '3.5');
    assert.equal(n(-2), '-2');
    assert.equal(n(' 7 '), '7');
    assert.equal(n('1e3'), '1000');
    assert.equal(n('-0.25'), '-0.25');
    for (const bad of [NaN, Infinity, '=1', '1,2', '', null, undefined, true, {}, [1]]) {
        assert.equal(n(bad), '', JSON.stringify(bad));
    }
});

test('MV.i18n.makeT: the three meanings of missing, fallbackLast and onMissingKey', () => {
    const table = { a: { en: 'A', el: 'Α' }, nul: { en: 'N', el: null }, emp: { en: 'E', el: '' }, zero: { en: 'Z', el: 0 }, none: { en: '', el: '' } };
    const el = () => 'el';
    const nullish = MV.i18n.makeT(table, { lang: el });
    assert.equal(nullish('a'), 'Α');
    assert.equal(nullish('nul'), 'N');
    assert.equal(nullish('emp'), '', 'an empty translation is a translation, as with ??');
    assert.equal(nullish('zero'), 0);
    const empty = MV.i18n.makeT(table, { lang: el, missing: 'empty' });
    assert.equal(empty('emp'), 'E');
    assert.equal(empty('zero'), 0);
    const falsy = MV.i18n.makeT(table, { lang: el, missing: 'falsy' });
    assert.equal(falsy('zero'), 'Z');
    assert.equal(falsy('none', 'F'), '', 'the English value, empty as it is');
    const last = MV.i18n.makeT(table, { lang: el, missing: 'falsy', fallbackLast: true });
    assert.equal(last('none', 'F'), 'F');
    assert.equal(last('a', 'F'), 'Α');
    // A key the table lacks: the fallback, or what onMissingKey says.
    assert.equal(nullish('nowhere', 'F'), 'F');
    assert.equal(nullish('nowhere'), undefined);
    const keyed = MV.i18n.makeT(table, { lang: el, onMissingKey: MV.i18n.keyIfNoFallback });
    assert.equal(keyed('nowhere', 'F'), 'F');
    assert.equal(keyed('nowhere'), 'nowhere');
    assert.equal(keyed('nowhere', null), 'nowhere');
    assert.equal(keyed('nowhere', ''), '', 'an empty fallback is a fallback');
    // No lang: English.
    assert.equal(MV.i18n.makeT(table)('a'), 'A');
});

test('MV.i18n.makeT reads a table given as a function at each call, and the language only for a key it has', () => {
    let table = null;
    let langCalls = 0;
    const t = MV.i18n.makeT(() => table, { lang: () => { langCalls++; return 'el'; } });
    assert.equal(t('a', 'F'), 'F', 'a table that has not loaded yet');
    assert.equal(langCalls, 0, 'the language is not asked for a key the table lacks');
    table = { a: { en: 'A', el: 'Α' } };
    assert.equal(t('a', 'F'), 'Α', 'the table, once it has loaded');
    assert.equal(langCalls, 1);
});

test('MV.i18n.loginT reads window.LoginI18n when called, not when MV loads', () => {
    const ctx = loadUmd(MV_CORE);
    assert.equal(ctx.MV.i18n.loginT('k', 'F'), 'F', 'no LoginI18n yet');
    ctx.LoginI18n = { map: { k: { en: 'K', el: 'Κ' } }, getLanguage: () => 'el' };
    assert.equal(ctx.MV.i18n.loginT('k', 'F'), 'Κ');
    assert.equal(ctx.MV.i18n.loginMap(), ctx.LoginI18n.map);
    assert.equal(ctx.MV.i18n.loginLang(), 'el');
});

// ── 2. Each page's translator, against its copy as it was ────────────────────

/** The copies as they were before MV.i18n.makeT, word for word. */
const OLD = {
    appI18nT: (window) => function (key, fallback) {
        if (window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]) {
            const lang = window.LoginI18n.getLanguage();
            return window.LoginI18n.map[key][lang] ?? window.LoginI18n.map[key].en;
        }
        return fallback != null ? fallback : key;
    },
    appStatesT: (window, self) => function (key, fallback) {
        if (window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]) {
            const lang = self.currentLanguage || window.LoginI18n.getLanguage() || 'en';
            return window.LoginI18n.map[key][lang] ?? window.LoginI18n.map[key].en;
        }
        return fallback;
    },
    offlineStatesT: (window) => function (key, fallback) {
        if (window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]) {
            const lang = window.LoginI18n.getLanguage();
            return window.LoginI18n.map[key][lang] ?? window.LoginI18n.map[key].en;
        }
        if (typeof window.i18nT === 'function') return window.i18nT(key, fallback);
        return fallback;
    },
    // ms-states.js t and session-resume.js t were this same copy.
    loginLookup: (window) => function (key, fallback) {
        if (window.LoginI18n && window.LoginI18n.map && window.LoginI18n.map[key]) {
            const lang = window.LoginI18n.getLanguage();
            return window.LoginI18n.map[key][lang] ?? window.LoginI18n.map[key].en;
        }
        return fallback;
    },
    leaderboardT: (window) => function (key, fallback) {
        if (typeof window.i18nT === 'function') return window.i18nT(key, fallback);
        const L = window.LoginI18n;
        if (L && L.map && L.map[key]) {
            const lang = L.getLanguage();
            return L.map[key][lang] ?? L.map[key].en;
        }
        return fallback;
    },
    hubI18nT: (window, i18n, getLanguage) => function (key, fallback) {
        const entry = i18n[key];
        if (entry) {
            const lang = getLanguage();
            return (entry[lang] != null && entry[lang] !== '') ? entry[lang] : entry.en;
        }
        if (window.MarsI18n && typeof window.MarsI18n.has === 'function' && window.MarsI18n.has(key)) {
            return window.MarsI18n.t(key, fallback);
        }
        return fallback != null ? fallback : key;
    },
    questionnaireI18nT: (OFFLINE_I18N, lang) => function (key, fallback) {
        const entry = OFFLINE_I18N[key];
        if (entry) return entry[lang] || entry.en;
        return fallback;
    },
    sceneViewerI18nT: (DECISION_I18N, currentLang) => function (key, fallback) {
        var entry = DECISION_I18N[key];
        if (entry) return entry[currentLang] || entry.en || fallback;
        return fallback;
    },
};

/** A table with every kind of entry the comparisons need. */
const TABLE = {
    both: { en: 'Both', el: 'Και τα δύο' },
    enOnly: { en: 'English only' },
    elNull: { en: 'El null', el: null },
    elEmpty: { en: 'El empty', el: '' },
    allEmpty: { en: '', el: '' },
    enNull: { en: null, el: undefined },
    elOnly: { el: 'Μόνο ελληνικά' },
    zero: { en: 'Zero', el: 0 },
};
const KEYS = [...Object.keys(TABLE), 'missing', 'constructor', ''];
const LANGS = ['en', 'el', 'fr', '', undefined];
const FALLBACKS = ['Fallback', '', null, undefined];
const FOREIGN_I18NT = (k, f) => `i18nT(${k},${f})`;

/** Every (lang, key, fallback) of the grid, for one pair of translators. */
function sameOnGrid(label, make) {
    let n = 0;
    for (const lang of LANGS) {
        const [oldT, newT] = make(lang);
        for (const key of KEYS) {
            for (const fb of FALLBACKS) {
                assert.equal(newT(key, fb), oldT(key, fb), `${label}: lang ${lang}, key "${key}", fallback ${fb}`);
                n++;
            }
        }
    }
    assert.ok(n >= 100, 'the grid ran');
}

/** A page window holding LoginI18n (or not) and MV loaded over the same window. */
function loginEnv(lang, { withMap = true, withI18n = true, i18nT } = {}) {
    const LoginI18n = withI18n ? { map: withMap ? TABLE : undefined, getLanguage: () => lang } : undefined;
    const window = {};
    if (LoginI18n) window.LoginI18n = LoginI18n;
    if (i18nT) window.i18nT = i18nT;
    return { window, MV: loadMV(LoginI18n ? { LoginI18n } : {}) };
}
const LOGIN_SETUPS = [{}, { withMap: false }, { withI18n: false }];

const APP = appSource();
const src = (rel) => repoSource(rel);

test('app.js window.i18nT resolves every key as before', () => {
    for (const setup of LOGIN_SETUPS) {
        sameOnGrid('app.js i18nT ' + JSON.stringify(setup), (lang) => {
            const env = loginEnv(lang, setup);
            return [OLD.appI18nT(env.window), loadFn(APP, 'window.i18nT', env)];
        });
    }
});

test('app.js _statesT resolves every key as before, in the app\'s language first', () => {
    for (const setup of LOGIN_SETUPS) {
        for (const currentLanguage of [undefined, '', 'el', 'en']) {
            sameOnGrid(`app.js _statesT ${JSON.stringify(setup)} currentLanguage ${currentLanguage}`, (lang) => {
                const env = loginEnv(lang, setup);
                const self = { currentLanguage };
                const now = loadMethod(APP, '_statesT', env);
                return [OLD.appStatesT(env.window, self), (k, f) => now.call(self, k, f)];
            });
        }
    }
});

test('the offline manager\'s _statesT resolves every key as before, then the page\'s i18nT', () => {
    const OM = src('ar-app/js/offline-manager.js');
    for (const setup of LOGIN_SETUPS) {
        for (const i18nT of [undefined, FOREIGN_I18NT]) {
            sameOnGrid(`offline-manager _statesT ${JSON.stringify(setup)} i18nT ${!!i18nT}`, (lang) => {
                const env = loginEnv(lang, { ...setup, i18nT });
                return [OLD.offlineStatesT(env.window), loadMethod(OM, '_statesT', env)];
            });
        }
    }
});

test('the empty states and the resume banner resolve every key as before', () => {
    for (const rel of ['ar-app/js/ms-states.js', 'ar-app/js/session-resume.js']) {
        const code = src(rel);
        for (const setup of LOGIN_SETUPS) {
            sameOnGrid(`${rel} t ${JSON.stringify(setup)}`, (lang) => {
                const env = loginEnv(lang, setup);
                return [OLD.loginLookup(env.window), loadFn(code, 't', env)];
            });
        }
    }
});

test('the leaderboard resolves every key as before, the page\'s i18nT first', () => {
    const LB = src('ar-app/js/leaderboard-ui.js');
    for (const setup of LOGIN_SETUPS) {
        for (const i18nT of [undefined, FOREIGN_I18NT]) {
            sameOnGrid(`leaderboard-ui _t ${JSON.stringify(setup)} i18nT ${!!i18nT}`, (lang) => {
                const env = loginEnv(lang, { ...setup, i18nT });
                return [OLD.leaderboardT(env.window), loadMethod(LB, '_t', env)];
            });
        }
    }
});

test('the hub\'s window.i18nT resolves every key as before, then MarsI18n', () => {
    const HI = src('ar-app/js/hub-i18n.js');
    const MARS = { has: (k) => k === 'missing', t: (k, f) => `mars(${k},${f})` };
    for (const MarsI18n of [undefined, MARS, { t: MARS.t }]) {
        sameOnGrid(`hub-i18n i18nT MarsI18n ${MarsI18n ? Object.keys(MarsI18n) : 'none'}`, (lang) => {
            const window = MarsI18n ? { MarsI18n } : {};
            const getLanguage = () => lang;
            return [OLD.hubI18nT(window, TABLE, getLanguage),
                loadFn(HI, 'window.i18nT', { window, i18n: TABLE, getLanguage, MV })];
        });
    }
});

test('the questionnaire\'s and the scene viewer\'s own tables resolve every key as before', () => {
    const Q = src('ar-app/js/pages/research-questionnaire/questionnaire.js');
    sameOnGrid('questionnaire i18nT', (lang) => [OLD.questionnaireI18nT(TABLE, lang),
        loadFn(Q, 'window.i18nT', { OFFLINE_I18N: TABLE, lang, MV })]);
    const SV = src('ar-app/js/pages/scene-viewer/controller.js');
    sameOnGrid('scene-viewer i18nT', (lang) => [OLD.sceneViewerI18nT(TABLE, lang),
        loadFn(SV, 'window.i18nT', { DECISION_I18N: TABLE, currentLang: lang, MV })]);
});

test('the hub and the scene viewer still define window.i18nT only when no other is there', () => {
    assert.match(src('ar-app/js/hub-i18n.js'), /if \(typeof window\.i18nT !== 'function'\) \{\s*window\.i18nT = function/);
    assert.match(src('ar-app/js/pages/scene-viewer/controller.js'), /if \(typeof window\.i18nT !== 'function'\) \{\s*window\.i18nT = function/);
});

// ── 3. Where mv-core.js is loaded, and where MV.csv must never be ────────────

/** Code without its comment lines: a comment may name MV. */
const codeOnly = (text) => text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

function appPages() {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) walk(full);
            else if (name.endsWith('.html')) out.push(relative(REPO, full).replace(/\\/g, '/'));
        }
    };
    walk(resolve(REPO, 'ar-app'));
    return out;
}

test('every page loads mv-core.js before the first script that uses MV', () => {
    const users = [];
    for (const rel of appPages()) {
        const page = resolve(REPO, rel);
        let loaded = false;
        for (const m of src(rel).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
            const s = (m[1].match(/\ssrc="([^"]+)"/) || [])[1];
            let code = m[2];
            if (s) {
                if (/^(https?:)?\/\//.test(s)) continue;
                const file = s.startsWith('/') ? resolve(REPO, 'ar-app', '.' + s) : resolve(dirname(page), s);
                if (relative(REPO, file).replace(/\\/g, '/') === MV_CORE) {
                    assert.ok(!/type=["']module["']/.test(m[1]), `${rel} loads mv-core.js as a module`);
                    loaded = true;
                    continue;
                }
                if (!existsSync(file)) continue;
                code = readFileSync(file, 'utf8');
            }
            if (!/\bMV\.(json|html|csv|i18n)\b/.test(codeOnly(code))) continue;
            users.push(rel);
            assert.ok(loaded, `${rel} uses MV in ${s || 'an inline script'} before loading ${MV_CORE}`);
            break;
        }
    }
    for (const rel of ['ar-app/index.html', 'ar-app/hub.html', 'ar-app/scene-viewer.html', 'ar-app/analytics/teacher-dashboard.html',
                       'ar-app/teacher-dashboard/index.html', 'ar-app/student-progress.html', 'ar-app/research-questionnaire.html']) {
        assert.ok(users.includes(rel), `${rel} was expected to use MV`);
    }
});

test('the service worker caches mv-core.js for offline use', () => {
    const sw = src('ar-app/sw.js');
    const list = sw.slice(sw.indexOf('CACHE_FILES'), sw.indexOf('];', sw.indexOf('CACHE_FILES')));
    assert.ok(list.includes("'/js/shared/mv-core.js'"), 'mv-core.js is in CACHE_FILES');
});

test('the research archive\'s CSV writer never uses MV.csv', () => {
    // Its tables are rebuilt byte for byte and checked against the SHA-256 of
    // the original study files; a change to the shared cell writer must never
    // reach them.
    for (const rel of ['ar-app/js/research-archive.js', 'scripts/research-archive-lib.mjs']) {
        const text = readFileSync(resolve(REPO, rel), 'utf8');
        assert.ok(!/\bMV\b/.test(text), `${rel} refers to MV`);
        assert.ok(!/mv-core/.test(text), `${rel} refers to mv-core.js`);
    }
    // And mv-core.js says so, where the next person to change it will read it.
    assert.match(readFileSync(resolve(REPO, MV_CORE), 'utf8').replace(/\s*\n\s*\*\s*/g, ' '),
        /The research archive's CSV writer \(js\/research-archive\.js, scripts\/research-archive-lib\.mjs\) is NOT one of these and must never use this/);
});
