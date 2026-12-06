/**
 * The demo's teacher view could not build a class, and could not put a
 * student on a team. Two independent defects in one seed block.
 *
 * (a) THE SEEDED TEAM ID JAMMED THE ALLOCATOR. The seed wrote its team as
 *     T900, chosen to sit "out of the way" of real ids. But
 *     TeamManager.syncTeamCounterFromCloud sets the mint counter from a CENSUS
 *     of every T### document in the collection — max + 1 — and
 *     PseudonymisedIds.MAX_TEAMS is 150. The census therefore set nextTeamNum
 *     to 901, and mintTeamId refuses anything above the ceiling on purpose (an
 *     id the research export cannot see is worse than no team). Every "Create
 *     Teams" in demo mode answered "Created 0 of 1 teams. The team ID range is
 *     full", so a visitor who made a class could go no further.
 *
 *     Note what the fix is NOT: raising MAX_TEAMS only moves the trap, because
 *     ANY seed id above the ceiling jams the counter the same way. The seed has
 *     to live inside the allocatable range, so it uses T001 — the id the
 *     allocator would hand out first anyway.
 *
 * (b) THE SEEDED STUDENTS WERE INVISIBLE. hub.html's student lookup may only
 *     ask two scoped questions — `teacherUids array-contains <me>` and
 *     `teacherUids == []` — and the seeded students carried no teacherUids
 *     field at all, so they answered neither. The assignment panel showed "No
 *     students". (The `== []` bucket cannot rescue them: the stand-in compares
 *     with ===, and no array is === to the query's own literal.)
 *
 * BEHAVIOURAL ON PURPOSE. The seed is lifted and RUN against a fake
 * localStorage, then the assertions read the resulting store. Pinning it by
 * pattern-matching the source would have missed the way the first fix for (b)
 * broke: it referenced a constant belonging to the OTHER IIFE in demo-mode.js, so
 * every seed pass threw ReferenceError — and the seed sits inside a try/catch,
 * which swallowed it and left the sandbox database empty. Running it turns that
 * class of mistake into a failure instead of a silent no-op.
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
const DEMO = readFileSync(resolve(repo, 'ar-app', 'js', 'demo-mode.js'), 'utf8');
const IDS = readFileSync(resolve(repo, 'ar-app', 'js', 'pseudonymised-ids.js'), 'utf8');
const TEAMS = readFileSync(resolve(repo, 'ar-app', 'js', 'team-manager.js'), 'utf8');

/** The allocator's real ceiling, read from the module rather than assumed. */
const MAX_TEAMS = (() => {
    const m = /MAX_TEAMS:\s*(\d+)/.exec(IDS);
    assert.ok(m, 'MAX_TEAMS not found in pseudonymised-ids.js — renamed?');
    return parseInt(m[1], 10);
})();

/**
 * Brace-match a block starting at `from`, so the whole `try { … }` comes out
 * with its strings and comments intact.
 */
function blockAt(from) {
    const open = DEMO.indexOf('{', from);
    assert.notEqual(open, -1);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < DEMO.length; i++) {
        const c = DEMO[i], next = DEMO[i + 1];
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
    assert.equal(depth, 0, 'seed block braces did not balance');
    return DEMO.slice(open, i + 1);
}

/** Byte offset of the seeding `try` — the block that writes store.teams. */
function seedTryAt() {
    const anchor = DEMO.indexOf("if (!store.teams)");
    assert.notEqual(anchor, -1, 'the sandbox seed is gone — moved?');
    const tryAt = DEMO.lastIndexOf('try', anchor);
    assert.notEqual(tryAt, -1);
    return tryAt;
}

/** The sandbox-seeding block: the one that writes store.teams / store.students. */
function seedSource() {
    return blockAt(seedTryAt());
}

/**
 * Simple constants declared at the top level of the IIFE that ENCLOSES the
 * seed — the only names outside the block itself that it may legitimately use.
 *
 * The helper is the harness detail that makes the scope test real, and it is worth
 * spelling out because getting it wrong hid the bug once already. The obvious
 * harness passes the uid in as a parameter to new Function — and then the
 * lifted block resolves it no matter where (or whether) the file declares it,
 * so a reference to a constant belonging to the file's OTHER IIFE tests green
 * while the shipped page throws. Lifting the declarations from the enclosing
 * IIFE instead means an out-of-scope name is out of scope here too.
 */
