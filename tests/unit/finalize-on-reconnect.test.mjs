/**
 * Wi-Fi drops after the report reaches the team. If every phone is offline
 * when Undo expires, the transaction fails and the unchanged document has
 * no new snapshot to start another timer. Recovery stays with that version.
 *
 * Fails against the unmodified tree: 1 of 4.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadUmd } from './source.mjs';

const id = 'T001__story__loc0';

function phone(code = 'unavailable') {
    const jobs = new Map(), online = new Set();
    const doc = { status: 'pending', version: 1 };
    const navigator = { onLine: false };
    let attempts = 0;
    const { SessionLock: lock } = loadUmd('ar-app/js/session-lock.js', {
        navigator, document: { addEventListener() {} }, console: { warn() {}, error() {} },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 123 } } },
        setTimeout(fn) { jobs.set(fn, fn); return fn; }, clearTimeout(fn) { jobs.delete(fn); },
        addEventListener(type, fn) { if (type === 'online') online.add(fn); },
        removeEventListener(type, fn) { if (type === 'online') online.delete(fn); }
    });
    lock._pendingListenerCtx = { teamId: 'T001', studentId: 'S1' };
    lock.db = {
        collection: () => ({ doc: key => key }),
        async runTransaction(work) {
            attempts++;
            if (!navigator.onLine) throw Object.assign(new Error('offline'), { code });
            return work({
                get: async () => ({ exists: true, data: () => doc }),
                update: (ref, fields) => { assert.equal(ref, id); Object.assign(doc, fields); }
            });
        }
    };
    return {
        doc, lock, attempts: () => attempts, pending: () => online.size + jobs.size,
        async reconnect() {
            navigator.onLine = true;
            for (const fn of [...online]) { online.delete(fn); await fn(); }
            for (const fn of [...jobs.keys()]) { jobs.delete(fn); await fn(); }
            await new Promise(resolve => setImmediate(resolve));
        }
    };
}

test('a failed transaction finishes after reconnect without a reload', async () => {
    const p = phone();
    await p.lock.commitSubmission(id, 1);
    await p.reconnect();
    assert.equal(p.doc.status, 'final');
    assert.equal(p.doc.finalizedBy, 'S1');
    assert.equal(p.pending(), 0);
});

test('the retry cannot commit a replacement', async () => {
    const p = phone();
    await p.lock.commitSubmission(id, 1);
    p.doc.version++;
    await p.reconnect();
    assert.equal(p.doc.status, 'pending');
    assert.equal(p.pending(), 0);
});

test('leaving the team cancels the retry', async () => {
    const p = phone();
    await p.lock.commitSubmission(id, 1);
    p.lock.teardownPendingListener();
    await p.reconnect();
    assert.equal(p.attempts(), 1);
});

test('a refused write does not create a retry loop', async () => {
    const p = phone('permission-denied');
    await p.lock.commitSubmission(id, 1);
    assert.equal(p.pending(), 0);
});
