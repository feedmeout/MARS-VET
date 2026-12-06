/**
 * Two TeamManager methods with no caller were presented as live API and
 * each carried a latent defect for whoever called them next.
 *
 * joinTeamAsync (docblock: "Called from the student app" — it is not; the
 * student path is joinTeamTransactional) decided whether to try Firebase by
 * comparing joinTeam's message against the ENGLISH literal
 * 'Invalid team code. Please check and try again.' — but joinTeam returns
 * TM_T('team-code.err.invalid', …), which is Greek under the student UI. So
 * under Greek the "not found locally" case never reached
 * fetchTeamFromFirebase: observed in a vm with i18nT returning a Greek
 * string — joinTeamAsync returned the Greek invalid-code message and the
 * Firebase lookup was called 0 times.
 *
 * loadTeamsFromFirebase (docblock: "teacher startup" — no caller; hydration
 * goes through refreshClassTeamsFromCloud) merged EVERY team matching the
 * classId into the local store with no owner filter — exactly the
 * cross-teacher C01 collision the file's own owner-keying comments describe and its
 * sibling filters against.
 *
 * FIX: both docblocks say they have no caller in the app and why they are
 * kept; joinTeamAsync compares against the same localized string joinTeam
 * returns; loadTeamsFromFirebase applies the sibling's owner filter.
 * Deliberately NOT done: deleting either method (the project rule is to
 * keep code, and both are referenced by name in the
 * file's own comments and the architecture docs).
 *
 * Since then the owner scope is in the query as well (TeamManager.
 * _ownedTeamDocs): firestore.rules let a teacher list only teams whose
 * createdBy is their uid or the legacy 'teacher' stamp, so signed out there
 * is nothing to read, and a doc with no createdBy at all is not listable.
 *
 * Fails against the unmodified tree: 5 of 7.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const TM_SRC = read('ar-app/js/team-manager.js');

const GREEK_INVALID = 'Μη έγκυρος κωδικός ομάδας.';

/**
 * The real module in a realm with a Greek i18n table and a scripted cloud:
 * `cloudDocs` is the teams collection (doc id = doc.id), where() chains with
 * '==' and 'array-contains', and every query is recorded. A teams LIST must
 * filter createdBy on the signed-in uid or the legacy 'teacher' stamp, or it
 * is refused with permission-denied, as firestore.rules now refuse it.
 */
function loadTeamManager({ localTeams = [], cloudDocs = [], uid = 'me', greek = true } = {}) {
    const store = new Map([['marsvet_teams', JSON.stringify({ teams: localTeams })]]);
    const queries = [];
    const hit = (d, [f, op, v]) => (op === 'array-contains' ? Array.isArray(d[f]) && d[f].includes(v) : d[f] === v);
    const query = (name, filters) => ({
        where: (f, op, v) => query(name, filters.concat([[f, op, v]])),
        limit: () => query(name, filters),
        get: async () => {
            queries.push({ name, filters });
            if (name === 'teams' && !filters.some(([f, op, v]) =>
                f === 'createdBy' && op === '==' && !!uid && (v === uid || v === 'teacher'))) {
                throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
            }
            const docs = (name === 'teams' ? cloudDocs : [])
                .filter((d) => filters.every((c) => hit(d, c)))
                .map((d) => ({ id: d.id, data: () => ({ ...d }) }));
            return { empty: docs.length === 0, docs };
        },
    });
    const db = { collection: (name) => query(name, []) };
    const win = {
        db,
        i18nT: (key, fallback) => (greek && key === 'team-code.err.invalid') ? GREEK_INVALID : fallback,
    };
    const ctx = {
        window: win,
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        document: { addEventListener() {}, getElementById: () => null },
        console: { log() {}, info() {}, warn() {}, error() {} },
        Date, Math, JSON, Array, Object, String, Number, Set, Map, Promise, setTimeout,
    };
    ctx.globalThis = ctx;
    vm.runInNewContext(TM_SRC, ctx);
    const TM = win.TeamManager || ctx.TeamManager;
    TM._currentTeacherUid = () => uid;
    return { TM, store, queries };
}

// ── joinTeamAsync under a Greek UI ───────────────────────────────────────────

test('joinTeamAsync reaches the Firebase lookup under the Greek UI', async () => {
    const { TM } = loadTeamManager();
    let fetched = 0;
    TM.fetchTeamFromFirebase = async () => { fetched++; return null; };
    const r = await TM.joinTeamAsync('MARS-ZZZZ', { id: 's1', name: 'Maria' });
    assert.equal(fetched, 1, 'the "not found locally" case must try the cloud');
    assert.equal(r.success, false);
    assert.equal(r.message, GREEK_INVALID, 'and the final refusal is still localized');
});

