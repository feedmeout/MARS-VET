/**
 * The demo start page says what MARS-VET is, in English or Greek.
 *
 * A partner on a call must be able to say from demo.html what MARS-VET is, for
 * whom, and what a lesson looks like, so the page has a heading and three sentences
 * on what it is; a picture of a station; three numbered paths, each with its time
 * and what you will see; a language switch that follows the browser until the
 * visitor picks one and carries the choice into the student demo; the
 * role-divided note and "What students agree to", the app's own consent text.
 * demo-storage.js keeps the language through the open demo's first wipe: otherwise a
 * fresh browser's first visit would open the student demo in English whatever the
 * page said.
 *
 * The switch is the student pages' own «ΕΛ | EN» (the owner's decision of 18
 * December 2026, MV-X-51: one order everywhere): the shared mv-lang-switch markup
 * and lang-switch.css, Greek first, the option in use marked by js/lang-switch.js.
 * Rewritten on purpose: the page had its own «EN | ΕΛ» switch, English first, and
 * this file pinned that order. The page keeps its own language memory and its
 * default (the browser's language until the visitor picks one). The two switch
 * cases fail against the page before that change: 2 of 2.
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
const DEMO = read('ar-app/demo.html');
const STORAGE = read('ar-app/js/demo-storage.js');

/** The page's text table, run on its own. */
function table() {
    const at = DEMO.indexOf('var T = {');
    assert.notEqual(at, -1, 'demo.html carries its text table');
    let depth = 0, i = DEMO.indexOf('{', at);
    for (; i < DEMO.length; i++) {
        if (DEMO[i] === '{') depth++;
        else if (DEMO[i] === '}') { depth--; if (depth === 0) break; }
    }
    return vm.runInNewContext('(' + DEMO.slice(DEMO.indexOf('{', at), i + 1) + ')');
}

test('the page says what MARS-VET is, for whom, and what a lesson looks like', () => {
    assert.match(DEMO, /<h1 data-t="title">A team game for vocational English classes<\/h1>/);
    const T = table();
    assert.match(T.en.pitch, /Four students each hold a different part of a workplace story/);
    assert.match(T.en.pitch, /The teacher runs the lesson and follows every team live\./);
    assert.match(DEMO, /<img class="scene" src="images\/scenes\/[^"]+\.svg" alt="[^"]+"/);
});

test('three numbered paths, each with its time and what you will see', () => {
    const paths = DEMO.match(/<li class="path">/g) || [];
    assert.equal(paths.length, 3);
    const T = table();
    assert.match(T.en.p1p, /^About 5 minutes\./);
    assert.match(T.en.p2p, /^About 3 minutes\./);
    assert.match(T.en.p3p, /^Needs a phone\./);
    // The entries still set the demo flags (demo-wiring.test.mjs pins them).
    assert.match(DEMO, /<a class="student" href="index\.html" data-on-click="[^"]*marsvet-demo-mode[^"]*"><span data-t="p1b">Enter as a student<\/span><\/a>/);
});

test('every English text has its Greek, and the Greek no longer calls the teacher side English', () => {
    // The teacher side is in Greek too: the hub, the live dashboard and the
    // analytics dashboard follow the same «ΕΛ | EN» choice, so no warning.
    const T = table();
    const missing = Object.keys(T.en).filter((k) => !T.el[k]);
    assert.deepEqual(missing, []);
    assert.doesNotMatch(T.el.p2p, /στα αγγλικά/);
    assert.match(T.el.p2p, /^Περίπου 3 λεπτά\./);
    assert.match(DEMO, /var browserLang = \/\^el\\b\/i\.test\(navigator\.language \|\| ''\) \? 'el' : 'en';/);
});

