/**
 * "Export payload leaks the blind condition."
 *
 * The finding is moot if the fix removed the button. It is moot, and the suite is the
 * verification plus the guard that keeps it true.
 *
 * WHAT WAS TRUE. The student "Export Responses" button dumped a raw JSON blob
 * carrying `condition: 'AR_ASYMMETRIC'` — the participant's own blind
 * experimental arm, handed to the participant. The fix removed the button.
 *
 * WHY THE EXISTING BUTTON GUARD IS NOT ENOUGH. It pins the button and the method
 * BY NAME (`exportResponses`, `completion.exportResponses`). A future export
 * called anything else would sail past it and reintroduce exactly the same leak.
 * The finding is about the PAYLOAD, so the guard here is name-independent: no student
 * surface ships a download at all, and the one export a student page does load
 * carries no arm column.
 *
 * WHAT THE CHECK FOUND, since "moot" should be demonstrated rather than
 * assumed: `leaderboard-system.js` DOES contain a CSV download, and
 * `student-progress.html` DOES load it. Two things make it harmless, and both
 * are asserted rather than trusted — the Export CSV control renders only in
 * the TEACHER dashboard markup, and the CSV's column list has no condition,
 * arm, or group field in it.
 *
 * NON-VACUITY. A "nothing matches" scan is worth nothing unless it can be
 * shown to match something. Every scan below is run against a deliberately
 * leaky fixture first, and must flag it.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

// Every page a STUDENT can reach. Teacher surfaces (hub.html, the dashboards)
// are excluded on purpose — a teacher exporting condition data is the study
// working, not a leak.
const STUDENT_PAGES = [
    'ar-app/index.html',
    'ar-app/student-login.html',
    'ar-app/student-progress.html',
    'ar-app/scene-viewer.html',
    'ar-app/paper-survey.html',
];

/** Download primitives — the shape of "the page hands the user a file". */
const DOWNLOAD_PATTERNS = [
    /createObjectURL\s*\(/,
    /new\s+Blob\s*\(/,
    /\bdownload\s*=/,
    /\.download\s*=/,
];

const hasDownload = (src) => DOWNLOAD_PATTERNS.some((re) => re.test(src));

/** Column/field names that would name the blind arm. */
const ARM_FIELD = /\b(condition|experimentalCondition|studyArm|arm|conditionGroup)\b/i;

// ---------------------------------------------------------------------------
// The scans have teeth. Asserted FIRST, so a green run below means something.
// ---------------------------------------------------------------------------

test('the download scan flags a leaky page', () => {
    assert.ok(hasDownload(`<a download="responses.json">Export</a>`));
    assert.ok(hasDownload(`const url = URL.createObjectURL(blob);`));
    assert.ok(hasDownload(`const b = new Blob([JSON.stringify(d)]);`));
    assert.ok(hasDownload(`a.download = 'x.csv';`));
    assert.ok(!hasDownload(`<p>Nothing to download here</p>`),
        'and does not fire on the mere word');
});

test('the arm-field scan flags a leaky column list', () => {
    assert.match("['Team', 'Condition', 'Score']", ARM_FIELD);
    assert.match("condition: this.condition,", ARM_FIELD);
    assert.match("studyArm: arm,", ARM_FIELD);
    assert.ok(!ARM_FIELD.test("['Rank', 'Team Name', 'Composite Score']"),
        'and stays quiet on a clean list');
});

// ---------------------------------------------------------------------------
// No student surface hands the student a file.
// ---------------------------------------------------------------------------

test('no student page ships a download at all', () => {
    for (const rel of STUDENT_PAGES) {
        if (!existsSync(resolve(repo, rel))) continue;   // page retired — nothing to leak
        assert.ok(!hasDownload(read(rel)),
            `${rel} can hand the student a file — check what is in it`);
    }
});

test('the export button is still gone, by name and by label', () => {
    // Overlaps owner-removals.test.mjs deliberately: that file guards the
    // REMOVAL, the suite here guards the payload class. Losing either would leave
    // the other looking sufficient.
    const html = read('ar-app/index.html');
    assert.ok(!html.includes('exportResponses'));
    assert.ok(!read('ar-app/app.js').includes('exportResponses'));
});

test('app.js builds no research payload for the student to take away', () => {
    // The specific shape the fix removed: a serialised object carrying the arm.
    const app = read('ar-app/app.js');
    assert.ok(!/JSON\.stringify\([^)]*condition/i.test(app),
        'nothing in the student app may serialise the condition into a blob');
});

// ---------------------------------------------------------------------------
// The one export a student page DOES load.
// ---------------------------------------------------------------------------

test('the leaderboard CSV carries no arm column', () => {
    // leaderboard-system.js has a real CSV download and student-progress.html
    // loads it, so "the button is gone" is not the whole answer.
    const lb = read('ar-app/js/leaderboard-system.js');
    const at = lb.indexOf('const headers = [');
    assert.notEqual(at, -1, 'the CSV header list moved — re-verify this row');
    const headers = lb.slice(at, lb.indexOf('];', at));
    assert.ok(!ARM_FIELD.test(headers),
        'the student-loadable CSV must not name the experimental arm:\n' + headers);
});

test('and none of its rows read a condition off the team', () => {
    // Headers alone are not proof — a column could be labelled innocently and
    // filled with the arm.
    const lb = read('ar-app/js/leaderboard-system.js');
    const at = lb.indexOf('const rows = teams.map(team => [');
    assert.notEqual(at, -1);
    const rows = lb.slice(at, lb.indexOf('];', at));
    assert.ok(!/team\.condition|breakdown\.condition|\.studyArm/i.test(rows),
        'a row cell must not pull the arm in under another name:\n' + rows);
});

test('the Export CSV control is TEACHER markup, not student markup', () => {
    // The reason the download is unreachable for a student in the first place.
    const ui = read('ar-app/js/leaderboard-ui.js');
    const at = ui.indexOf('LeaderboardUI.exportCSV()');
    assert.notEqual(at, -1, 'the control moved — re-verify which view renders it');
    const before = ui.slice(Math.max(0, at - 4000), at);
    const teacherAt = before.lastIndexOf('lb8-teacher');
    const studentAt = before.lastIndexOf('lb8-student');
    assert.ok(teacherAt > studentAt,
        'Export CSV must render inside the teacher dashboard block');
});

test('the student dashboard renders no export control', () => {
    const ui = read('ar-app/js/leaderboard-ui.js');
    const at = ui.indexOf('lb8-student');
    assert.notEqual(at, -1);
    // The student block runs to the next top-level render; 6k chars covers it
    // and stops well before the teacher markup.
    const block = ui.slice(at, at + 6000);
    assert.ok(!/exportCSV\(\)/.test(block),
        'no export control may appear in the student dashboard');
});

// ---------------------------------------------------------------------------
// The condition still reaches the student's CLIENT — that is by design, and
// worth stating so nobody "fixes" it.
// ---------------------------------------------------------------------------

test('the app still KNOWS the condition — the row is about export, not memory', () => {
    // ConditionSystem must keep working: the arm decides which scenario
    // variant renders. The finding is that the student must not be handed a FILE
    // naming it, not that the client may never hold it.
    assert.ok(existsSync(resolve(repo, 'ar-app/js/condition-system.js')),
        'condition-system.js is load-bearing — this row must not have removed it');
    assert.match(read('ar-app/js/condition-system.js'), /setCondition/);
});
