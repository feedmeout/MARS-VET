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
 * Rewritten 3 Dec 2026 for the v3 station page, decision D2 of the
 * pre-scene plan (the owner was told and did not object, 3 Dec 2026): the
 * "Tone" line and the "AR overlay" chips are no longer drawn. The owner named
 * them among what he disliked on the card; the overlay chips named things
 * the scenes do not draw; the tone is to be written into the "You are ..."
 * line in plain words by the content rewrite. js/perspective-facets.js and
 * app.js's fallback card are gone. The DATA keys stay: every perspective
 * still carries emotionalTone and arVisuals, the engine still hands all six
 * facets out, and the exports keep them. What is pinned now:
 *   - the six facets are still in the catalogue for every role (cases 1, 2);
 *   - the station page draws the four text facets of the roles the student
 *     holds and nobody else's, and draws neither the tone nor the overlays,
 *     on any surface, in either language (cases 3 to 6) — the manuscript's
 *     "exposing each perspective only to its role" still holds for the four;
 *   - the change is on the research record: the BRIEF-V3 seam in
 *     analytics/export-seams.js says the tone line and the overlay chips are
 *     no longer drawn, and nothing loads the deleted module (case 7). The
 *     six-facet sentence is the manuscript authors' to reword or accept;
 *     docs/px/P3_CLAIMS_CHECK.md does not pin it (it covers C1 to C4 only),
 *     so no claims entry is asserted here.
 *
 * Checked by mutation (3 Dec 2026, scratch copy): a catalogue perspective
 * without an emotionalTone fails case 1; getCurrentPerspective dropping
 * arVisuals fails case 2; the card drawing the tone key fails cases 3 and
 * 5; the card drawing another role's key detail fails case 4; the model
 * carrying the overlays into the scene line fails cases 3 and 5; the seam
 * sentence removed fails case 7.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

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

// ── the data keys stay ──────────────────────────────────────────────────────

test('every perspective in the catalogue still carries all six facets as data', () => {
    const all = cataloguePerspectives();
    assert.ok(all.length >= 100, 'the walk found ' + all.length + ' perspectives');
    for (const { scenario, loc, role, p } of all) {
        const where = `${scenario} ${loc} ${role}`;
        for (const k of ['timeframe', 'witness', 'scene', 'keyDetail']) assert.ok(p[k], `${where}: no ${k}`);
        assert.match(String(p.emotionalTone || ''), /^[a-z]+(_[a-z]+)*$/, `${where}: no emotionalTone key`);
        assert.ok(p.arVisuals && Array.isArray(p.arVisuals.overlays) && p.arVisuals.overlays.length,
            `${where}: no arVisuals.overlays`);
    }
});

test('the engine still hands out all six, tone and overlay included', () => {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, dispatchEvent() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
        setTimeout: () => 0, clearTimeout() {},
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/rashomon-narrative.js'), ctx);
    const p = { timeframe: { en: '09:00' }, witness: { en: 'W' }, scene: { en: 'S' }, keyDetail: { en: 'K' },
        emotionalTone: 'calm_professional', arVisuals: { overlays: ['timeline_bar'] } };
    ctx.RashomonNarrative.init({ id: 'f-01', locations: [{ content: { narrativePerspectives: { navigator: p } } }] }, 'navigator', 0, {});
    const got = ctx.RashomonNarrative.getCurrentPerspective('en');
    assert.equal(got.emotionalTone, 'calm_professional');
    assert.deepEqual([...got.arVisuals.overlays], ['timeline_bar']);
    assert.equal(got.keyDetail, 'K');
});

// ── the station page draws four of them, for the held roles only ────────────

const PERSP = {
    navigator: { timeframe: { en: '09:00 — Nav', el: '09:00 — Πλο' }, witness: { en: 'Nav witness', el: 'Μάρτυρας Πλο' },
        scene: { en: 'Nav scene', el: 'Σκηνή Πλο' }, keyDetail: { en: 'Nav fact', el: 'Γεγονός Πλο' },
        emotionalTone: 'calm_professional', arVisuals: { overlays: ['timeline_bar', 'clock_display'] } },
    narrator: { timeframe: { en: '09:05 — Nar', el: '09:05 — Αφη' }, witness: { en: 'Nar witness', el: 'Μάρτυρας Αφη' },
        scene: { en: 'Nar scene', el: 'Σκηνή Αφη' }, keyDetail: { en: 'Nar fact', el: 'Γεγονός Αφη' },
        emotionalTone: 'curious', arVisuals: { overlays: ['complaint_log'] } },
    recorder: { timeframe: { en: '09:10 — Rec', el: '09:10 — Κατ' }, witness: { en: 'Rec witness', el: 'Μάρτυρας Κατ' },
        scene: { en: 'Rec scene', el: 'Σκηνή Κατ' }, keyDetail: { en: 'Rec fact', el: 'Γεγονός Κατ' },
        emotionalTone: 'focused', arVisuals: { overlays: ['heat_map'] } },
    critic: { timeframe: { en: '09:15 — Cri', el: '09:15 — Κρι' }, witness: { en: 'Cri witness', el: 'Μάρτυρας Κρι' },
        scene: { en: 'Cri scene', el: 'Σκηνή Κρι' }, keyDetail: { en: 'Cri fact', el: 'Γεγονός Κρι' },
        emotionalTone: 'formal', arVisuals: { overlays: ['regulation_reference'] } },
};
const LOCATION = { content: { narrativePerspectives: PERSP } };
const SHORT = { navigator: 'Nav', narrator: 'Nar', recorder: 'Rec', critic: 'Cri' };
// The tone and overlay keys, raw and as the deleted module labelled them
// (its labels, its two headings and its classes).
const KEY_WORDS = /calm|professional|curious|focused|formal|timeline|clock|complaint|heat|regulation|Tone|Τόνος|overlay|Επικάλυψη/i;
/** What a surface shows: its text, and whether it carries the facets module's classes. */
const shown = (html) => html.replace(/<[^>]+>/g, ' ') + (/class="(?:[^"]*\s)?pf-/.test(html) ? ' pf-classes' : '');

