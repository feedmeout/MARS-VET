/**
 * The constrained role picker: balance by construction.
 *
 * The manuscript: "Every learner selects a weekly role from a constrained
 * picker so as to ensure that each one must occupy every role once before
 * repeating any, so that exposure is balanced by construction."
 *
 * rolesToMarkOut greyed out the roles ONE student had played, and nothing
 * looked at the rest of the team. First-come-first-served picking could take
 * the only role a teammate had not played yet; the picker's safety valve
 * (app.js _effectiveMarkedOutRoles, `return stillOpen.length ? marked : []`)
 * then let that teammate repeat a role, and nothing recorded it.
 * Measured below on the old rule: a team of four, all present, that picks
 * in an unlucky order meets a forced repeat inside the first cycle.
 *
 * RoleRotation.checkClaim adds the team-level half: a claim is refused when
 * it lowers the number of rostered, still-unclaimed teammates who can each be
 * given a slot they have not visited (a small bipartite matching). The tests
 * drive the real module through a model of the picker (the same slot-taken
 * greying, played marks and safety valve app.js applies) for team sizes 2-4
 * over weeks 1-6, with every arrival order, random preferences and random
 * missed weeks, and pin:
 *   - nobody is ever left without a pickable role;
 *   - with full attendance nobody repeats a role before finishing the cycle;
 *   - a repeat only ever happens when the student had no unvisited slot open
 *     (the forced case app.js logs as role_repeat_forced);
 *   - a 2-member team never puts both students on the same pair.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

function loadRR() {
    const ctx = { window: {}, console: { log() {}, warn() {} } };
    ctx.globalThis = ctx;
    vm.runInNewContext(read('ar-app/js/role-rotation.js'), ctx);
    return ctx.window.RoleRotation;
}
const RR = loadRR();
const norm = (x) => JSON.parse(JSON.stringify(x));

// The option list the picker offers (index.html #role-select).
const OPTIONS = ['navigator', 'narrator', 'recorder', 'critic'];
// Every option is pickable in a team of three or four; a team of two greys
// the Critic out (it goes with the Recorder, whose option carries the pair).
const usable = (size) => (size >= 3 ? OPTIONS : OPTIONS.filter((r) => r !== 'critic'));

// Seeded PRNG so a failure reproduces.
function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
const shuffle = (arr, rand) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};
const permutations = (arr) => (arr.length <= 1 ? [arr]
    : arr.flatMap((x, i) => permutations(arr.filter((_, j) => j !== i)).map((p) => [x, ...p])));

/**
 * One student opening the picker, modelled on app.js: slot-taken greying,
 * played marks, the never-locked-out valve, then the claim check. `useCheck`
 * false is the old first-come-first-served rule.
 */
function pick({ me, size, roster, claims, docs, week, prefs, useCheck = true }) {
    const taken = RR.slotClaims(claims, size, OPTIONS);
    const myMarks = RR.rolesToMarkOut(RR.buildRoleHistory(docs, me, week), size, OPTIONS);
    const pickable = usable(size);
    const stillOpen = pickable.filter((r) => myMarks.indexOf(r) === -1 && !(taken[r] && taken[r] !== me));
    const marked = stillOpen.length ? myMarks : [];
    const enabled = pickable.filter((r) => !(taken[r] && taken[r] !== me) && marked.indexOf(r) === -1);
    const markedOut = RR.markedOutByStudent(docs, roster, week, size, OPTIONS);
    for (const role of prefs.filter((r) => enabled.indexOf(r) !== -1)) {
        const res = useCheck
            ? norm(RR.checkClaim({ role, myId: me, claims, roster, markedOut, teamSize: size, roles: OPTIONS }))
            : { ok: true, repeat: myMarks.indexOf(role) !== -1 };
        if (res.ok) return { role, repeat: !!res.repeat, hadFresh: stillOpen.length > 0 };
    }
    return null;
}

