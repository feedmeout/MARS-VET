/**
 * The Grades tab and the exported gradebook compute the SAME grade for the same
 * team.
 *
 * updateGradesTable does not divide by session count. Its own comment says why:
 * sessions are per-student AND re-minted on every reload, so "sessionCount * 3"
 * would cut a team's completion to a fraction whenever a member reloaded or four
 * members played. exportGrades must use the same maths, not
 *     const compPct   = Math.min(100, Math.round((data.locations / (data.sessions * 3)) * 100));
 *     const writePct  = Math.min(100, Math.round(((data.words / data.sessions) / 150) * 100));
 *     const engagePct = Math.min(100, Math.round(((data.engagement / data.sessions) / 10) * 100));
 * A team of four whose recorder submitted three reports has sessions=4 and
 * submissionCount=3, so that maths expects TWELVE locations for three real ones; a
 * solo student who reloads once mid-scenario would halve all three exported
 * components while the on-screen grade does not move. The teacher hands in the
 * file, so the student would be graded on a deflated number they were never shown.
 *
 * The export also reads gradingDecisions, so every grade a teacher entered by hand,
 * in the hub's team panel or the dashboard's rubric modal, is in the gradebook.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, fn as fnOf, loadFn } from './source.mjs';
import { loadXlsxMV, cellsOf } from './xlsx.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const TD = read('ar-app/analytics/teacher-dashboard.html');
const HUB = hubSource();

// Code only — a comment quotes the discredited formulas to explain them.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// The four real functions, composed into one realm so the shared metric
// function calls the real grade scale, the real word counter and the real
// station count.
const { computeTeamGradeMetrics, calculateGreekGrade } = (() => {
    const parts = [
        fnOf(TD, 'calculateGreekGrade'),
        fnOf(TD, 'wordCountForSubmission'),
        fnOf(TD, 'dashboardTeamKey'),
        fnOf(TD, 'teamCodeWhereNeeded'),
        fnOf(TD, 'newestReports'),
        // The fix factored the per-scenario station count out of the metric
        // function. Lifted too, so the suite exercises the real collaborator
        // instead of a stub that could drift from it.
        fnOf(TD, 'stationsPerScenario'),
        fnOf(TD, 'isStudentAction'),
        fnOf(TD, 'computeTeamGradeMetrics'),
    ].join('\n');
    // eslint-disable-next-line no-new-func
    return new Function('window',
        `${parts}; return { computeTeamGradeMetrics, calculateGreekGrade };`)(
        { ResearchConfig: { STATIONS_PER_SESSION: 2 } });
})();

/** The discredited export maths, exactly as it shipped. */
function oldExportGrade(allData) {
    const teamData = {};
    allData.forEach(d => {
        const teamName = d.session.teamName || 'Unknown';
        if (!teamData[teamName]) {
            teamData[teamName] = { sessions: 0, locations: 0, words: 0, engagement: 0 };
        }
        teamData[teamName].sessions++;
        teamData[teamName].locations += d.events.filter(e => e.eventType === 'location_visit').length;
        d.events.filter(e => e.eventType === 'writing_submission').forEach(e => {
            teamData[teamName].words += (e.data && e.data.wordCount) || 0;
        });
        teamData[teamName].engagement += d.events.filter(e =>
            ['content_interaction', 'vocabulary_interaction', 'audio_event'].includes(e.eventType)
        ).length;
    });
    return Object.entries(teamData).map(([team, data]) => {
        const compPct = Math.min(100, Math.round((data.locations / (data.sessions * 3)) * 100));
        const writePct = Math.min(100, Math.round(((data.words / data.sessions) / 150) * 100));
        const engagePct = Math.min(100, Math.round(((data.engagement / data.sessions) / 10) * 100));
        return { team, grade: calculateGreekGrade(compPct, writePct, engagePct) };
    });
}

const sess = (participantId, events, over = {}) => ({
    session: { participantId, teamName: 'Team Alpha', scenarioId: 'week-1', ...over },
    events,
});
const submission = (locationIndex, wordCount) =>
    ({ eventType: 'writing_submission', data: { locationIndex, wordCount } });
const visit = (locationIndex) =>
    ({ eventType: 'location_visit', data: { locationIndex } });
const interaction = (eventType) => ({ eventType, data: {} });

