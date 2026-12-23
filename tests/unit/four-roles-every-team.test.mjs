/**
 * Teams of two, three or four in every arm, with all four roles operating in
 * every team.
 *
 * The study's description: "Four roles operate in every team" and "Team size
 * degrades gracefully as the platform supports teams of two, three, or four so as
 * to accommodate classes that do not divide into fours by design". In a team of
 * three one student holds two roles (Navigator+Narrator, mirroring the pair
 * mapping), rotating weekly. Pinned here over the real modules for team sizes 2-4,
 * every arm and weeks 1-6:
 *   - every arm allows 2, 3 and 4 (TeamManager.getAllowedSizes);
 *   - one seat table (TeamComposition.seatsFor) covers all four roles once at
 *     every size, and the rotation (role-rotation.js cycleGroups), the combined
 *     roles, the picker's Critic rule and the live dashboard agree with it;
 *   - with full attendance every student holds every ROLE once before repeating
 *     any, and all four roles are held every week;
 *   - a paired seat sees the hotspots of both its roles in an asymmetric arm, the
 *     team as a whole sees every hotspot, and a symmetric arm still shows the
 *     full set;
 *   - the copy and the print kit describe the pairs, and the Critic role is not
 *     described as unused in a team of three.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, appSource, hubSource } from './source.mjs';
import { printSet, catalogue, sheetOf } from './print-set.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const norm = (x) => JSON.parse(JSON.stringify(x));

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const SIZES = [2, 3, 4];
const ARMS = ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC', null];
const ASYM = (arm) => !!arm && arm.indexOf('_ASYM') !== -1;

/** One realm holding the given ar-app scripts. */
function realm(files, extra = {}) {
    const ctx = Object.assign({
        console: { log() {}, warn() {}, error() {} },
        document: { readyState: 'complete', addEventListener() {}, dispatchEvent() {} },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setTimeout, clearTimeout,
    }, extra);
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    for (const f of files) vm.runInContext(read('ar-app/' + f), ctx);
    return ctx;
}

/** A method of an object literal, by signature (strings and comments skipped). */
function method(src, sig) {
    const at = src.indexOf(sig);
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
    return src.slice(at, i + 1);
}

const R = realm(['js/team-size.js', 'js/team-composition.js', 'js/role-rotation.js']);
const TC = R.TeamComposition;
const RR = R.RoleRotation;

// ── every arm runs 2, 3 and 4 ───────────────────────────────────────────────

test('every arm allows teams of two, three and four', () => {
    const ctx = { Array, Object };
    vm.createContext(ctx);
    vm.runInContext('var TM = {' + method(read('ar-app/js/team-manager.js'), 'getAllowedSizes(condition) {') + '};', ctx);
    for (const arm of ARMS) {
        assert.deepEqual(norm(ctx.TM.getAllowedSizes(arm)), SIZES, String(arm));
    }
});

// ── one seat table, and everything agrees with it ───────────────────────────

test('at every size the seats hold all four roles, each exactly once', () => {
    for (const size of SIZES) {
        const seats = norm(TC.seatsFor(size));
        assert.equal(seats.length, size, size + ' seats for ' + size + ' students');
        assert.deepEqual(seats.flat().sort(), [...ROLES].sort(), size + ': four roles, no repeats');
    }
    assert.deepEqual(norm(TC.seatsFor(3)), [['navigator', 'narrator'], ['recorder'], ['critic']],
        'the owner\'s decision: a team of three pairs Navigator+Narrator');
});