/** Six weeks of picking. absent(week, id) → true skips the student that week. */
function simulate({ size, rand, absent = () => false, order = null, useCheck = true }) {
    const roster = ['A', 'B', 'C', 'D'].slice(0, size);
    const docs = [];
    const log = [];
    for (let week = 1; week <= 6; week++) {
        const claims = {};
        const arrivals = order ? order(week) : shuffle(roster, rand);
        for (const me of arrivals) {
            if (absent(week, me)) continue;
            const got = pick({ me, size, roster, claims, docs, week, prefs: shuffle(usable(size), rand), useCheck });
            log.push({ week, me, got });
            if (!got) continue;
            claims[got.role] = me;
        }
        // app.js stamps the size the seats were built for on the claims doc.
        docs.push({ week, teamSize: size, roles: claims });
    }
    return { log, docs };
}

// ── the property the manuscript states ──────────────────────────────────────

test('full attendance: nobody repeats a role before trying every one (sizes 2-4, every arrival order)', () => {
    let runs = 0;
    for (const size of [2, 3, 4]) {
        const roster = ['A', 'B', 'C', 'D'].slice(0, size);
        for (const first of permutations(roster)) {
            for (let seed = 1; seed <= 25; seed++) {
                const rand = rng(seed * 97 + size);
                const { log } = simulate({ size, rand, order: (w) => (w === 1 ? first : shuffle(roster, rand)) });
                runs++;
                for (const e of log) {
                    assert.ok(e.got, `size ${size} week ${e.week}: ${e.me} had nothing to pick`);
                    assert.equal(e.got.repeat, false,
                        `size ${size} week ${e.week}: ${e.me} repeated ${e.got.role} inside the cycle`);
                }
            }
        }
    }
    assert.equal(runs, (2 + 6 + 24) * 25);
});

test('the finding: the old first-come-first-served rule forces a repeat with everyone present', () => {
    // The same model with the claim check switched off. The search finds an
    // arrival order and a set of preferences in which a team of four, all
    // present, reaches a student whose only unplayed role was taken first.
    let found = null;
    for (let seed = 1; seed <= 400 && !found; seed++) {
        const rand = rng(seed);
        const { log } = simulate({ size: 4, rand, useCheck: false });
        const rep = log.find((e) => e.got && e.got.repeat && e.week <= 4);
        if (rep) found = rep;
    }
    assert.ok(found, 'expected the old rule to force a repeat inside the first cycle');
});

test('missed weeks: never locked out, and every repeat is a forced one', () => {
    let repeats = 0;
    for (const size of [2, 3, 4]) {
        for (let seed = 1; seed <= 400; seed++) {
            const rand = rng(seed * 31 + size);
            const missing = {};
            const absent = (week, id) => {
                const k = week + ':' + id;
                if (!(k in missing)) missing[k] = rand() < 0.25;
                return missing[k];
            };
            const { log } = simulate({ size, rand, absent });
            for (const e of log) {
                assert.ok(e.got, `size ${size} seed ${seed} week ${e.week}: ${e.me} had nothing to pick`);
                if (e.got.repeat) {
                    repeats++;
                    assert.equal(e.got.hadFresh, false,
                        `size ${size} seed ${seed} week ${e.week}: ${e.me} repeated with a new role open`);
                }
            }
        }
    }
    assert.ok(repeats > 0, 'the sweep must reach the forced case it claims to cover');
});

test('a 2-member team never puts both students on the same pair', () => {
    for (let seed = 1; seed <= 200; seed++) {
        const rand = rng(seed);
        const { docs } = simulate({ size: 2, rand });
        for (const d of docs) {
            const pairOf = (r) => (r === 'navigator' || r === 'narrator' ? 1 : 2);
            const pairs = Object.keys(d.roles).map(pairOf);
            assert.equal(new Set(pairs).size, pairs.length, 'week ' + d.week + ' ' + JSON.stringify(d.roles));
        }
    }
});

// ── checkClaim, case by case ────────────────────────────────────────────────

