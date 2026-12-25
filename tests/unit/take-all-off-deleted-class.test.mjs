/**
 * "Take all off" for the teams of a deleted class.
 *
 * Deleting a class keeps its teams and their students, by design. To place those students in another class the teacher would
 * otherwise find each one under the folded "Placed in another class" group of the other class's Teams tab and press "Take off the
 * team" once per student, a confirmation each (eleven students, eleven dialogs), with nothing outside the folded group saying they were
 * there. (See the hub's roster code, MCStudentRoster._rowElsewhere and takeOffTeam.)
 *
 * When students are on the teacher's own teams of a class that is not in the list, the Teams tab says how many, outside the folded
 * group, with a "Take all off" button beside the one-at-a-time buttons. One confirmation names every student, then each is taken off
 * through the same removal as "Take off the team" (TeamManager.stripMemberFromTeamCloud). The teacher's own teams only, the same rule
 * as the single button (_mayTakeOff); nothing happens without the teacher asking, so rosters are never emptied automatically. The
 * delete confirmation names the button.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, repoSource } from './source.mjs';

const HUB = hubSource();

/** A method of the hub's MCStudentRoster object literal, as source. */
function liftMethod(name) {
    const obj = HUB.indexOf('window.MCStudentRoster = {');
    assert.notEqual(obj, -1, 'MCStudentRoster must still be an object literal');
    let start = HUB.indexOf(`\n            ${name}(`, obj);
    if (start === -1) start = HUB.indexOf(`\n            async ${name}(`, obj);
    assert.notEqual(start, -1, `${name} must be a method of MCStudentRoster`);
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
    return HUB.slice(start + 1, i + 1).trim();
}

/**
 * The roster in a realm: the class "Class A" (C01) is open, "Class B" (C02)
 * exists, and a class C09 was deleted. Every write is recorded.
 */
function world({ teams, students, decline = false, failFor = [] }) {
    const methods = ['_studentByEmail', '_placementAnywhere', '_knownTeams', '_ownClassIds', '_statusFor', '_teams',
        '_label', '_setBusy', '_finishBulk', '_mayTakeOff', 'takeAllOff'].map(liftMethod);
    const log = { confirms: [], alerts: [], stripped: [], repainted: [] };
    const allTeams = teams.map((t) => Object.assign({ roster: [], members: [] }, t));
    const TeamManager = {
        _currentTeacherUid: () => 'u1',
        getAllTeams(classId) { return classId ? allTeams.filter((t) => t.classId === classId) : allTeams; },
        async stripMemberFromTeamCloud(teamId, e) {
            log.stripped.push([teamId, e]);
            if (failFor.includes(e)) return { success: false };
            const t = allTeams.find((x) => x.id === teamId);
            if (t) t.roster = t.roster.filter((x) => x !== e);
            return { success: true, changed: true };
        },
        removeFromRoster() {}, removeMemberByEmail() {},
    };
    const window = { TeamManager, __mcConditionsHydrated: true };
    const ctx = {
        window, TeamManager, console: { warn() {}, log() {} },
        hubT: (k, fallback) => fallback,
        mvAlert: (m) => log.alerts.push(m),
        mvConfirm: async (m, o) => { log.confirms.push({ m, o }); return !decline; },
        getClasses: () => [{ name: 'Class A', specId: 'C01' }, { name: 'Class B', specId: 'C02' }],
        document: { getElementById: () => null },
        Promise, Set, Map, Array, Object, String, Number, Math, JSON,
    };
    vm.createContext(ctx);
    ctx.log = log;
    const roster = vm.runInContext(`({
        _containerId: 'mc-roster',
        _students: ${JSON.stringify(students)},
        _selected: new Set(),
        _allTeams: ${JSON.stringify(allTeams)},
        _busy: false,
        _note: '',
        _className() { return 'Class A'; },
        _resolveFilterId(n) { return n === 'Class A' ? 'C01' : n === 'Class B' ? 'C02' : null; },
        _repaintAll(c) { log.repainted.push(c); },
        ${methods.join(',\n')}
    })`, ctx);
    return { roster, log };
}

const S = (l) => ({ uid: 'u-' + l, name: 'Student ' + l.toUpperCase(), email: 's' + l + '@x.org', claimed: true });

