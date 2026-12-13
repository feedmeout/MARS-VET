/**
 * Routing: guest exit, "Pick a scenario", the landing flash and a captain's create-team.
 *
 * ── The guest-exit routing is already correct ──────────────────────────
 *
 * "Guest-solo AR exit bounces to Team Setup" cannot recur because _mayRunScenario() exists precisely because `teamVerified`
 * alone excludes guests by definition: _isGuestSolo() IS `!teamId && !teamVerified && isGuestMode()`, so a guest can never
 * satisfy a teamVerified gate. The view=scenarios branch (the progress page's "Pick a scenario" links) routes through that
 * helper. Pinned here, not re-fixed.
 *
 * ── "Pick a scenario ->" lands on the scenario list ───────────────────
 *
 * The empty-state CTAs ask for `?view=scenarios`, not a bare `index.html`, which opens on Team Setup: a student who already has
 * a team and role (the only kind who can reach the empty states) must land on the list they asked for. `?view=scenarios` is the
 * parameter the app has for exactly the list view, and it routes through _mayRunScenario(), so it works for guests and
 * correctly declines for someone who genuinely still needs to pick a role.
 *
 * ── The landing screen does not flash before the redirect ──────────────
 *
 * #consent-screen is hidden so a visitor about to be bounced does not first see a research consent form. app.js's
 * checkConsentOnLoad() runs on DOMContentLoaded and swaps the active screen to #landing-screen without waiting for the gate,
 * so #landing-screen is hidden too while the gate decides; otherwise for an already-consented student the home screen would
 * appear and then vanish to a login page, reading as the app rejecting someone it had already let in.
 *
 * ── A captain's create-team is not silent on failure ───────────────────
 *
 *     this.joinTeamAsCaptain(team, parseInt(selectedSize.value));
 *
 * The method reports a REJECTED join via showTeamError(result.message), but only when the promise RESOLVES with
 * { success: false }. A THROW, un-awaited with no catch, would be an unhandled rejection: the captain taps "Create Team & Join
 * as Captain", nothing happens, nothing is said, and their team waits on a code that would never exist. So a thrown join is
 * reported to the captain.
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

const APP = read('ar-app/app.js');
const INDEX = read('ar-app/index.html');
const PROGRESS = read('ar-app/student-progress.html');
const VIEWER = read('ar-app/scene-viewer.html');
const I18N = read('ar-app/js/login-i18n.js');

// ---------------------------------------------------------------------------
// Already correct; pinned, not changed.
// ---------------------------------------------------------------------------

test('the guest predicate is why teamVerified alone was wrong', () => {
    // _isGuestSolo() is DEFINED as !teamId && !teamVerified && isGuestMode(),
    // so any gate written `if (!this.teamVerified) return;` excludes exactly
    // the users the guest path exists for.
    const at = APP.indexOf('_isGuestSolo() {');
    assert.notEqual(at, -1);
    assert.match(APP.slice(at, at + 300), /!this\.teamId && !this\.teamVerified/);
});

test('the view=scenarios branch routes through the guest-aware gate', () => {
    // The guest-solo fix. If it regresses, that defect becomes live again.
    const at = APP.indexOf("if (this._pendingView === 'scenarios') {");
    assert.notEqual(at, -1, 'the view=scenarios branch is gone');
    const body = APP.slice(at, at + 700);
    assert.match(body, /if \(this\._mayRunScenario\(\)\) this\.showScreen\('scenario-screen'\);/);
    assert.ok(!/this\.teamVerified\s*\)\s*this\.showScreen/.test(body),
        'a bare teamVerified check here would exclude guests again');
});

test('and the helper admits guests', () => {
    const at = APP.indexOf('_mayRunScenario() {');
    assert.notEqual(at, -1);
    assert.match(APP.slice(at, at + 160), /this\.teamVerified \|\| this\._isGuestSolo\(\)/);
});

test('the progress page sends the parameter that branch reads, and the AR view does not', () => {
    // Two files, one contract. The AR view's ← Back leads to the station page.
    assert.match(PROGRESS, /href="index\.html\?view=scenarios"/);
    assert.match(APP, /params\.get\('view'\) === 'scenarios'/);
    assert.doesNotMatch(VIEWER, /'view', 'scenarios'/);
});

// ---------------------------------------------------------------------------
// The CTA lands on the list.
// ---------------------------------------------------------------------------

test('every "Pick a scenario" CTA asks for the scenario list', () => {
    // The CTAs must not link to a bare index.html, which opens on Team
    // Setup. All three (two static empty states + the rendered one) move.
    const bare = (PROGRESS.match(/href="index\.html" class="btn-link"/g) || []);
    assert.deepEqual(bare, [], 'a CTA still drops the student on Team Setup');
    assert.equal((PROGRESS.match(/href="index\.html\?view=scenarios" class="btn-link"/g) || []).length, 3,
        'expected all three scenario CTAs to carry the parameter');
});

test('the header Back is deliberately NOT changed', () => {
    // Back means "where I came from", not "the scenario list". Only the
    // CTAs whose label promises a scenario list get the parameter.
    assert.match(PROGRESS, /<a href="index\.html" class="header-back"/);
});

test('the parameter it uses is one the app actually handles', () => {
    // The lesson from the same row: a CTA that passes something nobody
    // reads is worse than no parameter at all.
    assert.match(APP, /if \(params\.get\('view'\) === 'scenarios'\) this\._pendingView = 'scenarios';/);
});

// ---------------------------------------------------------------------------
// Nothing flashes before the decision.
// ---------------------------------------------------------------------------

test('the landing screen is hidden while the gate decides', () => {
    // Hiding only #consent-screen is not enough: app.js swaps the
    // active screen to #landing-screen without waiting for the gate.
    assert.match(INDEX, /landingScreenEl\.style\.visibility = 'hidden';/);
    assert.match(INDEX, /consentScreenEl\.style\.visibility = 'hidden';/);
});

test('and both are revealed together when it allows', () => {
    const at = INDEX.indexOf('var revealGated = function () {');
    assert.notEqual(at, -1);
    const body = INDEX.slice(at, INDEX.indexOf('};', at));
    assert.match(body, /consentScreenEl\.style\.visibility = '';/);
    assert.match(body, /landingScreenEl\.style\.visibility = '';/);
});

test('failing open reveals BOTH', () => {
    // Failing open must fail all the way open — half-revealed leaves the
    // student on an empty page with no way forward, which is worse than the
    // flash the row removes.
    const at = INDEX.indexOf("var cs = document.getElementById('consent-screen'); if (cs) cs.style.visibility = '';");
    assert.notEqual(at, -1, 'the fail-open reveal moved');
    assert.match(INDEX.slice(at, at + 400),
        /getElementById\('landing-screen'\); if \(ln\) ln\.style\.visibility = '';/);
});

test('hiding is VISIBILITY, never display', () => {
    // The consent-flash rule, and it still holds: display:none would let a thrown error
    // that skips the reveal collapse the layout permanently.
    assert.ok(!/landingScreenEl\.style\.display/.test(INDEX));
    assert.ok(!/consentScreenEl\.style\.display/.test(INDEX));
});

test('the redirect still replaces rather than pushes', () => {
    // Load-bearing: a pushed entry makes Back a loop.
    const at = INDEX.indexOf('var redirect = function () {');
    assert.notEqual(at, -1);
    assert.match(INDEX.slice(at, at + 400), /window\.location\.replace\('student-login\.html'\)/);
});

// ---------------------------------------------------------------------------
// A failed create-team says so, and can be retried.
// ---------------------------------------------------------------------------

/** The real confirm handler, lifted, over a controllable join. */
function captainConfirm({ join } = {}) {
    const at = APP.indexOf("document.getElementById('confirm-team-size-btn').addEventListener('click', () => {");
    assert.notEqual(at, -1, 'the confirm handler moved');
    const end = APP.indexOf('\n        });', at);
    const btn = { disabled: false };
    const errors = [];
    const self = {
        joinTeamAsCaptain: join,
        showTeamError: (m) => errors.push(m),
    };
    let handler;
    new Function('document', 'window', 'console', 'team', 'self', 'capture',
        'const arrow = () => {' + APP.slice(at, end).replace(
            "document.getElementById('confirm-team-size-btn').addEventListener('click', () => {", '')
            .replace(/this\./g, 'self.') + '};\ncapture(arrow);')(
        {
            getElementById: (id) => (id === 'confirm-team-size-btn' ? btn : null),
            querySelector: () => ({ value: '4' }),
        },
        { i18nT: (k, d) => d },
        { warn: () => {} },
        { code: 'MARS-1234' },
        self,
        (fn) => { handler = fn; });
    return { run: handler, btn, errors };
}