test('checkClaim refuses the claim that takes a teammate\'s only new role', () => {
    // Team of three (seats: Navigator+Narrator, Recorder, Critic) in week 3.
    // A has held the pair and the Recorder, so the Critic is A's only new
    // seat; B the Critic and the Recorder, so the pair; C the pair and the
    // Critic, so the Recorder.
    const docs = [
        { week: 1, teamSize: 3, roles: { navigator: 'C', recorder: 'A', critic: 'B' } },
        { week: 2, teamSize: 3, roles: { navigator: 'A', recorder: 'B', critic: 'C' } },
    ];
    const roster = ['A', 'B', 'C'];
    const markedOut = RR.markedOutByStudent(docs, roster, 3, 3, OPTIONS);
    // B taking the Recorder (a repeat for B) strands C.
    const res = norm(RR.checkClaim({ role: 'recorder', myId: 'B', claims: {}, roster, markedOut, teamSize: 3, roles: OPTIONS }));
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'strands-teammate');
    const fine = norm(RR.checkClaim({ role: 'navigator', myId: 'B', claims: {}, roster, markedOut, teamSize: 3, roles: OPTIONS }));
    assert.equal(fine.ok, true);
    assert.equal(fine.repeat, false);
});

test('checkClaim lets a forced repeat through and marks it as one', () => {
    // Team of three; C missed week 1, which leaves A and B both needing the
    // Recorder seat only.
    const docs = [
        { week: 1, teamSize: 3, roles: { navigator: 'A', critic: 'B' } },              // C absent
        { week: 2, teamSize: 3, roles: { critic: 'A', navigator: 'B', recorder: 'C' } },
    ];
    const roster = ['A', 'B', 'C'];
    const markedOut = RR.markedOutByStudent(docs, roster, 3, 3, OPTIONS);
    const a = norm(RR.checkClaim({ role: 'recorder', myId: 'A', claims: {}, roster, markedOut, teamSize: 3, roles: OPTIONS }));
    assert.equal(a.ok, true, 'A takes the new role first');
    const b = norm(RR.checkClaim({ role: 'navigator', myId: 'B', claims: { recorder: 'A' }, roster, markedOut, teamSize: 3, roles: OPTIONS }));
    assert.equal(b.ok, true, 'B has no new role left, so a repeat is allowed');
    assert.equal(b.repeat, true, 'and it is reported as a repeat');
});

test('checkClaim: the paired role of a 2-member team is taken with its pair', () => {
    const res = norm(RR.checkClaim({ role: 'narrator', myId: 'B', claims: { navigator: 'A' },
        roster: ['A', 'B'], markedOut: {}, teamSize: 2, roles: OPTIONS }));
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'slot-taken');
    assert.deepEqual(norm(RR.slotClaims({ navigator: 'A' }, 2, OPTIONS)),
        { navigator: 'A', narrator: 'A' });
    assert.deepEqual(norm(RR.slotClaims({ navigator: 'A' }, 4, OPTIONS)), { navigator: 'A' },
        'teams of four keep one role per slot');
});

test('checkClaim stays out of the way without a roster, history or slot', () => {
    const solo = norm(RR.checkClaim({ role: 'recorder', myId: 'A', claims: {}, roster: [], markedOut: {}, teamSize: 4 }));
    assert.equal(solo.ok, true);
    const critic3 = norm(RR.checkClaim({ role: 'critic', myId: 'A', claims: {}, roster: ['A', 'B', 'C'], markedOut: {}, teamSize: 3, roles: OPTIONS }));
    assert.equal(critic3.ok, true, 'the unused Critic is the picker\'s other guards\' business');
    assert.equal(RR.freshSeatCount(['A', 'B'], [0, 1], () => true), 2);
    assert.equal(RR.freshSeatCount(['A', 'B'], [0], () => true), 1);
});

// ── app.js wiring ───────────────────────────────────────────────────────────

const APP = appSource();
// A method body, skipping braces inside strings and comments.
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

