/**
 * Role-keyed perspectives show all six facets.
 *
 * The manuscript: "The role-keyed multi-perspective module loads
 * role-specific perspectives of each scenario—covering the temporal
 * viewpoint, witness identity, scene framing, key detail, emotional tone, and
 * AR overlay—by exposing each perspective only to its role".
 *
 * Every location's narrativePerspectives carries all six for all four roles
 * (RashomonNarrative.getRawPerspective returns emotionalTone and arVisuals),
 * but the role card (js/briefing-v2.js getPerspective) and the fallback card
 * (app.js renderAsymmetricConditionContent) printed only timeframe, witness,
 * scene and key detail. The tone and the overlay are authoring keys
 * ('analytical_concerned', 'timeline_bar'), so js/perspective-facets.js
 * labels them in EN and EL; the cards now show a tone line and overlay chips
 * for the roles the student holds, and only those.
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

const PF_SRC = read('ar-app/js/perspective-facets.js');
const BV2 = read('ar-app/js/briefing-v2.js');
const APP = read('ar-app/app.js');

function loadPF() {
    const ctx = { window: {} };
    ctx.globalThis = ctx;
    vm.runInNewContext(PF_SRC, ctx);
    return ctx.window.PerspectiveFacets;
}
const PF = loadPF();

/** Every narrativePerspectives entry in the shipped catalogue. */
function cataloguePerspectives() {
    const ctx = { window: {}, console: { log() {}, warn() {}, error() {} } };
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(read('ar-app/' + f), ctx);
    }
    const out = [];
    for (const bucket of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios || []) {
            (s.locations || []).forEach((loc, i) => {
                const np = (loc.content && loc.content.narrativePerspectives) || loc.narrativePerspectives || {};
                for (const [role, p] of Object.entries(np)) out.push({ scenario: s.id, loc: i, role, p });
            });
        }
    }
    return out;
}

// ── the labels ──────────────────────────────────────────────────────────────

test('every perspective in the catalogue carries a tone and an overlay, and every one has an EN and EL label', () => {
    const all = cataloguePerspectives();
    assert.ok(all.length >= 100, 'the walk found ' + all.length + ' perspectives');
    const missing = [];
    for (const { scenario, loc, role, p } of all) {
        assert.ok(p.emotionalTone, `${scenario} ${loc} ${role}: no emotionalTone`);
        assert.ok(p.arVisuals && Array.isArray(p.arVisuals.overlays) && p.arVisuals.overlays.length,
            `${scenario} ${loc} ${role}: no arVisuals.overlays`);
        for (const w of String(p.emotionalTone).split('_')) {
            const t = PF.TONE_WORDS[w];
            if (!t || !t.en || !t.el) missing.push('tone word ' + w);
        }
        for (const k of p.arVisuals.overlays) {
            const t = PF.OVERLAYS[k];
            if (!t || !t.en || !t.el) missing.push('overlay ' + k);
        }
    }
    assert.deepEqual([...new Set(missing)], [], 'every key is labelled, none falls back to raw words');
});

test('labels read as English and Greek, authored text passes through, unknown keys fall back', () => {
    assert.equal(PF.toneLabel('analytical_concerned', 'en'), 'Analytical, concerned');
    assert.equal(PF.toneLabel('analytical_concerned', 'el'), 'Αναλυτικός, ανήσυχος');
    assert.equal(PF.overlayLabel('timeline_bar', 'en'), 'Timeline bar');
    assert.equal(PF.overlayLabel('timeline_bar', 'el'), 'Γραμμή χρόνου');
    assert.equal(PF.toneLabel({ en: 'Hopeful', el: 'Αισιόδοξος' }, 'el'), 'Αισιόδοξος');
    assert.equal(PF.overlayLabel({ en: 'Floor plan', el: 'Κάτοψη' }, 'en'), 'Floor plan');
    assert.equal(PF.overlayLabel('brand_new_layer', 'el'), 'Brand new layer');
    assert.equal(PF.toneLabel('', 'en'), '');
    const f = PF.facets({ emotionalTone: 'warm', arVisuals: { overlays: ['timeline_bar', 'timeline_bar', 'heat_map'] } }, 'en');
    assert.equal(f.tone, 'Warm');
    assert.deepEqual([...f.overlays], ['Timeline bar', 'Heat map'], 'deduplicated, in authored order');
});

