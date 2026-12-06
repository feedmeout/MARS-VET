/**
 * The one alert the fix was written to add had no dictionary entry.
 *
 * teacher-login.html resolves its alerts through tT(key, fallback): the shared
 * login-i18n.js catalogue first, then the page-local PAGE_I18N map, then the
 * hardcoded English fallback. The fix added two showAlert calls keyed
 * 'teacher.alert.activationUnconfirmed' — the message for a PIN that was
 * CORRECT but whose activation write timed out offline — and neither table
 * ever received the key. A teacher on the Greek toggle therefore read that one
 * alert in English, on a page whose header comment says it "stays fully
 * bilingual on its own". Observed by lifting PAGE_I18N and tT out of the page
 * and calling tT under a Greek LoginI18n: the English fallback came back.
 *
 * The two call sites also disagreed about what the key means: the admin
 * branch's fallback says "before we could confirm activation", the
 * request-approval branch's says "before we could send your request". One
 * dictionary entry would have made both branches say the same thing and
 * left one fallback describing text the page never shows. So the request
 * branch now has its own key, 'teacher.alert.requestUnconfirmed', and both
 * keys carry EN + EL in PAGE_I18N. The r39 pin that counts the two branches
 * accepts either key; it still requires exactly two.
 *
 * Same class, same page: the "or" divider between the password form and the
 * Google button was the only piece of static copy on the page without a
 * data-i18n attribute. student-login.html's divider uses the shared
 * 'orDivider' key; the teacher page now does too.
 *
 * Deliberately NOT changed: tT's lookup order, the fallback strings at the
 * call sites (they still mirror the EN entries, like every other tT call on
 * the page), and the English-only decision for the hub — that is HubI18n;
 * teacher-login.html ships its own toggle and its own table.
 *
 * Fails against the unmodified tree: 5 of 5.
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
/** HTML comments and JS comments stripped — no assertion may pass on prose. */
const code = (s) => s.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const PAGE = 'ar-app/teacher-login.html';

/** The page-local table, evaluated as the page evaluates it. */
function loadPageI18n() {
    const src = read(PAGE);
    const start = src.indexOf('const PAGE_I18N = {');
    assert.ok(start > -1, 'PAGE_I18N must still exist');
    const end = src.indexOf('\n        };', start);
    assert.ok(end > start, 'PAGE_I18N must close');
    const literal = src.slice(start + 'const PAGE_I18N = '.length, end + '\n        }'.length);
    return vm.runInNewContext('(' + literal + ')', {});
}

/** tT(key, fallback) lifted from the page and bound to a fake LoginI18n. */
function loadTT(pageI18n, lang, sharedMap = {}) {
    const src = read(PAGE);
    const start = src.indexOf('function tT(key, fallback) {');
    assert.ok(start > -1, 'tT must still exist');
    const end = src.indexOf('\n        }', start);
    const fn = src.slice(start, end + '\n        }'.length);
    const ctx = {
        PAGE_I18N: pageI18n,
        window: { LoginI18n: { getLanguage: () => lang, map: sharedMap } },
    };
    vm.createContext(ctx);
    vm.runInContext(fn + '\nthis.tT = tT;', ctx);
    return ctx.tT;
}

/** The shared catalogue's map, with the DOM the script touches at load faked. */
function loadSharedMap() {
    const ctx = {
        document: {
            readyState: 'complete',
            documentElement: { lang: 'en', setAttribute() {} },
            querySelectorAll: () => [],
            querySelector: () => null,
            addEventListener() {},
        },
        localStorage: { getItem: () => null, setItem() {} },
        console,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/login-i18n.js'), ctx);
    return ctx.window.LoginI18n.map;
}

const UNCONFIRMED = ['teacher.alert.activationUnconfirmed', 'teacher.alert.requestUnconfirmed'];

test('both unconfirmed-write alerts have EN and EL entries in PAGE_I18N', () => {
    const map = loadPageI18n();
    for (const key of UNCONFIRMED) {
        assert.ok(map[key], `${key} missing from PAGE_I18N`);
        assert.match(map[key].en, /Your PIN was correct/, `${key}.en must not blame the PIN`);
        assert.match(map[key].el, /[Ͱ-Ͽ]/, `${key}.el must be Greek`);
        assert.match(map[key].el, /PIN/, `${key}.el must still mention the PIN`);
    }
    // Two situations, two messages — not one entry copied twice.
    assert.notEqual(map[UNCONFIRMED[0]].en, map[UNCONFIRMED[1]].en);
    assert.notEqual(map[UNCONFIRMED[0]].el, map[UNCONFIRMED[1]].el);
});

test('tT resolves them to Greek under the EL toggle, run for real', () => {
    const map = loadPageI18n();
    const tT = loadTT(map, 'el');
    for (const key of UNCONFIRMED) {
        const out = tT(key, 'ENGLISH FALLBACK');
        assert.notEqual(out, 'ENGLISH FALLBACK', `${key} fell through to the hardcoded English`);
        assert.equal(out, map[key].el);
    }
    // And English still comes out under EN.
    assert.equal(loadTT(map, 'en')(UNCONFIRMED[0], 'x'), map[UNCONFIRMED[0]].en);
});

test('the request-approval branch uses its own key, not the activation one', () => {
    const src = code(read(PAGE));
    const admin = src.match(/success === WRITE_UNCONFIRMED\) \{\s*\n\s*showAlert\(tT\('([^']+)'/);
    const request = src.match(/requested === WRITE_UNCONFIRMED\) \{\s*\n\s*showAlert\(tT\('([^']+)'/);
    assert.ok(admin && request, 'both PIN branches must still report an unconfirmed write');
    assert.equal(admin[1], 'teacher.alert.activationUnconfirmed');
    assert.equal(request[1], 'teacher.alert.requestUnconfirmed');
});

test('every tT key on the page resolves in one of its two tables', () => {
    // The property behind the fix: a key with no entry is a silent English
    // fallback. A new alert added without its entry fails here.
    const src = code(read(PAGE));
    const page = loadPageI18n();
    const shared = loadSharedMap();
    const missing = [];
    for (const m of src.matchAll(/\btT\('([^']+)'/g)) {
        const key = m[1];
        const entry = shared[key] || page[key];
        if (!entry || !entry.en || !entry.el) missing.push(key);
    }
    assert.deepEqual(missing, [], 'tT keys with no bilingual entry: ' + missing.join(', '));
});

test('the "or" divider follows the toggle like the student page', () => {
    assert.match(read(PAGE), /<div class="divider"><span data-i18n="orDivider">or<\/span><\/div>/);
    assert.match(read('ar-app/student-login.html'), /<span data-i18n="orDivider">or<\/span>/);
    const shared = loadSharedMap();
    assert.equal(shared.orDivider && shared.orDivider.el, 'ή');
});
