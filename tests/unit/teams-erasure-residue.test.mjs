/**
 * The identity the erasure cascade could not reach.
 *
 * The follow-up row calls the problem "`teams` erasure residue: the pseudonym sits
 * inside a `members` array". **It is bigger than that.** A `teams` document
 * holds
 *
 *     members: [{ id: <pseudonym>, name: <REAL NAME>, email: <REAL EMAIL>, … }]
 *     roster:  [<REAL EMAIL>, …]
 *
 * so `teams` is the SECOND collection carrying a real identity — the first was
 * `students`. A learner who withdrew had every pseudonymised
 * trace erased and their **name and email left in their team, permanently**.
 *
 * Neither array is reachable by the cascade's `where(keyField, '==', value)`:
 * `array-contains` on an array of OBJECTS matches a whole object exactly, and
 * `roster` is keyed by email, which an erasure request does not carry.
 *
 * TWO DELIBERATE DIFFERENCES FROM EVERY OTHER COLLECTION, both tested here:
 *
 *   NEVER MARKED, only redacted at purge. Marking sets `_erasurePending` on the
 *   DOCUMENT and every reader filters those out — so tagging a team would make
 *   the whole team vanish for the teammates who did not withdraw. That is also
 *   why the row does not carry the "filter the readers too" work that the
 *   other erasure-tagged collections all needed: nothing is ever tagged, so no reader
 *   sees a different collection during the grace window.
 *
 *   REDACTED, never deleted. A team is shared. Deleting it would erase three
 *   other learners' membership along with it.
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
const SCRIPT = read('scripts/process-deletion-requests.mjs');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Lift `redactTeamMembership` out of the script and run it against a fake
 * Firestore. Brace-matched, not a byte window. `retireTeamId` is a stand-in
 * that records the team ids handed to it (the real one is tested below).
 */
function lift(src, { docs, dryRun = false }) {
    const at = src.indexOf('async function redactTeamMembership(pseudonym) {');
    assert.notEqual(at, -1, 'the redaction must still exist');
    let depth = 0, i = src.indexOf('{', at);
    const open = i;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = src.slice(at, i + 1);

    const updates = [];
    const makeDoc = (id, data) => ({
        id,
        data: () => data,
        ref: { update: async (u) => { updates.push({ id, u }); Object.assign(data, u); } },
    });
    const all = Object.entries(docs).map(([id, d]) => makeDoc(id, d));

    const query = (from = 0) => ({
        orderBy: () => query(from),
        limit: (n) => query(from),
        startAfter: (cursor) => query(all.findIndex((d) => d.id === cursor.id) + 1),
        get: async () => {
            const page = all.slice(from);
            return { empty: page.length === 0, docs: page, size: page.length };
        },
    });
    const db = { collection: () => query(0) };

    const retired = [];
    const retireTeamId = async (id) => { retired.push(id); return /^T\d{3,}$/.test(id) ? 1 : 0; };
    // eslint-disable-next-line no-new-func
    const fn = new Function('db', 'dryRun', 'Array', 'Object', 'retireTeamId',
        `${body}; return redactTeamMembership;`)(db, dryRun, Array, Object, retireTeamId);
    return { fn, updates, docs, retired };
}

const team = (over = {}) => ({
    name: 'Rovers',
    members: [
        { id: 'S001', name: 'Maria Papadopoulou', email: 'maria@school.gr', role: null },
        { id: 'S002', name: 'Giannis Nikolaou', email: 'giannis@school.gr', role: null },
    ],
    roster: ['maria@school.gr', 'giannis@school.gr'],
    ...over,
});

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('a withdrawn learner\'s NAME and EMAIL leave the team', async () => {
    const { fn, docs } = lift(SCRIPT, { docs: { t1: team() } });
    const counts = await fn('S001');
    assert.equal(counts.teamsRedacted, 1);
    assert.equal(counts.membersRemoved, 1);

    const left = JSON.stringify(docs.t1);
    assert.ok(!/Maria|Papadopoulou|maria@school\.gr/i.test(left),
        `identity survived erasure: ${left}`);
});

