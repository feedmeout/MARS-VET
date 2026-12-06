/**
 * A minimum text size, scaled to the viewport, guards small-screen
 * readability on every learner page.
 *
 * Manuscript: "a minimum text size scaled to the viewport guards small-screen
 * readability". What the tree had instead: the root was `100% * font-scale`
 * (it never read the viewport); `@media (max-width: 480px)` SHRANK the guide
 * text and the AR control labels; the role briefing (briefing-v2.css) and the
 * Inspection Findings card were fixed px from 9 to 12.5, outside the text-size
 * control; the scene viewer never applied the student's stored
 * marsvet-font-scale; and the on-scene overlay clamps bottomed out at 7 px.
 *
 * Pinned here:
 *   1. the root of the student app and the scene viewer is
 *      clamp(1rem, 0.94rem + 0.3vw, 1.125rem) x the text-size control, and
 *      the clamp never resolves below 16 px at any width;
 *   2. no learner-facing font size resolves below 12 px (0.75rem at the
 *      default scale) in any stylesheet, <style> block, static style
 *      attribute, or CSS string in a script of a learner page; on-scene
 *      overlay labels (js/ar-overlay.js) hold an 11 px floor;
 *   3. the 480 px query no longer shrinks the guide text or the AR control
 *      labels;
 *   4. the scene viewer applies marsvet-font-scale the way index.html does
 *      (executed in node:vm against a stub localStorage).
 *
 * The resolver reads px as px, rem and em as 16 px per unit (em compounding
 * is not modelled: an em size is judged against a 16 px parent), clamp() by
 * its minimum and max() by its largest resolvable term, var() through the
 * custom properties declared in the same source. A value it cannot resolve
 * (calc() of a variable, inherit) is not judged.
 *
 * Fails against the unmodified tree: 5 of 6 (case 6 checks the resolver
 * itself). Case 2 listed some seventy declarations under the floor there.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const AR = resolve(repo, 'ar-app');
const read = (rel) => readFileSync(resolve(AR, rel), 'utf8');

const FLOOR_PX = 12;          // 0.75rem at the default scale
const SCENE_FLOOR_PX = 11;    // labels drawn on the AR scene itself
const OVERLAY = 'js/ar-overlay.js';

/** Every page a learner opens. */
const PAGES = ['index.html', 'scene-viewer.html', 'student-progress.html', 'student-login.html',
    'research-questionnaire.html', 'paper-survey.html', 'offline.html'];

// ── source extraction ──────────────────────────────────────────────────────
const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
/** JS without comments, quote-aware (a `//` inside a string survives). */
function stripJs(src) {
    let out = '', i = 0, inStr = null;
    while (i < src.length) {
        const c = src[i], n = src[i + 1];
        if (inStr) {
            out += c;
            if (c === '\\') { out += n || ''; i += 2; continue; }
            if (c === inStr) inStr = null;
            i++; continue;
        }
        if (c === '/' && n === '/') { const e = src.indexOf('\n', i); i = e === -1 ? src.length : e; continue; }
        if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); i = e === -1 ? src.length : e + 2; continue; }
        if (c === '"' || c === "'" || c === '`') inStr = c;
        out += c; i++;
    }
    return out;
}
const stripHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, ' ');

/** [{ label, text, kind: 'css' | 'js' }] for one page, own files deduplicated by the caller. */
function sourcesOf(page) {
    const html = stripHtmlComments(read(page));
    const out = [];
    for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)) {
        if (/^https?:/.test(m[1])) continue;
        out.push({ label: m[1], file: m[1], kind: 'css' });
    }
    let n = 0;
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) {
        out.push({ label: `${page} <style> #${++n}`, text: m[1], kind: 'css' });
    }
    const markup = html.replace(/<script\b[\s\S]*?<\/script>/g, ' ').replace(/<style\b[\s\S]*?<\/style>/g, ' ');
    const attrs = [...markup.matchAll(/\sstyle="([^"]*)"/g)].map((m) => m[1]).join(';\n');
    if (attrs) out.push({ label: `${page} style=""`, text: attrs, kind: 'css' });
    n = 0;
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
        const src = /\bsrc="([^"]+)"/.exec(m[1]);
        if (!src) { out.push({ label: `${page} <script> #${++n}`, text: m[2], kind: 'js' }); continue; }
        const file = src[1];
        // Data, not presentation: the scenario catalogue and the per-scene configs.
        if (/^https?:|^vendor\/|^scenarios-|^js\/ar-scenes\//.test(file)) continue;
        out.push({ label: file, file, kind: 'js' });
    }
    return out;
}

/** Every distinct learner source, CSS text ready to scan. */
function learnerSources() {
    const seen = new Set(), out = [];
    for (const page of PAGES) {
        for (const s of sourcesOf(page)) {
            const key = s.file || s.label;
            if (seen.has(key)) continue;
            seen.add(key);
            if (s.file) {
                assert.ok(existsSync(resolve(AR, s.file)), `${page} loads ${s.file}, which must exist`);
                s.text = read(s.file);
            }
            s.text = s.kind === 'css' ? stripCss(s.text) : stripJs(s.text);
            out.push(s);
        }
    }
    return out;
}

