/**
 * Every teacher-to-student message is addressed to the team's doc id.
 *
 * Groups on the dashboard are keyed by DISPLAY NAME, while students listen on `where('teamId', '==', this.teamId)` where this.teamId
 * is the team DOC ID. sendMessageToGroup resolves the id as:
 *
 *     const teamId = (group.teamData && group.teamData.id) || groupId;
 *
 * `teamData` must actually attach: team docs carry `name` (team-manager.js builds `name:`), so the teams listener guards on that field,
 * not `data.teamName`. Otherwise the fallback would fire every time and write a display name into a field students match by doc id, and
 * Hint, Extend Time, Encourage, Attention, group message and Broadcast would all write a doc no device could read, with the teacher told
 * it was sent.
 *
 * The field name alone is not enough: the teams listener only attaches when the group ALREADY exists and does not re-fire for unchanged
 * docs, so if the teams snapshot lands before the sessions snapshot creates the group, teamData is never attached. The session docs the
 * dashboard already ingests carry the real teamId, which is the robust source.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/teacher-dashboard/dashboard.js');

// Load the dashboard object and give it a fake Firestore that records writes.
function loadDashboard() {
    const writes = [];
    const ctx = {
        window: {}, document: { getElementById: () => null, querySelectorAll: () => [] },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${SRC}\nthis.__D = window.Dashboard;`, ctx);
    const d = ctx.__D;
    d.db = {
        collection: (name) => ({
            doc: (id) => ({
                set: (data) => { writes.push({ collection: name, id, data }); return Promise.resolve(); },
            }),
        }),
    };
    d.groups = {};
    d.activityLog = [];
    d.addActivityItem = (item) => { d.activityLog.push(item); };
    return { d, writes };
}

// A group as the sessions listener builds it: keyed by display name, with
// session docs that carry the REAL team id.
const groupWithSession = (teamId) => ({
    sessions: [{ sessionId: 's1', teamId }],
});

test('a message is addressed by team DOC ID, not the display name', () => {
    // 'Rovers' is the group key; 't1' is what students match on.
    const { d, writes } = loadDashboard();
    d.groups['Rovers'] = groupWithSession('t1');
    d.sendMessageToGroup('Rovers', 'look at the condenser', 'hint');

    assert.equal(writes.length, 1, 'the hint must be written');
    assert.equal(writes[0].collection, 'hints');
    assert.equal(writes[0].data.teamId, 't1',
        'the student query is where(teamId == <doc id>) — a display name never matches');
    assert.ok(!writes[0].data.teamId.includes('Rovers'));
});

test('teamData is preferred when the listener did attach', () => {
    const { d, writes } = loadDashboard();
    d.groups['Rovers'] = { ...groupWithSession('t-stale'), teamData: { id: 't-current' } };
    d.sendMessageToGroup('Rovers', 'hi', 'hint');
    assert.equal(writes[0].data.teamId, 't-current');
});

test('the newest session wins when a team has several', () => {
    const { d, writes } = loadDashboard();
    d.groups['Rovers'] = { sessions: [
        { sessionId: 's1', teamId: 't-old' },
        { sessionId: 's2', teamId: 't-new' },
    ] };
    d.sendMessageToGroup('Rovers', 'hi', 'hint');
    assert.equal(writes[0].data.teamId, 't-new', 'a later session carries the current id');
});

test('an unresolvable group fails LOUDLY instead of writing a dead doc', () => {
    // The old fallback wrote `teamId: '<display name>'` — a doc no device can
    // read — and reported success in the activity feed.
    const { d, writes } = loadDashboard();
    d.groups['Ghosts'] = { sessions: [] };
    d.sendMessageToGroup('Ghosts', 'hi', 'hint');

    assert.equal(writes.length, 0, 'no undeliverable doc may be written');
    const alert = d.activityLog.find(i => i.type === 'alert');
    assert.ok(alert, 'the teacher must be told it was not delivered');
    assert.match(alert.message, /Could not deliver/);
});

test('all six quick actions and Broadcast share the fixed path', () => {
    // Each action is a thin wrapper — if one ever writes its own doc it would
    // bypass the resolver and silently regress.
    const calls = (SRC.match(/this\.sendMessageToGroup\(/g) || []).length;
    assert.ok(calls >= 6, `expected every action to route through it, found ${calls}`);
    // And only sendMessageToGroup may write to the hints collection (the page
    // also reads there what the lesson's teams were sent: _readHintsSent).
    const hintWrites = (SRC.match(/collection\('hints'\)\s*\.doc\(/g) || []).length;
    assert.equal(hintWrites, 1, 'only one place may write hints');
    assert.equal((SRC.match(/collection\('hints'\)\s*\.(?!doc\()\w+/g) || []).join(), "collection('hints')\n                .where", 'and one reads them');
});

test('broadcast doc ids cannot collide', () => {
    // sendBroadcast loops every group synchronously inside one millisecond.
    // Once two groups resolve to the SAME real team id — which is exactly what
    // the fix makes possible — `teamId + '__' + Date.now()` collides and one
    // .set() silently overwrites the other.
    const { d, writes } = loadDashboard();
    d.groups['A'] = groupWithSession('same-team');
    d.groups['B'] = groupWithSession('same-team');
    d.sendMessageToGroup('A', 'first', 'hint');
    d.sendMessageToGroup('B', 'second', 'hint');

    assert.equal(writes.length, 2);
    assert.notEqual(writes[0].id, writes[1].id,
        'two messages in the same millisecond must not share a doc id');
    assert.ok(writes[0].id.startsWith('same-team__'), 'the id still leads with the team id');
});

test('the teams listener reads the field team docs actually have', () => {
    // team-manager.js writes `name:`; the guard read `data.teamName`.
    //
    // Located by the handler's own text rather than "1200 characters after
    // collection('teams')": the fix moved the teams listener into _armTeamsListener and
    // added an explanatory comment above the guard, which pushed the assertion
    // target outside a fixed-size window. The assertion was still true; only
    // the locator had gone stale.
    const start = SRC.indexOf('_armTeamsListener() {');
    assert.notEqual(start, -1, '_armTeamsListener must still exist');
    const end = SRC.indexOf('_refreshTeamsListenerScope() {', start);
    assert.notEqual(end, -1, 'the scope refresher follows it');
    const listener = SRC.slice(start, end);
    assert.ok(listener.length > 400, 'the extracted listener must not be empty');
    assert.match(listener, /this\._teamOf\(\{ teamId: data\.id, teamName: data\.name,/,
        'the guard must read data.name');
    assert.ok(!/\bdata\.teamName\]/.test(listener) && !/teamName: data\.teamName/.test(listener),
        'data.teamName is always undefined on a team doc');
    assert.match(listener, /this\.groups\[groupId\]\.teamData = data;[\s\S]*renderGroupCard\(groupId\)/,
        'the re-render must use the same key — it passed undefined before');
});

test('resolution never falls back to name matching', () => {
    // `sessions` create is open to anonymous clients, so a student could write
    // a session doc carrying another team's display name. Matching on names
    // would let them capture that team's teacher messages.
    const resolver = SRC.slice(SRC.indexOf('_realTeamId(groupId) {'),
                               SRC.indexOf('sendMessageToGroup(groupId'));
    assert.ok(!/\.name\b/.test(resolver),
        'the resolver must key off ids only, never display names');
    assert.match(resolver, /return null;/, 'it must be able to say "I do not know"');
});
