/**
 * The architecture docs cited source line numbers that no longer
 * pointed at the named code.
 *
 * docs/architecture/02-teacher-flow.md, 05-ar-runtime.md, 10-i18n-content.md,
 * 01-student-flow.md, known-unknowns.md and docs/DATA_MODEL.md quote exact
 * lines for symbols in hub.html, dashboard.js, attention-queue.js,
 * scene-viewer.html, hub-i18n.js, research-questionnaire.html and app.js.
 * Every one checked here had drifted by 60–200 lines (hub.html's
 * `mcSetTeacherPin` cited at 13330, defined at 13589; `startNewSession`
 * cited at 2247, defined at 2309; the resolver table's `hubT` at 4911,
 * defined at 4997; `openARCameraView` at 13581, defined at 13731; and so on),
 * and the file sizes in the maps were 100–300 lines short. A reader
 * following a cite landed on unrelated code. Observed with `grep -n` for
 * each symbol against the cited number.
 *
 * Fixed by replacing the stale line numbers with the symbol or section the
 * docs already name (which cannot rot) and rounding the file sizes. The test
 * file checks each cite it lists: if the doc still attaches a line number to
 * the symbol, that source line must contain the symbol; if the number was
 * dropped, the symbol must still be cited. Cites are grouped per source
 * file so a future regression names the file that moved.
 *
 * NOT changed: the many other line cites in the same docs that were not
 * individually verified as stale — the change replaces only the ones that
 * were, and the docs remain maps, with the code authoritative.
 *
 * Fails against the unmodified tree: cases 1 through 5 (5 of 6).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const DOCS = {
    teacher: read('docs/architecture/02-teacher-flow.md'),
    ar: read('docs/architecture/05-ar-runtime.md'),
    i18n: read('docs/architecture/10-i18n-content.md'),
    student: read('docs/architecture/01-student-flow.md'),
    unknowns: read('docs/architecture/known-unknowns.md'),
    data: read('docs/DATA_MODEL.md'),
};
const SRC = {};
const src = (rel) => (SRC[rel] ??= read(rel).split('\n'));

/**
 * `cite` matches the doc's NUMBERED form and captures the line; `mention`
 * is how the symbol reads once the number is gone; `anchor` must be on the
 * cited source line.
 */
function check(doc, { cite, mention, file, anchor }) {
    assert.ok(doc.includes(mention), `the doc no longer mentions ${mention}`);
    const m = doc.match(cite);
    if (!m) return; // number dropped — nothing to rot
    const line = src(file)[Number(m[1]) - 1] || '';
    assert.ok(line.includes(anchor),
        `doc cites ${file} line ${m[1]} for ${mention}, but that line is: ${line.trim().slice(0, 60)}`);
}

test('case 1: 02-teacher-flow.md hub.html cites point at the named symbols', () => {
    const file = 'ar-app/hub.html';
    for (const c of [
        { cite: /`window\.mcSetTeacherPin` \(`ar-app\/hub\.html` (\d+)\)/, mention: '`window.mcSetTeacherPin`', anchor: 'mcSetTeacherPin' },
        { cite: /`mcLoadTeacherPinStatus` \((\d+)\)/, mention: '`mcLoadTeacherPinStatus`', anchor: 'mcLoadTeacherPinStatus' },
        { cite: /`makeAdmin\(\)` \(`ar-app\/hub\.html` (\d+)\)/, mention: '`makeAdmin()`', anchor: 'function makeAdmin' },
        { cite: /\(`revokeTeacher`, (\d+)\)/, mention: '`revokeTeacher`', anchor: 'function revokeTeacher' },
        { cite: /`loadTeacherList` \((\d+)\)/, mention: '`loadTeacherList`', anchor: 'function loadTeacherList' },
        { cite: /`loadPendingTeachers` \((\d+)\)/, mention: '`loadPendingTeachers`', anchor: 'function loadPendingTeachers' },
        { cite: /`ar-app\/hub\.html` (\d+), and `isDesignatedAdmin\(\)`/, mention: '`isDesignatedAdmin()`', anchor: 'MARSVET_isDesignatedAdmin' },
        { cite: /script tag (\d+), mounted at/, mention: 'attention-queue', anchor: 'attention-queue.js' },
    ]) check(DOCS.teacher, { ...c, file });
});

