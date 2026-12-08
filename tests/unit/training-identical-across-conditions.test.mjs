/**
 * The training scenario is identical across conditions and excluded from all
 * scoring.
 *
 * The manuscript: "The training scenario is identical across conditions and
 * excluded from all scoring, so it separates mastering the tool and the
 * collaboration protocol from learning the curricular content."
 *
 * Before: the Week-0 scenario followed the team's arm everywhere. Its
 * hotspots and rings were role-filtered for an asymmetric arm
 * (scene-viewer.html visibilityCondition → ARHotspots.visibleSubset and
 * ar-overlay.js visibleToRole), its briefing was the role card or the shared
 * brief by arm (app.js _sharedInformation), its training guide worded steps
 * 1 and 3 by arm, LivingStory nudged and intervened in the asymmetric arm
 * only, and the hub's Grading lists and the LA dashboard's scoring panels
 * counted its reports. Only the standings excluded it.
 *
 * DECISION (recorded in docs/architecture/01-student-flow.md): when the
 * scenario is the practice scenario (ConditionSystem.isPracticeScenario, the
 * leaderboard's rule), every role sees the full information in every arm —
 * shared information — so the symmetric arm is never exposed to the
 * asymmetry manipulation; the guide's wording is the same for every arm;
 * the collaboration-reactive engine stays off; and the Grading lists and the
 * LA dashboard's scoring views drop it. The research export keeps the week-0
 * rows, labelled as training, and the arm still tags the telemetry.
 *
 * Fails against the unmodified tree: 10 of 10.
 *
 * Rewritten 3 Dec 2026 for the v3 station page: briefing-v2.js, whose
 * repaint observer case 7 checked for leaving the shared brief alone, is
 * gone. Case 7 now pins what that guard protected, on the page that replaced
 * it: nothing in js/briefing-v3.js watches the page or redraws it, the
 * dispatch in showRoleActions draws the training scenario through the
 * shared-brief renderer whatever the arm, and that brief (js/briefing-v3.js
 * teamBrief, run on the real training scenario) is the same page, byte for
 * byte, in all four research arms. The other cases are unchanged.
 *
 * 7 Dec 2026 (reading load): the writing page's "collect the missing
 * viewpoint" nudge is gone; its case now pins that no writing-prompt site is
 * left and that the told ticks which replaced it never show on the training
 * scenario (or in the symmetric arm).
 *
 * Checked by mutation (3 Dec 2026, scratch copy): a teamBrief that varies
 * with ConditionSystem.getCondition() fails case 7; showRoleActions
 * dispatching on isAsymmetric() instead of _sharedInformation fails case 7.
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
const SV = read('ar-app/scene-viewer.html');
const HUB = read('ar-app/hub.html');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const BV3 = read('ar-app/js/briefing-v3.js');

const PRACTICE_ID = 'week0-ministry-01';

/** A realm holding the catalogue plus the given ar-app scripts. */
function realm(files) {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        document: { readyState: 'complete', addEventListener() {}, dispatchEvent() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
        setInterval: () => 1, clearInterval() {}, setTimeout, clearTimeout,
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js', ...files]) {
        vm.runInContext(read('ar-app/' + f), ctx);
    }
    return ctx;
}

/** A class method of app.js, from its signature to its closing brace. */
function methodSrc(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found');
    return APP.slice(at, APP.indexOf('\n    }\n', at) + 6).trim();
}

// ── one rule, the leaderboard's ─────────────────────────────────────────────

test('ConditionSystem.isPracticeScenario agrees with the standings\' rule over the whole catalogue', () => {
    const r = realm(['js/role-marker.js', 'js/condition-system.js', 'js/leaderboard-system.js']);
    const CS = r.ConditionSystem;
    const LB = r.LeaderboardSystem;
    let practice = 0;
    for (const bucket of Object.values(r.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios) {
            assert.equal(CS.isPracticeScenario(s.id), LB.isPracticeScenario(s.id), s.id + ' by id');
            assert.equal(CS.isPracticeScenario(s), LB.isPracticeScenario(s.id), s.id + ' by object');
            if (CS.isPracticeScenario(s)) practice++;
        }
    }
    assert.ok(practice >= 1, 'the catalogue ships a training scenario');
    assert.equal(CS.isPracticeScenario(PRACTICE_ID), true);
    assert.equal(CS.isPracticeScenario('hvac-refrigeration-01'), false);
    assert.equal(CS.isPracticeScenario({ id: 'custom-x', practice: true }), true);
    assert.equal(CS.isPracticeScenario({ id: 'custom-x', week: 0 }), true);
    assert.equal(CS.isPracticeScenario({ id: 'custom-x', week: null }), false, 'a missing week is not week 0');
    assert.equal(CS.isPracticeScenario(null), false);
});

