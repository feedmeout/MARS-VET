/**
 * The role briefing rendered teacher-typed perspective text as markup.
 *
 * briefing-v2.js builds the AR_ASYMMETRIC briefing card as an HTML string.
 * roleInstructions and roleExclusiveInfo went through the app's escaping
 * formatters, but the four Rashomon perspective fields — timeframe,
 * witness, scene and keyDetail — were concatenated raw: into .bv2-headwhen,
 * .bv2-when, .bv2-lead, .bv2-body and the KEY DETAIL box.
 *
 * keyDetail is teacher-typed. The hub's Scene Builder stores each hotspot's
 * key-detail textarea verbatim (sbSetHotspotField) and, on publish, joins
 * `${label}: ${keyDetail}` lines into
 * content.narrativePerspectives[role].keyDetail of the customScenarios doc;
 * app.loadCustomScenarios overlays that doc onto SCENARIOS_DATA unchanged,
 * RashomonNarrative.getRawPerspective hands it back and the renderer put it
 * straight into innerHTML on every student device in the class. Observed by
 * running briefing-v2.js in node:vm with a keyDetail of
 * 'Boiler: <img src=x onerror=alert(1)>': the <img> reached the output
 * verbatim in the key box, and the same payload in witness/scene/timeframe
 * reached .bv2-lead, .bv2-body and .bv2-headwhen.
 *
 * The same perspective strings were also interpolated raw by
 * collaboration-ui.js createTimelineAssemblyPanel (entry.timeframe,
 * entry.keyDetail on the per-role timeline cards). The cards no longer print
 * them at all (cases 6 and 7, rewritten).
 *
 * Fixed: getPerspective escapes all four fields once with bv2Esc, the
 * helper the same file already used for its formatter fallbacks, so every
 * concatenation below it is safe; the timeline cards escaped the two strings
 * they printed with the same replacer createIntegrationFeedback uses, and
 * now print neither.
 *
 * DELIBERATELY NOT CHANGED: newlines. The hub joins multiple key details
 * with '\n' and 144 built-in witness/scene strings contain one; they
 * collapsed to a space inside <p> before and still do — turning them into
 * <br> would restyle every built-in briefing, which is not the escaping defect.
 * The built-in data's bare ampersands ("Food & Beverage", "F&B") now ship
 * as &amp;, which the browser paints identically.
 *
 * Fails against the unmodified tree: 5 of 7
 * (cases 3 and 7 pin behaviour that was already true).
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const BV2 = read('ar-app/js/briefing-v2.js');
const COLLAB = read('ar-app/js/collaboration-ui.js');

const PAYLOAD = '<img src=x onerror=alert(1)>';

/** Run briefing-v2.js for real and render one asymmetric briefing (as r41 does). */
function render({ roles = ['narrator'], perspectives } = {}) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout,
        Array, Object, String, Boolean, Number, Math, JSON, Date, RegExp, Error,
        document: {
            querySelector: () => null,
            querySelectorAll: () => [],
            addEventListener() {},
            documentElement: {},
        },
    };
    ctx.window = ctx;
    ctx.MutationObserver = function () { return { observe() {} }; };
    function AppStub() {}
    AppStub.prototype.showRoleActions = function () {};
    AppStub.prototype.renderAsymmetricConditionContent = function () { return ''; };
    const app = new AppStub();
    app.currentRole = roles[0];
    app.currentLanguage = 'en';
    app.currentScenario = { id: 'week-1' };
    app._getEffectiveRoles = () => roles;
    app.getText = (v) => (v && typeof v === 'object' ? v.en : (v || ''));
    ctx.window.app = app;
    ctx.window.ConditionSystem = { isAsymmetric: () => true };
    ctx.window.RashomonNarrative = {
        isActive: () => true,
        getRawPerspective: (role) => (perspectives || {})[role] || null,
    };
    vm.createContext(ctx);
    vm.runInContext(BV2, ctx);
    return app.renderAsymmetricConditionContent.call(app, { name: { en: 'Loc' } }, 'Narrator');
}

