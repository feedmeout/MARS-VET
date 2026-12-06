/**
 * "'Continue as Guest' flag is never read — consent wall shown twice."
 *
 * THE PREMISE IS HALF RIGHT, and separating the halves is the work.
 *
 * NOT TRUE: that the flag is never read anywhere. `marsvet_guest_mode` is read
 * by ConsentManager.isGuestMode(), by error-reporting.js and by
 * ar-hotspots.js — three modules treat it as authoritative.
 *
 * TRUE, AND THE POINT: it was never read where the CONSENT WALL is decided.
 * All three gates keyed on the stored consent record alone:
 *
 *     index.html   advancePastConsentIfDecided() — the synchronous swap
 *     index.html   the fail-open catch copy
 *     app.js       checkConsentOnLoad()
 *
 * So the one flag that says "the student has already answered" sat unread at
 * the exact moment the question is asked again.
 *
 * NOT A LIVE SYMPTOM, AND SAID SO. ConsentManager writes both keys together
 * (storeConsent sets GUEST_MODE_KEY whenever `declined` or `!dataCollection`),
 * so a guest does have a consent record and the wall IS skipped today. What
 * the row removes is a single point of failure: lose the consent record alone
 * — a partial clear, a quota eviction, a future sweep that preserves one key
 * and not the other — and a student who already declined is asked to decide
 * again. Claiming a fixed crash here would be inventing one.
 *
 * The change can only ever SKIP the wall for someone who already declined. It
 * cannot show it to anyone who has not, and a test pins that direction.
 *
 * BEHAVIOURAL: the real inline gate helper is lifted and run against stubbed
 * storage, including the storage-throws case.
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

/**
 * The real reader, lifted, over a stubbed localStorage.
 *
 * The storage read moved into <head> as window.MARSVET_hasDecidedConsent
 * so the consent screen can be resolved BEFORE it is painted (the AR
 * round-trip flash). The gate's `var hasDecidedConsent` further down now
 * delegates to it, which keeps "only the shared helper reads the record"
 * true — but it means lifting the gate copy tests a one-line delegation
 * rather than the logic the rows are about. Lift the reader itself.
 */
function decided(store) {
    const at = INDEX.indexOf('window.MARSVET_hasDecidedConsent = function () {');
    assert.notEqual(at, -1, 'the head reader is missing — renamed?');
    const end = INDEX.indexOf('};', at);
    const body = INDEX.slice(at, end + 2);
    return new Function('localStorage', 'window',
        body + '\nreturn window.MARSVET_hasDecidedConsent;')(store, {});
}

const storage = (map) => ({ getItem: (k) => (k in map ? map[k] : null) });
const CONSENT = 'marsvet_research_consent';
const GUEST = 'marsvet_guest_mode';

// ---------------------------------------------------------------------------
// The gate now reads the flag the row names.
// ---------------------------------------------------------------------------

test('a guest flag ALONE counts as decided', () => {
    // The finding. The reader returned false, and the consent wall came back.
    assert.equal(decided(storage({ [GUEST]: 'true' }))(), true);
});

test('a consent record alone still counts, as before', () => {
    assert.equal(decided(storage({ [CONSENT]: '{"dataCollection":true}' }))(), true);
});

test('both together count', () => {
    // The normal guest state — ConsentManager writes both.
    assert.equal(decided(storage({ [CONSENT]: '{"declined":true}', [GUEST]: 'true' }))(), true);
});

test('NEITHER means undecided — the wall must still appear', () => {
    // The direction that matters most. A first-time student has to see the
    // consent form; a gate that skipped it would be a research-ethics fault,
    // not a UX one.
    assert.equal(decided(storage({}))(), false);
});

test('storage that throws reads as undecided', () => {
    // Fails toward SHOWING the consent form. Never assume consent was given.
    const throwing = { getItem: () => { throw new Error('blocked'); } };
    assert.equal(decided(throwing)(), false);
});

// ---------------------------------------------------------------------------
// All three gates, not just the one that is easy to reach.
// ---------------------------------------------------------------------------

test('the synchronous swap uses the shared helper', () => {
    assert.match(INDEX, /if \(!hasDecidedConsent\(\)\) return;/);
});

