/**
 * loadTeamsFromFirebase logged the snapshot size as "Loaded N teams"
 * after the owner filter had skipped some of them.
 *
 * The fix added the filter inside the forEach (a colleague's C01 teams are
 * skipped, since class spec ids collide across devices) but left the trailing
 * console.log on `snapshot.docs.length`. With the filter in place that
 * number includes the docs the function deliberately did NOT merge, so the
 * line described work the function had not done: the r43 fixture (four
 * cloud docs, one a colleague's) logged "Loaded 4 teams" after merging 3.
 *
 * Observed by running the module in node:vm against that fixture with a
 * capturing console.
 *
 * Fixed by counting inside the loop after the filter and logging
 * "Loaded <merged> of <snapshot> teams". Deliberately NOT changed: the
 * method still has no caller (team-manager-retired-paths pins that), the
 * filter, and the merge-only semantics.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 2).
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
const TM_SRC = readFileSync(resolve(repo, 'ar-app/js/team-manager.js'), 'utf8');

/** The real module with a scripted cloud and a console that keeps its lines. */
function loadTeamManager({ cloudDocs = [], uid = 'me' } = {}) {
    const store = new Map([['marsvet_teams', JSON.stringify({ teams: [] })]]);
    // Filters are honoured, as the rules now make them matter: a teacher's
    // teams list must name an owner (createdBy == uid, or 'teacher').
    const db = {
        collection: () => {
            const make = (filters) => ({
                where: (f, _op, v) => make([...filters, [f, v]]),
                get: async () => {
                    const hits = cloudDocs.filter((d) => filters.every(([f, v]) => d[f] === v));
                    return { empty: hits.length === 0, docs: hits.map((d) => ({ id: d.id, data: () => d })) };
                },
            });
            return make([]);
        },
    };
    const logs = [];
    const win = { db, i18nT: (key, fallback) => fallback };
    const ctx = {
        window: win,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        document: { addEventListener() {}, getElementById: () => null },
        console: { log: (...a) => logs.push(a.join(' ')), info() {}, warn() {}, error() {} },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, setTimeout,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(TM_SRC, ctx);
    const TM = win.TeamManager || ctx.TeamManager;
    TM._currentTeacherUid = () => uid;
    return { TM, store, logs };
}

const cloud = [
    { id: 'T001', code: 'MARS-AAAA', classId: 'C01', isActive: true, createdBy: 'me' },
    { id: 'T002', code: 'MARS-BBBB', classId: 'C01', isActive: true, createdBy: 'colleague' },
    { id: 'T003', code: 'MARS-CCCC', classId: 'C01', isActive: true },
    { id: 'T004', code: 'MARS-DDDD', classId: 'C01', isActive: true, createdBy: 'teacher' },
];

test('case 1: the log reports the merged count, and only own and legacy teams arrive', async () => {
    // The colleague's team is no longer fetched at all (the query names the
    // owner), and a doc with no owner field cannot be queried by it.
    const { TM, store, logs } = loadTeamManager({ cloudDocs: cloud });
    await TM.loadTeamsFromFirebase('C01');
    const merged = JSON.parse(store.get('marsvet_teams')).teams.map((t) => t.id).sort();
    assert.deepEqual(merged, ['T001', 'T004']);
    const line = logs.find((l) => /Loaded/.test(l));
    assert.ok(line, 'the load still logs');
    assert.match(line, /Loaded 2 of 2 teams/);
});

test('case 2: signed out there is nothing a teacher may read, so nothing loads', async () => {
    const { TM, store, logs } = loadTeamManager({ cloudDocs: cloud, uid: null });
    await TM.loadTeamsFromFirebase('C01');
    assert.deepEqual(JSON.parse(store.get('marsvet_teams')).teams, []);
    assert.equal(logs.find((l) => /Loaded/.test(l)), undefined);
});
