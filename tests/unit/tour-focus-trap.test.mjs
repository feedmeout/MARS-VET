/**
 * The tour's coachmark claimed to be a modal and behaved like
 * an overlay.
 *
 *   1. NO FOCUS TRAP. The card carries role="dialog" aria-modal="true", but
 *      nothing held focus inside it, so Tab walked straight out into the page
 *      behind the scrim — controls the user cannot see, that their screen
 *      reader has been told to ignore, with no way back. Not merely
 *      cosmetic: the tour drives that page (an interactive step forwards a
 *      real click to the spotlit control), so those controls are live.
 *
 *   2. SKIP LIVED OUTSIDE THE DIALOG. `skipAll` was appended to <body>.
 *      aria-modal="true" instructs assistive tech to ignore everything
 *      outside the dialog, so the one control whose entire job is "let me
 *      out" was the one control a screen-reader user could not perceive.
 *      Escape worked, and nothing announced it.
 *
 * The pill is now a child of the tooltip and stays position:fixed, so it
 * paints exactly where it did. The single case where DOM parentage changes
 * painting is `.ms-tour-tooltip.centred`, whose transform makes it the
 * containing block for fixed children — covered by a scoped CSS rule.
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
const TOUR = read('ar-app/js/tour.js');
const CSS = read('ar-app/app-styles.css');

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

function lift(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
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
    assert.equal(depth, 0, `${signature} braces did not balance`);
    return src.slice(start, i + 1);
}

/**
 * The real onKeyDown + focusables, over a fake DOM. Each control declares
 * whether it is currently rendered, so the hidden-button cases are real.
 */
function harness({ backVisible = true, nextVisible = true, skipVisible = true } = {}) {
    const mk = (name, visible, fixed) => ({
        name,
        disabled: false,
        // A position:fixed element reports offsetParent === null. The pill is
        // fixed; the two buttons are not.
        offsetParent: fixed ? null : (visible ? {} : null),
        getClientRects: () => (visible ? [{ width: 84, height: 28 }] : []),
        _visibility: visible ? 'visible' : 'hidden',
        focus() { harness.focused = this; },
    });
    const btnBack = mk('back', backVisible, false);
    const btnNext = mk('next', nextVisible, false);
    const skipAll = mk('skip', skipVisible, true);
    const tooltip = mk('tooltip', true, false);

    const calls = [];
    const state = {
        active: true, i: 1, steps: [{}, {}, {}],
        els: { btnBack, btnNext, skipAll, tooltip },
    };
    let activeElement = tooltip;
    const ctx = {
        state,
        getComputedStyle: (n) => ({ visibility: n._visibility }),
        document: { get activeElement() { return activeElement; } },
        skip: () => calls.push('skip'),
        onNext: () => calls.push('next'),
        show: (i) => calls.push('show:' + i),
        cancelAnimationFrame: () => {},
    };
    const src = lift(TOUR, 'function focusables()') + '\n' +
                lift(TOUR, 'function onKeyDown(e)');
    const made = new Function(
        'state', 'getComputedStyle', 'document', 'skip', 'onNext', 'show',
        `${src}; return { focusables, onKeyDown };`
    )(ctx.state, ctx.getComputedStyle, ctx.document, ctx.skip, ctx.onNext, ctx.show);

    return {
        focusables: made.focusables,
        press(key, shiftKey = false, target = null) {
            let prevented = false;
            made.onKeyDown({
                key, shiftKey,
                // `closest` is what the Enter guard consults. A null target
                // models a synthetic event; the card models focus resting on
                // the dialog itself (tabindex="-1").
                target: target || { closest: () => null },
                preventDefault: () => { prevented = true; },
            });
            return prevented;
        },
        button: (n) => ({ closest: (sel) => (sel === 'button' ? n : null) }),
        setFocus(n) { activeElement = n; },
        get focused() { return harness.focused; },
        els: { btnBack, btnNext, skipAll, tooltip },
        calls,
    };
}

test('the Skip pill is inside the aria-modal dialog, not beside it', () => {
    const build = lift(TOUR, 'function buildDom(t)');
    assert.match(build, /tooltip\.appendChild\(skipAll\)/,
        'aria-modal hides everything outside the dialog — Skip must be inside it');
    assert.doesNotMatch(build, /document\.body\.appendChild\(skipAll\)/,
        'the old placement made Skip imperceptible to a screen reader');
    // And the dialog still declares itself one.
    assert.match(build, /role: 'dialog', 'aria-modal': 'true'/);
});

