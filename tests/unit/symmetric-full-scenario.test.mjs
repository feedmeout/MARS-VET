/**
 * Under the symmetric condition every role sees the full scenario.
 *
 * The manuscript: "under the symmetric condition, all four roles see the full
 * scenario, providing the control against which the contribution of
 * role-differentiated information can be measured."
 *
 * app.js showed the role perspectives only when ConditionSystem.isAsymmetric()
 * (renderAsymmetricConditionContent), and the shared brief
 * (renderSymmetricConditionContent, used by AR_SYMMETRIC and by a class whose
 * Information setting is Shared) merged only roleExclusiveInfo and
 * roleInstructions. So an AR_SYMMETRIC student never saw any role's
 * timeframe, witness, scene or key detail — information an AR_ASYMMETRIC
 * student holds for their own role — while the printed symmetric kit
 * (hub.html, the slips' sharedKeyDetails) prints every role's key detail on
 * every slip. The symmetric arm saw LESS than one asymmetric role on that
 * axis, the opposite of the design.
 *
 * The shared brief now carries an "All Perspectives" section: every role's
 * timeframe, witness, scene and key detail, with the tone line and the AR
 * overlay chips. The test renders the real method over every location of the
 * shipped catalogue in both languages.
 *
 * Rewritten 3 Dec 2026 for the v3 station page: the shared brief is drawn
 * by js/briefing-v3.js teamBrief from js/brief-model.js (app.js
 * renderSymmetricConditionContent is a call into it), and decision D2 of the
 * pre-scene plan took the tone line and the AR overlay chips off the page
 * (js/perspective-facets.js is gone; the data keys stay). The manuscript's
 * claim still holds and is pinned on the real renderer over every location
 * of the catalogue, in both languages: every role's clock, who and scene
 * lines, every line of every role's piece (its role markers gone, as the
 * printed symmetric kit prints it), its key detail and its job are on the
 * brief, with no role marker left and no tone or overlay drawn (cases 1
 * and 2); every key detail the printed symmetric slips carry is on it
 * (case 3); a Scene Builder perspective holding only a key detail renders,
 * escaped, with no empty clock or who line (case 4); and the brief is still
 * no role card, carries no share control and has its words in both
 * languages (case 5).
 *
 * Checked by mutation (3 Dec 2026, scratch copy): the brief's pieces drawn
 * without their who line fails cases 1 and 2; without the key detail, cases
 * 1 to 3; the brief taking the leading marker rule fails cases 1 and 2; the
 * brief showing only the student's own piece fails cases 1 to 3; a share
 * button on the brief fails case 5.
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
const APP = read('ar-app/app.js');
const HUB = read('ar-app/hub.html');

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];

function catalogue() {
    const ctx = { window: {}, console: { log() {}, warn() {}, error() {} } };
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(read('ar-app/' + f), ctx);
    }
    const seen = new Set();
    const out = [];
    for (const bucket of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios || []) {
            if (seen.has(s.id)) continue;      // the training scenario sits in every bucket
            seen.add(s.id);
            (s.locations || []).forEach((loc, i) => out.push({ id: s.id + '#' + i, loc }));
        }
    }
    return out;
}
const CATALOGUE = catalogue();

/** The real shared brief (role-marker.js, brief-model.js, briefing-v3.js), as a student of the study's shared arm sees it. */
function briefRealm() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, document: { addEventListener() {}, getElementById: () => null } };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    for (const f of ['js/role-marker.js', 'js/brief-model.js', 'js/briefing-v3.js']) vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    const brief = (loc, lang, role = 'navigator') => ctx.MarsBriefingV3.teamBrief({
        currentLanguage: lang, currentRole: role, currentLocationIndex: 0, currentScenario: { id: 'sym-01' },
        _getEffectiveRoles: () => [role], _hasResearchArm: () => true,
    }, loc);
    return { ctx, brief, V: ctx.MarsBriefingV3, MARKER: new RegExp(ctx.MARSVET_RoleMarker.PATTERN, 'giu'), stripAll: ctx.MARSVET_RoleMarker.stripAll };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const pick = (o, lang) => (o == null ? '' : typeof o === 'string' ? o : (o[lang] || o.en || ''));
const text = (html) => html.replace(/<[^>]+>/g, ' ');
const perspectivesOf = (loc) => (loc.content && loc.content.narrativePerspectives) || loc.narrativePerspectives || {};
const cluesOf = (loc) => (loc.content && loc.content.roleExclusiveInfo) || loc.roleExclusiveInfo || {};
const jobsOf = (loc) => (loc.content && loc.content.roleInstructions) || loc.roleSpecificInstructions || {};

