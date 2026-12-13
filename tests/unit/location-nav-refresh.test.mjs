/**
 * A student who finished the writing task could not leave the location.
 *
 * Next is disabled while the current location's writing task has no saved response
 * (the companion of the unfinished-report guard) — correct. But that decision was computed ONLY inside
 * renderCurrentLocation, and "Back to Location" is a bare
 * onclick="showScreen('ar-screen')". So the sequence a student actually
 * performs:
 *
 *     open writing task → fill it in → submit → back to location
 *
 * returned to a Next button still carrying its value from before anything was
 * written. On a multi-location scenario that is not cosmetic staleness, it is
 * a hard stop: the work was saved and accepted, and the only ways onward were
 * leaving the scenario entirely or reloading the page.
 *
 * Measured in a browser on hvac-refrigeration-01 (2 locations), driving the
 * real UI — fill, submit, confirm the review modal, back to location:
 *
 *     before: response saved = true, next disabled = true    ← stuck
 *     after : response saved = true, next disabled = false
 *
 * The full journey then completes: loc0 → loc1 → Continue → completion screen.
 *
 * Same shape as the other return-path defects in the app: the entry path
 * computes something the return path never recomputes.
 *
 * The hint is the second half. A disabled button with no reason beside it is
 * indistinguishable from a broken one, and on a phone there is no hover to
 * reveal a title — the same complaint that the waiting room drew when it
 * withheld the scenario list without saying why.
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
const APP = readSource(resolve(repo, 'ar-app', 'app.js'), 'utf8');
const INDEX = readSource(resolve(repo, 'ar-app', 'index.html'), 'utf8');
const I18N = readSource(resolve(repo, 'ar-app', 'js', 'login-i18n.js'), 'utf8');

const NAV = (() => {
    const at = APP.indexOf('_refreshLocationNav() {');
    assert.notEqual(at, -1, '_refreshLocationNav not found — renamed?');
    return APP.slice(at, APP.indexOf('\n    }', at));
})();

test('the nav decision lives in a function, not only inside the render', () => {
    // The whole defect: it was inline in renderCurrentLocation, so nothing
    // else could re-run it.
    assert.ok(NAV.length > 0);
    assert.match(APP, /this\._refreshLocationNav\(\);/, 'the render must call it');
});

test('returning to the location screen recomputes the nav', () => {
    // "Back to Location" is a bare showScreen('ar-screen'); the recompute has
    // to hang off showScreen or it will not happen.
    const show = APP.slice(APP.indexOf('_relocateChromeIntoScreen(screen);') - 1200, APP.indexOf('_relocateChromeIntoScreen(screen);'));
    assert.match(show, /screenId === 'ar-screen'/, 'must detect a return to the location screen');
    assert.match(show, /_refreshLocationNav\(\)/, 'and recompute the nav there');
});

test('the recompute cannot itself break the screen change', () => {
    // showScreen is on every navigation path in the app; a throw here would
    // strand the student far more thoroughly than the bug being fixed.
    const show = APP.slice(APP.indexOf("if (screenId === 'ar-screen')"), APP.indexOf('_relocateChromeIntoScreen(screen);'));
    assert.match(show, /try \{[^}]*_refreshLocationNav\(\)[^}]*\} catch/s);
});

test('Next stays blocked while the report is genuinely missing', () => {
    // The fix must not become a bypass of the unfinished-report guard — walking past a location
    // without writing its report is what that guard exists to stop.
    assert.match(NAV, /!!loc\.writingTask &&/);
    assert.match(NAV, /!this\._resolveLocationResponse\(responses, this\.currentLocationIndex, null\)/);
    assert.match(NAV, /nextBtn\.disabled = isLast \|\| needsReport;/);
});

test('Previous is still disabled only at the first location', () => {
    assert.match(NAV, /prevBtn\.disabled = this\.currentLocationIndex === 0;/);
});

test('the student is told WHY Next is unavailable', () => {
    assert.match(INDEX, /id="next-blocked-hint"/, 'the hint element must exist');
    assert.match(NAV, /ar\.nav\.finishWritingFirst/, 'and be filled from a translated key');
});

test('the hint appears only for the reason a student can act on', () => {
    // Being on the last location is self-evident from the dots; saying
    // "finish your writing task" there would be wrong as well as useless.
    assert.match(NAV, /const show = needsReport && !isLast;/);
    assert.match(NAV, /hint\.style\.display = show \? 'block' : 'none';/);
});

test('the hint is announced, not just drawn', () => {
    // It appears in response to an action, so a screen reader has to hear it.
    const el = INDEX.slice(INDEX.indexOf('id="next-blocked-hint"') - 120, INDEX.indexOf('id="next-blocked-hint"') + 200);
    assert.match(el, /role="status"/);
});

test('the hint is bilingual', () => {
    assert.match(I18N, /'ar\.nav\.finishWritingFirst':/);
    assert.match(I18N, /Τελείωσε την εργασία γραφής αυτού του σταθμού/);
});

test('the recompute is safe to call when nothing is loaded', () => {
    // showScreen('ar-screen') can run before a scenario exists.
    assert.match(NAV, /if \(!scenario \|\| !Array\.isArray\(scenario\.locations\)\) return;/);
    assert.match(NAV, /if \(!prevBtn \|\| !nextBtn\) return;/);
});