// ── value resolution ───────────────────────────────────────────────────────
function customProps(text) {
    const vars = {};
    for (const m of text.matchAll(/(--[\w-]+)\s*:\s*([^;}{]+)/g)) if (!(m[1] in vars)) vars[m[1]] = m[2].trim();
    return vars;
}
/** Split a function's argument list on top-level commas. */
function args(inner) {
    const out = []; let depth = 0, cur = '';
    for (const c of inner) {
        if (c === '(') depth++;
        if (c === ')') depth--;
        if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
        cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim());
}
const KEYWORDS = { 'xx-small': 9, 'x-small': 10, small: 13, smaller: 13.3, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, larger: 19.2 };
/** The smallest px the value can render at (16 px root, 320 px viewport), or null when unresolvable. */
function minPx(raw, vars, depth = 0) {
    const v = String(raw).replace(/!important/, '').trim();
    if (depth > 8 || !v) return null;
    let m;
    if ((m = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/.exec(v))) {
        if (vars[m[1]] != null) return minPx(vars[m[1]], vars, depth + 1);
        return m[2] != null ? minPx(m[2], vars, depth + 1) : null;
    }
    if ((m = /^(clamp|max|min)\(([\s\S]*)\)$/.exec(v))) {
        const parts = args(m[2]).map((a) => minPx(a, vars, depth + 1));
        if (m[1] === 'clamp') return parts[0];
        const known = parts.filter((x) => x != null);
        if (!known.length) return null;
        return m[1] === 'max' ? Math.max(...known) : (known.length === parts.length ? Math.min(...known) : null);
    }
    if ((m = /^(-?[\d.]+)(px|rem|em|%|vw)$/.exec(v))) {
        const n = Number(m[1]);
        if (n === 0) return null;                       // deliberately hidden text
        return { px: n, rem: n * 16, em: n * 16, '%': n / 100 * 16, vw: n * 3.2 }[m[2]];
    }
    if (v in KEYWORDS) return KEYWORDS[v];
    return null;                                        // calc(), inherit, …
}

