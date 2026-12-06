/**
 * No text under 12 px on the teacher's screens, nor on the cards over the AR
 * scene.
 *
 * What was wrong: the teacher hub, the live dashboard's attention rail and the
 * learning-analytics page wrote text at 0.62-0.74rem (9.9-11.8 px): the
 * class's week chip "W1", "Live", the Teams roster's e-mails and subtitle, the
 * team cards' "READY", the leaderboard's column heads and badge names, the
 * analytics labels ("STUDENTS ACTIVE NOW", "(manual)"), the build badge.
 * Over the AR scene the guide's and the team nudge's lines and the clue
 * card's chips could fall to 11 px. The student pages already hold a 12 px
 * floor (learner-text-floor.test.mjs); the teacher pages had none.
 *
 * How it was seen: the user test of 2 December 2026 (FINDINGS.md B10, p6-47
 * "10-11.8 px text"); the user-test driver counted 256 pieces of text under
 * 12 px on 28 demo screens at 1280 x 800 before the change, 243 at 390 x 844.
 *
 * The fix: every such size is 0.75rem (12 px), or max(0.75rem, its em) where
 * it was relative; px sizes are 12px. The printed sheets the hub builds (the
 * QR sheet, the case mats) keep their paper sizes: they are set in mm for
 * A4 and never shown at those sizes on screen. On the AR scene, the labels
 * drawn on the art keep their 11 px floor (learner-text-floor.test.mjs); the
 * cards over it (the clue card, the guide, the team nudge) are 12 px at least.
 *
 * The resolver reads px as px and rem/em as 16 px a unit, clamp() by its
 * minimum, max() by its largest term, var() within the same source. A value
 * it cannot resolve is not judged.
 *
 * Fails against the unmodified tree: 2 of 2.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const AR = resolve(here, '..', '..', 'ar-app');
const read = (rel) => readFileSync(resolve(AR, rel), 'utf8');
const FLOOR = 12;

/** hub.html without the generators of its printed sheets (paper sizes, in mm for A4). */
function hubOnScreen() {
    let s = read('hub.html');
    for (const [from, to] of [['function printQRs() {', 'function switchMaterialsTab('], ['const CM_CSS = `', 'function getClasses() {']]) {
        const a = s.indexOf(from), b = s.indexOf(to);
        assert.ok(a > 0 && b > a, `the print generator between "${from}" and "${to}" moved: re-point this test`);
        s = s.slice(0, a) + s.slice(b);
    }
    return s;
}

const stripCss = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
function stripJs(src) {
    let out = '', i = 0, inStr = null;
    while (i < src.length) {
        const c = src[i], n = src[i + 1];
        if (inStr) { out += c; if (c === '\\') { out += n || ''; i += 2; continue; } if (c === inStr) inStr = null; i++; continue; }
        if (c === '/' && n === '/') { const e = src.indexOf('\n', i); i = e === -1 ? src.length : e; continue; }
        if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); i = e === -1 ? src.length : e + 2; continue; }
        if (c === '"' || c === "'" || c === '`') inStr = c;
        out += c; i++;
    }
    return out;
}

/** [{ label, text, kind }] of a page: its stylesheets and scripts, <style> blocks, style="" and inline scripts. */
function sourcesOf(page, html) {
    const dir = posix.dirname(page);
    const rel = (f) => posix.normalize(posix.join(dir, f));
    html = html.replace(/<!--[\s\S]*?-->/g, ' ');
    const out = [];
    for (const m of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"$]+)"[^>]*>/g)) {
        if (!/^https?:/.test(m[1])) out.push({ label: rel(m[1]), file: rel(m[1]), kind: 'css' });
    }
    let n = 0;
    for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)) out.push({ label: `${page} <style> #${++n}`, text: m[1], kind: 'css' });
    const markup = html.replace(/<script\b[\s\S]*?<\/script>/g, ' ').replace(/<style\b[\s\S]*?<\/style>/g, ' ');
    out.push({ label: `${page} style=""`, text: [...markup.matchAll(/\sstyle="([^"]*)"/g)].map((m) => m[1]).join(';\n'), kind: 'css' });
    n = 0;
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
        const src = /\bsrc="([^"]+)"/.exec(m[1]);
        if (!src) { out.push({ label: `${page} <script> #${++n}`, text: m[2], kind: 'js' }); continue; }
        if (/^https?:|vendor\/|scenarios-|js\/ar-scenes\//.test(src[1])) continue;
        out.push({ label: rel(src[1]), file: rel(src[1]), kind: 'js' });
    }
    return out;
}