function enclosingConsts() {
    const seed = seedTryAt();
    const iifeAt = DEMO.lastIndexOf('\n(function ()', seed);
    assert.notEqual(iifeAt, -1, 'the seed is not inside an IIFE any more');
    const prelude = DEMO.slice(iifeAt, seed);
    const out = [];
    const re = /^\s{4}var\s+([A-Za-z_$][\w$]*)\s*=\s*('[^']*'|"[^"]*"|-?\d+(?:\.\d+)?)\s*;/gm;
    let m;
    while ((m = re.exec(prelude)) !== null) out.push('var ' + m[1] + ' = ' + m[2] + ';');
    return out.join('\n');
}

/**
 * Run the real seed with a fake localStorage. `prior` is whatever '__fakefs'
 * already holds — the returning-visitor case.
 *
 * ONLY localStorage is injected. Every other name the block uses must come
 * from the block itself or from its own IIFE's constants; anything else throws,
 * which is the point.
 */
function runSeed(prior) {
    const cells = { __fakefs: prior === undefined ? undefined : JSON.stringify(prior) };
    const localStorage = {
        getItem: (k) => (k in cells && cells[k] !== undefined ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; }
    };
    const run = new Function('localStorage', enclosingConsts() + '\n' + seedSource());
    run(localStorage);
    return {
        cells,
        store: JSON.parse(cells.__fakefs || '{}')
    };
}

test('the harness lifts the demo uid from the seed\'s OWN scope', () => {
    // Guards the guard. If enclosingConsts stopped finding the uid, every
    // assertion below would be checking a store built with `undefined` as the
    // teacher — and the scope regression would go undetected again.
    assert.match(enclosingConsts(), /var DEMO_TEACHER_UID = 'fake-teacher-uid';/,
        'the demo uid is not declared in the IIFE that contains the seed');
});

// ---------------------------------------------------------------------------
// The seed runs at all.
// ---------------------------------------------------------------------------

test('the seed actually writes the sandbox database', () => {
    // The regression guard. With a stray reference in the block, the try/catch
    // ate the throw and '__fakefs' was never written — the demo silently had
    // no data rather than visibly crashing.
    const { cells, store } = runSeed(undefined);
    assert.ok(cells.__fakefs, "'__fakefs' was never written — the seed threw");
    assert.ok(store.teams && Object.keys(store.teams).length > 0, 'no team seeded');
    assert.ok(store.students && Object.keys(store.students).length > 0, 'no students seeded');
});

// ---------------------------------------------------------------------------
// (a) the id range.
// ---------------------------------------------------------------------------

test('the seeded team ids are inside the allocatable range', () => {
    // Three teams since the sample students arrive placed (Team Demo, Team
    // Phoenix, Team Odyssey); every one of them must sit inside the range.
    const { store } = runSeed(undefined);
    const ids = Object.keys(store.teams);
    assert.deepEqual(ids, ['T001', 'T002', 'T003'], 'expected the three seeded teams');
    for (const id of ids) {
        const m = /^T(\d{3,})$/.exec(id);
        assert.ok(m, 'seeded team id is not in T### form: ' + id);
        const n = parseInt(m[1], 10);
        assert.ok(n >= 1 && n <= MAX_TEAMS,
            'seeded team T' + m[1] + ' is outside 1..' + MAX_TEAMS +
            ' — the counter census will jam mintTeamId at ' + (n + 1));
    }
});

test('after the census, the counter still has room to mint', () => {
    // Replays what syncTeamCounterFromCloud does — max T### in the collection,
    // plus one — and checks the allocator would accept that next id. The replay is
    // the exact arithmetic that produced "The team ID range is full".
    const { store } = runSeed(undefined);
    const max = Object.keys(store.teams).reduce((acc, id) => {
        const m = /^T(\d{3,})$/.exec(id);
        return m ? Math.max(acc, parseInt(m[1], 10)) : acc;
    }, 0);
    assert.ok(max + 1 <= MAX_TEAMS,
        'census sets nextTeamNum to ' + (max + 1) + ', above MAX_TEAMS ' + MAX_TEAMS);
});

test('the census is really max-plus-one over T###, as assumed above', () => {
    // If team-manager stopped deriving the counter from the census, the test above
    // would be pinning arithmetic nothing performs.
    const at = TEAMS.indexOf('async syncTeamCounterFromCloud()');
    assert.notEqual(at, -1, 'syncTeamCounterFromCloud is gone — renamed?');
    const body = blockAtIn(TEAMS, at);
    assert.match(body, /\^T\(\\d\{3,\}\)\$/, 'no longer censuses T### ids');
    // The own teams' max, then the registry walk from the top, which stops
    // at the first live or retired id and keeps the larger.
    assert.match(body, /max = Math\.max\(max, parseInt\(m\[1\], 10\)\)/, 'no longer takes the maximum');
    assert.match(body, /if \(live\) \{ max = n; break; \}/, 'no longer counts the registry\'s highest live id');
});