// ── the briefing and the guide ──────────────────────────────────────────────

function appRealm({ scenario, classShared = false, teamCondition = null }) {
    // ar-hotspots.js: the briefing asks its visibility predicate under the
    // value _visibilityCondition resolves. (Updated when the briefing came
    // to ask the one predicate; the answers below are unchanged.)
    const r = realm(['js/role-marker.js', 'js/condition-system.js', 'js/ar-hotspots.js']);
    const store = classShared ? { 'marsvet-class-info-mode': 'shared' } : {};
    r.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem() {}, removeItem() {} };
    r.TeamManager = { getTeamById: () => (teamCondition ? { id: 'T1', condition: teamCondition } : { id: 'T1' }) };
    r.i18nT = (k, d) => k;
    const host = { firstChild: null, children: [], insertBefore(n) { this.children.unshift(n); } };
    r.document = {
        getElementById: (id) => (id === 'ar-content' ? host : (id === 'training-guide' ? host.children[0] || null : null)),
        createElement: () => ({ id: '', className: '', innerHTML: '' }),
    };
    vm.runInContext('var app = {\n'
        + methodSrc('_sharedInformation(condition) {') + ',\n'
        + methodSrc('_visibilityCondition(condition) {') + ',\n'
        + methodSrc('_isPracticeRun() {') + ',\n'
        + methodSrc('_renderTrainingGuide(scenario) {') + ',\n'
        + '  teamId: "T1", escapeHTML(s) { return String(s); },\n'
        + '  _rosterMembers() { return ["A", "B", "C", "D"]; }, _getTeamSize() { return 4; }\n'
        + '};', r);
    r.app.currentScenario = scenario;
    return { r, host };
}

const ARMS = [
    { label: 'AR_ASYMMETRIC', condition: 'AR_ASYMMETRIC' },
    { label: 'AR_SYMMETRIC', condition: 'AR_SYMMETRIC' },
    { label: 'no arm, class role-divided', condition: null },
    { label: 'no arm, class shared', condition: null, classShared: true },
];

function practiceScenario() {
    const r = realm([]);
    return r.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === PRACTICE_ID);
}

test('on the training scenario every arm gets the shared brief; elsewhere the arm still decides', () => {
    const practice = practiceScenario();
    for (const arm of ARMS) {
        const { r } = appRealm({ scenario: practice, classShared: arm.classShared });
        assert.equal(r.app._sharedInformation(arm.condition), true, arm.label + ' on the training scenario');
    }
    const regular = { id: 'hvac-refrigeration-01', week: 1 };
    const expect = { AR_ASYMMETRIC: false, AR_SYMMETRIC: true };
    for (const arm of ARMS) {
        const { r } = appRealm({ scenario: regular, classShared: arm.classShared });
        const want = arm.condition ? expect[arm.condition] : !!arm.classShared;
        assert.equal(r.app._sharedInformation(arm.condition), want, arm.label + ' on a regular scenario (unchanged)');
    }
});

test('the training guide reads the same in every arm', () => {
    const practice = practiceScenario();
    const out = ARMS.map((arm) => {
        const { r, host } = appRealm({ scenario: practice, classShared: arm.classShared });
        r.ConditionSystem.currentCondition = arm.condition;
        r.app._renderTrainingGuide(practice);
        assert.equal(host.children.length, 1, arm.label + ': the guide renders');
        return host.children[0].innerHTML;
    });
    for (let i = 1; i < out.length; i++) assert.equal(out[i], out[0], ARMS[i].label + ' differs from ' + ARMS[0].label);
    assert.match(out[0], /train\.s1\.sym/, 'the shared-brief wording');
    assert.match(out[0], /train\.s3\.sym/);
    assert.ok(!/train\.s1</.test(out[0]) && !/train\.s3</.test(out[0]), 'never the role-card wording');
});