test('so does the fail-open catch', () => {
    // It had its own inlined copy of the same read. Leaving that one behind
    // would mean the wall reappeared exactly when the gate had already failed.
    assert.match(INDEX, /if \(hasDecidedConsent\(\)\) \{/);
    assert.ok(!/if \(localStorage\.getItem\('marsvet_research_consent'\)\) \{\s*\n\s*var csa/.test(INDEX),
        'the inlined copy in the catch must be gone');
});

test('and app.js', () => {
    assert.match(APP, /if \(consent \|\| ConsentManager\.isGuestMode\(\)\) \{/);
});

test('no consent-wall gate reads the record alone any more', () => {
    // The scan that stops a fourth gate being added with the old shape.
    const bare = (INDEX.match(/getItem\('marsvet_research_consent'\)/g) || []).length;
    assert.equal(bare, 1, 'only the shared helper may read the record directly');
});

test('the gate delegates to the head reader rather than copying it', () => {
    // The single read now lives in <head> (so the consent screen can be
    // resolved before it is painted). The gate must call it, not re-implement
    // it — a second copy is exactly the drift the count above guards against.
    const at = INDEX.indexOf('var hasDecidedConsent = function () {');
    assert.notEqual(at, -1);
    const body = INDEX.slice(at, INDEX.indexOf('};', at) + 2);
    assert.match(body, /window\.MARSVET_hasDecidedConsent/);
    assert.doesNotMatch(body, /localStorage/, 'the gate must not read storage itself');
});

// ---------------------------------------------------------------------------
// The helper is reachable from the fail-open path.
// ---------------------------------------------------------------------------

test('hasDecidedConsent is declared ABOVE the outer try', () => {
    // The catch calls it. A `var` assigned INSIDE the try is still undefined
    // if anything above it throws — which would make the fail-open path itself
    // throw, the one thing it exists to prevent. The first draft got the placement wrong.
    const decl = INDEX.indexOf('var hasDecidedConsent = function () {');
    const gate = INDEX.indexOf('(function studentLoginGate() {');
    const tryAt = INDEX.indexOf('try {', gate);
    assert.ok(gate !== -1 && decl !== -1 && tryAt !== -1);
    assert.ok(decl > gate, 'it belongs inside the gate IIFE');
    assert.ok(decl < tryAt, 'and BEFORE the try it is used from the catch of');
});

test('the helper swallows its own storage errors', () => {
    // Called from a catch block, so it must never be the thing that throws.
    // The storage read (and therefore the try/catch) is now the head
    // reader; the gate delegates. Both halves have to be safe, so both are
    // asserted rather than only whichever one currently holds the try.
    const rAt = INDEX.indexOf('window.MARSVET_hasDecidedConsent = function () {');
    const reader = INDEX.slice(rAt, INDEX.indexOf('};', rAt));
    assert.match(reader, /catch \(e\) \{ return false; \}/,
        'the reader must swallow a blocked localStorage');

    const gAt = INDEX.indexOf('var hasDecidedConsent = function () {');
    const gate = INDEX.slice(gAt, INDEX.indexOf('};', gAt));
    assert.match(gate, /window\.MARSVET_hasDecidedConsent\s*\n?\s*&&/,
        'the delegation must be guarded, so a missing reader cannot throw');
});

// ---------------------------------------------------------------------------
// The premise, recorded — including the half the row got wrong.
// ---------------------------------------------------------------------------

test('the flag IS read elsewhere — the row overstates "never"', () => {
    // Three modules already treat it as authoritative. Pinned so the
    // correction survives, and so nobody "fixes" those readers away.
    assert.match(APP, /localStorage\.getItem\(this\.GUEST_MODE_KEY\) === 'true'/);
    assert.match(read('ar-app/js/error-reporting.js'),
        /localStorage\.getItem\('marsvet_guest_mode'\) === 'true'/);
    assert.match(read('ar-app/js/ar-hotspots.js'),
        /localStorage\.getItem\('marsvet_guest_mode'\) === 'true'/);
});

test('declining still writes BOTH keys — which is why this was latent', () => {
    // The reason the wall is skipped correctly today. If storeConsent ever
    // stopped setting the guest flag, the row's fix becomes the only thing
    // holding the behaviour up — worth knowing.
    const at = APP.indexOf('storeConsent(consentData) {');
    assert.notEqual(at, -1);
    const body = APP.slice(at, at + 900);
    assert.match(body, /localStorage\.setItem\(this\.STORAGE_KEY, JSON\.stringify\(data\)\);/);
    assert.match(body, /if \(data\.declined \|\| !data\.dataCollection\) \{\s*\n\s*localStorage\.setItem\(this\.GUEST_MODE_KEY, 'true'\);/);
});

test('"grant consent from guest" still clears BOTH and re-asks', () => {
    // The one path that MUST show the wall again. If the new check leaked into
    // it, a guest could never opt back in.
    const at = APP.indexOf('function handleGrantConsent() {');
    assert.notEqual(at, -1);
    // Bounded by the function's own end rather than a fixed 700 bytes.
    // Adding one line to the body used to push the last assertion out of the
    // window, so the row failed on a change that did not touch what it checks.
    const end = APP.indexOf('\n}', at);
    const body = APP.slice(at, end === -1 ? at + 1200 : end);
    assert.match(body, /localStorage\.removeItem\(ConsentManager\.GUEST_MODE_KEY\);/);
    assert.match(body, /localStorage\.removeItem\(ConsentManager\.STORAGE_KEY\);/);
    assert.match(body, /consent-screen'\)\.classList\.add\('active'\)/);
});