for (const lang of ['en', 'el']) {
    test(`every role's perspective reaches the shared brief, every location (${lang})`, () => {
        const { ctx, brief, MARKER, stripAll } = briefRealm();
        const sameText = ctx.MARSVET_BriefModel.sameText;
        let checked = 0, carried = 0;
        for (const { id, loc } of CATALOGUE) {
            const html = brief(loc, lang);
            const np = perspectivesOf(loc);
            for (const role of ROLES) {
                const p = np[role] || {};
                for (const field of ['timeframe', 'witness', 'scene', 'keyDetail']) {
                    const want = pick(p[field], lang).trim();
                    if (!want) continue;
                    // A scene the role's own piece already holds whole is printed
                    // once, as the piece (whose every line is checked below).
                    if (field === 'scene' && sameText(want, pick(cluesOf(loc)[role], lang))) { carried++; continue; }
                    // So is a witness line the piece or the scene holds whole
                    // (owner's test of 7 Dec 2026, second round: every tourism
                    // card printed it twice, once in grey and once in the clue).
                    if (field === 'witness' && (sameText(want, pick(cluesOf(loc)[role], lang))
                        || sameText(want, pick(p.scene, lang)))) { carried++; continue; }
                    assert.ok(html.includes(esc(want)), `${id} ${role}.${field} missing`);
                    checked++;
                }
                // Every line of the role's piece, its markers gone and a
                // written list glyph dropped (the line is drawn as a list item).
                const lines = stripAll(pick(cluesOf(loc)[role], lang)).split(/\r?\n/)
                    .map((l) => l.trim().replace(/^[•▪●‣⁃*\-–]\s+/, '')).filter(Boolean);
                for (const line of lines) {
                    assert.ok(html.includes(esc(line)), `${id} ${role}: piece line missing: ${line.slice(0, 50)}`);
                    checked++;
                }
                // The job, step by step where it is numbered.
                const job = pick(jobsOf(loc)[role], lang).trim();
                for (const step of job.split(/(?:^|\s)\d{1,2}[.)]\s/).map((x) => x.trim()).filter(Boolean)) {
                    assert.ok(html.includes(esc(step)), `${id} ${role}: job missing: ${step.slice(0, 50)}`);
                }
            }
            assert.equal((text(html).match(MARKER) || []).length, 0, `${id}: a role marker is left on the shared brief`);
            assert.doesNotMatch(html, /class="pf-|Τόνος|>Tone\b|AR overlay/, `${id}: the tone line or the overlay chips are drawn (D2)`);
        }
        // The pieces are short since the 9 Dec 2026 cut (before it the walk
        // passed 1,000), so 700 is the floor that says the whole catalogue
        // was read.
        assert.ok(checked + carried > 700, 'the walk checked ' + checked + ' fields and lines, ' + carried + ' scenes and witness lines held by the piece');
        // Since the cut every role's scene is the first line of its piece
        // (120 cards in each language), and the four cards of Week 0's first
        // station hold their witness line there too. Before it: 56 English
        // (49 Greek) scenes and 30 (21 Greek) witness lines.
        assert.ok(carried >= 120 && carried < 140, 'scenes and witness lines printed once: ' + carried);
    });
}

test('the shared brief matches the printed symmetric kit: every key detail the slips print', () => {
    // The kit's symmetric cards print every role's piece from the brief
    // model, its key detail included. (Rewritten 8 Dec 2026, when main came
    // into the slips: the kit's own sharedKeyDetails went with the slips on
    // js/brief-model.js; paper-slip-brief-parity.test.mjs compares each card
    // with this brief, string by string.)
    const gen = HUB.slice(HUB.indexOf('async function generateCaseMats('));
    assert.match(gen, /const models = teamOrder\.map\(r => BM\.forRole\(location, r, cardLang, \{ marker: 'all' \}\)\)/,
        'the premise: the kit prints every role\'s piece under the symmetric arm');
    assert.match(gen, /if \(m\.keyDetail\) h \+= `<div class="cm-kd">/, 'its key detail too');
    const { brief } = briefRealm();
    for (const { id, loc } of CATALOGUE) {
        const np = perspectivesOf(loc);
        for (const role of ['navigator', 'critic']) {
            const html = brief(loc, 'en', role);
            for (const r of ROLES) {
                const kd = np[r] && pick(np[r].keyDetail, 'en').trim();
                if (kd) assert.ok(html.includes(esc(kd)), `${id}: the kit prints ${r}'s key detail, the AR brief must too (seen by the ${role})`);
            }
        }
    }
});

test('a perspective carrying only a key detail (a Scene Builder scene) renders without throwing', () => {
    const { brief } = briefRealm();
    let html;
    assert.doesNotThrow(() => {
        html = brief({ content: { narrativePerspectives: { navigator: { keyDetail: { en: 'Boiler: <b>loud</b>', el: 'x' } } } } }, 'en');
    });
    assert.ok(html.includes('Boiler: &lt;b&gt;loud&lt;/b&gt;'), 'escaped, and present');
    assert.ok(!html.includes('bv3-clock') && !html.includes('bv3-who'), 'no empty clock or who line');
    assert.equal((html.match(/class="bv3-brief-piece/g) || []).length, 1, 'and no empty pieces for the roles with nothing');
});

test('the shared brief is still not a role card and carries no share control', () => {
    const { brief, V } = briefRealm();
    for (const lang of ['en', 'el']) {
        const html = brief(CATALOGUE[0].loc, lang);
        assert.match(html, /^<section class="bv3-brief" aria-labelledby="bv3-brief-title">/);
        assert.doesNotMatch(html, /bv3-card|markInfoShared|share-info-btn|bv3-share/, 'nothing to share when everyone holds everything');
    }
    assert.match(APP, /renderSymmetricConditionContent\(location\) \{\s*return window\.MarsBriefingV3 \? window\.MarsBriefingV3\.teamBrief\(this, location\) : '';\s*\}/,
        'app.js draws the brief through the module');
    for (const key of ['brief', 'briefLead', 'keyDetail', 'allJobs', 'yourRole']) {
        assert.ok(V.T[key] && V.T[key].en && V.T[key].el, key + ' is bilingual');
    }
});
