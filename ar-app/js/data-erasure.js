/**
 * Data Erasure (GDPR Right to Erasure)
 * ------------------------------------
 *
 * When a learner withdraws consent and asks for their data to be deleted,
 * we cannot execute the cascade from the client (Firestore rules block
 * unauthenticated `events`/`sessions` deletion by design — the data
 * collection is anonymous-write, auth-read). Instead the client files a
 * `deletionRequests` doc that an admin processor (Cloud Function, when
 * deployed on the Blaze plan, OR the manual `scripts/process-deletion-
 * requests.mjs` admin tool) consumes.
 *
 * The doc is intentionally minimal: pseudonym + optional auth uid +
 * ISO timestamp. No PII goes through `deletionRequests` — the pseudonym
 * is the same identifier that's already on the rest of the research
 * data. The processor (scripts/process-deletion-requests.mjs, mirrored by
 * functions/index.js) owns the cascade — its CASCADE and UID_KEYED lists
 * name every collection erased by pseudonym or auth uid, and its redactors
 * cover the shared docs (teams, paperProgress, roleRotationHistory,
 * teamShares, pendingSubmissions.finalizedBy) that are scrubbed rather
 * than deleted. That file is the single source of truth; the list is
 * deliberately not duplicated here.
 *
 * Usage from ConsentManager.revokeConsent(true):
 *
 *   await window.DataErasure.fileRequest({ pseudonym, authUid });
 */
