/**
 * The research consent screen flashed on every page load for a student
 * who had already consented, which on the AR round-trip (index →
 * scene-viewer → index) means several times a lesson.
 *
 * #consent-screen ships as `class="screen active"`. The code that swaps to the
 * landing screen is app.js's checkConsentOnLoad(), which runs on
 * DOMContentLoaded. But revealGated() runs from onAuthStateChanged — and on a
 * round-trip the auth state is already warm, so it resolves almost
 * immediately, while app.js (a very large file) is still parsing.
 *
 * So the gate un-hid a consent screen that was STILL THE ACTIVE ONE, and it
 * stayed on screen until app.js finally booted and swapped it away.
 *
 * A student re-reading a research consent form every time they come back from
 * the AR view is not a cosmetic problem: it makes a settled decision look
 * unsettled, on the one screen where that matters most.
 *
 * The stored decision is in localStorage, so the gate can do the swap itself,
 * synchronously, before revealing anything. app.js's check still runs and is
 * still authoritative — the gate's swap only stops the wrong screen being the
 * one that gets revealed.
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

// Code only — the fix explains the old ordering in its comment.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A minimal element with a working classList. */
function el(id, classes = []) {
    const set = new Set(classes);
    return {
        id,
        style: {},
        classList: {
            add: (c) => set.add(c),
            remove: (c) => set.delete(c),
            contains: (c) => set.has(c),
        },
        _classes: set,
    };
}

/**
 * The real reveal path, lifted from the gate and executed against a fake DOM.
 * Returns which screen is active and whether the consent screen is visible.
 */
function reveal({ storedConsent = null, guestFlag = null } = {}) {
    // The fix hoisted `hasDecidedConsent` above the outer try (the fail-open catch
    // calls it), so the swap no longer carries its own storage read. Lifted as
    // TWO slices rather than one range: the helper now sits before the gate's
    // `try {`, and a single slice spanning both picks up that opening brace
    // with no matching catch — a syntax error, and a harness fault rather than
    // any change to what the consent-screen guard guarantees.
    // THREE slices now. The storage read moved into <head> as
    // window.MARSVET_hasDecidedConsent, so the consent screen can be resolved
    // before it is painted at all (the reported AR round-trip flash);
    // the gate's helper delegates to it. Lifting only the gate copy would
    // execute a delegation with nothing behind it and report that a returning
    // student sees the form — a harness fault, not a regression. Lifting both
    // means the row now exercises the real chain end to end.
    const rAt = INDEX.indexOf('window.MARSVET_hasDecidedConsent = function () {');
    assert.notEqual(rAt, -1, 'the head reader must still exist');
    const reader = INDEX.slice(rAt, INDEX.indexOf('};', rAt) + 2);

    const hAt = INDEX.indexOf('var hasDecidedConsent = function () {');
    assert.notEqual(hAt, -1, 'the shared decided-consent helper must still exist');
    const helper = reader + '\n' + INDEX.slice(hAt, INDEX.indexOf('};', hAt) + 2);

    const start = INDEX.indexOf('var advancePastConsentIfDecided = function () {');
    assert.notEqual(start, -1, 'the pre-reveal swap must still exist');
    const end = INDEX.indexOf("if (consentScreenEl) consentScreenEl.style.visibility = 'hidden';", start);
    assert.notEqual(end, -1);
    const body = helper + '\n' + INDEX.slice(start, end);
    assert.ok(body.length > 250, 'the extracted reveal must not be truncated');
    assert.match(body, /hasDecidedConsent/, 'the helper must be part of what runs');

    const consent = el('consent-screen', ['screen', 'active']);
    const landing = el('landing-screen', ['screen']);
    consent.style.visibility = 'hidden';
    const document_ = {
        getElementById: (id) => (id === 'consent-screen' ? consent
            : id === 'landing-screen' ? landing : null),
    };
    const localStorage_ = {
        getItem: (k) => (k === 'marsvet_research_consent' ? storedConsent
            : k === 'marsvet_guest_mode' ? guestFlag : null),
    };
    // eslint-disable-next-line no-new-func
    const window_ = {};
    new Function('consentScreenEl', 'document', 'localStorage', 'window',
        `${body} revealGated();`)(consent, document_, localStorage_, window_);
    return {
        activeScreen: consent.classList.contains('active') ? 'consent'
            : landing.classList.contains('active') ? 'landing' : 'none',
        consentVisible: consent.style.visibility !== 'hidden',
    };
}

