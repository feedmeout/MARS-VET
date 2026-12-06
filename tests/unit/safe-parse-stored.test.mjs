/**
 * Unguarded JSON.parse of localStorage blobs white-screened the
 * app: the throw escaped into whatever was rendering.
 *
 * ⚠ THE TWO SITES ORIGINALLY NAMED WERE ALREADY GUARDED. Every
 * JSON.parse(localStorage.getItem('marsvet-team')) in the tree is inside a
 * try, and so is an earlier fix's 'marsvet-active-session' in hub.html. Verified before
 * writing any code, and recorded here so they are not reported as newly fixed.
 *
 * The CLASS was very much alive at other keys — 17 unguarded sites, including
 * eight parsing `la_sessions` (the analytics dashboard, student progress and
 * the data export all walk it) and two on the offline queue.
 *
 * Two failure modes, and the second is the one a plain try/catch misses:
 *
 *   invalid JSON        -> throws, caught
 *   VALID JSON, WRONG SHAPE -> does NOT throw. JSON.parse('42') succeeds and
 *                              the caller's .forEach/.includes throws one line
 *                              later, outside the guard.
 *
 * safeParseStored checks the parsed value against the fallback's shape, so
 * both land on the fallback.
 *
 * The helper is defined per file rather than as one global: a global would
 * have to be loaded by every page before use, which is exactly the load-order
 * trap the finding was. The test extracts one copy and checks all copies agree.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

function extractHelper(src) {
    const start = src.indexOf('function safeParseStored(');
    assert.notEqual(start, -1, 'the helper must be present');
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'helper braces did not balance');
    const body = src.slice(start, i + 1);
    assert.ok(body.length > 100, 'extracted helper is suspiciously short');
    return body;
}

function loadHelper(rel = 'ar-app/js/offline-manager.js', seed = {}) {
    const store = new Map(Object.entries(seed));
    const ctx = {
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null) },
        JSON, Array, Object, String, Number,
        console: { warn() {} },
    };
    vm.createContext(ctx);
    vm.runInContext(extractHelper(read(rel)), ctx);
    return ctx.safeParseStored;
}

test('invalid JSON returns the fallback instead of throwing', () => {
    const p = loadHelper('ar-app/js/offline-manager.js', { k: '{not json' });
    assert.deepEqual(p('k', []), []);
});

test('VALID JSON of the wrong shape also returns the fallback', () => {
    // The half a plain try/catch misses. `42` parses fine; the caller then
    // calls .forEach on a number, one line outside the guard.
    const p = loadHelper('ar-app/js/offline-manager.js', {
        num: '42', str: '"hello"', obj: '{"a":1}', arr: '[1,2]',
    });
    assert.deepEqual(p('num', []), [], 'a number is not an array');
    assert.deepEqual(p('str', []), [], 'a string is not an array');
    assert.deepEqual(p('obj', []), [], 'an object is not an array');
    assert.deepEqual(p('arr', {}), {}, 'an array is not a plain object');
});

test('good data still comes through untouched', () => {
    // The guard must not quietly replace real stored state with a default.
    const p = loadHelper('ar-app/js/offline-manager.js', {
        arr: '[1,2,3]', obj: '{"a":1,"b":2}',
    });
    assert.deepEqual(p('arr', []), [1, 2, 3]);
    assert.deepEqual(p('obj', {}), { a: 1, b: 2 });
});

test('a missing key returns the fallback, not null', () => {
    const p = loadHelper();
    assert.deepEqual(p('nothing-here', []), []);
    assert.deepEqual(p('nothing-here', {}), {});
});

test('an empty string is treated as absent', () => {
    // localStorage returns '' for a key written as empty; JSON.parse('') throws.
    const p = loadHelper('ar-app/js/offline-manager.js', { k: '' });
    assert.deepEqual(p('k', []), []);
});

test('JSON null falls back rather than returning null', () => {
    // 'null' parses to null, and the caller expects its shape.
    const p = loadHelper('ar-app/js/offline-manager.js', { k: 'null' });
    assert.deepEqual(p('k', []), []);
});

/**
 * Is each `JSON.parse(localStorage.getItem(...))` lexically inside a `try`?
 *
 * Answered STRUCTURALLY, by tracking the block stack, rather than by looking a
 * few lines back for the word "try". The window version said three lines, and
 * a later fix added a four-line comment above a correctly-guarded parse — so a
 * guard that had not moved was reported as missing. A fixed-size window breaks
 * on prose; the fix is to anchor on structure, which is what the scanner does.
 */
