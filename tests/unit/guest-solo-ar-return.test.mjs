/**
 * A guest pressing "Begin inspection report" in the AR scene landed back
 * on the landing screen instead of the report form.
 *
 * The AR scene-viewer's CTA returns to index.html with `writing=1`, and
 * maybeResumeARScene opens the writing form on arrival. It was gated on:
 *
 *     if (!this.teamVerified || !this.currentRole) return;
 *
 * and _isGuestSolo() is DEFINED as `!teamId && !teamVerified && isGuestMode()`.
 * A guest can therefore never satisfy that gate — it silently excludes exactly
 * the users the guest-solo path exists for. They pressed the button, came back,
 * and were dropped on the landing screen with no message and nothing to
 * explain what had happened.
 *
 * The SAME method held a second instance: the AR view's "Scenario" exit
 * matched neither its branch nor anything after it, so for a guest that button
 * did literally nothing.
 *
 * The Start button already had the gate right — `teamReady || this._isGuestSolo()`
 * at the enable check — so the pattern existed in app.js and the AR return
 * path just never got it. Both gates now share one helper so they cannot drift
 * apart again.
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
const APP = readFileSync(resolve(repo, 'ar-app/app.js'), 'utf8');

// Brace-matched, skipping strings and comments. Both predicates are class
// methods, and class-method syntax is also valid OBJECT-method syntax — so
// each extracts verbatim and they compose into an object literal with a comma
// between them. (Slicing to a hand-picked end marker and re-adding a closing
// brace, which is what the first version tried, does not produce parseable JS.)
function extractMethod(signature) {
    const start = APP.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — renamed?`);
    const open = APP.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    const body = APP.slice(start, i + 1);
    assert.ok(body.length > 60, `${signature} extracted empty`);
    return body;
}

const PREDICATES = `({ ${extractMethod('_isGuestSolo() {')}, ${extractMethod('_mayRunScenario() {')} })`;

/** A minimal app-like object the real predicates can run against. */
function makeApp({ teamId = null, teamVerified = false, currentRole = null, guestMode = false } = {}) {
    const self = { teamId, teamVerified, currentRole };
    const win = { ConsentManager: { isGuestMode: () => guestMode } };
    // eslint-disable-next-line no-new-func
    const proto = new Function('window', 'ConsentManager', `return ${PREDICATES};`)(
        win, win.ConsentManager);
    self._isGuestSolo = proto._isGuestSolo.bind(self);
    self._mayRunScenario = proto._mayRunScenario.bind(self);
    return self;
}

test('a guest-solo student with a role may run a scenario', () => {
    // The finding. A guest-solo student is the user the guest path exists for.
    const app = makeApp({ guestMode: true, currentRole: 'navigator' });
    assert.equal(app._isGuestSolo(), true, 'setup: this must be a guest-solo user');
    assert.equal(app._mayRunScenario(), true);
});

test('the OLD gate could never admit one — the finding, demonstrated', () => {
    // _isGuestSolo() requires !teamVerified, and the gate required
    // teamVerified. The two are mutually exclusive by construction.
    const app = makeApp({ guestMode: true, currentRole: 'navigator' });
    const oldGate = !app.teamVerified || !app.currentRole;   // `return` when true
    assert.equal(oldGate, true, 'the old gate bailed out on every guest');
});

test('a verified team member is unaffected', () => {
    const app = makeApp({ teamVerified: true, teamId: 'team_1', currentRole: 'recorder' });
    assert.equal(app._isGuestSolo(), false);
    assert.equal(app._mayRunScenario(), true);
});

test('a role is still required', () => {
    // The half of the old gate that was right: without a role there is no
    // scenario to run, guest or not.
    assert.equal(makeApp({ guestMode: true })._mayRunScenario(), false,
        'a guest with no role picked yet');
    assert.equal(makeApp({ teamVerified: true, currentRole: null })._mayRunScenario(), false,
        'a team member with no role either');
});

test('a non-guest with no team is still refused', () => {
    // Consent given but never rostered — that student is genuinely not ready,
    // and must not slip through on the guest branch.
    const app = makeApp({ guestMode: false, currentRole: 'navigator' });
    assert.equal(app._isGuestSolo(), false, 'not a guest — consent was given');
    assert.equal(app._mayRunScenario(), false);
});

test('a guest who somehow has a team id is not treated as guest-solo', () => {
    // The predicate requires BOTH to be absent. Pinned because loosening it
    // would let a rostered student run untracked.
    const app = makeApp({ guestMode: true, teamId: 'team_1', currentRole: 'critic' });
    assert.equal(app._isGuestSolo(), false);
    assert.equal(app._mayRunScenario(), false, 'no teamVerified, and not guest-solo');
});

test('both AR return gates use the shared helper', () => {
    // The two instances in maybeResumeARScene. If either reverts to a bare
    // teamVerified check, guests are stranded again.
    const at = APP.indexOf('maybeResumeARScene() {');
    assert.notEqual(at, -1);
    const body = APP.slice(at, APP.indexOf('_persistActiveScenario() {', at));
    assert.ok(body.length > 800, 'the extracted method must not be empty');
    assert.match(body, /if \(this\._mayRunScenario\(\)\) this\.showScreen\('scenario-screen'\);/,
        'the "Scenario" exit must admit guests');
    assert.match(body, /if \(!this\._mayRunScenario\(\)\) return;/,
        'the writing hand-off must admit guests');
    assert.ok(!/this\.teamVerified/.test(body),
        'no bare teamVerified check may remain in the AR return path');
});

test('the writing hand-off itself is still wired', () => {
    // The gate is only worth fixing if what follows still opens the form.
    const at = APP.indexOf('maybeResumeARScene() {');
    const body = APP.slice(at, APP.indexOf('_persistActiveScenario() {', at));
    assert.match(body, /if \(p\.writing && typeof this\.showWritingTask === 'function'\)/);
});

test('the Start button keeps its own guest allowance', () => {
    // The sibling the fix follows. If it changes, the helper should follow it
    // rather than the two diverging again.
    assert.match(APP, /this\.currentSpecialization && this\.currentRole && \(teamReady \|\| this\._isGuestSolo\(\)\)/);
});

test('the saved-team restore still requires a real team', () => {
    // NOT every teamVerified check was wrong. Restoring a team name/banner
    // genuinely needs a team, and loosening that would show team chrome to a
    // solo guest.
    assert.match(APP, /if \(this\.teamVerified && this\.teamName\) \{/,
        'the restore path must keep requiring a real team');
});