test('case 2: 02-teacher-flow.md dashboard and attention-queue cites point at the named symbols', () => {
    for (const c of [
        { cite: /`startNewSession` (\d+) —/, mention: '`startNewSession`', file: 'ar-app/teacher-dashboard/dashboard.js', anchor: 'startNewSession()' },
        { cite: /`_realTeamId` \((\d+)\)/, mention: '`_realTeamId`', file: 'ar-app/teacher-dashboard/dashboard.js', anchor: '_realTeamId(' },
        { cite: /`sendMessageToGroup` \((\d+)\) writes/, mention: '`sendMessageToGroup`', file: 'ar-app/teacher-dashboard/dashboard.js', anchor: 'sendMessageToGroup(groupId' },
        { cite: /\(`renderCEFRPanel`, (\d+)\)/, mention: '`renderCEFRPanel`', file: 'ar-app/teacher-dashboard/dashboard.js', anchor: 'renderCEFRPanel()' },
        { cite: /`writeHintDoc` \((\d+)\) →/, mention: '`writeHintDoc`', file: 'ar-app/teacher-dashboard/attention-queue.js', anchor: 'function writeHintDoc' },
        { cite: /`openHubSection` \((\d+)\), which/, mention: '`openHubSection`', file: 'ar-app/teacher-dashboard/attention-queue.js', anchor: 'function openHubSection' },
        { cite: /\(`waitForTeacherScope`, (\d+)\)/, mention: '`waitForTeacherScope`', file: 'ar-app/teacher-dashboard/attention-queue.js', anchor: 'waitForTeacherScope' },
    ]) check(DOCS.teacher, c);
});

test('case 3: 05-ar-runtime.md places offline-manager.js where scene-viewer.html loads it', () => {
    check(DOCS.ar, {
        cite: /`ar-app\/js\/offline-manager\.js` loads at the foot \(line (\d+)\)/,
        mention: '`ar-app/js/offline-manager.js` loads at the foot',
        file: 'ar-app/scene-viewer.html', anchor: 'offline-manager.js',
    });
    // The "last script tag" wording must stay true.
    const tags = src('ar-app/scene-viewer.html').filter((l) => /<script src=/.test(l));
    assert.match(tags[tags.length - 1], /offline-manager\.js/, 'offline-manager.js is no longer the last script tag');
});

test('case 4: 10-i18n-content.md resolver cites point at the i18nT definitions and wrappers', () => {
    for (const c of [
        { cite: /`ar-app\/js\/hub-i18n\.js:(\d+)`/, mention: '`ar-app/js/hub-i18n.js`', file: 'ar-app/js/hub-i18n.js', anchor: 'window.i18nT = ' },
        { cite: /`ar-app\/research-questionnaire\.html:(\d+)`/, mention: '`ar-app/research-questionnaire.html`', file: 'ar-app/research-questionnaire.html', anchor: 'window.i18nT = ' },
        { cite: /`hubT\(key, fallback\)` \(`:(\d+)`\)/, mention: '`hubT(key, fallback)`', file: 'ar-app/hub.html', anchor: 'function hubT' },
        { cite: /`subjT`\s*\(`:(\d+)`\)/, mention: '`subjT`', file: 'ar-app/hub.html', anchor: 'function subjT' },
        { cite: /`sbT` \(`:(\d+)`\)/, mention: '`sbT`', file: 'ar-app/hub.html', anchor: 'function sbT' },
    ]) check(DOCS.i18n, c);
    // Every resolver the table names must exist where it says.
    for (const rel of ['ar-app/app.js', 'ar-app/js/hub-i18n.js', 'ar-app/scene-viewer.html', 'ar-app/research-questionnaire.html']) {
        assert.ok(src(rel).some((l) => l.includes('window.i18nT = ')), `${rel} no longer defines window.i18nT`);
    }
});

