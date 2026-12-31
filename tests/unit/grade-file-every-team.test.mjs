/**
 * The grade file holds every team of the teacher, with its whole programme.
 *
 * It was made from the newest 500 sessions of the account, which three classes
 * of 28 fill in six weeks. A team with no session among them was missing from
 * the file, and so was the grade its teacher had given by hand; every other
 * team was graded on its latest lessons only. The sessions before the 500 are
 * read too now (FirebaseService.getEarlierSessions), once per page, and the
 * Grades table on the screen counts the same ones. When they cannot be read no
 * file is made: it would look complete. The newest 500 are held to the same: a
 * refused read made a file of what the browser had kept, and one with no
 * connection a file of the device's own copy, both without a word.
 *
 * The page's own functions and the real FirebaseService run here over an
 * in-memory Firestore (school.mjs).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { repoSource, fn, withMV } from './source.mjs';
import { school, threeClasses, firestoreOf } from './school.mjs';
import { loadXlsxMV } from './xlsx.mjs';

const TD = repoSource('ar-app/analytics/teacher-dashboard.html');

/** The analytics page of a teacher over that school. */
function dashboard(s, { uid = 'me', isAdmin = false, fail = null } = {}) {
    const { db, reads } = firestoreOf(s, { fail });
    const cells = {};
    const ctx = {
        console: { log() {}, info() {}, warn() {}, error() {} }, setTimeout, clearTimeout, addEventListener() {},
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null },
        IS_FIREBASE_CONFIGURED: false, document: { getElementById: (id) => (cells[id] ||= {}) },
        firebase: { apps: [{}], firestore: () => db, auth: () => ({ currentUser: { uid, isAnonymous: false } }) },
        tdT: (k) => k, escapeHtml: String, readLocalSessionData: () => [], renderSubmissions: (list) => { ctx.listed = list; },
        tdRoleName: String, tdStoriesHtml: String, tdDateTime: String, tdLevelName: String,
        MARSVET_downloadDiscontinuityRegister() {}, mvAlert: (text) => { ctx.said = text; },
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    ctx.MV.xlsx = loadXlsxMV(({ rows }) => { ctx.file = Array.from(rows.slice(1), (row) => Array.from(row)); }).xlsx;
    for (const file of ['erasure-filter.js', 'firebase-service.js']) vm.runInContext(repoSource('ar-app/analytics/' + file), ctx);
    vm.runInContext('this.__S = FirebaseService; let _programmeData = []; let _lastMergedData = []; const LA_DEMO_IDS_KEY = "la_demo_session_ids";'
        + 'this.shown = (data) => { _lastMergedData = data; updateGradesTable(scoredSessions(typeof withWholeProgramme === "function" ? withWholeProgramme(data) : data)); };'
        + ['isPracticeSession', 'scoredSessions', 'wordCountForSubmission', 'newestReports', 'stationsPerScenario', 'isStudentAction',
            'calculateGreekGrade', 'computeTeamGradeMetrics', 'getGradeLabel', 'getGradeClass', 'updateGradesTable', 'dashboardTeamKey',
            'teamCodeWhereNeeded', 'mergeEventArrays', 'stripDemoSessions', 'gatherAllSessionData', 'fetchManualTeamGrades', 'exportGrades', 'loadSubmissions',
            ...(TD.includes('function withWholeProgramme(') ? ['withWholeProgramme'] : [])].map((n) => fn(TD, n)).join('\n'), ctx);
    const svc = ctx.FirebaseService = new ctx.__S();
    svc.db = db;
    svc.resolveTeacherScope = async () => ({ uid, isAdmin });
    ctx.reads = reads;
    ctx.table = () => cells['grades-table-body'].innerHTML;
    return ctx;
}
/** A teacher's hand grade for the first report of a team. */
const grade = (s, teamId, team, mark, teacherUid = 'me') => s.docs.gradingDecisions.set('d' + teamId,
    { teacherUid, teamId, team, grade: mark, scenarioId: 'hvac-refrigeration-01', locationIndex: 0 });
/**
 * The reads of one collection go wrong: refused, or, with no connection,
 * answered from the device's copy (its first `kept` documents) unless the
 * server is asked for.
 */
function breakReads(d, collection, { code = 'resource-exhausted', kept = null } = {}) {
    const real = d.FirebaseService.db;
    const broken = (q) => ({
        ...Object.fromEntries(['where', 'orderBy', 'limit', 'startAfter'].map((m) => [m, (...a) => broken(q[m](...a))])),
        doc: q.doc,
        get: async (o) => {
            if (kept === null || o?.source === 'server') throw Object.assign(new Error('refused'), { code });
            const docs = (await q.get()).docs.slice(0, kept);
            return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: true } };
        },
    });
    const db = { collection: (n) => (n === collection ? broken(real.collection(n)) : real.collection(n)) };
    d.FirebaseService.db = db;
    d.firebase.firestore = () => db;
}
const row = (file, team) => (file.find(([label]) => label.includes(team)) || ['no row']).slice(1);

