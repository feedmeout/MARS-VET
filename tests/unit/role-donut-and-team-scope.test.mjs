/**
 * A donut that counted reconnections, and the one listener nobody
 * scoped.
 *
 * The Role Distribution donut in analytics/teacher-dashboard.html counted
 * SESSION documents. Its own comment states the intent — "Count students ACTIVE
 * right now so the donut reads against the Active Teams KPI (2 active teams of
 * 4 -> 2 per role)" — and the loop iterated one entry per session. A student
 * who reloads, switches device, or rejoins produces another session doc, so one
 * Navigator who refreshed twice read as three Navigators. It over-reported
 * exactly the students having the most trouble staying connected, and the
 * all-time fallback accumulated every session ever recorded.
 *
 * The orchestration dashboard's teams listener was the only one of three
 * with no constraints at all. Its siblings are both narrowed to the teacher's
 * own stamp; the third subscribed to EVERY team document in the database — every
 * class, every teacher, every past cohort — then discarded almost all of it,
 * since the handler only acts on teams already on screen. firestore.rules
 * permits it ("A teacher reads any team"), so it never failed; it was just a
 * live subscription whose read volume grew with the deployment instead of with
 * the class in front of the teacher.
 *
 * The rules no longer permit it: a teacher may list only teams whose
 * createdBy is their uid or the legacy 'teacher' (a team holds its students'
 * names and e-mails), so the listener is owner-scoped in the query as well.
 * The last case pins that premise in place of the broad read.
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
const TD = read('ar-app/analytics/teacher-dashboard.html');
const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const RULES = read('firestore.rules');

// ── The role donut counts ─────────────────────────────────────────────────────────────────────

// The real counting block, lifted from the page so the test cannot drift.
function countRoles(scope) {
    const at = TD.indexOf('const latestByStudent = new Map();');
    assert.notEqual(at, -1, 'the dedupe must still exist');
    const end = TD.indexOf('const roleCaption', at);
    assert.notEqual(end, -1);
    const body = TD.slice(at, end);
    assert.ok(body.length > 200, 'the extracted block must not be empty');
    const roleCounts = { navigator: 0, narrator: 0, recorder: 0, critic: 0 };
    // eslint-disable-next-line no-new-func
    new Function('scope', 'roleCounts', 'Map', 'Date', body)(scope, roleCounts, Map, Date);
    return roleCounts;
}

const s = (participantId, role, startTime, sessionId) => ({
    session: { participantId, role, startTime, sessionId: sessionId || `${participantId}-${startTime}` },
});

test('a student who reloaded three times counts once', () => {
    // The finding. Three sessions, one Navigator.
    const counts = countRoles([
        s('S001', 'navigator', '2026-03-01T09:00:00Z'),
        s('S001', 'navigator', '2026-03-01T09:12:00Z'),
        s('S001', 'navigator', '2026-03-01T09:31:00Z'),
    ]);
    assert.deepEqual(counts, { navigator: 1, narrator: 0, recorder: 0, critic: 0 });
});

test('the OLD loop really did count three — the finding, demonstrated', () => {
    const old = { navigator: 0, narrator: 0, recorder: 0, critic: 0 };
    for (const d of [s('S001', 'navigator', '1'), s('S001', 'navigator', '2'), s('S001', 'navigator', '3')]) {
        if (d.session.role && Object.prototype.hasOwnProperty.call(old, d.session.role)) old[d.session.role]++;
    }
    assert.equal(old.navigator, 3, 'one student, three reconnections, three Navigators');
});

test('a real team of four reads as one per role', () => {
    // The number the comment says the donut is meant to produce.
    const counts = countRoles([
        s('S001', 'navigator', '2026-03-01T09:00:00Z'),
        s('S002', 'narrator', '2026-03-01T09:00:00Z'),
        s('S003', 'recorder', '2026-03-01T09:00:00Z'),
        s('S004', 'critic', '2026-03-01T09:00:00Z'),
    ]);
    assert.deepEqual(counts, { navigator: 1, narrator: 1, recorder: 1, critic: 1 });
});

test('two active teams of four read as two per role', () => {
    const rows = [];
    for (const team of ['A', 'B']) {
        ['navigator', 'narrator', 'recorder', 'critic'].forEach((role, i) => {
            rows.push(s(`S${team}${i}`, role, '2026-03-01T09:00:00Z'));
            rows.push(s(`S${team}${i}`, role, '2026-03-01T09:20:00Z'));   // each reconnected once
        });
    }
    assert.deepEqual(countRoles(rows), { navigator: 2, narrator: 2, recorder: 2, critic: 2 });
});

test('the most recent session decides the role', () => {
    // Roles rotate weekly, so one student legitimately appears under several
    // over time. A distribution snapshot should show the current one.
    const counts = countRoles([
        s('S001', 'critic', '2026-03-01T09:00:00Z'),
        s('S001', 'navigator', '2026-03-08T09:00:00Z'),
    ]);
    assert.deepEqual(counts, { navigator: 1, narrator: 0, recorder: 0, critic: 0 });
});

test('incoming order is not assumed', () => {
    // gatherAllSessionData sorts newest-first, but the local-only path does
    // not. Relying on that would make the result depend on which code path
    // produced the data.
    const newest = s('S001', 'navigator', '2026-03-08T09:00:00Z');
    const oldest = s('S001', 'critic', '2026-03-01T09:00:00Z');
    assert.deepEqual(countRoles([newest, oldest]), countRoles([oldest, newest]));
    assert.equal(countRoles([oldest, newest]).navigator, 1);
});

test('a session with no participantId still counts once', () => {
    // Guest / legacy sessions have no stable student id. Dropping them would
    // under-report; counting each once is exactly the old behaviour for that
    // case and no worse.
    const counts = countRoles([
        { session: { role: 'recorder', startTime: '2026-03-01T09:00:00Z', sessionId: 'sess-1' } },
        { session: { role: 'recorder', startTime: '2026-03-01T09:05:00Z', sessionId: 'sess-2' } },
    ]);
    assert.equal(counts.recorder, 2, 'two unidentifiable sessions are two data points');
});

test('unknown roles and missing roles are ignored', () => {
    const counts = countRoles([
        s('S001', undefined, '2026-03-01T09:00:00Z'),
        s('S002', 'observer', '2026-03-01T09:00:00Z'),
        s('S003', 'critic', '2026-03-01T09:00:00Z'),
    ]);
    assert.deepEqual(counts, { navigator: 0, narrator: 0, recorder: 0, critic: 1 });
});

test('an empty scope produces an all-zero donut, not a crash', () => {
    assert.deepEqual(countRoles([]), { navigator: 0, narrator: 0, recorder: 0, critic: 0 });
});

test('participantId is the identity the rest of the page already uses', () => {
    // The sibling pattern being followed — if the gradebook stops using it, the
    // choice here deserves revisiting.
    assert.match(TD, /team\.participants\.add\(d\.session\.participantId\)/,
        'the gradebook counts distinct students the same way');
});

// ── The class-scoped teams listener ─────────────────────────────────────────────────────────────────────

test('the teams listener is scoped to the class when one is known', () => {
    assert.match(DASH, /if \(classId\) teamsQuery = teamsQuery\.where\('classId', '==', classId\);/,
        'the subscription must narrow to the class on screen');
});

test('it stays unscoped when no class session is resolved', () => {
    // A teacher who opens the dashboard before starting a session must still
    // see their teams — scoping to `undefined` would show none.
    const at = DASH.indexOf('_armTeamsListener() {');
    assert.notEqual(at, -1);
    const body = DASH.slice(at, at + 1400);
    assert.match(body, /let teamsQuery = this\.db\.collection\('teams'\);/,
        'the unscoped query is the starting point, not an error path');
    assert.match(body, /const classId = this\.classSession && this\.classSession\.classId;/);
});

test('re-arming is idempotent — it cannot stack two subscriptions', () => {
    const at = DASH.indexOf('_armTeamsListener() {');
    const body = DASH.slice(at, at + 1400);
    assert.match(body, /if \(this\._teamsUnsub\) \{[\s\S]{0,160}this\._teamsUnsub = null;/,
        'the previous subscription must be dropped before another opens');
});

test('the listener follows a class change instead of watching the old one', () => {
    // The shape: a listener scoped once at startup keeps watching what it
    // was armed with. The class can change while the page is open.
    assert.match(DASH, /_refreshTeamsListenerScope\(\) \{/);
    const calls = DASH.match(/this\._refreshTeamsListenerScope\(\);/g) || [];
    assert.ok(calls.length >= 3,
        `every class-change path must refresh the scope, found ${calls.length}`);
});

test('an unchanged class id does not re-open the subscription', () => {
    // Lock/unlock moves other fields on the same classSessions doc and fires
    // the watcher. Re-arming on every one of those would be churn.
    const at = DASH.indexOf('_refreshTeamsListenerScope() {');
    assert.notEqual(at, -1);
    const body = DASH.slice(at, at + 400);
    assert.match(body, /if \(next === this\._teamsListenerClassId\) return;/);
});

test('the sibling listeners are still scoped as they were', () => {
    // The row is about the third listener. A change to the other two would be
    // out of scope and worth noticing.
    assert.match(DASH, /sessionsQuery = sessionsQuery\.where\('teacherUid', '==', scope\.uid\);/);
    assert.match(DASH, /eventsQuery = eventsQuery\.where\('teacherUid', '==', scope\.uid\);/);
    assert.match(DASH, /\.limit\(100\)/, 'the events listener keeps its cap');
});

test('team docs really do carry classId and createdBy, and the rules now refuse the broad read', () => {
    // Both halves of the premise, checked rather than assumed — each scope is
    // only valid if its field exists, and the owner filter in the query is
    // required, not optional, because the rule refuses a teacher's teams list
    // without it.
    const TM = read('ar-app/js/team-manager.js');
    assert.match(TM, /classId: specClassId,/,
        'team-manager must stamp classId or the class scope matches nothing');
    assert.match(TM, /const owner = options\.teacherId \|\| TeamManager\._currentTeacherUid\(\);\s*if \(!owner\) \{/,
        'team-manager must have an owner before it makes a team');
    assert.match(TM, /createdBy: owner,/,
        'team-manager must stamp the owner or the owner scope matches nothing');
    const at = RULES.indexOf('match /teams/{teamId}');
    assert.notEqual(at, -1);
    const block = RULES.slice(at, RULES.indexOf('\n    match /', at + 1));
    assert.ok(!/allow read: if isTeacher\(\)/.test(block), 'a teacher no longer reads any team');
    assert.match(block,
        /allow list: if [\s\S]*?\|\| \(isTeacher\(\) && resource\.data\.createdBy in \['teacher', request\.auth\.uid\]\)/,
        'a teacher lists only teams whose createdBy is their uid or the legacy stamp');
    assert.match(DASH, /\[ownerUid, 'teacher'\]\.map\(\(owner\) =>\s*teamsQuery\.where\('createdBy', '==', owner\)\.onSnapshot\(/,
        'so the listener asks for exactly that: one query per owner value');
});
