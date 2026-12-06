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
 * Rewritten 3 Dec 2026 for the v3 station page: briefing-v2.js is gone. The
 * card, the shared team brief and the demo's opened teammate piece are drawn
 * by js/briefing-v3.js from js/brief-model.js, which reads the perspective
 * from the location (content.narrativePerspectives, where the Scene Builder
 * publishes it) and returns it as authored; the renderer escapes every field
 * once, at the sink. Cases 1 to 5b now run the real modules and pin the same
 * property there: the payload in any of the four fields reaches no surface
 * as a tag, plain text and placeholders read as text, nothing is escaped
 * twice, and a perspective holding only a key detail renders with no empty
 * line. app.js keeps no fallback card of its own any more (its
 * renderAsymmetricConditionContent is a call into the module), so case 5b's
 * second half pins that instead. Cases 6 and 7 are unchanged.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): the key detail
 * concatenated without esc(), or escaped in the model as well, fails cases
 * 1, 4, 5 and 5b; the who and scene line or the clock without esc() fails
 * case 2; a who line drawn when the perspective has none fails case 5b.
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
const COLLAB = read('ar-app/js/collaboration-ui.js');
const MODEL = read('ar-app/js/brief-model.js');

const PAYLOAD = '<img src=x onerror=alert(1)>';

/** brief-model.js and briefing-v3.js in a realm, as index.html loads them. */
function v3() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, getElementById: () => null },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return ctx;
}

/** A location whose roles carry the given perspectives (and nothing else). */
const locationWith = (perspectives) => ({ content: { narrativePerspectives: perspectives } });

/** Run the real role card for one or more held roles (as showRoleActions does). */
function render({ roles = ['narrator'], perspectives } = {}) {
    const ctx = v3();
    const app = {
        currentRole: roles[0], currentLanguage: 'en', currentLocationIndex: 0,
        currentScenario: { id: 'week-1' }, _getEffectiveRoles: () => roles, _isGuestSolo: () => false,
    };
    return ctx.MarsBriefingV3.roleCard(app, locationWith(perspectives || {}));
}

/** The same perspectives on the shared brief and on the demo's opened teammate piece. */
function renderOthers(perspectives) {
    const ctx = v3();
    const loc = locationWith(perspectives);
    const app = {
        currentRole: 'navigator', currentLanguage: 'en', currentLocationIndex: 0,
        currentScenario: { id: 'week-1' }, _getEffectiveRoles: () => ['navigator'], _hasResearchArm: () => true,
    };
    const M = ctx.MARSVET_BriefModel;
    return {
        brief: ctx.MarsBriefingV3.teamBrief(app, loc),
        piece: ctx.MarsBriefingV3.html.strip({ lang: 'en', demo: true, button: null,
            tiles: [{ role: 'narrator', state: 'told', mine: false, piece: M.forRole(loc, 'narrator', 'en') }] }),
    };
}

const P = (over = {}) => ({
    timeframe: { en: '12:15 PM — THE CUSTOMER COMPLAINT' },
    witness: { en: 'Nikos Stavros, the restaurant manager, calling…' },
    scene: { en: 'The kitchen is in full swing.' },
    keyDetail: { en: 'You have been propping the cooler door open with a crate.' },
    ...over,
});

/** The key detail block of a card or piece. */
const keyBlock = (html) => html.slice(html.indexOf('<div class="bv3-key">'), html.indexOf('</div>', html.indexOf('<div class="bv3-key">')));

test('case 1: a custom-scene key detail cannot parse as markup in the key detail block', () => {
    const html = render({ perspectives: { narrator: P({ keyDetail: { en: 'Boiler: ' + PAYLOAD } }) } });
    const box = keyBlock(html);
    assert.ok(box.length > 0, 'the card has its key detail');
    assert.ok(!html.includes('<img'), 'the payload must not reach the card as a tag');
    assert.ok(box.includes('Boiler: &lt;img src=x onerror=alert(1)&gt;'), 'it is shown as text');
    const others = renderOthers({ narrator: P({ keyDetail: { en: 'Boiler: ' + PAYLOAD } }) });
    for (const [name, out] of Object.entries(others)) {
        assert.ok(!out.includes('<img'), name + ': no tag');
        assert.ok(out.includes('Boiler: &lt;img src=x onerror=alert(1)&gt;'), name + ': shown as text');
    }
});

test('case 2: witness, scene and the header timeframe are escaped too', () => {
    const persp = {
        narrator: P({
            timeframe: { en: 'MORNING ' + PAYLOAD },
            witness: { en: 'Witness ' + PAYLOAD },
            scene: { en: 'Scene ' + PAYLOAD },
        }),
    };
    const html = render({ perspectives: persp });
    assert.ok(!html.includes('<img'), 'no field may inject a tag');
    assert.match(html, /bv3-clock">[\s\S]*?<span>MORNING &lt;img/, 'header timeframe');
    assert.match(html, /bv3-who">Witness &lt;img[^<]*Scene &lt;img/, 'witness and scene');
    for (const [name, out] of Object.entries(renderOthers(persp))) {
        assert.ok(!out.includes('<img'), name + ': no field may inject a tag');
    }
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
    assert.ok(keyBlock(html).includes('Recipient: &lt;head of department&gt; — reply by noon'));
});

test('case 5: the model returns the text as authored and the renderer escapes it once, at the sink', () => {
    // Escaped once: an ampersand reads &amp;, never &amp;amp;.
    const ctx = v3();
    const loc = locationWith({ narrator: P({ keyDetail: { en: 'Food & Beverage <b>' } }) });
    assert.equal(ctx.MARSVET_BriefModel.forRole(loc, 'narrator', 'en').keyDetail, 'Food & Beverage <b>',
        'the model escapes nothing');
    const html = render({ perspectives: { narrator: P({ keyDetail: { en: 'Food & Beverage <b>' } }) } });
    assert.ok(html.includes('Food &amp; Beverage &lt;b&gt;'), 'the renderer escapes it');
    assert.ok(!html.includes('&amp;amp;') && !html.includes('&amp;lt;'), 'and only once');
    assert.ok(!/replace\(\/&\/g|&amp;|&lt;/.test(MODEL.replace(/\/\*[\s\S]*?\*\//g, '')), 'no escaping in the model');
});

test('case 5b: a Scene Builder perspective holding only a key detail renders, with no empty line', () => {
    // hub.html's Scene Builder rebuilds narrativePerspectives[role].keyDetail
    // from the scene's hotspots and creates the entry when the location had
    // none, so a custom scene can publish { keyDetail, keyDetailSource }
    // and nothing else.
    const only = { narrator: { keyDetail: { en: 'Boiler: <b>loud</b>', el: 'x' }, keyDetailSource: 'customScene' } };
    let html;
    assert.doesNotThrow(() => { html = render({ perspectives: only }); });
    assert.ok(html.includes('class="bv3-key"'), 'the key detail renders');
    assert.ok(html.includes('Boiler: &lt;b&gt;loud&lt;/b&gt;'), 'escaped');
    assert.ok(!html.includes('bv3-who') && !html.includes('bv3-clock'), 'and no empty who line or clock is left behind');
    // There is no second, app.js copy of the card to keep in step: the
    // method is a call into the module.
    const APP = read('ar-app/app.js');
    assert.match(APP, /renderAsymmetricConditionContent\(location, roleName\) \{\s*return window\.MarsBriefingV3 \? window\.MarsBriefingV3\.roleCard\(this, location\) : '';\s*\}/);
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
