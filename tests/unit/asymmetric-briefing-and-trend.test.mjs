/**
 * Two properties of the AR_ASYMMETRIC arm's own surfaces.
 *
 * 1. THE BRIEFING APPLIES THE ASYMMETRIC MARKER RULE.
 *
 * js/role-marker.js holds the rule:
 *
 *     stripLeading()  ASYMMETRIC: the card header already names the role, so
 *                     the opening heading is redundant; the INTERIOR ones
 *                     separate the blocks of a concatenated roleExclusiveInfo.
 *     stripAll()      SYMMETRIC: every card carries the union of all four
 *                     roles' evidence, so a "NAVIGATOR ONLY:" on a card the
 *                     Narrator is holding contradicts the sheet.
 *
 * The marker rule lives in js/brief-model.js (forRole strips the leading marker
 * by default and every marker only when asked, { marker: 'all' }), while
 * js/briefing-v3.js picks the rule per surface: the role card takes the default,
 * the shared team brief asks for 'all'. Cases 1, 3, 4 and 5 pin that by running
 * the modules: the asymmetric card keeps the interior headings, and each block
 * stays its own paragraph or list, so two pieces of private evidence do not run
 * together (formatExclusiveInfo drops blank lines); the shared brief strips
 * every heading; role-marker.js loads before the model; without it the clue is
 * shown untouched and not thrown over. The PAPER_ASYMMETRIC printed slip keeps
 * the interior headings, so the same authored text reads the same to both halves
 * of one factor level. Case 2 sweeps the tree for inline copies of the marker
 * rule: it names no files, because a check that names two files misses a third.
 *
 * 2. LIVING STORY REPORTS THE TREND FROM THE LAST TICK.
 *
 * calculateHealth measures `overall - this._previousHealth`. _previousHealth is
 * advanced on the line below the store, so it holds the value from the previous
 * tick, and a real change is reported once. A steady +4 per tick (inside the ±5
 * 'stable' band) must read 'stable' and not accumulate to +8 across two ticks,
 * and the first ticks must not be measured against the constructor's hardcoded
 * 50. _recalculateOverall, the other implementation of the same computation,
 * agrees. `trend` is one of only three fields in living_story_health, the
 * AR_ASYMMETRIC arm's own adaptive-coaching log.
 *
 * Mutations that must fail: forRole stripping every marker by default fails
 * case 1; the team brief asking for the leading rule, or the card asking for
 * every marker, fails cases 1 and 5; brief-model.js loaded before
 * role-marker.js fails case 3; a model that throws without the marker module
 * fails case 4.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const BV3 = read('ar-app/js/briefing-v3.js');
const MODEL = read('ar-app/js/brief-model.js');
const LS = read('ar-app/js/living-story.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

/** The brief model and the v3 renderer, with or without the marker module. */
function briefRealm({ withMarker = true } = {}) {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    withMV(vm.createContext(ctx));
    for (const f of [...(withMarker ? ['js/role-marker.js'] : []), 'js/brief-model.js', 'js/briefing-v3.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return ctx;
}

// A concatenated piece, as several locations author it: two blocks of the
// Navigator's private evidence, each under its own heading.
const TWO_BLOCKS = 'NAVIGATOR ONLY: The dispatch log:\nThe call came at 7:12 PM.\nNo van was free.\n\n'
    + 'NAVIGATOR ONLY: The supplier note:\nTES-12 is in stock.';
const LOCATION = { content: {
    roleExclusiveInfo: { navigator: { en: TWO_BLOCKS, el: TWO_BLOCKS } },
    roleInstructions: { navigator: { en: 'Read your piece aloud.' } },
} };
const appFor = (roles) => ({
    currentLanguage: 'en', currentRole: roles[0], currentLocationIndex: 0, currentScenario: { id: 'm-01' },
    _getEffectiveRoles: () => roles, _isGuestSolo: () => false, _hasResearchArm: () => true,
});

// ── 1. the asymmetric briefing ───────────────────────────────────────────

test('the asymmetric briefing keeps the interior role headings', () => {
    const ctx = briefRealm();
    const card = ctx.MarsBriefingV3.roleCard(appFor(['navigator']), LOCATION);
    const text = card.replace(/<[^>]+>/g, ' ');
    assert.ok(!/^\s*NAVIGATOR ONLY/.test(text.slice(text.indexOf('Tell your team') + 14)),
        'the opening heading goes: the card is already the Navigator\'s');
    assert.equal((text.match(/NAVIGATOR ONLY:/g) || []).length, 1,
        'the ASYMMETRIC rule: the interior heading that separates the blocks stays');
    // The two blocks stay two: the first a lead-in and a list, the second its own line.
    assert.match(card, /<p class="bv3-clue-lead">The dispatch log:<\/p><ul class="bv3-clue"><li>The call came at 7:12 PM\.<\/li><li>No van was free\.<\/li><\/ul>/);
    assert.match(card, /<p class="bv3-clue-lead">NAVIGATOR ONLY: The supplier note:<\/p><p class="bv3-clue-line">TES-12 is in stock\.<\/p>/);
    // The shared brief, which every role reads, strips every heading.
    const brief = ctx.MarsBriefingV3.teamBrief(appFor(['critic']), LOCATION);
    assert.doesNotMatch(brief, /ONLY:/, 'the symmetric rule on the shared brief');
    assert.match(brief, /The supplier note:/, 'and nothing but the heading goes');
    // The rule is chosen in the model, once, through the shared module.
    const m = code(MODEL);
    assert.match(m, /return mode === 'all' \? rm\.stripAll\(s\) : rm\.stripLeading\(s\);/);
    assert.match(m, /stripMarker\(text\(clues\(location\)\[role\], lang\), o\.marker === 'all' \? 'all' : 'leading'\)/,
        'the leading rule is the default; every marker goes only when asked');
});

test('no inline copy of the marker pattern is left ANYWHERE in the app', () => {
    // Sweeps the tree, because a guard that names files misses an inline
    // copy in another one.
    const skip = new Set(['node_modules', 'icons', 'images', 'ar-scenes', 'vendor']);
    const offenders = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (skip.has(name)) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            const rel = relative(repo, full).replace(/\\/g, '/');
            if (rel.endsWith('js/role-marker.js')) continue;      // the one home
            const src = code(readSource(full, 'utf8'));
            if (/\(NAVIGATOR\|NARRATOR\|RECORDER\|CRITIC\)/.test(src)
                || /ΜΟΝΟ\\s\+\(ΠΛΟΗΓΟΣ/.test(src)) {
                offenders.push(rel);
            }
        }
    };
    walk(resolve(repo, 'ar-app'));
    assert.deepEqual(offenders, [],
        'every surface must go through js/role-marker.js — that is why it exists');
});

test('role-marker.js is loaded before the brief model uses it', () => {
    const index = read('ar-app/index.html');
    const marker = index.indexOf('src="js/role-marker.js"');
    const model = index.indexOf('src="js/brief-model.js"');
    const v3 = index.indexOf('src="js/briefing-v3.js"');
    assert.ok(marker > 0, 'index.html must load the shared module');
    assert.ok(model > marker, 'and it must come before the model');
    assert.ok(v3 > model, 'which comes before the renderer');
});

test('the briefing degrades to the raw text if the module is missing', () => {
    // A briefing that renders the headings is worse than one that renders
    // nothing at all, but neither is worth throwing over.
    const ctx = briefRealm({ withMarker: false });
    let card;
    assert.doesNotThrow(() => { card = ctx.MarsBriefingV3.roleCard(appFor(['navigator']), LOCATION); });
    const m = ctx.MARSVET_BriefModel.forRole(LOCATION, 'navigator', 'en');
    assert.equal(m.clueText, TWO_BLOCKS.trim(), 'the fallback is the untouched text');
    assert.match(card, /NAVIGATOR ONLY: The dispatch log:/, 'shown, headings and all');
    assert.match(code(MODEL), /var rm = root\.MARSVET_RoleMarker;\s*if \(!rm\) return String\(s \|\| ''\);/);
});

test('the premise — the role card and the shared brief take their rules from one place', () => {
    // If the card ever stops asking the model for the leading rule, or the
    // brief for every marker, the rules above have to be revisited rather
    // than left as a stale assumption.
    const b = code(BV3);
    const card = b.slice(b.indexOf('function roleCard(app, location) {'), b.indexOf('function teamBrief(app, location) {'));
    const brief = b.slice(b.indexOf('function teamBrief(app, location) {'), b.indexOf('function shareButton(app, location) {'));
    assert.match(card, /return model\(location, r, lang\); \}\)/, 'the card asks for the default, the leading rule');
    assert.ok(!/marker: 'all'/.test(card), 'the symmetric rule has no business on the card');
    assert.match(brief, /model\(location, r, lang, \{ marker: 'all', transform: reword \}\)/, 'the brief asks for every marker');
    // No surface strips a marker by its own pattern.
    assert.ok(!/stripAll|stripLeading/.test(b), 'the renderer leaves the rules to the model');
    // app.js draws both through the module.
    const app = code(appSource());
    assert.match(app, /renderAsymmetricConditionContent\(location, roleName\) \{\s*return window\.MarsBriefingV3 \? window\.MarsBriefingV3\.roleCard\(this, location\) : '';/);
    assert.match(app, /renderSymmetricConditionContent\(location\) \{\s*return window\.MarsBriefingV3 \? window\.MarsBriefingV3\.teamBrief\(this, location\) : '';/);
});

// ── 2. the living-story trend ────────────────────────────────────────────

/** The real LivingStory in a stub DOM. */
function makeStory() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, Map, Set, parseFloat, parseInt,
        module: undefined,
        CustomEvent: function (n, i) { this.type = n; this.detail = i && i.detail; },
        document: { dispatchEvent() { return true; }, addEventListener() {} },
        setInterval: () => 0, clearInterval() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(LS, ctx, { filename: 'living-story.js' });
    return ctx.window.LivingStory;
}

