/**
 * Erasure requests that prove ownership are approved without a person.
 *
 * Every request used to wait for an admin to approve it in the hub, because
 * the rules cannot prove a filer owns the pseudonym on the request (S### ids
 * are sequential, so a script could file one per id). That put every
 * withdrawal on a person remembering the hub. ownershipOf, in the processor
 * and its Cloud Function twin, approves what the request's own fields prove:
 *   - no pseudonym: only the filer's own uid-keyed docs are touched;
 *   - the filer's account holds the claim on that S### (studentIdClaims).
 * Knowing a pseudonym proves nothing (teammates see each other's, provisional
 * ids included, and a paper-arm P_ id derives from class and name), so one
 * classmate filing for another still waits for an admin.
 *
 * Research data written under the pseudonym (events / sessions with
 * participantId == pseudonym and userId == authUid) was a third proof. It
 * proves nothing either: any signed-in session, anonymous included, may write
 * an event naming any participantId with its own userId, so two writes per
 * S### approved erasing the whole cohort. That case now asserts the refusal.
 *
 * Fails against the unmodified tree: every case (6 of 6).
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
const FUNCTIONS = read('functions/index.js');

function bodyOf(src, sig) {
    const start = src.indexOf(sig);
    assert.notEqual(start, -1, `${sig} must exist`);
    const end = src.indexOf('\n}\n', start);
    return src.slice(src.indexOf('{', start) + 1, end);
}

/** A Firestore with the docs and queries ownershipOf reads. */
function fakeDb({ claims = {}, rows = [] } = {}) {
    const query = (name, filters) => ({
        where: (f, _op, v) => query(name, [...filters, [f, v]]),
        limit: () => query(name, filters),
        get: async () => ({
            empty: !rows.some((r) => r.collection === name && filters.every(([f, v]) => r[f] === v)),
        }),
    });
    return {
        collection: (name) => ({
            doc: (id) => ({
                get: async () => {
                    const data = name === 'studentIdClaims' ? claims[id] : undefined;
                    return { exists: data !== undefined, get: (f) => (data || {})[f] };
                },
            }),
            where: (f, op, v) => query(name, [[f, v]]),
        }),
    };
}

function lift(src) {
    const body = bodyOf(src, 'async function ownershipOf(data) {');
    // eslint-disable-next-line no-new-func
    const make = new Function('db', 'FINAL_ID', `return async function ownershipOf(data) { ${body} };`);
    return (db) => make(db, /^S\d{3}$/);
}

const IMPLEMENTATIONS = [['scripts/process-deletion-requests.mjs', lift(SCRIPT)], ['functions/index.js', lift(FUNCTIONS)]];

test('a request that names no pseudonym touches only the filer\'s own account', async () => {
    for (const [file, own] of IMPLEMENTATIONS) {
        assert.equal(await own(fakeDb())({ pseudonym: null, authUid: 'u1' }), 'own-account-only', file);
    }
});

test('the account holding the claim on the S### is the owner', async () => {
    for (const [file, own] of IMPLEMENTATIONS) {
        const db = fakeDb({ claims: { u1: { pseudoId: 'S005' } } });
        assert.equal(await own(db)({ pseudonym: 'S005', authUid: 'u1' }), 'id-claim', file);
        // A claim on another id is not a claim on this one.
        assert.equal(await own(db)({ pseudonym: 'S006', authUid: 'u1' }), null, file);
    }
});

test('research data written under the pseudonym is NOT a proof: anyone can write it', async () => {
    for (const [file, own] of IMPLEMENTATIONS) {
        // Exactly what an anonymous script can produce: an event and a
        // session naming the victim's pseudonym under the script's own uid.
        const db = fakeDb({ rows: [
            { collection: 'events', participantId: 'S007', userId: 'u2' },
            { collection: 'sessions', participantId: 'S001-k3f9x2q', userId: 'u3' },
        ] });
        assert.equal(await own(db)({ pseudonym: 'S007', authUid: 'u2' }), null, file);
        assert.equal(await own(db)({ pseudonym: 'S001-k3f9x2q', authUid: 'u3' }), null, file);
    }
    for (const src of [SCRIPT, FUNCTIONS]) {
        assert.doesNotMatch(bodyOf(src, 'async function ownershipOf(data) {'), /participantId/,
            'ownershipOf must not read research data as a proof');
    }
});

test('a classmate filing under someone else\'s pseudonym is NOT approved', async () => {
    for (const [file, own] of IMPLEMENTATIONS) {
        const db = fakeDb({
            claims: { victim: { pseudoId: 'S010' } },
            rows: [{ collection: 'events', participantId: 'S010', userId: 'victim' }],
        });
        assert.equal(await own(db)({ pseudonym: 'S010', authUid: 'classmate' }), null, file);
        // Nor with no account on the request at all.
        assert.equal(await own(db)({ pseudonym: 'S010', authUid: null }), null, file);
        // Knowing a provisional id or a paper-arm id proves nothing either.
        assert.equal(await own(db)({ pseudonym: 'S010-ab12cd', authUid: 'classmate' }), null, file);
        assert.equal(await own(db)({ pseudonym: 'P_0a1b2c3d', authUid: 'classmate' }), null, file);
    }
});

test('the processor approves only on a proof, never over a decision made meanwhile, before it marks', () => {
    const review = bodyOf(SCRIPT, 'async function autoReview() {');
    assert.match(review, /where\('status', '==', 'pending'\)/);
    assert.match(review, /status: 'approved', reviewedBy: 'auto'/);
    assert.match(review, /reason\s*\?\s*\{ status: 'approved'/, 'approved only when ownershipOf gave a reason');
    assert.match(review, /verified: false, reason: 'not-confirmed'/);
    assert.match(review, /\{ lastUpdateTime: reqDoc\.updateTime \}/, 'an admin\'s reject in the hub is never overwritten');
    assert.match(SCRIPT, /else \{ await autoReview\(\); await markApproved\(\); \}/);
    // The Cloud Function does the same on creation.
    const fn = FUNCTIONS.slice(FUNCTIONS.indexOf('exports.reviewDeletionRequest'));
    assert.match(fn.slice(0, 1400), /\.onCreate\(/);
    assert.match(fn.slice(0, 1400), /\{ lastUpdateTime: snap\.updateTime \}/);
});

test('the two copies of ownershipOf are the same code', () => {
    const norm = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').trim();
    assert.equal(norm(bodyOf(FUNCTIONS, 'async function ownershipOf(data) {')),
        norm(bodyOf(SCRIPT, 'async function ownershipOf(data) {')));
});