const P = (over = {}) => ({
    timeframe: { en: '12:15 PM — THE CUSTOMER COMPLAINT' },
    witness: { en: 'Nikos Stavros, the restaurant manager, calling…' },
    scene: { en: 'The kitchen is in full swing.' },
    keyDetail: { en: 'You have been propping the cooler door open with a crate.' },
    ...over,
});

test('case 1: a custom-scene key detail cannot parse as markup in the KEY DETAIL box', () => {
    const html = render({ perspectives: { narrator: P({ keyDetail: { en: 'Boiler: ' + PAYLOAD } }) } });
    const box = html.slice(html.indexOf('<section'));
    assert.ok(!box.includes('<img'), 'the payload must not reach the box as a tag');
    assert.ok(box.includes('Boiler: &lt;img src=x onerror=alert(1)&gt;'), 'it is shown as text');
});

test('case 2: witness, scene and the header timeframe are escaped too', () => {
    const html = render({
        perspectives: {
            narrator: P({
                timeframe: { en: 'MORNING ' + PAYLOAD },
                witness: { en: 'Witness ' + PAYLOAD },
                scene: { en: 'Scene ' + PAYLOAD },
            }),
        },
    });
    assert.ok(!html.includes('<img'), 'no field may inject a tag');
    assert.match(html, /bv2-headwhen">MORNING &lt;img/, 'header timeframe');
    assert.match(html, /bv2-lead">Witness &lt;img/, 'witness');
    assert.match(html, /bv2-body">Scene &lt;img/, 'scene');
});

test('case 3: plain built-in text renders exactly as before', () => {
    const html = render({ perspectives: { narrator: P() } });
    assert.ok(html.includes('12:15 PM — THE CUSTOMER COMPLAINT'));
    assert.ok(html.includes('Nikos Stavros, the restaurant manager, calling…'));
    assert.ok(html.includes('The kitchen is in full swing.'));
    assert.ok(html.includes('propping the cooler door open with a crate.'));
});

test('case 4: a placeholder like "<head of department>" survives as text instead of swallowing the box', () => {
    const html = render({ perspectives: { narrator: P({ keyDetail: { en: 'Recipient: <head of department> — reply by noon' } }) } });
    const box = html.slice(html.indexOf('<section'));
    assert.ok(box.includes('Recipient: &lt;head of department&gt; — reply by noon'));
});

test('case 5: the escape happens once, in getPerspective, so no later concatenation can miss it', () => {
    // Updated with the key-detail-only guard: each field goes through
    // txt() (a missing field reads as empty; app.getText would throw) and
    // then bv2Esc, still once and still in getPerspective.
    assert.match(BV2, /var txt = function \(v\) \{ return v \? \(app\.getText\(v\) \|\| ''\) : ''; \};/);
    assert.match(BV2, /timeframe: bv2Esc\(txt\(raw\.timeframe\)\)/);
    assert.match(BV2, /witness: {3}bv2Esc\(txt\(raw\.witness\)\)/);
    assert.match(BV2, /scene: {5}bv2Esc\(txt\(raw\.scene\)\)/);
    assert.match(BV2, /keyDetail: bv2Esc\(txt\(raw\.keyDetail\)\)/);
});

test('case 5b: a Scene Builder perspective holding only a key detail renders, with the REAL getText', () => {
    // hub.html's Scene Builder rebuilds narrativePerspectives[role].keyDetail
    // from the scene's hotspots and creates the entry when the location had
    // none, so a custom scene can publish { keyDetail, keyDetailSource }
    // and nothing else. app.getText(undefined) throws, and getPerspective
    // called it for all four fields: the whole asymmetric briefing threw.
    const realGetText = function (obj) {
        if (typeof obj === 'string') return obj;
        return obj[this.currentLanguage] || obj.en || '';
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout,
        Array, Object, String, Boolean, Number, Math, JSON, Date, RegExp, Error,
        document: { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: {} },
    };
    ctx.window = ctx;
    ctx.MutationObserver = function () { return { observe() {} }; };
    function AppStub() {}
    AppStub.prototype.showRoleActions = function () {};
    AppStub.prototype.renderAsymmetricConditionContent = function () { return ''; };
    const app = new AppStub();
    app.currentRole = 'narrator';
    app.currentLanguage = 'en';
    app.currentScenario = { id: 'custom-1' };
    app._getEffectiveRoles = () => ['narrator'];
    app.getText = realGetText;
    ctx.window.app = app;
    ctx.window.ConditionSystem = { isAsymmetric: () => true };
    ctx.window.RashomonNarrative = {
        isActive: () => true,
        getRawPerspective: () => ({ keyDetail: { en: 'Boiler: <b>loud</b>', el: 'x' }, keyDetailSource: 'customScene' }),
    };
    vm.createContext(ctx);
    vm.runInContext(BV2, ctx);
    let html;
    assert.doesNotThrow(() => { html = app.renderAsymmetricConditionContent.call(app, { name: { en: 'Loc' } }, 'Narrator'); });
    assert.ok(html.includes('bv2-keybox'), 'the key detail box renders');
    assert.ok(html.includes('Boiler: &lt;b&gt;loud&lt;/b&gt;'), 'escaped');
    assert.ok(!html.includes('bv2-persp'), 'and no empty Read block is left behind');
    // The fallback card in app.js has the same guard.
    const APP = read('ar-app/app.js');
    assert.match(APP, /const field = \(v\) => \(v \? \(this\.getText\(v\) \|\| ''\) : ''\);\s*\n\s*const perspective = \{\s*\n\s*role: role,\s*\n\s*timeframe: field\(rawPerspective\.timeframe\),/);
});

/** Run collaboration-ui.js for real and build one timeline panel. */
function renderTimeline(entry) {
    const mkEl = () => {
        const el = {
            style: { cssText: '' },
            set innerHTML(v) { el._html = v; },
            get innerHTML() { return el._html || ''; },
            setAttribute() {}, getAttribute() { return null; },
            appendChild() {}, remove() {}, addEventListener() {},
            querySelector: () => null, querySelectorAll: () => [],
        };
        return el;
    };
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout: () => 0, clearTimeout: () => {},
        document: {
            createElement: () => mkEl(),
            getElementById: () => null,
            body: { appendChild: () => {} },
            head: { appendChild: () => {} },
            querySelector: () => null, querySelectorAll: () => [],
            addEventListener: () => {},
        },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.ConditionSystem = { shouldShowTimelineAssembly: () => true, isAsymmetric: () => true };
    vm.createContext(ctx);
    vm.runInContext(COLLAB, ctx, { filename: 'collaboration-ui.js' });
    const panel = ctx.window.CollabUI.createTimelineAssemblyPanel({
        completeness: 25, timeline: [entry], missingRoles: ['narrator', 'recorder', 'critic'],
    });
    return panel.innerHTML;
}

// Cases 6 and 7 REWRITTEN when the timeline cards stopped printing the
// shared perspective: a card is the sharer's role and a tick, because the
// timeframe and key detail are the sharer's private piece and the cards are
// on every teammate's device (tests/unit/share-shows-role-only.test.mjs).
// They pinned that the printed strings were escaped; they now pin that
// neither string, escaped or raw, reaches the card.

test('case 6: the timeline cards print neither timeframe nor keyDetail, so no tag can come from them', () => {
    const html = renderTimeline({ role: 'navigator', timeframe: 'AM ' + PAYLOAD, keyDetail: 'Fact ' + PAYLOAD });
    assert.ok(!html.includes('<img'), 'no tag from the perspective data');
    assert.ok(!html.includes('AM &lt;img') && !html.includes('Fact &lt;img'), 'nor the escaped text');
});

test('case 7: a shared timeline card shows the role and a tick', () => {
    const html = renderTimeline({ role: 'navigator', timeframe: '08:00 — MORNING', keyDetail: 'The valve was open.' });
    assert.ok(!html.includes('08:00 — MORNING'));
    assert.ok(!html.includes('The valve was open.'));
    assert.ok(html.includes('rashomon-timeline-card'));
    assert.match(html, />Navigator<\/div>\s*<div[^>]*>✓<\/div>/);
});
