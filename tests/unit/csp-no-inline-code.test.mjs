/**
 * No inline script and no inline event handler anywhere in the app, so the
 * enforced Content-Security-Policy can refuse both.
 *
 * firebase.json sends an enforced script-src without 'unsafe-inline'. Under
 * it the browser runs no inline <script> block, no on…= attribute and no
 * javascript: URL: one left in a page, or in the markup a script writes, is a
 * control that silently does nothing in front of a student or a teacher. So:
 *
 *   - every <script> in every page is a src tag with no code in it, except
 *     the two import maps (scene-viewer.html, test-3d-cooler.html), which a
 *     browser takes only inline; each is let in by its sha256 hash, and the
 *     hash in firebase.json must be the hash of the map as it stands;
 *   - no tag in a page, and no string in a script, carries an on…= attribute,
 *     and nothing builds one with setAttribute;
 *   - a handler is a data-on-<event> attribute (js/event-actions.js): its
 *     value is never run, it is the key of a registered function whose body is
 *     that same text, word for word. Every value in a page has its function
 *     in a file the page loads; every value a script writes has its function
 *     in a file that every page loading the script loads; no value is built
 *     from pieces;
 *   - the dispatcher, and the CSP reporter (js/csp-report.js), are on every
 *     page, before anything they serve.
 *
 * And the policy itself: 'unsafe-inline' is gone from script-src in both
 * headers; worker-src is enforced as 'self' blob: (the camera's tracker runs in
 * a blob: worker, which script-src alone would refuse); 'unsafe-eval' stays, for one reason checked here: three.js's
 * MeshoptDecoder (vendor/three/0.160.1/examples/jsm/libs/meshopt_decoder.module.js,
 * which js/ar-models.js uses for the station models, compressed with
 * EXT_meshopt_compression) compiles WebAssembly, and Safari before 16 lets a
 * page compile WebAssembly under a script-src only with 'unsafe-eval'
 * ('wasm-unsafe-eval' is newer). Nothing in the app or its vendor code calls
 * eval or new Function. When the iPads in use are all on Safari 16 or later,
 * 'unsafe-eval' can become 'wasm-unsafe-eval'.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const app = resolve(repo, 'ar-app');
const rel = (p) => relative(repo, p).split('\\').join('/');
const read = (p) => readFileSync(p, 'utf8');

function walk(dir, ext) {
    const out = [];
    for (const name of readdirSync(dir)) {
        if (name === 'vendor' || name === 'node_modules' || name.startsWith('.')) continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...walk(p, ext));
        else if (ext.test(name)) out.push(p);
    }
    return out;
}

const PAGES = walk(app, /\.html$/);
const SCRIPTS = walk(app, /\.js$/);
const stripHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

// The tags of a page, attributes parsed with their quotes honoured, outside
// the bodies of <script> and <style> (an import map is JSON, a style sheet
// CSS: neither holds tags).
function tagsOf(html) {
    const src = stripHtmlComments(html);
    const out = [];
    const re = /<([a-zA-Z][\w-]*)/g;
    let m;
    while ((m = re.exec(src))) {
        const name = m[1].toLowerCase();
        let i = m.index + m[0].length;
        const attrs = [];
        while (i < src.length && src[i] !== '>') {
            const am = /^\s*([^\s=>/"']+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>"']+)))?/.exec(src.slice(i, i + 4000));
            if (!am || !am[0].length) { i++; continue; }
            attrs.push({ name: am[1].toLowerCase(), value: am[3] ?? am[4] ?? am[5] ?? '' });
            i += am[0].length;
        }
        out.push({ name, attrs, at: m.index });
        re.lastIndex = i;
        if (name === 'script' || name === 'style') {
            const end = src.toLowerCase().indexOf(`</${name}`, i);
            if (end !== -1) re.lastIndex = end;
        }
    }
    return out;
}

const decodeHtml = (s) => s
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// The script tags of a page, in order: { src, attrs, body }.
function scriptTags(html) {
    const src = stripHtmlComments(html);
    return [...src.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map((m) => ({
        attrs: m[1],
        src: (/\ssrc="([^"]+)"/.exec(m[1]) || [])[1] || null,
        body: m[2],
    }));
}

// The same-origin file a page's src names, or null for another origin.
function fileFor(page, src) {
    if (/^(https?:)?\/\//.test(src)) return null;
    const clean = src.split(/[?#]/)[0];
    return clean.startsWith('/') ? resolve(app, '.' + clean) : resolve(dirname(page), clean);
}

const FIREBASE = JSON.parse(read(resolve(repo, 'firebase.json')));
const EVERY_PATH = FIREBASE.hosting.headers.find((h) => h.source === '**').headers;
const header = (key) => (EVERY_PATH.find((h) => h.key === key) || {}).value || '';
const ENFORCED = header('Content-Security-Policy');
const REPORT_ONLY = header('Content-Security-Policy-Report-Only');
const scriptSrc = (policy) => (policy.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0] === 'script-src') || []).slice(1);

// ── the policy ─────────────────────────────────────────────────────────────

test('the enforced policy has a script-src without unsafe-inline, and the Report-Only one matches it', () => {
    const enforced = scriptSrc(ENFORCED);
    assert.ok(enforced.length, 'script-src is enforced');
    assert.ok(!enforced.includes("'unsafe-inline'"), "no 'unsafe-inline' in the enforced script-src");
    assert.ok(!scriptSrc(REPORT_ONLY).includes("'unsafe-inline'"), "no 'unsafe-inline' in the Report-Only script-src");
    assert.deepEqual(scriptSrc(REPORT_ONLY), enforced, 'both headers name the same scripts');
    assert.ok(enforced.includes("'self'"));
    for (const s of enforced) {
        assert.match(s, /^('self'|'unsafe-eval'|'sha256-[A-Za-z0-9+/]+=*'|https:\/\/[a-z0-9.-]+|https:\/\/www\.gstatic\.com\/recaptcha\/)$/,
            `${s}: only the site, the hashes, the eval keyword, named https origins and reCAPTCHA's path`);
    }
    // The Firebase SDK is served from the site (vendor/firebase/), so the only
    // script left on www.gstatic.com is reCAPTCHA's own, which App Check's
    // reCAPTCHA v3 loader (www.google.com/recaptcha/api.js) fetches from
    // www.gstatic.com/recaptcha/releases/. The source is narrowed to that
    // path; Chrome, Firefox and Safari honour a path in a source since CSP
    // Level 2 (after a redirect only the host is compared).
    assert.ok(enforced.includes('https://www.gstatic.com/recaptcha/'), "reCAPTCHA's scripts are let in");
    assert.ok(!enforced.includes('https://www.gstatic.com'), 'and nothing else on www.gstatic.com');
    // No nonce: a static site has no server to mint one per response.
    assert.ok(!enforced.some((s) => s.startsWith("'nonce-")));
});

test('workers are let in as before: the site and blob: URLs, which MindAR\'s tracker is made from', () => {
    // Without a worker-src the enforced script-src would govern workers too,
    // and MindAR (vendor/mindar/1.2.5/controller-mGt1s8dJ.js) builds its
    // tracking worker from a blob: URL, falling back to a data: URL: the
    // camera would fall back to the screen view at every station.
    const workerSrc = (policy) => (policy.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0] === 'worker-src') || []).slice(1);
    assert.deepEqual(workerSrc(ENFORCED), ["'self'", 'blob:']);
    assert.deepEqual(workerSrc(REPORT_ONLY), workerSrc(ENFORCED), 'both headers name the same workers');
    const mindar = read(resolve(app, 'vendor/mindar/1.2.5/controller-mGt1s8dJ.js'));
    assert.match(mindar, /createObjectURL\(Kg\)/, 'MindAR still makes its worker from a blob: URL');
});

test("'unsafe-eval' stays only while three.js's MeshoptDecoder compiles WebAssembly", () => {
    assert.ok(scriptSrc(ENFORCED).includes("'unsafe-eval'"));
    const decoder = resolve(app, 'vendor/three/0.160.1/examples/jsm/libs/meshopt_decoder.module.js');
    assert.ok(existsSync(decoder), 'the decoder is gone: drop this reason, and check whether anything else compiles WebAssembly');
    assert.match(read(decoder), /WebAssembly\.(instantiate|compile)/, 'the decoder still compiles WebAssembly');
    assert.match(read(resolve(app, 'js/ar-models.js')), /meshopt_decoder\.module\.js/,
        'js/ar-models.js no longer uses the decoder: drop this reason');
    // Nothing of the app's own needs eval: no eval(), no new Function, no
    // string given to setTimeout or setInterval.
    for (const file of SCRIPTS) {
        const code = read(file).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
        assert.doesNotMatch(code, /(?<![\w.$])eval\s*\(|new\s+Function\s*\(|(?<![\w.$])Function\s*\(\s*['"`]/, `${rel(file)} evaluates a string`);
        assert.doesNotMatch(code, /set(Timeout|Interval)\s*\(\s*['"`]/, `${rel(file)} gives a timer a string`);
    }
});

test('the import maps are the only inline scripts, each let in by the hash of its text as it stands', () => {
    const maps = [];
    for (const page of PAGES) {
        for (const s of scriptTags(read(page))) {
            if (/\btype="importmap"/.test(s.attrs)) {
                assert.equal(s.src, null, `${rel(page)}: an import map is inline`);
                maps.push({ page: rel(page), hash: `'sha256-${createHash('sha256').update(s.body, 'utf8').digest('base64')}'` });
                continue;
            }
            assert.ok(s.src, `${rel(page)}: an inline <script> block (move it to a file under ar-app/js/pages/)`);
            assert.equal(s.body.trim(), '', `${rel(page)}: <script src="${s.src}"> must hold no code`);
        }
    }
    assert.deepEqual(maps.map((m) => m.page).sort(), ['ar-app/scene-viewer.html', 'ar-app/test-3d-cooler.html']);
    const hashes = scriptSrc(ENFORCED).filter((s) => s.startsWith("'sha256-"));
    for (const m of maps) {
        assert.ok(hashes.includes(m.hash), `${m.page}: its import map changed; put ${m.hash} in script-src in both headers`);
    }
    assert.equal(hashes.length, maps.length, 'a hash in script-src that no import map has: remove it');
});

// ── no inline handler ──────────────────────────────────────────────────────

test('no tag in any page has an on… attribute or a javascript: URL', () => {
    const found = [];
    for (const page of PAGES) {
        for (const tag of tagsOf(read(page))) {
            for (const a of tag.attrs) {
                if (/^on[a-z]+$/.test(a.name)) found.push(`${rel(page)}: <${tag.name} ${a.name}="${a.value.slice(0, 40)}">`);
                if (/^(href|src|action|formaction)$/.test(a.name) && /^\s*javascript:/i.test(a.value)) {
                    found.push(`${rel(page)}: <${tag.name} ${a.name}="${a.value.slice(0, 40)}">`);
                }
            }
        }
    }
    assert.deepEqual(found, [], 'use data-on-<event> with a registered handler (js/event-actions.js)');
});

test('no script writes an on… attribute, sets one, or builds a javascript: URL', () => {
    const found = [];
    for (const file of SCRIPTS) {
        const lines = read(file).split('\n');
        lines.forEach((line, i) => {
            if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;   // prose
            const at = `${rel(file)}:${i + 1}`;
            // An attribute in markup a string holds: a space, on…=, a quote.
            if (/(?<![\w.$-])on[a-z]{3,}\s*=\s*\\?["'`]/.test(line) && /[<"'`]/.test(line.split(/on[a-z]{3,}\s*=/)[0])) {
                found.push(`${at}: ${line.trim().slice(0, 100)}`);
            }
            if (/setAttribute\(\s*['"`]on[a-z]+['"`]/.test(line)) found.push(`${at}: ${line.trim().slice(0, 100)}`);
            if (/['"`]\s*javascript:/i.test(line)) found.push(`${at}: ${line.trim().slice(0, 100)}`);
        });
    }
    assert.deepEqual(found, [], 'use data-on-<event> with a registered handler (js/event-actions.js)');
});

// ── every data-on-* has its handler ────────────────────────────────────────

// The registry blocks of a file: MVActions.define({ "<key>": function (event) {
// <body> }, ... }), read as text so each body can be compared with its key.
function registryOf(file) {
    const out = new Map();
    const re = /^[ \t]*("(?:[^"\\]|\\.)*"): function \(event\) \{\r?\n([\s\S]*?)\r?\n[ \t]*\},?$/gm;
    for (const m of read(file).matchAll(re)) out.set(JSON.parse(m[1]), m[2]);
    return out;
}

const REGISTRY_FILES = SCRIPTS.filter((f) => read(f).includes('MVActions.define({'));
const REGISTRIES = new Map(REGISTRY_FILES.map((f) => [f, registryOf(f)]));
const TYPES = (() => {
    const ctx = { window: {}, document: { addEventListener() {} } };
    vm.createContext(ctx);
    vm.runInContext(read(resolve(app, 'js/event-actions.js')), ctx);
    return [...ctx.window.MVActions.types];
})();

test('every registered handler runs exactly the text it is registered under', () => {
    assert.ok(REGISTRY_FILES.length >= 15, `only ${REGISTRY_FILES.length} registry files found — re-check the walk`);
    let n = 0;
    for (const [file, reg] of REGISTRIES) {
        const declared = (read(file).match(/^[ \t]*"(?:[^"\\]|\\.)*": function \(event\) \{$/gm) || []).length;
        assert.equal(reg.size, declared, `${rel(file)}: a handler not in the "<text>": function (event) { <text> } shape`);
        for (const [key, body] of reg) {
            assert.equal(body.trim(), key, `${rel(file)}: the handler under ${JSON.stringify(key)} runs other code`);
            n++;
        }
    }
    assert.ok(n > 300, `only ${n} handlers found`);
    // And each file registers when run, with nothing else in it but the call.
    for (const file of REGISTRY_FILES.filter((f) => rel(f).startsWith('ar-app/js/actions/'))) {
        const got = [];
        const ctx = { MVActions: { define: (map) => got.push(...Object.keys(map)) } };
        ctx.window = ctx;
        vm.createContext(ctx);
        vm.runInContext(read(file), ctx);
        assert.deepEqual(got.sort(), [...REGISTRIES.get(file).keys()].sort(), `${rel(file)} registers what it lists`);
    }
});

// The same-origin scripts a page loads, in order.
const loadedBy = (page) => scriptTags(read(page)).map((s) => s.src && fileFor(page, s.src)).filter(Boolean);
const keysFor = (files) => new Set(files.flatMap((f) => [...(REGISTRIES.get(f) || new Map()).keys()]));

test('every data-on-* value in a page has its handler in a file the page loads', () => {
    const missing = [];
    let n = 0;
    for (const page of PAGES) {
        const keys = keysFor(loadedBy(page));
        for (const tag of tagsOf(read(page))) {
            for (const a of tag.attrs) {
                const m = /^data-on-(.+)$/.exec(a.name);
                if (!m) continue;
                n++;
                if (!TYPES.includes(m[1])) missing.push(`${rel(page)}: data-on-${m[1]} is not an event js/event-actions.js listens for`);
                const key = decodeHtml(a.value);
                if (!keys.has(key)) missing.push(`${rel(page)}: data-on-${m[1]}="${key}"`);
            }
        }
    }
    assert.ok(n > 250, `only ${n} handlers found in the pages`);
    assert.deepEqual(missing, [], 'register each in the page\'s js/actions/ file');
});

// data-on-* values a script writes: [{ type, key, line }].
function writtenBy(file) {
    const out = [];
    read(file).split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        for (const m of line.matchAll(/data-on-([a-z]+)=(\\?)"((?:(?!\2").)*?)\2"/g)) {
            out.push({ type: m[1], raw: m[3], key: decodeHtml(m[3].replace(/\\'/g, "'")), line: i + 1 });
        }
    });
    return out;
}

test('every data-on-* value a script writes is fixed text, with its handler on every page that runs the script', () => {
    const problems = [];
    let n = 0;
    const pagesLoading = new Map();
    for (const page of PAGES) for (const f of loadedBy(page)) {
        if (!pagesLoading.has(f)) pagesLoading.set(f, []);
        pagesLoading.get(f).push(page);
    }
    for (const file of SCRIPTS) {
        if (file === resolve(app, 'js/event-actions.js')) continue;
        const written = writtenBy(file);
        if (!written.length) continue;
        const pages = pagesLoading.get(file) || [];
        assert.ok(pages.length, `${rel(file)} writes handlers but no page loads it`);
        for (const w of written) {
            n++;
            const at = `${rel(file)}:${w.line}`;
            if (!TYPES.includes(w.type)) problems.push(`${at}: data-on-${w.type} is not an event js/event-actions.js listens for`);
            if (/\$\{|['"`]\s*\+|\+\s*['"`]/.test(w.raw)) {
                problems.push(`${at}: data-on-${w.type}="${w.raw}" is built from pieces; put the value in a data attribute`);
                continue;
            }
            for (const page of pages) {
                if (!keysFor(loadedBy(page)).has(w.key)) problems.push(`${at}: data-on-${w.type}="${w.key}" has no handler on ${rel(page)}`);
            }
        }
    }
    assert.ok(n > 100, `only ${n} handlers found in the scripts`);
    assert.deepEqual(problems, []);
});

// ── the scripts every page needs, in their places ──────────────────────────

test('every page loads the CSP reporter and the dispatcher before its other scripts, and before any load handler', () => {
    const reporter = resolve(app, 'js/csp-report.js');
    const dispatcher = resolve(app, 'js/event-actions.js');
    const watchdog = resolve(app, 'js/boot-watchdog.js');
    for (const page of PAGES) {
        const name = rel(page);
        const files = loadedBy(page);
        if (name === 'ar-app/test-3d-cooler.html') {
            // The 3D test loads nothing of the app's (tests/unit/test-3d-cooler.test.mjs).
            assert.deepEqual(files.filter((f) => !rel(f).startsWith('ar-app/js/pages/test-3d-cooler/')), []);
            continue;
        }
        const first = files[0] === watchdog ? 1 : 0;
        assert.equal(files[first], reporter, `${name}: js/csp-report.js comes first (after js/boot-watchdog.js)`);
        assert.equal(files[first + 1], dispatcher, `${name}: js/event-actions.js comes next`);
        const html = stripHtmlComments(read(page));
        const dispatcherAt = html.search(/<script\b[^>]*src="[^"]*js\/event-actions\.js"/);
        for (const m of html.matchAll(/data-on-(load|error)=/g)) {
            assert.ok(m.index > dispatcherAt, `${name}: a data-on-${m[1]} before js/event-actions.js would miss its event`);
        }
    }
});

// ── the reporter ───────────────────────────────────────────────────────────

// csp-report.js in a sandbox: a document to listen on, storage, a clock.
function loadReporter({ reporter = null, consent = null, guest = false, readyState = 'loading' } = {}) {
    const listeners = {};
    const store = (init = {}) => {
        const m = new Map(Object.entries(init));
        return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
    };
    const local = store(Object.assign({},
        consent ? { marsvet_research_consent: JSON.stringify(consent) } : {},
        guest ? { marsvet_guest_mode: 'true' } : {}));
    const session = store();
    const timers = [];
    const warnings = [];
    const window = {};
    const ctx = {
        window,
        document: {
            readyState,
            documentElement: { lang: 'el' },
            addEventListener: (t, fn) => { listeners['doc:' + t] = fn; },
            querySelector: (s) => (s === 'meta[name="marsvet-build"]' ? { content: '2027-01-12T08:00:00Z-abc1234' } : null),
        },
        location: { href: 'https://ar-vet.web.app/index.html?code=MARS-1#me', origin: 'https://ar-vet.web.app', pathname: '/index.html' },
        navigator: { userAgent: 'TestBrowser/1.0' },
        localStorage: local,
        sessionStorage: session,
        console: { warn: (m) => warnings.push(m) },
        setTimeout: (fn) => timers.push(fn),
        URL,
        Date,
        JSON,
    };
    window.addEventListener = (t, fn) => { listeners['win:' + t] = fn; };
    if (reporter) window.MarsvetErrorReporting = reporter;
    vm.createContext(ctx);
    vm.runInContext(read(resolve(app, 'js/csp-report.js')), ctx);
    return {
        api: window.MarsvetCspReport,
        fire: (e) => listeners['doc:securitypolicyviolation'](e),
        load: () => { listeners['win:load'](); while (timers.length) timers.shift()(); },
        flushTimers: () => { while (timers.length) timers.shift()(); },
        local, session, warnings,
    };
}

const VIOLATION = {
    effectiveDirective: 'script-src-attr',
    violatedDirective: 'script-src-attr',
    blockedURI: 'inline',
    sourceFile: 'https://ar-vet.web.app/js/pages/hub/controller.js?v=3#x',
    lineNumber: 120,
    columnNumber: 7,
    disposition: 'enforce',
    sample: 'mcSelectClass("Ms Smith\'s class")',
};

test('the reporter sends the directive, the blocked origin and the file and line, and nothing personal', () => {
    const sent = [];
    const r = loadReporter({ reporter: { reportCsp: (message, stack) => sent.push({ message, stack }) } });
    r.fire(VIOLATION);
    r.fire({ ...VIOLATION, effectiveDirective: 'script-src-elem', blockedURI: 'https://evil.example/x.js?token=secret', lineNumber: 3 });
    assert.deepEqual(sent, [
        { message: 'CSP script-src-attr blocked inline (enforced)', stack: 'https://ar-vet.web.app/js/pages/hub/controller.js:120:7' },
        { message: 'CSP script-src-elem blocked https://evil.example (enforced)', stack: 'https://ar-vet.web.app/js/pages/hub/controller.js:3:7' },
    ]);
    const all = JSON.stringify(sent);
    assert.ok(!all.includes('Smith'), 'no code sample');
    assert.ok(!all.includes('token') && !all.includes('?') && !all.includes('#'), 'no query string, no fragment');
});

test('the reporter sends each violation once, at most five a page, once a day per tab, and skips extensions', () => {
    const sent = [];
    const r = loadReporter({ reporter: { reportCsp: (m) => sent.push(m) } });
    r.fire(VIOLATION);
    r.fire(VIOLATION);
    assert.equal(sent.length, 1, 'the same violation twice is one report');
    r.fire({ ...VIOLATION, sourceFile: 'chrome-extension://abc/inject.js' });
    assert.equal(sent.length, 1, 'an extension\'s violation is not the app\'s');
    for (let line = 1; line <= 10; line++) r.fire({ ...VIOLATION, lineNumber: line });
    assert.equal(sent.length, 5, 'five reports a page load at most');
    // A new page load in the same tab: what was sent today is not sent again.
    const again = [];
    const r2 = loadReporter({ reporter: { reportCsp: (m) => again.push(m) } });
    for (const [k, v] of r.session.map) r2.session.setItem(k, v);
    r2.fire(VIOLATION);
    assert.equal(again.length, 0, 'once a day per tab');
    r2.fire({ ...VIOLATION, lineNumber: 999 });
    assert.equal(again.length, 1);
});

test('the reporter never throws, whatever the event holds', () => {
    const r = loadReporter({ reporter: { reportCsp: () => { throw new Error('reporter down'); } } });
    for (const e of [{}, { blockedURI: null, sourceFile: undefined, lineNumber: 'x' }, { effectiveDirective: 'x'.repeat(5000), blockedURI: '%%%' },
        { blockedURI: 'data:text/html,<script>', sourceFile: 'about:blank' }, { blockedURI: 'eval', disposition: 'report' }]) {
        assert.doesNotThrow(() => r.fire(e));
    }
    const d = r.api.describe({ blockedURI: 'eval', disposition: 'report', effectiveDirective: 'script-src' });
    assert.equal(d.message, 'CSP script-src blocked eval (report-only)');
    assert.equal(r.api.describe({ blockedURI: 'data:text/html,<b>hi</b>' }).message.includes('<b>'), false, 'a data: URL is only its scheme');
});

test('a page without the error reporter buffers the report for a consented student only, in the client_errors shape', () => {
    const consented = loadReporter({ consent: { dataCollection: true } });
    consented.fire(VIOLATION);
    consented.load();
    const queue = JSON.parse(consented.local.getItem('marsvet_error_queue'));
    assert.equal(queue.length, 1);
    const p = queue[0];
    // firestore.rules, client_errors: the keys it allows, within its caps.
    const ALLOWED = ['message', 'stack', 'url', 'userAgent', 'timestamp', 'sessionId', 'teacherUid', 'language', 'errorType', 'appVersion'];
    assert.ok(Object.keys(p).every((k) => ALLOWED.includes(k)), Object.keys(p).join(', '));
    assert.equal(p.errorType, 'csp-violation');
    assert.equal(p.appVersion, '2027-01-12T08:00:00Z-abc1234', 'the build stamped on the page');
    assert.equal(p.url, 'https://ar-vet.web.app/index.html', 'the page without its query string or fragment');
    assert.ok(!('sessionId' in p) && !('teacherUid' in p), 'no session id, no teacher id');
    assert.ok(p.message.length <= 2048 && p.stack.length <= 8192 && p.url.length <= 1024 && p.timestamp.length <= 64);
    assert.ok(p.language.length <= 16 && p.errorType.length <= 64 && p.appVersion.length <= 64 && p.userAgent.length <= 1024);
    const rules = read(resolve(repo, 'firestore.rules'));
    const block = rules.slice(rules.indexOf('match /client_errors/{errorId}'), rules.indexOf('allow update, delete: if false;', rules.indexOf('match /client_errors/{errorId}')));
    for (const k of ALLOWED) assert.ok(block.includes(`'${k}'`), `the rules still allow ${k}`);

    for (const opts of [{}, { consent: { dataCollection: false } }, { consent: { dataCollection: true, declined: true } },
        { consent: { dataCollection: true }, guest: true }]) {
        const r = loadReporter(opts);
        r.fire(VIOLATION);
        r.load();
        assert.equal(r.local.getItem('marsvet_error_queue'), null, `nothing kept for ${JSON.stringify(opts)}`);
    }
});

test('the error reporter files a CSP report without the session or teacher id, under its own cap', () => {
    const src = read(resolve(app, 'js/error-reporting.js'));
    const fn = src.slice(src.indexOf('function reportCspViolation('), src.indexOf('\n    }\n', src.indexOf('function reportCspViolation(')));
    assert.match(fn, /if \(reportedThisSession >= SESSION_CAP\) return;/);
    assert.match(fn, /buildPayload\('csp-violation', message, stack\)/);
    assert.match(fn, /delete payload\.sessionId;/);
    assert.match(fn, /delete payload\.teacherUid;/);
    assert.match(fn, /send\(payload\);/, 'through the same consent, guest and Do Not Track gates as every report');
    assert.match(src, /reportCsp: function \(message, stack\) \{\s*reportCspViolation\(message, stack \|\| ''\);\s*\}/);
});
