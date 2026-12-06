/**
 * The interdependence score counts sharing wherever the share button was on
 * screen, and only there.
 *
 * cases-framework.js calculateInterdependenceScore has four 25-point
 * components and skips one it cannot measure, rescaling over the rest. Its
 * information-sharing component was measurable only when
 * ConditionSystem.isAsymmetric(). The "Mark shared with my team" button is
 * not decided by the arm, though: it is on the role-divided briefing, and
 * app.js showRoleActions picks the briefing with _sharedInformation. The two
 * disagreed twice.
 *
 *   - A student with no research arm, in a class on role-divided information
 *     (the default), gets the role-divided briefing with the button and logs
 *     cases_info_sharing from it. isAsymmetric() is false for them, so the
 *     component was skipped and their sharing earned nothing.
 *   - On the Week-0 training scenario every arm reads the shared brief, which
 *     has no button. The asymmetric arm kept the component and scored it 0,
 *     so its training score was capped where the symmetric arm's was not, in
 *     the scenario that is meant to be identical across conditions.
 *
 * The score now asks the briefing's own test (CASES._sharedBriefing, which
 * the integration feedback already asked), so the score, the feedback and
 * the button cannot disagree. AR_SYMMETRIC, classes on Shared information
 * and every regular AR_ASYMMETRIC station are unchanged.
 *
 * Run for real: cases-framework.js, condition-system.js, ar-hotspots.js and
 * the catalogue in one node:vm realm, with app.js's own _sharedInformation and
 * _visibilityCondition lifted into it.
 *
 * The rows the rule moves are disclosed in the export register as
 * INTERDEP-SHARE-BUTTON (analytics/export-seams.js, case 7).
 *
 * Fails against the unmodified tree: cases 1, 4, 5, 6 and 7 (5 of 7). Cases 2
 * and 3 pin what must not move.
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

const PRACTICE_ID = 'week0-ministry-01';
const REGULAR = { id: 'hvac-refrigeration-01', week: 1 };

/** A class method of app.js, from its signature to its closing brace. */
function methodSrc(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found');
    return APP.slice(at, APP.indexOf('\n    }\n', at) + 6).trim();
}

/** The four places a student can be, by arm and class setting. */
const ARMS = [
    { label: 'AR_ASYMMETRIC', condition: 'AR_ASYMMETRIC' },
    { label: 'AR_SYMMETRIC', condition: 'AR_SYMMETRIC' },
    { label: 'no arm, class role-divided', condition: null },
    { label: 'no arm, class on Shared information', condition: null, classShared: true },
];

/**
 * One student device: the catalogue, ConditionSystem, ARHotspots and the real
 * CASES framework, with an app object carrying app.js's own briefing test.
 */
function device({ condition = null, classShared = false, scenario = REGULAR, withApp = true } = {}) {
    const store = classShared ? { 'marsvet-class-info-mode': 'shared' } : {};
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { readyState: 'complete', addEventListener() {}, dispatchEvent() {},
            getElementById: () => null, querySelectorAll: () => [] },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem() {}, removeItem() {} },
        CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
        setInterval: () => 1, clearInterval() {}, setTimeout, clearTimeout,
        addEventListener() {}, dispatchEvent: () => true,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js',
        'js/role-marker.js', 'js/condition-system.js', 'js/ar-hotspots.js',
        'js/answer-match.js', 'js/cases-framework.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    ctx.TeamManager = { getTeamById: () => ({ id: 'T1' }) };
    ctx.ConditionSystem.currentCondition = condition;
    if (withApp) {
        vm.runInContext('var app = {\n'
            + methodSrc('_sharedInformation(condition) {') + ',\n'
            + methodSrc('_visibilityCondition(condition) {') + ',\n'
            + '  teamId: "T1", currentRole: "navigator", currentLanguage: "en",\n'
            + '  _getEffectiveRoles() { return ["navigator"]; }, _getTeamSize() { return 4; }\n'
            + '};', ctx);
        ctx.app.currentScenario = (scenario === 'practice')
            ? ctx.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === PRACTICE_ID)
            : scenario;
    } else {
        ctx.app = { _getTeamSize: () => 4, currentLanguage: 'en' };
    }
    const C = ctx.CASES;
    C.logResearchEvent = () => {};
    C.emitEvent = () => {};
    C.initializeScenario('hvac-1', { currentRole: 'navigator' });
    return { C, app: ctx.app, cs: ctx.ConditionSystem };
}

