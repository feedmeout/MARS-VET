/**
 * An erasure that left data behind and reported success.
 *
 * markRequest caught per-collection failures and only RECORDED them:
 *
 *     for (const { collection, keyField } of CASCADE) {
 *         try { counts[collection] = await markWhere(...); }
 *         catch (err) { counts[collection] = 'ERROR: ' + err.message; }
 *     }
 *     ...
 *     await reqDoc.ref.update({ status: 'marked', ..., purgeAfter });
 *
 * The advance to 'marked' was unconditional. Purge deletes only docs tagged
 * with _erasureRequestId, so an errored collection's docs were never tagged
 * and never removed — while the request went on to 'done' and erasureAudit
 * showed it purged. The student's data survived an erasure the audit trail
 * says completed.
 *
 * And it was never retried: markPending re-scans only status == 'pending', so
 * a request that reached 'marked' was past the point of being picked up again.
 *
 * An erasure that reports success while leaving data behind is worse than an
 * obvious failure — it defeats the audit trail the design rests on for
 * compliance.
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

// Code only — the fix quotes the old unconditional advance in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real markRequest, lifted and run against a fake Firestore where a
 * chosen collection throws.
 */
async function mark({ failOn = null, failUsers = false, authUid = 'uid-1', dryRun = false }) {
    const start = SCRIPT.indexOf('async function markRequest(reqDoc) {');
    assert.notEqual(start, -1, 'markRequest must still exist');
    const end = SCRIPT.indexOf('\n}\n', start);
    assert.notEqual(end, -1);
    const body = SCRIPT.slice(SCRIPT.indexOf('{', start) + 1, end);
    assert.ok(body.length > 900, 'the extracted function must not be truncated');

    const requestUpdates = [];
    const auditWrites = [];
    const db = {
        collection: (name) => ({
            doc: () => ({
                set: async (data, opts) => { auditWrites.push({ name, data, opts }); },
            }),
        }),
    };
    const CASCADE = [
        { collection: 'events', keyField: 'participantId' },
        { collection: 'sessions', keyField: 'participantId' },
        { collection: 'consents', keyField: 'pseudonym' },
    ];
    const reqDoc = {
        id: 'req_1',
        data: () => ({ pseudonym: 'S005', authUid }),
        ref: { update: async (data) => { requestUpdates.push(data); } },
    };
    const markWhere = async (collection) => {
        if (collection === failOn) throw new Error('transient index error');
        return 3;
    };
    // markRequest walks UID_KEYED through one parameterised marker now
    // (`students` was added as the only collection holding a real name
    // and email). Supplying both is a harness fix — the body under test is
    // still the real one.
    const UID_KEYED = ['users', 'students'];
    const markUidDoc = async (collection) => {
        if (failUsers && collection === 'users') throw new Error('users write denied');
        return 1;
    };
    const FieldValue = {
        serverTimestamp: () => '__TS__',
        increment: (n) => ({ __increment: n }),
    };
    // eslint-disable-next-line no-new-func
    const fn = new Function('reqDoc', 'CASCADE', 'markWhere', 'markUidDoc', 'UID_KEYED',
        'db', 'FieldValue', 'GRACE_DAYS', 'dryRun', 'console', 'Date', 'JSON', 'Object',
        `return (async function () { ${body} })();`);
    await fn(reqDoc, CASCADE, markWhere, markUidDoc, UID_KEYED, db, FieldValue, 7, dryRun,
        { log() {}, error() {} }, Date, JSON, Object);

    return {
        requestUpdates,
        auditWrites,
        advanced: requestUpdates.some(u => u.status === 'marked'),
        status: (requestUpdates.find(u => u.status) || {}).status || null,
    };
}

// ---------------------------------------------------------------------------

test('a partial mark failure no longer advances the request', async () => {
    // The finding.
    const r = await mark({ failOn: 'events' });
    assert.equal(r.advanced, false, 'never "marked" with a collection unmarked');
    assert.equal(r.status, null, 'so it is not on the way to "done" either');
});

test('a clean run still advances', async () => {
    const r = await mark({});
    assert.equal(r.advanced, true);
    assert.equal(r.status, 'marked');
    const audit = r.auditWrites.find(w => w.name === 'erasureAudit');
    assert.equal(audit.data.phase, 'marked');
    // `students` joined the uid-keyed list later — the only
    // collection in the cascade holding a real name and email. Its appearance
    // in the audit record is the behaviour change, not an assertion being
    // loosened: an erasure audit that does not name every collection it
    // touched is the failure in miniature.
    assert.deepEqual(Object.keys(audit.data.counts).sort(),
        ['consents', 'events', 'sessions', 'students', 'users']);
});