test('the fragment escapes authored values and is empty without the two facets', () => {
    const html = PF.html({ emotionalTone: { en: '<b>x</b>' }, arVisuals: { overlays: [{ en: 'A & <i>B</i>' }] } }, 'en');
    assert.ok(!/<b>|<i>/.test(html), 'no authored tag survives');
    assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
    assert.match(html, /A &amp; &lt;i&gt;B&lt;\/i&gt;/);
    assert.equal(PF.html({ timeframe: { en: 'x' } }, 'en'), '');
    assert.equal(PF.html(null, 'en'), '');
    const el = PF.html({ emotionalTone: 'formal', arVisuals: { overlays: ['clock_display'] } }, 'el');
    assert.match(el, /<span class="pf-k">Τόνος<\/span> Επίσημος/);
    assert.match(el, /<span class="pf-k">Επικάλυψη AR<\/span><ul class="pf-chips"><li class="pf-chip">Ένδειξη ρολογιού<\/li><\/ul>/);
});

// ── the role card (briefing-v2.js), run for real ────────────────────────────

const PERSP = {
    navigator: { timeframe: { en: '09:00 — Nav' }, witness: { en: 'Nav witness' }, scene: { en: 'Nav scene' },
        keyDetail: { en: 'Nav fact' }, emotionalTone: 'calm_professional',
        arVisuals: { overlays: ['timeline_bar', 'clock_display'] } },
    narrator: { timeframe: { en: '09:05 — Nar' }, witness: { en: 'Nar witness' }, scene: { en: 'Nar scene' },
        keyDetail: { en: 'Nar fact' }, emotionalTone: 'curious',
        arVisuals: { overlays: ['complaint_log'] } },
    recorder: { timeframe: { en: '09:10 — Rec' }, witness: { en: 'Rec witness' }, scene: { en: 'Rec scene' },
        keyDetail: { en: 'Rec fact' }, emotionalTone: 'focused',
        arVisuals: { overlays: ['heat_map'] } },
    critic: { timeframe: { en: '09:15 — Cri' }, witness: { en: 'Cri witness' }, scene: { en: 'Cri scene' },
        keyDetail: { en: 'Cri fact' }, emotionalTone: 'formal',
        arVisuals: { overlays: ['regulation_reference'] } },
};

function renderBV2({ roles, lang = 'en', withFacets = true }) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        setTimeout, clearTimeout,
        Array, Object, String, Boolean, Number, Math, JSON, Date, RegExp, Error,
        document: { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: {} },
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.MutationObserver = function () { return { observe() {} }; };
    function AppStub() {}
    AppStub.prototype.showRoleActions = function () {};
    AppStub.prototype.renderAsymmetricConditionContent = function () { return ''; };
    const app = new AppStub();
    app.currentRole = roles[0];
    app.currentLanguage = lang;
    app.currentScenario = { id: 'week-1' };
    app._getEffectiveRoles = () => roles;
    app.getText = (v) => (v && typeof v === 'object' ? (v[lang] || v.en) : (v || ''));
    ctx.app = app;
    ctx.ConditionSystem = { isAsymmetric: () => true };
    ctx.RashomonNarrative = { isActive: () => true, getRawPerspective: (r) => PERSP[r] || null };
    vm.createContext(ctx);
    if (withFacets) vm.runInContext(PF_SRC, ctx);
    vm.runInContext(BV2, ctx);
    return app.renderAsymmetricConditionContent.call(app, { name: { en: 'Loc' } }, 'Navigator');
}
const readTab = (html) => html.slice(html.indexOf('bv2-panel-read'), html.indexOf('<section') === -1 ? undefined : html.indexOf('<section'));

test('the role card shows the role\'s tone line and overlay chips on the Read tab', () => {
    const html = renderBV2({ roles: ['navigator'] });
    const tab = readTab(html);
    assert.match(tab, /<p class="pf-tone"><span class="pf-k">Tone<\/span> Calm, professional<\/p>/);
    assert.match(tab, /<li class="pf-chip">Timeline bar<\/li><li class="pf-chip">Clock display<\/li>/);
    assert.ok(tab.includes('Nav witness') && tab.includes('Nav scene'), 'the four text facets are still there');
});

