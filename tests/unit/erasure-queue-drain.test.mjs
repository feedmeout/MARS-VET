/**
 * The erasure queue is not a black hole.
 *
 * `marsvet-erasure-queue` holds withdrawal requests that have NOT reached the
 * server. It is the only copy, so:
 *   1. drainQueue() has a caller: app.js calls it on Firebase init, and anything
 *      queued is sent.
 *   2. revokeConsent's own sweep deletes every key matching ^marsvet, which
 *      includes the queue; the queue is kept across it, so the wipe a withdrawal
 *      triggers does not destroy the record of that withdrawal.
 *   3. fileRequest is awaited, not fire-and-forget, so it resolves (or falls back
 *      to the queue) before the sweep runs; a student who closes the tab first
 *      does not lose the request.
 * Auth: `deletionRequests` create requires request.auth != null, and
 * FirebaseService.ensureAuth() returns null once guest mode is set, which
 * revokeConsent does BEFORE filing. So the module signs in itself.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const QUEUE_KEY = 'marsvet-erasure-queue';

/**
 * The contents of revokeConsent's `preserve` set, as source text — the set
 * spans two lines and grows, so match the construction and read what is in it
 * instead of pinning the whole literal.
 */
function preserveSet() {
    const src = appSource();
    const at = src.indexOf('const preserve = new Set([');
    assert.notEqual(at, -1, "revokeConsent's preserve set is gone — re-point this test");
    const close = src.indexOf('])', at);
    assert.notEqual(close, -1, 'unterminated preserve set');
    return src.slice(at, close);
}

// Load data-erasure.js for real. `addFails` makes every Firestore write throw,
// which is what a rules denial looks like from the client.
function loadErasure({ storage = {}, addFails = false, hasFirestore = true, currentUser = null, beforeAdd } = {}) {
    const store = new Map(Object.entries(storage));
    const writes = [];
    const signIns = [];
    const timers = [];
    const listeners = {};

    let user = currentUser;
    const auth = () => ({
        get currentUser() { return user; },
        signInAnonymously: async () => {
            signIns.push(true);
            user = { uid: 'anon-signed-in' };
            return { user };
        },
    });
    const firestore = () => ({
        collection: (name) => ({
            add: async (payload) => {
                if (beforeAdd) await beforeAdd(payload);
                if (addFails) throw new Error('PERMISSION_DENIED');
                writes.push({ collection: name, payload });
                return { id: 'req-' + writes.length };
            },
        }),
    });
    firestore.FieldValue = { serverTimestamp: () => 'ts' };

    const firebase = { auth, apps: [{}] };
    if (hasFirestore) firebase.firestore = firestore;

    const ctx = {
        window: {
            firebase,
            addEventListener: (evt, fn) => { (listeners[evt] = listeners[evt] || []).push(fn); },
        },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        console: { log() {}, warn() {}, error() {} },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        JSON, Date, Array, Promise, Error, Object, String,
    };
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/data-erasure.js'), ctx);

    return {
        api: ctx.window.DataErasure,
        writes, signIns, store,
        queue: () => JSON.parse(store.get(QUEUE_KEY) || '[]'),
        fireOnline: () => (listeners.online || []).forEach((fn) => fn()),
        delayedDrains: timers.filter((t) => t.ms >= 1000),
    };
}

test('a denied write falls back to the queue', async () => {
    const e = loadErasure({ addFails: true });
    const res = await e.api.fileRequest({ pseudonym: 'S001', authUid: 'uid-1' });
    assert.equal(res.queued, true);
    assert.equal(e.queue().length, 1, 'the request must be kept locally');
    assert.equal(e.queue()[0].pseudonym, 'S001');
});

test('with no Firestore at all the request is queued', async () => {
    const e = loadErasure({ hasFirestore: false });
    const res = await e.api.fileRequest({ pseudonym: 'S001' });
    assert.equal(res.queued, true);
    assert.equal(e.queue().length, 1);
});

test('drainQueue files what was queued and empties it', async () => {
    // The whole finding: before the guard existed nothing ever called drainQueue, so a
    // queued withdrawal was never sent.
    const e = loadErasure({ storage: {
        [QUEUE_KEY]: JSON.stringify([{ pseudonym: 'S001', authUid: 'uid-1', queuedAt: '2026-01-01T00:00:00Z' }]),
    } });
    await e.api.drainQueue();
    assert.equal(e.writes.length, 1, 'the queued request must be filed');
    assert.equal(e.writes[0].collection, 'deletionRequests');
    assert.equal(e.writes[0].payload.pseudonym, 'S001');
    assert.equal(e.writes[0].payload.source, 'client-drain-queue');
    assert.equal(e.queue().length, 0, 'the queue must be emptied');
});

