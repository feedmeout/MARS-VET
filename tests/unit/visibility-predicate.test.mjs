/**
 * One visibility predicate decides "does a seat holding `role` see `item`
 * under `condition`".
 *
 * The manuscript: "epistemic asymmetry could be implemented as a single
 * role-keyed visibility filter applied at the hotspot level, and because the
 * entire manipulation lives in that one filter, switching a class between the
 * asymmetric and the symmetric condition amounts to a single configuration
 * setting".
 *
 * Before: ar-hotspots.js visibleSubset called itself the filter, but the rule
 * lived in four places: visibleSubset (markers, observation count), the AR
 * overlay's own visibleToRole (rings), a copy in scene-viewer.html (markers
 * when the module was missing), and app.js _sharedInformation, which gated
 * the briefing on `condition === 'AR_SYMMETRIC'`.
 *
 * After: ARHotspots.isVisibleTo is the rule. visibleSubset filters with it,
 * the overlay's visibleToRole turns its own inputs (no condition, a tour
 * role) into a condition value and asks it, the scene viewer has no copy, and
 * the briefing asks it whether the seat sees every role's briefing under the
 * value app.js _visibilityCondition resolves.
 *
 * The proof: the four rules as they stood at 5559084 are frozen below, and
 * every decision they made is compared with the new code over every scenario
 * × location × hotspot × role × condition × team size in the catalogue (and
 * hotspots a teacher authors in the Scene Builder), and over every state the
 * briefing reads (practice or not, arm, team record, class setting, storage).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const APP = read('ar-app/app.js');
const OV = read('ar-app/js/ar-overlay.js');
const SV = read('ar-app/scene-viewer.html');
const HS = read('ar-app/js/ar-hotspots.js');
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/[^\n]*/g, '$1');

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const SIZES = [1, 2, 3, 4];
// Every value a surface hands the filter: the arms, the scene viewer's
// AR_ASYM default, the values it resolves without an arm, and no value.
const CONDITIONS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC',
    'AR_ASYM', 'CLASS_SHARED', 'PRACTICE_SHARED', null, undefined, ''];

// ── the four rules at 5559084, frozen verbatim ──────────────────────────────

// ar-app/js/ar-hotspots.js
function isAsymConditionOld(condition) {
    return String(condition || '').indexOf('_ASYM') !== -1;
}
function visibleSubsetOld(hotspots, role, condition) {
    const list = Array.isArray(hotspots) ? hotspots.slice() : [];
    if (!isAsymConditionOld(condition)) return list;
    const roles = Array.isArray(role) ? role : [role];
    return list.filter((h) => {
        if (!h.roleVisibility || h.roleVisibility.length === 0) return true;
        return roles.some((r) => h.roleVisibility.indexOf(r) !== -1);
    });
}

// ar-app/js/ar-overlay.js
function visibleToRoleOld(h, role, condition, seatRoles) {
    if (typeof condition === 'string' && condition && condition.indexOf('_ASYM') === -1) return true; // symmetric arm: full set
    if (!role || role === 'observer' || role === 'teacher') return true;   // full tour
    var rv = h.roleVisibility;
    if (!Array.isArray(rv) || rv.length === 0) return true;
    var roles = (Array.isArray(seatRoles) && seatRoles.length) ? seatRoles : [role];
    return roles.some(function (r) { return rv.indexOf(r) !== -1; });
}

// ar-app/scene-viewer.html, the marker filter when ARHotspots was missing
function sceneViewerFallbackOld(h, seatRoles, visibilityCondition) {
    var isAsymCond = String(visibilityCondition || '').indexOf('_ASYM') !== -1;
    return !isAsymCond
        || !Array.isArray(h.roleVisibility) || h.roleVisibility.length === 0
        || seatRoles.some(function (r) { return h.roleVisibility.indexOf(r) !== -1; });
}