test('the combined roles, the rotation, the Critic rule and the dashboard agree with the seats', () => {
    const dashCtx = { Number, Array };
    vm.createContext(dashCtx);
    vm.runInContext('var D = {' + method(read('ar-app/teacher-dashboard/dashboard.js'), '_seatRoles(role, teamSize) {') + '};', dashCtx);
    for (const size of SIZES) {
        const seats = norm(TC.seatsFor(size));
        assert.deepEqual(norm(RR.cycleGroups(size)), seats, size + ': RoleRotation.cycleGroups');
        for (const role of ROLES) {
            const seat = seats.find((s) => s.includes(role));
            assert.deepEqual(norm(TC.getCombinedRoles(role, size)), seat, size + ' ' + role + ': getCombinedRoles');
            assert.deepEqual(norm(dashCtx.D._seatRoles(role, size)), seat, size + ' ' + role + ': the dashboard');
        }
        // The picker offers a standalone Critic exactly when the Critic has a
        // seat of its own.
        const TSctx = realm(['js/team-size.js'], {
            localStorage: { getItem: (k) => (k === 'marsvet-team'
                ? JSON.stringify({ teamId: 'T1', maxSize: size, teamMembers: ROLES.slice(0, size) }) : null),
                setItem() {}, removeItem() {} },
        });
        const standalone = seats.some((s) => s.length === 1 && s[0] === 'critic');
        assert.equal(TSctx.TeamSize.usesStandaloneCritic(null, 'T1'), standalone, size + ': the Critic rule');
    }
});

// ── the rotation: every role once before any repeat ─────────────────────────

/** The picker's model (as role-rotation-balance.test.mjs): pairs taken whole, valve, claim check. */
function weekOfPicks({ size, roster, docs, week, order }) {
    const OPTIONS = ROLES;
    const usable = size >= 3 ? OPTIONS : OPTIONS.filter((r) => r !== 'critic');
    const claims = {};
    for (const me of order) {
        const taken = RR.slotClaims(claims, size, OPTIONS);
        const mine = RR.rolesToMarkOut(RR.buildRoleHistory(docs, me, week), size, OPTIONS);
        const open = usable.filter((r) => mine.indexOf(r) === -1 && !(taken[r] && taken[r] !== me));
        const marked = open.length ? mine : [];
        const enabled = usable.filter((r) => !(taken[r] && taken[r] !== me) && marked.indexOf(r) === -1);
        const markedOut = RR.markedOutByStudent(docs, roster, week, size, OPTIONS);
        const role = enabled.find((r) => norm(RR.checkClaim({ role: r, myId: me, claims, roster, markedOut,
            teamSize: size, roles: OPTIONS })).ok);
        assert.ok(role, `size ${size} week ${week}: ${me} had nothing to pick`);
        claims[role] = me;
    }
    docs.push({ week, teamSize: size, roles: claims });
    return claims;
}

for (const arm of ARMS) {
    test(`${arm || 'no arm'}: sizes 2-4 over weeks 1-6 hold all four roles every week, each student every role once`, () => {
        for (const size of SIZES) {
            const roster = ['A', 'B', 'C', 'D'].slice(0, size);
            const seats = norm(TC.seatsFor(size));
            const docs = [];
            for (let week = 1; week <= 6; week++) {
                // A different arrival order each week (a rotation of the roster).
                const order = roster.slice(week % size).concat(roster.slice(0, week % size));
                const claims = weekOfPicks({ size, roster, docs, week, order });
                const held = new Set();
                Object.keys(claims).forEach((r) => seats.find((s) => s.includes(r)).forEach((x) => held.add(x)));
                assert.deepEqual([...held].sort(), [...ROLES].sort(), `size ${size} week ${week}: all four roles held`);
                assert.equal(new Set(Object.values(claims)).size, size, 'every student seated');
            }
            // Over the first cycle (one week per seat) every student held every
            // role, and none twice.
            for (const id of roster) {
                const cycle = docs.slice(0, seats.length);
                const roles = [];
                cycle.forEach((d) => Object.keys(d.roles).filter((r) => d.roles[r] === id)
                    .forEach((r) => roles.push(...seats.find((s) => s.includes(r)))));
                assert.deepEqual(roles.slice().sort(), [...ROLES].sort(),
                    `size ${size}: ${id} held ${roles.join(', ')} in the first ${seats.length} weeks`);
            }
        }
    });
}

// ── what a seat sees ────────────────────────────────────────────────────────

function catalogueHotspots() {
    const ctx = realm(['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']);
    const out = [];
    for (const bucket of Object.values(ctx.SCENARIOS_DATA)) {
        for (const s of bucket.scenarios || []) {
            (s.locations || []).forEach((loc, i) => {
                const hs = (loc.content && loc.content.hotspots) || [];
                if (hs.length) out.push({ id: s.id + '#' + i, hs });
            });
        }
    }
    return out;
}

