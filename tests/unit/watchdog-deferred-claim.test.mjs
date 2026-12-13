/**
 * Boot-watchdog.js's note on deferred scripts is true.
 *
 * The stand-down rationale in boot-watchdog.js says index.html loads no deferred script, and that teacher-dashboard/index.html (which loads
 * js/boot-watchdog.js itself) defers only same-origin catalogue scripts (the three scenario catalogues and attention-queue.js). A claim that "no page ships a
 * deferred script" would be false: teacher-dashboard/index.html defers four same-origin scripts. offline-manager.js is scoped correctly ("index.html loads no
 * deferred script at all"), and the pin on index.html only checks it for `defer`, so the wider claim needs its own pin.
 *
 * Deferred same-origin tags are the DOMContentLoaded-delaying scripts the paragraph is about; misdescribing them weakens the argument the paragraph exists to make.
 * They cannot recreate the hazard, though: the hazard is a THIRD-PARTY origin hanging, and a same-origin fetch that fails fails with the page.
 *
 * Case 1 pins that premise across every shipped page so the comment cannot drift.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const APP_DIR = resolve(repo, 'ar-app');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const WD = read('ar-app/js/boot-watchdog.js');

/** Every shipped page, the way boot-watchdog.test.mjs discovers them. */
function pages(dir = APP_DIR, out = [], depth = 0) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) {
            if (['node_modules', 'vendor', 'images', 'assets', 'icons'].includes(name)) continue;
            if (depth < 2) pages(p, out, depth + 1);
        } else if (name.endsWith('.html')) out.push(p);
    }
    return out;
}

/** The stand-down paragraph, flattened to one line for prose matching. */
function standDown() {
    const at = WD.indexOf('THE STAND-DOWN CONDITION IS readyState');
    assert.notEqual(at, -1, 'the stand-down rationale must still be there');
    return WD.slice(at, WD.indexOf('function checkReady', at)).replace(/\n\s*\*\s?/g, ' ');
}

test('case 1: the premise — the only deferred scripts are same-origin, on the dashboard', () => {
    const deferred = [];
    for (const p of pages()) {
        const src = readSource(p, 'utf8');
        for (const m of src.matchAll(/<script[^>]*\bdefer\b[^>]*>/g)) {
            deferred.push({ page: relative(APP_DIR, p).replace(/\\/g, '/'), tag: m[0] });
        }
    }
    assert.ok(deferred.length >= 1, 'the dashboard still defers its catalogue scripts');
    for (const { page, tag } of deferred) {
        assert.equal(page, 'teacher-dashboard/index.html', `${page} defers ${tag}`);
        const src = /src="([^"]*)"/.exec(tag);
        assert.ok(src && !/^(https?:)?\/\//.test(src[1]), `${tag} must be same-origin`);
    }
    assert.match(read('ar-app/teacher-dashboard/index.html'), /<script src="\.\.\/js\/boot-watchdog\.js"><\/script>/,
        'and that page runs the watchdog whose comment describes it');
});

test('case 2: the stand-down comment no longer claims no page ships a deferred script', () => {
    const para = standDown();
    assert.ok(!/no page ships a deferred script/.test(para),
        'teacher-dashboard/index.html ships four');
    assert.match(para, /index\.html loads no deferred script/, 'the claim scoped to index.html');
    assert.match(para, /teacher-dashboard\/index\.html defers only same-origin/, 'and the dashboard named');
    assert.match(para, /The deferred tag has since been removed/, 'it still says the tag was removed');
    assert.match(para, /the gate stays/, 'and still explains the gate that stays');
});