test('one confirmation names every student on the deleted class\'s teams, then takes them all off', async () => {
    const { roster, log } = world({
        students: [S('a'), S('b'), S('c'), S('d')],
        teams: [
            { id: 'T7', code: 'Z1', name: 'Team Athena', classId: 'C09', createdBy: 'u1', roster: ['sa@x.org', 'sb@x.org'] },
            { id: 'T8', code: 'Z2', name: 'Team Hermes', classId: 'C09', createdBy: 'u1', roster: ['sc@x.org'] },
            // Placed in Class B, a class in the list: left alone.
            { id: 'T2', code: 'B1', name: 'Team Beta', classId: 'C02', createdBy: 'u1', roster: ['sd@x.org'] },
        ],
    });
    await roster.takeAllOff();
    assert.equal(log.confirms.length, 1, 'one dialog, not one per student');
    assert.match(log.confirms[0].m, /^Students in teams outside your class list: 3\..*Remove the students from those teams/);
    assert.match(log.confirms[0].m, /Student A <sa@x\.org> · Team Athena\nStudent B <sb@x\.org> · Team Athena\nStudent C <sc@x\.org> · Team Hermes/);
    assert.equal(log.confirms[0].o.okText, 'Take all off');
    assert.deepEqual(log.stripped, [['T7', 'sa@x.org'], ['T7', 'sb@x.org'], ['T8', 'sc@x.org']],
        'through TeamManager.stripMemberFromTeamCloud, as "Take off the team" does');
    assert.equal(roster._placementAnywhere('sa@x.org', null, 'C01'), null, 'free in the list at once');
    assert.equal(roster._note, '3 students are off those teams and can be placed now.');
    assert.equal(log.alerts.length, 0);
    assert.equal(roster._busy, false);
});

test('the teacher\'s own teams only: a legacy team of a class not in the list is left alone', async () => {
    const { roster, log } = world({
        students: [S('a'), S('b')],
        teams: [
            { id: 'T7', code: 'Z1', name: 'Mine', classId: 'C09', createdBy: 'u1', roster: ['sa@x.org'] },
            { id: 'T5', code: 'Z5', name: 'Old team', classId: 'C08', createdBy: 'teacher', roster: ['sb@x.org'] },
        ],
    });
    await roster.takeAllOff();
    assert.deepEqual(log.stripped, [['T7', 'sa@x.org']]);
    assert.doesNotMatch(log.confirms[0].m, /Student B/);
});

test('declining writes nothing; nobody to take off asks nothing', async () => {
    const teams = [{ id: 'T7', code: 'Z1', name: 'Mine', classId: 'C09', createdBy: 'u1', roster: ['sa@x.org', 'sb@x.org'] }];
    let w = world({ students: [S('a'), S('b')], teams, decline: true });
    await w.roster.takeAllOff();
    assert.equal(w.log.stripped.length, 0);
    w = world({ students: [S('a')], teams: [{ id: 'T2', code: 'B1', name: 'Beta', classId: 'C02', createdBy: 'u1', roster: ['sa@x.org'] }] });
    await w.roster.takeAllOff();
    assert.equal(w.log.confirms.length, 0);
});

test('a write that fails is named, and the others still go', async () => {
    const { roster, log } = world({
        students: [S('a'), S('b')],
        teams: [{ id: 'T7', code: 'Z1', name: 'Mine', classId: 'C09', createdBy: 'u1', roster: ['sa@x.org', 'sb@x.org'] }],
        failFor: ['sa@x.org'],
    });
    await roster.takeAllOff();
    assert.equal(log.stripped.length, 2);
    assert.match(log.alerts[0], /^1 student is off the team and can be placed now\.\n\nCouldn’t update the teams online for: Student A <sa@x\.org>\./);
});

test('the offer is in sight outside the folded group, and the delete confirmation names it', () => {
    const paint = liftMethod('paint');
    assert.match(paint, /if \(this\._mayTakeOff\(other\)\) takeable\+\+;/);
    // Placed between the new sign-ins and the folded "Placed in another class".
    assert.match(paint, /\$\{newGroup\}\s*\$\{takeAll\}\s*\$\{elsewhere\.length \? `<details/);
    assert.match(paint, /data-on-click="MCStudentRoster\.takeAllOff\(\)"/);
    assert.match(HUB, /'hub\.mc\.settings\.confirmDeleteKept',\s*'[^']*press "Take all off", or "Take off the team" for one student\.'\)/);
});

test('the delete confirmation says that the Grading tab goes with the class, in both languages', () => {
    // Found 25 Dec 2026, over a term of lessons: nine reports that waited for a
    // grade left Grading with their class, and the question had not said so.
    const row = repoSource('ar-app/js/hub-i18n.js').split('\n').find((l) => l.includes("'hub.mc.settings.confirmDeleteKept'"));
    for (const text of [HUB, row]) assert.match(text, /Grading tab goes with it, so grade its reports first\./);
    assert.match(row, /φεύγει και η καρτέλα «Βαθμολόγηση», γι’ αυτό βαθμολογήστε πρώτα τις αναφορές της/);
});
