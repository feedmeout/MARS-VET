/**
 * Two defects on the first screen a rostered student ever uses.
 *
 * A student who accepts consent (rather than continuing as a guest) lands on
 * Team Setup. If they are the first of their team here, showTeamSizeSelector
 * offers "3 Students" / "4 Students (Standard)" and a primary button, "Create
 * Team & Join as Captain".
 *
 * 1. THE BUTTON IS DISABLED AND NOTHING SAYS WHY. It renders disabled and is
 *    enabled only by a radio 'change'; no size is pre-selected. So the first
 *    thing a captain sees is a prominent greyed-out primary button, for a
 *    reason stated nowhere on screen, before they have done anything wrong.
 *    Picking either size enables it instantly — they are one unmentioned
 *    click away the whole time. Same defect as the greyed "Next" that never
 *    mentioned the writing task, on an even earlier screen.
 *
 * 2. THE PANEL NEVER FOLLOWED THE LANGUAGE TOGGLE. It is built once with
 *    innerHTML from i18nT and never read again, so it kept whatever language
 *    was active when the team was verified. Measured with the app in Greek:
 *
 *      lang "el" → button "Create Team & Join as Captain",
 *                  sizes "3 Students" / "4 Students (Standard)"
 *
 *    Every one of those strings HAS a Greek translation that resolves
 *    correctly when asked for — the panel simply never asked again. The research is a
 *    Greek VET study; the students are Greek speakers, and the panel is the first
 *    interaction they have.
 *
 *    It went unnoticed because a walkthrough in Greek takes the GUEST path,
 *    which skips the team panel entirely.
 *
 * After: lang "el" gives "Δημιουργία Ομάδας & Είσοδος ως Αρχηγός",
 * "3 Μαθητές" / "4 Μαθητές (Κανονικό)", and a Greek hint — with a size the
 * captain had already chosen still selected and the button still enabled.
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
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');
const I18N = readFileSync(resolve(repo, 'ar-app', 'js', 'login-i18n.js'), 'utf8');

const SELECTOR = (() => {
    const at = APP.indexOf('showTeamSizeSelector(team) {');
    assert.notEqual(at, -1, 'showTeamSizeSelector not found — renamed?');
    // Wide enough to reach the radio 'change' handler, which sits after the
    // markup — a window that stops short of it silently tests nothing.
    return APP.slice(at, APP.indexOf('// Handle confirm button', at));
})();
const RETRANS = (() => {
    const at = APP.indexOf('_retranslateTeamSizePanel() {');
    assert.notEqual(at, -1, '_retranslateTeamSizePanel not found — renamed?');
    return APP.slice(at, APP.indexOf('\n    }', at));
})();

test('the disabled Create button explains itself', () => {
    assert.match(SELECTOR, /id="team-size-hint"/, 'a hint element must be rendered');
    assert.match(SELECTOR, /onboard\.size\.pickFirst/, 'and its text must come from a translated key');
});

test('the hint clears once a size is chosen', () => {
    // It must not nag someone who has already understood it.
    const handler = SELECTOR.slice(SELECTOR.indexOf("querySelectorAll('input[name=\"team-size\"]')"));
    assert.match(handler, /confirm-team-size-btn'\)\.disabled = false;/);
    assert.match(handler, /team-size-hint[\s\S]*?display = 'none'/, 'the hint must hide on change');
});

test('the hint is announced to assistive tech', () => {
    assert.match(SELECTOR, /id="team-size-hint" role="status"/);
});

test('the panel can be re-stamped in a new language', () => {
    assert.ok(RETRANS.length > 0);
    assert.match(RETRANS, /onboard\.size\.\$\{opt\.value\}\.label/, 'size labels must be re-read');
    assert.match(RETRANS, /onboard\.size\.\$\{opt\.value\}\.desc/, 'and their descriptions');
    assert.match(RETRANS, /onboard\.captainCreateBtn/, 'and the button');
    assert.match(RETRANS, /onboard\.size\.pickFirst/, 'and the hint');
});

test('switching language actually calls it', () => {
    // The re-stamp is useless if setLanguage does not reach it — which is
    // exactly the state the panel was in before.
    const at = APP.indexOf('setLanguage(lang) {');
    const body = APP.slice(at, APP.indexOf('updateLanguageToggleUI(lang);', at));
    assert.match(body, /this\._retranslateTeamSizePanel\(\);/);
});

test('re-stamping preserves a size the captain already picked', () => {
    // Rebuilding the panel would clear the selection and silently re-disable
    // the button. Verified in a browser: value "3" still checked, button
    // still enabled, hint still hidden after the toggle.
    assert.ok(!/innerHTML\s*=/.test(RETRANS),
        're-stamp must not rebuild the panel — that would clear the chosen size');
    assert.match(RETRANS, /textContent =/, 'it should set text in place');
});

test('re-stamping never touches the hint’s visibility', () => {
    // Visibility tracks whether a size is chosen; language has nothing to do
    // with it, and conflating them would make the hint reappear on a toggle.
    const hintPart = RETRANS.slice(RETRANS.indexOf('team-size-hint'));
    assert.ok(!/style\.display/.test(hintPart),
        'the language re-stamp must not change whether the hint is shown');
});

test('the descriptions needed for re-stamping are kept', () => {
    assert.match(SELECTOR, /this\._lastSizeDescriptions = sizeDescriptions;/);
    assert.match(RETRANS, /this\._lastSizeDescriptions/);
    assert.match(RETRANS, /if \(!Array\.isArray\(descs\)\) return;/, 'and guarded when absent');
});

test('the new hint string exists in both languages', () => {
    assert.match(I18N, /'onboard\.size\.pickFirst':/);
    assert.match(I18N, /Διάλεξε μέγεθος ομάδας/);
});