test('the language switch is the student pages\' «ΕΛ | EN», Greek first', () => {
    // Rewritten on purpose (MV-X-51): the page's own switch was «EN | ΕΛ».
    const head = DEMO.slice(0, DEMO.indexOf('</head>'));
    assert.match(head, /<link rel="stylesheet" href="lang-switch\.css">/, 'styled from the first paint');
    assert.match(head, /<script src="js\/lang-switch\.js"><\/script>/, 'marks the option in use');
    const at = DEMO.indexOf('class="mv-lang-switch"');
    assert.ok(at > 0, 'the shared switch');
    const markup = DEMO.slice(at, DEMO.indexOf('</div>', at));
    assert.match(markup, /role="group" aria-label="Language"/);
    assert.ok(markup.indexOf('>ΕΛ</button>') > 0 && markup.indexOf('>EN</button>') > markup.indexOf('>ΕΛ</button>'), 'Greek first');
    assert.match(markup, /class="mv-lang-opt" data-lang="el" lang="el" aria-label="Ελληνικά"/);
    assert.match(markup, /class="mv-lang-opt" data-lang="en" lang="en" aria-label="English"/);
    assert.doesNotMatch(DEMO, /class="lang"|\.lang button/, 'nothing left of the page\'s own switch');
});

/**
 * The page's language code and the shared switch, run on a stub page: the
 * browser's language, the tab's stored choice, the two options.
 */
function demoPage({ browser = 'en-GB', chosen = null } = {}) {
    const clicks = {};
    const option = (lang) => {
        const attrs = { 'data-lang': lang, 'aria-pressed': lang === 'en' ? 'true' : 'false' };
        return {
            attrs,
            getAttribute: (k) => (k in attrs ? attrs[k] : null),
            setAttribute: (k, v) => { attrs[k] = String(v); },
            addEventListener: (type, fn) => { if (type === 'click') (clicks[lang] = clicks[lang] || []).push(fn); },
        };
    };
    const el = option('el');
    const en = option('en');
    const groupAttrs = { 'aria-label': 'Language' };
    const group = { attrs: groupAttrs, setAttribute: (k, v) => { groupAttrs[k] = v; }, querySelectorAll: () => [el, en] };
    const html = { lang: 'en' };
    const node = () => ({ hidden: true, textContent: '', addEventListener() {} });
    const ids = { 'consent-dialog': node(), 'consent-body': node(), 'consent-open': node(), 'consent-close': node() };
    const document = {
        readyState: 'complete',
        title: '',
        documentElement: {
            get lang() { return html.lang; },
            set lang(v) { html.lang = v; },
            getAttribute: (k) => (k === 'lang' ? html.lang : null),
        },
        querySelectorAll: (sel) => (sel === '.mv-lang-switch' ? [group]
            : sel === '.mv-lang-switch .mv-lang-opt' ? [el, en] : []),
        getElementById: (id) => ids[id] || null,
        addEventListener() {},
    };
    const storage = (cells) => ({
        cells,
        getItem: (k) => (cells.has(k) ? cells.get(k) : null),
        setItem: (k, v) => { cells.set(k, String(v)); },
    });
    const local = storage(new Map());
    const session = storage(new Map(chosen ? [['marsvet-demo-lang', chosen]] : []));
    const ctx = { document, navigator: { language: browser }, localStorage: local, sessionStorage: session, console };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/lang-switch.js'), ctx);
    vm.runInContext(read('ar-app/js/pages/demo/language.js'), ctx);
    const pressed = () => [el.attrs['aria-pressed'], en.attrs['aria-pressed']];
    const click = (lang) => (clicks[lang] || []).forEach((fn) => fn());
    return { html, group, local, session, pressed, click, clicks };
}

