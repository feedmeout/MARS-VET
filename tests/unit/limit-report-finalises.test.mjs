/**
 * The database reaches its daily limit in the half minute after a report is
 * sent. Every phone's transaction that makes the report final was refused
 * (resource-exhausted) and none tried again: with the database back, the
 * report stayed pending, its record was missing and the teammates kept a
 * grey "Submitted" button until someone opened the page anew. The phones now
 * try again every two minutes; each try also reads, so not more often.
 *
 * Fails against the unmodified tree: 1 of 2.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadUmd } from './source.mjs';

const id = 'T001__story__loc0';

function phone(code) {
    const timers = [];
    const report = { status: 'pending', version: 1 };
    let refused = true;
    const { SessionLock: lock } = loadUmd('ar-app/js/session-lock.js', {
        navigator: { onLine: true }, document: { addEventListener() {} }, console: { warn() {}, error() {} },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 123 } } },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
        addEventListener() {}, removeEventListener() {},
    });
    lock._pendingListenerCtx = { teamId: 'T001', studentId: 'S1' };
    lock.db = {
        collection: () => ({ doc: key => key }),
        async runTransaction(work) {
            if (refused) throw Object.assign(new Error(code), { code });
            return work({ get: async () => ({ exists: true, data: () => report }), update: (_, fields) => Object.assign(report, fields) });
        },
    };
    return { lock, report, timers, answer() { refused = false; } };
}

test('a report sent as the limit is reached becomes final once the database answers', async () => {
    const p = phone('resource-exhausted');
    await p.lock.commitSubmission(id, 1);
    assert.deepEqual(p.timers.map(t => t.ms), [120000]);
    p.answer();
    p.timers.shift().fn();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(p.report.status, 'final');
    assert.equal(p.timers.length, 0);
});

test('a lost connection keeps its ten seconds, and a refusal is not repeated', async () => {
    const lost = phone('unavailable');
    await lost.lock.commitSubmission(id, 1);
    assert.deepEqual(lost.timers.map(t => t.ms), [10000]);
    const refused = phone('permission-denied');
    await refused.lock.commitSubmission(id, 1);
    assert.equal(refused.timers.length, 0);
});