/** The audit's repro: a team of four, three reports of ~150 words. */
const FOUR_MEMBER_TEAM = [
    sess('S001', [visit(0), visit(1), visit(2),
                  submission(0, 150), submission(1, 150), submission(2, 150)],
         { role: 'recorder' }),
    sess('S002', [visit(0), visit(1), visit(2)], { role: 'navigator' }),
    sess('S003', [visit(0), visit(1), visit(2)], { role: 'narrator' }),
    sess('S004', [visit(0), visit(1), visit(2)], { role: 'critic' }),
];

test('the exported grade now equals the on-screen grade', () => {
    // One function serves both, so parity is true by construction
    // — which is exactly what the test is pinning.
    const [m] = computeTeamGradeMetrics(FOUR_MEMBER_TEAM);
    assert.equal(m.grade, calculateGreekGrade(m.completionPct, m.writingScore, m.engagementScore));
    assert.equal(m.completionPct, 100, '3 of 3 locations submitted');
    assert.equal(m.writingScore, 100, '450 words over 3 SUBMISSIONS, not 4 sessions');
});

test('the OLD export maths really did deflate it — demonstrated', () => {
    const [oldRow] = oldExportGrade(FOUR_MEMBER_TEAM);
    const [m] = computeTeamGradeMetrics(FOUR_MEMBER_TEAM);
    assert.ok(oldRow.grade < m.grade,
        `the CSV graded this team ${oldRow.grade}/20 against ${m.grade}/20 on screen`);
});

test('one reload no longer halves a solo student\'s grade', () => {
    // The simplest form of the bug: a second session doc for the same person.
    const once = [sess('S001', [visit(0), submission(0, 150),
                                interaction('content_interaction')])];
    const reloaded = [
        sess('S001', [visit(0), submission(0, 150), interaction('content_interaction')]),
        sess('S001', [], { }),
    ];
    const a = computeTeamGradeMetrics(once)[0];
    const b = computeTeamGradeMetrics(reloaded)[0];
    assert.equal(a.grade, b.grade, 'a reload must not change the grade');
    assert.equal(a.writingScore, b.writingScore);
    assert.equal(a.completionPct, b.completionPct);

    // And that it used to.
    assert.ok(oldExportGrade(reloaded)[0].grade < oldExportGrade(once)[0].grade,
        'the old maths punished the reload');
});

test('completion is deduped by location, not counted from visits', () => {
    // A reconnecting student re-emits location_visit. The export counted
    // those; the screen counts DISTINCT submitted locations. Asserted against
    // a half-finished scenario so the dedupe is visible in the number: five
    // visits and two submissions at one location is 1 of 2, not 5 of 2.
    const data = [sess('S001', [
        visit(0), visit(0), visit(0), visit(0), visit(1),
        submission(0, 150), submission(0, 160),   // a resubmit at the same place
    ])];
    const m = computeTeamGradeMetrics(data)[0];
    assert.equal(m.completionPct, 50, 'one distinct location of the scenario\'s two');

    // And finishing the second takes it to 100 — a phantom denominator of 3
    // would read 67%.
    const done = computeTeamGradeMetrics([sess('S001', [
        submission(0, 150), submission(1, 150),
    ])])[0];
    assert.equal(done.completionPct, 100);
});

test('engagement counts what the student app records, over students not sessions', () => {
    // It named five types, of which the app records vocabulary_interaction
    // alone: a team that opened every point, shared and voted had 0.
    const types = ['hotspot_tap', 'vocabulary_interaction', 'cases_info_sharing', 'decision_vote', 'hotspot_tap'];
    const data = [sess('S001', types.map(interaction).concat(types.map(interaction)))];
    const m = computeTeamGradeMetrics(data)[0];
    assert.equal(m.engagementScore, 100, '10 actions for 1 student, target 10');
    assert.equal(m.participantCount, 1);

    // Four students of one team, 5 actions each: half the target.
    const four = ['S001', 'S002', 'S003', 'S004'].map((id) => sess(id, types.map(interaction)));
    assert.equal(computeTeamGradeMetrics(four)[0].engagementScore, 50);
});

test('engagement: the target is for each scenario, a point closed again is no action, and writing counts once', () => {
    const ten = Array.from({ length: 10 }, () => interaction('hotspot_tap'));
    const twoScenarios = [sess('S001', ten), sess('S001', [], { scenarioId: 'week-2' })];
    assert.equal(computeTeamGradeMetrics(twoScenarios)[0].engagementScore, 50, 'a full first week does not fill the second');
    const closed = Array.from({ length: 10 }, () => ({ eventType: 'hotspot_tap', data: { marked: false } }));
    assert.equal(computeTeamGradeMetrics([sess('S001', closed)])[0].engagementScore, 0);
    // The report has the writing part of the grade, and moving on has none.
    const rest = [submission(0, 150), visit(0), interaction('writing_event'), interaction('session_end')];
    assert.equal(computeTeamGradeMetrics([sess('S001', rest)])[0].engagementScore, 0);
});