test('a THROWN join is reported to the captain', async () => {
    // A throw must not be an unhandled rejection with nothing said on screen.
    const h = captainConfirm({ join: async () => { throw new Error('offline'); } });
    h.run();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(h.errors.length, 1);
    assert.match(h.errors[0], /Could not create your team/);
});

test('and the button comes back so they can retry', async () => {
    // "Silent AND unrecoverable" — a captain who cannot retry blocks the
    // whole team, since nobody else can mint the code.
    const h = captainConfirm({ join: async () => { throw new Error('offline'); } });
    h.run();
    assert.equal(h.btn.disabled, true, 'locked while the join is in flight');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(h.btn.disabled, false, 'released so the captain can try again');
});

test('a double tap cannot start a second join', async () => {
    // A second tap raced a second join for the same student — the exact
    // collision joinTeamTransactional exists to arbitrate.
    //
    // The harness calls the handler directly, so it has to model what the
    // browser does with a disabled button: not deliver the click. Without
    // that the test would assert that the second join RAN, which is the
    // opposite of what the row is about.
    let release;
    const gate = new Promise((r) => { release = r; });
    let calls = 0;
    const h = captainConfirm({ join: async () => { calls++; await gate; } });
    const tap = () => { if (!h.btn.disabled) h.run(); };

    tap();
    assert.equal(h.btn.disabled, true, 'locked on the first tap');
    tap();                                  // the double tap
    assert.equal(calls, 1, 'exactly one join may be in flight');

    release();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(h.btn.disabled, false);

    tap();                                  // a deliberate retry, later
    assert.equal(calls, 2, 'and a genuine retry still works');
});

test('a successful join reports nothing and releases the button', async () => {
    const h = captainConfirm({ join: async () => {} });
    h.run();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(h.errors, []);
    assert.equal(h.btn.disabled, false);
});

test('a RESOLVED failure still goes through showTeamError as before', () => {
    // joinTeamAsCaptain's own { success: false } path is untouched — the row
    // adds the throw case, it does not replace the existing one.
    // Window widened for the join-time saveTeamData persistence block.
    const at = APP.indexOf('async joinTeamAsCaptain(team, teamSize) {');
    const body = APP.slice(at, at + 3600);
    assert.match(body, /\} else \{\s*\n\s*this\.showTeamError\(result\.message\);/);
});

test('the failure message exists in EN and EL', () => {
    const at = I18N.indexOf("'team-code.err.captainFailed'");
    assert.notEqual(at, -1, 'the key is not defined');
    const entry = I18N.slice(at, at + 400);
    assert.match(entry, /en: '/);
    assert.match(entry, /el: '/);
});