/** Drive calculateHealth with a controlled sharing percentage each tick. */
function trendSeries(percentages) {
    const S = makeStory();
    // calculateHealth returns a flat zero unless isEnabled() — Living Story is
    // AR_ASYMMETRIC only, and the stub world has no ConditionSystem. The
    // enablement gate is its own concern and is correct; what is under test
    // here is the trend arithmetic behind it.
    S.isEnabled = () => true;
    const out = [];
    for (const pct of percentages) {
        // Both inputs are stubbed so `overall` is exactly what we intend:
        // overall = round(pct*0.70 + 100*0.30)
        S._calculateInfoSharingProgress = () => pct;
        S._calculateTimeOnTask = () => 100;
        const h = S.calculateHealth();
        out.push({ overall: h.overall, trend: h.trend });
    }
    return out;
}

test('a steady climb inside the stable band is not reported as improving', () => {
    // +4 per tick sits inside the ±5 band, so every tick is 'stable'. Measured
    // against two ticks ago it is +8 and came out 'improving'.
    const pcts = [0, 0, 0, 0].map((_, i) => i * (4 / 0.7));   // overall +4 per tick
    const series = trendSeries(pcts);
    const diffs = series.slice(1).map((s, i) => s.overall - series[i].overall);
    assert.deepEqual(diffs, [4, 4, 4], 'the fixture really does move +4 per tick');
    assert.deepEqual(series.slice(1).map((s) => s.trend), ['stable', 'stable', 'stable']);
});