function customProps(text) { const vars = {}; for (const m of text.matchAll(/(--[\w-]+)\s*:\s*([^;}{]+)/g)) if (!(m[1] in vars)) vars[m[1]] = m[2].trim(); return vars; }
function args(inner) { const out = []; let depth = 0, cur = ''; for (const c of inner) { if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; } cur += c; } out.push(cur); return out.map((s) => s.trim()); }
function minPx(raw, vars, depth = 0) {
    const v = String(raw).replace(/!important/, '').trim();
    if (depth > 8 || !v) return null;
    let m;
    if ((m = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]+))?\)$/.exec(v))) return vars[m[1]] != null ? minPx(vars[m[1]], vars, depth + 1) : (m[2] != null ? minPx(m[2], vars, depth + 1) : null);
    if ((m = /^(clamp|max|min)\(([\s\S]*)\)$/.exec(v))) {
        const parts = args(m[2]).map((a) => minPx(a, vars, depth + 1));
        if (m[1] === 'clamp') return parts[0];
        const known = parts.filter((x) => x != null);
        if (!known.length) return null;
        return m[1] === 'max' ? Math.max(...known) : (known.length === parts.length ? Math.min(...known) : null);
    }
    if ((m = /^(-?[\d.]+)(px|rem|em)$/.exec(v))) { const n = Number(m[1]); return n === 0 ? null : (m[2] === 'px' ? n : n * 16); }
    return null;
}
function fontSizes(text) {
    const out = [];
    for (const m of text.matchAll(/(?<![\w-])font-size\s*:\s*([^;}"'`\n]+)/g)) out.push(m[1].trim());
    for (const m of text.matchAll(/(?<![\w-])font\s*:\s*([^;}"'`\n]+)/g)) {
        const tok = /(?:^|\s)((?:clamp|max|min|var)\([^/]*?\)(?=\s*\/|\s|$)|-?[\d.]+(?:px|rem|em))(?=\s*\/|\s|$)/.exec(m[1]);
        if (tok) out.push(tok[1].trim());
    }
    return out;
}

test('no teacher-facing font size resolves below 12 px (the hub, the live dashboard, the analytics page)', () => {
    const bad = [];
    const seen = new Set();
    for (const [page, html] of [['hub.html', hubOnScreen()], ['teacher-dashboard/index.html', read('teacher-dashboard/index.html')], ['analytics/teacher-dashboard.html', read('analytics/teacher-dashboard.html')]]) {
        for (const s of sourcesOf(page, html)) {
            const key = s.file || s.label;
            if (seen.has(key)) continue;
            seen.add(key);
            if (s.file) { assert.ok(existsSync(resolve(AR, s.file)), `${page} loads ${s.file}`); s.text = read(s.file); }
            const text = s.kind === 'css' ? stripCss(s.text) : stripJs(s.text);
            const vars = customProps(text);
            for (const v of fontSizes(text)) {
                const px = minPx(v, vars);
                if (px != null && px < FLOOR - 1e-9) bad.push(`${s.label}: ${v} (${+px.toFixed(2)}px)`);
            }
        }
    }
    assert.deepEqual(bad, [], 'font sizes under 12 px:\n  ' + bad.join('\n  '));
});

test('the cards over the AR scene are 12 px at least; the labels drawn on the art keep 11 px', () => {
    const ov = read('js/ar-overlay.js');
    const rule = (sel) => {
        const at = ov.indexOf(`'${sel}{`);
        assert.notEqual(at, -1, sel);
        return ov.slice(at, ov.indexOf("}'", at));
    };
    for (const sel of ['.arov-callout .n', '.arov-callout .rc', '.arov-callout .vc', '.arov-callout .p1', '.arov-callout .p2', '.arov-callout .s2',
        '.arov-guide .g1', '.arov-guide .g2', '.arov-guide .x', '.arov-collab .c1', '.arov-collab .c2']) {
        const sizes = fontSizes(rule(sel)).map((v) => minPx(v, {}));
        assert.ok(sizes.length && sizes.every((px) => px >= FLOOR), `${sel}: ${sizes.join(', ')} px`);
    }
    // On the art itself, unchanged.
    assert.match(rule('.arov-tag'), /font:700 clamp\(11px,2\.4vw,13px\)/);
});