test('the ROSTER entry goes too — it is keyed by email, not pseudonym', async () => {
    // The half the cascade could never have reached even with array-contains:
    // an erasure request carries a pseudonym, and `roster` holds addresses.
    // The address comes from the departing member's OWN entry.
    const { fn, docs } = lift(SCRIPT, { docs: { t1: team() } });
    const counts = await fn('S001');
    assert.equal(counts.rosterEntriesRemoved, 1);
    assert.deepEqual([...docs.t1.roster], ['giannis@school.gr']);
});

test('the teammates who did NOT withdraw are untouched', async () => {
    const { fn, docs } = lift(SCRIPT, { docs: { t1: team() } });
    await fn('S001');
    assert.equal(docs.t1.members.length, 1);
    assert.equal(docs.t1.members[0].id, 'S002');
    assert.equal(docs.t1.members[0].email, 'giannis@school.gr');
    assert.equal(docs.t1.name, 'Rovers', 'the team itself survives');
});

test('the team document is REDACTED, never deleted', async () => {
    // A team is shared. Deleting it would erase three other learners'
    // membership along with the one who asked.
    const body = code(SCRIPT.slice(SCRIPT.indexOf('async function redactTeamMembership')));
    const fnBody = body.slice(0, body.indexOf('\n}'));
    assert.ok(!/\.delete\(/.test(fnBody), 'a shared document must not be deleted');
    assert.match(fnBody, /\.update\(update\)/);
});

test('a team where EVERYONE withdrew is left as an empty team', async () => {
    const { fn, docs } = lift(SCRIPT, { docs: { t1: team() } });
    await fn('S001');
    await fn('S002');
    assert.deepEqual([...docs.t1.members], []);
    assert.deepEqual([...docs.t1.roster], []);
    assert.equal(docs.t1.name, 'Rovers', 'still a teacher object, still referenced by id');
});

test('a team the learner was never in is not written at all', async () => {
    // A no-op write is still a write, and the purge pages the whole collection.
    const { fn, updates } = lift(SCRIPT, { docs: { t1: team(), t2: team({ members: [], roster: [] }) } });
    await fn('S999');
    assert.deepEqual(updates, []);
});

test('a roster entry alone is not addressable, and is not guessed at', async () => {
    // Someone rostered but never joined has no member entry, so nothing links
    // their pseudonym to their address. Removing a roster email on a guess
    // would delete a DIFFERENT student's placement.
    const rosteredOnly = team({ members: [{ id: 'S002', name: 'G', email: 'giannis@school.gr' }] });
    const { fn, docs } = lift(SCRIPT, { docs: { t1: rosteredOnly } });
    const counts = await fn('S001');
    assert.equal(counts.teamsRedacted, 0);
    assert.ok(docs.t1.roster.includes('maria@school.gr'),
        'unaddressable is left in place rather than guessed — recorded as residue');
});

test('--dry-run changes nothing but still counts', async () => {
    const { fn, updates, docs } = lift(SCRIPT, { docs: { t1: team() }, dryRun: true });
    const counts = await fn('S001');
    assert.equal(counts.teamsRedacted, 1, 'the operator must see what it would do');
    assert.deepEqual(updates, [], 'and nothing may be written');
    assert.equal(docs.t1.members.length, 2);
});

// ---------------------------------------------------------------------------
// The captaincy. captainId holds the first joiner's pseudonym, so it kept the
// erased learner's id after members and roster were cleared. It is handed on
// by the rule a teacher's removal follows (TeamManager.stripMemberFromTeamCloud).
// ---------------------------------------------------------------------------

test('a captain who withdrew hands the captaincy to the next member, and the seat reopens', async () => {
    const { fn, docs } = lift(SCRIPT, { docs: { t1: team({ captainId: 'S001', maxSize: 2, isFull: true, isConfigured: true }) } });
    const counts = await fn('S001');
    assert.equal(counts.captainsCleared, 1);
    assert.equal(docs.t1.captainId, 'S002');
    assert.equal(docs.t1.isFull, false, 'a full team that lost a member takes a new one again');
    assert.equal(docs.t1.maxSize, 2, 'the size the captain chose stays');
    assert.equal(docs.t1.isConfigured, true);
    assert.ok(!JSON.stringify(docs.t1).includes('S001'), 'no trace of the pseudonym is left');
});

test('a captain who was the last member leaves the team as new for its next student', async () => {
    const solo = team({ members: [team().members[0]], roster: ['maria@school.gr'],
        captainId: 'S001', maxSize: 3, isConfigured: true });
    const { fn, docs } = lift(SCRIPT, { docs: { t1: solo } });
    await fn('S001');
    assert.equal(docs.t1.captainId, null);
    assert.equal(docs.t1.isConfigured, false);
    assert.equal(docs.t1.maxSize, null);
    assert.deepEqual([...docs.t1.members], []);
});

test('a captaincy left behind without a member entry is still cleared', async () => {
    // The learner left the member list by another route; captainId alone
    // still names them.
    const { fn, docs, updates } = lift(SCRIPT, { docs: { t1: team({ captainId: 'S009' }) } });
    const counts = await fn('S009');
    assert.equal(counts.teamsRedacted, 1);
    assert.equal(counts.membersRemoved, 0);
    assert.equal(docs.t1.captainId, 'S001');
    assert.deepEqual(Object.keys(updates[0].u), ['captainId'], 'nothing else is written');
});

test('a teammate\'s captaincy, and a team the teacher formed, are left alone', async () => {
    const { fn, docs } = lift(SCRIPT, { docs: {
        t1: team({ captainId: 'S002' }),
        t2: team({ captainId: 'teacher', isFull: false }),
    } });
    const counts = await fn('S001');
    assert.equal(counts.captainsCleared, 0);
    assert.equal(docs.t1.captainId, 'S002');
    assert.equal(docs.t2.captainId, 'teacher');
});

test('a freed seat on a T### team retires the id; a legacy id is passed over', async () => {
    const { fn, retired } = lift(SCRIPT, { docs: { T004: team(), team_a: team(), T005: team({ members: [] }) } });
    const counts = await fn('S001');
    assert.deepEqual(retired, ['T004', 'team_a'], 'every team written, and only those');
    assert.equal(counts.teamIdsRetired, 1, 'team_a is not a T### and is not retired');
});

/** The real retireTeamId, against a registry of `docs` (id -> data). */
function liftRetire(docs, { dryRun = false } = {}) {
    const at = SCRIPT.indexOf('async function retireTeamId(teamId) {');
    assert.notEqual(at, -1, 'retireTeamId must exist');
    const body = SCRIPT.slice(at, SCRIPT.indexOf('\n}\n', at) + 2);
    const writes = [];
    const reads = [];
    const db = {
        collection: (name) => ({
            doc: (id) => ({
                get: async () => {
                    reads.push(`${name}/${id}`);
                    const d = docs[id];
                    return { exists: !!d, get: (f) => (d || {})[f] };
                },
                update: async (u) => { writes.push(['update', `${name}/${id}`, u]); },
                set: async (u) => { writes.push(['set', `${name}/${id}`, u]); },
            }),
        }),
    };
    // eslint-disable-next-line no-new-func
    const fn = new Function('db', 'dryRun', `${body}; return retireTeamId;`)(db, dryRun);
    return { fn, writes, reads };
}

test('retireTeamId marks the registry doc, or registers it first', async () => {
    const minted = { entityType: 'team', internalId: 'T004', pseudoId: 'T004', assignedAt: '2026-10-01T00:00:00.000Z' };
    let r = liftRetire({ team_T004: minted });
    assert.equal(await r.fn('T004'), 1);
    assert.equal(r.writes.length, 1);
    assert.equal(r.writes[0][0], 'update', 'the minted doc keeps its assignedAt');
    assert.equal(r.writes[0][1], 'pseudonymised_ids/team_T004');
    assert.equal(r.writes[0][2].retired, true);
    assert.match(r.writes[0][2].retiredAt, /^\d{4}-\d\d-\d\dT/);

    r = liftRetire({});
    assert.equal(await r.fn('T007'), 1);
    assert.equal(r.writes[0][0], 'set');
    assert.deepEqual(Object.keys(r.writes[0][2]).sort(),
        ['assignedAt', 'entityType', 'internalId', 'pseudoId', 'retired', 'retiredAt']);
    assert.equal(r.writes[0][2].pseudoId, 'T007');

    r = liftRetire({ team_T004: { ...minted, retired: true, retiredAt: 'x' } });
    assert.equal(await r.fn('T004'), 0, 'an id already retired is not written again');
    assert.deepEqual(r.writes, []);

    r = liftRetire({ team_T004: minted }, { dryRun: true });
    assert.equal(await r.fn('T004'), 1, 'a dry run reports it');
    assert.deepEqual(r.writes, [], 'and writes nothing');

    r = liftRetire({});
    assert.equal(await r.fn('team_a'), 0);
    assert.deepEqual(r.reads, [], 'not a T###: not even read');
});

// ---------------------------------------------------------------------------
// It is deliberately outside the mark/purge machinery.
// ---------------------------------------------------------------------------

test('`teams` is NOT in the cascade — marking it would hide the whole team', async () => {
    // The decisive constraint. `_erasurePending` is a DOCUMENT flag and every
    // reader filters on it, so tagging a shared team removes it from three
    // students who did not withdraw.
    const at = SCRIPT.indexOf('const CASCADE = [');
    const cascade = SCRIPT.slice(at, SCRIPT.indexOf('];', at));
    assert.ok(!/'teams'/.test(cascade), 'teams must not be marked');
    const uidAt = SCRIPT.indexOf('const UID_KEYED = [');
    assert.ok(!/teams/.test(SCRIPT.slice(uidAt, SCRIPT.indexOf(']', uidAt))),
        'teams is not uid-keyed either');
});

test('and it therefore needs no reader filtering — stated, not assumed', async () => {
    // Every earlier addition to the cascade had to filter readers when its
    // collection joined. The teams redaction does not, and the reason has to be written
    // down or the next author will "finish the job" and hide live teams.
    assert.match(SCRIPT, /NEVER MARKED, only redacted at purge/);
    // Anchored on a phrase that cannot wrap: the sentence it belongs to is
    // broken across two comment lines, so a longer match fails on the line
    // prefix rather than on the reasoning being absent.
    assert.match(SCRIPT, /rule does not apply here/);
    assert.match(SCRIPT, /nothing is ever tagged/);
});

test('the processor defines the redaction and calls it', async () => {
    assert.match(SCRIPT, /async function redactTeamMembership\(pseudonym\)/,
        'the script is missing the redaction');
    assert.match(code(SCRIPT), /await redactTeamMembership\(reqDoc\.get\('pseudonym'\)\)/,
        'the script defines the redaction but never calls it');
});

test('it runs at PURGE, after the grace window — not at MARK', async () => {
    // Redaction is irreversible: there is nothing to un-mark, so `--cancel`
    // cannot bring a member back. It must therefore happen only once the grace
    // window has actually elapsed. The purge path now carries FIVE redactors
    // (teams, paperProgress, roleRotationHistory, finalizedBy, tombstones) —
    // every one must sit immediately before purgeByRequestId, and none may
    // appear in the mark path.
    const REDACTORS = ['redactTeamMembership', 'redactPaperProgress',
        'redactRoleRotation', 'redactFinalizedBy', 'scrubDeletedStudentTombstone'];
    const body = code(SCRIPT);
    const purge = body.indexOf('await purgeByRequestId(');
    assert.ok(purge !== -1, 'the purge step must exist');
    for (const r of REDACTORS) {
        const at = body.indexOf(`await ${r}(`);
        assert.ok(at !== -1, `${r} must be called`);
        assert.ok(at < purge && purge - at < 1500,
            `${r} must sit in the purge path, before purgeByRequestId`);
    }
    const markAt = body.indexOf('async function markRequest');
    if (markAt !== -1) {
        const markBody = body.slice(markAt, body.indexOf('\n}', markAt));
        for (const r of REDACTORS) {
            assert.ok(!markBody.includes(r),
                `${r} must never run at MARK — cancel could not undo it`);
        }
    }
});
