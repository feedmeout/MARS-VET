/**
 * A failed scaffolding write is reported honestly and the dashboard button reverts.
 *
 * setScaffolding flips the `.active` button optimistically, since instant feedback is right and a control that waits for a
 * round trip feels broken. The other half of the contract is pinned here: if the write to `interventions` rejects, the
 * button goes back to the level the team is still on, and the activity feed does not claim "Scaffolding set to ...". A
 * teacher who believes extra support is in place stops watching a team that still needs it.
 *
 * The session controls (Start/Lock/Unlock/End) report a rejected write honestly too; those tests pin the hub.html
 * behaviour, the only surface with session controls.
 *
 * The real setScaffolding runs against a stubbed DOM and Firestore, so the assertions are about which button is lit
 * afterwards.
 *
 * MV-X-23. Fails against the unmodified tree: 1 of 1.
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource, method } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const HUB = hubSource();

/** A dashboard with the real scaffolding path over a stubbed DOM + Firestore. */
function dash({ writeFails = false, noDb = false, teamId = 'T1', start = 'high' } = {}) {
    const feed = [];
    const btns = [
        { dataset: { level: 'high' }, _c: new Set(start === 'high' ? ['active'] : []) },
        { dataset: { level: 'low' }, _c: new Set(start === 'low' ? ['active'] : []) },
    ];
    btns.forEach((b) => {
        b.classList = {
            contains: (c) => b._c.has(c),
            toggle: (c, on) => (on ? b._c.add(c) : b._c.delete(c)),
        };
    });
    const document_ = { querySelectorAll: () => btns };
    const db = {
        collection: () => ({
            add: () => (writeFails ? Promise.reject(new Error('denied')) : Promise.resolve({})),
        }),
    };
    // The write now deadlines through _withTimeout, so the helper and
    // its budget are lifted alongside it.
    const src = [
        method(DASH, 'setScaffolding'),
        method(DASH, '_activeScaffoldLevel'),
        method(DASH, '_writeScaffolding'),
        method(DASH, '_withTimeout'),
    ].join(',\n');
    const C = new Function('document', 'console', 'mvAlert', 'return ({\n'
        + '  db: null, _scaffoldSet: {}, selectedGroupId: "Group A", _team: null, __feed: null, WRITE_TIMEOUT_MS: 10000, SEND_HOLD_MS: 2000,\n'
        + '  addActivityItem(i) { this.__feed.push(i); },\n'
        + '  _realTeamId() { return this._team; },\n'
        + src + '\n})')(document_, { warn: () => {} }, () => {});
    C.__feed = feed;
    C.db = noDb ? null : db;
    C._team = teamId;
    C.groups = { 'Group A': { currentLocation: 0 } };
    C._activeScenarioId = () => 'current';
    C._resolveTeacherClass = () => ({ week: 4 });
    C._findScenario = () => ({ week: 4, locations: [{ writingTask: { scaffolding: { high: {}, low: {} } } }] });
    const lit = () => (btns.find((b) => b._c.has('active')) || {}).dataset?.level ?? null;
    return { d: C, feed, lit };
}

// ---------------------------------------------------------------------------
// The optimistic toggle can now come back.
// ---------------------------------------------------------------------------

test('a FAILED write puts the button back', async () => {
    // A failed write must not leave the dashboard showing 'low' while the team was
    // still on 'high'.
    const { d, lit } = dash({ start: 'high', writeFails: true });
    await d.setScaffolding('low');
    assert.equal(lit(), 'high', 'the previous level must be restored');
});

test('a successful write keeps the new button lit', async () => {
    const { d, lit } = dash({ start: 'high' });
    await d.setScaffolding('low');
    assert.equal(lit(), 'low');
});

test('the flip is still OPTIMISTIC, not deferred', async () => {
    // A control that waits for a round-trip before moving feels broken. The
    // button must light immediately and only revert if the write fails.
    let release;
    const gate = new Promise((r) => { release = r; });
    const { d, lit } = dash({ start: 'high' });
    d.db = { collection: () => ({ add: () => gate }) };
    const p = d.setScaffolding('low');
    await Promise.resolve();
    assert.equal(lit(), 'low', 'it must light before the write resolves');
    release({});
    await p;
    assert.equal(lit(), 'low');
});

test('an unresolvable team id also reverts', async () => {
    // The branch refused the write but left the button flipped.
    const { d, lit, feed } = dash({ start: 'high', teamId: null });
    await d.setScaffolding('low');
    assert.equal(lit(), 'high');
    assert.equal(feed[0].type, 'alert');
    assert.match(feed[0].message, /no team id yet/);
});

test('no database reverts too, and says so', async () => {
    const { d, lit, feed } = dash({ start: 'high', noDb: true });
    await d.setScaffolding('low');
    assert.equal(lit(), 'high');
    assert.match(feed[0].message, /not connected/);
});

// ---------------------------------------------------------------------------
// The feed half, same as the send-honesty case.
// ---------------------------------------------------------------------------

test('a failed change is reported as NOT applied', async () => {
    const { d, feed } = dash({ writeFails: true });
    await d.setScaffolding('high');
    assert.equal(feed.length, 1);
    assert.equal(feed[0].type, 'alert');
    assert.match(feed[0].message, /Could not change scaffolding for Group A/);
    assert.ok(!/^Scaffolding set to/.test(feed[0].message), 'nothing may claim it applied');
});

test('a successful change is still reported', async () => {
    const { d, feed } = dash();
    await d.setScaffolding('high');
    assert.equal(feed.length, 1);
    assert.equal(feed[0].type, 'intervention');
    assert.match(feed[0].message, /Scaffolding set to high for Group A/);
});

