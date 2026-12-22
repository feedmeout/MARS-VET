/**
 * The "activation unconfirmed" alerts have dictionary entries in both languages.
 *
 * teacher-login.html resolves its alerts through tT(key, fallback): the shared login-i18n.js catalogue first, then the page-local
 * PAGE_I18N map, then the hardcoded English fallback. The two showAlert calls for a PIN that was CORRECT but whose activation write
 * timed out offline use two keys, 'teacher.alert.activationUnconfirmed' (admin branch: "before we could confirm activation") and
 * 'teacher.alert.requestUnconfirmed' (request-approval branch: "before we could send your request"), and both carry EN + EL in
 * PAGE_I18N, so a teacher on the Greek toggle does not read an alert in English on a page whose header comment says it "stays fully
 * bilingual on its own". The two branches have their own keys because the same entry would make both say the same thing and leave one
 * fallback describing text the page never shows. The pin that counts the two branches accepts either key and requires exactly two.
 *
 * The "or" divider between the password form and the Google button carries a data-i18n attribute and uses the shared 'orDivider' key,
 * as student-login.html's divider does.
 *
 * Unchanged: tT's lookup order, the fallback strings at the call sites (they mirror the EN entries, like every other tT call on the
 * page), and the hub's own table: teacher-login.html ships its own toggle and its own table.
 *
 * Observed by lifting PAGE_I18N and tT out of the page and calling tT under a Greek LoginI18n.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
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
        saidFrom: new Map(),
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
