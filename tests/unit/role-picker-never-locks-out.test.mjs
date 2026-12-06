/**
 * A student in a team of three could be left with every role greyed out
 * and Start permanently off.
 *
 * _effectiveMarkedOutRoles ends with a last-resort valve: if the student's
 * rotation history combined with teammates' claims leaves nothing pickable,
 * drop the history marks so they can repeat a role rather than be locked out.
 * It computed "still open" over `allRoles`, which is read straight off the
 * DOM — and the Critic <option> is only ever DISABLED, never removed, so the
 * list always contained 'critic'. In a team that does not use a standalone
 * Critic, _applyRoleAvailability greys that same option out a few lines later.
 * The valve asked "is anything still open?", was told "yes, the Critic", kept
 * the marks, and the picker then disabled the Critic anyway.
 *
 * WORSE THAN AN EDGE CASE: cycleGroups drops 'critic' for sub-4 teams so it is
 * never marked out, and _claimRole's noCriticClaim guard means no teammate can
 * ever claim it. So in a team of three or two, 'critic' was UNCONDITIONALLY in
 * stillOpen, `stillOpen.length` was never 0, and the last-resort reset was
 * dead code for exactly the teams that needed it.
 *
 * MEASURED on the real functions, over the real RoleRotation, TeamSize and the
 * real <select> markup from index.html:
 *
 *   trio, week 2, A and B swap, C picks last   4 options, 0 enabled
 *   dyad, both played navigator/narrator       4 options, 0 enabled
 *   four-member team, same claim/history       4 options, 1 enabled  (fine)
 *
 * A locked-out student cannot enter the lesson that week, their team is a role
 * short — often the Recorder, which the submit gate depends on — and nothing
 * signals it: the rejection toasts only fire on a rejected pick and there is
 * no pick to reject, the hint still says "pick a role you have not tried", and
 * the hub tells the teacher roles "rotate automatically ... there is nothing to
 * reassign by hand". The only teacher action that frees a claim is removing the
 * student from the team.
 *
 * After: 1 enabled for the trio (the repeated role — the designed last
 * resort), 2 for the dyad, four-member and week-1 behaviour unchanged.
 *
 * BEHAVIOURAL: the real methods are lifted and run.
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
const INDEX = read('ar-app/index.html');

function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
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

// The real role <option> values, off index.html — the same list the picker
// reads at runtime, which is where 'critic' came from.
const selBlock = INDEX.slice(INDEX.indexOf('id="role-select"'),
                             INDEX.indexOf('</select>', INDEX.indexOf('id="role-select"')));
const OPTION_VALUES = [...selBlock.matchAll(/<option value="([^"]*)"/g)]
    .map((m) => m[1]).filter(Boolean);

test('the premise — the markup really offers a Critic option to everyone', () => {
    assert.deepEqual(OPTION_VALUES, ['navigator', 'narrator', 'recorder', 'critic'],
        'if the option list changes, re-read this whole file');
});

/** The real picker over the real modules. */
function picker({ myPast, claims, myId, members }) {
    const win = {};
    for (const f of ['ar-app/js/team-size.js', 'ar-app/js/role-rotation.js',
                     'ar-app/js/research-config.js']) {
        const c = {
            window: win, localStorage: { getItem: () => null, setItem() {} },
            console: { warn() {}, log() {} }, JSON, Math, Object, Array, String, Date,
        };
        c.globalThis = c;
        vm.createContext(c);
        vm.runInContext(read(f), c);
    }

    const options = OPTION_VALUES.map((v) => ({
        value: v, disabled: false, textContent: v, _attrs: {},
        getAttribute(k) { return this._attrs[k] ?? null; },
        setAttribute(k, val) { this._attrs[k] = val; },
    }));
    const sel = { options, value: '' };

    const ctx = {
        window: Object.assign(win, { i18nT: (k, d) => d || k, LoginI18n: null }),
        document: { getElementById: (id) => (id === 'role-select' ? sel : null) },
        Array, Object, String, Math, JSON, console: { warn() {}, log() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = {\n'
        + method(APP, '_effectiveMarkedOutRoles() {') + ',\n'
        + method(APP, '_applyRoleAvailability() {') + ',\n'
        + method(APP, '_rolesThisTeamUses(allRoles) {') + ',\n'
        + method(APP, '_usesStandaloneCritic() {') + ',\n'
        + '  currentRole: "", _roleClaimWeek: null,\n'
        + '  updateStartButton() {},\n'
        + '  _getTeamSize() { return this._size; },\n'
        + '  _teamSizeForGating() { return this._size; },\n'
        + '  _rosterMembers() { return this._members; }\n'
        + '};', ctx);
    Object.assign(ctx.app, {
        _myPastRoles: myPast, _roleClaims: claims, studentId: myId,
        _members: members, _size: members.length,
    });
    ctx.app._applyRoleAvailability();
    return {
        enabled: options.filter((o) => !o.disabled).map((o) => o.value),
        marked: [...ctx.app._effectiveMarkedOutRoles()],
        usesCritic: win.TeamSize.usesStandaloneCritic(members, 'T001'),
    };
}

// ── the two locked-out shapes ────────────────────────────────────────────────

test('a trio whose teammates took the other two seats still leaves the third a pick', () => {
    // Rewritten when four roles came to every team. The case pinned a trio
    // that ran without a Critic; a team of three now seats one student on
    // Navigator+Narrator and keeps the Critic. The lock-out shape is the
    // same: C played the Recorder seat, and the two teammates hold the pair
    // and the Critic. C opens the picker last and must still get a seat.
    const r = picker({ myPast: ['recorder'], claims: { navigator: 'B', critic: 'A' },
                       myId: 'C', members: ['A', 'B', 'C'] });
    assert.equal(r.usesCritic, true, 'precondition: a trio seats the Critic on its own');
    assert.ok(r.enabled.length >= 1, 'every option was disabled and Start stayed off');
    assert.deepEqual(r.enabled, ['recorder'], 'the repeated seat is the designed last resort');
    assert.deepEqual(r.marked, [],
        'the valve must fire and drop the history marks — that is what it is for');
});

test('and a dyad whose members both played navigator/narrator', () => {
    // cycleGroups(2) pairs [navigator,narrator] and [recorder,critic], so one
    // week of play marks both halves of a pair out.
    const r = picker({ myPast: ['navigator'], claims: { recorder: 'B' },
                       myId: 'A', members: ['A', 'B'] });
    assert.equal(r.usesCritic, false);
    assert.ok(r.enabled.length >= 1, 'the dyad student was locked out too');
});

// ── nothing else moved ───────────────────────────────────────────────────────

test('a team of four with the identical shape is unchanged', () => {
    const r = picker({ myPast: ['recorder'], claims: { navigator: 'B', narrator: 'A' },
                       myId: 'C', members: ['A', 'B', 'C', 'D'] });
    assert.equal(r.usesCritic, true);
    assert.deepEqual(r.enabled, ['critic'], 'the Critic is a real pick here, and the valve must NOT fire');
    assert.deepEqual(r.marked, ['recorder'], 'so the history mark stands');
});

test('week one is untouched — a trio is offered its three seats, four roles', () => {
    // Updated from "its three roles": four roles operate in every team, so a
    // trio's picker offers the Navigator+Narrator pair (either option takes
    // the pair), the Recorder and the Critic.
    const r = picker({ myPast: [], claims: {}, myId: 'A', members: ['A', 'B', 'C'] });
    assert.deepEqual(r.enabled, ['navigator', 'narrator', 'recorder', 'critic']);
});

test('the rotation still bites when there IS somewhere else to go', () => {
    // The valve must stay a last resort, not a way round the rotation.
    const r = picker({ myPast: ['navigator'], claims: {}, myId: 'A',
                       members: ['A', 'B', 'C'] });
    assert.ok(!r.enabled.includes('navigator'), 'a role already played stays greyed out');
    assert.ok(r.enabled.length >= 1);
});

// ── the invariant, swept ─────────────────────────────────────────────────────

test('no reachable state leaves a seated student with nothing to pick', () => {
    // The three examples above are the shapes that were reported. Below is the
    // rule they are instances of, over every combination of history and
    // teammate claims that a real team can be in.
    const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
    const subsets = (arr) => arr.reduce((acc, x) => acc.concat(acc.map((s) => [...s, x])), [[]]);
    let checked = 0;
    for (const size of [2, 3, 4]) {
        const members = ['A', 'B', 'C', 'D'].slice(0, size);
        const me = members[members.length - 1];
        const others = members.slice(0, -1);
        for (const past of subsets(ROLES)) {
            for (const claimed of subsets(ROLES)) {
                // Teammates cannot hold more seats than there are teammates,
                // and a role I hold myself is not a blocker.
                if (claimed.length > others.length) continue;
                const claims = {};
                claimed.forEach((r, i) => { claims[r] = others[i]; });
                const r = picker({ myPast: past, claims, myId: me, members });
                checked++;
                // A seat exists for me whenever my teammates have not taken
                // every role the team uses.
                const usable = r.usesCritic ? ROLES : ROLES.filter((x) => x !== 'critic');
                const takenByOthers = usable.filter((x) => claims[x]).length;
                if (takenByOthers >= usable.length) continue;   // genuinely no seat
                assert.ok(r.enabled.length >= 1,
                    `size ${size}, played ${JSON.stringify(past)}, `
                    + `claimed ${JSON.stringify(claimed)} → nothing pickable`);
            }
        }
    }
    // 3 sizes x 16 history subsets x 16 claim subsets, less the combinations
    // where teammates outnumber the team. If the count drops sharply the sweep has
    // stopped covering what it claims to.
    assert.equal(checked, 496, 'the sweep changed shape, ran ' + checked);
});

// ── one source for the Critic question ───────────────────────────────────────

test('the valve and the availability pass ask the same helper', () => {
    // They used to hold separate copies of "does the team use a Critic" and
    // answer it differently, which is the whole defect.
    assert.match(method(APP, '_effectiveMarkedOutRoles() {'),
        /this\._rolesThisTeamUses\(allRoles\)/);
    assert.match(method(APP, '_rolesThisTeamUses(allRoles) {'),
        /this\._usesStandaloneCritic\(\)/);
    assert.match(method(APP, '_applyRoleAvailability() {'),
        /const noCritic = !this\._usesStandaloneCritic\(\);/);
    // And the helper still degrades the way the old inline copy did.
    assert.match(method(APP, '_usesStandaloneCritic() {'),
        /window\.TeamSize\.usesStandaloneCritic\(this\._rosterMembers\(\), this\.teamId\)/);
    // (Updated: without TeamSize it reads capacity >= 3, since a team of
    // three seats the Critic on its own now; only a team of two does not.)
    assert.match(method(APP, '_usesStandaloneCritic() {'),
        /this\._getTeamSize\(\) >= 3/);
});
