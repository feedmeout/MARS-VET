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

/** A class method of app.js, from its signature to its closing brace. */
function methodSrc(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found');
    const end = APP.indexOf('\n    }\n', at);
    return APP.slice(at, end + 6).trim();
}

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

function symmetricRenderer(lang) {
    const ctx = { Array, Object, String, Math, JSON, RegExp };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/role-marker.js'), ctx);
    vm.runInContext(read('ar-app/js/perspective-facets.js'), ctx);
    ctx.i18nT = (k, d) => d;
    vm.runInContext('var app = {\n'
        + methodSrc('renderSymmetricConditionContent(location) {') + ',\n'
        + '  _escapeHtml(s) { return String(s == null ? "" : s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c])); },\n'
        + '  formatRoleInstructions(t) { return this._escapeHtml(t); },\n'
        + '  getText(o) { if (typeof o === "string") return o; return o[this.currentLanguage] || o.en || ""; }\n'
        + '};', ctx);
    ctx.app.currentLanguage = lang;
    return { app: ctx.app, PF: ctx.PerspectiveFacets };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pick = (o, lang) => (typeof o === 'string' ? o : (o[lang] || o.en || ''));

for (const lang of ['en', 'el']) {
    test(`every role's perspective reaches the shared brief, every location (${lang})`, () => {
        const { app, PF } = symmetricRenderer(lang);
        let checked = 0;
        for (const { id, loc } of catalogue()) {
            const np = (loc.content && loc.content.narrativePerspectives) || loc.narrativePerspectives;
            if (!np) continue;
            const html = app.renderSymmetricConditionContent(loc);
            for (const role of ROLES) {
                const p = np[role];
                if (!p) continue;
                for (const field of ['timeframe', 'witness', 'scene', 'keyDetail']) {
                    if (!p[field]) continue;
                    assert.ok(html.includes(esc(pick(p[field], lang))), `${id} ${role}.${field} missing`);
                    checked++;
                }
                const f = PF.facets(p, lang);
                if (f.tone) assert.ok(html.includes(esc(f.tone)), `${id} ${role} tone missing`);
                for (const chip of f.overlays) assert.ok(html.includes('<li class="pf-chip">' + esc(chip) + '</li>'), `${id} ${role} overlay ${chip}`);
            }
        }
        assert.ok(checked > 400, 'the walk checked ' + checked + ' fields');
    });
}

test('the shared brief matches the printed symmetric kit: every key detail the slips print', () => {
    // The kit's symmetric slips join every role's key detail (CM_ROLE_ORDER).
    assert.match(HUB, /const sharedKeyDetails = symmetric\s*\n\s*\? CM_ROLE_ORDER\.map\(r => tlx\(narrativePerspectives\[r\] && narrativePerspectives\[r\]\.keyDetail\)\.trim\(\)\)/,
        'the premise: the kit prints every role\'s key detail under the symmetric arm');
    const { app } = symmetricRenderer('en');
    for (const { id, loc } of catalogue()) {
        const np = (loc.content && loc.content.narrativePerspectives) || {};
        const html = app.renderSymmetricConditionContent(loc);
        for (const role of ROLES) {
            const kd = np[role] && np[role].keyDetail && pick(np[role].keyDetail, 'en').trim();
            if (kd) assert.ok(html.includes(esc(kd)), `${id}: the kit prints ${role}'s key detail, the AR brief must too`);
        }
    }
});

test('a perspective carrying only a key detail (a Scene Builder scene) renders without throwing', () => {
    const { app } = symmetricRenderer('en');
    const html = app.renderSymmetricConditionContent({
        content: { narrativePerspectives: { navigator: { keyDetail: { en: 'Boiler: <b>loud</b>', el: 'x' } } } },
    });
    assert.ok(html.includes('Boiler: &lt;b&gt;loud&lt;/b&gt;'), 'escaped, and present');
    assert.ok(!html.includes('symc-persp-when'), 'no empty timeframe line');
});

test('the shared brief is still not a role card and carries no share control', () => {
    const fn = methodSrc('renderSymmetricConditionContent(location) {');
    assert.ok(!/bv2-card/.test(fn));
    assert.ok(!/markInfoShared/.test(fn), 'nothing to share when everyone holds everything');
    assert.match(fn, /panel\.allPerspectives/);
    const I18N = read('ar-app/js/login-i18n.js');
    for (const key of ['panel.allPerspectives', 'panel.keyDetailShort']) {
        const at = I18N.indexOf("'" + key + "'");
        assert.notEqual(at, -1, key);
        assert.match(I18N.slice(at, at + 220), /en: '[^']+',\s+el: '[^']+'/, key + ' is bilingual');
    }
});