test('the writing page adds no "collect the missing viewpoint" nudge, and no told ticks on the training scenario', () => {
    // The nudge (RashomonNarrative.getWritingPrompt) left the writing page
    // with the reading-load cut (7 Dec 2026). The one cue left, the told
    // ticks under the task, is the asymmetric arm's, never the training
    // scenario's: run the real method on both.
    assert.equal(APP.split('window.RashomonNarrative.getWritingPrompt(').length - 1, 0, 'no writing-prompt site');
    const run = ({ practice, asym }) => {
        let inserted = null;
        const host = { parentNode: { insertBefore: (el) => { inserted = el; } }, nextSibling: null };
        const doc = {
            getElementById: (id) => (id === 'task-instruction' ? host : null),
            createElement: () => ({ setAttribute() {}, innerHTML: '' }),
        };
        const win = {
            RashomonNarrative: { isActive: () => true, getStoryCompleteness: () => ({ sharedRoles: ['narrator'], missingRoles: ['navigator', 'recorder', 'critic'] }) },
            ConditionSystem: { isAsymmetric: () => asym },
        };
        const app = new Function('window', 'document', 'return {' + methodSrc('_renderToldTicks() {') + '};')(win, doc);
        Object.assign(app, { _isPracticeRun: () => practice, _roleLabel: (r) => r, escapeHTML: (x) => x, currentScenario: null, currentLocationIndex: 0 });
        app._renderToldTicks();
        return inserted;
    };
    const shown = run({ practice: false, asym: true });
    assert.ok(shown && /wt-tick is-told/.test(shown.innerHTML), 'a class station of the asymmetric arm shows the ticks');
    assert.equal(run({ practice: true, asym: true }), null, 'the training scenario never does');
    assert.equal(run({ practice: false, asym: false }), null, 'nor the symmetric arm');
});

// ── the AR view ─────────────────────────────────────────────────────────────

test('scene-viewer: the training scenario shows every role the full hotspot set and every ring', () => {
    const at = SV.indexOf('function loadScenarioData() {');
    const fn = SV.slice(at, SV.indexOf('\n        // ── Load a location ──', at));
    assert.match(fn, /window\.ConditionSystem\.isPracticeScenario\(currentScenario\)\)\s*\{\s*\n\s*visibilityCondition = 'PRACTICE_SHARED';/);
    // The value feeds the marker filter, the hotspot engine and the overlay
    // (pinned by class-info-mode-seam.test.mjs); run the real filter on the
    // training scenario's role-gated hotspots.
    const r = realm(['js/ar-hotspots.js']);
    const practice = r.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === PRACTICE_ID);
    let gated = 0;
    for (const loc of practice.locations) {
        const all = (loc.content && loc.content.hotspots) || [];
        gated += all.filter((h) => Array.isArray(h.roleVisibility) && h.roleVisibility.length).length;
        for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
            assert.equal(r.ARHotspots.visibleSubset(all, role, 'PRACTICE_SHARED').length, all.length,
                loc.id + ' ' + role + ' sees the whole set');
            assert.ok(r.ARHotspots.visibleSubset(all, role, 'AR_ASYMMETRIC').length <= all.length);
        }
    }
    assert.ok(gated > 0, 'the premise: the training scenario has role-gated hotspots for the rule to lift');
    // ar-overlay.js keys the rings on the same condition string, through
    // the same predicate. (Updated when the overlay's own copy of the rule
    // went: it hands its condition to ARHotspots.isVisibleTo.)
    const OV = read('ar-app/js/ar-overlay.js');
    assert.match(OV, /: \(\(typeof condition === 'string' && condition\) \? condition : 'AR_ASYM'\);/);
    assert.match(OV, /return global\.ARHotspots\.isVisibleTo\(h, seat, visibility\);/);
    for (const role of ['navigator', 'narrator', 'recorder', 'critic']) {
        for (const loc of practice.locations) {
            const all = (loc.content && loc.content.hotspots) || [];
            assert.ok(all.every((h) => r.ARHotspots.isVisibleTo(h, role, 'PRACTICE_SHARED')), loc.id + ' ' + role + ': every ring');
        }
    }
});