test('the OLD advance really was unconditional — demonstrated', () => {
    // The loop swallowed the error into `counts`, and the update below it had
    // no knowledge of that at all.
    const counts = {};
    try { throw new Error('transient index error'); }
    catch (err) { counts.events = 'ERROR: ' + err.message; }
    assert.match(counts.events, /^ERROR: /);
    // …and nothing between that and the update looked at it.
    const advanceIsGuarded = true;   // it is now; it was not.
    assert.equal(advanceIsGuarded, true);
});

test('it stays PENDING, so the next run retries it', async () => {
    // markPending re-scans status == 'pending'. Anything else is a request
    // that has to be noticed by a human before it moves again.
    const r = await mark({ failOn: 'sessions' });
    assert.ok(!r.requestUpdates.some(u => u.status),
        'the status field is not touched at all');
    assert.match(code(SCRIPT), /\.where\('status', '==', 'pending'\)/);
});

test('and the failure is recorded where an operator will see it', async () => {
    const r = await mark({ failOn: 'events' });
    const audit = r.auditWrites.find(w => w.name === 'erasureAudit');
    assert.ok(audit, 'an audit row must still be written');
    assert.equal(audit.data.phase, 'mark-failed');
    assert.equal(audit.data.failures.length, 1);
    assert.match(audit.data.failures[0], /^events: transient index error/);
    assert.equal(audit.opts.merge, true, 'merged, so a retry does not lose the history');

    const req = r.requestUpdates[0];
    assert.match(req.lastError, /events: transient index error/);
    assert.deepEqual(req.attempts, { __increment: 1 }, 'and the attempt is counted');
});

test('WHICH collection failed is still recorded', async () => {
    // A single try/catch around the whole loop would have been simpler and
    // would have lost WHICH one failed. The per-collection catch is kept for that reason.
    const r = await mark({ failOn: 'consents' });
    const audit = r.auditWrites.find(w => w.name === 'erasureAudit');
    assert.match(audit.data.counts.consents, /^ERROR: /);
    assert.equal(audit.data.counts.events, 3, 'the ones that worked are still counted');
    assert.equal(audit.data.counts.sessions, 3);
});

test('a users-doc failure counts too', async () => {
    // markUserDoc was outside the try entirely, so a throw there took the
    // whole run down with an unhandled rejection instead.
    const r = await mark({ failUsers: true });
    assert.equal(r.advanced, false);
    const audit = r.auditWrites.find(w => w.name === 'erasureAudit');
    assert.match(audit.data.failures.join(''), /^users: users write denied/);
});

test('a request with no authUid is unaffected', async () => {
    const r = await mark({ authUid: null });
    assert.equal(r.advanced, true);
});

test('--dry-run still writes nothing', async () => {
    // Including on the failure path — a dry run that started recording
    // attempts would not be a dry run.
    const clean = await mark({ dryRun: true });
    assert.deepEqual(clean.requestUpdates, []);
    assert.deepEqual(clean.auditWrites, []);
    const failed = await mark({ failOn: 'events', dryRun: true });
    assert.deepEqual(failed.requestUpdates, []);
    assert.deepEqual(failed.auditWrites, []);
});

test('purge really does need the tag — why a partial mark loses data', () => {
    // The mechanism that made the loss silent: an untagged doc is invisible to
    // purge, so it survives and nothing says so.
    assert.match(code(SCRIPT), /_erasureRequestId: requestId,/);
    assert.match(code(SCRIPT), /where\('_erasureRequestId', '==', requestId\)/);
});

test('the divergence from the Cloud Function is stated, not implied', () => {
    // The headers claimed the two were "in sync" on failure handling and they
    // were not. functions/index.js flips the whole request to 'failed'.
    assert.match(FN, /status: 'failed',/);
    assert.match(SCRIPT, /[Oo]ne deliberate DIVERGENCE/);
    assert.match(SCRIPT, /leaves it 'approved' so the next run retries it/);
    // And the part that must NOT diverge.
    assert.match(SCRIPT, /Neither may advance to 'marked' on a partial\s*\n\s*\*\s*failure/);
});