/**
 * Two of four roles shared and a full integration score, no turn or
 * negotiation data. With sharing counted that is (12.5 + 25) / 50 = 75 from
 * two components; with sharing skipped it is 25 / 25 = 100 from one.
 */
function score(d) {
    d.C.infoSharing.infoSharingEvents = [{ role: 'navigator' }, { role: 'narrator' }];
    d.C.infoSharing.infoIntegrationScore = 1;
    const value = d.C.calculateInterdependenceScore();
    return { value, components: d.C.collaborationMetrics.interdependenceComponents };
}
const COUNTED = { value: 75, components: 2 };
const SKIPPED = { value: 100, components: 1 };
const plain = (r) => ({ value: r.value, components: r.components });

test('case 1: a no-arm class on role-divided information has the button, and its sharing counts', () => {
    const d = device({ condition: null });
    assert.equal(d.app._sharedInformation(null), false, 'the briefing is role-divided, with the button');
    assert.deepEqual(plain(score(d)), COUNTED, 'the sharing component was skipped for students who could share');
});

test('case 2: the AR_ASYMMETRIC arm on a regular station is unchanged', () => {
    assert.deepEqual(plain(score(device({ condition: 'AR_ASYMMETRIC' }))), COUNTED);
});

test('case 3: AR_SYMMETRIC and a class on Shared information are unchanged', () => {
    assert.deepEqual(plain(score(device({ condition: 'AR_SYMMETRIC' }))), SKIPPED);
    assert.deepEqual(plain(score(device({ condition: null, classShared: true }))), SKIPPED);
});

test('case 4: on the training scenario no arm has the button, so no arm is scored for it', () => {
    for (const arm of ARMS) {
        const d = device({ condition: arm.condition, classShared: arm.classShared, scenario: 'practice' });
        assert.equal(d.app._sharedInformation(arm.condition), true, arm.label + ': the shared brief');
        assert.deepEqual(plain(score(d)), SKIPPED,
            arm.label + ' on the training scenario was scored for a button it never had');
    }
});

test('case 5: the score, the integration feedback and the briefing give one answer', () => {
    // The feedback already asked the briefing; the score asked the arm. A
    // team was told "did they share it?" and then scored as if it could not.
    for (const scenario of [REGULAR, 'practice']) {
        for (const arm of ARMS) {
            const d = device({ condition: arm.condition, classShared: arm.classShared, scenario });
            const button = !d.app._sharedInformation(arm.condition);
            const counted = score(d).components === 2;
            const asksAboutSharing = /did they share it\?$/
                .test(d.C._integrationMessage('missing', 'critic', 'key_information'));
            const where = arm.label + (scenario === 'practice' ? ', training' : ', regular');
            assert.equal(counted, button, where + ': score and briefing disagree');
            assert.equal(asksAboutSharing, button, where + ': feedback and briefing disagree');
        }
    }
});

test('case 6: without app.js the arm decides, and only the symmetric arm loses the component', () => {
    assert.deepEqual(plain(score(device({ condition: 'AR_SYMMETRIC', withApp: false }))), SKIPPED);
    assert.deepEqual(plain(score(device({ condition: 'AR_ASYMMETRIC', withApp: false }))), COUNTED);
    // No arm yet: the role-divided default, which has the button.
    assert.deepEqual(plain(score(device({ condition: null, withApp: false }))), COUNTED);
});

test('case 7: the change ships in the export register beside the score', () => {
    // collaboration_score is research data, and rows scored before the change
    // stay as they were, so the export must say which rows the rule moved.
    const ctx = { console: { log() {}, warn() {}, error() {} } };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/analytics/export-seams.js'), ctx);
    const seam = ctx.MARSVET_exportSeams().knownDiscontinuities.find((d) => d.id === 'INTERDEP-SHARE-BUTTON');
    assert.ok(seam, 'the interdependence change is not in the register');
    assert.deepEqual(Array.from(seam.affectedConditions), ['not_assigned', 'AR_ASYMMETRIC']);
    assert.match(seam.metric, /collaboration_score/);
    assert.equal(seam.boundaryIsApproximate, true);
    assert.equal(seam.columns.raw, 'collaboration_score');
});
