/**
 * Login-page and completion-panel polish, four conventions.
 *
 * ── The Google button looks busy ──────────────────────────────────
 *
 * signInWithPopup can take a second to put a window on screen. Each login page
 * disables its button meanwhile, because a second tap makes Firebase answer
 * auth/cancelled-popup-request, which must not surface as nothing at all (student
 * page) or as "Google login failed." (teacher page).
 *
 * ── The teacher page has an error map ─────────────────────────────
 *
 * A BLOCKED popup is both the commonest Google-sign-in failure and the most
 * fixable, so the teacher page gives the specific messages student-login.html
 * gives, not one generic line for every failure except a closed popup.
 *
 * ── The language toggle means one thing on every page ───────────────
 *
 * The convention is app.js's: the label shows the CURRENT language
 * (lang === 'el' ? 'ΕΛ' : 'EN'). paper-survey.html and research-questionnaire
 * follow it, and the ambiguity a bare two-letter code carries is removed by naming
 * the ACTION in the accessible name.
 *
 * ── "Your route" lists the route ────────────────────────────────
 *
 * app.js computes the first three LOCATION NAMES and passes them in; the
 * completion panel renders them, not just a static SVG squiggle gated on the
 * array's truthiness.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const STUDENT = read('ar-app/student-login.html');
const TEACHER = read('ar-app/teacher-login.html');
const APP = read('ar-app/app.js');
const MS = read('ar-app/js/ms-states.js');
const CSS = read('ar-app/app-styles.css');
const I18N = read('ar-app/js/login-i18n.js');
const PAPER = read('ar-app/paper-survey.html');
const QUEST = read('ar-app/research-questionnaire.html');


/**
 * A page's handleGoogleLogin body, brace-matched.
 *
 * NOT a byte window. An earlier version of the test file used
 * `src.slice(at, at + 5000)` and the student handler is longer than that, so
 * the "always released" assertion was reading a slice that ended inside the
 * finally block's own comment. Brace-matching removes that failure mode.
 */
function googleHandler(src) {
    const at = src.indexOf('async function handleGoogleLogin()');
    assert.notEqual(at, -1, 'the handler was renamed');
    let depth = 0, i = src.indexOf('{', at), inStr = null, inLine = false, inBlock = false;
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
    assert.equal(depth, 0, 'handleGoogleLogin braces did not balance');
    const body = src.slice(at, i + 1);
    assert.ok(body.length > 400, 'the extracted handler is suspiciously short');
    return body;
}

// ---------------------------------------------------------------------------
// The button says it is working.
// ---------------------------------------------------------------------------

for (const [name, src] of [['student', STUDENT], ['teacher', TEACHER]]) {
    test(`the ${name} Google button locks while the popup opens`, () => {
        const body = googleHandler(src);
        assert.match(body, /gBtn\.disabled = true;/);
        assert.match(body, /setAttribute\('aria-busy', 'true'\)/);
        assert.match(body, /gBtn\.textContent = /, 'and says what it is doing');
    });

    test(`the ${name} button is always released`, () => {
        // A button left disabled after a blocked popup strands the very user
        // who only needs to allow popups and press it again.
        const body = googleHandler(src);
        assert.match(body, /\} finally \{/);
        const fin = body.slice(body.indexOf('} finally {'));
        assert.match(fin, /gBtn\.disabled = false;/);
        assert.match(fin, /removeAttribute\('aria-busy'\)/);
    });

    test(`the ${name} button is addressable`, () => {
        assert.match(src, /id="google-login-btn"/);
    });
}

// ---------------------------------------------------------------------------
// The teacher is told which failure it was.
// ---------------------------------------------------------------------------

test('a blocked popup gets its own message', () => {
    // Not one generic line for every failure but a closed popup.
        const body = googleHandler(TEACHER);
    assert.match(body, /'auth\/popup-blocked':/);
    assert.match(body, /teacher\.alert\.popupBlocked/);
});