test('a paired seat sees the hotspots of both its roles; the team sees them all; symmetric arms see the full set', () => {
    const H = realm(['js/ar-hotspots.js']).ARHotspots;
    const OV = read('ar-app/js/ar-overlay.js');
    // The engine asks the one visibility predicate (ARHotspots.isVisibleTo).
    const ovCtx = { Array, global: { ARHotspots: H } };
    vm.createContext(ovCtx);
    vm.runInContext(OV.slice(OV.indexOf('    function visibleToRole('), OV.indexOf('    function buildFaults(')), ovCtx);
    let gated = 0;
    for (const { id, hs } of catalogueHotspots()) {
        for (const arm of ARMS.filter((a) => a && a.startsWith('AR_'))) {
            for (const size of SIZES) {
                const union = new Set();
                for (const seat of norm(TC.seatsFor(size))) {
                    const ids = norm(H.visibleSubset(hs, seat, arm).map((h) => h.id));
                    ids.forEach((x) => union.add(x));
                    const perRole = new Set();
                    seat.forEach((r) => H.visibleSubset(hs, r, arm).forEach((h) => perRole.add(h.id)));
                    assert.deepEqual(ids.slice().sort(), [...perRole].sort(), `${id} ${arm} ${size} ${seat}: the seat sees both roles'`);
                    // The overlay's ring filter agrees with the marker filter.
                    const rings = norm(hs.filter((h) => ovCtx.visibleToRole(h, seat[0], arm, seat)).map((h) => h.id));
                    assert.deepEqual(rings.slice().sort(), ids.slice().sort(), `${id} ${arm} ${size} ${seat}: rings = markers`);
                    if (!ASYM(arm)) assert.equal(ids.length, hs.length, `${id} ${arm}: the full set`);
                }
                assert.equal(union.size, hs.length, `${id} ${arm} ${size}: the team as a whole sees every hotspot`);
            }
            gated += hs.filter((h) => Array.isArray(h.roleVisibility) && h.roleVisibility.length).length;
        }
    }
    assert.ok(gated > 0, 'the premise: the catalogue has role-gated hotspots');
    // The scene viewer hands the seat's roles to all three consumers.
    const SV = read('ar-app/scene-viewer.html');
    assert.match(SV, /var seatRoles = seatRolesFor\(currentRole\);/);
    assert.match(SV, /visibleSubset\(hotspots, seatRoles, visibilityCondition\)/);
    assert.match(SV, /seatRoles: seatRoles \}/);
    assert.match(SV, /seatRoles: seatRolesFor\(currentRole\),/);
});

test('the role-exclusive briefing follows the seat: the pair-holder of a team of three holds both roles', () => {
    const APP = appSource();
    const ctx = realm(['js/team-composition.js'], {});
    ctx.TeamSize = { capacity: () => 3 };
    vm.runInContext('var app = {' + method(APP, '_getEffectiveRoles() {') + '};', ctx);
    for (const [role, want] of [['navigator', ['navigator', 'narrator']], ['narrator', ['navigator', 'narrator']],
        ['recorder', ['recorder']], ['critic', ['critic']]]) {
        Object.assign(ctx.app, { currentRole: role, teamId: 'T1' });
        assert.deepEqual(norm(ctx.app._getEffectiveRoles()), want, role);
    }
});

// ── the picker, the copy, the kit ───────────────────────────────────────────