test('LivingStory does not run on the training scenario, in any arm', () => {
    const r = realm(['js/role-marker.js', 'js/condition-system.js', 'js/living-story.js']);
    r.ConditionSystem.currentCondition = 'AR_ASYMMETRIC';
    const LS = r.LivingStory;
    LS.startSession('hvac-refrigeration-01');
    assert.equal(LS.isActive(), true, 'a regular scenario still runs it');
    LS.startSession(PRACTICE_ID);
    assert.equal(LS.isActive(), false, 'the training scenario stops it rather than leaving the old one ticking');
});

test('nothing repaints the shared brief, and the training brief is the same page in every arm', () => {
    const code = (s) => s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/MutationObserver|setInterval\(|\.prototype\.\w+\s*=[^=]/.test(code(BV3)),
        'no observer, poll or patch can swap the brief for a role card');
    // The dispatch: the shared-brief renderer whenever _sharedInformation says
    // so, which it does for the training scenario in every arm (case 2).
    const show = code(methodSrc('showRoleActions() {'));
    assert.match(show, /const isSymmetricCondition = this\._sharedInformation\(condition\);/);
    assert.match(show, /if \(isSymmetricCondition\) \{\s*innerContent = this\.renderSymmetricConditionContent\(location\);/);
    // The brief itself, run on the training scenario for each research arm.
    const r = realm(['js/role-marker.js', 'js/condition-system.js', 'js/brief-model.js', 'js/briefing-v3.js']);
    r.document.getElementById = () => null;
    const practice = r.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => s.id === PRACTICE_ID);
    for (const lang of ['en', 'el']) {
        for (const role of ['navigator', 'critic']) {
            const pages = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC'].map((arm) => {
                r.ConditionSystem.currentCondition = arm;
                return r.MarsBriefingV3.teamBrief({
                    currentLanguage: lang, currentRole: role, currentLocationIndex: 0, currentScenario: practice,
                    _getEffectiveRoles: () => [role], _hasResearchArm: () => true,
                }, practice.locations[0]);
            });
            assert.match(pages[0], /^<section class="bv3-brief"/, 'the shared brief');
            assert.doesNotMatch(pages[0], /bv3-card|share-info-btn/, 'never a role card or a share button');
            for (let i = 1; i < pages.length; i++) assert.equal(pages[i], pages[0], `${lang} ${role}: arm ${i} differs`);
        }
    }
});

// ── excluded from all scoring ───────────────────────────────────────────────

test('hub Grading drops the training scenario\'s reports before grouping them', () => {
    const at = HUB.indexOf('async function mcLoadPendingSubmissions() {');
    const fn = HUB.slice(at, HUB.indexOf('\n        }\n', HUB.indexOf('window._mcGradingGroups = {};', at)));
    // readTypedEvents: fetchTypedEvents, kept for the reload after a grade.
    assert.match(fn, /const events = \(await readTypedEvents\('writing_submission'\)\)\s*\n\s*\.filter\(e => !isPracticeSession\(e\.sessionId\)\);/);
    assert.match(fn, /window\.LeaderboardSystem\.isPracticeScenario\(scen\)/, 'the standings\' rule');
    assert.ok(fn.indexOf('isPracticeSession(e.sessionId)') < fn.indexOf('const groupsMap = new Map();'));
    const I18N = read('ar-app/js/hub-i18n.js');
    const k = I18N.indexOf("'hub.mc.grading.trainingNote'");
    assert.notEqual(k, -1);
    assert.match(I18N.slice(k, k + 400), /en: '[^']+',\s+el: '[^']+'/);
});

