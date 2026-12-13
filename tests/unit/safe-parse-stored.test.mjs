/**
 * Every JSON.parse of a localStorage blob is guarded, so a corrupt value cannot
 * white-screen the app.
 *
 * Every JSON.parse(localStorage.getItem('marsvet-team')) in the tree is inside a try, and so is
 * 'marsvet-active-session' in hub.html. The other keys needed the guard too: 17 sites, including eight parsing
 * `la_sessions` (the analytics dashboard, student progress and the data export all walk it) and two on the offline
 * queue.
 *
 * Two failure modes, and the second is the one a plain try/catch misses:
 *
 *   invalid JSON        -> throws, caught
 *   VALID JSON, WRONG SHAPE -> does NOT throw. JSON.parse('42') succeeds and the caller's .forEach/.includes throws
 *                              one line later, outside the guard.
 *
 * safeParseStored checks the parsed value against the fallback's shape, so both land on the fallback.
 *
 * The helper was first copied into each file that called it, because a global would have to be loaded by every page
 * before use. It is now one global, MV.json.parseStored in js/shared/mv-core.js, aliased as safeParseStored, which
 * every page loads before its other scripts. The cases that ran one extracted copy run the shared helper; the case
 * that checked each page defined a copy before calling it now checks each page loads mv-core.js before the first
 * script that calls it; and the case that checked the copies agreed now checks no file defines one of its own.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync, existsSync, readFileSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, repoSource, loadUmd, MV_CORE } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => repoSource(rel);

/** The shared helper, over a localStorage holding `seed`. */
function loadHelper(seed = {}) {
    const store = new Map(Object.entries(seed));
    const ctx = loadUmd(MV_CORE, {
        localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null) },
        // This realm's builtins, so what it parses compares with deepEqual here.
        JSON, Array, Object, String, Number,
        console: { warn() {} },
    });
    assert.equal(ctx.safeParseStored, ctx.MV.json.parseStored, 'safeParseStored is MV.json.parseStored');
    return ctx.safeParseStored;
}

test('invalid JSON returns the fallback instead of throwing', () => {
    const p = loadHelper({ k: '{not json' });
    assert.deepEqual(p('k', []), []);
});

test('VALID JSON of the wrong shape also returns the fallback', () => {
    // The half a plain try/catch misses. `42` parses fine; the caller then
    // calls .forEach on a number, one line outside the guard.
    const p = loadHelper({
        num: '42', str: '"hello"', obj: '{"a":1}', arr: '[1,2]',
    });
    assert.deepEqual(p('num', []), [], 'a number is not an array');
    assert.deepEqual(p('str', []), [], 'a string is not an array');
    assert.deepEqual(p('obj', []), [], 'an object is not an array');
    assert.deepEqual(p('arr', {}), {}, 'an array is not a plain object');
});

test('good data still comes through untouched', () => {
    // The guard must not quietly replace real stored state with a default.
    const p = loadHelper({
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
    const p = loadHelper({ k: '' });
    assert.deepEqual(p('k', []), []);
});

test('JSON null falls back rather than returning null', () => {
    // 'null' parses to null, and the caller expects its shape.
    const p = loadHelper({ k: 'null' });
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
            for (const site of parseSites(readSource(full, 'utf8'))) {
                if (!site.guarded) offenders.push(`${full.replace(repo + '/', '')}:${site.line}`);
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(offenders, [],
        `these parses can still white-screen the app:\n  ${offenders.join('\n  ')}`);
});

/** Code without its comment lines: a comment may name the helper. */
const codeOnly = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
const CALLS = /(?<!function\s)\bsafeParseStored\(/;

/** Every ar-app file of the given extensions, as paths relative to the repo. */
function appFilesOf(re) {
    const out = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (re.test(name)) out.push(relative(repo, full).replace(/\\/g, '/'));
        }
    };
    walk(resolve(repo, 'ar-app'));
    return out;
}

test('every page loads the helper before the first script that calls it', () => {
    // A global must be loaded before use: the load-order trap the per-file
    // copies avoided. Each page's scripts are read in tag order, the page's
    // own code with them; the first one that calls the helper must come after
    // js/shared/mv-core.js.
    const callers = [];
    for (const rel of appFilesOf(/\.html$/)) {
        const page = resolve(repo, rel);
        let loaded = false;
        for (const m of read(rel).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
            const src = (m[1].match(/\ssrc="([^"]+)"/) || [])[1];
            let code = m[2];
            if (src) {
                if (/^(https?:)?\/\//.test(src)) continue;
                const file = src.startsWith('/') ? resolve(repo, 'ar-app', '.' + src) : resolve(dirname(page), src);
                if (relative(repo, file).replace(/\\/g, '/') === MV_CORE) { loaded = true; continue; }
                if (!existsSync(file)) continue;
                code = readFileSync(file, 'utf8');
            }
            if (!CALLS.test(codeOnly(code))) continue;
            callers.push(rel);
            assert.ok(loaded, `${rel} calls safeParseStored (${src || 'inline'}) before loading ${MV_CORE}`);
            break;
        }
    }
    // Not vacuous: the pages that read stored JSON are among those checked.
    for (const rel of ['ar-app/student-progress.html', 'ar-app/hub.html', 'ar-app/analytics/teacher-dashboard.html']) {
        assert.ok(callers.includes(rel), `${rel} was expected to call the helper`);
    }
});

test('no file defines a helper of its own', () => {
    // Divergent copies are how a per-file helper rots: one gets the shape
    // check, another does not. There is one definition, in mv-core.js.
    //
    // session-lock.js dropped off the old list of copies in an earlier fix:
    // its single call site read the write-only 'marsvet-late-attempts' array,
    // and when that dead write went, so did the copy. The test below pins
    // that it stays gone.
    const defines = /\bfunction\s+safeParseStored\b|\bsafeParseStored\s*=[^=]/;
    const own = appFilesOf(/\.(js|html)$/)
        .filter((rel) => rel !== MV_CORE && defines.test(codeOnly(read(rel))));
    assert.deepEqual(own, [], 'safeParseStored is defined only in ' + MV_CORE);
    assert.match(read(MV_CORE), /global\.safeParseStored = parseStored;/);
});

test('a copy with no callers is not kept "just in case"', () => {
    // Session-lock.js is the one file that lost its last call site. The
    // helper went with it; nothing may quietly re-add an unused definition.
    const lock = read('ar-app/js/session-lock.js');
    assert.ok(!/safeParseStored/.test(lock),
        'session-lock.js neither defines nor calls the helper');
});