test('a trio\'s picker offers four options; taking one half of the pair takes both', () => {
    const APP = appSource();
    const win = {};
    for (const f of ['js/team-size.js', 'js/role-rotation.js', 'js/research-config.js']) {
        const c = { window: win, localStorage: { getItem: () => null, setItem() {} }, console: { warn() {}, log() {} },
            JSON, Math, Object, Array, String, Date };
        c.globalThis = c;
        vm.createContext(c);
        vm.runInContext(read('ar-app/' + f), c);
    }
    const options = ROLES.map((v) => ({ value: v, disabled: false, textContent: v, _a: {},
        getAttribute(k) { return this._a[k] ?? null; }, setAttribute(k, x) { this._a[k] = x; } }));
    const sel = { options, value: '' };
    const ctx = { window: Object.assign(win, { i18nT: (k, d) => d || k, LoginI18n: null }),
        document: { getElementById: (id) => (id === 'role-select' ? sel : null) },
        Array, Object, String, Math, JSON, console: { warn() {}, log() {} } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = {\n' + ['_effectiveMarkedOutRoles() {', '_applyRoleAvailability() {',
        '_rolesThisTeamUses(allRoles) {', '_usesStandaloneCritic() {'].map((s) => method(APP, '\n    ' + s).trim()).join(',\n')
        + ',\n currentRole: "", updateStartButton() {}, _getTeamSize() { return 3; }, _teamSizeForGating() { return 3; },'
        + ' _rosterMembers() { return ["A", "B", "C"]; } };', ctx);
    Object.assign(ctx.app, { _myPastRoles: [], _roleClaims: {}, studentId: 'B' });
    ctx.app._applyRoleAvailability();
    assert.deepEqual(options.filter((o) => !o.disabled).map((o) => o.value), ROLES, 'week one: four options');
    assert.match(options[0].textContent, /— together with the Narrator role$/);
    assert.match(options[1].textContent, /— together with the Navigator role$/);
    assert.ok(!/together/.test(options[3].textContent), 'the Critic is a seat of its own');
    ctx.app._roleClaims = { navigator: 'A' };
    ctx.app._applyRoleAvailability();
    assert.deepEqual(options.filter((o) => !o.disabled).map((o) => o.value), ['recorder', 'critic'],
        'A on Navigator holds the Narrator too');
});

test('the copy names the pairs, in English and Greek, and no longer drops the Critic', () => {
    const I18N = read('ar-app/js/login-i18n.js');
    const entry = (k) => {
        const at = I18N.indexOf("'" + k + "'");
        assert.notEqual(at, -1, k);
        const m = I18N.slice(at, at + 600).match(/en: '((?:[^'\\]|\\.)*)',\s+el: '((?:[^'\\]|\\.)*)'/);
        assert.ok(m, k + ' has en and el');
        return { en: m[1], el: m[2] };
    };
    const three = entry('onboard.size.3.desc');
    assert.match(three.en, /Navigator \+ Narrator/);
    assert.match(three.en, /Critic/);
    assert.match(three.el, /Πλοηγός \+ Αφηγητής/);
    assert.match(three.el, /Κριτικός/);
    for (const k of ['onboard.role.criticWithRecorder', 'onboard.role.criticWithRecorderToast', 'onboard.role.pairWith']) entry(k);
    for (const gone of ['onboard.role.noCritic3', 'train.s5.noCritic']) {
        assert.equal(I18N.indexOf("'" + gone + "'"), -1, gone + ' is gone');
    }
    const TM = read('ar-app/js/team-manager.js');
    assert.ok(!/Critic role is not used/.test(TM), 'the size picker no longer says the Critic is not used');
    assert.ok(!/requires a team of 3-4/.test(read('ar-app/js/team-composition.js')));
    // The scenario card and the print kit print the platform's range.
    assert.match(appSource(), /_teamSizeRange\(\) \{[\s\S]{0,400}getAllowedSizes\(\)/);
});

test('the printed set tells the teacher who takes two roles', async () => {
    // On the teacher's sheet, for the cards and for the set that is the same for all.
    const scenario = catalogue().find((s) => s.id === 'tourism-01');
    for (const [mechanism, en, el] of [
        ['ASYMMETRIC', '3 students: one holds the Navigator and the Narrator, the other two hold one card each. Each week a different student holds two.', /3 μαθητές: ένας κρατά τον Πλοηγό και τον Αφηγητή/],
        ['SYMMETRIC', '3 students: one is the Navigator and the Narrator, the other two have one role each. Each week a different student has two.', /3 μαθητές: ένας είναι Πλοηγός και Αφηγητής/],
    ]) {
        assert.ok(sheetOf(await printSet(scenario, { mechanism }), 'teacher').text.includes(en), mechanism);
        assert.match(sheetOf(await printSet(scenario, { mechanism, lang: 'el' }), 'teacher').text, el, mechanism);
    }
});