function v3() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx);
    return ctx;
}
function card(roles, lang = 'en') {
    return v3().MarsBriefingV3.roleCard({
        currentRole: roles[0], currentLanguage: lang, currentLocationIndex: 0, currentScenario: { id: 'week-1' },
        _getEffectiveRoles: () => roles, _isGuestSolo: () => false,
    }, LOCATION);
}

test('the role card shows the held role\'s four text facets, and no tone line or overlay chips', () => {
    const html = card(['navigator']);
    for (const s of ['09:00 — Nav', 'Nav witness', 'Nav scene', 'Nav fact']) assert.ok(html.includes(s), s + ' is on the card');
    assert.doesNotMatch(shown(html), KEY_WORDS, 'D2: neither the tone nor the overlays are drawn');
    assert.doesNotMatch(shown(html), /pf-classes/);
});

test('only the roles the student holds: nobody else\'s facets leak onto the card', () => {
    const html = card(['navigator']);
    for (const r of ['narrator', 'recorder', 'critic']) {
        for (const f of [' witness', ' scene', ' fact']) assert.ok(!html.includes(SHORT[r] + f), SHORT[r] + f + ' belongs to another role');
    }
    const merged = card(['recorder', 'critic']);
    assert.ok(merged.includes('Rec fact') && merged.includes('Cri fact'), 'a merged-role card shows both');
    assert.ok(!merged.includes('Nav fact') && !merged.includes('Nar fact'), 'and still no third role');
});

test('no surface of the station page draws the tone or the overlays, in either language', () => {
    const ctx = v3();
    const V = ctx.MarsBriefingV3;
    const M = ctx.MARSVET_BriefModel;
    for (const lang of ['en', 'el']) {
        const app = { currentRole: 'navigator', currentLanguage: lang, currentLocationIndex: 0, currentScenario: { id: 'week-1' },
            _getEffectiveRoles: () => ['navigator'], _isGuestSolo: () => false, _hasResearchArm: () => true };
        const surfaces = {
            card: V.roleCard(app, LOCATION),
            merged: card(['recorder', 'critic'], lang),
            brief: V.teamBrief(app, LOCATION),
            demoPiece: V.html.strip({ lang, demo: true, button: null,
                tiles: [{ role: 'narrator', state: 'told', mine: false, piece: M.forRole(LOCATION, 'narrator', lang) }] }),
        };
        for (const [name, html] of Object.entries(surfaces)) {
            assert.doesNotMatch(shown(html), KEY_WORDS, `${name} (${lang}) draws a tone or an overlay`);
            assert.doesNotMatch(shown(html), /pf-classes/, `${name} (${lang}) carries the facets markup`);
        }
        // The model does not carry them either: the page has nothing to draw them from.
        const m = M.forRole(LOCATION, 'navigator', lang);
        assert.ok(!('emotionalTone' in m) && !('arVisuals' in m) && !('tone' in m) && !('overlays' in m));
    }
});

test('a Greek student reads the Greek facets', () => {
    const html = card(['narrator'], 'el');
    for (const s of ['09:05 — Αφη', 'Μάρτυρας Αφη', 'Σκηνή Αφη', 'Γεγονός Αφη']) assert.ok(html.includes(s), s);
    assert.ok(!html.includes('Nar witness'), 'not the English');
});

// ── the record ──────────────────────────────────────────────────────────────

test('the change is on the research record, and nothing loads the deleted module', () => {
    const seams = read('ar-app/analytics/export-seams.js');
    const at = seams.indexOf("id: 'BRIEF-V3'");
    assert.notEqual(at, -1, 'the station page seam');
    const seam = seams.slice(at, seams.indexOf('fixCommittedUtc', at)).replace(/' \+\s*'/g, '');
    assert.match(seam, /The tone line and the AR overlay chips are no longer drawn\./,
        'the analysts are told the two facets left the page');
    assert.ok(!existsSync(resolve(repo, 'ar-app/js/perspective-facets.js')), 'the module is gone');
    for (const f of ['ar-app/index.html', 'ar-app/sw.js', 'ar-app/scene-viewer.html', 'ar-app/hub.html']) {
        assert.doesNotMatch(read(f), /perspective-facets\.js/, f + ' still loads it');
    }
});
