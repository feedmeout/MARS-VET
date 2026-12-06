/**
 * A PARTIALLY loaded Firebase SDK still blanked the teacher hub.
 *
 * The hub's auth gate hides the document on its first line and only reveals it
 * again inside one of its branches. An earlier fix added an SDK probe for
 * exactly the hidden-document case: when the CDN never answered, reading `.apps` off a
 * missing global threw, nothing revealed the document, and the teacher got a
 * blank page with no message. The comment above the probe says so.
 *
 * But the probe tested the NAMESPACE, not the surfaces the block goes on to
 * call. hub.html loads the SDK as four separate gstatic scripts — app-compat,
 * app-check-compat, auth-compat, firestore-compat. When app-compat lands and
 * one of the others does not (a school firewall rule, a blocked request, or
 * app-compat answered from the HTTP cache while the rest 503), `firebase` and
 * `firebase.apps` both exist, the probe passed, and `firebase.auth()` threw —
 * outside any try, after the document was hidden.
 *
 * Same blank page, same silence, reached through a partial load instead of a
 * missing one. The probe now requires the two callables the block actually
 * uses, so a partial load takes the branch that reveals the document and
 * explains itself.
 *
 * The cases are BEHAVIOURAL tests: the real expression is lifted out of hub.html
 * and evaluated against stub globals, rather than a regex asserting on the
 * text of a probe that could still be wrong.
 *
 * Fails against the unmodified tree: 3 of 6
 * (cases 1 and 2 hold the boundaries and pass either way; case 6 pins the
 *  recovery branch the probe hands off to, which was already correct)
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

/** Lift `const SDK_READY = ( … );` by paren matching. */
function sdkReadyExpression() {
    const at = HUB.indexOf('const SDK_READY = (');
    assert.notEqual(at, -1, 'the hub must still probe for the SDK before using it');
    const open = HUB.indexOf('(', at);
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '(') depth++;
        else if (HUB[i] === ')') {
            depth--;
            if (depth === 0) return HUB.slice(at, i + 1) + ';';
        }
    }
    throw new Error('unbalanced parens in the SDK probe');
}

const EXPR = sdkReadyExpression();

/** Evaluate the real probe against a stubbed `firebase` global. */
function probe(firebase) {
    const ctx = { firebase };
    vm.createContext(ctx);
    vm.runInContext(EXPR + '\nglobalThis.__r = SDK_READY;', ctx);
    return ctx.__r === true;
}

const fn = () => {};

test('case 1: no SDK at all is not ready', () => {
    assert.equal(probe(undefined), false);
});

test('case 2: a fully loaded SDK is ready', () => {
    assert.equal(probe({ apps: [], auth: fn, firestore: fn }), true,
        'the healthy path must still boot — this probe gates the whole hub');
});

test('case 3: app-compat alone is NOT ready', () => {
    // The exact partial load that blanked the page: the namespace and .apps
    // exist, so the old probe passed and firebase.auth() then threw.
    assert.equal(probe({ apps: [] }), false,
        'a namespace without auth() would throw after the document was hidden');
});

test('case 4: auth-compat present but firestore-compat missing is NOT ready', () => {
    assert.equal(probe({ apps: [], auth: fn }), false,
        'the gate calls firebase.firestore() one line after firebase.auth()');
});

test('case 5: firestore-compat present but auth-compat missing is NOT ready', () => {
    assert.equal(probe({ apps: [], firestore: fn }), false);
});

test('case 6: the not-ready branch reveals the page and says what happened', () => {
    // The probe is only worth having if the branch it selects recovers.
    const at = HUB.indexOf('} else if (window.IS_FIREBASE_CONFIGURED) {');
    assert.notEqual(at, -1, 'the configured-but-no-SDK branch must still exist');
    const branch = HUB.slice(at, at + 1200);
    assert.match(branch, /document\.documentElement\.style\.visibility = 'visible';/,
        'a blank page is the one outcome that tells the teacher nothing');
    assert.match(branch, /showHubConnectionUnavailable\(\);/,
        'and it must say why, not just un-hide an empty shell');
});
