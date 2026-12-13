/**
 * The one way a unit test reads the app's source.
 *
 * Most unit tests pin the running app by reading its source: they match text,
 * or cut one function out and run it. They used to open the files themselves
 * and find a function by its indentation, each with its own copy of a brace
 * counter. Code that moves to another file, or a method whose indentation
 * changes, then breaks hundreds of tests that pin nothing about where the code
 * sits. This file gives every test the same reader:
 *
 *   appSource()          the student app's code: app.js and, when it is split,
 *                        every ar-app/js/app/*.js file, in index.html's order
 *   hubSource()          hub.html with the code it loads from ar-app/js/pages/
 *                        written back inline (readSource, page-source.mjs)
 *   repoSource(rel)      any repository file as the tests read it: the two
 *                        above by their old paths, pages with their code
 *                        inline, anything else as is
 *   fn(src, name)        a function's text, found in the syntax tree
 *   method(src, name)    a class or object-literal method's text, likewise
 *   fnBody / methodBody  the same, only the body block ({ … })
 *   loadFn(src, name, scope) / loadMethod(src, name, scope)
 *                        the function itself, ready to call, compiled with
 *                        `scope`'s keys as its free variables
 *   loadUmd(path, globals)
 *                        run a classic script (an IIFE or UMD file that sets
 *                        `global.X = api`) in a fresh context and return that
 *                        context, the page's `window`, with what it defined
 *
 * fn and method parse the source with acorn, so a function is found by what
 * it is, not by where its braces sit: a comment, a string or a regular
 * expression holding a brace does not end it early, and a method found today
 * in app.js is found the same way once it lives in ar-app/js/app/. They take
 * an HTML page too (each inline script is parsed on its own) and the text a
 * previous call returned (a method's text is parsed inside a class body).
 * When a name occurs more than once, the first in source order wins, as the
 * text search it replaces did; `{ in: 'Name' }` limits the search to what a
 * function, class, object or variable of that name holds.
 *
 * page-source.mjs stays as it is; its exports are re-exported here, so a test
 * imports from one place.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import * as acorn from 'acorn';
import { readSource, inlinePageScripts, isInlinedPageScript } from './page-source.mjs';

export { readSource, inlinePageScripts, isInlinedPageScript };

const here = dirname(fileURLToPath(import.meta.url));
/** The repository root. */
export const REPO = resolve(here, '..', '..');
const APP_DIR = resolve(REPO, 'ar-app');

// ── The app's files ─────────────────────────────────────────────────────────

/**
 * The files that make up the student app's code, in the order index.html
 * loads them: app.js and any script under ar-app/js/app/. When app.js is
 * split into ar-app/js/app/*.js, index.html's tags change and so does this
 * list; no test needs to. A file in ar-app/js/app/ that index.html does not
 * load is an error here, so a forgotten tag cannot hide code from the tests.
 */
export function appFiles() {
    const index = readFileSync(resolve(APP_DIR, 'index.html'), 'utf8');
    const files = [];
    for (const m of index.matchAll(/<script\b[^>]*\ssrc="([^"]+)"[^>]*>/g)) {
        const src = m[1].split(/[?#]/)[0].replace(/^\.?\//, '');
        if (src === 'app.js' || /^js\/app\/[^/]+\.js$/.test(src)) files.push(resolve(APP_DIR, src));
    }
    if (files.length === 0) throw new Error('appFiles: index.html loads neither app.js nor any js/app/ script');
    const dir = resolve(APP_DIR, 'js', 'app');
    if (existsSync(dir)) {
        for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
            if (!files.includes(resolve(dir, f))) {
                throw new Error(`appFiles: ar-app/js/app/${f} exists but index.html does not load it`);
            }
        }
    }
    return files;
}

let appText = null;
/**
 * The student app's code as one text: the files of appFiles() joined by a
 * newline, in load order. Today that is app.js exactly as on disk. Running
 * it in a vm context defines the app as the page would.
 */
export function appSource() {
    if (appText === null) appText = appFiles().map((f) => readFileSync(f, 'utf8')).join('\n');
    return appText;
}

let hubText = null;
/** hub.html with the scripts it loads from ar-app/js/pages/ written back inline. */
export function hubSource() {
    if (hubText === null) hubText = readSource(resolve(APP_DIR, 'hub.html'));
    return hubText;
}

/**
 * A repository file, by its path from the repository root, as the tests read
 * it: 'ar-app/app.js' is appSource(), 'ar-app/hub.html' is hubSource(), any
 * other page under ar-app comes with its pages scripts inline, anything else
 * as on disk. For a test that loops over a list of files.
 */
