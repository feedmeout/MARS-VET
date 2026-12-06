/**
 * Three icons rendered as solid squares.
 *
 * `.micon` is mask-based:
 *
 *     .micon{...;background:currentColor;-webkit-mask:var(--micon) center/contain no-repeat;
 *            mask:var(--micon) center/contain no-repeat;...}
 *
 * so a class that never sets `--micon` leaves the mask undefined and the
 * element paints its background in full: a solid 1em block in the current text
 * colour.
 *
 * micon-clipboard-check, micon-key-round and micon-log-out were used —
 * the student report heading, the teacher Admin PIN heading, and the profile
 * Log-out button — and defined nowhere. Three filled squares sitting next to
 * real icons, which reads as broken rather than as decoration.
 *
 * The generalisable half is the scan: the bug class is a class name typed
 * once and never checked, so the test below walks EVERY micon-* use in the app
 * against the stylesheet rather than pinning the three the audit happened to
 * find.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const ICONS = read('ar-app/icons.css');

/** Every class icons.css defines. */
function defined() {
    return new Set((ICONS.match(/^\.micon-[a-z0-9-]+(?=\{)/gm) || []).map(s => s.slice(1)));
}

/** Every micon-* class used anywhere in the app. */
function used() {
    const hits = new Map();          // class → files
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'vendor' || name === 'node_modules') continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(html|js)$/.test(name)) continue;
            const src = readFileSync(full, 'utf8');
            for (const m of src.matchAll(/\bmicon-[a-z0-9-]+/g)) {
                if (!hits.has(m[0])) hits.set(m[0], []);
                const rel = relative(repo, full);
                if (!hits.get(m[0]).includes(rel)) hits.get(m[0]).push(rel);
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    return hits;
}

test('the three reported icons are defined', () => {
    const have = defined();
    for (const cls of ['micon-clipboard-check', 'micon-key-round', 'micon-log-out']) {
        assert.ok(have.has(cls), cls + ' must be defined');
    }
});

test('EVERY micon-* class used in the app is defined', () => {
    // The scan that makes the whole bug class stop recurring. A class name is
    // typed once, in markup, and nothing checks it — which is exactly how
    // three of them survived to an audit.
    const have = defined();
    const missing = [];
    for (const [cls, files] of used()) {
        if (!have.has(cls)) missing.push(`${cls}  (used in ${files.join(', ')})`);
    }
    assert.equal(missing.length, 0,
        `these render as solid squares:\n  ${missing.join('\n  ')}`);
});

test('an undefined class really does paint a block — the mechanism', () => {
    // Why a missing definition is loud rather than invisible: the base rule
    // paints currentColor and relies entirely on the mask to cut a shape out
    // of it.
    assert.match(ICONS, /\.micon\{[^}]*background:currentColor[^}]*mask:var\(--micon\)/);
});

test('the new definitions match the file\'s existing shape', () => {
    // Same encoding, same viewBox, same stroke setup — a data URI that
    // differs in any of those renders at the wrong weight next to its
    // neighbours.
    for (const cls of ['micon-clipboard-check', 'micon-key-round', 'micon-log-out']) {
        const at = ICONS.indexOf('.' + cls + '{');
        const rule = ICONS.slice(at, ICONS.indexOf('\n', at));
        assert.match(rule, /--micon:url\("data:image\/svg\+xml,/, cls);
        assert.match(rule, /viewBox%3D%220%200%2024%2024%22/, cls + ' viewBox');
        assert.match(rule, /stroke%3D%22currentColor%22/, cls + ' stroke');
        assert.match(rule, /stroke-width%3D%222%22/, cls + ' weight');
        assert.match(rule, new RegExp('lucide-' + cls.replace('micon-', '')), cls + ' name');
        assert.ok(rule.endsWith('%3C%2Fsvg%3E")}'), cls + ' must be closed');
    }
});

test('the definitions are one per line, like the rest', () => {
    // The file is one rule per line and alphabetical; a multi-line insert
    // would break the next person's diff and the scan above.
    const rules = ICONS.split('\n').filter(l => l.startsWith('.micon-'));
    assert.ok(rules.length > 60, 'sanity: ' + rules.length);
    for (const cls of ['micon-clipboard-check', 'micon-key-round', 'micon-log-out']) {
        assert.equal(rules.filter(l => l.startsWith('.' + cls + '{')).length, 1, cls);
    }
});

test('no icon is defined twice', () => {
    const names = (ICONS.match(/^\.micon-[a-z0-9-]+(?=\{)/gm) || []);
    assert.equal(new Set(names).size, names.length, 'a duplicate would silently shadow');
});
