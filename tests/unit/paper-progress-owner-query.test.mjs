/**
 * Every paperProgress QUERY carries the owner clause, because the rule denies a
 * list without one.
 *
 * The doc id is owner-keyed ({uid}__{classId}). A single rule for both read verbs,
 *
 *     allow read: if isTeacher()
 *       && (!docId.matches('.*__.*') || docId.split('__')[0] == request.auth.uid);
 *
 * would fail on a QUERY: there is no document id, `docId` is null,
 * `docId.matches(...)` RAISES instead of returning false, and a rule that raises
 * denies ("evaluation error ... for 'list' ... Null value error"), for every teacher
 * including those that filter by owner. Nothing would look broken, because all three
 * callers catch and fall back to an empty list:
 *   - leaderboard-system._fetchPaperTeamEntries: PAPER teams would disappear from
 *     the published standings (half the study's classes) with only a console warning;
 *   - hub.html's two research exports: the paper_progress table would ship empty;
 *   - the analysis dataset's attendance join: no paper attendance.
 * Single-document reads would keep working, which is why rules tests that read by id
 * cannot catch it.
 *
 * The rule is split into `get` (checks the id) and `list` (checks the document's own
 * teacherUid). Rules are not filters, so every caller has to carry the owner clause
 * in the query itself, which is what this file pins. The rule behaviour is pinned in
 * tests/firestore-rules/paper-progress.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const HUB = hubSource();
const LEADER = read('ar-app/js/leaderboard-system.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const RULES = read('firestore.rules');

/**
 * Every `collection('paperProgress')` read in a file, with what follows it.
 *
 * Comments are stripped first. The prose above quotes the offending call, and
 * without the stripping the scanner reports that explanation as an offending caller.
 */
function reads(src) {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\n)\s*\/\/[^\n]*/g, '$1');
    const out = [];
    const needle = "collection('paperProgress')";
    for (let i = code.indexOf(needle); i !== -1; i = code.indexOf(needle, i + 1)) {
        out.push(code.slice(i, i + 160));
    }
    return out;
}

test('the rule distinguishes get from list', () => {
    // The fix itself. A single `allow read` here is the bug returning: the
    // id-based clause cannot be evaluated for a query.
    const at = RULES.indexOf('match /paperProgress/{docId}');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    assert.match(block, /allow get:/, 'single-document reads check the id');
    assert.match(block, /allow list:.*resource\.data\.teacherUid == request\.auth\.uid/s,
        'queries check the owner stamp, which a query CAN evaluate');
    assert.ok(!/allow read\s*:/.test(block),
        'a combined `read` puts the id-dereferencing clause back on the query path');
});

test('the list clause never dereferences docId', () => {
    // The precise mechanism: docId is null on a list, and any method call on
    // null raises. Reintroducing docId here would deny every query again.
    const at = RULES.indexOf('match /paperProgress/{docId}');
    const block = RULES.slice(at, RULES.indexOf('\n    }', at));
    const listAt = block.indexOf('allow list:');
    const listClause = block.slice(listAt, block.indexOf(';', listAt));
    assert.ok(!/docId/.test(listClause), 'the list rule must not touch docId');
});

test('the leaderboard queries its own logs', () => {
    // The leaderboard is the caller a student notices: without it, paper
    // teams are simply not on the board.
    const found = reads(LEADER);
    assert.ok(found.length > 0, 'the leaderboard still reads the log');
    assert.ok(found.some(r => /\.where\('teacherUid', '==', uid\)/.test(r)),
        'the owner clause has to be in the query');
});

test('both hub exports go through one owner-scoped read', () => {
    // They had a copy each, and both were unfiltered. One helper now, so they
    // cannot drift apart again.
    assert.match(HUB, /async function fetchOwnedPaperProgress\(db\)/);
    const helperAt = HUB.indexOf('async function fetchOwnedPaperProgress(db)');
    const helper = HUB.slice(helperAt, helperAt + 700);
    assert.match(helper, /\.where\('teacherUid', '==', uid\)/);
    assert.match(HUB, /paperProgress: fetchOwnedPaperProgress\(db\)/);
    assert.equal(HUB.split('await readAdminExport(db)').length - 1, 2,
        'both formats use the shared reads');
    for (const r of reads(HUB)) {
        assert.ok(/\.where\(/.test(r) || /\.doc\(/.test(r),
            'no bare collection read may survive: ' + r.slice(0, 80));
    }
});

test('an administrator is told, in both languages, that the paper log is this account\'s alone', () => {
    // The other tables of the export hold every teacher's records. The rules list
    // a paper log to its owner only, so without a word the file reads as complete.
    const list = RULES.slice(RULES.indexOf('match /paperProgress/{docId}')).match(/allow list:[^;]*;/)[0];
    assert.doesNotMatch(list, /Admin/, 'if an administrator may list every log, read them all and drop the notice');

    const I18N = read('ar-app/js/hub-i18n.js');
    const [, en, el] = I18N.match(/'hub\.admin\.export\.paperLog': \{ en: '((?:[^'\\]|\\.)*)',\s*el: '((?:[^'\\]|\\.)*)' \}/);
    assert.match(en, /holds only the classes of your own account/);
    assert.match(el, /μόνο τις τάξεις αυτού του λογαριασμού/);
    const page = read('ar-app/hub.html');
    const note = page.slice(page.indexOf('data-i18n="hub.admin.export.paperLog">'));
    assert.equal(note.slice(note.indexOf('>') + 1, note.indexOf('</p>')).trim(), en.replace(/\\'/g, "'"));

    const TD = read('ar-app/js/pages/analytics-dashboard/controller.js');
    const lines = TD.match(/'td\.research\.paperLog': '[^\n]*/g);
    assert.equal(lines.length, 2, 'English and Greek');
    assert.match(lines[0], /only the classes of your own account/);
    assert.match(lines[1], /μόνο τις τάξεις αυτού του λογαριασμού/);
    assert.match(TD, /<p [^>]*>\$\{tdT\('td\.research\.paperLog'\)\}<\/p>/);
});

test('the analysis export queries its own logs too', () => {
    const found = reads(RAE);
    assert.equal(found.length, 1, 'exactly one query in the module');
    assert.match(found[0], /\.where\('teacherUid', '==', uid\)/);
});

test('an unauthenticated caller reads nothing rather than everything', () => {
    // Falling back to an unfiltered read when there is no uid would be denied
    // anyway, and would look like "the teacher has no paper classes".
    const at = RAE.indexOf('async _getPaperProgressDocs()');
    const body = RAE.slice(at, RAE.indexOf('async _paperAttendanceByStudent()'));
    assert.match(body, /if \(!uid\) return \[\];/);
});
