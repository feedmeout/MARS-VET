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
const FN = read('functions/index.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * Lift `redactTeamMembership` out of the script and run it against a fake
 * Firestore. Brace-matched, not a byte window.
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

    // eslint-disable-next-line no-new-func
    const fn = new Function('db', 'dryRun', 'Array', 'Object',
        `${body}; return redactTeamMembership;`)(db, dryRun, Array, Object);
    return { fn, updates, docs };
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
// It is deliberately outside the mark/purge machinery.
// ---------------------------------------------------------------------------

test('`teams` is NOT in the cascade — marking it would hide the whole team', async () => {
    // The decisive constraint. `_erasurePending` is a DOCUMENT flag and every
    // reader filters on it, so tagging a shared team removes it from three
    // students who did not withdraw.
    for (const [label, src] of [['script', SCRIPT], ['function', FN]]) {
        const at = src.indexOf('const CASCADE = [');
        const cascade = src.slice(at, src.indexOf('];', at));
        assert.ok(!/'teams'/.test(cascade), `${label}: teams must not be marked`);
        const uidAt = src.indexOf('const UID_KEYED = [');
        assert.ok(!/teams/.test(src.slice(uidAt, src.indexOf(']', uidAt))),
            `${label}: teams is not uid-keyed either`);
    }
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

test('both copies of the cascade carry the same redaction', async () => {
    // The earlier shape: a collection handled in one copy and not the other means the
    // scheduled Cloud Function and the operator script disagree about what
    // erasure means.
    for (const [label, src] of [['script', SCRIPT], ['function', FN]]) {
        assert.match(src, /async function redactTeamMembership\(pseudonym\)/,
            `${label} is missing the redaction`);
        assert.match(code(src), /await redactTeamMembership\(reqDoc\.get\('pseudonym'\)\)/,
            `${label} defines the redaction but never calls it`);
    }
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
    for (const [label, src] of [['script', SCRIPT], ['function', FN]]) {
        const body = code(src);
        const purge = body.indexOf('await purgeByRequestId(');
        assert.ok(purge !== -1, `${label}: the purge step must exist`);
        for (const r of REDACTORS) {
            const at = body.indexOf(`await ${r}(`);
            assert.ok(at !== -1, `${label}: ${r} must be called`);
            assert.ok(at < purge && purge - at < 1500,
                `${label}: ${r} must sit in the purge path, before purgeByRequestId`);
        }
        const markAt = body.indexOf('async function markRequest');
        if (markAt !== -1) {
            const markBody = body.slice(markAt, body.indexOf('\n}', markAt));
            for (const r of REDACTORS) {
                assert.ok(!markBody.includes(r),
                    `${label}: ${r} must never run at MARK — cancel could not undo it`);
            }
        }
    }
});