/**
 * The real _claimRole + _rotationSeatCheck + _logForcedRepeat and the
 * picker's own helpers, over the real RoleRotation / TeamSize /
 * ResearchConfig, with a one-document fake of the claims transaction.
 */
function claimHarness({ me, members, docs, week, claims }) {
    const win = {};
    for (const f of ['ar-app/js/team-size.js', 'ar-app/js/role-rotation.js', 'ar-app/js/research-config.js']) {
        const c = {
            window: win, localStorage: { getItem: () => null, setItem() {} },
            console: { warn() {}, log() {} }, JSON, Math, Object, Array, String, Date,
        };
        c.globalThis = c;
        vm.createContext(c);
        vm.runInContext(read(f), c);
    }
    const sel = { value: '', options: OPTIONS.map((value) => ({ value })) };
    const events = [];
    const doc = { roles: Object.assign({}, claims) };
    const ctx = {
        window: Object.assign(win, {
            i18nT: (k) => k,
            LA: { logEvent: (t, data) => events.push({ t, data }) },
        }),
        document: { getElementById: (id) => (id === 'role-select' ? sel : null) },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 'ts' } } },
        Array, Object, String, Math, JSON, Error, Promise, console: { warn() {}, log() {} },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var app = {\n'
        + method(APP, 'async _claimRole(role) {') + ',\n'
        + method(APP, '_rotationSeatCheck(role, claims) {') + ',\n'
        + method(APP, '_logForcedRepeat(role, seat) {') + ',\n'
        + method(APP, '_effectiveMarkedOutRoles() {') + ',\n'
        + method(APP, '_rolesThisTeamUses(allRoles) {') + ',\n'
        + method(APP, '_usesStandaloneCritic() {') + ',\n'
        + '  updateStartButton() {}, _syncMemberRole() {},\n'
        + '  getCurrentWeek() { return this._week; },\n'
        + '  _getTeamSize() { return this._members.length; },\n'
        + '  _teamSizeForGating() { return this._members.length; },\n'
        + '  _rosterMembers() { return this._members.map((id) => ({ id: id, role: null })); },\n'
        + '  _roleToast(m) { this._toasts.push(m); }\n'
        + '};', ctx);
    const fakeDb = {
        runTransaction: async (fn) => fn({
            get: async () => ({ exists: true, data: () => ({ roles: Object.assign({}, doc.roles) }) }),
            update: (ref, payload) => { doc.roles = payload.roles; doc.teamSize = payload.teamSize; },
            set: (ref, payload) => { doc.roles = payload.roles; doc.teamSize = payload.teamSize; },
        }),
    };
    const toasts = [];
    Object.assign(ctx.app, {
        studentId: me, teamId: 'T1', _members: members, _week: week, _toasts: toasts,
        _roleCoordRef: {}, _roleCoordWeek: week, _roleClaims: Object.assign({}, claims),
        _roleHistoryDocs: docs, _roleHistoryWeek: week,
        _myPastRoles: win.RoleRotation.buildRoleHistory(docs, me, week),
        _getDb: () => fakeDb,
    });
    return { app: ctx.app, toasts, events, doc };
}

test('app.js, run for real: a stranding claim is refused with the explanation and not written', async () => {
    // Team of four in week 3. A holds the Critic. B has played narrator and
    // navigator, so recorder is the only role B has not had that is still
    // open; C has played recorder and narrator, so navigator. D missed both
    // weeks: every role is new for D, and D taking recorder strands B.
    const h = claimHarness({ me: 'D', members: ['A', 'B', 'C', 'D'], week: 3, claims: { critic: 'A' }, docs: [
        { week: 1, roles: { navigator: 'A', narrator: 'B', recorder: 'C' } },
        { week: 2, roles: { navigator: 'B', narrator: 'C', recorder: 'A' } },
    ] });
    assert.equal(await h.app._claimRole('recorder'), false, 'the claim that strands B is refused');
    assert.deepEqual(h.toasts, ['onboard.role.reservedToast'], 'with the explanation');
    assert.equal(h.doc.roles.recorder, undefined, 'and nothing was written');
    assert.equal(h.app.currentRole, '', 'the picker reverts');
    assert.equal(await h.app._claimRole('narrator'), true, 'a role nobody else needs is fine');
    assert.equal(h.doc.roles.narrator, 'D');
    assert.equal(h.events.length, 0, 'no repeat, nothing logged');
});