test('case 5: student-flow, known-unknowns and DATA_MODEL cites point at the named code', () => {
    check(DOCS.student, { cite: /`openARCameraView\(\)` \(app\.js:(\d+)\)/, mention: '`openARCameraView()`', file: 'ar-app/app.js', anchor: 'function openARCameraView' });
    check(DOCS.student, { cite: /`launchARMarkerScanner\(\)`\s*\(app\.js:(\d+)\)/, mention: '`launchARMarkerScanner()`', file: 'ar-app/app.js', anchor: 'function launchARMarkerScanner' });
    check(DOCS.unknowns, { cite: /generateCaseMats \(ar-app\/hub\.html (\d+) onward\)/, mention: 'generateCaseMats', file: 'ar-app/hub.html', anchor: 'function generateCaseMats' });
    check(DOCS.unknowns, { cite: /loadDemoData, ar-app\/teacher-dashboard\/dashboard\.js (\d+)\)/, mention: 'loadDemoData', file: 'ar-app/teacher-dashboard/dashboard.js', anchor: 'loadDemoData()' });
    check(DOCS.unknowns, { cite: /substitutions in hub\.html:(\d+);/, mention: '`deAR`', file: 'ar-app/hub.html', anchor: 'const deAR' });
    check(DOCS.data, { cite: /`ar-app\/hub\.html` line (\d+); `teacher-dashboard\/dashboard\.js` line \d+ mirrors it/, mention: "`'session_' + liveStartTimeMs`", file: 'ar-app/hub.html', anchor: "'session_' +" });
    check(DOCS.data, { cite: /`ar-app\/hub\.html` line \d+; `teacher-dashboard\/dashboard\.js` line (\d+) mirrors it/, mention: "`'session_' + liveStartTimeMs`", file: 'ar-app/teacher-dashboard/dashboard.js', anchor: "'session_' +" });
    check(DOCS.data, { cite: /initialised `\[\]` \(hub\.html line (\d+), dashboard\.js line \d+\)/, mention: '| `submissions` | array |', file: 'ar-app/hub.html', anchor: 'submissions: []' });
    check(DOCS.data, { cite: /initialised `\[\]` \(hub\.html line \d+, dashboard\.js line (\d+)\)/, mention: '| `submissions` | array |', file: 'ar-app/teacher-dashboard/dashboard.js', anchor: 'submissions: []' });
});

test('case 6: the rounded file sizes in the maps are within 10% of the tree', () => {
    const size = (rel) => src(rel).length;
    for (const [doc, re, rel] of [
        [DOCS.teacher, /`ar-app\/hub\.html` \(~?([\d,]+) lines/, 'ar-app/hub.html'],
        [DOCS.teacher, /`dashboard\.js` \(~?([\d,]+)\)/, 'ar-app/teacher-dashboard/dashboard.js'],
        [DOCS.teacher, /`ar-app\/teacher-dashboard\/attention-queue\.js` \(~?([\d,]+)\)/, 'ar-app/teacher-dashboard/attention-queue.js'],
        [DOCS.ar, /^~?([\d,]+) lines\. Head loads/m, 'ar-app/scene-viewer.html'],
    ]) {
        const m = doc.match(re);
        assert.ok(m, `size claim for ${rel} moved`);
        const claimed = Number(m[1].replace(/,/g, ''));
        assert.ok(Math.abs(claimed - size(rel)) / size(rel) <= 0.1,
            `${rel} is ${size(rel)} lines; the doc says ${m[1]}`);
    }
});
