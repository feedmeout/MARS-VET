/**
 * The other half of the teacher-action bundle.
 *
 * ── The session-controls finding is a DUPLICATE of an earlier finding, and saying so is the deliverable ──
 *
 * "Session controls swallow a rejected write and render success" is the recorded
 * finding almost word for word ("Session Start/Lock/Unlock/End report success
 * on a rejected write"). The fix landed against hub.html — the only surface with
 * session controls — and the tests below pin that the fix is still in place.
 * No second implementation exists to fix. Recorded rather than re-fixed,
 * because a second "fix" for an already-fixed row is how a codebase grows two
 * of everything.
 *
 * ── The setScaffolding finding is real, and is the send-honesty defect at the other quick action ────────
 *
 * setScaffolding had BOTH halves of the same defect:
 *
 *   the write   `interventions.add({…}).catch(err => console.warn(…))` and
 *               then an unconditional "Scaffolding set to …" in the activity
 *               feed — logged before the write resolved.
 *   the button  the `.active` class flipped BEFORE the write and never
 *               reverted, so a rejected write left the dashboard showing HIGH
 *               while the team was still on LOW.
 *
 * The second is worse than a missed message. A teacher who believes extra
 * support is in place stops watching the team that still needs it.
 *
 * THE FLIP STAYS OPTIMISTIC. Instant feedback is right, and a control that
 * waits for a round-trip before moving feels broken. What was missing is the
 * other half of the contract: put it back if the write does not land.
 *
 * BEHAVIOURAL: the real setScaffolding runs against a stubbed DOM and
 * Firestore, so the assertions are about which button is lit afterwards.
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

const DASH = read('ar-app/teacher-dashboard/dashboard.js');
const HUB = read('ar-app/hub.html');

function member(sig) {
    const at = DASH.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = DASH.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < DASH.length; i++) {
        const c = DASH[i], next = DASH[i + 1];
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
    return DASH.slice(at, i + 1).trim();
}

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
        member('async setScaffolding(level)'),
        member('_activeScaffoldLevel()'),
        member('async _writeScaffolding(level)'),
        member('_withTimeout(promise, ms)'),
    ].join(',\n');
    const C = new Function('document', 'console', 'mvAlert', 'return ({\n'
        + '  db: null, selectedGroupId: "Group A", _team: null, __feed: null, WRITE_TIMEOUT_MS: 10000,\n'
        + '  addActivityItem(i) { this.__feed.push(i); },\n'
        + '  _realTeamId() { return this._team; },\n'
        + src + '\n})')(document_, { warn: () => {} }, () => {});
    C.__feed = feed;
    C.db = noDb ? null : db;
    C._team = teamId;
    const lit = () => (btns.find((b) => b._c.has('active')) || {}).dataset?.level ?? null;
    return { d: C, feed, lit };
}

// ---------------------------------------------------------------------------
// The optimistic toggle can now come back.
// ---------------------------------------------------------------------------

test('a FAILED write puts the button back', async () => {
    // The finding. A failed write left the dashboard showing 'low' while the team was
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
// What the fix established must not have moved.
// ---------------------------------------------------------------------------

test('Low is still scaffolding-RESET, not "force LOW"', async () => {
    // In a study whose scaffolding level IS the manipulation, a teacher
    // may add support and take it away, but never push a team BELOW their
    // assigned level. The row rewrote the function around that line.
    const src = member('async _writeScaffolding(level)');
    assert.match(src, /const kind = \(level === 'high'\) \? 'scaffolding-bump' : 'scaffolding-reset';/);
    assert.match(src, /delta: \(level === 'high'\) \? 1 : 0,/);
});

test('createdAt is still an ISO STRING', async () => {
    // Pinned in the source comment: app.js compares it as a string, so a
    // Firestore Timestamp would apply the bump with no student notification.
    const src = member('async _writeScaffolding(level)');
    assert.match(src, /createdAt: new Date\(\)\.toISOString\(\)/);
});

// ---------------------------------------------------------------------------
// Already fixed earlier. Verified, not re-fixed.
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