// ar-app/app.js _sharedInformation, with the app object and the globals passed in
function sharedInformationOld(self, window, localStorage, condition) {
    const cs = window.ConditionSystem;
    if (self.currentScenario && cs && typeof cs.isPracticeScenario === 'function'
        && cs.isPracticeScenario(self.currentScenario)) return true;
    if (condition) return condition === 'AR_SYMMETRIC';
    try {
        const team = (self.teamId && window.TeamManager
            && typeof window.TeamManager.getTeamById === 'function')
            ? window.TeamManager.getTeamById(self.teamId) : null;
        if (team && team.condition) return false;
    } catch (e) { /* no team record — fall through to the class setting */ }
    try {
        return localStorage.getItem('marsvet-class-info-mode') === 'shared';
    } catch (e) {
        return false;
    }
}

// ── the new code, from the source ───────────────────────────────────────────

function realm(files, extra = {}) {
    const ctx = Object.assign({
        console: { log() {}, warn() {}, error() {} },
        document: { readyState: 'complete', addEventListener() {}, dispatchEvent() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        CustomEvent: function (t, o) { this.type = t; this.detail = o && o.detail; },
        setTimeout, clearTimeout,
    }, extra);
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of files) vm.runInContext(read('ar-app/' + f), ctx);
    return ctx;
}

const CATALOGUE = ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js'];
const R = realm([...CATALOGUE, 'js/ar-hotspots.js', 'js/condition-system.js',
    'js/team-composition.js', 'js/custom-scenes.js']);
const H = R.ARHotspots;
const TC = R.TeamComposition;
const CS = R.ConditionSystem;

/** The overlay engine's visibleToRole, run as the page runs it. */
const overlay = (() => {
    const at = OV.indexOf('    function visibleToRole(');
    assert.notEqual(at, -1, 'ar-overlay.js visibleToRole not found');
    const ctx = { Array, global: { ARHotspots: H } };
    vm.createContext(ctx);
    vm.runInContext(OV.slice(at, OV.indexOf('    function buildFaults(')), ctx);
    return ctx;
})();

/** A class method of app.js, from its signature to its closing brace. */
function methodSrc(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found');
    return APP.slice(at, APP.indexOf('\n    }\n', at) + 6).trim();
}

/** Every location's hotspots in the catalogue, plus Scene Builder ones. */
function allHotspotSets() {
    const out = [];
    for (const bucket of Object.values(R.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios || []) {
            (s.locations || []).forEach((loc, i) => {
                const hs = (loc.content && loc.content.hotspots) || [];
                out.push({ id: s.id + '#' + i, scenario: s, hs });
            });
        }
    }
    // Teacher-authored: CustomScenes.toScenarioHotspots, every role subset.
    const subsets = [[], ['navigator'], ['narrator', 'critic'], ['recorder'], ROLES.slice(), ['critic', 'navigator', 'recorder']];
    const doc = { id: 'scene-x', hotspots: subsets.map((roles, n) => ({ n: n + 1, x: 10, y: 10, roles })) };
    out.push({ id: 'custom-scene', scenario: { id: 'custom-1', week: 2 }, hs: R.CustomScenes.toScenarioHotspots(doc) });
    // The shapes a hand-made location can carry.
    out.push({ id: 'shapes', scenario: { id: 'hand-1', week: 3 }, hs: [
        { id: 'none' }, { id: 'empty', roleVisibility: [] }, { id: 'one', roleVisibility: ['critic'] },
        { id: 'all', roleVisibility: ROLES.slice() }, { id: 'unknown', roleVisibility: ['observer'] },
    ] });
    return out;
}

const SETS = allHotspotSets();
const ids = (list) => list.map((h) => h.id);

test('the premise: the catalogue has role-gated hotspots, and every roleVisibility is a list', () => {
    let gated = 0;
    for (const { id, hs } of SETS) {
        for (const h of hs) {
            if (h.roleVisibility === undefined) continue;
            assert.ok(Array.isArray(h.roleVisibility), `${id} ${h.id}: roleVisibility is a list`);
            if (h.roleVisibility.length) gated++;
        }
    }
    assert.ok(gated > 20, 'role-gated hotspots in the catalogue: ' + gated);
    assert.ok(SETS.length > 25, 'locations compared: ' + SETS.length);
});

