/**
 * Every paperProgress QUERY had been denied since the fix, silently.
 *
 * The fix made the doc id owner-keyed ({uid}__{classId}) and wrote one rule for
 * both read verbs:
 *
 *     allow read: if isTeacher()
 *       && (!docId.matches('.*__.*') || docId.split('__')[0] == request.auth.uid);
 *
 * On a QUERY there is no document id. `docId` is null, `docId.matches(...)`
 * RAISES rather than returning false, and a rule that raises denies. So every
 * list against /paperProgress failed for every teacher — including the ones
 * that already filtered by owner. Measured against the emulator, the error is
 * "evaluation error at L1176:22 for 'list' ... Null value error".
 *
 * Nothing looked broken, because all three callers catch and fall back to an
 * empty list:
 *   - leaderboard-system._fetchPaperTeamEntries → PAPER teams disappeared
 *     from the published standings (half the study's classes) with only a
 *     console warning;
 *   - hub.html's two research exports → the paper_progress table shipped
 *     empty;
 *   - the analysis dataset's attendance join → no paper attendance.
 * Single-document reads kept working, which is why the rules tests, all of
 * which read by id, stayed green.
 *
 * The rule is now split into `get` (checks the id) and `list` (checks the
 * document's own teacherUid). Rules are not filters, so every caller has to
 * carry the owner clause in the query itself — that is what the test file pins.
 * The rule behaviour is pinned in tests/firestore-rules/paper-progress.test.mjs.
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
const HUB = read('ar-app/hub.html');
const LEADER = read('ar-app/js/leaderboard-system.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const RULES = read('firestore.rules');

/**
 * Every `collection('paperProgress')` read in a file, with what follows it.
 *
 * Comments are stripped first. The prose above quotes the offending call, and
 * without the stripping the scanner reports that explanation as an unfixed caller.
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
    assert.equal(HUB.split('fetchOwnedPaperProgress(db)').length - 1, 3,
        'the definition plus exactly two call sites');
    for (const r of reads(HUB)) {
        assert.ok(/\.where\(/.test(r) || /\.doc\(/.test(r),
            'no bare collection read may survive: ' + r.slice(0, 80));
    }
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