test('only the roles the student holds: nobody else\'s tone or overlay leaks onto the card', () => {
    const html = renderBV2({ roles: ['navigator'] });
    for (const leak of ['Curious', 'Complaint log', 'Focused', 'Heat map', 'Formal', 'Regulation reference']) {
        assert.ok(!html.includes(leak), leak + ' belongs to another role');
    }
    const merged = renderBV2({ roles: ['recorder', 'critic'] });
    assert.ok(merged.includes('Heat map') && merged.includes('Regulation reference'), 'a merged-role card shows both');
    assert.ok(!merged.includes('Timeline bar'), 'and still no third role');
});

test('a Greek student reads Greek labels', () => {
    const html = renderBV2({ roles: ['narrator'], lang: 'el' });
    assert.match(html, /<span class="pf-k">Τόνος<\/span> Περίεργος/);
    assert.match(html, /<li class="pf-chip">Αρχείο παραπόνων<\/li>/);
});

test('without the facets module the card renders exactly the four text facets, as before', () => {
    const html = renderBV2({ roles: ['navigator'], withFacets: false });
    assert.ok(!html.includes('pf-facets'));
    assert.ok(html.includes('Nav witness'));
});

// ── the fallback card in app.js, run for real ───────────────────────────────

function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found');
    let d = 0, i = src.indexOf('{', at), s = null, l = false, b = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (l) { if (c === '\n') l = false; continue; }
        if (b) { if (c === '*' && n === '/') { b = false; i++; } continue; }
        if (s) { if (c === '\\') { i++; continue; } if (c === s) s = null; continue; }
        if (c === '/' && n === '/') { l = true; i++; continue; }
        if (c === '/' && n === '*') { b = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { s = c; continue; }
        if (c === '{') d++;
        else if (c === '}') { d--; if (d === 0) break; }
    }
    assert.equal(d, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

test('the fallback asymmetric card shows the same two facets for the held role only', () => {
    const ctx = { Array, Object, String, Math, JSON };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(PF_SRC, ctx);
    ctx.ConditionSystem = { isAsymmetric: () => true };
    ctx.RashomonNarrative = { isActive: () => true, getRawPerspective: (r) => PERSP[r] || null };
    ctx.i18nT = (k, d) => d;
    vm.runInContext('var app = {\n'
        + method(APP, 'renderAsymmetricConditionContent(location, roleName) {') + ',\n'
        // _escapeHtml's regex literal holds a quote the lifter would read as
        // a string, so it is restated here (the same replacer).
        + '  _escapeHtml(s) { return String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); },\n'
        + '  getText(o) { return typeof o === "string" ? o : (o[this.currentLanguage] || o.en || ""); },\n'
        + '  _getEffectiveRoles() { return [this.currentRole]; }\n'
        + '};', ctx);
    Object.assign(ctx.app, { currentRole: 'critic', currentLanguage: 'en' });
    const html = ctx.app.renderAsymmetricConditionContent({ content: {} }, 'Critic');
    assert.match(html, /<span class="pf-k">Tone<\/span> Formal/);
    assert.match(html, /<li class="pf-chip">Regulation reference<\/li>/);
    assert.ok(!html.includes('Timeline bar') && !html.includes('Curious'), 'no other role');
});

// ── wiring ──────────────────────────────────────────────────────────────────

test('the student shell loads the module before the cards use it, and caches it offline', () => {
    const INDEX = read('ar-app/index.html');
    const at = INDEX.indexOf('<script src="js/perspective-facets.js"></script>');
    assert.notEqual(at, -1, 'index.html loads it');
    assert.ok(at < INDEX.indexOf('<script src="app.js"></script>'), 'before app.js');
    assert.ok(at < INDEX.indexOf('<script src="js/briefing-v2.js"></script>'), 'before briefing-v2.js');
    assert.match(read('ar-app/sw.js'), /'\/js\/perspective-facets\.js',/);
    assert.match(read('ar-app/app-styles.css'), /\.pf-chip \{/);
});