export function repoSource(rel) {
    const norm = String(rel).replace(/\\/g, '/').replace(/^\.\//, '');
    if (norm === 'ar-app/app.js') return appSource();
    if (norm === 'ar-app/hub.html') return hubSource();
    return readSource(resolve(REPO, norm));
}

// ── Finding a function in the syntax tree ───────────────────────────────────

const PARSE = { ecmaVersion: 'latest', allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true };

/** acorn on `code`, as a script, a module, then as a method's text inside a class body or an object. */
function parseCode(code) {
    const errors = [];
    for (const [prefix, suffix, sourceType] of [
        ['', '', 'script'],
        ['', '', 'module'],
        ['class __source_mjs__ {\n', '\n}', 'script'],
        ['({\n', '\n})', 'script'],
    ]) {
        try {
            return { ast: acorn.parse(prefix + code + suffix, { ...PARSE, sourceType }), shift: prefix.length };
        } catch (e) {
            errors.push(e.message);
        }
    }
    return { error: errors[0] };
}

/** The pieces of `source` that are code: the whole text, or each inline script of an HTML page. */
function codeBlocks(source) {
    if (!/^\s*</.test(source)) return [{ code: source, offset: 0 }];
    const blocks = [];
    for (const m of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
        const attrs = m[1];
        if (/\ssrc\s*=/.test(attrs)) continue;
        const type = (/\stype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs) || [])[1];
        if (type && !/^(module|text\/javascript|application\/javascript)$/i.test(type)) continue;
        blocks.push({ code: m[2], offset: m.index + m[0].indexOf('>') + 1 });
    }
    return blocks;
}

