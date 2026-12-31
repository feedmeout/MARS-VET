/**
 * A finished erasure keeps no pseudonym and account id together.
 *
 * The pair re-identifies a pseudonym, which is the link an erasure ends. The
 * purge drops it from the request when it marks the request done, and
 * unlinkFinishedErasures drops it from erasureAudit once the backups have had
 * time to re-apply the erasure by it (ERASURE_KEEP_PAIR_DAYS, longer than the
 * month between backups). Both records keep what shows the erasure was done:
 * the request id, the dates, the counts, the status and whether an account was
 * named. The purge step also tells the workflow how many erasures it completed,
 * so the run summary can ask for the backups to be brought into line.
 *
 * The functions are lifted from scripts/process-deletion-requests.mjs and run
 * against a fake Firestore.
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
const SCRIPT = readFileSync(resolve(repo, 'scripts/process-deletion-requests.mjs'), 'utf8');

const DEL = Symbol('delete');
const TS = Symbol('serverTimestamp');
const FieldValue = { delete: () => DEL, serverTimestamp: () => TS };
const quiet = { log() {}, error() {}, warn() {} };
const DAY = 24 * 60 * 60 * 1000;
const at = (daysAgo) => ({ toMillis: () => Date.now() - daysAgo * DAY });

function bodyOf(signature) {
    const start = SCRIPT.indexOf(signature);
    assert.notEqual(start, -1, `${signature} must still exist`);
    const end = SCRIPT.indexOf('\n}\n', start);
    assert.notEqual(end, -1);
    return SCRIPT.slice(SCRIPT.indexOf('{', start) + 1, end);
}

const KEEP_DAYS = Number(/ERASURE_KEEP_PAIR_DAYS \|\| (\d+)/.exec(SCRIPT)?.[1]);

// ---- unlinkFinishedErasures -------------------------------------------------

function unlinkHarness(audits, requests, { dryRun = false } = {}) {
    const writes = [];
    const reads = [];
    const ids = Object.keys(audits).sort();
    const doc = (coll, id, data) => ({
        id,
        data: () => data,
        get: (k) => data[k],
        ref: { update: async (u) => { writes.push({ path: `${coll}/${id}`, data: u }); } },
    });
    const db = {
        collection(name) {
            if (name === 'erasureAudit') {
                const query = (cursor, limit) => ({
                    orderBy: () => query(cursor, limit),
                    limit: (n) => query(cursor, n),
                    startAfter: (d) => query(d.id, limit),
                    get: async () => {
                        const from = cursor ? ids.indexOf(cursor) + 1 : 0;
                        const docs = ids.slice(from, from + limit).map((id) => doc('erasureAudit', id, audits[id]));
                        return { empty: !docs.length, size: docs.length, docs };
                    },
                });
                return query(null, Infinity);
            }
            assert.equal(name, 'deletionRequests');
            return {
                doc: (id) => ({
                    get: async () => {
                        reads.push(id);
                        const data = requests[id];
                        return { exists: !!data, get: (k) => (data || {})[k] };
                    },
                    update: async (u) => { writes.push({ path: `deletionRequests/${id}`, data: u }); },
                }),
            };
        },
    };
    const fn = new Function('db', 'FieldValue', 'KEEP_PAIR_DAYS', 'DAY_MS', 'dryRun', 'console',
        `return (async () => {${bodyOf('async function unlinkFinishedErasures() {')}})();`);
    return { run: () => fn(db, FieldValue, KEEP_DAYS, DAY, dryRun, quiet), writes, reads };
}

function seed() {
    const audits = {
        old: { requestId: 'old', pseudonym: 'S001', authUid: 'uid-1', phase: 'purged', purgedAt: at(KEEP_DAYS + 5),
            counts: { events: 4 }, purgeCounts: { events: 4 }, graceDays: 7 },
        anon: { requestId: 'anon', pseudonym: 'S004', authUid: null, phase: 'purged', purgedAt: at(KEEP_DAYS + 1) },
        recent: { requestId: 'recent', pseudonym: 'S002', authUid: 'uid-2', phase: 'purged', purgedAt: at(KEEP_DAYS - 5) },
        graced: { requestId: 'graced', pseudonym: 'S003', authUid: 'uid-3', phase: 'marked', markedAt: at(90) },
        undated: { requestId: 'undated', pseudonym: 'S005', authUid: 'uid-5', phase: 'purged' },
        unlinked: { requestId: 'unlinked', phase: 'purged', purgedAt: at(200), namedAccount: true },
    };
    const requests = {
        // Finished before the purge dropped the pair from the request itself.
        old: { pseudonym: 'S001', authUid: 'uid-1', status: 'done' },
        anon: { status: 'done', namedAccount: false },
    };
    return { audits, requests };
}

test('the window the pair is kept is longer than the month between backups', () => {
    assert.ok(KEEP_DAYS > 31, `ERASURE_KEEP_PAIR_DAYS defaults to ${KEEP_DAYS} days`);
});

test('a finished erasure loses the pair once the window has passed, on the request first', async () => {
    const { audits, requests } = seed();
    const h = unlinkHarness(audits, requests);
    assert.equal(await h.run(), 2);
    assert.deepEqual(h.writes, [
        { path: 'erasureAudit/anon', data: { pseudonym: DEL, authUid: DEL, namedAccount: false, pairRemovedAt: TS } },
        { path: 'deletionRequests/old', data: { pseudonym: DEL, authUid: DEL, namedAccount: true } },
        { path: 'erasureAudit/old', data: { pseudonym: DEL, authUid: DEL, namedAccount: true, pairRemovedAt: TS } },
    ], 'only the pair goes: the request id, dates, counts and status stay');
});

test('unlink also drops a document path left in an earlier failure message', async () => {
    const { audits, requests } = seed();
    requests.old = { status: 'done', namedAccount: true, lastError: 'students/uid-1', errorMessage: 'users/uid-1' };
    const h = unlinkHarness(audits, requests);
    await h.run();
    const change = h.writes.find((w) => w.path === 'deletionRequests/old');
    assert.equal(change.data.lastError, DEL);
    assert.equal(change.data.errorMessage, DEL);
    assert.equal(change.data.namedAccount, true);
});

test('an erasure inside its window, still cancellable, undated or already unlinked is left alone', async () => {
    const { audits, requests } = seed();
    const h = unlinkHarness(audits, requests);
    await h.run();
    const touched = h.writes.map((w) => w.path.split('/')[1]);
    for (const id of ['recent', 'graced', 'undated', 'unlinked']) assert.ok(!touched.includes(id), id);
    assert.deepEqual(h.reads.sort(), ['anon', 'old'], 'no other request is read');
});

test('a dry run reports and writes nothing', async () => {
    const { audits, requests } = seed();
    const h = unlinkHarness(audits, requests, { dryRun: true });
    assert.equal(await h.run(), 2);
    assert.deepEqual(h.writes, []);
});

test('every page of erasureAudit is read', async () => {
    const audits = {};
    for (let i = 0; i < 205; i++) audits[`r${String(i).padStart(3, '0')}`] = { phase: 'marked', pseudonym: 'S1', authUid: 'u' };
    audits.r999 = { requestId: 'r999', pseudonym: 'S009', authUid: 'uid-9', phase: 'purged', purgedAt: at(KEEP_DAYS + 2) };
    const h = unlinkHarness(audits, {});
    assert.equal(await h.run(), 1);
    assert.deepEqual(h.writes.map((w) => w.path), ['erasureAudit/r999']);
});

// ---- purgeExpired -------------------------------------------------------------

function purgeHarness({ authUid = 'uid-7', dryRun = false, failSecond = false } = {}) {
    const writes = [];
    const reports = [];
    const data = { pseudonym: 'S007', authUid, status: 'marked' };
    const reqDoc = {
        id: 'req7',
        get: (k) => data[k],
        ref: { update: async (u) => { writes.push({ path: 'deletionRequests/req7', data: u }); } },
    };
    const docs = [reqDoc];
    if (failSecond) docs.push({ ...reqDoc, id: 'req8', get: (k) => k === 'authUid' ? 'uid-8' : data[k] });
    const query = { where: () => query, limit: () => query, get: async () => ({ empty: false, size: docs.length, docs }) };
    const db = {
        collection: (name) => (name === 'deletionRequests' ? query : {
            doc: (id) => ({ set: async (u, opts) => { writes.push({ path: `${name}/${id}`, data: u, opts }); } }),
        }),
    };
    const none = async () => ({});
    const params = ['db', 'FieldValue', 'dryRun', 'console', 'auth', 'redactTeamMembership', 'redactPaperProgress',
        'redactRoleRotation', 'redactFinalizedBy', 'redactTeamShares', 'scrubDeletedStudentTombstone',
        'purgeByRequestId', 'deleteAuthAccount', 'markRequest', 'redactReportField', 'unmarkRequest', 'reportPurged', 'redactReportEvents', 'purgeLateRows', 'PAPER_CODE'];
    const fn = new Function(...params, `return (async () => {${bodyOf('async function purgeExpired() {')}})();`);
    const run = () => fn(db, FieldValue, dryRun, quiet, {}, none, none, none, none, none, none,
        async () => ({ events: 2 }), async ({ authUid: uid }) => {
            if (uid === 'uid-8') throw new Error('account service unavailable');
            return uid ? 'deleted' : 'no-account';
        }, async () => true, async () => 0, none, (n) => reports.push(n), async () => 0, none, /^P_[0-9a-f]{8}$/);
    return { run, writes, reports };
}

test('a later account deletion failure still reports the completed erasure for backup cleanup', async () => {
    const h = purgeHarness({ failSecond: true });
    await assert.rejects(h.run(), /account service unavailable/);
    assert.deepEqual(h.writes.filter((w) => w.data.status === 'done').map((w) => w.path), ['deletionRequests/req7']);
    assert.deepEqual(h.reports, [1]);
});

test('the purge drops the pair from the request it marks done, and keeps it in erasureAudit', async () => {
    const h = purgeHarness();
    assert.equal(await h.run(), 1, 'it returns the number of erasures it completed');
    assert.deepEqual(h.reports, [1]);
    const audit = h.writes.find((w) => w.path === 'erasureAudit/req7');
    assert.equal(audit.data.phase, 'purged');
    assert.ok(!Object.values(audit.data).includes(DEL), 'the backups still need the pair a while');
    const req = h.writes.find((w) => w.path === 'deletionRequests/req7');
    assert.equal(req.data.status, 'done');
    assert.equal(req.data.pseudonym, DEL);
    assert.equal(req.data.authUid, DEL);
    assert.equal(req.data.namedAccount, true);
    assert.ok(h.writes.indexOf(audit) < h.writes.indexOf(req), 'the audit record is written first');
});

test('a request that named no account records that, and a dry run completes nothing', async () => {
    const anon = purgeHarness({ authUid: null });
    await anon.run();
    assert.equal(anon.writes.find((w) => w.path === 'deletionRequests/req7').data.namedAccount, false);
    const dry = purgeHarness({ dryRun: true });
    assert.equal(await dry.run(), 0);
    assert.deepEqual(dry.writes, []);
    assert.deepEqual(dry.reports, [0]);
});

// ---- the purge mode ---------------------------------------------------------

test('the purge mode reports what it completed, then unlinks', () => {
    const main = bodyOf('async function main() {');
    assert.match(main, /else if \(doPurge\) \{\s*await purgeExpired\(\);\s*await unlinkFinishedErasures\(\);\s*\}/);
    const reportPurged = new Function('process', 'appendFileSync', 'n', bodyOf('function reportPurged(n) {'));
    const lines = [];
    const append = (file, text) => lines.push([file, text]);
    reportPurged({ env: { GITHUB_OUTPUT: '/tmp/out' } }, append, 2);
    reportPurged({ env: {} }, append, 3);
    assert.deepEqual(lines, [['/tmp/out', 'purged=2\n']], 'only inside a workflow run');
});