test('a team whose class ended before the newest 500 sessions is in the file, with its hand grade', async () => {
    const s = school();
    for (const w of [1, 2]) s.lesson(w, 'C01', '3A');                                   // ended after two lessons
    for (let w = 3; w <= 10; w++) for (const id of ['C02', 'C03', 'C04']) s.lesson(w, id, 'later');
    grade(s, 'me-C01-T3', 'C01 Team 3', '18/20');
    const d = dashboard(s);
    await d.exportGrades();
    assert.equal(d.file.length, 28, 'seven teams of each of four classes');
    // Eight sessions of four students, two reports of four, words 100 of 150.
    assert.deepEqual(row(d.file, 'C01 Team 3').slice(0, 5), [8, 4, 2, 50, 67]);
    assert.deepEqual(row(d.file, 'C01 Team 3').slice(8, 10), ['18/20', 'teacher']);
});

test('every team is graded on its whole programme, in the file and on the page alike', async () => {
    const d = dashboard(threeClasses());
    await d.exportGrades();
    assert.equal(d.file.length, 21);
    assert.deepEqual([...new Set(d.file.map((r) => r[1] + '/' + r[3]))], ['32/8'], 'eight lessons of four phones, eight reports');
    const page = dashboard(threeClasses());
    page.shown(await page.FirebaseService.getAllSessionsWithEvents(500));                // the page opens on the 500
    await page.loadSubmissions();                                                         // the Grades tab
    assert.equal((page.table().match(/32 td\.team\.sessions/g) || []).length, 21);
    assert.equal(page.listed.length, 21 * 8, 'and every report is in the list below');
});

test('an administrator\'s file has their own teams whole, whatever the colleagues\' classes hold', async () => {
    const s = school();
    for (let w = 1; w <= 8; w++) {
        s.lesson(w, 'C01', '3A', { prefix: 'Mine' });
        s.lesson(w, 'C01', '3A', { uid: 'other', teams: 14, prefix: 'Theirs' });
    }
    grade(s, 'me-C01-T1', 'Mine Team 1', '19');
    grade(s, 'other-C01-T1', 'Theirs Team 1', '11', 'other');
    const d = dashboard(s, { isAdmin: true });
    await d.exportGrades();
    const mine = d.file.filter(([label]) => label.includes('Mine'));
    assert.deepEqual(mine.map((r) => r[1]), Array(7).fill(32));
    assert.equal(row(d.file, 'Mine Team 1')[8], '19');
    assert.ok(!d.file.flat().includes('11'), 'a colleague\'s grade is not in it');
});

test('no file is made when the earlier lessons cannot be read, and the page says so', async () => {
    const d = dashboard(threeClasses(), { fail: 'unavailable' });
    await d.exportGrades();
    assert.equal(d.file, undefined);
    assert.equal(d.said, 'td.alert.gradesNotRead');
    await d.loadSubmissions();
    assert.ok(d.listed.length > 0, 'the list still shows the reports of the 500');
});

test('the earlier lessons are read once per page, and not at all while the 500 hold everything', async () => {
    const d = dashboard(threeClasses());
    await d.exportGrades();
    assert.equal(d.reads.history, 672 - 500 + 1);
    await d.exportGrades();
    assert.equal(d.reads.history, 672 - 500 + 1);
    const small = dashboard(threeClasses({ weeks: 5 }));
    await small.exportGrades();
    assert.deepEqual([small.reads.history, small.file.length], [0, 21]);
});

test('no file is made of what the browser had kept when the newest lessons cannot be read', async () => {
    for (const how of [{}, { code: 'unavailable', kept: 300 }]) {
        const d = dashboard(threeClasses());
        d.readLocalSessionData = () => [{ session: { sessionId: 'old', teamName: 'Old Team', scenarioId: 'hvac-refrigeration-01' }, events: [] }];
        breakReads(d, 'sessions', how);
        await d.exportGrades();
        assert.equal(d.file, undefined, JSON.stringify(how));
        assert.equal(d.said, 'td.alert.gradesNotRead');
        await d.loadSubmissions();
        assert.ok(d.listed, 'the page itself goes on with what it has');
    }
});

test('the file is still made where there is no database to read', async () => {
    const d = dashboard(threeClasses());
    d.FirebaseService.db = null;                                                          // no Firebase on the page
    d.firebase.apps = [];
    d.readLocalSessionData = () => [{ session: { sessionId: 's', teamName: 'Local Team', scenarioId: 'hvac-refrigeration-01' }, events: [] }];
    await d.exportGrades();
    assert.equal(d.file.length, 1);
    delete d.file;
    d.IS_FIREBASE_CONFIGURED = true;                                                      // there is one, and it did not open
    await d.exportGrades();
    assert.equal(d.file, undefined);
    assert.equal(d.said, 'td.alert.gradesNotRead');
});

test('no file is made when the teacher\'s own grades cannot be read, and the list says so', async () => {
    const s = threeClasses();
    grade(s, 'me-C01-T1', 'C01 Team 1', '18/20');
    for (const how of [{}, { code: 'unavailable', kept: 0 }]) {
        const d = dashboard(s);
        breakReads(d, 'gradingDecisions', how);
        await d.exportGrades();
        assert.equal(d.file, undefined, 'the team would be in it as "auto"');
        assert.equal(d.said, 'td.alert.handGradesNotRead');
        await d.loadSubmissions();
        vm.runInContext('let currentSubmissions;' + fn(TD, 'renderSubmissions'), d);
        const cells = (list) => { d.renderSubmissions(list); return d.document.getElementById('submissions-list').innerHTML; };
        assert.match(cells(d.listed), /td\.sub\.gradeNotRead/);
        const fine = dashboard(s);
        await fine.loadSubmissions();
        assert.doesNotMatch(cells(fine.listed), /td\.sub\.gradeNotRead/);
    }
});