test('paper classes: the training week is neither graded in the progress log nor scored in the standings', async () => {
    // The progress log is the paper class's Grading pane: on Week 0 the grade
    // cell is not offered (read-only) and a note says why.
    const at = HUB.indexOf('function mcPpPaintGrid() {');
    const fn = HUB.slice(at, HUB.indexOf('\n        }\n', at));
    assert.match(fn, /const ppTraining = _ppWeek === 'W0';/);
    assert.match(fn, /\$\{ppTraining \? `disabled aria-label=/);
    assert.match(fn, /hub\.pp\.week0Note/);
    const I18N = read('ar-app/js/hub-i18n.js');
    for (const key of ['hub.pp.week0Note', 'hub.pp.week0NotGraded']) {
        const k = I18N.indexOf("'" + key + "'");
        assert.notEqual(k, -1, key);
        assert.match(I18N.slice(k, k + 300), /en: '[^']+',\s+el: '[^']+'/, key);
    }
    // The standings: the real _fetchPaperTeamEntries over a fake store.
    const r = realm(['js/leaderboard-system.js']);
    const snap = (docs) => ({ docs, forEach: (f) => docs.forEach(f) });
    // Chainable: the teams read adds the owner filter (createdBy) to classId.
    const db = {
        collection: (name) => ({
            where: function where() { return {
                where,
                get: async () => (name === 'paperProgress'
                    ? snap([{ id: 'u1__C01', data: () => ({ teacherUid: 'u1', classId: 'C01', className: 'Paper A',
                        weeks: { W0: { S001: { att: true, s1: true, s2: true, grade: '100' } },
                                 W1: { S001: { att: true, s1: true, s2: false, grade: '50' } } } }) }])
                    : snap([{ id: 'T001', data: () => ({ name: 'Team 1', condition: 'PAPER_ASYMMETRIC', createdBy: 'u1',
                        members: [{ id: 'S001' }] }) }])),
            }; },
        }),
    };
    const out = await r.LeaderboardSystem._fetchPaperTeamEntries(db, 'u1');
    const [entry] = out.get('Paper A');
    assert.equal(entry.compositeScore, 50, 'the Week-0 grade of 100 is not averaged in');
});

/** A dashboard function, by its declaration. */
function tdFunction(sig) {
    const at = TD.indexOf(sig);
    assert.notEqual(at, -1, sig);
    return TD.slice(at, TD.indexOf('\n        }\n', at) + 10);
}

test('LA dashboard: the scoring panels and the gradebook export read a practice-free set', () => {
    const ctx = { window: { LeaderboardSystem: { isPracticeScenario: (id) => String(id || '').indexOf('week0-') === 0 } },
        console: { warn() {} }, Set, Object, Array, String };
    vm.createContext(ctx);
    const seen = {};
    vm.runInContext(tdFunction('function isPracticeSession(session) {')
        + tdFunction('function scoredSessions(allData) {')
        + tdFunction('function renderAllPanels(allData) {')
        + ['updateStats', 'updateTeamTable', 'updateCharts', 'updateActivityFeed', 'updateScaffolding',
            'updateCollaborativeMetrics', 'updateStorytellingMetrics', 'updateLanguageLearningMetrics',
            'updateGradesTable'].map((n) => `function ${n}(d) { seen.${n} = d.map((x) => x.session.scenarioId); }`).join('\n'), ctx);
    ctx.seen = seen;
    const data = [
        { session: { scenarioId: PRACTICE_ID }, events: [] },
        { session: { scenarioId: 'hvac-refrigeration-01' }, events: [] },
    ];
    ctx.renderAllPanels(data);
    for (const scoring of ['updateCharts', 'updateCollaborativeMetrics', 'updateStorytellingMetrics',
        'updateLanguageLearningMetrics', 'updateGradesTable']) {
        assert.deepEqual([...seen[scoring]], ['hvac-refrigeration-01'], scoring + ' scores the training scenario');
    }
    for (const live of ['updateStats', 'updateTeamTable', 'updateActivityFeed', 'updateScaffolding']) {
        assert.equal(seen[live].length, 2, live + ' still shows the live training lesson');
    }
    // The KPI row's outcome figures and the exported gradebook.
    const stats = tdFunction('function updateStats(allData) {');
    assert.match(stats, /const scoredReal = scoredSessions\(real\);/);
    assert.equal((stats.match(/scoredReal\.forEach\(/g) || []).length, 3, 'words, time and completion');
    assert.match(TD, /async function exportGrades\(\) \{[\s\S]{0,200}const allData = scoredSessions\(await gatherAllSessionData\(\)\);/);
});