test('app.js, run for real: a forced repeat is claimed and logged as role_repeat_forced', async () => {
    // Team of three; C missed week 1, so after week 2 A and B have both held
    // the Navigator+Narrator pair and the Critic, and only the Recorder seat
    // is new to either. A took it first.
    const h = claimHarness({ me: 'B', members: ['A', 'B', 'C'], week: 3, claims: { recorder: 'A' }, docs: [
        { week: 1, teamSize: 3, roles: { navigator: 'A', critic: 'B' } },
        { week: 2, teamSize: 3, roles: { critic: 'A', navigator: 'B', recorder: 'C' } },
    ] });
    assert.deepEqual(norm(h.app._effectiveMarkedOutRoles()), [], 'precondition: the safety valve fired');
    assert.equal(await h.app._claimRole('navigator'), true);
    assert.equal(h.events.length, 1);
    assert.equal(h.events[0].t, 'role_repeat_forced');
    assert.equal(h.events[0].data.role, 'navigator');
    assert.equal(h.events[0].data.week, 3);
    assert.deepEqual(norm(h.events[0].data.playedRoles).sort(), ['critic', 'narrator', 'navigator'],
        'the paired seat counts as both of its roles');
    assert.equal(h.doc.teamSize, 3, 'the claim records the size its seats were built for');
    // The Start button re-claims the same role: not checked or logged again.
    assert.equal(await h.app._claimRole('navigator'), true);
    assert.equal(h.events.length, 1, 'a standing claim is not re-litigated or re-logged');
});

test('app.js, run for real: a 2-member team cannot take the other half of a held pair', async () => {
    const h = claimHarness({ me: 'B', members: ['A', 'B'], docs: [], week: 1, claims: { navigator: 'A' } });
    assert.equal(await h.app._claimRole('narrator'), false);
    assert.deepEqual(h.toasts, ['onboard.role.takenToast']);
    assert.equal(await h.app._claimRole('recorder'), true);
});

test('app.js: _claimRole asks the matching check inside the claim transaction', () => {
    const fn = method(APP, 'async _claimRole(role) {');
    assert.match(fn, /this\._rotationSeatCheck\(role, roles\)/, 'checked against the fresh claims');
    assert.match(fn, /throw new Error\('role-reserved'\)/);
    assert.match(fn, /onboard\.role\.reservedToast/, 'a refused claim explains itself');
    assert.match(fn, /this\._logForcedRepeat\(role, seat\)/, 'a forced repeat is logged');
});

test('app.js: the history docs the query loads are kept for the teammates\' check', () => {
    const fn = method(APP, 'async _initRoleCoordination() {');
    assert.match(fn, /this\._roleHistoryDocs = docs;/);
    const check = method(APP, '_rotationSeatCheck(role, claims) {');
    assert.match(check, /RR\.markedOutByStudent\(this\._roleHistoryDocs/);
    assert.match(check, /RR\.checkClaim\(/);
    const log = method(APP, '_logForcedRepeat(role, seat) {');
    assert.match(log, /logEvent\('role_repeat_forced'/);
});

test('the refusal copy is bilingual', () => {
    const I18N = read('ar-app/js/login-i18n.js');
    const line = I18N.split('\n').find((l) => l.includes("'onboard.role.reservedToast'"));
    assert.ok(line, 'key present');
    const block = I18N.slice(I18N.indexOf("'onboard.role.reservedToast'"), I18N.indexOf("'onboard.role.reservedToast'") + 400);
    assert.match(block, /en: '[^']+'/);
    assert.match(block, /el: '[^']+'/);
});
