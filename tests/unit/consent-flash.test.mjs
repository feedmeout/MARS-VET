/**
 * The research consent form flashed on every return from the AR view.
 *
 * Reported repeatedly from live use: pressing Back in the scene viewer showed
 * the consent page for about a second before the app settled. Measured in a
 * real browser before the fix, sampling every animation frame from navigation
 * start: visible for ~229ms across 9 painted frames on the way back, and
 * ~300ms on a plain reload.
 *
 * WHY IT KEPT COMING BACK. #consent-screen ships as `class="screen active"` at
 * the top of <body> (index.html:61), and `.screen.active { display: block }`.
 * Everything that swaps it away lives more than a thousand lines further down
 * the document: app.js's checkConsentOnLoad() on DOMContentLoaded, and the
 * login gate's own advancePastConsentIfDecided(). Both race the first paint.
 *
 * Two earlier fixes attacked the flash from inside that race. The first hid the screen
 * at the gate and revealed it after the auth check; the second extended the same
 * treatment to the landing screen. Both narrowed the window; neither could
 * close it, because any code that runs after the element is parsed is still
 * running after it can be painted.
 *
 * The fix moves the decision into <head>, before #consent-screen exists — so
 * there is no window to lose. A student on the AR round trip meets the flash
 * several times a lesson, and re-showing a settled consent decision makes a
 * decision they already made look unsettled.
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
const INDEX = read('ar-app/index.html');
const APP = read('ar-app/app.js');
const CSS = read('ar-app/app-styles.css');

test('the guard runs in <head>, before the consent markup exists', () => {
    // The whole point. A guard placed after the element is a race, which is
    // what the two previous attempts were.
    const headEnd = INDEX.indexOf('</head>');
    const guard = INDEX.indexOf('consent-already-given');
    const markup = INDEX.indexOf('id="consent-screen"');
    assert.notEqual(guard, -1, 'the guard must exist');
    assert.ok(guard < headEnd, 'the guard must be inside <head>');
    assert.ok(headEnd < markup, 'and <head> closes before the consent markup');
});

test('it keys off the same storage the rest of the page trusts', () => {
    const head = INDEX.slice(0, INDEX.indexOf('</head>'));
    assert.match(head, /localStorage\.getItem\('marsvet_research_consent'\)/);
    assert.match(head, /localStorage\.getItem\('marsvet_guest_mode'\)/);
    // And it is the ONLY reader: the gate's hasDecidedConsent() delegates
    // rather than keeping a second copy, so the paint and the logic cannot
    // disagree about who has decided.
    const gate = INDEX.slice(INDEX.indexOf('var hasDecidedConsent'));
    const gateBody = gate.slice(0, gate.indexOf('};') + 2);
    assert.match(gateBody, /window\.MARSVET_hasDecidedConsent/);
    assert.doesNotMatch(gateBody, /localStorage/,
        'a second storage read here is the drift the hoisting exists to prevent');
    assert.equal((INDEX.match(/getItem\('marsvet_research_consent'\)/g) || []).length, 1,
        'exactly one place in the page reads the record');
});

test('blocked storage falls through to SHOWING the form', () => {
    // Failing closed here would hide a consent form from someone who has not
    // consented — much worse than the flash.
    const head = INDEX.slice(0, INDEX.indexOf('</head>'));
    const block = head.slice(head.indexOf('consent-already-given') - 400);
    assert.match(block, /catch \(e\) \{[^}]*\}/, 'the read must be guarded');
    assert.ok(!/classList\.add\('consent-already-given'\)[\s\S]{0,80}catch/.test(block)
        || /try \{/.test(block), 'the add must sit inside the try, not after it');
});

test('the rule is scoped to the consent screen alone', () => {
    const head = INDEX.slice(0, INDEX.indexOf('</head>'));
    assert.match(head,
        /html\.consent-already-given #consent-screen \{ display: none !important; \}/);
    // It must not reach any other screen — the landing screen in particular
    // has its own visibility handling in the gate.
    assert.doesNotMatch(head, /html\.consent-already-given \.screen\b/,
        'the rule must not apply to every screen');
    assert.doesNotMatch(head, /html\.consent-already-given #landing-screen/);
});

test('withdrawing consent clears the guard, so re-consent still works', () => {
    // app.js deliberately re-shows the screen. Without clearing the class it
    // would add .active to an element the head rule keeps display:none.
    const at = APP.indexOf("document.getElementById('consent-screen').classList.add('active')");
    assert.notEqual(at, -1, 'the re-show path must still exist');
    const before = APP.slice(Math.max(0, at - 400), at);
    assert.match(before, /document\.documentElement\.classList\.remove\('consent-already-given'\)/,
        'the guard must be cleared BEFORE the screen is re-activated');
});

test('the premise — an active screen really is painted by CSS alone', () => {
    // If .screen.active ever stops implying display:block, the reasoning above
    // needs revisiting rather than silently holding.
    assert.match(CSS, /\.screen \{\s*\n\s*display: none;/);
    assert.match(CSS, /\.screen\.active \{\s*\n\s*display: block;/);
    assert.match(INDEX, /<div id="consent-screen" class="screen active">/,
        'the markup still ships active — which is why the head guard is needed');
});
