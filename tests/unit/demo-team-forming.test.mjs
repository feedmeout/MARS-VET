/**
 * Sample students arrive placed, and a teacher can place ticked students in one go
 * (hub "Logged-in students": Move to, Form teams of N).
 *
 * The bulk actions run the REAL methods lifted from hub.html over fakes for what they
 * touch (TeamManager, Firestore, the dialogs), because what matters is what they
 * write and what they refuse to write:
 *   - they act on ticked students only, and never on a student already on a team in
 *     any of the teacher's classes;
 *   - they stop, writing nothing, when any pre-write read fails (the class's pin,
 *     every owned team, the class refresh, the team counter) or the pins have not
 *     hydrated;
 *   - new teams carry the class's pin as read from the cloud just before;
 *   - teams are made first, and nobody is rostered into a team that was not made or
 *     did not reach the cloud;
 *   - Form teams makes NEW teams only: an empty team's id may still carry another
 *     group's data (retired ids);
 *   - a team never goes above four;
 *   - the pre-write reads come from the server, never the offline cache;
 *   - one action at a time (a second press while one runs does nothing);
 *   - each student left as they were is named with the true reason;
 *   - the list's "other classes" placements follow this device's changes.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource, hubSource, fn as fnOf } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const TM = read('ar-app/js/team-manager.js');
const TMUI = read('ar-app/js/team-manager-ui.js');
const DEMO = read('ar-app/js/demo-mode.js');

/** A method of the hub's MCStudentRoster object literal, as source. */
function liftMethod(name) {
    const obj = HUB.indexOf('window.MCStudentRoster = {');
    assert.notEqual(obj, -1, 'MCStudentRoster must still be an object literal');
    const start = HUB.indexOf(`\n            ${name}(`, obj) !== -1
        ? HUB.indexOf(`\n            ${name}(`, obj)
        : HUB.indexOf(`\n            async ${name}(`, obj);
    assert.notEqual(start, -1, `${name} must still be a method of MCStudentRoster`);
    const open = HUB.indexOf('{', HUB.indexOf(')', start));
    let depth = 0, i = open, inStr = null, inLine = false;
    for (; i < HUB.length; i++) {
        const c = HUB[i], next = HUB[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${name} braces did not balance`);
    return HUB.slice(start + 1, i + 1).trim();
}

const METHODS = ['_studentByEmail', '_placementAnywhere', '_knownTeams', '_ownClassIds', '_classNameForId', '_statusFor', '_teams', '_preflight',
    '_teamCount', '_label', '_balancedSizes', '_setBusy', '_skipLines', '_finishBulk',
    '_takenElsewhere', 'assign', 'moveSelected', 'formTeams', 'takeOffTeam'].map(liftMethod);

/**
 * The roster in a realm: the class "Class A" (C01) with the teams given,
 * "Class B" (C02), the students given (with `claimed`), and fakes that record
 * every write. `opts` breaks a pre-write read or the team mint on purpose.
 */
function world({ teams = [], students = [], ticked = [], pin = null, opts = {} } = {}) {
    const log = { created: [], rostered: [], removed: [], alerts: [], confirms: [], synced: [], getOpts: [], ownedOpts: [], repainted: [], stripped: [] };
    const selection = { value: 'Class A' };
    let nextId = 100;
    const allTeams = teams.map((t) => Object.assign({ roster: [], members: [] }, t));
    const TeamManager = {
        _currentTeacherUid: () => 'u1',
        async _ownedTeamDocs(db, refine, getOptions) {
            log.ownedOpts.push(getOptions);
            if (opts.ownedFails) throw new Error('offline');
            return allTeams.map((t) => ({ id: t.id, data: () => t }));
        },
        async refreshClassTeamsFromCloud() {
            if (opts.elsewhere) opts.elsewhere(allTeams);   // what the teacher's other device changed
            return { ok: !opts.refreshFails, teams: [] };
        },
        async syncTeamCounterFromCloud() { return !opts.counterFails; },
        getAllTeams(classId) { return classId ? allTeams.filter((t) => t.classId === classId) : allTeams; },
        createMultipleTeams(n, o) {
            const made = [];
            const can = opts.mintOnly === undefined ? n : Math.min(n, opts.mintOnly);
            for (let i = 0; i < can; i++) {
                const t = { id: 'T' + (nextId++), code: 'C' + nextId, name: 'New ' + i, classId: o.classId, condition: o.condition, roster: [], members: [] };
                t.synced = this.syncToFirebase(t);
                allTeams.push(t);
                made.push(t);
                log.created.push(t);
            }
            return made;
        },
        async syncToFirebase(t) { log.synced.push(t.id); return !(opts.syncFailsFor && opts.syncFailsFor.includes(t.id)); },
        // `opts.refuse` is what the server answers for the seat ('full',
        // 'gone', 'lost'): the student stays where they were (TeamManager).
        addToRoster(code, e, fromCode) {
            const t = allTeams.find((x) => x.code === code);
            if (!t) return { success: false };
            if (opts.refuse) return { success: true, reason: opts.refuse === 'lost' ? undefined : opts.refuse, error: opts.error, synced: Promise.resolve(false) };
            t.roster.push(e);
            const from = allTeams.find((x) => x.code === fromCode);
            if (from) from.roster = from.roster.filter((x) => x !== e);
            log.rostered.push([code, e]);
            return { success: true, synced: Promise.resolve(true) };
        },
        async stripMemberFromTeamCloud(teamId, e, toId) {
            log.stripped.push([teamId, e]);
            if (toId && opts.refuse) return { success: false, reason: opts.refuse };
            if (opts.stripFails) return { success: false };
            const t = allTeams.find((x) => x.id === teamId);
            if (t) t.roster = t.roster.filter((x) => x !== e);
            return { success: true, changed: !!t };
        },
        removeMemberByEmail() {},
        removeFromRoster(code, e) {
            const t = allTeams.find((x) => x.code === code);
            if (t) t.roster = t.roster.filter((x) => x !== e);
            log.removed.push([code, e]);
            return { success: true, synced: Promise.resolve(true) };
        },
    };
    const db = {
        collection: (name) => ({
            doc: () => ({
                async get(getOptions) {
                    log.getOpts.push(getOptions);
                    if (opts.pinFails) throw new Error('offline');
                    assert.equal(name, 'teacherConditions');
                    return { exists: true, data: () => ({ assignments: pin ? { 'Class A': { condition: pin } } : {} }) };
                },
            }),
        }),
    };
    const TeamManagerUI = { _conditionForNewTeams: (classId, freshPin) => (freshPin === undefined ? 'CACHED' : freshPin) };
    const firebase = { apps: [1], firestore: () => db };
    // As in the hub, the globals are on `window` too.
    const window = { __mcConditionsHydrated: opts.notHydrated ? false : true, TeamManager, TeamManagerUI, firebase };
    const ctx = {
        window, TeamManager, console: { warn() {}, log() {} }, hubWithTimeout: (p) => p,
        TeamManagerUI,
        firebase,
        hubT: (k, fallback) => fallback,
        mvAlert: (m) => log.alerts.push(m),
        mvConfirm: async (m) => {
            log.confirms.push(m);
            if (opts.switchTo) selection.value = opts.switchTo;   // the teacher changes class meanwhile
            return opts.decline ? false : true;
        },
        getClasses: () => [{ name: 'Class A', specId: 'C01' }, { name: 'Class B', specId: 'C02' }],
        getConditionAssignments: () => ({}),
        document: { getElementById: (id) => ({ 'mcsr-form-size': { value: String(opts.size || 4) }, 'mcsr-move-target': { value: opts.moveTo || '' } }[id] || null) },
        Promise, Set, Map, Array, Object, String, Number, Math, JSON,
    };
    vm.createContext(ctx);
    vm.runInContext(['hubErrorText', 'hubSaveRefused'].map((name) => fnOf(HUB, name)).join('\n'), ctx);
    ctx.selection = selection;
    ctx.log = log;
    const roster = vm.runInContext(`({
        _containerId: 'mc-roster',
        _students: ${JSON.stringify(students)},
        _selected: new Set(${JSON.stringify(ticked)}),
        _allTeams: null,
        _busy: false,
        _note: '',
        _className() { return selection.value; },
        _resolveFilterId(n) { return n === 'Class A' ? 'C01' : 'C02'; },
        _repaintAll(c) { log.repainted.push(c); },
        ${METHODS.join(',\n')}
    })`, ctx);
    return { roster, log, allTeams, selection };
}

const S = (l, claimed = true) => ({ uid: 'u-' + l, name: 'Student ' + l.toUpperCase(), email: 's' + l + '@x.org', claimed });

test('the list beside a name fills a team up to four, like the bulk move', async () => {
    const full = { id: 'T1', code: 'FULL', name: 'Alpha', classId: 'C01', roster: ['sa@x.org', 'sb@x.org', 'sc@x.org'], members: [{ email: 'SD@x.org' }, { email: 'sa@x.org' }] };
    const free = { id: 'T2', code: 'FREE', name: 'Beta', classId: 'C01', roster: ['sg@x.org', 'sh@x.org', 'si@x.org'] };
    const { roster, log, allTeams } = world({ teams: [full, free], students: ['a', 'e', 'f'].map((l) => S(l)) });
    // It let a fifth student into a full team without a word, and the team had no seat for them.
    await roster.assign('se@x.org', 'FULL');
    assert.deepEqual(log.rostered, []);
    assert.deepEqual(log.alerts, ['Alpha would have 5 students; a team holds at most 4.']);
    assert.deepEqual(log.repainted, ['Class A'], 'the list shows the student’s real team again');

    await roster.assign('se@x.org', 'FREE');
    assert.deepEqual(log.rostered, [['FREE', 'se@x.org']]);
    // From one team to another, the full one still refuses and nothing is taken away first.
    await roster.assign('se@x.org', 'FULL');
    assert.deepEqual(log.removed, []);
    assert.ok(allTeams[1].roster.includes('se@x.org'));
    // A student already there is no change, whatever the count.
    log.alerts.length = 0;
    await roster.assign('sa@x.org', 'FULL');
    assert.deepEqual(log.alerts, []);
});

// Two devices with the hub open: the second one's list was read before the first
// placed anybody. Its row menu put a student into a second team, and a fifth into
// a full one, without a word. Found 25 Dec 2026; both cases fail without the change.
test('the list beside a name goes by the teams as they are now, not as this page read them', async () => {
    const teams = () => [{ id: 'T1', code: 'ONE', name: 'Alpha', classId: 'C01', roster: ['sa@x.org', 'sb@x.org', 'sc@x.org'] },
        { id: 'T2', code: 'TWO', name: 'Beta', classId: 'C01', roster: [] }];
    const put = (i, e) => (all) => { if (!all[i].roster.includes(e)) all[i].roster.push(e); };

    let w = world({ teams: teams(), students: [S('e')], opts: { elsewhere: put(0, 'se@x.org') } });
    await w.roster.assign('se@x.org', 'TWO');
    assert.deepEqual(w.allTeams.filter((t) => t.roster.includes('se@x.org')).map((t) => t.code), ['TWO'], 'one team, the one chosen last');

    w = world({ teams: teams(), students: [S('e')], opts: { elsewhere: put(0, 'sd@x.org') } });
    await w.roster.assign('se@x.org', 'ONE');
    assert.deepEqual(w.log.rostered, []);
    assert.deepEqual(w.log.alerts, ['Alpha would have 5 students; a team holds at most 4.']);
});

// A team deleted on the other device is still in this page's menu. Choosing it took
// the student off the team they had, seat and role, and then found no team to put
// them in. Found 25 Dec 2026; fails without the change.
test('a team deleted meanwhile costs a student neither their seat nor their place', async () => {
    const teams = () => [{ id: 'T1', code: 'ONE', name: 'Alpha', classId: 'C01', roster: ['sa@x.org', 'sb@x.org'], members: [{ email: 'sa@x.org' }] },
        { id: 'T2', code: 'TWO', name: 'Beta', classId: 'C01', roster: [] }];
    const deleted = (all) => { const i = all.findIndex((t) => t.code === 'TWO'); if (i !== -1) all.splice(i, 1); };
    for (const l of ['a', 'b']) {   // joined, and only placed
        const w = world({ teams: teams(), students: [S(l)], opts: { elsewhere: deleted } });
        await w.roster.assign('s' + l + '@x.org', 'TWO');
        assert.deepEqual([w.log.stripped, w.log.removed, w.log.confirms], [[], [], []], 'nothing asked, nothing taken away');
        assert.ok(w.allTeams[0].roster.includes('s' + l + '@x.org'));
        assert.deepEqual(w.log.alerts, ['The team no longer exists. Refresh the page and try again.']);
        assert.deepEqual(w.log.repainted, ['Class A'], 'the menu loses the team');
    }
});

// Two classes open in two tabs: the second tab still lists as waiting a student whom
// the first has just placed. On a team of each class, the phone opens neither
// (_pickRosterTeam). Found 25 Dec 2026; fails without the change.
test('the list beside a name never puts a student on teams of two classes', async () => {
    const teams = () => [{ id: 'T1', code: 'ONE', name: 'Alpha', classId: 'C01' }, { id: 'T2', code: 'TWO', name: 'Beta', classId: 'C02' }];
    const placed = (classId) => (all) => { all[1].classId = classId; all[1].roster = ['se@x.org']; };
    for (const [classId, says] of [['C02', /^In a team of another of your classes: Student E/], ['C09', /^On a team of a class not in your list .*Student E/]]) {
        const w = world({ teams: teams(), students: [S('e')], opts: { elsewhere: placed(classId) } });
        await w.roster.assign('se@x.org', 'ONE');
        assert.deepEqual(w.log.rostered, []);
        assert.equal(w.log.alerts.length, 1);
        assert.match(w.log.alerts[0], says);
        assert.deepEqual(w.log.repainted, ['Class A'], 'the list shows where the student is');
    }
    // Without an answer the list stands, and a free student is placed as before.
    for (const opts of [{ elsewhere: placed('C02'), ownedFails: true }, {}]) {
        const w = world({ teams: teams(), students: [S('e')], opts });
        await w.roster.assign('se@x.org', 'ONE');
        assert.deepEqual([w.log.rostered, w.log.alerts], [[['ONE', 'se@x.org']], []]);
    }
});

// On a slow line two choices wait for their answers together. Each had counted the
// team before the other wrote. Found 25 Dec 2026; both cases fail without the change.
test('two choices that wait together never overfill a team, and the last one for a student counts', async () => {
    const teams = () => [{ id: 'T1', code: 'ONE', name: 'Alpha', classId: 'C01', roster: ['sa@x.org', 'sb@x.org', 'sc@x.org'] },
        { id: 'T2', code: 'TWO', name: 'Beta', classId: 'C01' }];
    let w = world({ teams: teams(), students: [S('e'), S('f')] });
    await Promise.all([w.roster.assign('se@x.org', 'ONE'), w.roster.assign('sf@x.org', 'ONE')]);
    assert.equal(w.allTeams[0].roster.length, 4);
    assert.deepEqual(w.log.alerts, ['Alpha would have 5 students; a team holds at most 4.']);

    w = world({ teams: teams(), students: [S('e')] });
    await Promise.all([w.roster.assign('se@x.org', 'ONE'), w.roster.assign('se@x.org', 'TWO')]);
    assert.deepEqual(w.log.rostered, [['TWO', 'se@x.org']]);
    assert.deepEqual(w.log.alerts, []);
});

// The count above goes by the server's answer of a moment ago. Another device can
// take the last seat in that moment, and the seat is counted again in the write
// (team-seats-two-devices.test.mjs). What the teacher reads then:
test('a team that fills up between the count and the write: the teacher reads it, and nobody loses a place', async () => {
    const FULL = 'Alpha would have 5 students; a team holds at most 4.';
    const teams = () => [{ id: 'T1', code: 'ONE', name: 'Alpha', classId: 'C01', roster: ['sa@x.org', 'sb@x.org', 'sc@x.org'] },
        { id: 'T2', code: 'TWO', name: 'Beta', classId: 'C01', roster: ['se@x.org', 'sf@x.org'], members: [{ email: 'sf@x.org' }] }];
    const says = { full: FULL, gone: 'The team no longer exists. Refresh the page and try again.' };
    for (const [refuse, line] of Object.entries(says)) {
        for (const l of ['e', 'f']) {   // only placed, and joined
            const w = world({ teams: teams(), students: [S(l)], opts: { refuse } });
            await w.roster.assign('s' + l + '@x.org', 'ONE');
            assert.deepEqual(w.log.alerts, [line]);
            assert.deepEqual(w.log.removed, [], 'nothing is taken away first');
            assert.ok(w.allTeams[1].roster.includes('s' + l + '@x.org'));
            assert.equal(w.log.repainted.at(-1), 'Class A', 'the list shows where the student is');
        }
    }
    const lost = world({ teams: teams(), students: [S('e')], opts: { refuse: 'lost' } });
    await lost.roster.assign('se@x.org', 'ONE');
    assert.match(lost.log.alerts[0], /^Could not save that team assignment online/);

    // The bulk move names the students it did not place, with that reason.
    const bulk = world({ teams: teams(), students: [S('e')], ticked: ['se@x.org'], opts: { refuse: 'full', moveTo: 'ONE' } });
    await bulk.roster.moveSelected();
    assert.deepEqual(bulk.log.alerts, ['Alpha has just filled up from another device. Not placed there: Student E <se@x.org>']);
    assert.deepEqual(bulk.log.removed, []);
});

// Fails without the change: the teacher was sent to look at a connection that was fine.
test('students that the server refused are named with the reason', async () => {
    const opts = { refuse: 'lost', moveTo: 'ONE', error: Object.assign(new Error('Quota exceeded.'), { code: 'resource-exhausted' }) };
    const w = world({ teams: [{ id: 'T1', code: 'ONE', name: 'Alpha', classId: 'C01' }], students: [S('e')], ticked: ['se@x.org'], opts });
    await w.roster.assign('se@x.org', 'ONE');
    await w.roster.moveSelected();
    const limit = 'Not saved online for Student E <se@x.org>: the app has reached its limit for today. It works again at 10:00 in the morning, Greek time. Try again then.';
    assert.deepEqual(w.log.alerts, [limit, limit]);
});

// The menu waits a moment before it writes. A teacher who opened the next class in
// that moment got the first class's list under the second one's name.
test('a choice made just before another class is opened belongs to its own class', async () => {
    const w = world({ teams: [{ id: 'T1', code: 'ONE', name: 'Alpha', classId: 'C01' }], students: [S('a')] });
    w.selection.value = 'Class B';
    await w.roster.assign('sa@x.org', 'ONE', 'Class A');
    assert.deepEqual([w.log.rostered, w.log.alerts], [[['ONE', 'sa@x.org']], []]);
    assert.deepEqual(w.log.repainted, [], 'the open class keeps its own list');
});

test('team sizes: as few teams as fit, sizes within one, never one, never above four', () => {
    const { roster } = world();
    const cases = { '1@4': [], '2@4': [2], '5@4': [3, 2], '10@4': [4, 3, 3], '13@4': [4, 3, 3, 3],
        '9@4': [3, 3, 3], '7@3': [3, 2, 2], '3@2': [3], '5@2': [3, 2], '8@2': [2, 2, 2, 2], '4@9': [4] };
    for (const [k, want] of Object.entries(cases)) {
        const [n, s] = k.split('@').map(Number);
        assert.deepEqual([...roster._balancedSizes(n, s)], want, k);
    }
});

test('Form teams places the ticked free students, in new teams that carry the fresh pin; a placed student is left as is', async () => {
    const students = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((l) => S(l));
    const { roster, log } = world({
        students,
        pin: 'AR_SYMMETRIC',
        // g is already on a team of Class B; that team is not touched.
        teams: [{ id: 'T9', code: 'B1', name: 'B team', classId: 'C02', roster: ['sg@x.org'] }],
        ticked: students.map((s) => s.email),
    });
    await roster.formTeams();
    assert.equal(log.created.length, 2, 'six free students at four: two teams');
    assert.ok(log.created.every((t) => t.condition === 'AR_SYMMETRIC'), 'every new team carries the class pin read just before');
    assert.deepEqual(log.rostered.map(([, e]) => e).sort(), ['sa', 'sb', 'sc', 'sd', 'se', 'sf'].map((x) => x + '@x.org'));
    assert.ok(!log.rostered.some(([, e]) => e === 'sg@x.org'), 'the student placed in Class B was not moved');
    assert.match(log.confirms[0], /Place 6 students in 2 new teams \(3, 3\)\?/);
    assert.match(log.confirms[0], /Student A <sa@x\.org>/, 'the confirmation names every student, with the e-mail');
    assert.match(log.alerts.at(-1), /Placed 6 students in 2 new teams\./);
    assert.match(log.alerts.at(-1), /In a team of another of your classes: Student G <sg@x\.org>/);
    assert.doesNotMatch(log.alerts.at(-1), /joined/i, 'G never joined a team; the reason given is the true one');
});

test('Form teams makes new teams and never fills an existing empty one (its id may carry another group\'s data)', async () => {
    const students = ['a', 'b', 'c', 'd'].map((l) => S(l));
    const { roster, log } = world({
        students, ticked: students.map((s) => s.email),
        teams: [{ id: 'T1', code: 'E1', name: 'Empty', classId: 'C01' }],
    });
    await roster.formTeams();
    assert.equal(log.created.length, 1, 'one new team of four');
    assert.ok(!log.rostered.some(([c]) => c === 'E1'), 'the empty team is left alone');
    assert.deepEqual(log.rostered.map(([c]) => c), Array(4).fill(log.created[0].code));
    assert.match(log.confirms[0], /^Place 4 students in one new team\?/, 'one team: no "1 teams"');
    assert.match(log.alerts.at(-1), /^Placed 4 students in one new team\./);
});

test('nothing is written when a pre-write read fails, or the pins have not hydrated', async () => {
    for (const opts of [{ pinFails: true }, { ownedFails: true }, { refreshFails: true }, { counterFails: true }, { notHydrated: true }]) {
        const students = ['a', 'b', 'c'].map((l) => S(l));
        const { roster, log } = world({ students, ticked: students.map((s) => s.email), opts });
        await roster.formTeams();
        assert.equal(log.created.length, 0, JSON.stringify(opts) + ': no team made');
        assert.equal(log.rostered.length, 0, JSON.stringify(opts) + ': nobody rostered');
        assert.equal(log.alerts.length, 1, JSON.stringify(opts) + ': the teacher is told');
    }
});

test('a team that could not be made, or did not reach the cloud, gets nobody', async () => {
    const students = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((l) => S(l));
    // Two teams needed; the id pool yields one.
    let w = world({ students, ticked: students.map((s) => s.email), opts: { mintOnly: 1 } });
    await w.roster.formTeams();
    assert.equal(w.log.rostered.length, 4, 'only the team that exists is filled');
    assert.match(w.log.alerts.at(-1), /New teams: 1 of 2/);
    // Two teams made; the second's cloud write fails.
    w = world({ students, ticked: students.map((s) => s.email), opts: { syncFailsFor: ['T101'] } });
    await w.roster.formTeams();
    assert.equal(w.log.rostered.length, 4);
    assert.ok(!w.log.rostered.some(([code]) => code === 'C102'), 'nobody is rostered into the team that did not reach the cloud');
});

test('declining the confirmation writes nothing', async () => {
    const students = ['a', 'b', 'c'].map((l) => S(l));
    const { roster, log } = world({ students, ticked: students.map((s) => s.email), opts: { decline: true } });
    await roster.formTeams();
    assert.equal(log.created.length + log.rostered.length, 0);
});

test('the confirmation says how many of the ticked students no teacher has claimed yet', async () => {
    const students = [S('a'), S('b'), S('c', false)];
    const { roster, log } = world({ students, ticked: students.map((s) => s.email) });
    await roster.formTeams();
    assert.match(log.confirms[0], /Signed in but still outside your classes: 1/);
});

test('Move to never takes a team above four, and never moves a joined member or a student of another class', async () => {
    const team = { id: 'T1', code: 'A1', name: 'Alpha', classId: 'C01', roster: ['x1@x.org', 'x2@x.org', 'x3@x.org'] };
    let w = world({ students: [S('a'), S('b')], ticked: ['sa@x.org', 'sb@x.org'], teams: [team], opts: { moveTo: 'A1' } });
    await w.roster.moveSelected();
    assert.equal(w.log.rostered.length, 0, 'three plus two would be five');
    assert.match(w.log.alerts[0], /Alpha would have 5 students/);
    w = world({
        students: [S('a'), S('b'), S('c')], ticked: ['sa@x.org', 'sb@x.org', 'sc@x.org'], opts: { moveTo: 'A1' },
        teams: [{ id: 'T1', code: 'A1', name: 'Alpha', classId: 'C01' },
            { id: 'T2', code: 'A2', name: 'Beta', classId: 'C01', members: [{ email: 'sb@x.org' }] },
            { id: 'T3', code: 'B1', name: 'Gamma', classId: 'C02', roster: ['sc@x.org'] }],
    });
    await w.roster.moveSelected();
    assert.deepEqual(w.log.rostered, [['A1', 'sa@x.org']], 'only the free student moved');
    assert.match(w.log.alerts.at(-1), /Already joined a team \(change it from their own menu\): Student B <sb@x\.org>/);
    assert.match(w.log.alerts.at(-1), /In a team of another of your classes: Student C <sc@x\.org>/);
    assert.equal(w.roster._note, 'Moved 1 student to Alpha.', 'the move is confirmed under the buttons');
});

test('a move with nothing to report says so under the buttons, with no dialog', async () => {
    const w = world({
        students: [S('a'), S('b')], ticked: ['sa@x.org', 'sb@x.org'], opts: { moveTo: 'A1' },
        teams: [{ id: 'T1', code: 'A1', name: 'Alpha', classId: 'C01' }],
    });
    await w.roster.moveSelected();
    assert.equal(w.log.rostered.length, 2);
    assert.equal(w.log.alerts.length, 0);
    assert.equal(w.roster._note, 'Moved 2 students to Alpha.');
    assert.equal(w.roster._selected.size, 0, 'the ticks are cleared');
});

test('the pre-write reads come from the server, never from the offline cache', async () => {
    const students = ['a', 'b'].map((l) => S(l));
    const { roster, log } = world({ students, ticked: students.map((s) => s.email) });
    await roster.formTeams();
    assert.deepEqual({ ...log.getOpts[0] }, { source: 'server' }, 'the class pin');
    assert.deepEqual({ ...log.ownedOpts[0] }, { source: 'server' }, 'every owned team');
});

test('one action at a time: a second press while one runs does nothing', async () => {
    const students = ['a', 'b', 'c', 'd', 'e'].map((l) => S(l));
    const { roster, log } = world({ students, ticked: students.map((s) => s.email) });
    await Promise.all([roster.formTeams(), roster.formTeams(), roster.moveSelected()]);
    assert.equal(log.confirms.length, 1, 'one dialog, not two stacked');
    assert.equal(log.created.length, 2, 'five students: two teams, made once');
    assert.equal(log.rostered.length, 5);
    assert.equal(roster._busy, false, 'free again afterwards');
});

test('students already on a team of this class are named as such, not as "joined" or "another class"', async () => {
    const students = ['a', 'b', 'c'].map((l) => S(l));
    const { roster, log } = world({
        students, ticked: students.map((s) => s.email),
        teams: [{ id: 'T1', code: 'A1', name: 'Alpha', classId: 'C01', roster: ['sa@x.org', 'sb@x.org', 'sc@x.org'] }],
    });
    await roster.formTeams();
    assert.equal(log.created.length + log.rostered.length, 0);
    assert.match(log.alerts.at(-1), /Already in a team of the class \(Move to changes it\): Student A <sa@x\.org>, Student B/);
    assert.doesNotMatch(log.alerts.at(-1), /joined|another of your classes/);
});

test('after the writes, the class selected NOW is repainted (the teacher may have switched)', async () => {
    const students = ['a', 'b'].map((l) => S(l));
    const { roster, log } = world({ students, ticked: students.map((s) => s.email), opts: { switchTo: 'Class B' } });
    await roster.formTeams();
    assert.deepEqual(log.repainted, ['Class B']);
    assert.equal(roster._note, '', 'the note belonged to the class the teacher left');
});

test('the other classes\' placements follow this device\'s changes, not only the last cloud read', () => {
    const { roster, allTeams } = world({
        teams: [{ id: 'T2', code: 'H2', name: 'Team 2', classId: 'C02', roster: ['sd@x.org'] }],
    });
    // The cloud read (a snapshot) still has G in Team 2 of Class B ...
    roster._allTeams = [{ id: 'T2', code: 'H2', classId: 'C02', roster: ['sd@x.org', 'sg@x.org'], members: [] },
        { id: 'T7', code: 'H7', classId: 'C02', roster: ['sj@x.org'], members: [] }];
    // ... but this device moved G out (its own copy, above, wins) and holds a
    // new team the read never saw.
    allTeams.push({ id: 'T8', code: 'H8', classId: 'C02', roster: ['sh@x.org'], members: [] });
    assert.equal(roster._placementAnywhere('sg@x.org', null, 'C01'), null, 'G is free again');
    assert.equal(roster._placementAnywhere('sh@x.org', null, 'C01').id, 'T8', 'a team made here counts');
    assert.equal(roster._placementAnywhere('sj@x.org', null, 'C01').id, 'T7', 'a team only the read knows still counts');
});

test('new sign-ins: counted in the summary, their group open when nobody else waits or a search is typed, with a hint', () => {
    // The class's own count: "in teams" and "waiting".
    assert.match(HUB, /hubT\('hub\.roster\.summaryNew', 'Students: \{n\} · In teams: \{assigned\} · Waiting: \{toPlace\} · New sign-ins: \{fresh\}'\)/);
    assert.match(HUB, /const openNew = searching \|\| toPlace\.length === 0;/);
    assert.match(HUB, /data-group="unclaimed" \$\{openNew \? 'open' : ''\}/);
    assert.match(HUB, /hubT\('hub\.roster\.unclaimedHint'/);
    const filter = liftMethod('filter');
    assert.match(filter, /details\.mcsr-group'\)\.forEach\(g => \{\s*if \(g\.querySelector\('\.mcsr-row:not\(\.mcsr-off\)'\)\) g\.open = true;/,
        'a search opens every group it finds someone in (new sign-ins, other classes)');
    // A search hides rows by a class: resetting style.display to '' for a
    // match dropped the rows' inline display:flex and stacked them.
    assert.match(filter, /r\.classList\.toggle\('mcsr-off', !!needle && hay\.indexOf\(needle\) === -1\);/);
    assert.doesNotMatch(filter, /style\.display\s*=/);
    assert.match(HUB, /#mc-student-roster-container \.mcsr-row\.mcsr-off \{ display: none !important; \}/);
    const all = liftMethod('selectAllShown');
    assert.match(all, /hub\.roster\.searchFirst/, 'Select all says how when only new sign-ins wait');
});

test('a student on a team of a class not in the list is named as such, never by the research ID', async () => {
    // B4: deleting a class keeps its teams; their students sat under "In your
    // other classes" as "C09 · Team Athena", with no way to place them.
    const students = ['a', 'b', 'c'].map((l) => S(l));
    const { roster, log } = world({
        students, ticked: students.map((s) => s.email),
        teams: [{ id: 'T9', code: 'Z1', name: 'Team Athena', classId: 'C09', roster: ['sc@x.org'] }],
    });
    assert.equal(roster._classNameForId('C09'), null, 'not in the list: no name, and never "C09"');
    assert.equal(roster._classNameForId('C02'), 'Class B');
    await roster.formTeams();
    assert.match(log.alerts.at(-1), /On a team of a class not in your list \(take them off it under “Placed in another class” first\): Student C <sc@x\.org>/);
    assert.doesNotMatch(log.alerts.at(-1), /another of your classes/);
});

test('"Take off the team" frees the student through the shared removal, and the list shows them free at once', async () => {
    const { roster, log, allTeams } = world({
        students: [S('c')],
        teams: [{ id: 'T9', code: 'Z1', name: 'Team Athena', classId: 'C09', createdBy: 'u1', roster: ['sc@x.org'] }],
    });
    roster._allTeams = allTeams.map((t) => ({ ...t, roster: [...t.roster] }));
    await roster.takeOffTeam('sc@x.org', 'T9');
    assert.match(log.confirms[0], /Student C <sc@x\.org> is on Team Athena, a team of a class that is not in your list/);
    assert.deepEqual(log.stripped, [['T9', 'sc@x.org']], 'TeamManager.stripMemberFromTeamCloud, as the row menu uses');
    assert.equal(roster._placementAnywhere('sc@x.org', null, 'C01'), null, 'free in the list without a Refresh');
    assert.equal(roster._note, 'Student C <sc@x.org> is off Team Athena and can be placed now.');
    assert.equal(roster._busy, false);
    // A refused write changes nothing and says so.
    const w = world({ students: [S('c')], teams: [{ id: 'T9', code: 'Z1', name: 'Team Athena', classId: 'C09', createdBy: 'u1', roster: ['sc@x.org'] }], opts: { stripFails: true } });
    await w.roster.takeOffTeam('sc@x.org', 'T9');
    assert.match(w.log.alerts.at(-1), /Couldn't update the team online/);
    // Declined: nothing written.
    const d = world({ students: [S('c')], teams: [{ id: 'T9', code: 'Z1', name: 'Team Athena', classId: 'C09', createdBy: 'u1', roster: ['sc@x.org'] }], opts: { decline: true } });
    await d.roster.takeOffTeam('sc@x.org', 'T9');
    assert.equal(d.log.stripped.length, 0);
});

test('"Take off the team" is only for the teacher’s own teams', async () => {
    // A legacy team (createdBy 'teacher') of a class not in the list may be another
    // teacher's: no button, and the action itself refuses it.
    const w = world({ students: [S('c')], teams: [{ id: 'T9', code: 'Z1', name: 'Old team', classId: 'C09', createdBy: 'teacher', roster: ['sc@x.org'] }] });
    await w.roster.takeOffTeam('sc@x.org', 'T9');
    assert.equal(w.log.stripped.length, 0);
    assert.equal(w.log.confirms.length, 0, 'not even asked');
    // The rule lives in _mayTakeOff, shared by the row's button
    // and "Take all off".
    const row = liftMethod('_rowElsewhere');
    assert.match(row, /const mayTakeOff = this\._mayTakeOff\(team\);/);
    assert.match(row, /const takeOff = !mayTakeOff \? '' :/);
    assert.match(liftMethod('_mayTakeOff'), /return !own\.get\(team\.classId\) && own\.complete && !!me && team\.createdBy === me;/);
});

// ---------------------------------------------------------------------------
// "+ Add Teams" and "Form teams" give new teams the same arm.
// ---------------------------------------------------------------------------

function tmui({ pin = null, picker = '' } = {}) {
    const win = {};
    const ctx = {
        window: win, console: { log() {}, warn() {} },
        document: { getElementById: (id) => (id === 'tm-condition' ? { value: picker } : null) },
        getClasses: () => [{ name: 'Class A', specId: 'C01' }],
        getConditionAssignments: () => (pin ? { 'Class A': { condition: pin } } : {}),
        Object, Array, String, JSON,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(TMUI, ctx);
    return win.TeamManagerUI || ctx.TeamManagerUI;
}

test('pinned class: every new team carries the pin, whatever the picker says', () => {
    for (const pin of ['AR_ASYMMETRIC', 'AR_SYMMETRIC', 'PAPER_ASYMMETRIC', 'PAPER_SYMMETRIC']) {
        const ui = tmui({ pin, picker: 'AR_SYMMETRIC' });
        assert.equal(ui._conditionForNewTeams('C01'), pin, pin + ' from the cached pin');
        assert.equal(ui._conditionForNewTeams('C01', pin), pin, pin + ' from a fresh pin');
    }
    // A fresh read that found the pin cleared outranks a stale cached one.
    assert.equal(tmui({ pin: 'AR_ASYMMETRIC', picker: '' })._conditionForNewTeams('C01', null), null);
    // "+ Add Teams" makes the same choice, through the same picker read.
    assert.match(TMUI, /this\.CLASS_CONDITIONS\.includes\(pin\)\s*\?\s*pin\s*:\s*this\._pickerCondition\(\);/);
    assert.match(TMUI, /return this\.CLASS_CONDITIONS\.includes\(pin\) \? pin : this\._pickerCondition\(\);/);
});

// ---------------------------------------------------------------------------
// The demo seed: sample students placed in three teams of four, and the
// visitor joins Team Demo without being asked for a size.
// ---------------------------------------------------------------------------

function seededStore() {
    const at = DEMO.indexOf('    function seedSample() {');
    const tryAt = DEMO.indexOf('    try {', at);
    let depth = 0, i = DEMO.indexOf('{', tryAt);
    for (; i < DEMO.length; i++) { if (DEMO[i] === '{') depth++; else if (DEMO[i] === '}') { depth--; if (depth === 0) break; } }
    const block = DEMO.slice(tryAt, DEMO.indexOf('}', DEMO.indexOf('catch', i)) + 1);
    const consts = (DEMO.slice(DEMO.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');
    const cells = {};
    const localStorage = {
        getItem: (k) => (k in cells ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; },
    };
    new Function('localStorage', 'window', consts + '\n' + block)(localStorage, { MARSVET_DEMO_STORAGE: { isolated: true } });
    return { store: JSON.parse(cells.__fakefs || '{}'), cells };
}

test('the demo seeds eleven sample students in teams of four with the visitor, and four who wait to be placed', () => {
    // With every sample student placed the panel would read "0 not in a team
    // yet" and "Form teams" could not be tried at once. The eleven arrive in three
    // teams of four with the visitor; Students L to O are in none.
    const { store, cells } = seededStore();
    const teams = Object.values(store.teams).filter((t) => t.classId === 'C00');
    assert.deepEqual(teams.map((t) => t.roster.length), [4, 4, 4], 'three teams of four');
    const students = Object.values(store.students);
    assert.equal(students.length, 15);
    const rostered = new Set(teams.flatMap((t) => t.roster));
    assert.deepEqual(students.filter((s) => !rostered.has(s.email)).map((s) => s.name).sort(),
        ['Student L', 'Student M', 'Student N', 'Student O'], 'four wait to be placed');
    assert.ok(rostered.has('demo@classroom.local'), 'the visitor has a seat');
    assert.ok(students.every((s) => (s.teacherUids || []).includes('fake-teacher-uid')));
    const cls = JSON.parse(cells['marsvet-classes'])[0];
    assert.equal(cls.students.length, 15);
});

test('the visitor joins Team Demo as a member: no team-size question, the size stays four', () => {
    const { store } = seededStore();
    const team = store.teams.T001;
    assert.equal(team.maxSize, 4);
    assert.ok(team.captainId, 'a captain is set, so no join gate asks the first student for a size');
    const cells = new Map([['marsvet_teams', JSON.stringify({ teams: [team] })]]);
    const ls = { getItem: (k) => (cells.has(k) ? cells.get(k) : null), setItem: (k, v) => cells.set(k, String(v)), removeItem: (k) => cells.delete(k) };
    const win = { localStorage: ls, addEventListener() {} };
    const ctx = {
        window: win, localStorage: ls, console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, getElementById: () => null },
        Date, JSON, Math, Object, Array, String, Number, Set, Map, Promise, setTimeout, clearTimeout,
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(TM, ctx);
    const TMx = win.TeamManager;
    TMx.syncToFirebase = async () => true;
    TMx.syncMembershipToFirebase = async () => true;
    const r = TMx.joinTeam('MARS-DEMO', { id: 'visitor', name: 'Visitor', email: 'demo@classroom.local' });
    assert.equal(r.success, true, r.message);
    assert.ok(!r.needsSize, 'no team-size question');
    assert.equal(TMx.getTeamByCode('MARS-DEMO').maxSize, 4);
    assert.equal(r.isCaptain, false);
});
