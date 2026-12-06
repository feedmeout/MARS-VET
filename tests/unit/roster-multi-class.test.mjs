/**
 * "Student rostered in two classes placed arbitrarily, no error."
 *
 * The roster listener queried `teams where roster array-contains <email>` and
 * then took whatever came back first:
 *
 *     const doc = snap.docs.find(d => (d.data() || {}).isActive !== false);
 *
 * TeamManager.addToRoster only refuses a duplicate WITHIN a class — its clash
 * guard is `t.classId === team.classId` — so a student rostered in two classes
 * matches two teams. Which one they landed in came down to Firestore document
 * order: silent, non-deterministic, and invisible to the student and to both
 * teachers. They could sit in the wrong class's team for a whole lesson.
 *
 * THE TIE-BREAK IS THE LIVE CLASS, and it is the only signal here that means
 * anything: a student rostered in two classes is in exactly one of them right
 * now, and the live session says which. Document order says nothing.
 *
 * WHEN IT STILL CANNOT TELL, IT REFUSES. Placing a student somewhere plausible
 * is the bug, not the fix — so an unresolvable match shows a message naming
 * the person who can fix it, keeps listening (the teacher removing the other
 * roster entry resolves it automatically), and logs telemetry so the fault is
 * visible without a student having to report it.
 *
 * A SENTINEL, NOT NULL. "No class claims the student" and "several do" need
 * OPPOSITE handling — the first waits quietly, the second must speak up.
 * Collapsing them into one falsy value is how an arbitrary placement stayed
 * silent, so AMBIGUOUS is its own object.
 *
 * BEHAVIOURAL: the real _pickRosterTeam runs against snapshot-shaped docs.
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

const APP = read('ar-app/app.js');
const TM = read('ar-app/js/team-manager.js');
const I18N = read('ar-app/js/login-i18n.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function member(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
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
    return APP.slice(at, i + 1).trim();
}

const AMBIGUOUS = Object.freeze({ rosterPlacement: 'ambiguous' });

/** A device running the real picker. */
function device({ liveClassId = null, liveSession = null } = {}) {
    const logs = [];
    const LA = { logEvent: (t, d) => logs.push({ t, d }) };
    const C = new Function('AMBIGUOUS', 'window', 'LA', 'return class D {\n'
        + member('_pickRosterTeam(docs)') + '\n}')(AMBIGUOUS, { LA }, LA);
    const d = new C();
    d._liveClassId = liveClassId;
    d._liveSession = liveSession;
    return { d, logs };
}

/** A snapshot doc, as onSnapshot yields them. */
const teamDoc = (over = {}) => ({
    id: over.id || 'team-' + (over.classId || 'x'),
    data: () => Object.assign({ classId: 'CLASS-A', isActive: true, name: 'Alpha' }, over),
});

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('two classes claiming one student is REFUSED, not guessed', () => {
    const { d } = device();
    const picked = d._pickRosterTeam([
        teamDoc({ classId: 'CLASS-A', id: 'a' }),
        teamDoc({ classId: 'CLASS-B', id: 'b' }),
    ]);
    assert.equal(picked, AMBIGUOUS);
});

test('and the refusal does not depend on document ORDER', () => {
    // The whole defect was order-dependence. Both orderings must agree.
    const { d } = device();
    const a = teamDoc({ classId: 'CLASS-A', id: 'a' });
    const b = teamDoc({ classId: 'CLASS-B', id: 'b' });
    assert.equal(d._pickRosterTeam([a, b]), AMBIGUOUS);
    assert.equal(d._pickRosterTeam([b, a]), AMBIGUOUS);
});

test('the ambiguity is reported, not merely survived', () => {
    // A student should not have to notice and complain for anyone to find out.
    const { d, logs } = device();
    d._pickRosterTeam([
        teamDoc({ classId: 'CLASS-A', id: 'a' }),
        teamDoc({ classId: 'CLASS-B', id: 'b' }),
    ]);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].t, 'roster_placement_ambiguous');
    assert.equal(logs[0].d.matches, 2);
    assert.deepEqual(logs[0].d.classIds, ['CLASS-A', 'CLASS-B']);
});

// ---------------------------------------------------------------------------
// The tie-break.
// ---------------------------------------------------------------------------

test('the LIVE class decides when there is one', () => {
    // The only signal that means anything: the student is in exactly one
    // lesson right now.
    const { d } = device({ liveClassId: 'CLASS-B' });
    const picked = d._pickRosterTeam([
        teamDoc({ classId: 'CLASS-A', id: 'a' }),
        teamDoc({ classId: 'CLASS-B', id: 'b' }),
    ]);
    assert.equal(picked.id, 'b');
});

test('it reads the live class from either source', () => {
    // _liveClassId is set when the subscription arms; _liveSession.classId is
    // what the snapshot carries. Depending on only one would make the
    // tie-break work on some paths and not others.
    const { d } = device({ liveSession: { classId: 'CLASS-A' } });
    assert.equal(d._pickRosterTeam([
        teamDoc({ classId: 'CLASS-A', id: 'a' }),
        teamDoc({ classId: 'CLASS-B', id: 'b' }),
    ]).id, 'a');
});

