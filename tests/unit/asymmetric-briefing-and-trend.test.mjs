/**
 * Two defects in the AR_ASYMMETRIC arm's own surfaces.
 *
 * 1. THE BRIEFING APPLIED THE SYMMETRIC MARKER RULE.
 *
 * The fix established the rule and extracted js/role-marker.js to hold it:
 *
 *     stripLeading()  ASYMMETRIC — the card header already names the role, so
 *                     the opening heading is redundant; the INTERIOR ones
 *                     separate the blocks of a concatenated roleExclusiveInfo.
 *     stripAll()      SYMMETRIC — every card carries the union of all four
 *                     roles' evidence, so a "NAVIGATOR ONLY:" on a card the
 *                     Narrator is holding contradicts the sheet.
 *
 * js/briefing-v2.js carried a fifth inline copy with `gimu` — stripAll — and
 * it is the renderer for renderAsymmetricConditionContent. So AR_ASYMMETRIC
 * students got the symmetric treatment: the interior headings that separate
 * two independent pieces of their private evidence were deleted, and because
 * formatExclusiveInfo drops blank lines the two blocks ran together as one
 * passage. The PAPER_ASYMMETRIC printed slip keeps them, so the same authored
 * text was presented differently to the two halves of one factor level.
 *
 * The earlier guard missed it because it named two files. The guard below
 * sweeps the tree, which is the only version of that check worth having.
 *
 * 2. LIVING STORY REPORTED THE TREND FROM TWO TICKS AGO.
 *
 * calculateHealth measured `overall - this._previousHealth`, but
 * _previousHealth is only advanced on the line below the store, so it still
 * held the value from TWO ticks back. Every real change was reported on two
 * consecutive ticks, a steady +4 per tick (inside the ±5 'stable' band)
 * accumulated to +8 across two and came out 'improving', and the first two
 * ticks were measured against the constructor's hardcoded 50.
 *
 * _recalculateOverall — the other implementation of the same computation, a
 * dozen lines of logic away — always had it right. `trend` is one of only
 * three fields in living_story_health, the AR_ASYMMETRIC arm's own
 * adaptive-coaching log.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const BV2 = read('ar-app/js/briefing-v2.js');
const LS = read('ar-app/js/living-story.js');

const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');

// ── 1. the asymmetric briefing ───────────────────────────────────────────

test('the asymmetric briefing keeps the interior role headings', () => {
    const body = code(BV2);
    assert.match(body, /MARSVET_RoleMarker\.stripLeading\(txt\)/,
        'the ASYMMETRIC rule — this function is renderAsymmetricConditionContent');
    assert.ok(!/stripAll/.test(body), 'the symmetric rule has no business here');
});

test('no inline copy of the marker pattern is left ANYWHERE in the app', () => {
    // The check the earlier guard should have been. It named two files, so a fifth copy
    // sat in briefing-v2.js untouched. Sweeping the tree is the only version
    // of the guard that can actually hold.
    const skip = new Set(['node_modules', 'icons', 'images', 'ar-scenes', 'vendor']);
    const offenders = [];
    const walk = (dir) => {
        for (const name of readdirSync(dir)) {
            if (skip.has(name)) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|html)$/.test(name)) continue;
            const rel = relative(repo, full);
            if (rel.endsWith('js/role-marker.js')) continue;      // the one home
            const src = code(readFileSync(full, 'utf8'));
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

test('role-marker.js is loaded before briefing-v2 uses it', () => {
    const index = read('ar-app/index.html');
    const marker = index.indexOf('src="js/role-marker.js"');
    const bv2 = index.indexOf('src="js/briefing-v2.js"');
    assert.ok(marker > 0, 'index.html must load the shared module');
    assert.ok(bv2 > marker, 'and it must come first');
});

test('the briefing degrades to the raw text if the module is missing', () => {
    // A briefing that renders the headings is worse than one that renders
    // nothing at all, but neither is worth throwing over.
    const body = code(BV2);
    assert.match(body, /window\.MARSVET_RoleMarker && window\.MARSVET_RoleMarker\.stripLeading/);
    assert.match(body, /: txt;/, 'the fallback is the untouched text');
});

test('the premise — this file really is the asymmetric renderer', () => {
    // If briefing-v2 ever starts rendering the symmetric briefing too, the
    // rule above has to be revisited rather than left as a stale assumption.
    assert.match(BV2, /function renderAsymmetricConditionContent\(location, roleName\)/);
    assert.ok(!/renderSymmetricConditionContent\s*\(/.test(code(BV2)),
        'the symmetric briefing is rendered by app.js, not here');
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
    vm.createContext(ctx);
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
    // The fix must not silence the signal, only stop it doubling.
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