test('the switch follows the browser, then the visitor\'s choice, and keeps the demo\'s own memory', () => {
    // The default: the browser's language, marked on the shared switch.
    let p = demoPage({ browser: 'el-GR' });
    assert.equal(p.html.lang, 'el');
    assert.deepEqual(p.pressed(), ['true', 'false'], 'ΕΛ marked');
    assert.equal(p.group.attrs['aria-label'], 'Γλώσσα');
    p = demoPage({ browser: 'en-US' });
    assert.equal(p.html.lang, 'en');
    assert.deepEqual(p.pressed(), ['false', 'true'], 'EN marked');
    // The tab's choice wins over the browser.
    p = demoPage({ browser: 'el-GR', chosen: 'en' });
    assert.equal(p.html.lang, 'en');
    // A tap on ΕΛ switches the page and remembers it for the tab and the two demos.
    p = demoPage({ browser: 'en-US' });
    assert.ok(p.clicks.el && p.clicks.en, 'both options are wired');
    p.click('el');
    assert.equal(p.html.lang, 'el');
    assert.deepEqual(p.pressed(), ['true', 'false']);
    assert.equal(p.session.cells.get('marsvet-demo-lang'), 'el');
    assert.equal(p.local.cells.get('demo-open:marsvet_language'), 'el');
    assert.equal(p.local.cells.get('demo-cam:marsvet_language'), 'el');
    assert.ok(!p.local.cells.has('marsvet_language'), 'never the real key');
    p.click('en');
    assert.equal(p.html.lang, 'en');
    assert.deepEqual(p.pressed(), ['false', 'true']);
});

test('the choice reaches the student demo, never a real key', () => {
    const at = DEMO.indexOf('function remember() {');
    const fn = DEMO.slice(at, DEMO.indexOf('\n    }\n', at));
    assert.match(fn, /localStorage\.setItem\('demo-open:marsvet_language', lang\);/);
    assert.match(fn, /if \(api && api\.isolated\) \{\s*localStorage\.setItem\('marsvet_language', lang\);/,
        'inside the demo namespace the wrapper adds the prefix itself');
    assert.doesNotMatch(fn.replace(/if \(api && api\.isolated\) \{[\s\S]*?\} else/, ''), /setItem\('marsvet_language'/,
        'outside it the real key is left alone');
});

test('the role-divided note and the consent text', () => {
    const T = table();
    assert.match(T.en.fine2, /each role sees shared evidence and some clues that only that role can see, as in the study/);
    assert.match(DEMO, /<button type="button" class="linklike" id="consent-open" data-t="consentLink">What students agree to<\/button>/);
    assert.match(DEMO, /fetch\('index\.html'\)/);
    assert.match(DEMO, /doc\.getElementById\('consent-screen'\)/);
    assert.match(DEMO, /\.consent-body \.consent-section/);
});

// ── demo-storage.js keeps the language through the first wipe ─────────────

class FakeStorage {
    constructor(cells) { Object.defineProperty(this, 'cells', { value: cells }); }
    get length() { return this.cells.size; }
    key(i) { return [...this.cells.keys()][i] ?? null; }
    getItem(k) { return this.cells.has(String(k)) ? this.cells.get(String(k)) : null; }
    setItem(k, v) { this.cells.set(String(k), String(v)); }
    removeItem(k) { this.cells.delete(String(k)); }
    clear() { this.cells.clear(); }
}

test('a fresh demo namespace keeps the language demo.html wrote, and nothing else', () => {
    const cells = new Map([['demo-open:marsvet_language', 'el'], ['demo-open:old-sample', 'x']]);
    const real = new FakeStorage(cells);
    const win = new EventTarget();
    Object.defineProperty(win, 'localStorage', { configurable: true, enumerable: true, get: () => real });
    win.sessionStorage = { getItem: () => null };
    const ctx = { window: win, Proxy, Object, String, console };
    vm.createContext(ctx);
    vm.runInContext(STORAGE, ctx);
    assert.equal(cells.get('demo-open:marsvet_language'), 'el');
    assert.ok(!cells.has('demo-open:old-sample'), 'the old sample data still goes');
    assert.equal(win.localStorage.getItem('marsvet_language'), 'el', 'the student demo reads it');
});