(function () {
    'use strict';

    const COLLECTION = 'deletionRequests';
    const QUEUE_KEY = 'marsvet-erasure-queue';
    // How long to wait for the server to confirm a filed request before
    // falling back to the local queue and getting on with the on-device wipe.
    // Matches the auth race below; the student is standing there waiting.
    const FILE_TIMEOUT_MS = 6000;

    function readQueue() {
        try {
            const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    function writeQueue(queue) {
        try {
            localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
        } catch (_) { /* storage full or disabled — nothing else to do */ }
    }

    function enqueue(pseudonym, authUid) {
        const queue = readQueue();
        queue.push({ pseudonym, authUid, queuedAt: new Date().toISOString() });
        writeQueue(queue);
    }

    /**
     * Establish auth for the write.
     *
     * `deletionRequests` create requires `request.auth != null`, and
     * FirebaseService.ensureAuth() CANNOT help on the erasure path: it returns null
     * as soon as guest mode is set, and revokeConsent sets guest mode before
     * filing the request. So sign in directly instead of going through it.
     *
     * Raced against a timeout for the same reason app.js `_ensureAuth` is: a
     * wedged auth IndexedDB can make signInAnonymously() hang indefinitely,
     * and a hang here would stall the erasure the student just asked for.
     */
    async function ensureAuthForWrite() {
        try {
            if (!window.firebase || !window.firebase.auth) return null;
            const auth = window.firebase.auth();
            if (auth.currentUser) return auth.currentUser;
            const cred = await Promise.race([
                auth.signInAnonymously(),
                new Promise((resolve) => setTimeout(() => resolve(null), 6000)),
            ]);
            return (cred && cred.user) || auth.currentUser || null;
        } catch (_) {
            return null;
        }
    }

    /**
     * The account a request may name. The deletionRequests rule accepts an
     * `authUid` only when it IS the signed-in caller: the cascade erases
     * students/{authUid} (a real name and email), so a request must not be
     * able to point it at somebody else. A request queued under one session
     * and sent from another (the device signed in again in between) would
     * be denied for ever and sit in the queue, so it goes without the uid;
     * its pseudonym still reaches the admin's review.
     */
    function ownAuthUid(authUid, user) {
        if (!authUid) return null;
        return (user && user.uid === authUid) ? authUid : null;
    }

    async function fileRequest({ pseudonym, authUid } = {}) {
        if (!pseudonym && !authUid) {
            console.warn('[DataErasure] fileRequest called with no identifiers; skipping');
            return { ok: false, reason: 'no-identifiers' };
        }

        // Firestore must be initialised. If we're offline or Firebase is
        // not configured, queue locally and let the next online load retry.
        if (!window.firebase || !window.firebase.firestore) {
            enqueue(pseudonym, authUid);
            console.log('[DataErasure] Firestore not available; queued locally');
            return { ok: true, queued: true };
        }

        // The rules require an authenticated caller, and by the time fileRequest()
        // runs the student is already in guest mode.
        const user = await ensureAuthForWrite();
        const namedUid = ownAuthUid(authUid, user);

        const db = window.firebase.firestore();
        try {
            // Deadlined for the same reason the auth step above is, and for
            // the reason the codebase states at four other write sites (
            // app.js OFFLINE_SUBMIT_TIMEOUT_MS, research-questionnaire's
            // withTimeout, hub.html HUB_SAVE_TIMEOUT_MS, the paper survey's
            // _withTimeout): AN OFFLINE FIRESTORE WRITE NEVER RESOLVES NOR
            // REJECTS. Persistence is on, so after the classroom wifi drops
            // the deletionRequests add() parks in IndexedDB and its promise simply
            // stays pending.
            //
            // Everything the student is actually waiting for is AFTER the write's
            // await: the whole-keyspace sweep that removes
            // marsvet_pseudonymised_ids — the on-device raw-identity → S###
            // map — along with their written answers and the la_* blobs, and
            // the "your consent has been withdrawn" confirmation. Without a
            // deadline a student who tapped "Delete my data" on a dropped
            // connection got no confirmation and NO LOCAL WIPE, and on a
            // shared classroom tablet their identity map was left for the
            // next child. The multi-id filing was truncated too: the caller
            // awaits each id in turn, so only the first was ever attempted.
            //
            // The parked write is not abandoned — it still delivers on
            // reconnect — and enqueue() below adds a durable retry that
            // survives the tab closing. A duplicate request is harmless: the
            // processor keys on the pseudonym.
            const ref = await Promise.race([
                db.collection(COLLECTION).add({
                    pseudonym: pseudonym || null,
                    authUid: namedUid,
                    requestedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
                    requestedAtIso: new Date().toISOString(),
                    status: 'pending',
                    source: 'client-revoke-consent',
                }),
                new Promise((resolve) => setTimeout(() => resolve(null), FILE_TIMEOUT_MS)),
            ]);
            if (!ref) {
                enqueue(pseudonym, authUid);
                console.log('[DataErasure] Deletion request did not confirm in time; queued locally');
                return { ok: true, queued: true, timedOut: true };
            }
            console.log('[DataErasure] Filed deletion request:', ref.id);
            return { ok: true, requestId: ref.id };
        } catch (err) {
            console.error('[DataErasure] Failed to file deletion request:', err);
            // Fall back to the local queue so the request isn't lost.
            enqueue(pseudonym, authUid);
            return { ok: false, reason: err.message, queued: true };
        }
    }

    // Drain any locally-queued requests. Armed at the bottom of data-erasure.js on
    // `online` and on a short delay after load: the comment here used to
    // claim app.js called it on Firebase init, but it had ZERO callers, so a
    // queued request — the ONLY copy of a withdrawal that never reached the
    // server — sat in localStorage forever.
    //
    // Runs regardless of guest mode, unlike the error-report flush next door:
    // the queued items are the student's own erasure requests, so guest mode is
    // a reason to send them, not to hold them back.
    async function drainQueue() {
        if (!window.firebase || !window.firebase.firestore) return;
        const queue = readQueue();
        if (queue.length === 0) return;
        const user = await ensureAuthForWrite();
        const db = window.firebase.firestore();
        const remaining = [];
        for (const item of queue) {
            const namedUid = ownAuthUid(item.authUid, user);
            if (!item.pseudonym && !namedUid) {
                // Only an account from an earlier session, which this session
                // may not name: a request with nothing on it erases nothing.
                console.warn('[DataErasure] dropping a queued request that names only another session');
                continue;
            }
            try {
                await db.collection(COLLECTION).add({
                    pseudonym: item.pseudonym || null,
                    authUid: namedUid,
                    requestedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
                    requestedAtIso: item.queuedAt,
                    status: 'pending',
                    source: 'client-drain-queue',
                });
            } catch (err) {
                console.warn('[DataErasure] queue drain failed for one item, will retry:', err.message);
                remaining.push(item);
            }
        }
        writeQueue(remaining);
        if (remaining.length === 0) {
            console.log('[DataErasure] queue fully drained');
        } else {
            console.log(`[DataErasure] ${remaining.length} item(s) still queued`);
        }
    }

    // Arm the drain the same way error-reporting.js arms its flush on the host
    // page: retry when the network returns, plus one delayed attempt to give
    // Firebase init time on first paint. Self-arming rather than waiting for
    // app.js to call it — that dependency is exactly what was missing.
    const safeDrain = () => { try { drainQueue().catch(() => {}); } catch (_) {} };
    window.addEventListener('online', safeDrain);
    setTimeout(safeDrain, 5000);

    window.DataErasure = { fileRequest, drainQueue };
})();
