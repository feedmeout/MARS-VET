/**
 * The pre-submit review modal could push "Submit response" off-screen
 * with no way to scroll to it.
 *
 * `.ms-submit-review` sits inside a scrim that ms-states.js builds inline as
 * `position:fixed; inset:0; display:flex; align-items:center; padding:24px`
 * with no overflow, and the dialog itself had no max-height. A dialog taller
 * than the viewport therefore hung off BOTH ends of a fixed, unscrollable
 * box. Esc and a scrim tap still cancelled — so on a small phone in landscape
 * the only reachable outcome of the app's core submit flow was to back out of
 * it.
 *
 * The layout proof lives in tests/e2e/review-modal-reachable.spec.mjs, which
 * renders the dialog at 720×320 and reads the button's real bounding box.
 * Reverted, it reports the submit button at y=636 in a 320px-tall viewport.
 * That suite only runs on merges to main (and on a `full-ci` PR), so the unit
 * file is the gate that runs on every PR: it pins the CSS contract the
 * browser result depends on.
 *
 * The contract is pinned on `ar-app/app-styles.css`, the shipped rules.
 * (A design-system source copy of the same component existed until the
 * 2026-08-23 repo cleanup; with it gone, the shipped file is the only
 * copy and re-sync drift is no longer possible.)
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

// Comments are stripped everywhere below: the fix explains itself by quoting
// the very declarations it replaced ("align-items:center", "no max-height"),
// and an un-stripped scan would read those quotes as the live code.
const decomment = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '');

const CSS = {
    shipped: decomment(read('ar-app/app-styles.css')),
};
const MS_STATES = read('ar-app/js/ms-states.js');

/**
 * A single rule's declaration block, by exact selector.
 *
 * Anchored on `}` or start-of-file so `.ms-submit-review` cannot match the
 * `.ms-submit-review > header` rule, and requiring `{` immediately after the
 * selector so it cannot match a longer one.
 */
function block(css, selector) {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = new RegExp('(?:^|\\})\\s*' + esc + '\\s*\\{([^}]*)\\}').exec(css);
    assert.ok(m, 'no rule found for ' + selector);
    return m[1];
}

/** Every declared value for one property inside a block. */
function decls(rule, prop) {
    return [...rule.matchAll(new RegExp('(?:^|;)\\s*' + prop + '\\s*:\\s*([^;]+)', 'g'))]
        .map((m) => m[1].trim());
}

const COPIES = Object.entries(CSS);

// ---------------------------------------------------------------------------
// The dialog is bounded.
// ---------------------------------------------------------------------------

test('the dialog can no longer grow taller than the viewport', () => {
    // The finding, in one assertion: there was no max-height at all.
    for (const [name, css] of COPIES) {
        const values = decls(block(css, '.ms-submit-review'), 'max-height');
        assert.ok(values.length > 0, `${name}: .ms-submit-review has no max-height`);
        for (const v of values) {
            assert.match(v, /\b(100|9\d)(vh|dvh|svh)\b/,
                `${name}: max-height "${v}" is not bounded by the viewport`);
        }
    }
});

test('the bound leaves room for the scrim\'s own padding', () => {
    // The scrim pads 24px on every side. A flat 100vh would size the dialog
    // to the whole screen and then be pushed down by the padding — putting
    // the bottom 48px, footer included, back off-screen.
    const scrim = scrimStyle();
    assert.match(scrim, /padding:\s*24px/, 'the scrim padding this subtracts');
    for (const [name, css] of COPIES) {
        for (const v of decls(block(css, '.ms-submit-review'), 'max-height')) {
            assert.match(v, /calc\(\s*100d?vh\s*-\s*48px\s*\)/,
                `${name}: "${v}" does not subtract the scrim's 24px top+bottom`);
        }
    }
});

test('dvh is offered but vh is still declared first', () => {
    // iOS reports 100vh as the address-bar-HIDDEN height, which is exactly
    // the short-viewport case the fix is for — so dvh matters. It also has to
    // come second, because a browser that does not understand it must fall
    // back to the vh line rather than drop the bound entirely.
    for (const [name, css] of COPIES) {
        const values = decls(block(css, '.ms-submit-review'), 'max-height');
        assert.equal(values.length, 2, `${name}: expected a vh line and a dvh line`);
        assert.ok(values[0].includes('100vh'), `${name}: fallback must be first`);
        assert.ok(values[1].includes('100dvh'), `${name}: dvh must override it`);
    }
});

// ---------------------------------------------------------------------------
// ...and the footer is what stays.
// ---------------------------------------------------------------------------

test('the dialog is a column, so a region can be chosen to scroll', () => {
    for (const [name, css] of COPIES) {
        const rule = block(css, '.ms-submit-review');
        assert.deepEqual(decls(rule, 'display'), ['flex'], name);
        assert.deepEqual(decls(rule, 'flex-direction'), ['column'], name);
    }
});

