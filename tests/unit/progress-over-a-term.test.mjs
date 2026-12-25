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
 *
 * The test runs the page's own loadStudentData with a stand-in for the database and the
 * leaderboard module, and reads what it hands to the two lists.
 *
 * Fails against the unmodified tree: 3 of 3.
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
async function open({ grades = [], local = [], team = [], done = [], open: started = [] }) {
    const list = {};
    const LB = {
        primeTeamSubmissionTruth: async () => {},
        getLocalSessionMetrics: () => local.map((n) => ({ scenarioId: 's' + n, wordCount: 10, timestamp: new Date(week(n)).toISOString() })),
        getTeamSubmissionTruth: () => new Map(team.map((n) => ['s' + n, { locationsSubmitted: 2, wordCount: 10, submittedAt: week(n) }]))
    };
    let chapters = null;
    const stored = Object.fromEntries(started.map((n) => ['la_session_x' + n,
        JSON.stringify({ session: { scenarioId: 's' + n, startTime: new Date(week(n)).toISOString() } })]));
    const scope = {
        window: { location: { search: '' }, LeaderboardSystem: LB }, console: { log: noop, warn: noop, error: noop },
        safeParseStored: (k, fallback) => (k === 'la_sessions' ? started.map((n) => 'x' + n) : fallback),
        localStorage: { getItem: (k) => (k === 'marsvet-team' ? '{"teamId":"T001"}'
            : k === 'marsvet-completed-scenarios' ? JSON.stringify(done) : stored[k] || null) },
        isProgressDemoMode: () => false,
        document: { getElementById: (id) => (id === 'feedback-list' ? list : { textContent: '', setAttribute: noop }) },
        firebase: { apps: [{}], auth: () => ({ currentUser: {} }), firestore: () => ({ collection: () => ({ where: () => ({
            get: async () => grades.map((d) => ({ data: () => ({ graded: true, ...d }) }))
        }) }) }) },
        tProg: (k, fallback) => fallback, escHtml: String, scenarioTitleForId: String, writingLocationCountFor: () => 2,
        loadTeacherStories: noop, signInRestored: noop, setTimeout: noop, sessionQualityFactor: () => 0,
        updateAchievements: noop, updateCompetencies: noop, renderChapters: (c) => { chapters = c; }
    };
    scope.renderFeedback = loadFn(progress, 'renderFeedback', scope);
    await loadFn(progress, 'loadStudentData', scope)();
    return { feedback: list.innerHTML, chapters: chapters.map((c) => c.scenario) };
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
