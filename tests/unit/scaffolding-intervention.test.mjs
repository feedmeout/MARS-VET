/**
 * The High Scaffolding button wrote a doc no student could consume.
 *
 * The dashboard wrote:
 *
 *     { type: 'scaffolding_change', groupId: <display name>, level,
 *       timestamp: serverTimestamp() }
 *
 * The student listener needs:
 *
 *     .where('teamId', '==', this.teamId)      // doc had NO teamId field
 *     data.kind === 'scaffolding-bump'          // doc had `type`, not `kind`
 *     data.createdAt >= sinceIso                // string compare
 *
 * Three independent mismatches, each fatal alone. attention-queue.js already
 * writes the contract the student side implements, and the rules suite encodes
 * the same shape — so the dashboard was the odd one out, not the contract.
 *
 * ⚠ Two traps the fix had to respect, both of which would make things WORSE
 * than the silent no-op:
 *
 *   1. createdAt must be an ISO STRING. app.js compares it with `>=` against
 *      new Date().toISOString(). A Firestore Timestamp compares false, so the
 *      bump would apply with no notification to the student.
 *   2. Only HIGH may emit the bump. _applyScaffoldingBump ignores `delta` and
 *      hard-sets the override to 'high' ("a bump always means HIGH"), so
 *      routing the Low button through the bump contract would RAISE support.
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

function loadDashboard() {
    const writes = [];
    const ctx = {
        window: {},
        document: {
            getElementById: () => null,
            querySelectorAll: () => [],
        },
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        mvAlert: () => {},
        firebase: { firestore: { FieldValue: { serverTimestamp: () => ({ __serverTimestamp: true }) } } },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, setTimeout, clearTimeout,
    };
    vm.createContext(ctx);
    vm.runInContext(`${SRC}\nthis.__D = window.Dashboard;`, ctx);
    const d = ctx.__D;
    d.db = {
        collection: (name) => ({
            add: (data) => { writes.push({ collection: name, data }); return Promise.resolve(); },
            doc: () => ({ set: () => Promise.resolve() }),
        }),
    };
    d.groups = { Rovers: { sessions: [{ sessionId: 's1', teamId: 't1' }] } };
    d.selectedGroupId = 'Rovers';
    d.activityLog = [];
    d.addActivityItem = (i) => d.activityLog.push(i);
    return { d, writes };
}

test('High writes the contract the student actually listens for', () => {
    const { d, writes } = loadDashboard();
    d.setScaffolding('high');

    assert.equal(writes.length, 1, 'one intervention doc');
    const { collection, data } = writes[0];
    assert.equal(collection, 'interventions');
    assert.equal(data.teamId, 't1', 'the query is where(teamId == <doc id>)');
    assert.equal(data.kind, 'scaffolding-bump', 'the handler tests `kind`, not `type`');
    assert.equal(data.delta, 1);
    assert.equal(data.type, undefined, 'the unusable `type` field must be gone');
    assert.equal(data.groupId, undefined, 'the display name must not be the address');
});

test('createdAt is an ISO string, never a server Timestamp', () => {
    // app.js: `const isLive = !data.createdAt || data.createdAt >= sinceIso;`
    // A Timestamp object compares false there and the student gets no toast —
    // the bump would apply invisibly, which is its own bug.
    const { d, writes } = loadDashboard();
    d.setScaffolding('high');
    const { createdAt } = writes[0].data;
    assert.equal(typeof createdAt, 'string', 'must be a string for the >= compare');
    assert.match(createdAt, /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/, 'must be ISO-8601');
    assert.equal(writes[0].data.timestamp, undefined,
        'the serverTimestamp field must be REPLACED, not supplemented');
    // Sanity: the comparison the student performs actually works on createdAt.
    const sinceIso = new Date(Date.now() - 60_000).toISOString();
    assert.equal(createdAt >= sinceIso, true, 'a fresh doc must read as live');
});

test('Low emits a RESET, never a bump', () => {
    // _applyScaffoldingBump ignores `delta` and hard-sets 'high', so routing
    // Low through the bump contract would make support go UP. When the suite
    // was written Low wrote nothing at all and said so in an activity item;
    // the fix gave it its own kind, which is what it always needed.
    const { d, writes } = loadDashboard();
    d.setScaffolding('low');
    assert.equal(writes.length, 1, 'Low must now be delivered');
    assert.equal(writes[0].data.kind, 'scaffolding-reset');
    assert.notEqual(writes[0].data.kind, 'scaffolding-bump', 'never the raising kind');
    assert.equal(writes[0].data.delta, 0);
    const alert = d.activityLog.find(i => i.type === 'alert');
    assert.ok(!alert, 'and the "not delivered" warning is gone with the gap');
});

test('High still emits the bump', () => {
    const { d, writes } = loadDashboard();
    d.setScaffolding('high');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].data.kind, 'scaffolding-bump');
    assert.equal(writes[0].data.delta, 1);
});

test('the student handler still hard-sets high and ignores delta', () => {
    // The hard-set is WHY Low is excluded. If the handler ever becomes level-aware,
    // revisit — the Low button can then be wired up.
    const app = read('ar-app/app.js');
    // Brace-match rather than slicing to the "next" method name —
    // _scaffoldOverrideKey is defined BEFORE the handler, so an indexOf boundary
    // silently produces an empty slice and the assertions vacuously pass.
    const start = app.indexOf('_applyScaffoldingBump(live) {');
    assert.notEqual(start, -1, 'the handler must still exist');
    let depth = 0, i = app.indexOf('{', start);
    const open = i;
    for (; i < app.length; i++) {
        if (app[i] === '{') depth++;
        else if (app[i] === '}') { depth--; if (depth === 0) break; }
    }
    const fn = app.slice(open, i + 1);
    assert.ok(fn.length > 50, 'the extracted handler must not be empty');
    assert.match(fn, /this\._scaffoldOverride = 'high';/,
        'a bump still means HIGH unconditionally');
    assert.ok(!/delta/.test(fn), 'the handler still ignores delta');
});

test('an unresolvable group writes nothing and says so', () => {
    const { d, writes } = loadDashboard();
    d.groups['Ghosts'] = { sessions: [] };
    d.selectedGroupId = 'Ghosts';
    d.setScaffolding('high');
    assert.equal(writes.length, 0, 'no undeliverable doc');
    assert.ok(d.activityLog.some(i => /Could not change scaffolding/.test(i.message)));
});

test('the write matches attention-queue.js, the reference writer', () => {
    // Two writers, one contract. If they drift again the student silently
    // stops receiving one of them.
    const aq = read('ar-app/teacher-dashboard/attention-queue.js');
    // The attention queue's only scaffolding action is the idle-writer
    // card's "Add scaffolding" (`add-scaffolding`). It wrote a reset for a
    // while, under the id `lower-scaffolding`, which gave a stalled team no
    // support at all; it writes the bump the dashboard's HIGH writes again,
    // so the shared contract to check is the bump one. REWRITTEN with that
    // change; the dashboard still writes both kinds.
    for (const field of ["kind: 'scaffolding-bump'", 'delta: 1', 'createdAt: new Date().toISOString(),']) {
        assert.ok(aq.includes(field), `attention-queue.js should write ${field}`);
    }
    assert.match(SRC, /const kind = \(level === 'high'\) \? 'scaffolding-bump' : 'scaffolding-reset';/,
        'dashboard.js must pick the kind from the level');
    assert.ok(SRC.includes('createdAt: new Date().toISOString()'),
        'and keep the ISO string both sides parse');
});

test('the shape matches what the rules suite encodes', () => {
    // tests/firestore-rules/hints-nudges-interventions.test.mjs seeds
    // { teamId, kind:'scaffolding-bump', delta:1 } — the intended contract.
    const rules = read('tests/firestore-rules/hints-nudges-interventions.test.mjs');
    assert.match(rules, /teamId: 'team-1', kind: 'scaffolding-bump', delta: 1/,
        'the encoded contract must still be this shape');
});