test('every action the grade counts is one the student app logs', () => {
    // The names, read out of the function, against the code that logs them.
    const names = [...fnOf(TD, 'isStudentAction').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    assert.equal(names.length, 4);
    const app = ['analytics/la-module.js', 'js/decision-system.js', 'js/cases-framework.js'].map((f) => read('ar-app/' + f)).join('\n');
    for (const name of names) {
        // cases-framework.js puts "cases_" before the name it is given.
        const logged = app.includes(`logEvent('${name}'`) || app.includes(`logResearchEvent('${name.replace(/^cases_/, '')}'`);
        assert.ok(logged, name + ' is logged by nothing');
    }
});

test('a submission with no stored wordCount is recounted, not scored zero', () => {
    // The export read e.data.wordCount raw; the screen uses
    // wordCountForSubmission, which falls back to the student's own text.
    const words = Array.from({ length: 150 }, (_, i) => `w${i}`).join(' ');
    const data = [sess('S001', [
        { eventType: 'writing_submission', data: { locationIndex: 0, userText: words } },
    ])];
    const m = computeTeamGradeMetrics(data)[0];
    assert.equal(m.writingScore, 100, 'recounted from the typed text');
    assert.equal(oldExportGrade(data)[0].grade < m.grade, true,
        'the raw-field read scored it as zero words');
});

test('a report that goes on in a second lesson is one report, the newest', () => {
    const at = (timestamp, words) => ({ ...submission(0, words), timestamp });
    const both = [sess('S001', [at('2026-12-01T09:40:00Z', 50)]), sess('S001', [at('2026-12-08T09:40:00Z', 150)])];
    const m = computeTeamGradeMetrics(both)[0];
    assert.equal(m.submissionCount, 1);
    assert.equal(m.writingScore, 100, 'its 150 words, and not 100 on average');
    assert.deepEqual(computeTeamGradeMetrics([...both].reverse())[0].writingScore, 100);
});

test('both surfaces call the one function — no second copy of the maths', () => {
    const body = code(TD);
    // Anchored so the DEFINITION is not counted as a call — `function
    // computeTeamGradeMetrics(allData) {` matches the bare name too, which
    // made the count read 3 for a correct two-caller wiring.
    const calls = body.match(/(?<!function )computeTeamGradeMetrics\(allData\)/g) || [];
    assert.equal(calls.length, 2, 'updateGradesTable and exportGrades, and nothing else');
    // And the discredited formulas are gone.
    assert.ok(!/data\.sessions \* 3/.test(body), 'sessions*3 completion must not survive');
    assert.ok(!/\(data\.words \/ data\.sessions\)/.test(body), 'nor words-per-session');
    assert.ok(!/\(data\.engagement \/ data\.sessions\)/.test(body), 'nor engagement-per-session');
});

test('the export now reads the grades a teacher entered by hand', () => {
    const body = code(TD);
    const at = body.indexOf('async function exportGrades() {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, at + 1600);
    assert.match(fn, /await fetchManualTeamGrades\(\)/);
    assert.match(fn, /'Teacher Grade', 'Grade Source', 'Graded By'/,
        'and reports them in their own columns');
});

test('the grade is keyed by team, and the reader still accepts the old key', () => {
    // The hub fans one grade across every submission in the team report,
    // keyed `team`. The dashboard's rubric modal, which used `teamName`, no longer writes,
    // so nothing produces that key any more.
    //
    // The reader deliberately still accepts it. A decision a rubric already
    // wrote is a grade a teacher entered by hand, and dropping the key would
    // discard it silently, which is the exact failure to avoid.
    assert.match(HUB, /batch\.set\(db\.collection\('gradingDecisions'\)\.doc\(eid\), \{/);
    assert.match(HUB, /team: group\.teamName \|\| null,/);
    const overlay = fnOf(TD, 'fetchManualTeamGrades');
    assert.match(overlay, /const team = d\.team \|\| d\.teamName;/);
    // And the second writer really is gone, so `teamName` can only be legacy.
    assert.ok(!/collection\('gradingDecisions'\)[\s\S]{0,200}?\.set\(/.test(code(TD)),
        'the analytics page must not write a grading decision at all');
});

test('a rubric with no grade string is not reported as a grade', () => {
    // A partial assessment must not appear in the gradebook as a decision the
    // teacher made.
    const overlay = fnOf(TD, 'fetchManualTeamGrades');
    assert.match(overlay, /if \(!team \|\| !d\.grade\) return;/);
});

test('two different hand-entered grades for one team are flagged, not silently picked', () => {
    // The rule stands: two decisions that disagree must never be resolved by
    // picking one. What "disagree" MEANS matters.
    //
    // The hub grades one report per scenario+location, so a bucket keyed by team
    // NAME alone would see a team graded 85/100 at location 1 and 90/100 at
    // location 2 as two grades under one key and export `teacher (conflicting)`,
    // reporting a teacher's two deliberate grades as a disagreement. A conflict
    // is two different grades for the SAME report, which, with one writer, can
    // only come from a decision an older writer left behind.
    const overlay = fnOf(TD, 'fetchManualTeamGrades');
    assert.match(overlay, /t\.conflict = true;/, 'a same-report disagreement is still flagged');
    assert.match(overlay, /const report =/, 'and the bucket is keyed by REPORT, not by team alone');
    assert.match(code(TD), /hand\.conflict \? 'teacher \(conflicting\)'/);
});

/**
 * RUN the overlay, do not read it.
 *
 * The first version of the tests matched source text, and a mutant that
 * inserted `const report = 'all';` in front of the real line survived every
 * one of them: the text they looked for was still present, and the behaviour
 * was completely reverted. Source assertions cannot see that. The harness lifts the
 * function and drives it against fake decisions.
 */
async function runOverlay(decisions) {
    const body = fnOf(TD, 'fetchManualTeamGrades');
    const inner = body.slice(body.indexOf('{') + 1, body.lastIndexOf('}'));
    const firebase = {
        apps: [{}],
        firestore: () => ({
            collection: () => ({
                get: async () => ({ docs: decisions.map((d) => ({ data: () => d })) }),
            }),
        }),
        // The reader now drops decisions stamped by ANOTHER teacher;
        // fixture rows carry no teacherUid (legacy shape), so they all stay
        // visible, which is itself part of the contract under test.
        auth: () => ({ currentUser: { uid: 'teacher-uid-1' } }),
    };
    // eslint-disable-next-line no-new-func
    const fn = new Function('firebase', 'console', 'Map', 'Set',
        `return (async () => { ${inner} })();`);
    return fn(firebase, { warn() {} }, Map, Set);
}

test('a team graded at TWO LOCATIONS reports both grades, and no conflict', async () => {
    const byTeam = await runOverlay([
        { team: 'Rovers', grade: '85/100', scenarioId: 'hvac1', locationIndex: 0, gradedBy: 'a@s.gr' },
        { team: 'Rovers', grade: '85/100', scenarioId: 'hvac1', locationIndex: 0, gradedBy: 'a@s.gr' },
        { team: 'Rovers', grade: '90/100', scenarioId: 'hvac1', locationIndex: 1, gradedBy: 'a@s.gr' },
    ]);
    const t = byTeam.get('Rovers');
    assert.equal(t.conflict, false, 'two locations is normal teaching, not a disagreement');
    assert.equal(t.reportCount, 2);
    assert.equal(t.grade, '85/100; 90/100', 'both grades must reach the CSV');
});

test('two different grades for the SAME report is still a conflict', async () => {
    const byTeam = await runOverlay([
        { team: 'Rovers', grade: '85/100', scenarioId: 'hvac1', locationIndex: 0 },
        { team: 'Rovers', grade: 'A+', scenarioId: 'hvac1', locationIndex: 0 },
    ]);
    assert.equal(byTeam.get('Rovers').conflict, true);
});

test('one report is byte-identical to before the change', async () => {
    // The common case must not move. A single graded report exports exactly
    // the string it always did.
    const byTeam = await runOverlay([
        { team: 'Rovers', grade: '85/100', scenarioId: 'hvac1', locationIndex: 0, gradedBy: 'a@s.gr' },
        { team: 'Rovers', grade: '85/100', scenarioId: 'hvac1', locationIndex: 0, gradedBy: 'a@s.gr' },
    ]);
    const t = byTeam.get('Rovers');
    assert.equal(t.grade, '85/100');
    assert.equal(t.reportCount, 1);
    assert.equal(t.conflict, false);
    assert.equal(t.gradedBy, 'a@s.gr');
});

test('legacy decisions with no report key keep their OLD behaviour', async () => {
    // Older docs carry no scenarioId/locationIndex. Keyed on the grade, so
    // two different grades stay two entries and nothing is lost — but they
    // cannot be told apart by report, which is exactly the old situation.
    const byTeam = await runOverlay([
        { team: 'Rovers', grade: '85/100' },
        { team: 'Rovers', grade: '90/100' },
    ]);
    const t = byTeam.get('Rovers');
    assert.equal(t.reportCount, 2, 'both survive rather than one overwriting the other');
    assert.equal(t.grade, '85/100; 90/100');
});

test('a rubric-only decision with no grade is still not a grade', async () => {
    const byTeam = await runOverlay([{ team: 'Rovers', rubric: { x: 1 } }]);
    assert.equal(byTeam.size, 0);
});

test('a team graded at several locations is not called a conflict', () => {
    // The defect itself. Both grades are reported, and the source says how
    // many reports they came from instead of implying an error.
    const body = code(TD);
    assert.match(body, /hand\.reportCount > 1 \? `teacher \(\$\{hand\.reportCount\} reports\)`/);
    const overlay = fnOf(TD, 'fetchManualTeamGrades');
    assert.match(overlay, /grades\.join\('; '\)/, 'every grade must reach the CSV, not just one');
});

test('decisions written before the fix still bucket safely', () => {
    // Old decisions carry no scenarioId/locationIndex. They fall back to the
    // GRADE as the report key, which cannot merge two different grades — so
    // historical data keeps exactly its old behaviour instead of silently
    // collapsing into one bucket and losing a grade.
    const overlay = fnOf(TD, 'fetchManualTeamGrades');
    assert.match(overlay, /`legacy::\$\{d\.grade\}`/);
    assert.match(overlay, /d\.scenarioId != null && d\.locationIndex != null/);
});

test('the hub WRITES the report key, or the reader has nothing to key on', () => {
    // Both halves in one change. The reader's fallback is safe but degrades to
    // the old behaviour; only the writer makes new decisions addressable.
    assert.match(code(HUB), /scenarioId: group\.scenarioId \|\| null/);
    assert.match(code(HUB), /locationIndex: \(typeof group\.locationIndex === 'number'\)/);
    // And the grading group must carry them, since the writer reads that object.
    assert.match(code(HUB), /scenarioId: g\.scenarioId \|\| null/);
});

test('the teacher\'s free-text grade does not overwrite the 1-20 column', () => {
    // The hub accepts free text ("17/20", "85/100", "B"). Coercing that into
    // a column headed 1-20 would put two scales under one heading; a separate
    // column keeps the hand-entered value present AND distinguishable.
    assert.match(HUB, /Enter one grade for the whole team \(for example 17\/20 or 85\/100\)/);
    const body = code(TD);
    assert.match(body, /'Engagement Score', 'Final Grade \(1-20\)', 'Grade Level', 'Teacher Grade', 'Grade Source', 'Graded By'/);
});

test('a failed read of the hand-entered grades is told, and never an empty answer', async () => {
    // With none in hand the file called a team its teacher had graded "auto".
    const run = (firebase) => loadFn(TD, 'fetchManualTeamGrades', { firebase, window: {}, console: { warn() {} } })();
    const refused = { collection: () => ({ get: async () => { throw new Error('refused'); } }) };
    await assert.rejects(run({ apps: [{}], firestore: () => refused, auth: () => ({ currentUser: null }) }), /refused/);
    assert.equal((await run({ apps: [] })).size, 0, 'no Firebase on the page: there are none to read');
});

test('a team name with a quote and a comma is one cell, as the team typed it', async () => {
    // Team names are student-controlled. The real exportGrades, over one team
    // whose name carries both: in the CSV that the file was, a name could end
    // its cell and shift the columns after it.
    const teamName = 'Team "A", the best';
    let file = null;
    const exportGrades = loadFn(TD, 'exportGrades', {
        scoredSessions: (all) => all,
        gatherAllSessionData: async () => [],
        fetchManualTeamGrades: async () => new Map(),
        computeTeamGradeMetrics: () => [{
            teamName, sessionCount: 2, participantCount: 4, submissionCount: 3,
            completionPct: 75, writingScore: 12.5, engagementScore: 9, grade: 14,
        }],
        getGradeLabel: () => 'Good',
        tdT: (key) => key,
        window: { MARSVET_downloadDiscontinuityRegister() {} },
        MV: loadXlsxMV((saved) => { file = saved; }),
    });
    await exportGrades();
    const c = cellsOf(file.bytes);
    assert.deepEqual('ABCDEFGHIJKL'.split('').map((col) => c[col + 2]),
        [teamName, 2, 4, 3, 75, 12.5, 9, 14, 'Good', undefined, 'auto', undefined]);
});
