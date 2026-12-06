/**
 * Deletes the Firebase Auth account behind an erasure request.
 *
 * Pupils can sign in with e-mail and password or with Google, so their Auth
 * account holds an e-mail address and a display name. Purging the Firestore
 * documents leaves that account behind; this removes it as the last step of
 * a purge (scripts/process-deletion-requests.mjs).
 *
 * A teacher's account is never deleted, matching scripts/purge-auth-accounts.mjs:
 * an erasure request concerns a pupil, and a request that names a teacher's
 * uid is not a reason to remove their login.
 *
 * Returns what happened, for the erasure audit record:
 *   'no-account'    the request carries no uid
 *   'kept-teacher'  the uid has a teachers/{uid} document
 *   'would-delete'  dry run
 *   'deleted'       the account was deleted
 *   'not-found'     there was no such account (already deleted)
 * Any other error is thrown, so the request is not reported as done while
 * the account still exists; the next run retries it.
 */
export async function deleteAuthAccount({ auth, db, authUid, dryRun = false }) {
    if (typeof authUid !== 'string' || authUid === '') return 'no-account';
    const teacher = await db.collection('teachers').doc(authUid).get();
    if (teacher.exists) return 'kept-teacher';
    if (dryRun) return 'would-delete';
    try {
        await auth.deleteUser(authUid);
        return 'deleted';
    } catch (err) {
        if (err && err.code === 'auth/user-not-found') return 'not-found';
        throw err;
    }
}