test('a real jump is reported once, not on two consecutive ticks', () => {
    // Flat, one jump, flat. The jump must appear on exactly one tick.
    const series = trendSeries([0, 0, 100, 100, 100]);
    const improving = series.filter((s) => s.trend === 'improving').length;
    assert.equal(improving, 1, 'a single change is a single event');
    assert.equal(series[2].trend, 'improving', 'and it is the tick it happened on');
    assert.equal(series[3].trend, 'stable', 'not the one after it');
});

test('a genuine fall is still reported', () => {
    // It must not silence the signal, only stop it doubling.
    const series = trendSeries([100, 100, 0]);
    assert.equal(series[2].trend, 'declining');
});

test('the two implementations of this computation now agree', () => {
    const body = code(LS);
    // Anchored on the DEFINITIONS. The first occurrence of either name in the
    // file is a call site hundreds of lines earlier, and a fixed window from
    // there reads the wrong function entirely.
    const calc = body.slice(body.indexOf('\n    calculateHealth() {'));
    assert.ok(calc.length, 'calculateHealth must still be defined');
    assert.match(calc.slice(0, 1600), /const healthDiff = overall - this\._currentHealth;/);
    const recalc = body.slice(body.indexOf('\n    _recalculateOverall() {'));
    assert.ok(recalc.length, '_recalculateOverall must still be defined');
    assert.match(recalc.slice(0, 700), /const healthDiff = overall - this\._currentHealth;/);
    assert.ok(!/const healthDiff = overall - this\._previousHealth;/.test(body),
        'the two-ticks-ago form must be gone from both');
});

test('_previousHealth is still maintained for the callers that use it', () => {
    // The nudge gate reads it AFTER calculateHealth has shifted, where it
    // correctly means "the previous tick". Removing the shift would break it.
    const body = code(LS);
    assert.match(body, /this\._previousHealth = this\._currentHealth;/);
    assert.match(body, /Math\.abs\(health\.overall - this\._previousHealth\)/);
});