test('the checklist is the region that gives', () => {
    for (const [name, css] of COPIES) {
        const rule = block(css, '.ms-review-checklist');
        assert.deepEqual(decls(rule, 'flex'), ['1 1 auto'], name);
        assert.deepEqual(decls(rule, 'overflow-y'), ['auto'], name);
        // Load-bearing: a flex item's default min-height:auto refuses to
        // shrink below its content, which would push the footer straight
        // back off-screen and leave the fix looking applied but inert.
        assert.deepEqual(decls(rule, 'min-height'), ['0'], name);
    }
});

test('the footer never shrinks and never scrolls away', () => {
    // The footer is the whole point of the row — it holds "Submit response".
    for (const [name, css] of COPIES) {
        assert.deepEqual(decls(block(css, '.ms-submit-review > footer'), 'flex'),
            ['0 0 auto'], name);
    }
});

test('the header is pinned too', () => {
    // aria-labelledby points at the header's h3; it is the dialog's
    // accessible name, so it should not scroll out from under it.
    for (const [name, css] of COPIES) {
        assert.deepEqual(decls(block(css, '.ms-submit-review > header'), 'flex'),
            ['0 0 auto'], name);
    }
    assert.match(MS_STATES, /modal\.setAttribute\('aria-labelledby', titleId\)/);
});

test('the meta panel may shrink rather than squeeze the footer out', () => {
    // Optional, and small in every current caller — but it sits between the
    // scrolling checklist and the footer, so if a caller ever passes a long
    // list it must yield rather than push.
    for (const [name, css] of COPIES) {
        const rule = block(css, '.ms-review-meta');
        assert.deepEqual(decls(rule, 'flex'), ['0 1 auto'], name);
        assert.deepEqual(decls(rule, 'min-height'), ['0'], name);
        assert.deepEqual(decls(rule, 'overflow-y'), ['auto'], name);
    }
});

// ---------------------------------------------------------------------------
// The scrim.
// ---------------------------------------------------------------------------

/** The inline cssText showSubmitReview assigns to its scrim. */
function scrimStyle() {
    const at = MS_STATES.indexOf("overlay.className = 'ms-modal-scrim'");
    assert.notEqual(at, -1, 'the scrim must still be built here');
    const from = MS_STATES.indexOf('overlay.style.cssText', at);
    assert.notEqual(from, -1);
    const end = MS_STATES.indexOf(';\n', MS_STATES.indexOf('=', from));
    return MS_STATES.slice(from, end);
}

test('the scrim scrolls instead of clipping', () => {
    const scrim = scrimStyle();
    assert.match(scrim, /overflow-y:\s*auto/);
    // A flex item centred by align-items overflows its container equally at
    // both ends, and the top half of that overflow cannot be scrolled to.
    assert.ok(!/align-items:\s*center/.test(scrim),
        'align-items:center puts half the overflow out of reach');
    assert.match(scrim, /align-items:\s*flex-start/);
});

test('these styles are INLINE, which is why they were changed in the JS', () => {
    // There is no `.ms-modal-scrim` rule in either stylesheet, and an inline
    // style would outrank one anyway — so a stylesheet-only fix would have
    // silently done nothing.
    assert.match(MS_STATES, /overlay\.style\.cssText\s*=/);
    for (const [name, css] of COPIES) {
        assert.ok(!/(?:^|\})\s*\.ms-modal-scrim\s*\{/.test(css),
            `${name}: a .ms-modal-scrim rule here would be dead weight`);
    }
});

test('centring survives on a screen with room for it', () => {
    // `margin:auto` (not `0 auto`) — with align-items:flex-start it is what
    // still centres the dialog vertically when the space exists, and it
    // yields without clipping when it does not.
    for (const [name, css] of COPIES) {
        assert.deepEqual(decls(block(css, '.ms-submit-review'), 'margin'), ['auto'], name);
    }
});

// ---------------------------------------------------------------------------
// Guards.
// ---------------------------------------------------------------------------

test('the dialog this fixes is still the one the submit flow shows', () => {
    // A geometry contract on a dialog nothing renders would tick the row
    // without helping anyone.
    const app = read('ar-app/app.js');
    assert.match(app, /!isAutoSubmit\s*&&\s*window\.MarsStates/);
    assert.match(app, /showSubmitReview\(/);
    assert.match(MS_STATES, /function showSubmitReview\(/);
    assert.match(MS_STATES, /class="ms-review-submit"/);
});

test('the undo strip is untouched — it is not inside the dialog', () => {
    // .ms-review-undo is documented in the component header as if it were a
    // child of .ms-submit-review, but showUndoWindow puts it in the page as
    // its own strip (placeInPage: after the Submit bar, or under a screen's
    // header, since the owner's phone test of 8 Dec 2026; it was fixed over
    // the screen's foot). It is deliberately outside the row's scope.
    assert.match(MS_STATES, /strip\.className = 'ms-review-undo'/);
    assert.match(MS_STATES, /placeInPage\(strip\);/);
    assert.doesNotMatch(MS_STATES, /position:fixed;[^']*bottom:20px/);
    for (const [name, css] of COPIES) {
        const rule = block(css, '.ms-review-undo');
        assert.equal(decls(rule, 'max-height').length, 0, name);
        assert.equal(decls(rule, 'flex').length, 0, name);
    }
});