test('a late acknowledgement keeps a withdrawal queued while the first one was sending', async () => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    const e = loadErasure({
        currentUser: { uid: 'uid-2' },
        storage: { [QUEUE_KEY]: JSON.stringify([{ pseudonym: 'S001', queuedAt: 'earlier' }]) },
        beforeAdd(row) {
            if (row.source === 'client-revoke-consent') throw new Error('offline');
            return pending;
        },
    });
    const sending = e.api.drainQueue();
    const saved = await e.api.fileRequest({ pseudonym: 'S002', authUid: 'uid-2' });
    assert.equal(saved.queued, true);
    const later = e.queue()[1];
    assert.equal(later.pseudonym, 'S002');
    release();
    await sending;
    assert.deepEqual(e.queue(), [later]);
    await e.api.drainQueue();
    assert.deepEqual(e.writes.map(w => w.payload.pseudonym), ['S001', 'S002']);
    assert.equal(e.queue().length, 0);
});

test('a still-failing drain keeps the item for the next attempt', async () => {
    const e = loadErasure({
        addFails: true,
        storage: { [QUEUE_KEY]: JSON.stringify([{ pseudonym: 'S001', queuedAt: 'x' }]) },
    });
    await e.api.drainQueue();
    assert.equal(e.writes.length, 0);
    assert.equal(e.queue().length, 1, 'a failed drain must not drop the request');
});

test('the drain signs in when there is no current user', async () => {
    // The auth trap: rules require request.auth != null, and
    // FirebaseService.ensureAuth() returns null once guest mode is set — which
    // revokeConsent sets BEFORE filing. The module must sign in itself.
    const e = loadErasure({ storage: {
        [QUEUE_KEY]: JSON.stringify([{ pseudonym: 'S001', queuedAt: 'x' }]),
    } });
    await e.api.drainQueue();
    assert.equal(e.signIns.length, 1, 'must sign in anonymously to satisfy the rules');
    assert.equal(e.writes.length, 1);
});

test('an existing session is reused rather than replaced', async () => {
    const e = loadErasure({
        currentUser: { uid: 'real-student' },
        storage: { [QUEUE_KEY]: JSON.stringify([{ pseudonym: 'S001', queuedAt: 'x' }]) },
    });
    await e.api.drainQueue();
    assert.equal(e.signIns.length, 0, 'must not downgrade an existing session');
    assert.equal(e.writes.length, 1);
});

test('the drain is armed on load — no caller required', async () => {
    // The comment claimed app.js called drainQueue on Firebase init. It never
    // did. The module now arms itself the way error-reporting.js does.
    const e = loadErasure({ storage: {
        [QUEUE_KEY]: JSON.stringify([{ pseudonym: 'S001', queuedAt: 'x' }]),
    } });
    assert.ok(e.delayedDrains.length >= 1, 'a delayed drain must be scheduled on load');
    e.delayedDrains[0].fn();
    await new Promise((res) => setImmediate(res));
    assert.equal(e.writes.length, 1, 'the delayed drain must file the queued request');
});

test('the drain also retries when the network returns', async () => {
    const e = loadErasure({ storage: {
        [QUEUE_KEY]: JSON.stringify([{ pseudonym: 'S001', queuedAt: 'x' }]),
    } });
    e.fireOnline();
    await new Promise((res) => setImmediate(res));
    assert.equal(e.writes.length, 1, 'coming back online must drain the queue');
});

test('revokeConsent preserves the queue through its own sweep', () => {
    // Structural: app.js is ~8k lines with far too many globals to load here,
    // so assert on the source. The sweep deletes every key matching ^marsvet,
    // which includes the queue — the wipe a withdrawal triggers used to
    // destroy the record of that withdrawal.
    //
    // Anchored on the PROPERTY, not on the exact set literal. The
    // literal grew (two more keys, below) and the case failed while the
    // thing it protects was still true, which is the wrong way round: a test
    // should fail when the queue stops being preserved, not when a sibling
    // key joins it.
    const set = preserveSet();
    assert.ok(set.includes("'marsvet-erasure-queue'"),
        "revokeConsent's sweep must preserve marsvet-erasure-queue");
    assert.ok(set.includes('this.STORAGE_KEY') && set.includes('this.GUEST_MODE_KEY'),
        'the consent record and the guest flag are what put the device in guest mode');
});