test('a live class that matches NEITHER is still ambiguous', () => {
    // Picking one anyway would be the original bug with an extra step.
    const { d } = device({ liveClassId: 'CLASS-Z' });
    assert.equal(d._pickRosterTeam([
        teamDoc({ classId: 'CLASS-A', id: 'a' }),
        teamDoc({ classId: 'CLASS-B', id: 'b' }),
    ]), AMBIGUOUS);
});

test('TWO teams in the SAME class is also refused', () => {
    // A different fault — the teacher's own clash guard should have refused
    // it — and still not one to resolve by document order.
    const { d } = device({ liveClassId: 'CLASS-A' });
    assert.equal(d._pickRosterTeam([
        teamDoc({ classId: 'CLASS-A', id: 'a' }),
        teamDoc({ classId: 'CLASS-A', id: 'a2' }),
    ]), AMBIGUOUS);
});

// ---------------------------------------------------------------------------
// The single-match path, unchanged.
// ---------------------------------------------------------------------------

test('one active match is placed exactly as before', () => {
    const { d, logs } = device();
    assert.equal(d._pickRosterTeam([teamDoc({ id: 'only' })]).id, 'only');
    assert.equal(logs.length, 0, 'the common case must stay silent');
});

test('no match returns null — keep waiting, say nothing', () => {
    const { d } = device();
    assert.equal(d._pickRosterTeam([]), null);
    assert.equal(d._pickRosterTeam(null), null);
});

test('inactive teams do not count as matches', () => {
    // The pre-existing isActive filter. A retired team must neither be joined
    // nor make a single live match look ambiguous.
    const { d } = device();
    assert.equal(d._pickRosterTeam([
        teamDoc({ classId: 'CLASS-A', id: 'live' }),
        teamDoc({ classId: 'CLASS-B', id: 'dead', isActive: false }),
    ]).id, 'live');
});

test('only isActive === false is inactive, not a missing flag', () => {
    // Older team docs have no isActive field at all; treating absent as
    // inactive would strand every student on a pre-flag team.
    const { d } = device();
    const doc = { id: 'legacy', data: () => ({ classId: 'CLASS-A' }) };
    assert.equal(d._pickRosterTeam([doc]).id, 'legacy');
});

// ---------------------------------------------------------------------------
// The two cases must stay distinguishable.
// ---------------------------------------------------------------------------

test('AMBIGUOUS is not null and not falsy', () => {
    // If it were, the caller's `if (!doc) return;` would swallow it and the
    // student would wait forever with no message — the silent failure again,
    // wearing the fix as a disguise.
    assert.notEqual(AMBIGUOUS, null);
    assert.ok(AMBIGUOUS);
    assert.match(code(APP), /const AMBIGUOUS = Object\.freeze\(\{ rosterPlacement: 'ambiguous' \}\);/);
});

test('the caller handles AMBIGUOUS BEFORE the no-match return', () => {
    const h = code(member('_onRosterSnapshot(snap, email)'));
    const iAmb = h.indexOf('if (doc === AMBIGUOUS)');
    const iNull = h.indexOf('if (!doc) return;');
    assert.ok(iAmb !== -1 && iNull !== -1, 'both branches must exist');
    assert.ok(iAmb < iNull, 'a falsy check first would swallow the sentinel');
});

test('the ambiguous branch keeps LISTENING', () => {
    // The teacher removing the other roster entry must resolve it without the
    // student reloading. Tearing the watch down here would strand them.
    const h = code(member('_onRosterSnapshot(snap, email)'));
    const at = h.indexOf('if (doc === AMBIGUOUS)');
    const branch = h.slice(at, h.indexOf('if (!doc) return;', at));
    assert.match(branch, /showTeamError/);
    assert.ok(!/_teardownRosterWatch/.test(branch),
        'the listener must survive so the fix lands automatically');
});

// ---------------------------------------------------------------------------
// The message, and the cause.
// ---------------------------------------------------------------------------

test('the message exists in EN and EL', () => {
    assert.match(I18N, /'roster\.multiClass':/);
    const at = I18N.indexOf("'roster.multiClass':");
    const entry = I18N.slice(at, at + 900);
    assert.match(entry, /en: '/);
    assert.match(entry, /el: '/);
});

test('it tells the student what to DO', () => {
    // "Something went wrong" would leave them stuck. The fix is a teacher
    // action, so the message has to name it.
    const at = I18N.indexOf("'roster.multiClass':");
    const entry = I18N.slice(at, at + 900);
    assert.match(entry, /Ask your teacher/);
    assert.match(entry, /εκπαιδευτικό/, 'and the Greek must say it too');
});

test('the teacher-side clash guard really is class-scoped', () => {
    // The cause, pinned. If addToRoster ever refused cross-class duplicates,
    // the whole row becomes unreachable and should be revisited rather than
    // left as dead defence.
    assert.match(code(TM),
        /const clash = stored\.teams\.find\(t => t\.classId === team\.classId && t\.code !== team\.code/);
});