test('the centred card gets a scoped rule for the fixed child', () => {
    // .ms-tour-tooltip.centred has a transform, so it becomes the containing
    // block for its fixed children — without the scoped rule the pill would land inside
    // the card's padding.
    assert.match(CSS, /\.ms-tour-tooltip\.centred > \.ms-tour-skip-all \{/);
    assert.match(CSS, /\.ms-tour-tooltip\.centred \{[^}]*transform: translate\(-50%, -50%\)/,
        'if the transform ever goes, the scoped rule above is no longer needed');
});

test('the pill is in the tab cycle even though offsetParent is null', () => {
    // THE BUG THE LIVE PROBE CAUGHT IN THE FIRST VERSION OF THE FIX.
    // position:fixed reports offsetParent === null, so filtering on it
    // dropped Skip from the cycle on every step whose card is not
    // transformed — which is all of them but welcome and exit.
    const h = harness();
    const names = h.focusables().map((n) => n.name);
    assert.deepEqual(names, ['back', 'next', 'skip'],
        'all three controls, in visual order');
});

test('Tab cycles forward and wraps, never leaving the dialog', () => {
    const h = harness();
    // Focus starts on the card itself (tabindex="-1").
    assert.equal(h.press('Tab'), true, 'Tab must be intercepted');
    assert.equal(h.focused.name, 'back', 'first Tab enters at the first control');
    h.setFocus(h.els.btnBack);
    h.press('Tab');
    assert.equal(h.focused.name, 'next');
    h.setFocus(h.els.btnNext);
    h.press('Tab');
    assert.equal(h.focused.name, 'skip');
    h.setFocus(h.els.skipAll);
    h.press('Tab');
    assert.equal(h.focused.name, 'back', 'and wraps rather than escaping to the page');
});

test('Shift+Tab cycles backward and wraps', () => {
    const h = harness();
    h.press('Tab', true);
    assert.equal(h.focused.name, 'skip', 'from the card, backward enters at the last control');
    h.setFocus(h.els.skipAll);
    h.press('Tab', true);
    assert.equal(h.focused.name, 'next');
    h.setFocus(h.els.btnNext);
    h.press('Tab', true);
    assert.equal(h.focused.name, 'back');
    h.setFocus(h.els.btnBack);
    h.press('Tab', true);
    assert.equal(h.focused.name, 'skip', 'and wraps the other way');
});

test('a hidden control is skipped, not trapped onto', () => {
    // Back is hidden on step 0; Next is hidden for an interactive step. Both
    // use `visibility`, which removes them from the tab order.
    const noBack = harness({ backVisible: false });
    assert.deepEqual(noBack.focusables().map((n) => n.name), ['next', 'skip']);
    noBack.press('Tab');
    assert.equal(noBack.focused.name, 'next');

    const interactive = harness({ nextVisible: false });
    assert.deepEqual(interactive.focusables().map((n) => n.name), ['back', 'skip']);
    interactive.setFocus(interactive.els.btnBack);
    interactive.press('Tab');
    assert.equal(interactive.focused.name, 'skip',
        'Tab must jump the hidden Next, not land on it');
});

test('with nothing focusable, focus is parked on the card', () => {
    const h = harness({ backVisible: false, nextVisible: false, skipVisible: false });
    assert.deepEqual(h.focusables(), []);
    assert.equal(h.press('Tab'), true, 'still intercepted');
    assert.equal(h.focused.name, 'tooltip',
        'better a dead-end inside the dialog than an escape out of it');
});

test('the trap is recomputed per keystroke, not cached', () => {
    // A cached list would trap focus onto a control a later step hides.
    const fn = lift(TOUR, 'function onKeyDown(e)');
    assert.match(fn, /const items = focusables\(\);/,
        'the list must be rebuilt on each Tab');
    assert.doesNotMatch(code(TOUR), /state\.focusables\s*=/,
        'nothing may stash it on state');
});

test('the other tour keys still work, and Tab is handled last', () => {
    const h = harness();
    h.press('Escape');
    h.press('ArrowRight');
    h.press('ArrowLeft');
    h.press('Enter');
    assert.deepEqual(h.calls, ['skip', 'next', 'show:0', 'next'],
        'Escape/arrows/Enter must be untouched by the trap');
});

test('Enter on a focused button activates THAT button, not Next', () => {
    // Confirmed in Chromium before the fix: step 3, focus Back, press Enter,
    // land on step 4. The Enter handler is a document-level listener, so its
    // preventDefault() also cancelled the browser's synthesised click — the
    // button did nothing AND the tour advanced. Adding the Tab trap is what
    // makes the tour buttons reliably reachable, so it stops being a corner case.
    const h = harness();
    const prevented = h.press('Enter', false, h.button(h.els.btnBack));
    assert.equal(prevented, false, 'the click must be allowed through');
    assert.deepEqual(h.calls, [], 'and the tour must not advance');
});

test('Enter with focus on the card itself still advances', () => {
    const h = harness();
    assert.equal(h.press('Enter'), true);
    assert.deepEqual(h.calls, ['next'], 'the card-level shortcut is preserved');
});

test('Enter on Skip leaves the tour instead of advancing past it', () => {
    const h = harness();
    h.press('Enter', false, h.button(h.els.skipAll));
    assert.deepEqual(h.calls, [], 'the button\'s own click handler runs skip()');
});

test('show() re-stamps Back and Skip, not only Next', () => {
    // A mid-tour language flip is a DESIGNED path: step 2 spotlights the
    // language toggle and invites the student to press it. Back and Skip
    // were the only text on the card that stayed in the old language.
    const show = lift(TOUR, 'function show(i)');
    assert.match(show, /state\.els\.btnBack\.textContent = t\('tour\.back', 'Back'\)/);
    assert.match(show, /state\.els\.skipAll\.textContent = t\('tour\.skip-all', 'Skip tour'\)/);
    assert.match(show, /state\.els\.btnNext\.textContent = isLast/, 'Next still stamped too');
});

test('a language flip re-renders the current step, and unhooks on teardown', () => {
    // Re-stamping in show() is inert unless something re-runs show().
    const start = lift(TOUR, 'function start(options)');
    assert.match(start, /state\.onLangChange = \(\) => \{ if \(state && state\.active\) show\(state\.i\); \}/,
        'the guard matters — the event can land after teardown');
    assert.match(start,
        /document\.addEventListener\('marsvet-language-changed', state\.onLangChange\)/);
    const down = lift(TOUR, 'function teardown()');
    assert.match(down,
        /document\.removeEventListener\('marsvet-language-changed', state\.onLangChange\)/,
        'a leaked listener would re-render a torn-down tour on the next flip');
});

test('the scrim stops double-dimming the thing the tour points at', () => {
    // Both dims are rgba(11,16,24,.68). Stacked, the surround transmits
    // .32 × .32 ≈ 10% — but the target inside the cut-out still sat under the
    // scrim's single layer at 32%, so the spotlit control was itself
    // two-thirds obscured. The spotlight's own ring shadow is now the sole
    // dim for the duration of a spotlight step.
    const show = lift(TOUR, 'function show(i)');
    assert.match(show, /const spotlit = !\(!targetEl \|\| !targetUsable \|\| step\.centred\);/,
        'the same three-way test that hides the spotlight must drive the scrim');
    assert.match(show, /if \(!spotlit\) state\.els\.spot\.classList\.add\('hidden'\);/);
    assert.match(show, /state\.els\.scrim\.classList\.toggle\('no-dim', spotlit\)/,
        'toggle, not add — a centred card after a spotlight step must dim again');

    assert.match(CSS, /\.ms-tour-scrim\.no-dim\[data-show\] \{\s*background: transparent;/);
    // The scrim's job of swallowing background clicks must survive.
    const scrim = CSS.slice(CSS.indexOf('.ms-tour-scrim {'));
    assert.match(scrim.slice(0, scrim.indexOf('}')), /pointer-events: auto/,
        'going transparent must not make the scrim click-through');
});

test('the spotlight follows a reflow the page does on its own', () => {
    // Measured before the fix: insert 120px of content above the spotlit
    // control and the ring stays put, 124px adrift, circling empty space.
    // resize and scroll were the only triggers, and a Firestore snapshot
    // landing on the landing screen fires neither.
    const start = lift(TOUR, 'function start(options)');
    assert.match(start, /new ResizeObserver\(\(\) => state\.onResize\(\)\)/,
        'body growth must re-measure');
    assert.match(start, /state\.resizeObs\.observe\(document\.body\)/);
    assert.match(start, /new MutationObserver\(\(\) => state\.onResize\(\)\)/,
        'a same-height swap does not resize the body');
    assert.match(start, /observe\(landing, \{ childList: true, subtree: true \}\)/);
    assert.match(start, /typeof ResizeObserver === 'function'/,
        'guarded — an observer is an enhancement, not a dependency');

    const down = lift(TOUR, 'function teardown()');
    assert.match(down, /state\.resizeObs && state\.resizeObs\.disconnect\(\)/);
    assert.match(down, /state\.mutationObs && state\.mutationObs\.disconnect\(\)/,
        'a live observer would reposition a torn-down tour');

    // Both must share the existing debounce or a mutation burst thrashes.
    const onResize = lift(TOUR, 'function onResize()');
    assert.match(onResize, /cancelAnimationFrame\(resizeRaf\)/);
    assert.match(onResize, /resizeRaf = requestAnimationFrame\(/);
    assert.match(onResize, /if \(!state \|\| !state\.active\) return;/,
        'an observer can fire during teardown');
});

test('an inactive tour swallows nothing', () => {
    const h = harness();
    h.els.tooltip.name = 'tooltip';
    // Simulate teardown between keystrokes.
    const fn = lift(TOUR, 'function onKeyDown(e)');
    assert.match(fn, /if \(!state \|\| !state\.active\) return;/,
        'the guard must stay ahead of every branch, including Tab');
});
