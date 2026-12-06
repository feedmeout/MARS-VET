/**
 * Two modals outside the AR surface that never managed focus.
 *
 * First, the "Your profile" panel: the markup has declared
 * `role="dialog" aria-modal="true"` since it was written, but the JavaScript
 * delivered none of it. openMePanel was one line —
 *
 *     window.openMePanel = function () { ... p.style.display = 'flex'; };
 *
 * — with no `.focus()` anywhere, so focus stayed on the button behind the
 * overlay, Tab walked out into the scenario list that aria-modal declares
 * inert, and closing dropped the student's place entirely.
 *
 * The subtlety is that the panel has THREE close paths — the X, the backdrop
 * click and the Escape handler — and each set `display` directly. Restoring
 * focus in one of them fixes the X and leaves Escape, the fastest way out and
 * the one a keyboard user reaches for, still losing focus. Routing all three
 * through closeMePanel() is what makes a single restore correct, and it is
 * pinned below.
 *
 * Second, the completed-scenario modal: no X, no Escape handler, and exactly one
 * focusable control — "Review submissions" — which navigates away. The only
 * dismissal that kept you on the picker was clicking the thin dark margin
 * around the card, which nothing announced. Tapping the wrong card had no
 * undo that left you where you were.
 *
 * The assertions are STRUCTURAL — both modals are embedded in files far too
 * large to instantiate here (index.html's inline script, and a closure nested
 * several levels inside app.js's scenario-card renderer). They pin the wiring
 * that was missing rather than observing focus move. An earlier fix's sibling test does
 * the behavioural version for the AR overlays.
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
const INDEX = readFileSync(resolve(repo, 'ar-app', 'index.html'), 'utf8');
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');
const I18N = readFileSync(resolve(repo, 'ar-app', 'js', 'login-i18n.js'), 'utf8');
const STATES = readFileSync(resolve(repo, 'ar-app', 'js', 'ms-states.js'), 'utf8');

/** Comments stripped — both fixes quote the code they replaced. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** A `window.<name> = function (...) { … }` body, brace-matched. */
function fn(src, name) {
    const at = src.indexOf('window.' + name + ' = function');
    assert.notEqual(at, -1, name + ' not found — renamed?');
    const open = src.indexOf('{', at);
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
    assert.equal(depth, 0, name + ' braces did not balance');
    const out = src.slice(at, i + 1);
    assert.ok(out.length > 40, name + ' extracted suspiciously short');
    return out;
}

/** The completed-scenario modal's closure, from its marker to renderStateCard. */
function completedBlock() {
    const at = APP.indexOf("h.id = 'completed-state-host'");
    assert.notEqual(at, -1, 'the completed-scenario modal is gone');
    // Back up to the click handler that builds it, forward past the render.
    const from = APP.lastIndexOf('card.addEventListener', at);
    const to = APP.indexOf('data-ms-cta]', at);
    assert.ok(from !== -1 && to !== -1 && to > from, 'could not bound the modal block');
    const out = APP.slice(from, to + 400);
    assert.ok(out.length > 600, 'extracted block suspiciously short');
    return out;
}

// ---------------------------------------------------------------------------
// The profile dialog.
// ---------------------------------------------------------------------------

test('opening the profile dialog moves focus into it', () => {
    // The finding: openMePanel was a single line with no .focus() at all.
    const open = code(fn(INDEX, 'openMePanel'));
    assert.match(open, /\.focus\(\)/, 'open must put focus somewhere inside');
    assert.match(open, /meFocusables\(\)/);
});

test('it remembers which button opened it', () => {
    // There are TWO triggers — the landing header and the scenario header —
    // so a hardcoded me-btn would send a landing-page user to the wrong place.
    const open = code(fn(INDEX, 'openMePanel'));
    assert.match(open, /meReturnTo = \(document\.activeElement/);
    assert.ok(!/getElementById\('me-btn'\)/.test(open),
        'the trigger must be captured, not assumed');
    for (const id of ['landing-me-btn', 'me-btn']) {
        assert.ok(INDEX.includes(`id="${id}"`) , id + ' should still exist');
    }
});

test('closing restores focus to the trigger', () => {
    const close = code(fn(INDEX, 'closeMePanel'));
    assert.match(close, /meReturnTo\.focus\(\)/);
});

test('focus is NOT yanked back if the student has moved on', () => {
    const close = code(fn(INDEX, 'closeMePanel'));
    assert.match(close, /p\.contains\(document\.activeElement\)/);
});

test('ALL THREE close paths go through closeMePanel', () => {
    // The heart of the profile-panel half. Each used to flip display directly;
    // restoring focus in one would fix the X and leave Escape — the fastest
    // exit, and the one a keyboard user reaches for — still dropping focus.
    const src = code(INDEX);
    assert.match(src, /e\.target === p\) window\.closeMePanel\(\)/,
        'the backdrop click must route through closeMePanel');
    assert.match(src, /e\.key === 'Escape'[\s\S]{0,140}window\.closeMePanel\(\)/,
        'Escape must route through closeMePanel');
    assert.ok(INDEX.includes('onclick="closeMePanel()"'), 'the X must still call it');
    // And no path may still flip display behind its back.
    const strays = (src.match(/p\.style\.display = 'none'/g) || []).length;
    assert.equal(strays, 1, 'only closeMePanel itself may hide the panel');
});