test('and the generic line survives as the fallback', () => {
    // Naming three codes does not mean the fourth should say nothing.
        const body = googleHandler(TEACHER);
    assert.match(body, /messages\[error\.code\] \|\| tT\('teacher\.alert\.googleFailed'/);
});

test('a cancelled popup is silent, like a closed one', () => {
    // auth/cancelled-popup-request is the user's OWN second tap. Showing a red
    // banner for it is the app blaming them for its dead-looking button —
    // which is exactly the pair the fix fixes.
        const body = googleHandler(TEACHER);
    assert.match(body, /auth\/cancelled-popup-request/);
    assert.match(body, /QUIET/);
});

test('every new teacher message ships EN and EL', () => {
    for (const key of ['teacher.alert.popupBlocked', 'teacher.alert.accountExistsDiffCred',
                       'teacher.alert.networkFailed', 'teacher.alert.googleBusy']) {
        const at = TEACHER.indexOf(`'${key}': {`);
        assert.notEqual(at, -1, key + ' is not defined');
        const entry = TEACHER.slice(at, at + 500);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek');
        assert.match(entry, /[Ͱ-Ͽ]/, key + "'s Greek is not Greek");
    }
});

test('the student busy label ships EN and EL', () => {
    const at = I18N.indexOf("'auth.googleBusy'");
    assert.notEqual(at, -1);
    const entry = I18N.slice(at, at + 200);
    assert.match(entry, /en: '/);
    assert.match(entry, /el: '/);
});

test('the student page keeps the messages it already had', () => {
    // The row adds to the teacher page; it must not disturb the page it
    // copied from.
    assert.match(STUDENT, /'auth\/popup-blocked': joinI18n\('auth\.err\.popupBlocked'/);
});

// ---------------------------------------------------------------------------
// One convention, and an unambiguous accessible name.
// ---------------------------------------------------------------------------

// Every student page shows the SAME switch, «ΕΛ | EN»: both
// options, the one in use marked (aria-pressed), each named in its own
// language (js/lang-switch.js). A single code, current or destination, read
// either way; showing both options removes the question. Still one
// convention across the app and the two kiosk pages, and still a name that
// says what each control does — now per option.
test('app.js marks the language in use on the shared switch', () => {
    const at = APP.indexOf('function updateLanguageToggleUI(lang) {');
    const body = APP.slice(at, APP.indexOf('\n}', at));
    assert.match(body, /window\.MarsvetLangSwitch\.paint\(lang\)/);
    assert.ok(!/'ΕΛ' : 'EN'/.test(body), 'no single-code label any more');
});

for (const [name, src] of [['paper-survey', PAPER], ['research-questionnaire', QUEST]]) {
    test(`${name} carries the same «ΕΛ | EN» switch`, () => {
        assert.match(src, /<script src="js\/lang-switch\.js"><\/script>/);
        assert.match(src, /class="mv-lang-switch" id="lang-toggle" role="group"/);
        assert.match(src, /data-lang="el" lang="el" aria-label="Ελληνικά"[^>]*>ΕΛ<\/button>/);
        assert.match(src, /data-lang="en" lang="en" aria-label="English"[^>]*>EN<\/button>/);
        assert.match(src, /window\.MarsvetLangSwitch\.paint\(lang\)/);
    });

    test(`${name}'s first paint already matches`, () => {
        // Both pages ship <html lang="el">, so before any script runs the
        // Greek option must already be the one marked as in use.
        assert.match(src, /<html lang="el">/);
        assert.match(src, /data-lang="el" lang="el" aria-label="Ελληνικά" aria-pressed="true"/);
        assert.match(src, /data-lang="en" lang="en" aria-label="English" aria-pressed="false"/);
    });
}

// ---------------------------------------------------------------------------
// The route panel shows the route.
// ---------------------------------------------------------------------------

test('the caller still computes real location names', () => {
    // The premise. If the route ever stops being names, the panel below is wrong
    // in a new way.
    const at = APP.indexOf('const route = (this.currentScenario.locations || [])');
    assert.notEqual(at, -1, 'the route builder moved');
    const body = APP.slice(at, at + 300);
    assert.match(body, /\.slice\(0, 3\)/);
    assert.match(body, /this\.getText\(loc\.name\)/);
});

test('and the panel now renders them', () => {
    // opts.route must be rendered, not only used as `&& opts.route.length` to gate
    // a static SVG.
    const at = MS.indexOf('ms-completion-route-stops');
    assert.notEqual(at, -1, 'the stop list is missing');
    const body = MS.slice(at - 200, at + 400);
    assert.match(body, /opts\.route\.map\(/);
    assert.match(body, /escapeHtml\(stop\)/, 'a location name is authored content');
});

test('the decorative SVG stays aria-hidden', () => {
    // It is the visual thread, not the information. The names are what a
    // screen reader should get. (Drawn by routeSvg, one stop per station.)
    const at = MS.indexOf('function routeSvg(');
    assert.notEqual(at, -1, 'the route line moved');
    const body = MS.slice(at, MS.indexOf('function showCompletionScreen(', at));
    assert.match(body, /<svg class="ms-completion-route-line"[^`]*aria-hidden="true"/);
    assert.match(MS, /\$\{routeSvg\(opts\.route\.length\)\}/);
});

test('an empty route still renders nothing', () => {
    // The truthiness gate keeps an empty route from rendering.
    assert.match(MS, /\$\{opts\.route && opts\.route\.length \?/);
});

test('the stops are styled as an ordered walk', () => {
    assert.match(CSS, /\.ms-completion-route-stops \{/);
    assert.match(CSS, /counter-reset: route-stop;/);
    assert.match(CSS, /counter-increment: route-stop;/);
    // No trailing arrow after the final stop.
    assert.match(CSS, /\.ms-completion-route-stops li:not\(:last-child\)::after/);
});
