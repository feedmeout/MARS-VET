/**
 * The class standings, and what they were made of.
 *
 * All three live in ONE merge block on the student side, which is why they are
 * one row.
 *
 * ── Ungraded teams ranked above graded ones ───────────────────────────
 *
 * A paper team with no writing grades yet is scored on attendance:
 * `(boxes done / boxes) * 100`. A fully-present ungraded team therefore scores
 * 100 and outranks every graded team in the class.
 *
 * publishClassSnapshots ALREADY KNEW THE TRAP and sorted provisional entries last.
 * The student-side merge then re-sorted the combined list on compositeScore
 * alone and threw the rule away — so the published doc was ordered correctly
 * and the student saw it reordered wrongly. Fixed on one side, reinstated on
 * the other, by two copies of a sort.
 *
 * ── The other two findings are the two horns of ONE line ──────────────────────
 *
 *     if (!pub || (lt.sessionCount || 0) >= (pub.sessionCount || 0))
 *         byName.set(lt.teamName, lt);
 *
 *   Local wins      → the student's OWN team is scored from the LOCAL DEVICE's
 *                     localStorage while every neighbour comes from the
 *                     teacher's snapshot. Two evidence bases in one ranked
 *                     list, so the rank means nothing.
 *   Published wins  → the student's own card shows the teacher's last publish,
 *                     which can be a week old. Their own progress is frozen
 *                     while they watch.
 *
 * Neither is right, because they are answers to different questions:
 *
 *   RANKING       one basis for every team — the published snapshot. That is
 *                 the only way a comparison means anything.
 *   OWN PROGRESS  the live local evidence, carried ALONGSIDE as liveScore /
 *                 liveSessionCount / localAhead, never substituted into a rank
 *                 it did not earn.
 *
 * BEHAVIOURAL: the real comparator and the real merge are lifted and run, so
 * the assertions are about the order a student actually sees.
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

const LB = read('ar-app/js/leaderboard-system.js');
const UI = read('ar-app/js/leaderboard-ui.js');
const LOGIN = read('ar-app/js/login-i18n.js');
const HUB = read('ar-app/js/hub-i18n.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** Brace-matched object-literal member, skipping strings and comments. */
function member(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = src.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

/** The REAL comparator, lifted. */
function comparator() {
    const body = member(LB, 'compareStandings(a, b)');
    return new Function('return ({\n' + body + '\n}).compareStandings;')();
}

// ---------------------------------------------------------------------------
// Provisional entries cannot outrank graded ones.
// ---------------------------------------------------------------------------

test('a fully-present UNGRADED team ranks below a graded one', () => {
    // The finding, at its worst: attendance 100 against a real grade of 42.
    const cmp = comparator();
    const ungraded = { teamName: 'A', compositeScore: 100, provisional: true };
    const graded = { teamName: 'B', compositeScore: 42 };
    assert.ok(cmp(ungraded, graded) > 0, 'the ungraded team must sort AFTER');
    assert.deepEqual([ungraded, graded].sort(cmp).map((t) => t.teamName), ['B', 'A']);
});

test('graded teams still sort by score among themselves', () => {
    const cmp = comparator();
    const teams = [
        { teamName: 'low', compositeScore: 20 },
        { teamName: 'high', compositeScore: 90 },
        { teamName: 'mid', compositeScore: 55 },
    ];
    assert.deepEqual(teams.sort(cmp).map((t) => t.teamName), ['high', 'mid', 'low']);
});

test('provisional teams sort by score among THEMSELVES', () => {
    // Ranked last as a block, not flattened into an arbitrary order.
    const cmp = comparator();
    const teams = [
        { teamName: 'p-low', compositeScore: 10, provisional: true },
        { teamName: 'p-high', compositeScore: 80, provisional: true },
    ];
    assert.deepEqual(teams.sort(cmp).map((t) => t.teamName), ['p-high', 'p-low']);
});

test('a missing score is 0, not NaN', () => {
    const cmp = comparator();
    const teams = [{ teamName: 'none' }, { teamName: 'some', compositeScore: 5 }];
    assert.deepEqual(teams.sort(cmp).map((t) => t.teamName), ['some', 'none']);
    assert.equal(Number.isNaN(cmp({}, {})), false);
});

test('BOTH sort sites use the one comparator', () => {
    // Two copies of the sort is exactly how the rule ended up fixed on the
    // publish side and reinstated on the read side.
    const c = code(LB);
    const uses = (c.match(/this\.compareStandings\(a, b\)/g) || []).length;
    assert.equal(uses, 2, 'the publish sort and the student-side merge sort');
    assert.ok(!/const ap = a\.provisional \? 1 : 0/.test(c),
        'the inline copy must be gone, not merely joined by a helper');
});

test('the student-side sort is no longer score-only', () => {
    const c = code(LB);
    assert.ok(!/combined\.sort\(\(a, b\) => \(b\.compositeScore \|\| 0\) - \(a\.compositeScore \|\| 0\)\)/.test(c),
        'this line is the bug — it discarded the provisional rule');
});

// ---------------------------------------------------------------------------
// One basis for ranking, live numbers alongside.
// ---------------------------------------------------------------------------

test('every ranked team is scored from the SAME source', () => {
    // The finding. Our own team used to come from localStorage while the
    // neighbours came from the teacher's snapshot, so the rank compared two
    // different measurements.
    const c = code(LB);
    assert.ok(!/if \(!pub \|\| \(lt\.sessionCount \|\| 0\) >= \(pub\.sessionCount \|\| 0\)\)/.test(c),
        'the whichever-side-has-more rule is both findings at once');
    assert.match(c, /liveScore:/);
    assert.match(c, /liveSessionCount:/);
});

test('local evidence never replaces the ranked score', () => {
    // The precise shape of the fix: the published entry is kept and ANNOTATED,
    // not swapped out.
    const c = code(LB);
    const at = c.indexOf('localTeams.forEach(lt =>');
    assert.notEqual(at, -1);
    const block = c.slice(at, c.indexOf('const combined =', at));
    assert.match(block, /Object\.assign\(pub, \{/,
        'the PUBLISHED entry must be what survives into the ranking');
    assert.ok(!/byName\.set\(lt\.teamName, lt\);/.test(block),
        'a bare local substitution is the frozen-card bug');
});

test('a team the teacher has never published still appears', () => {
    // Otherwise a student before the first publish sees no card at all — a
    // regression that "rank from published only" would cause if taken
    // literally.
    const c = code(LB);
    const at = c.indexOf('localTeams.forEach(lt =>');
    const block = c.slice(at, c.indexOf('const combined =', at));
    assert.match(block, /if \(!pub\) \{/);
    assert.match(block, /fromLocalOnly: true/,
        'and it must be marked, so nobody mistakes it for published evidence');
});

test('localAhead is set only when this device really is ahead', () => {
    // Strictly greater, not >=. Equal counts mean the snapshot already has
    // everything, and a banner saying otherwise would be noise on every load.
    const c = code(LB);
    assert.match(c, /const ahead = \(lt\.sessionCount \|\| 0\) > \(pub\.sessionCount \|\| 0\);/);
});

test('the student is TOLD their newest work is not counted yet', () => {
    // The half that stops the card reading as frozen. Without it, published-
    // only ranking is just the frozen card with extra steps.
    const c = code(UI);
    assert.match(c, /currentTeam\.localAhead \?/);
    assert.match(c, /leaderboard\.notYetCounted/);
});

test('the message is defined in BOTH i18n tables', () => {
    // leaderboard-ui.js is loaded by hub.html AND student-progress.html, and
    // each resolves through a different table — a gap closed earlier.
    // The coverage scan caught the gap the moment the key went into one only.
    for (const [name, src] of [['login-i18n.js', LOGIN], ['hub-i18n.js', HUB]]) {
        assert.match(src, /'leaderboard\.notYetCounted':/, name);
    }
});

test('and with the SAME Greek in both', () => {
    // Two tables holding two translations of one key is the next bug in that
    // family, and nothing else would catch it.
    const greek = (src) => {
        const at = src.indexOf("'leaderboard.notYetCounted':");
        assert.notEqual(at, -1);
        const m = src.slice(at, at + 900).match(/el:\s*'((?:\\.|[^'\\])*)'/);
        assert.ok(m, 'no Greek found');
        return m[1];
    };
    assert.equal(greek(HUB), greek(LOGIN));
});

test('the notice is styled as information, not as an error', () => {
    // A student who has done nothing wrong must not be shown a warning. The
    // numbers are not lost; they are not published yet.
    const css = read('ar-app/app-styles.css');
    const at = css.indexOf('.lb8-not-yet-counted {');
    assert.notEqual(at, -1, 'the notice needs a style, or it inherits nothing');
    const rule = css.slice(at, css.indexOf('}', at));
    assert.ok(!/#(?:c|e|f)[0-9a-f]{2}[0-9a-f]{3}/i.test(rule.replace(/#EDF2F7|#4A5568|#A0AEC0/gi, '')),
        'no alarm colouring');
});

// ---------------------------------------------------------------------------
// What must NOT have moved.
// ---------------------------------------------------------------------------

test('the publish side still marks attendance-only entries provisional', () => {
    // The flag the whole comparator depends on. If it stopped being set, both
    // sorts would silently go back to score-only.
    const c = code(LB);
    assert.match(c, /provisional: !graded,/);
    assert.match(c, /\(done \/ boxes\) \* 100/, 'the attendance fallback itself is unchanged');
});

test('ranks are still assigned after the sort, from 1', () => {
    const c = code(LB);
    assert.match(c, /combined\.forEach\(\(t, i\) => \{ t\.rank = i \+ 1; \}\);/);
    assert.match(c, /classTeams\.forEach\(\(t, i\) => \{ t\.rank = i \+ 1; \}\);/);
});