test('a cloud hit is cached and joined, in Greek as in English', async () => {
    for (const greek of [true, false]) {
        const { TM } = loadTeamManager({ greek });
        TM.fetchTeamFromFirebase = async () => ({
            id: 'T009', code: 'MARS-ZZZZ', name: 'Team Zeta', classId: 'C01',
            condition: 'AR_SYMMETRIC', roster: [], members: [], captainId: null,
            maxSize: 4, isFull: false, isActive: true,
        });
        const r = await TM.joinTeamAsync('MARS-ZZZZ', { id: 's1', name: 'Maria' }, 4);
        assert.ok(r.success || r.needsSize, JSON.stringify(r));
    }
});

test('the gate no longer names the English literal', () => {
    const at = TM_SRC.indexOf('async joinTeamAsync(');
    const fn = TM_SRC.slice(at, TM_SRC.indexOf('\n    },', at));
    assert.ok(!/result\.message !== 'Invalid team code/.test(fn));
    assert.match(fn, /TM_T\('team-code\.err\.invalid'/);
});

// ── loadTeamsFromFirebase and the owner filter ────────────────────────────

const cloud = [
    { id: 'T001', code: 'MARS-AAAA', classId: 'C01', isActive: true, createdBy: 'me' },
    { id: 'T002', code: 'MARS-BBBB', classId: 'C01', isActive: true, createdBy: 'colleague' },
    { id: 'T003', code: 'MARS-CCCC', classId: 'C01', isActive: true },                    // legacy, unowned
    { id: 'T004', code: 'MARS-DDDD', classId: 'C01', isActive: true, createdBy: 'teacher' }, // legacy value
];

test('loadTeamsFromFirebase does not hydrate a colleague\'s C01 teams', async () => {
    const { TM, store, queries } = loadTeamManager({ cloudDocs: cloud });
    await TM.loadTeamsFromFirebase('C01');
    const ids = JSON.parse(store.get('marsvet_teams')).teams.map((t) => t.id).sort();
    // T003 has no createdBy at all: no owner filter matches it, so a teacher
    // cannot list it (a get by id still may).
    assert.deepEqual(ids, ['T001', 'T004'], 'own + legacy (\'teacher\'), never the colleague\'s');
    // Owner-scoped in the query, one read per owner value, each keeping the
    // method's own isActive and classId clauses.
    assert.deepEqual(queries.map((q) => q.filters.find(([f]) => f === 'createdBy')[2]).sort(), ['me', 'teacher']);
    for (const q of queries) {
        assert.ok(q.filters.some(([f, op, v]) => f === 'isActive' && op === '==' && v === true), 'isActive clause kept');
        assert.ok(q.filters.some(([f, op, v]) => f === 'classId' && op === '==' && v === 'C01'), 'classId clause kept');
    }
});

test('signed out there is nothing to read — nothing merges, as in the sibling', async () => {
    // _ownedTeamDocs: a teacher may list only by owner, and with no uid
    // there is no owner, so no query is sent at all (the rules would refuse
    // an unscoped one) and the local store is left as it was.
    const { TM, store, queries } = loadTeamManager({ cloudDocs: cloud, uid: null });
    await TM.loadTeamsFromFirebase('C01');
    const ids = JSON.parse(store.get('marsvet_teams')).teams.map((t) => t.id).sort();
    assert.deepEqual(ids, []);
    assert.equal(queries.length, 0, 'no read without an owner to scope it to');
});

test('it is still merge-only — a local team the cloud does not carry survives', async () => {
    const local = [{ id: 'T100', code: 'MARS-LLLL', classId: 'C01', isActive: true, createdBy: 'me' }];
    const { TM, store } = loadTeamManager({ cloudDocs: cloud, localTeams: local });
    await TM.loadTeamsFromFirebase('C01');
    const ids = JSON.parse(store.get('marsvet_teams')).teams.map((t) => t.id);
    assert.ok(ids.includes('T100'));
});

// ── the premise, and the docblocks ───────────────────────────────────────────

function files(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) { if (name !== 'node_modules' && name !== 'vendor') files(p, out); }
        else if (/\.(js|html)$/.test(name)) out.push(p);
    }
    return out;
}

test('neither method has a caller in the app, and both docblocks say so', () => {
    for (const p of files(resolve(repo, 'ar-app'))) {
        if (p.endsWith('js/team-manager.js')) continue;
        const s = readFileSync(p, 'utf8');
        assert.ok(!/\.joinTeamAsync\(/.test(s), p + ' calls joinTeamAsync');
        assert.ok(!/\.loadTeamsFromFirebase\(/.test(s), p + ' calls loadTeamsFromFirebase');
    }
    for (const sig of ['async joinTeamAsync(', 'async loadTeamsFromFirebase(']) {
        const at = TM_SRC.indexOf(sig);
        const doc = TM_SRC.slice(TM_SRC.lastIndexOf('/**', at), at);
        assert.match(doc, /No caller in the app/, sig);
        assert.ok(!/Called from the student app|\(teacher startup\)/.test(doc), sig + ' still claims a caller');
    }
});
