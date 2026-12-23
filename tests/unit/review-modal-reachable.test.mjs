/**
 * The pre-submit review stays reachable in the writing page. MV-X-12.
 * Fails against the unmodified tree: 4 of 14.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appSource, loadMethod } from './source.mjs';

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

test('the review cannot grow taller than the viewport', () => {
    // A max-height is declared.
    for (const [name, css] of COPIES) {
        const values = decls(block(css, '.ms-submit-review'), 'max-height');
        assert.ok(values.length > 0, `${name}: .ms-submit-review has no max-height`);
        for (const v of values) {
            assert.match(v, /\b(100|9\d)(vh|dvh|svh)\b/,
                `${name}: max-height "${v}" is not bounded by the viewport`);
        }
    }
});

test('the bound leaves room around the review on a short screen', () => {
    for (const [name, css] of COPIES) {
        for (const v of decls(block(css, '.ms-submit-review'), 'max-height')) {
            assert.match(v, /calc\(\s*100d?vh\s*-\s*48px\s*\)/, name);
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

test('the review is a column, so a region can be chosen to scroll', () => {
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
// The review in the writing page.
// ---------------------------------------------------------------------------

function review(open = true) {
    const listeners = {};
    let section;
    const bar = { insertAdjacentElement(where, el) { assert.equal(where, 'afterend'); section = el; el.parentNode = bar; } };
    const screen = { querySelector: sel => sel === '#writing-actions' ? bar : null };
    const node = tag => ({
        tag, attrs: {}, style: {}, setAttribute(k, v) { this.attrs[k] = v; },
        querySelector: sel => ({ addEventListener(k, cb) { listeners[sel] = cb; }, focus() {} }),
        addEventListener(k, cb) { listeners[k] = cb; }, remove() { section = null; }, appendChild() {},
    });
    const document = {
        createElement: node, body: node('body'), querySelector: sel => sel === '.screen.active' ? screen : null,
        addEventListener(k, cb) { listeners[k] = cb; }, removeEventListener(k) { delete listeners[k]; },
    };
    const window = {};
    const MV = { i18n: { loginT: (_, fallback) => fallback }, html: { escape: s => s, opener: () => document.activeElement } };
    new Function('window', 'document', 'MV', 'requestAnimationFrame', MS_STATES)(window, document, MV, () => {});
    if (!open) return { window, document, listeners, get section() { return section; } };
    const result = window.MarsStates.showSubmitReview({ checklist: [{ label: 'A report' }] });
    return { result, listeners, get section() { return section; } };
}

test('a stale review cannot submit after leaving, changing station, handing over or sending elsewhere', async () => {
    for (const action of ['leave', 'move', 'confirm', 'handover', 'sent']) {
        const r = review(false);
        const screen = { classList: { add() {} } };
        Object.assign(r.document, { getElementById: id => id === 'ar-screen' ? screen : null, querySelectorAll: () => [] });
        r.window.scrollTo = () => {};
        const app = {
            currentScenario: { id: 's', locations: [{}, {}] }, currentLocationIndex: 0,
            _revisionReadOnly: () => false, _isScenarioCompleted: () => false, _isDesignatedWriter: () => true,
            _outsideTheLesson: () => false, _writerNotInResearch: () => false, _reportClosed: () => false,
            _getWritingResponseStats: () => ({ mode: 'text', userText: 'Report' }), saveDraft: assert.fail,
            _isPaperStudent: () => false, _flushDraftAutosave() {}, _relocateChromeIntoScreen() {}, renderCurrentLocation() {}
        };
        for (const name of ['submitWritingTask', '_submitWritingTaskInner', '_writingSubmitKey', '_writingSubmitKeyFor', 'showScreen', 'navigateLocation']) {
            app[name] = loadMethod(appSource(), name, { window: r.window, document: r.document });
        }
        const result = app.submitWritingTask();
        assert.ok(r.section);
        if (action === 'leave') app.showScreen('ar-screen');
        if (action === 'move') app.navigateLocation(1);
        if (action === 'confirm') {
            r.listeners['[data-ms-submit]']();
            app.currentLocationIndex++;
        }
        if (action === 'handover' || action === 'sent') {
            r.listeners['[data-ms-submit]']();
            if (action === 'handover') app._isDesignatedWriter = () => false;
            else app._teamReportsSent = new Set([app._writingSubmitKey()]);
        }
        assert.equal(r.section, null, action);
        await result;
        assert.equal(app._submitting, false);
        assert.equal(r.listeners.input, undefined);
    }
});

test('the labelled review follows the Submit bar without a modal or a Tab trap', async () => {
    const r = review();
    assert.equal(r.section?.tag, 'section');
    assert.equal(r.section.attrs['aria-modal'], undefined);
    assert.ok(r.section.innerHTML.includes(r.section.attrs['aria-labelledby']));
    assert.match(r.section.innerHTML, /A report/);
    r.listeners.keydown({ key: 'Tab', preventDefault: assert.fail });
    r.listeners['[data-ms-submit]']();
    assert.equal(await r.result, 'submit');
    assert.equal(r.section, null);
});

test('Keep editing and Escape remove the review and resolve as cancel', async () => {
    for (const esc of [true, false]) {
        const r = review();
        assert.ok(r.section);
        if (esc) r.listeners.keydown({ key: 'Escape', preventDefault() {} });
        else r.listeners['[data-ms-cancel]']();
        assert.equal(await r.result, 'cancel');
        assert.equal(r.section, null);
    }
});

test('editing the report dismisses the old checklist before it can be confirmed', async () => {
    const r = review();
    assert.ok(r.section);
    r.listeners.input({ target: { closest: sel => sel === '.writing-area' } });
    assert.equal(await r.result, 'cancel');
    assert.equal(r.section, null);
    assert.equal(r.listeners.input, undefined);
});

test('centring survives on a screen with room for it', () => {
    assert.doesNotMatch(MS_STATES, /ms-modal-scrim/);
    for (const [name, css] of COPIES) {
        assert.deepEqual(decls(block(css, '.ms-submit-review'), 'margin'), ['auto'], name);
    }
});

// ---------------------------------------------------------------------------
// Guards.
// ---------------------------------------------------------------------------

test('the review this fixes is still the one the submit flow shows', () => {
    // A geometry contract on a dialog nothing renders would tick the row
    // without helping anyone.
    const app = appSource();
    assert.match(app, /!isAutoSubmit\s*&&\s*window\.MarsStates/);
    assert.match(app, /showSubmitReview\(/);
    assert.match(MS_STATES, /function showSubmitReview\(/);
    assert.match(MS_STATES, /class="ms-review-submit"/);
});

test('the undo strip is untouched — it is not inside the review', () => {
    // .ms-review-undo is documented in the component header as if it were a
    // child of .ms-submit-review, but showUndoWindow puts it in the page as
    // its own strip (placeInPage: after the Submit bar, or under a screen's
    // header, not fixed over the screen's foot). It is deliberately outside
    // the row's scope.
    assert.match(MS_STATES, /strip\.className = 'ms-review-undo'/);
    assert.match(MS_STATES, /placeInPage\(strip\);/);
    assert.doesNotMatch(MS_STATES, /position:fixed;[^']*bottom:20px/);
    for (const [name, css] of COPIES) {
        const rule = block(css, '.ms-review-undo');
        assert.equal(decls(rule, 'max-height').length, 0, name);
        assert.equal(decls(rule, 'flex').length, 0, name);
    }
});