test('markers and the observation count: visibleSubset decides as before, for every seat', () => {
    let n = 0;
    for (const { id, hs } of SETS) {
        for (const condition of CONDITIONS) {
            for (const size of SIZES) {
                for (const role of ROLES) {
                    const seat = TC.getCombinedRoles(role, size);
                    for (const who of [role, seat]) {
                        assert.deepEqual(ids(H.visibleSubset(hs, who, condition)),
                            ids(visibleSubsetOld(hs, who, condition)),
                            `${id} ${condition} size ${size} ${JSON.stringify(who)}`);
                        n++;
                    }
                }
            }
        }
    }
    assert.ok(n > 1000, 'decisions compared: ' + n);
});

test('the scene viewer: the markers it draws are the ones its fallback drew', () => {
    for (const { id, hs } of SETS) {
        for (const condition of CONDITIONS) {
            for (const size of SIZES) {
                for (const role of ROLES) {
                    const seat = TC.getCombinedRoles(role, size);
                    const shown = new Set(ids(H.visibleSubset(hs, seat, condition)));
                    for (const h of hs) {
                        assert.equal(shown.has(h.id), sceneViewerFallbackOld(h, seat, condition),
                            `${id} ${h.id} ${condition} size ${size} ${role}`);
                    }
                }
            }
        }
    }
});

test('the overlay rings: visibleToRole decides as before, tour roles and a missing condition included', () => {
    const roles = [...ROLES, null, undefined, '', 'observer', 'teacher'];
    let n = 0;
    for (const { id, hs } of SETS) {
        for (const condition of [...CONDITIONS, 'TOUR_SHARED']) {
            for (const size of SIZES) {
                for (const role of roles) {
                    const seats = [undefined, null, [], role ? TC.getCombinedRoles(role, size) : ['navigator', 'narrator']];
                    for (const seatRoles of seats) {
                        for (const h of hs) {
                            assert.equal(overlay.visibleToRole(h, role, condition, seatRoles),
                                visibleToRoleOld(h, role, condition, seatRoles),
                                `${id} ${h.id} ${condition} size ${size} ${role} ${JSON.stringify(seatRoles)}`);
                            n++;
                        }
                    }
                }
            }
        }
    }
    assert.ok(n > 10000, 'decisions compared: ' + n);
});

