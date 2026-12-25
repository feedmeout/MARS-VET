/**
 * The student's progress page after several weeks of lessons.
 *
 * Found by following one class through six stories (25 Dec 2026):
 *
 *   - The Feedback tab showed the three newest grades alone. A story has two reports, so a
 *     team's fourth graded report of the term pushed the first off the page, and no other page
 *     shows a student their marks: of twelve graded reports nine could not be read.
 *   - The Journey listed the stories that the phone itself had finished, then those that only
 *     the team's record knew (a week the student missed, or did on another phone). "Chapter 3"
 *     was the second week's story, after the sixth's.
 *   - A team whose lesson ended with one of a story's two reports handed in read "0 Words Written"
 *     above a Journey that offered that very report.
 *
 * The test runs the page's own loadStudentData with a stand-in for the database and the
 * leaderboard module, and reads what it hands to the two lists.
 *
 * Fails against the unmodified tree: 4 of 5 (the last test passes both ways).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoSource, loadFn } from './source.mjs';

const progress = repoSource('ar-app/js/pages/student-progress/progress.js');
const noop = () => {};
const week = (n) => Date.parse('2026-11-20T08:00:00Z') + (n - 1) * 7 * 86400000;

/** The page with `grades` in the database, `local` finished stories on the phone and `team` ones in the record. */
async function open({ grades = [], local = [], team = [], done = [], open: started = [], half = [], demo = null }) {
    const list = {};
    const LB = {
        primeTeamSubmissionTruth: async () => {},
        getLocalSessionMetrics: () => local.map((n) => ({ scenarioId: 's' + n, wordCount: 10, timestamp: new Date(week(n)).toISOString() })),
        getTeamSubmissionTruth: () => new Map([...team, ...half].map((n) => ['s' + n, { locationsSubmitted: half.includes(n) ? 1 : 2, wordCount: 10, submittedAt: week(n) }]))
    };
    let chapters = null, words = null;
    const stored = Object.fromEntries(started.map((n) => ['la_session_x' + n,
        JSON.stringify({ session: { scenarioId: 's' + n, startTime: new Date(week(n)).toISOString() } })]));
    const scope = {
        window: { location: { search: '' }, LeaderboardSystem: LB }, console: { log: noop, warn: noop, error: noop },
        safeParseStored: (k, fallback) => (k === 'la_sessions' ? started.map((n) => 'x' + n) : fallback),
        localStorage: { getItem: (k) => (k === 'marsvet-team' ? '{"teamId":"T001"}'
            : k === 'marsvet-completed-scenarios' ? JSON.stringify(done) : stored[k] || null) },
        isProgressDemoMode: () => !!demo, buildProgressDemoData: () => demo,
        document: { getElementById: (id) => (id === 'feedback-list' ? list : { textContent: '', setAttribute: noop }) },
        firebase: { apps: [{}], auth: () => ({ currentUser: {} }), firestore: () => ({ collection: () => ({ where: () => ({
            get: async () => grades.map((d) => ({ data: () => ({ graded: true, ...d }) }))
        }) }) }) },
        tProg: (k, fallback) => fallback, escHtml: String, scenarioTitleForId: String, writingLocationCountFor: () => 2,
        loadTeacherStories: noop, signInRestored: noop, setTimeout: noop, sessionQualityFactor: () => 0,
        updateAchievements: noop, updateCompetencies: (g, n) => { words = n; }, renderChapters: (c) => { chapters = c; }
    };
    scope.renderFeedback = loadFn(progress, 'renderFeedback', scope);
    await loadFn(progress, 'loadStudentData', scope)();
    return { feedback: list.innerHTML, chapters: chapters.map((c) => c.scenario), words };
}

test('every graded report of six weeks is on the Feedback tab, the newest first', async () => {
    const grades = [];
    for (let n = 1; n <= 6; n++) for (const loc of [0, 1]) grades.push({
        scenarioId: 's' + n, locationIndex: loc, grade: `${n}${loc}/100`, feedback: `week ${n}, station ${loc + 1}`,
        gradedAt: { toMillis: () => week(n) + loc }
    });
    const { feedback } = await open({ grades });
    const shown = [...feedback.matchAll(/week (\d), station (\d)/g)].map((m) => m[1] + m[2]);
    assert.deepEqual(shown, ['62', '61', '52', '51', '42', '41', '32', '31', '22', '21', '12', '11']);
});

test('the Journey lists the stories in the order the team did them, wherever each is recorded', async () => {
    // Weeks 1, 3 and 6 on the phone; 2, 4 and 5 (missed, or done on another phone) in the team's record.
    const { chapters } = await open({ local: [1, 3, 6], team: [1, 2, 3, 4, 5, 6] });
    assert.deepEqual(chapters, ['s1', 's2', 's3', 's4', 's5', 's6']);
});

test('a finished story with no date comes after the dated ones, and an open one last', async () => {
    const { chapters } = await open({ local: [3], team: [2], done: ['guest'], open: [1] });
    assert.deepEqual(chapters, ['s2', 's3', 'guest', 's1']);
});

test('the words of a report handed in count while the story is still in progress', async () => {
    // Week 1 finished on the phone; in week 2 the lesson ended after the first report.
    const page = await open({ local: [1], team: [1], half: [2], open: [2] });
    assert.deepEqual(page.chapters, ['s1', 's2']);
    assert.equal(page.words, 20);
    // The same on another phone, which has no record of either story.
    assert.equal((await open({ team: [1], half: [2] })).words, 20);
});

test('the demo keeps the figures of its sample', async () => {
    const demo = { evidence: [{ scenarioId: 's1', wordCount: 182, timestamp: null }], grades: [], completedSet: new Set(), inProgress: [] };
    assert.equal((await open({ half: [2], demo })).words, 182);
});