/** blockAt, against a different source. */
function blockAtIn(src, from) {
    const open = src.indexOf('{', from);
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
    return src.slice(open, i + 1);
}

test('an old out-of-range demo team is cleared from a returning browser', () => {
    // A browser that demoed before the fix still holds T900 in its shared
    // localStorage. Left there, it re-jams the census at 901 even though the
    // new seed is in range — the fix would appear not to work, on exactly the
    // machines that hit the bug.
    const { store } = runSeed({
        teams: { T900: { id: 'T900', name: 'Team Demo', code: 'MARS-DEMO', classId: 'C00' } }
    });
    assert.ok(!store.teams.T900, 'stale out-of-range demo team survived');
    const max = Object.keys(store.teams).reduce((acc, id) => {
        const m = /^T(\d{3,})$/.exec(id);
        return m ? Math.max(acc, parseInt(m[1], 10)) : acc;
    }, 0);
    assert.ok(max + 1 <= MAX_TEAMS, 'census still jams after the sweep');
});

test('a real team that happens to be T900 is NOT deleted', () => {
    // The sweep is matched on the demo's own fabricated code as well as the id.
    // Deleting a team the seed did not create would be a far worse bug than
    // the one being fixed — and localStorage is shared with real sessions.
    const { store } = runSeed({
        teams: { T900: { id: 'T900', name: "Someone's Team", code: 'MARS-4711', classId: 'C07' } }
    });
    assert.ok(store.teams.T900, 'a non-demo team was destroyed by the sweep');
    assert.equal(store.teams.T900.code, 'MARS-4711');
});

test('re-seeding does not duplicate or reset the teams', () => {
    // demo-mode.js runs on every demo page load.
    const first = runSeed(undefined).store;
    const ids = Object.keys(first.teams);
    const id = ids[0];
    first.teams[id].members = ['demo-student-a'];
    first.teams[id].captainId = 'demo-student-b';
    first.teams.T002.roster = ['moved@classroom.local'];
    const again = runSeed(first).store;
    assert.deepEqual(Object.keys(again.teams), ids, 'seed created another team');
    assert.deepEqual(again.teams[id].members, ['demo-student-a'],
        'seed clobbered progress the visitor had already made');
    assert.equal(again.teams[id].captainId, 'demo-student-b');
    assert.deepEqual(again.teams.T002.roster, ['moved@classroom.local'],
        'seed undid a placement the teacher had changed');
});

// ---------------------------------------------------------------------------
// (b) visibility to the teacher.
// ---------------------------------------------------------------------------

test('every seeded student carries the demo teacher in teacherUids', () => {
    const { store } = runSeed(undefined);
    const ids = Object.keys(store.students);
    assert.ok(ids.length >= 3, 'expected the three sample students');
    for (const id of ids) {
        const s = store.students[id];
        assert.ok(Array.isArray(s.teacherUids),
            id + ' has no teacherUids array — the hub query cannot see it');
        assert.ok(s.teacherUids.includes('fake-teacher-uid'),
            id + ' is not claimed by the demo teacher: ' + JSON.stringify(s.teacherUids));
    }
});

test('the array-contains query the hub runs now matches them', () => {
    // Replays the stand-in's own filter semantics rather than trusting the
    // field's presence: array-contains is `Array.isArray(v) && v.indexOf(x)`.
    const { store } = runSeed(undefined);
    const matched = Object.keys(store.students).filter((id) => {
        const v = store.students[id].teacherUids;
        return Array.isArray(v) && v.indexOf('fake-teacher-uid') !== -1;
    });
    assert.equal(matched.length, Object.keys(store.students).length,
        'some seeded students are still invisible to the assignment panel');
});

test('a store written by an older demo build is healed', () => {
    // The patch is applied on every seed pass, not only when the student is
    // first created — otherwise a browser that demoed before the fix keeps its
    // fieldless students forever and the panel stays empty there.
    const { store } = runSeed({
        students: {
            'demo-student-a': { uid: 'demo-student-a', name: 'Student A', email: 'studenta@classroom.local', role: 'student' }
        }
    });
    assert.ok(Array.isArray(store.students['demo-student-a'].teacherUids));
    assert.ok(store.students['demo-student-a'].teacherUids.includes('fake-teacher-uid'));
});