test('the briefing: _sharedInformation decides as before in every state it reads', () => {
    const methods = ['_sharedInformation(condition) {', '_visibilityCondition(condition) {', '_getEffectiveRoles() {']
        .map(methodSrc).join(',\n');
    const scenarios = [
        null,
        R.SCENARIOS_DATA['hvac-refrigeration'].scenarios.find((s) => CS.isPracticeScenario(s)),
        ...Object.values(R.SCENARIOS_DATA).flatMap((b) => b.scenarios || []).filter((s) => !CS.isPracticeScenario(s)),
        { id: 'custom-w0', week: 0 },
    ];
    const teamConditions = [undefined, null, 'AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_SYMMETRIC'];
    const classModes = [null, 'shared', 'role', 'Shared'];
    // One realm; the state it reads is set before each decision.
    const state = {};
    const storage = {
        getItem(k) {
            if (state.throws) throw new Error('blocked');
            return k === 'marsvet-class-info-mode' ? state.classMode : null;
        },
    };
    const ctx = {
        ARHotspots: H, ConditionSystem: CS, TeamComposition: TC, localStorage: storage,
        TeamSize: { capacity: () => state.size },
        TeamManager: {
            getTeamById: () => (state.teamCondition === undefined ? null : { id: 'T1', condition: state.teamCondition }),
        },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = {\n' + methods + '\n};', ctx);
    let n = 0;
    for (const scenario of scenarios) {
        for (const condition of [...CONDITIONS, 'AR_SYM', 'SYMMETRIC']) {
            for (const teamCondition of teamConditions) {
                for (const classMode of classModes) {
                    for (const throws of [false, true]) {
                        for (const size of SIZES) {
                            for (const role of [...ROLES, null]) {
                                Object.assign(state, { teamCondition, classMode, throws, size });
                                Object.assign(ctx.app, { currentScenario: scenario, teamId: 'T1', currentRole: role });
                                const want = sharedInformationOld(ctx.app, ctx, storage, condition);
                                assert.equal(ctx.app._sharedInformation(condition), want,
                                    `${scenario && scenario.id} ${condition} team ${teamCondition} class ${classMode}`
                                    + ` throws ${throws} size ${size} ${role}`);
                                n++;
                            }
                        }
                    }
                }
            }
        }
    }
    assert.ok(n > 50000, 'briefing decisions compared: ' + n);
});

test('the briefing asks the predicate: one rule, the same one the hotspots ask', () => {
    const shared = code(methodSrc('_sharedInformation(condition) {'));
    assert.match(shared, /window\.ARHotspots\.isVisibleTo\(\{ roleVisibility: \[role\] \}, seat, visibility\)/);
    assert.match(shared, /this\._visibilityCondition\(condition\)/);
    assert.doesNotMatch(shared, /'AR_SYMMETRIC'|_ASYM|localStorage/, 'no rule of its own');
    // The resolver hands back values the predicate reads, never a decision.
    const resolver = code(methodSrc('_visibilityCondition(condition) {'));
    assert.doesNotMatch(resolver, /return (true|false)/);
    assert.doesNotMatch(resolver, /roleVisibility|isVisibleTo/);
    // The values it resolves without an arm are the scene viewer's own.
    assert.match(resolver, /'PRACTICE_SHARED'/);
    assert.match(resolver, /'CLASS_SHARED'/);
    assert.match(SV, /visibilityCondition = 'PRACTICE_SHARED'/);
    assert.match(SV, /visibilityCondition = 'CLASS_SHARED'/);
    // index.html loads the predicate before app.js.
    const IDX = read('ar-app/index.html');
    const hs = IDX.indexOf('<script src="js/ar-hotspots.js"></script>');
    assert.ok(hs !== -1 && hs < IDX.indexOf('<script src="app.js"></script>'));
});

test('no surface keeps a copy of the rule', () => {
    // The predicate is the only code that reads a roleVisibility list against
    // a role, and the only one that tells an asymmetric value from a
    // symmetric one for visibility.
    const hsCode = code(HS);
    assert.match(hsCode, /function isVisibleTo\(item, role, condition\) \{/);
    assert.match(hsCode, /return list\.filter\(\(h\) => isVisibleTo\(h, role, condition\)\);/);
    assert.match(hsCode, /\n\s+isVisibleTo,\n\s+visibleSubset,/, 'both exported');
    const ov = code(OV.slice(OV.indexOf('    function visibleToRole('), OV.indexOf('    function buildFaults(')));
    assert.match(ov, /return global\.ARHotspots\.isVisibleTo\(h, seat, visibility\);/);
    assert.doesNotMatch(ov, /indexOf\(r\)|_ASYM'\) ===|\.some\(/, 'the overlay has no copy');
    const svCode = code(SV);
    assert.doesNotMatch(svCode, /roleVisibility\.indexOf/, 'the scene viewer has no copy');
    assert.doesNotMatch(svCode, /var isAsymCond/);
    assert.match(svCode, /window\.ARHotspots\.visibleSubset\(hotspots, seatRoles, visibilityCondition\)/);
    for (const [name, src] of [['app.js', APP], ['ar-overlay.js', OV], ['scene-viewer.html', SV]]) {
        assert.doesNotMatch(code(src), /roleVisibility\.indexOf|\brv\.indexOf\(/, name);
    }
});

test('switching the condition is one value: the same seat, the full set or its own share', () => {
    // A class moved between the arms changes the value and nothing else: every
    // surface follows it, the markers, the rings and the briefing.
    const { hs } = SETS.find((s) => s.hs.some((h) => Array.isArray(h.roleVisibility)
        && h.roleVisibility.length && h.roleVisibility.length < 4));
    for (const [condition, shared] of [['AR_ASYMMETRIC', false], ['AR_SYMMETRIC', true]]) {
        const markers = H.visibleSubset(hs, ['navigator'], condition);
        const rings = hs.filter((h) => overlay.visibleToRole(h, 'navigator', condition, ['navigator']));
        assert.deepEqual(ids(rings), ids(markers));
        assert.equal(markers.length === hs.length, shared, condition);
        assert.equal(ROLES.every((r) => H.isVisibleTo({ roleVisibility: [r] }, ['navigator'], condition)), shared);
    }
});
