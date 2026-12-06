/**
 * An unreachable Google Fonts request froze five pages solid.
 *
 * scene-viewer.html, hub.html, student-progress.html, student-login.html and
 * teacher-login.html each opened their <style> block with:
 *
 *     @import url('https://fonts.googleapis.com/css2?family=Commissioner…');
 *
 * A CSS @import is render-blocking AND script-blocking — while it is pending
 * the parser will not execute any script. So when fonts.googleapis.com was
 * slow or unreachable the page sat in readyState "loading" indefinitely, with
 * every one of its own functions never defined and every control dead.
 *
 * Measured by walking the student app to the AR view and waiting:
 *
 *   before: readyState "loading" at 12s; goBackSmart, goToReport, navLocation,
 *           toggleLanguage and Findings ALL undefined; the ← Back button threw
 *           "goBackSmart is not defined"; the scene stuck on "Loading…"
 *   after : readyState "interactive"; all five defined; Back returns to
 *           index.html?resume=ar; the scene renders its real content —
 *           WITH THE FONT REQUEST STILL HANGING at 11.5s
 *
 * That last detail is the point: the font may never arrive and the page is
 * fully usable anyway.
 *
 * A hanging font is not a hypothetical for the project. EU schools commonly block
 * Google Fonts on GDPR grounds, and a classroom wifi is exactly where a
 * third-party request stalls rather than failing fast.
 *
 * The count was wrong at first, and the correction is the lesson. Six HTML
 * files carried the @import, and fixing them left index.html — the student
 * entry point — still freezing, because app-styles.css imported one too. An
 * HTML-only sweep cannot see a stylesheet, and neither could the first version
 * of the suite. The e2e third-party-outage spec found it by hanging the font
 * request and watching which pages never reached readyState "interactive",
 * which is why that spec exists alongside the assertions here rather than
 * instead of them: the suite pins the remedies it knows about, and that one
 * catches the ones nobody thought of.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PAGES = [
    'ar-app/scene-viewer.html',
    'ar-app/hub.html',
    'ar-app/student-progress.html',
    'ar-app/student-login.html',
    'ar-app/teacher-login.html',
    'ar-app/analytics/teacher-dashboard.html',
];
const ALL_HTML = [...PAGES, 'ar-app/index.html', 'ar-app/offline.html', 'ar-app/demo.html',
    'ar-app/research-questionnaire.html', 'ar-app/teacher-dashboard/index.html',
    'ar-app/analytics/teacher-dashboard.html'];

// Stylesheets count too — and they are where the first sweep went wrong.
//
// Fixing the six HTML files left app-styles.css and dashboard.css still
// carrying the @import, so index.html — which has no font reference of its own
// and which looked immune — went on freezing through its stylesheet. An
// HTML-only check could never see it. The e2e third-party-outage spec did.
const CSS = [
    'ar-app/app-styles.css',
    'ar-app/icons.css',
    'ar-app/briefing-v2.css',
    'ar-app/teacher-dashboard/dashboard.css',
    'ar-app/teacher-dashboard/attention.css',
];

test('no page blocks itself on a webfont @import', () => {
    // The defect. @import cannot be made non-blocking, so its presence is
    // sufficient to reintroduce the freeze — in HTML or in CSS.
    const offenders = [...ALL_HTML, ...CSS].filter((f) => {
        let src; try { src = read(f); } catch (e) { return false; }
        return /@import\s+url\(['"]https:\/\/fonts\.googleapis\.com/.test(src);
    });
    assert.deepEqual(offenders, [],
        'a CSS @import blocks script execution — use a non-blocking <link> instead');
});

test('the pages that lost their stylesheet @import kept their fonts', () => {
    // Stripping the import must not silently drop the typeface: the two pages
    // that relied on it need their own non-blocking link.
    for (const f of ['ar-app/index.html', 'ar-app/teacher-dashboard/index.html']) {
        assert.match(read(f), /<link rel="stylesheet" media="print" onload="this\.media='all'" href="https:\/\/fonts\.googleapis\.com/,
            `${f} used to get its font from a stylesheet @import and now needs its own link`);
    }
});

test('every page that wants the webfont loads it without blocking', () => {
    for (const f of PAGES) {
        const src = read(f);
        assert.match(src, /<link rel="stylesheet" media="print" onload="this\.media='all'" href="https:\/\/fonts\.googleapis\.com/,
            `${f} must load the font non-blockingly`);
    }
});

test('the font still arrives for people who can reach it', () => {
    // Non-blocking must not mean never-applied: media="print" is promoted to
    // "all" on load, and a noscript copy covers scripting-disabled browsers.
    for (const f of PAGES) {
        const src = read(f);
        assert.match(src, /onload="this\.media='all'"/, `${f} must promote the stylesheet once loaded`);
        assert.match(src, /<noscript><link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com/,
            `${f} needs a noscript fallback`);
    }
});

test('the font host is preconnected, so the non-blocking path is still fast', () => {
    for (const f of PAGES) {
        assert.match(read(f), /<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>/, f);
    }
});

test('the CSP already allows this — it is not a new exception', () => {
    // style-src must cover fonts.googleapis.com and font-src fonts.gstatic.com,
    // or the "fix" would trade a hang for a blocked stylesheet.
    const fb = read('firebase.json');
    assert.match(fb, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
    assert.match(fb, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
});

test('text stays readable when the font never arrives', () => {
    // Every page must keep a real fallback stack; 'Commissioner' alone would
    // render in the browser default and undo the design anyway.
    for (const f of PAGES) {
        const src = read(f);
        const bare = src.match(/font-family:\s*'Commissioner'\s*;/g);
        assert.equal(bare, null, `${f} has a font-family with no fallback after 'Commissioner'`);
    }
});

test('index.html — the student entry point — cannot be frozen by a font', () => {
    // index.html looks immune: it has no font reference of its own. It was
    // not — app-styles.css imported one, so it froze through its stylesheet
    // like the rest. It is the single most
    // important page not to freeze, so it gets its own assertion in both
    // directions.
    const src = read('ar-app/index.html');
    assert.ok(!/@import\s+url\(['"]https:\/\/fonts\.googleapis\.com/.test(src),
        'no blocking import in the page');
    assert.ok(!/@import\s+url\(['"]https:\/\/fonts\.googleapis\.com/.test(read('ar-app/app-styles.css')),
        'and none in the stylesheet it loads — that is where it hid');
    assert.match(src, /media="print" onload="this\.media='all'"/,
        'the font it does want must stay off the critical path');
});