const keyName = (key, computed) => {
    if (!key) return null;
    if (!computed && key.type === 'Identifier') return key.name;
    if (key.type === 'Literal' && typeof key.value === 'string') return key.value;
    if (key.type === 'PrivateIdentifier') return '#' + key.name;
    return null;
};
const isFn = (n) => !!n && (n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression');
const memberName = (n) => (n.type === 'Identifier' ? n.name
    : n.type === 'MemberExpression' ? keyName(n.property, n.computed) : null);

/**
 * Every named function, method and container in one block of code, with
 * offsets into the whole source. kind is 'function' (a declaration, or a
 * function bound to a variable or assigned to a name), 'method' (a class or
 * object member that is a function) or 'container' (a class, object or other
 * value bound to a name, for `{ in }`).
 */
function indexBlock(code, offset, out) {
    const parsed = parseCode(code);
    if (parsed.error) { out.errors.push(parsed.error); return; }
    const d = offset - parsed.shift;
    const text = (n) => code.slice(n.start - parsed.shift, n.end - parsed.shift);
    const add = (e) => out.entries.push({ ...e, start: e.start + d, end: e.end + d });
    const visit = (node, parent) => {
        switch (node.type) {
        case 'FunctionDeclaration':
            if (node.id) add({ kind: 'function', name: node.id.name, start: node.start, end: node.end, node, d });
            break;
        case 'VariableDeclarator': {
            if (node.id.type !== 'Identifier' || !node.init) break;
            const single = parent && parent.type === 'VariableDeclaration' && parent.declarations.length === 1;
            const start = single ? parent.start : node.start;
            if (isFn(node.init)) add({ kind: 'function', name: node.id.name, start, end: node.init.end, node: node.init, d });
            else add({ kind: 'container', name: node.id.name, start, end: node.end, node, d });
            break;
        }
        case 'AssignmentExpression': {
            const name = memberName(node.left);
            if (!name) break;
            const full = text(node.left);
            if (isFn(node.right)) add({ kind: 'function', name, full, start: node.start, end: node.right.end, node: node.right, d });
            else add({ kind: 'container', name, full, start: node.start, end: node.end, node, d });
            break;
        }
        case 'ClassDeclaration':
        case 'ClassExpression':
            if (node.id) add({ kind: 'container', name: node.id.name, start: node.start, end: node.end, node, d });
            break;
        case 'MethodDefinition': {
            const name = keyName(node.key, node.computed);
            if (name) add({ kind: 'method', name, start: node.start, end: node.end, node: node.value, member: node, d });
            break;
        }
        case 'PropertyDefinition':
        case 'Property': {
            const name = keyName(node.key, node.computed);
            if (!name) break;
            if (isFn(node.value)) add({ kind: 'method', name, start: node.start, end: node.end, node: node.value, member: node, d });
            else add({ kind: 'container', name, start: node.start, end: node.end, node, d });
            break;
        }
        default:
        }
        for (const key in node) {
            if (key === 'type' || key === 'start' || key === 'end') continue;
            const v = node[key];
            if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') visit(c, node); }
            else if (v && typeof v.type === 'string') visit(v, node);
        }
    };
    visit(parsed.ast, null);
}

const indexCache = new Map();
function indexSource(source) {
    if (typeof source !== 'string') throw new TypeError('source.mjs: the source must be a string');
    let idx = indexCache.get(source);
    if (!idx) {
        idx = { entries: [], errors: [] };
        for (const { code, offset } of codeBlocks(source)) indexBlock(code, offset, idx);
        idx.entries.sort((a, b) => a.start - b.start);
        if (indexCache.size > 64) indexCache.clear();
        indexCache.set(source, idx);
    }
    return idx;
}

const matches = (e, name) => e.name === name || e.full === name;

/** The first entry of `kind` named `name`, inside a container named opts.in when given. */
function locate(source, name, kind, opts = {}) {
    const idx = indexSource(source);
    let pool = idx.entries;
    if (opts.in) {
        const outer = pool.filter((e) => matches(e, opts.in));
        if (outer.length === 0) throw new Error(`${kind === 'method' ? 'method' : 'fn'}: nothing named "${opts.in}" to look in`);
        pool = pool.filter((e) => outer.some((o) => o !== e && e.start >= o.start && e.end <= o.end));
    }
    const found = pool.find((e) => e.kind === kind && matches(e, name));
    if (!found) {
        const other = pool.find((e) => e.kind !== kind && e.kind !== 'container' && matches(e, name));
        const hint = other ? ` (there is a ${other.kind} of that name)` : '';
        const errs = idx.errors.length ? `; ${idx.errors.length} block(s) did not parse: ${idx.errors[0]}` : '';
        throw new Error(`${kind === 'method' ? 'method' : 'fn'}: no ${kind} named "${name}"${opts.in ? ` in ${opts.in}` : ''}${hint}${errs}`);
    }
    return found;
}

/**
 * The text of the first function named `name`: a function declaration
 * (from `function` or `async`), or a function bound by `const name = …`
 * (from `const`, to the end of the function: no semicolon), or assigned by
 * `x.name = function …` (`name` may also be the whole target, 'window.name').
 */
export function fn(source, name, opts) {
    const e = locate(source, name, 'function', opts);
    return source.slice(e.start, e.end);
}

/**
 * The text of the first class or object-literal method named `name`, from
 * its first keyword (static, async, get) to its closing brace. A member
 * holding a function (`name: function () {}`, `name = () => {}`) counts.
 */
export function method(source, name, opts) {
    const e = locate(source, name, 'method', opts);
    return source.slice(e.start, e.end);
}

const bodyText = (source, e) => source.slice(e.node.body.start + e.d, e.node.body.end + e.d);

/** The body of the function fn() finds: its block, braces included (or an arrow's expression). */
export function fnBody(source, name, opts) {
    return bodyText(source, locate(source, name, 'function', opts));
}

/** The body of the method method() finds: its block, braces included. */
export function methodBody(source, name, opts) {
    return bodyText(source, locate(source, name, 'method', opts));
}

function compile(code, scope, label) {
    const names = Object.keys(scope || {});
    try {
        return new Function(...names, `return (${code}\n);`)(...names.map((k) => scope[k]));
    } catch (e) {
        e.message = `${label}: ${e.message}`;
        throw e;
    }
}

/**
 * The function fn() finds, compiled and ready to call. Its free variables
 * are the keys of `scope`; anything else resolves to Node's globals.
 */
export function loadFn(source, name, scope = {}, opts) {
    const e = locate(source, name, 'function', opts);
    return compile(source.slice(e.node.start + e.d, e.node.end + e.d), scope, `loadFn(${name})`);
}

/**
 * The method method() finds, compiled as a plain function: call it with
 * .call(self, …) to give it a `this`. A getter or setter comes back as its
 * get or set function. Free variables as for loadFn.
 */
export function loadMethod(source, name, scope = {}, opts) {
    const e = locate(source, name, 'method', opts);
    const m = e.member;
    if (m.type === 'PropertyDefinition' || (m.type === 'Property' && !m.method && m.kind === 'init')) {
        return compile(source.slice(e.node.start + e.d, e.node.end + e.d), scope, `loadMethod(${name})`);
    }
    let text = source.slice(e.start, e.end);
    if (m.static) text = text.replace(/^static\s+/, '');
    const obj = compile(`{ ${text} }`, scope, `loadMethod(${name})`);
    const desc = Object.getOwnPropertyDescriptor(obj, name);
    return desc.value || desc.get || desc.set;
}

// ── Classic scripts in a context of their own ───────────────────────────────

/**
 * Run one classic script, or several in order, in a fresh vm context and
 * return that context: the page's `window`, holding what the files defined
 * (`window.X = api`, `global.X = api`, top-level `var` and `function`).
 * `globals` seeds it; `window` and `self` default to the context itself.
 * `module` is left undefined, as in the browser: pass
 * `{ module: { exports: {} } }` to collect a CommonJS export instead.
 * Paths are from the repository root, or absolute.
 *
 * Objects made inside the context belong to its own realm, so compare them
 * with deepStrictEqual only after JSON.parse(JSON.stringify(…)).
 */
export function loadUmd(paths, globals = {}) {
    const ctx = { console, ...globals };
    if (!('window' in ctx)) ctx.window = ctx;
    if (!('self' in ctx)) ctx.self = ctx.window;
    vm.createContext(ctx);
    for (const p of [].concat(paths)) {
        const file = typeof p === 'string' ? (isAbsolute(p) ? p : resolve(REPO, p)) : fileURLToPath(p);
        vm.runInContext(readFileSync(file, 'utf8'), ctx, { filename: relative(REPO, file).replace(/\\/g, '/') });
    }
    return ctx;
}

// ── The shared helpers every page loads first ───────────────────────────────

/**
 * js/shared/mv-core.js: window.MV and the global safeParseStored, which every
 * page loads before the scripts that call them (docs/ARCHITECTURE.md).
 */
export const MV_CORE = 'ar-app/js/shared/mv-core.js';

/**
 * Run js/shared/mv-core.js in a vm context first, as every page does, and
 * return the context (contextified if it was a plain object). A test that
 * runs one of the app's files in a context of its own wraps that context:
 * `vm.runInContext(code, withMV(ctx))`. The helpers resolve what they read
 * (localStorage, LoginI18n) in that same context, as on the page. When the
 * context's `window` is an object of its own, MV and safeParseStored are put
 * on the context's global too, since the files call them by bare name.
 */
export function withMV(ctx) {
    if (!vm.isContext(ctx)) vm.createContext(ctx);
    if (ctx.MV) return ctx;
    vm.runInContext(readFileSync(resolve(REPO, MV_CORE), 'utf8'), ctx, { filename: MV_CORE });
    const w = ctx.window;
    if (w && w !== ctx && w.MV) {
        if (!('MV' in ctx)) ctx.MV = w.MV;
        if (!('safeParseStored' in ctx)) ctx.safeParseStored = w.safeParseStored;
    }
    return ctx;
}

/**
 * window.MV as js/shared/mv-core.js defines it, in a context of its own
 * holding `globals` (for instance the localStorage MV.json.parseStored reads):
 * for code a test compiles with new Function() or loadFn(), which takes MV as
 * a free variable.
 */
export function loadMV(globals = {}) {
    return loadUmd(MV_CORE, globals).MV;
}

// ── The Firebase initialiser every Firebase page loads ──────────────────────

/**
 * js/fb/fb-init.js: MV.fb.ensure, which every page that loads
 * firebase-config.js loads right after it (docs/ARCHITECTURE.md).
 */
export const FB_INIT = 'ar-app/js/fb/fb-init.js';

/**
 * withMV(ctx), then js/fb/fb-init.js in the same context, as a Firebase page
 * loads them: for a test that runs one of the files that start Firebase
 * through MV.fb.ensure. The initialiser reads `firebase` from the context and
 * the page's settings (IS_FIREBASE_CONFIGURED, FIREBASE_CONFIG,
 * MARSVET_initAppCheck) from its window, at call time.
 */
export function withFb(ctx) {
    withMV(ctx);
    if (ctx.MV && ctx.MV.fb) return ctx;
    vm.runInContext(readFileSync(resolve(REPO, FB_INIT), 'utf8'), ctx, { filename: FB_INIT });
    const w = ctx.window;
    if (w && w !== ctx && w.MV && !ctx.MV) ctx.MV = w.MV;
    return ctx;
}

/**
 * Whether a file's code asks Firestore for its multi-tab offline cache and
 * waits for the answer: it calls MV.fb.ensure with persistence: 'multiTab'
 * and awaits fb.persistence, and fb-init.js makes that request as
 * enablePersistence({ synchronizeTabs: true }) before ensure returns. The
 * premise several tests rest on; fb-init.test.mjs pins the call itself.
 */
export function awaitsMultiTabPersistence(src) {
    const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/.*$/gm, '$1');
    const code = strip(src);
    const init = strip(readFileSync(resolve(REPO, FB_INIT), 'utf8'));
    return /MV\.fb\.ensure\(\{[^}]*\bpersistence: 'multiTab'[^}]*\}\)/.test(code)
        && /await fb\.persistence\b/.test(code)
        && /if \(persistence === 'multiTab'\)[\s\S]*?db\.enablePersistence\(\{ synchronizeTabs: true \}\)/.test(init);
}