function parseSites(src) {
    const sites = [];
    const stack = [];          // one entry per open block: is it a try block?
    let i = 0, line = 1;
    while (i < src.length) {
        const c = src[i];
        if (c === '\n') { line++; i++; continue; }
        if (src.startsWith('//', i)) {
            const nl = src.indexOf('\n', i);
            i = nl === -1 ? src.length : nl;
            continue;
        }
        if (src.startsWith('/*', i)) {
            const end = src.indexOf('*/', i);
            const chunk = src.slice(i, end === -1 ? src.length : end + 2);
            line += (chunk.match(/\n/g) || []).length;
            i = end === -1 ? src.length : end + 2;
            continue;
        }
        if (c === '"' || c === "'" || c === '`') {
            let j = i + 1;
            while (j < src.length && src[j] !== c) {
                if (src[j] === '\\') j++;
                else if (src[j] === '\n') line++;
                j++;
            }
            i = j + 1;
            continue;
        }
        if (src.startsWith('JSON.parse(localStorage.getItem', i)) {
            sites.push({ line, guarded: stack.some(Boolean) });
            i += 5;
            continue;
        }
        if (c === '{') {
            // `try` and its brace are adjacent by the language's own grammar,
            // so the check looks at a TOKEN rather than at surrounding prose.
            stack.push(/\btry\s*$/.test(src.slice(Math.max(0, i - 40), i)));
            i++;
            continue;
        }
        if (c === '}') { stack.pop(); i++; continue; }
        i++;
    }
    return sites;
}

test('the guard scan reads structure, not proximity', () => {
    // The harness itself, checked — a scanner that cries wolf gets its
    // baseline widened, which is how a real offender eventually slips through.
    const guarded = parseSites(`
        function f() {
            try {
                // a comment
                // and another
                // and a third, pushing the parse well past any window
                const q = JSON.parse(localStorage.getItem('k') || '[]');
            } catch (_) {}
        }`);
    assert.equal(guarded.length, 1);
    assert.equal(guarded[0].guarded, true, 'a comment must not un-guard a parse');

    const bare = parseSites(`function f() { const q = JSON.parse(localStorage.getItem('k')); }`);
    assert.equal(bare[0].guarded, false, 'and a genuinely unguarded parse is still caught');

    const afterTry = parseSites(`
        function f() {
            try { g(); } catch (_) {}
            const q = JSON.parse(localStorage.getItem('k'));
        }`);
    assert.equal(afterTry[0].guarded, false, 'a try that has already CLOSED does not guard it');
});

test('every unguarded localStorage parse in the tree is gone', () => {
    // The scan that makes the defect class stop recurring.
    const offenders = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            for (const site of parseSites(readFileSync(full, 'utf8'))) {
                if (!site.guarded) offenders.push(`${full.replace(repo + '/', '')}:${site.line}`);
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(offenders, [],
        `these parses can still white-screen the app:\n  ${offenders.join('\n  ')}`);
});

test('the helper is defined before it is used on every page', () => {
    // Per-file copies rather than one global, because a global would have to
    // be loaded by every page BEFORE use — the load-order trap. That
    // trade is only safe if each copy really does precede its call sites.
    for (const rel of ['ar-app/student-progress.html', 'ar-app/hub.html',
                       'ar-app/analytics/teacher-dashboard.html']) {
        const src = read(rel);
        const def = src.indexOf('function safeParseStored');
        assert.notEqual(def, -1, `${rel} must define the helper it calls`);
        const firstCall = src.search(/(?<!function )safeParseStored\(/);
        assert.ok(def <= firstCall || firstCall === -1,
            `${rel} calls the helper before defining it`);
        assert.ok(!/<script[^>]*type=["']module["'][^>]*>[\s\S]*?safeParseStored\(/.test(src),
            `${rel} calls it from a module scope the declaration cannot reach`);
    }
});

test('all copies of the helper are identical', () => {
    // Divergent copies are how a per-file helper rots — one gets the
    // shape check, another does not.
    //
    // session-lock.js dropped off the list in an earlier fix: its single call site read
    // the write-only 'marsvet-late-attempts' array, and when that dead write
    // went, so did the copy. An unreferenced helper is residue, not safety —
    // and the test below pins that it stays gone.
    const files = ['ar-app/js/offline-manager.js',
                   'ar-app/analytics/la-module.js', 'ar-app/analytics/data-export.js',
                   'ar-app/components/paper-micro-survey.js',
                   'ar-app/student-progress.html', 'ar-app/hub.html',
                   'ar-app/analytics/teacher-dashboard.html'];
    const bodies = files.map(f => extractHelper(read(f)).replace(/\s+/g, ' ').trim());
    const first = bodies[0];
    bodies.forEach((b, i) => assert.equal(b, first,
        `${files[i]} has drifted from the others`));
});

test('a copy with no callers is not kept "just in case"', () => {
    // Session-lock.js is the one file that lost its last call site. The
    // helper went with it; nothing may quietly re-add an unused definition.
    const lock = read('ar-app/js/session-lock.js');
    assert.ok(!/safeParseStored/.test(lock),
        'session-lock.js neither defines nor calls the helper');
});
