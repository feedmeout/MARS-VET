/**
 * The demo start page says what MARS-VET is, in English or Greek.
 *
 * In the user test of 2 Dec 2026 (six testers on the live build), a partner on
 * a call could not say from demo.html what MARS-VET is, for whom, or what a
 * lesson looks like: 40 words and three buttons, no heading, no language
 * switch, "Camera AR demo" unexplained. The Greek testers found no Greek.
 *
 * FIX: a heading and three sentences on what it is; a picture of a station;
 * three numbered paths, each with its time and what you will see; a language
 * switch (EN | ΕΛ) that follows the browser until the visitor picks one and
 * carries the choice into the student demo; the role-divided note (decision
 * 28) and "What students agree to", the app's own consent text (decision 21).
 * demo-storage.js keeps the language through the open demo's first wipe:
 * without that, a fresh browser's first visit opened the student demo in
 * English whatever the page said.
 *
 * Fails against the unmodified tree: 6 of 6.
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
    assert.match(DEMO, /<a class="student" href="index\.html" onclick="[^"]*marsvet-demo-mode[^"]*"><span data-t="p1b">Enter as a student<\/span><\/a>/);
});

test('every English text has its Greek, and the Greek no longer calls the teacher side English', () => {
    // The teacher side is in Greek too since 2 Dec 2026 (the owner's
    // decision): the hub, the live dashboard and the analytics dashboard
    // follow the same «ΕΛ | EN» choice, so the warning went.
    const T = table();
    const missing = Object.keys(T.en).filter((k) => !T.el[k]);
    assert.deepEqual(missing, []);
    assert.doesNotMatch(T.el.p2p, /στα αγγλικά/);
    assert.match(T.el.p2p, /^Περίπου 3 λεπτά\./);
    assert.match(DEMO, /<button type="button" data-lang="en" aria-pressed="true" aria-label="English">EN<\/button>/);
    assert.match(DEMO, /<button type="button" data-lang="el" aria-pressed="false" aria-label="Ελληνικά">ΕΛ<\/button>/);
    assert.match(DEMO, /var browserLang = \/\^el\\b\/i\.test\(navigator\.language \|\| ''\) \? 'el' : 'en';/);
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

test('the role-divided note (decision 28) and the consent text (decision 21)', () => {
    const T = table();
    assert.match(T.en.fine2, /role-divided version used in the study: each student sees only their own part/);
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
