/**
 * The teams and teachers exports must not carry real names and email
 * addresses.
 *
 * Mapping every team document as `{ id, ...doc.data() }` — in getTeams() and
 * its localStorage fallback, getLocalTeams() — and handing the rows straight
 * to formatExport would leak them. A team document carries `roster` (the student
 * emails the teacher pre-adds; team-manager.js says so beside the field) and
 * `members` (one `{ id, name, email, joinedAt, role }` per student who joined).
 * An array is neither null, boolean nor string, so formatExport returns it raw
 * and `values.join(',')` flattens it: MARSVET_teams_*.csv would read
 *
 *     id,name,roster,members,...
 *     team_1,Team Alpha,maria@school.gr,nikos@school.gr,[object Object],...
 *
 * and the JSON export would carry every member's name and address verbatim.
 * getTeachers() would do the same over documents teacher-login.html writes
 * as `{ name, email, uid, ... }`, so the teachers table would list staff
 * emails.
 *
 * This is the class of defect getStudents already avoids ("never spread
 * doc.data() here"). getTeams and getTeachers select explicit non-identifying
 * fields; the team's size survives as a count, which is all the members
 * column ever tells an analyst.
 *
 * getSchools and getClasses still spread their documents. Those collections
 * have no writer in the codebase, so what they hold is a known unknown, not a
 * known leak — see docs/architecture/known-unknowns.md.
 *
 * The two premise pins exist so that a change to the writers is noticed here,
 * not in a downloaded file.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');

const PII = ['maria@school.gr', 'nikos@school.gr', 'Maria Papadopoulou',
    'teacher@school.gr', 'Ms Teacher', '[object Object]'];

// One team exactly as team-manager.js shapes it (createTeam + joinTeam).
const TEAM = {
    id: 'team_1', name: 'Team Alpha', code: 'MARS-1234', classId: 'C01',
    condition: 'AR_ASYMMETRIC', createdAt: '2026-01-01T00:00:00.000Z',
    createdBy: 'uid-teacher', maxSize: 3, isConfigured: true,
    roster: ['maria@school.gr', 'nikos@school.gr'],
    members: [{ id: 'uid-s1', name: 'Maria Papadopoulou', email: 'maria@school.gr',
                joinedAt: '2026-01-02T00:00:00.000Z', role: null }],
    captainId: 'uid-s1', isFull: false, isActive: true,
};
// One teacher as teacher-login.html's registration writer shapes it.
const TEACHER = { name: 'Ms Teacher', email: 'teacher@school.gr', uid: 'uid-t',
                  activated: true, createdAt: '2026-01-01' };

function fakeDb(docsByCollection) {
    return {
        collection: (name) => ({
            get: async () => {
                const docs = (docsByCollection[name] || [])
                    .map((d) => ({ id: d.id, data: () => d.data }));
                return { empty: docs.length === 0, docs, forEach() {} };
            },
            where: () => ({ get: async () => ({ empty: true, docs: [], forEach() {} }) }),
        }),
    };
}

function loadExporter({ db = null, store = new Map() } = {}) {
    const ctx = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: { log() {}, warn() {}, error() {} },
        document: { createElement: () => ({ style: {}, click() {} }), body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = db;
    return ex;
}

function assertNoPii(text, label) {
    for (const p of PII) {
        assert.ok(!text.includes(p), `${label} carries "${p}":\n${text}`);
    }
    assert.ok(!text.includes('@'), `${label} carries an email address:\n${text}`);
}

test('the localStorage fallback no longer lists roster emails in the CSV', async () => {
    const store = new Map([['marsvet_teams', JSON.stringify([TEAM])]]);
    const csv = await loadExporter({ store }).exportTeams({ format: 'csv' });
    assertNoPii(csv, 'teams CSV');
    const header = csv.split('\n')[0].split(',');
    assert.ok(!header.includes('roster') && !header.includes('members'),
        `the roster and members columns must be gone: ${header}`);
});

test('the localStorage fallback no longer emits member names in JSON', async () => {
    const store = new Map([['marsvet_teams', JSON.stringify([TEAM])]]);
    const json = await loadExporter({ store }).exportTeams({ format: 'json' });
    assertNoPii(json, 'teams JSON');
    const rows = JSON.parse(json);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].roster, undefined);
    assert.equal(rows[0].members, undefined);
});

test('a Firestore team document is exported without its people, but with its facts', async () => {
    const ex = loadExporter({ db: fakeDb({ teams: [{ id: TEAM.id, data: TEAM }] }) });
    const json = await ex.exportTeams({ format: 'json' });
    assertNoPii(json, 'teams JSON (Firestore)');
    const [row] = JSON.parse(json);
    // The non-identifying facts the table always carried survive.
    assert.equal(row.id, 'team_1');
    assert.equal(row.name, 'Team Alpha');
    assert.equal(row.classId, 'C01');
    assert.equal(row.condition, 'AR_ASYMMETRIC');
    assert.equal(row.maxSize, 3);
    assert.equal(row.isFull, false);
    // The members column becomes its size — the one thing it told an analyst.
    assert.equal(row.memberCount, 1);
    // Account uids and the join secret stay out with the emails.
    for (const k of ['captainId', 'createdBy', 'code', 'roster', 'members']) {
        assert.equal(row[k], undefined, `${k} must not be exported`);
    }
});

test('the teachers export carries account state, never name or email', async () => {
    const ex = loadExporter({ db: fakeDb({ teachers: [{ id: 'uid-t', data: TEACHER }] }) });
    const csv = await ex.exportTeachers({ format: 'csv' });
    assertNoPii(csv, 'teachers CSV');
    const header = csv.split('\n')[0].split(',');
    assert.ok(header.includes('id') && header.includes('activated'),
        `the account-state columns survive: ${header}`);
    const json = JSON.parse(await ex.exportTeachers({ format: 'json' }));
    assert.equal(json[0].name, undefined);
    assert.equal(json[0].email, undefined);
    assert.equal(json[0].activated, true);
});

test('neither getter spreads doc.data() any more', () => {
    for (const fn of ['async getTeams(options = {}) {', 'async getTeachers(options = {}) {']) {
        const at = RAE.indexOf(fn);
        assert.notEqual(at, -1, `${fn} must still exist`);
        const body = RAE.slice(at, RAE.indexOf('\n    }\n', at));
        assert.ok(!/\.\.\.doc\.data\(\)/.test(body),
            `${fn} must select fields explicitly, not spread the document`);
    }
});

test('premise — team documents really do carry emails and member names', () => {
    const tm = read('ar-app/js/team-manager.js');
    assert.match(tm, /roster: \[\]/, 'createTeam still initialises a roster');
    assert.match(tm, /Roster: student emails the teacher pre-adds/,
        'and the roster is documented as email addresses');
    assert.match(tm, /const joined = \{\s*id: student\.id,\s*name: student\.name,\s*email: student\.email,[^}]*\};\s*team\.members\.push\(joined\);/,
        'joinTeam still stores name and email per member');
});

test('premise — teacher documents really do carry name and email', () => {
    const login = read('ar-app/teacher-login.html');
    assert.match(login, /const profile = \{\s*name: currentUser\.displayName \|\| '',\s*email: currentUser\.email\s*\};/,
        'the access request stores the name and the sign-in e-mail');
    assert.match(login, /collection\('teachers'\)\.doc\(result\.user\.uid\)\.set\(\{\s*name: result\.user\.displayName \|\| '',\s*email: result\.user\.email,/,
        'and so does the Google sign-in');
});