/** Every font size declared in the text: font-size and the font shorthand. */
function fontSizes(text) {
    const out = [];
    const line = (i) => text.slice(0, i).split('\n').length;
    for (const m of text.matchAll(/(?<![\w-])font-size\s*:\s*([^;}"'`\n]+)/g)) {
        out.push({ value: m[1].trim(), line: line(m.index) });
    }
    for (const m of text.matchAll(/(?<![\w-])font\s*:\s*([^;}"'`\n]+)/g)) {
        // The size is the first token with a unit or a sizing function; it may
        // carry a /line-height.
        const tok = /(?:^|\s)((?:clamp|max|min|var)\([^/]*?\)(?=\s*\/|\s|$)|-?[\d.]+(?:px|rem|em|%)|(?:xx?-)?small|smaller)(?=\s*\/|\s|$)/.exec(m[1]);
        if (tok) out.push({ value: tok[1].trim(), line: line(m.index), shorthand: true });
    }
    return out;
}

function violations() {
    const bad = [];
    for (const s of learnerSources()) {
        const vars = customProps(s.text);
        const floor = s.file === OVERLAY ? SCENE_FLOOR_PX : FLOOR_PX;
        for (const d of fontSizes(s.text)) {
            const px = minPx(d.value, vars);
            if (px != null && px < floor - 1e-9) bad.push(`${s.label}:${d.line}  ${d.value}  (${+px.toFixed(2)}px < ${floor}px)`);
        }
    }
    return bad;
}

// ── 1. the root ────────────────────────────────────────────────────────────
const ROOT_RULE = 'font-size: calc(clamp(1rem, 0.94rem + 0.3vw, 1.125rem) * var(--font-scale, 1));';

test('case 1: the student app and the scene viewer scale the root with the viewport, never below 1rem', () => {
    const appCss = stripCss(read('app-styles.css'));
    assert.match(appCss, new RegExp('html \\{\\s*' + ROOT_RULE.replace(/[()*.+]/g, '\\$&') + '\\s*\\}'),
        'app-styles.css html rule');
    const sv = stripCss(read('scene-viewer.html'));
    assert.ok(sv.includes('html { ' + ROOT_RULE + ' }'), 'scene-viewer.html html rule');
    assert.match(sv, /html\[data-font-scale="1\.25"\] \{ --font-scale: 1\.25; \}/);
    assert.match(sv, /html\[data-font-scale="1\.5"\] \{ --font-scale: 1\.5; \}/);
    // The clamp itself: 16 px default size, viewport in px.
    const root = (w) => Math.min(18, Math.max(16, 0.94 * 16 + 0.003 * w));
    for (const w of [280, 320, 360, 390, 414]) assert.ok(root(w) >= 16, `>= 16px at ${w}`);
    assert.ok(root(768) > root(390), 'grows with the viewport');
    assert.equal(root(1440), 18, 'capped at 1.125rem');
});

// ── 2. the floor ───────────────────────────────────────────────────────────
test('case 2: no learner-facing font size resolves below 12px (11px for labels on the scene)', () => {
    const bad = violations();
    assert.deepEqual(bad, [], 'font sizes under the floor:\n  ' + bad.join('\n  '));
});

// ── 3. no shrink at 480 px ─────────────────────────────────────────────────
test('case 3: the 480px query keeps the guide text and the AR control labels at size', () => {
    const css = stripCss(read('app-styles.css'));
    for (const m of css.matchAll(/@media\s*\(max-width:\s*480px\)\s*\{/g)) {
        let i = m.index + m[0].length, depth = 1;
        for (; i < css.length && depth; i++) { if (css[i] === '{') depth++; else if (css[i] === '}') depth--; }
        const block = css.slice(m.index, i);
        for (const sel of ['.guide-bubble p', '.ar-control-btn span:last-child', '.ms-unlock-seal']) {
            const at = block.indexOf(sel + ' {');
            if (at === -1) continue;
            const rule = block.slice(at, block.indexOf('}', at));
            assert.doesNotMatch(rule, /font-size/, `${sel} must not shrink inside the 480px query`);
        }
    }
});

// ── 4. the stored text-size choice reaches the scene viewer ────────────────
function fontScaleScript() {
    const html = read('scene-viewer.html');
    const block = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1])
        .find((s) => s.includes("'marsvet-font-scale'"));
    assert.ok(block, 'scene-viewer.html carries an inline script reading marsvet-font-scale');
    return block;
}
function applyScale(stored, { throws = false } = {}) {
    const attrs = {};
    const ctx = {
        localStorage: { getItem: (k) => { if (throws) throw new Error('blocked'); return k === 'marsvet-font-scale' ? stored : null; } },
        document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
    };
    vm.createContext(ctx);
    vm.runInContext(fontScaleScript(), ctx);
    return attrs['data-font-scale'];
}

test('case 4: the scene viewer applies the stored marsvet-font-scale, like index.html', () => {
    assert.equal(applyScale('1.5'), '1.5');
    assert.equal(applyScale('1.25'), '1.25');
    assert.equal(applyScale(null), '1', 'nothing stored → 100%');
    assert.equal(applyScale('9'), '1', 'only the three steps the control offers');
    assert.equal(applyScale('1.5', { throws: true }), '1', 'blocked storage cannot break the page');
    const html = read('scene-viewer.html');
    const wd = html.indexOf('<script src="js/boot-watchdog.js">');
    const fs = html.indexOf("'marsvet-font-scale'");
    const firstStyle = html.indexOf('<style>');
    assert.ok(wd !== -1 && wd < fs && fs < firstStyle, 'after the watchdog, before the first paint');
    // index.html's own control: same key, same three steps.
    const index = read('index.html');
    assert.match(index, /var ALLOWED = \['1', '1\.25', '1\.5'\];/);
    assert.match(index, /localStorage\.getItem\('marsvet-font-scale'\)/);
});

// ── 5. the overlay floor ───────────────────────────────────────────────────
test('case 5: the on-scene overlay labels hold 11px at a 320px phone width', () => {
    const ov = stripJs(read(OVERLAY));
    const sizes = fontSizes(ov).map((d) => minPx(d.value, {})).filter((x) => x != null);
    assert.ok(sizes.length >= 15, `the overlay's font rules are all seen (${sizes.length})`);
    assert.ok(Math.min(...sizes) >= SCENE_FLOOR_PX, `smallest overlay label ${Math.min(...sizes)}px`);
});

// ── 6. the resolver ────────────────────────────────────────────────────────
test('case 6: the resolver reads the forms the stylesheets use', () => {
    const vars = { '--type-micro': 'max(0.75rem, 0.6875rem)', '--tiny': '0.6rem' };
    assert.equal(minPx('11px', vars), 11);
    assert.equal(minPx('0.72rem', vars), 11.52);
    assert.equal(minPx('max(0.75rem, 0.72rem)', vars), 12);
    assert.equal(minPx('max(0.75rem, 0.7em)', vars), 12);
    assert.equal(minPx('clamp(7px, 2vw, 11px)', vars), 7);
    assert.equal(minPx('var(--type-micro)', vars), 12);
    assert.equal(minPx('var(--tiny)', vars), 9.6);
    assert.equal(minPx('calc(100% * var(--font-scale))', vars), null);
    assert.equal(minPx('inherit', vars), null);
    assert.deepEqual(fontSizes('a{font:700 clamp(7px,2vw,11px)/1.1 "X",sans-serif}').map((d) => d.value), ['clamp(7px,2vw,11px)']);
    assert.deepEqual(fontSizes('a{font:800 10px/1 sans-serif}').map((d) => d.value), ['10px']);
    assert.deepEqual(fontSizes('"<span style=\\"font-size: 0.65em; color: red\\">"').map((d) => d.value), ['0.65em']);
});