test('MV-X-23: the feed reflects the week and the current station’s available writing support', async () => {
    for (const [week, button, high, actual] of [[2, 'low', true, 'high'], [4, 'low', true, 'low'],
        [4, 'high', true, 'high'], [5, 'high', false, 'low']]) {
        const { d, feed } = dash();
        d.groups['Group A'].currentLocation = 1;
        d._findScenario = () => ({ week, locations: [
            { writingTask: { scaffolding: { high: {} } } },
            { writingTask: high ? { scaffolding: { high: {}, low: {} } } : { lowScaffolding: {} } },
        ] });
        await d.setScaffolding(button);
        assert.equal(feed[0].message, `Scaffolding set to ${actual} for Group A`);
    }
    const { d, feed } = dash();
    d._findScenario = () => null;
    await d.setScaffolding('high');
    assert.equal(feed[0].message, 'Writing support request sent to Group A');
});

test('nothing is logged before the write resolves', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const { d, feed } = dash();
    d.db = { collection: () => ({ add: () => gate }) };
    const p = d.setScaffolding('high');
    await Promise.resolve();
    assert.equal(feed.length, 0);
    release({});
    await p;
    assert.equal(feed.length, 1);
});

test('exactly ONE feed entry per change, whatever happens', async () => {
    for (const opts of [{}, { writeFails: true }, { noDb: true }, { teamId: null }]) {
        const { d, feed } = dash(opts);
        await d.setScaffolding('high');
        assert.equal(feed.length, 1, JSON.stringify(opts));
    }
});

test('setScaffolding resolves whether it applied', async () => {
    // So a caller (or a future queue) can react rather than guess.
    assert.equal(await dash().d.setScaffolding('high'), true);
    assert.equal(await dash({ writeFails: true }).d.setScaffolding('high'), false);
});

// ---------------------------------------------------------------------------
// A double tap. Fails against the unmodified tree: 1 of 2 (two changes for one tap,
// in the feed and in the research file).
// ---------------------------------------------------------------------------

test('a double tap on the same button writes one change', async () => {
    const { d, feed, lit } = dash({ start: 'low' });
    let writes = 0;
    d.db = { collection: () => ({ add: () => { writes++; return Promise.resolve({}); } }) };
    await Promise.all([d.setScaffolding('high'), d.setScaffolding('high')]);
    await d.setScaffolding('high');
    assert.equal(writes, 1);
    assert.equal(feed.length, 1);
    assert.equal(lit(), 'high');
});

test('the other button, another team, a later tap and a new try after a failure still write', async () => {
    const { d } = dash({ start: 'low' });
    let writes = 0;
    let fail = false;
    d.db = { collection: () => ({ add: () => { writes++; return fail ? Promise.reject(new Error('denied')) : Promise.resolve({}); } }) };
    await d.setScaffolding('high');
    await d.setScaffolding('low');
    await d.setScaffolding('high');
    assert.equal(writes, 3, 'the other button is a change of its own');
    d.groups['Group B'] = { currentLocation: 0 };
    d.selectedGroupId = 'Group B';
    await d.setScaffolding('high');
    assert.equal(writes, 4);
    if (d._scaffoldTap) d._scaffoldTap.at -= 5000;
    fail = true;
    assert.equal(await d.setScaffolding('high'), false);
    fail = false;
    assert.equal(await d.setScaffolding('high'), true);
    assert.equal(writes, 6);
});

// ---------------------------------------------------------------------------
// What the fix established must not have moved.
// ---------------------------------------------------------------------------

test('Low is still scaffolding-RESET, not "force LOW"', async () => {
    // In a study whose scaffolding level IS the manipulation, a teacher
    // may add support and take it away, but never push a team BELOW their
    // assigned level. The row rewrote the function around that line.
    const src = method(DASH, '_writeScaffolding');
    assert.match(src, /const kind = \(level === 'high'\) \? 'scaffolding-bump' : 'scaffolding-reset';/);
    assert.match(src, /delta: \(level === 'high'\) \? 1 : 0,/);
});

test('createdAt is still an ISO STRING', async () => {
    // Pinned in the source comment: app.js compares it as a string, so a
    // Firestore Timestamp would apply the bump with no student notification.
    const src = method(DASH, '_writeScaffolding');
    assert.match(src, /createdAt: new Date\(\)\.toISOString\(\)/);
});

// ---------------------------------------------------------------------------
// The session controls report a rejected write honestly; pinned here.
// ---------------------------------------------------------------------------

test('hub.html session controls still confirm the write', () => {
    // The optimistic-revert fix. If it ever regresses, that defect becomes live again — so the
    // duplicate is recorded with a guard rather than just a note.
    assert.match(HUB, /await .*classSessions.*\.(set|update)\(/s);
});

test('there is no SECOND session-control implementation to fix', () => {
    // The reason the row needs no code change. The orchestration dashboard
    // reads class sessions and updates its own state, but the Start / Lock /
    // Unlock / End controls live only in hub.html.
    const dash = DASH;
    for (const control of ['startSession(', 'lockSession(', 'unlockSession(', 'endSession(']) {
        assert.ok(!dash.includes('Dashboard.' + control),
            'a second ' + control + ' would need the same revert applied to it too');
    }
});

test('and its writes are awaited where they do exist', () => {
    // dashboard.js does write classSessions (adopting a session, ending it).
    // Those already await; pinned so the row is not quietly reopened.
    const bare = (DASH.match(/\n\s+this\.db\.collection\('classSessions'\)/g) || []).length;
    assert.equal(bare, 0, 'every classSessions write must be awaited');
});