test('a student already claimed by another teacher keeps that claim', () => {
    // The seed must add the demo teacher, not overwrite an existing roster
    // relationship — localStorage is shared with real sessions.
    const { store } = runSeed({
        students: {
            'demo-student-a': {
                uid: 'demo-student-a', name: 'Student A',
                email: 'studenta@classroom.local', role: 'student',
                teacherUids: ['fake-teacher-uid', 'real-teacher-uid']
            }
        }
    });
    const v = store.students['demo-student-a'].teacherUids;
    assert.ok(v.includes('real-teacher-uid'), 'an existing teacher claim was dropped');
    assert.ok(v.includes('fake-teacher-uid'));
});

// ---------------------------------------------------------------------------
// The seeded class and team describe the same thing.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// No research arm anywhere in the open demo (demo fix, item 2).
//
// These tests used to pin the opposite: the demonstration class carried the
// AR_ASYMMETRIC arm, pinned, because an empty Research condition field next
// to a class record that said otherwise looked broken. The owner's brief for
// the partner demo reverses the premise: with an arm, Information,
// Deliberation time and Leaderboard scoring are locked, so a visitor cannot
// try them, and the research controls belong behind the hub's research mode.
// The demo therefore seeds no arm at all, so nothing can disagree.
// ---------------------------------------------------------------------------

test('the seed writes no research arm anywhere: no pin, no team condition, none on the class', () => {
    const { cells, store } = runSeed(undefined);
    assert.equal(cells['marsvet-condition-assignments'], undefined, 'the seed wrote a condition pin');
    for (const [id, team] of Object.entries(store.teams)) {
        assert.equal(team.condition, null, id + ' carries an arm');
    }
    const classes = JSON.parse(cells['marsvet-classes'] || '[]');
    assert.ok(classes.length > 0, 'the sample class was seeded');
    for (const cls of classes) {
        assert.ok(!cls.condition, cls.name + ' carries an arm on its record');
    }
    // What the teacher can then try in Settings, and see in the student demo.
    assert.equal(classes[0].deliberationSeconds, 10, 'the sample class runs a 10 s deliberation');
});

test('the residue sweep still names the hub\u2019s pin key', () => {
    // The seed writes no pin any more, but a visitor can still assign a
    // condition in research mode. Research state left behind by a
    // demonstration, inherited by a real teacher on a shared staff-room browser,
    // would be a far worse fault than the field being blank.
    const CFG = readFileSync(resolve(repo, 'ar-app', 'firebase-config.js'), 'utf8');
    const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');
    const key = /const CONDITION_STORAGE_KEY = '([^']+)'/.exec(HUB)[1];
    const at = CFG.indexOf('MARSVET_clearDemoResidue');
    assert.notEqual(at, -1, 'the demo residue sweep is gone');
    assert.ok(CFG.slice(at, CFG.indexOf('};', at)).includes("'" + key + "'"),
        'the sweep does not remove ' + key + ' — a demonstration arm would outlive the demo');
});

test('a pin already present is not overwritten', () => {
    // localStorage is shared with real sessions. Stamping over a real teacher's
    // condition assignments would corrupt live research state, which is the one
    // thing the seed must never do.
    const cells = { 'marsvet-condition-assignments': JSON.stringify({ 'Β2 Τουρισμού': { condition: 'PAPER_SYMMETRIC' } }) };
    const localStorage = {
        getItem: (k) => (k in cells && cells[k] !== undefined ? cells[k] : null),
        setItem: (k, v) => { cells[k] = String(v); },
        removeItem: (k) => { delete cells[k]; }
    };
    new Function('localStorage', enclosingConsts() + '\n' + seedSource())(localStorage);
    const pins = JSON.parse(cells['marsvet-condition-assignments']);
    assert.ok(pins['Β2 Τουρισμού'], "a real teacher's condition assignment was destroyed");
    assert.equal(pins['Β2 Τουρισμού'].condition, 'PAPER_SYMMETRIC');
    assert.deepEqual(Object.keys(pins), ['Β2 Τουρισμού'], 'the demo stamped itself into an existing assignments map');
});

test('the seeded team and the seeded class agree on the class id', () => {
    // Two disconnected fictions would show the visitor a team belonging to no
    // class they can open.
    const { store, cells } = runSeed(undefined);
    const team = store.teams[Object.keys(store.teams)[0]];
    assert.ok(team.classId, 'seeded team has no classId');
    // The class seed writes a separate key; when the block wrote it, check it.
    if (cells['marsvet-classes']) {
        const classes = JSON.parse(cells['marsvet-classes']);
        assert.ok(classes.some((c) => c.id === team.classId),
            'the seeded team points at a class that was not seeded');
    }
});