test('Tab is trapped inside the dialog', () => {
    // aria-modal="true" declares the scenario list behind it inert; Tab used
    // to walk straight into it anyway.
    const src = code(INDEX);
    assert.match(src, /if \(e\.key !== 'Tab'\) return;/);
    assert.match(src, /e\.shiftKey && document\.activeElement === first/);
    assert.match(src, /!p\.contains\(document\.activeElement\)/);
});

test('closeMePanel is a no-op when already closed', () => {
    // It is now called from three places including a document-level Escape
    // handler that fires on every keypress anywhere on the page.
    const close = code(fn(INDEX, 'closeMePanel'));
    assert.match(close, /if \(!p \|\| p\.style\.display === 'none'\) return;/);
});

test('the markup that promised modal semantics is unchanged', () => {
    assert.match(INDEX, /id="me-panel" role="dialog" aria-modal="true" aria-labelledby="me-title"/);
});

// ---------------------------------------------------------------------------
// The completed-scenario modal.
// ---------------------------------------------------------------------------

test('there is now a visible way out that keeps you on the picker', () => {
    // The finding: only ctaLabel was passed, so renderStateCard drew a single
    // button — one that navigates away.
    const block = code(completedBlock());
    assert.match(block, /secondaryLabel: tt\('state-completed\.close'/);
    assert.match(block, /secondaryHandler: closeCompleted/);
});

test('renderStateCard already supported that pair', () => {
    // Worth pinning: the call site simply never passed it. If the support is
    // ever dropped the fix silently renders nothing.
    assert.match(STATES, /options\.secondaryLabel \? `<button[^`]*data-ms-secondary/);
    assert.match(STATES, /options\.secondaryHandler/);
});

test('Escape closes it', () => {
    // A grep of app.js used to find no keydown handler for the modal's host at all.
    const block = code(completedBlock());
    assert.match(block, /e\.key === 'Escape' \|\| e\.key === 'Esc'/);
    assert.match(block, /closeCompleted\(\)/);
});

test('Tab is trapped', () => {
    const block = code(completedBlock());
    assert.match(block, /if \(e\.key !== 'Tab'\) return;/);
    assert.match(block, /!h\.contains\(document\.activeElement\)/);
});

test('focus moves into the overlay, preferring the exit', () => {
    // Focus was never moved at all. It goes to Close rather than the CTA so
    // the first control a keyboard user meets is the one that does NOT leave
    // the page.
    const block = code(completedBlock());
    assert.match(block, /data-ms-secondary\]'\)/);
    assert.match(block, /secondary \|\| card/);
});

test('the keydown listener is removed when the modal goes', () => {
    // It is on document, in capture. Left behind, every later Escape anywhere
    // on the picker would run the handler.
    const block = code(completedBlock());
    assert.match(block, /removeEventListener\('keydown', onCompletedKey, true\)/);
    // Both exits, not just the Close one — the CTA navigates away, and a
    // failed navigation would leave the page live with a dead listener.
    assert.ok((block.match(/removeEventListener\('keydown'/g) || []).length >= 2,
        'both the close path and the CTA path must detach it');
});

test('the backdrop click still works, and now restores focus too', () => {
    // It was the ONLY dismissal before. Routing it through closeCompleted
    // keeps it working and gives it the focus restore the others get.
    const block = code(completedBlock());
    assert.match(block, /e\.target === h\) closeCompleted\(\)/);
    assert.ok(!/e\.target === h\) h\.remove\(\)/.test(block),
        'the backdrop must not bypass closeCompleted');
});

test('focus returns to the scenario card that opened it', () => {
    // Otherwise a student who tapped the wrong card restarts at the top of
    // the list every time.
    const block = code(completedBlock());
    assert.match(block, /const returnTo = document\.activeElement;/);
    assert.match(block, /returnTo\.focus\(\)/);
});

test('the overlay declares itself a dialog', () => {
    const block = code(completedBlock());
    assert.match(block, /setAttribute\('role', 'dialog'\)/);
    assert.match(block, /setAttribute\('aria-modal', 'true'\)/);
});

test('"Review submissions" still works', () => {
    // The row adds an exit; it does not touch the action the modal exists
    // for.
    const block = code(completedBlock());
    assert.match(block, /student-progress\.html\?scenario=/);
    assert.match(block, /ctaLabel: tt\('state-completed\.cta'/);
});

// ---------------------------------------------------------------------------
// Copy.
// ---------------------------------------------------------------------------

test('the Close label exists in English and Greek', () => {
    const at = I18N.indexOf("'state-completed.close':");
    assert.notEqual(at, -1, 'state-completed.close must be defined');
    const entry = I18N.slice(at, at + 220);
    assert.match(entry, /en: '/);
    assert.match(entry, /el: '/);
    assert.match(entry, /[Ͱ-Ͽ]/, 'the Greek must be real Greek');
});

test('the English fallback at the call site matches the key', () => {
    const en = (I18N.slice(I18N.indexOf("'state-completed.close':"))
        .match(/en: '((?:[^'\\]|\\.)*)'/) || [])[1];
    assert.ok(en, 'no English for state-completed.close');
    assert.ok(APP.includes(`tt('state-completed.close', '${en}')`),
        'the fallback in app.js differs from the key');
});