test('a returning student never sees the consent screen', () => {
    // The finding.
    const r = reveal({ storedConsent: '{"dataCollection":true}' });
    assert.equal(r.activeScreen, 'landing', 'the landing screen is what gets revealed');
});

test('the OLD reveal un-hid the ACTIVE consent screen — demonstrated', () => {
    // What shipped: reveal, with no swap, while #consent-screen was still
    // `active` because app.js had not booted yet.
    const consent = el('consent-screen', ['screen', 'active']);
    consent.style.visibility = 'hidden';
    consent.style.visibility = '';           // revealGated, in full
    assert.equal(consent.classList.contains('active'), true);
    assert.equal(consent.style.visibility, '', 'so it was on screen until app.js swapped it');
});

test('a FIRST-TIME visitor still sees the consent screen', () => {
    // The whole point of the screen. Skipping it for someone who never
    // decided would be a far worse bug than the flash.
    const r = reveal({ storedConsent: null });
    assert.equal(r.activeScreen, 'consent');
    assert.equal(r.consentVisible, true);
});

test('a DECLINED decision also skips the screen', () => {
    // getStoredConsent is present for a decline too — the student decided,
    // and re-asking would be the same failure in the other direction.
    const r = reveal({ storedConsent: '{"declined":true,"dataCollection":false}' });
    assert.equal(r.activeScreen, 'landing');
});

test('the screen is still revealed either way', () => {
    // Visibility only, never display:none — the original comment's rule. A
    // path that skipped the reveal would strand the layout.
    assert.equal(reveal({ storedConsent: '{"dataCollection":true}' }).consentVisible, true);
    assert.equal(reveal({ storedConsent: null }).consentVisible, true);
});

test('unavailable storage falls back to app.js deciding', () => {
    // Private mode, or a hardened browser. The swap is best-effort; it must
    // not throw and take the reveal down with it.
    const start = INDEX.indexOf('var advancePastConsentIfDecided = function () {');
    const end = INDEX.indexOf("if (consentScreenEl) consentScreenEl.style.visibility = 'hidden';", start);
    const consent = el('consent-screen', ['screen', 'active']);
    consent.style.visibility = 'hidden';
    const throwing = { getItem() { throw new Error('denied'); } };
    // eslint-disable-next-line no-new-func
    assert.doesNotThrow(() => new Function('consentScreenEl', 'document', 'localStorage',
        `${INDEX.slice(start, end)} revealGated();`)(
        consent, { getElementById: () => null }, throwing));
    assert.equal(consent.style.visibility, '', 'the reveal still happened');
});

test('the fail-open catch does the swap too', () => {
    // A thrown error anywhere in the gate lands there. Without the swap it
    // would put the flash back for everyone.
    const body = code(INDEX);
    const at = body.indexOf('} catch (e) {');
    const tail = body.slice(body.lastIndexOf("localStorage.getItem('marsvet_research_consent')"));
    assert.match(tail, /csa\.classList\.remove\('active'\); lnd\.classList\.add\('active'\);/);
    assert.ok(at !== -1);
});

test('app.js still runs its own authoritative check', () => {
    // The gate only decides which screen is revealed. It must not become the
    // thing that owns consent state.
    assert.match(APP, /function checkConsentOnLoad\(\) \{/);
    const at = APP.indexOf('function checkConsentOnLoad() {');
    const fn = APP.slice(at, at + 1400);
    assert.match(fn, /const consent = ConsentManager\.getStoredConsent\(\);/);
    // The fix widened the branch to `consent || isGuestMode()` so a guest whose
    // consent record went missing is still treated as decided. Same guarantee,
    // one more way to satisfy it — the slice just had to grow past the comment.
    assert.match(fn, /if \(consent \|\| ConsentManager\.isGuestMode\(\)\) \{/);
    assert.match(fn, /document\.getElementById\('consent-screen'\)\.classList\.remove\('active'\);/);
    assert.match(fn, /document\.getElementById\('landing-screen'\)\.classList\.add\('active'\);/);
});

test('the gate reads the same key ConsentManager writes', () => {
    // A drifted key would silently restore the flash.
    assert.match(APP, /STORAGE_KEY: 'marsvet_research_consent',/);
    assert.match(code(INDEX), /localStorage\.getItem\('marsvet_research_consent'\)/);
});

test('the consent screen still ships as the active one', () => {
    // The premise. If the markup ever changes so the landing screen is
    // active by default, the whole row's reasoning changes.
    assert.match(INDEX, /<div id="consent-screen" class="screen active">/);
    assert.match(INDEX, /<div id="landing-screen" class="screen">/);
});
