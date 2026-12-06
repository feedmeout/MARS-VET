/**
 * Toggling the language threw the student off the tab they were reading.
 *
 * setLanguage() re-runs renderCurrentLocation() when a scenario is active,
 * which goes through showRoleActions() and rebuilds the briefing card from
 * scratch. The rebuilt card hardcodes its state:
 *
 *     var initialTab = hasJob ? 'job' : 'read';
 *     '<div class="bv2-card" data-tab="' + initialTab + '" ...'
 *     '<button ... class="bv2-tab on" ... \'job\'>'
 *
 * Nothing preserved the tab. A student part-way through the report on "Read"
 * who switched EN/EL landed back on "Your job", with nothing explaining why —
 * and the report is the asymmetric condition's whole payload.
 *
 * The restore is by NAME via a data-bv2-tab attribute, not by matching the
 * onclick string, which would work today and break the moment the handler is
 * rewritten. Selecting a tab now has exactly one implementation (applyTab),
 * shared by the click path and the restore path, so they cannot drift.
 *
 * The tests are BEHAVIOURAL: briefing-v2.js loads whole, so the real tab/restore
 * functions run against a small DOM and the assertions are about what ends up
 * selected. The app.js wiring is necessarily structural.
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
const BV2 = readFileSync(resolve(repo, 'ar-app', 'js', 'briefing-v2.js'), 'utf8');
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// A DOM just large enough for a card with a tab strip.
// ---------------------------------------------------------------------------

function makeCard({ tabs = ['job', 'read'], tab = 'job' } = {}) {
    const attrs = new Map([['data-tab', tab]]);
    const buttons = tabs.map((name) => {
        const cls = new Set(name === tab ? ['bv2-tab', 'on'] : ['bv2-tab']);
        const bAttrs = new Map([['data-bv2-tab', name]]);
        const btn = {
            name,
            classList: {
                add: (c) => cls.add(c),
                remove: (c) => cls.delete(c),
                contains: (c) => cls.has(c),
            },
            getAttribute: (k) => (bAttrs.has(k) ? bAttrs.get(k) : null),
            closest: () => card,
        };
        return btn;
    });
    const card = {
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        setAttribute: (k, v) => attrs.set(k, v),
        querySelectorAll: () => buttons.slice(),
        querySelector: (sel) => {
            const m = sel.match(/data-bv2-tab="([^"]+)"/);
            if (!m) return null;
            return buttons.filter((b) => b.name === m[1])[0] || null;
        },
        _buttons: buttons,
    };
    return card;
}

/** Load briefing-v2.js for real, with `card` as the only .bv2-card present. */
function load(card) {
    const ctx = {
        window: {}, document: {
            querySelector: (sel) => (sel === '.bv2-card' ? card : null),
            querySelectorAll: () => [],
            addEventListener() {},
            createElement: () => ({ style: {}, classList: { add() {}, remove() {} },
                                    setAttribute() {}, appendChild() {} }),
        },
        console: { log() {}, warn() {}, error() {} },
        // Every global the module consults must be present: an absent one
        // throws at load and every assertion below fails for a reason that
        // has nothing to do with tabs.
        setTimeout, clearTimeout, setInterval, clearInterval,
        Array, Object, String, Boolean, Number, Math, JSON, Date, RegExp, Error,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(BV2, ctx);
    const api = ctx.window.MarsBriefingV2;
    assert.ok(api, 'briefing-v2.js did not export MarsBriefingV2');
    return api;
}

const selected = (card) => card._buttons.filter((b) => b.classList.contains('on')).map((b) => b.name);

// ---------------------------------------------------------------------------
// Behaviour.
// ---------------------------------------------------------------------------

test('a rebuilt card can be put back on the tab that was showing', () => {
    // The finding. The rebuild always lands on 'job'; restoreTab is what undoes it.
    const card = makeCard({ tab: 'job' });      // as freshly rebuilt
    const api = load(card);
    assert.equal(api.restoreTab('read'), true);
    assert.equal(card.getAttribute('data-tab'), 'read');
});

test('restoring also moves the highlighted button', () => {
    // data-tab alone would show the read panel with "Your job" still lit —
    // worse than the bug, because the card would contradict itself.
    const card = makeCard({ tab: 'job' });
    const api = load(card);
    api.restoreTab('read');
    assert.deepEqual(selected(card).join(','), 'read');
});

test('the tab showing before a rebuild can be read back', () => {
    const card = makeCard({ tab: 'read' });
    const api = load(card);
    assert.equal(api.currentTab(), 'read');
});

test('currentTab is null when there is no card', () => {
    // The AR screen is not always showing a briefing; setLanguage must not
    // throw on the scenario list.
    const api = load(null);
    assert.equal(api.currentTab(), null);
    assert.equal(api.restoreTab('read'), false);
});

test('restoring a tab the card does not have is refused', () => {
    // A single-tab card (report-only, or job-only) has no strip. Forcing
    // data-tab would show a panel with no control to leave it.
    const card = makeCard({ tabs: ['read'], tab: 'read' });
    const api = load(card);
    assert.equal(api.restoreTab('job'), false);
    assert.equal(card.getAttribute('data-tab'), 'read', 'it must be left alone');
});

test('restoring nothing is a no-op, not a reset', () => {
    const card = makeCard({ tab: 'read' });
    const api = load(card);
    assert.equal(api.restoreTab(null), false);
    assert.equal(card.getAttribute('data-tab'), 'read');
});

test('clicking a tab still works and still deselects the others', () => {
    // The click path was refactored to share applyTab; it must be unchanged
    // in behaviour.
    const card = makeCard({ tab: 'job' });
    const api = load(card);
    const readBtn = card._buttons.filter((b) => b.name === 'read')[0];
    api.tab(readBtn, 'read');
    assert.equal(card.getAttribute('data-tab'), 'read');
    assert.deepEqual(selected(card).join(','), 'read');
});

test('restore and click leave the card in the same state', () => {
    // They share applyTab precisely so they cannot drift apart.
    const a = makeCard({ tab: 'job' });
    const apiA = load(a);
    apiA.tab(a._buttons.filter((b) => b.name === 'read')[0], 'read');

    const b = makeCard({ tab: 'job' });
    const apiB = load(b);
    apiB.restoreTab('read');

    assert.equal(a.getAttribute('data-tab'), b.getAttribute('data-tab'));
    assert.equal(selected(a).join(','), selected(b).join(','));
});

// ---------------------------------------------------------------------------
// Wiring and the assumption it rests on.
// ---------------------------------------------------------------------------

test('setLanguage captures the tab before re-rendering and puts it back after', () => {
    const at = APP.indexOf('// Re-render current view if a scenario is active');
    assert.notEqual(at, -1, 'the setLanguage re-render site moved');
    // Widened from 1400: the block grew when the language re-render was
    // marked as a translation pass rather than a station arrival, and a fixed
    // byte window silently pushed restoreTab out of view. Slice to the end of
    // the branch instead of guessing a length.
    const block = code(APP.slice(at, at + 3200));
    const iCapture = block.indexOf('MarsBriefingV2.currentTab()');
    const iRender = block.indexOf('this.renderCurrentLocation()');
    const iRestore = block.indexOf('MarsBriefingV2.restoreTab(keepTab)');
    assert.ok(iCapture !== -1 && iRender !== -1 && iRestore !== -1, 'wiring missing');
    assert.ok(iCapture < iRender, 'the tab must be read BEFORE the card is destroyed');
    assert.ok(iRender < iRestore, 'and restored AFTER it is rebuilt');
});

test('the re-render really is synchronous', () => {
    // The restore runs on the next line. If renderCurrentLocation or
    // showRoleActions ever became async, the card would not exist yet and
    // the fix would fail silently.
    assert.match(APP, /\n    renderCurrentLocation\(\) \{/, 'renderCurrentLocation must not be async');
    assert.match(APP, /\n    showRoleActions\(\) \{/, 'showRoleActions must not be async');
});

test('the tab buttons carry the name the restore matches on', () => {
    assert.match(BV2, /data-bv2-tab="job"/);
    assert.match(BV2, /data-bv2-tab="read"/);
});

test('the restore does not match on the onclick string', () => {
    // That would work today and break silently the moment the handler is
    // rewritten.
    const at = BV2.indexOf('restoreTab: function');
    const fn = code(BV2.slice(at, at + 800));
    assert.ok(!/onclick/.test(fn));
    assert.match(fn, /\.bv2-tab\[data-bv2-tab="/);
});

test('selecting a tab has exactly one implementation', () => {
    // Before, `tab` owned the logic; a second copy in the restore path would
    // drift the first time either changed.
    const stripped = code(BV2);
    assert.equal((stripped.match(/function applyTab\(/g) || []).length, 1);
    assert.equal((stripped.match(/classList\.remove\('on'\)/g) || []).length, 1,
        'deselect logic must live only in applyTab');
});