test('revokeConsent awaits the filing before wiping', () => {
    const src = appSource();
    assert.match(src, /async revokeConsent\(clearData = false\)/,
        'revokeConsent must be async to await the filing');
    // The fix turned the single call into a loop over every id the device wrote
    // research data under. The property the case exists to protect is
    // unchanged and still checked below: awaited, and before the sweep.
    assert.match(src, /results\.push\(await window\.DataErasure\.fileRequest\(\{\s*\n?\s*pseudonym: id, authUid,\s*\n?\s*\}\)\);/,
        'the filing must be awaited, not fire-and-forget');
    assert.match(src, /for \(const id of \(ids\.length \? ids : \[null\]\)\) \{/,
        'and every id must be filed, not just the current participantId');
    assert.match(src, /await ConsentManager\.revokeConsent\(deleteData\)/,
        'the caller must await revokeConsent');
    // Ordering: the filing has to happen before the sweep that deletes the queue.
    const fileAt = src.indexOf('await window.DataErasure.fileRequest');
    const sweepAt = src.indexOf('const preserve = new Set([this.STORAGE_KEY');
    assert.ok(fileAt !== -1 && sweepAt !== -1 && fileAt < sweepAt,
        'the request must be filed before the local sweep runs');
});

test('both sweeps preserve the queue key', () => {
    // firebase-config.js (device handover) and app.js (consent
    // withdrawal) are deliberately SEPARATE sweeps with opposite policies on
    // the consent record. They must still agree about the queue key.
    assert.ok(read('ar-app/firebase-config.js').includes("'marsvet-erasure-queue': 1"),
        'the device-handover sweep must preserve the queue');
    assert.ok(appSource().includes("'marsvet-erasure-queue'"),
        'the withdrawal sweep must preserve the queue');
});

// ─── The account a request may name ─────────────────────────────────────────
// firestore.rules accepts `authUid` on a deletionRequests doc only when it is
// the signed-in caller: the cascade erases students/{authUid} (a real name and
// e-mail), so a request must not be able to point it at somebody else. The
// client therefore names the account only when it IS this session.

test('a request names the account only when it is the signed-in session', async () => {
    const own = loadErasure({ currentUser: { uid: 'uid-1' } });
    await own.api.fileRequest({ pseudonym: 'S001', authUid: 'uid-1' });
    assert.equal(own.writes[0].payload.authUid, 'uid-1');

    const other = loadErasure({ currentUser: { uid: 'uid-2' } });
    await other.api.fileRequest({ pseudonym: 'S001', authUid: 'uid-1' });
    assert.equal(other.writes[0].payload.authUid, null, 'another account is never named');
    assert.equal(other.writes[0].payload.pseudonym, 'S001', 'the pseudonym still reaches review');
});

test('a queued request from an earlier session goes without its account, or not at all', async () => {
    const e = loadErasure({ currentUser: { uid: 'uid-new' }, storage: {
        [QUEUE_KEY]: JSON.stringify([
            { pseudonym: 'S001', authUid: 'uid-old', queuedAt: '2026-01-01T00:00:00Z' },
            { pseudonym: null, authUid: 'uid-old', queuedAt: '2026-01-01T00:00:00Z' },
            { pseudonym: 'S002', authUid: 'uid-new', queuedAt: '2026-01-01T00:00:00Z' },
        ]),
    } });
    await e.api.drainQueue();
    assert.deepEqual(e.writes.map((w) => [w.payload.pseudonym, w.payload.authUid]),
        [['S001', null], ['S002', 'uid-new']],
        'an item naming only another session erases nothing, so it is dropped rather than retried for ever');
    assert.equal(e.queue().length, 0);
});

test('the rule binds authUid to the caller', () => {
    const rules = read('firestore.rules');
    const dr = rules.slice(rules.indexOf('match /deletionRequests/{requestId}'), rules.indexOf('match /erasureAudit/{auditId}'));
    assert.match(dr, /request\.resource\.data\.get\('authUid', null\) in \[null, request\.auth\.uid\]/);
});
