/**
 * RoleRotation helper tests (ar-app/js/role-rotation.js).
 *
 * The 6-week rotation rule: teams are fixed, roles rotate weekly, and every
 * student must visit every role slot at least once before repeating one.
 * The tests pin the pure logic the role picker builds on:
 *   - buildRoleHistory: which roles a student held in EARLIER weeks
 *   - cycleGroups / cycleComplete: role slots per team size (merged roles
 *     in 3- and 2-member teams per TeamComposition's contingency framework)
 *   - rolesToMarkOut: which options get greyed out, the cycle reset at a
 *     full cycle, and the never-all-disabled safety valve
 *   - roleState: combined taken / played / free picker state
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
const SRC = resolve(here, '..', '..', 'ar-app', 'js', 'role-rotation.js');

function loadRoleRotation() {
    const code = readFileSync(SRC, 'utf8');
    const ctx = {
        window: {},
        console: { log() {}, info() {}, warn() {}, error() {} },
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(code, ctx);
    return ctx.window.RoleRotation;
}

const RR = loadRoleRotation();

// The module is evaluated in a separate vm realm, so its arrays carry a
// different Array prototype — normalise before strict deepEqual comparisons.
const norm = (x) => JSON.parse(JSON.stringify(x));
const deq = (actual, expected, msg) => assert.deepEqual(norm(actual), expected, msg);
const sorted = (arr) => [...arr].sort();

// ── buildRoleHistory ────────────────────────────────────────────────────────

test('buildRoleHistory: collects only MY roles from EARLIER weeks, deduped', () => {
    const docs = [
        { week: 1, roles: { navigator: 'S001', narrator: 'S002' } },
        { week: 2, roles: { recorder: 'S001', navigator: 'S002' } },
        { week: 2, roles: { navigator: 'S001' } },          // duplicate role for S001
        { week: 3, roles: { critic: 'S001' } },              // current week — NOT history
        { week: 4, roles: { narrator: 'S001' } },            // future week — NOT history
    ];
    deq(sorted(RR.buildRoleHistory(docs, 'S001', 3)), ['navigator', 'recorder']);
});

test('buildRoleHistory: tolerates malformed docs, missing roles maps and no student id', () => {
    const docs = [
        null,
        { week: 'not-a-week', roles: { navigator: 'S001' } },
        { week: 1 },                                          // no roles map
        { week: 1, roles: null },
        { week: 2, roles: { narrator: 'S001' } },
    ];
    deq(RR.buildRoleHistory(docs, 'S001', 3), ['narrator']);
    deq(RR.buildRoleHistory(docs, null, 3), []);
    deq(RR.buildRoleHistory(null, 'S001', 3), []);
});

// ── cycleGroups ─────────────────────────────────────────────────────────────

test('cycleGroups: full team of 4 → four singleton slots', () => {
    deq(RR.cycleGroups(4), [['navigator'], ['narrator'], ['recorder'], ['critic']]);
});

// Updated when four roles came to every team: a team of three used to run
// with three singleton slots and no Critic. It now seats one student on the
// Navigator+Narrator pair (one slot holding both roles) and keeps the Critic.
test('cycleGroups: 3 members → the navigator+narrator pair, recorder, critic', () => {
    deq(RR.cycleGroups(3), [['navigator', 'narrator'], ['recorder'], ['critic']]);
});

test('cycleGroups: 2 members → navigator+narrator and recorder+critic pairs', () => {
    deq(RR.cycleGroups(2), [['navigator', 'narrator'], ['recorder', 'critic']]);
});

test('cycleGroups: unknown / missing team size behaves like a full team', () => {
    deq(RR.cycleGroups(undefined), [['navigator'], ['narrator'], ['recorder'], ['critic']]);
    deq(RR.cycleGroups(0), [['navigator'], ['narrator'], ['recorder'], ['critic']]);
});

// ── cycleComplete + rolesToMarkOut ─────────────────────────────────────────

test('full team: roles already played are marked out until the cycle completes', () => {
    deq(sorted(RR.rolesToMarkOut(['navigator', 'recorder'], 4)),
        ['navigator', 'recorder']);
});

test('full team: all four roles played → cycle resets, nothing marked out', () => {
    const history = ['navigator', 'narrator', 'recorder', 'critic'];
    assert.equal(RR.cycleComplete(history, RR.cycleGroups(4)), true);
    deq(RR.rolesToMarkOut(history, 4), []);
});

test('empty history marks nothing out', () => {
    deq(RR.rolesToMarkOut([], 4), []);
    deq(RR.rolesToMarkOut(null, 4), []);
});

test('3-member team: one pick from the pair + recorder + critic is a FULL cycle', () => {
    // Three weeks, three seats, every role held once (the pair holds two).
    const history = ['narrator', 'recorder', 'critic'];
    assert.equal(RR.cycleComplete(history, RR.cycleGroups(3)), true);
    deq(RR.rolesToMarkOut(history, 3), []);
    assert.equal(RR.cycleComplete(['navigator', 'narrator', 'recorder'], RR.cycleGroups(3)), false,
        'the Critic seat is part of the cycle now');
});

test('3-member team: playing navigator covers the pair; recorder and critic are their own', () => {
    deq(sorted(RR.rolesToMarkOut(['navigator'], 3)), ['narrator', 'navigator']);
    deq(sorted(RR.rolesToMarkOut(['recorder'], 3)), ['recorder']);
    deq(sorted(RR.rolesToMarkOut(['critic'], 3)), ['critic']);
});

test('history credits both roles of a paired seat when the claim recorded its team size', () => {
    // A team of three: the Navigator claim held Navigator+Narrator. With the
    // size on the claims doc the history says so, and stays true if the
    // team later grows to four.
    const docs = [{ week: 1, teamSize: 3, roles: { navigator: 'S1', recorder: 'S2', critic: 'S3' } }];
    deq(sorted(RR.buildRoleHistory(docs, 'S1', 2)), ['narrator', 'navigator']);
    deq(sorted(RR.buildRoleHistory(docs, 'S2', 2)), ['recorder']);
    deq(sorted(RR.rolesToMarkOut(RR.buildRoleHistory(docs, 'S1', 2), 4)), ['narrator', 'navigator']);
    // A team of two: each claim holds a pair.
    const dyad = [{ week: 1, teamSize: 2, roles: { recorder: 'S1', narrator: 'S2' } }];
    deq(sorted(RR.buildRoleHistory(dyad, 'S1', 2)), ['critic', 'recorder']);
    // A doc written before the field: the picked role only, as before.
    const legacy = [{ week: 1, roles: { navigator: 'S1' } }];
    deq(RR.buildRoleHistory(legacy, 'S1', 2), ['navigator']);
});

test('2-member team: playing navigator covers the navigator+narrator slot', () => {
    deq(sorted(RR.rolesToMarkOut(['navigator'], 2)), ['narrator', 'navigator']);
});

test('2-member team: one role from EACH pair is a full cycle', () => {
    const history = ['narrator', 'critic'];
    assert.equal(RR.cycleComplete(history, RR.cycleGroups(2)), true);
    deq(RR.rolesToMarkOut(history, 2), []);
});

test('mid-study team-size change never boxes the student in (cycle re-evaluated)', () => {
    // Weeks 1-3 as a 4-team: navigator, narrator, recorder. The team shrinks
    // to 3. (Updated: a team of three keeps the Critic seat now, so the
    // student — who has not played the Critic — is steered to it, and the
    // picker is never empty.)
    const history = ['navigator', 'narrator', 'recorder'];
    deq(sorted(RR.rolesToMarkOut(history, 3)), ['narrator', 'navigator', 'recorder']);
    // Played the Critic too: the cycle completes and every role reopens.
    deq(RR.rolesToMarkOut(history.concat('critic'), 3), []);
});

test('safety valve: history marks never disable every selectable role', () => {
    // Roles not in the picker are ignored…
    deq(RR.rolesToMarkOut(['captain', 'scribe'], 4), []);
    // …and even a history covering every selectable role yields [] (reset),
    // never a fully-disabled picker.
    for (const size of [2, 3, 4]) {
        deq(RR.rolesToMarkOut(RR.ALL_ROLES, size), [],
            `team size ${size} must not box the student in`);
    }
});

// ── roleState ───────────────────────────────────────────────────────────────

test('roleState: teammate claim → taken, own claim → free, history → played', () => {
    const opts = {
        claims: { navigator: 'S002', recorder: 'S001' },
        myId: 'S001',
        markedOut: ['narrator'],
    };
    assert.equal(RR.roleState('navigator', opts), 'taken');
    assert.equal(RR.roleState('recorder', opts), 'free');    // the caller's own claim
    assert.equal(RR.roleState('narrator', opts), 'played');
    assert.equal(RR.roleState('critic', opts), 'free');
});

test('roleState: a teammate claim outranks the played mark (clearer message)', () => {
    const opts = { claims: { navigator: 'S002' }, myId: 'S001', markedOut: ['navigator'] };
    assert.equal(RR.roleState('navigator', opts), 'taken');
});
