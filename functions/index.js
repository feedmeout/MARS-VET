/**
 * MARS-VET Cloud Functions
 *
 * Not deployed: the project is on the Firebase Spark (free) plan, and Cloud
 * Functions for Firebase requires the Blaze (pay-as-you-go) plan. Until that
 * plan is enabled, the same logic is available via the manual admin tool
 * `scripts/process-deletion-requests.mjs`.
 *
 * To deploy when the plan is upgraded:
 *
 *   cd functions
 *   npm install
 *   firebase deploy --only functions
 *
 * The functions exported here mirror the manual processor exactly so the
 * project can swap from "cron the script" to "deploy the functions" without
 * changing client code; the two files are kept in sync by hand.
 *
 * ERASURE IS REVIEW + SOFT-DELETE + GRACE WINDOW. The cascade keys off
 * `pseudonym`, and the rules cannot prove the request's filer owns that
 * pseudonym, so a malicious request could otherwise destroy another
 * learner's data irreversibly. Instead:
 *   - a new request is status="pending". reviewDeletionRequest (onCreate)
 *     approves it when its own fields prove ownership; otherwise it waits
 *     for an admin to approve or reject it in the hub (the only client
 *     update the rules allow);
 *   - processDeletionRequest (onUpdate to "approved"): TAGS matching docs with
 *     `_erasurePending` + `_erasureRequestId`, writes an `erasureAudit` record,
 *     and moves the request to status="marked" with a `purgeAfter` deadline.
 *   - purgeExpiredErasures (scheduled): hard-deletes the tagged docs once the
 *     grace window has elapsed, then status="done".
 * Cancellation (undo within the window) is an admin action via the script's
 * `--cancel <id>` mode. Downstream consumers MUST exclude docs where
 * `_erasurePending == true` while an erasure is in flight.
 */

// The v1 entry point: package.json declares firebase-functions ^6, whose root
// export is the v2 API with no `firestore.document()` / `pubsub.schedule()`.
const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');

admin.initializeApp();

const db = admin.firestore();
const FieldValue = admin.firestore.FieldValue;

const GRACE_DAYS = Number(process.env.ERASURE_GRACE_DAYS || 7);

// Same cascade mapping as scripts/process-deletion-requests.mjs.
//
// Every collection here is keyed by `pseudonym`, which is all the
// deletionRequest doc carries (pseudonym + optional authUid — by design no
// raw email/PII flows through the request). Two collections are deliberately
// NOT in CASCADE:
//   - learnerProfiles: keyed by sanitised email, which an erasure-by-
//     pseudonym cannot reach (and resolving pseudonym→email here would
//     defeat the pseudonymisation firewall); its writer module
//     (cefr-learner-model.js) is loaded by no page. If it is ever wired into
//     the app it MUST be re-keyed by pseudonym; only then add it here.
//   - roleRotationHistory: POPULATED (app.js role coordination writes
//     {teamId}_w{week} docs), but the pseudonym sits in `roles` map VALUES,
//     unreachable by any where(keyField, '==', value). Redacted at purge
//     time instead — see redactRoleRotation, alongside the teams treatment.
// keyField is the field that actually CARRIES the learner's pseudonym in
// each collection — it is NOT uniformly named `pseudonym`:
//   - events/sessions: the LA module writes the spec-format pseudonym as
//     `participantId` (la-module.js logEvent/startSession). The cascade
//     previously queried a `pseudonym` field the docs never had, so the
//     two collections holding ALL the research data were silently skipped.
//   - paper_micro_surveys / questionnaires: the survey pages write it as
//     `studentId`.
//   - pseudonymised_ids: the mapping docs carry it as `pseudoId`
//     (pseudonymised-ids.js writes {entityType, internalId, pseudoId, ...}).
// The deletionRequest's `pseudonym` value is the same spec-format ID in
// every case (see ConsentManager.revokeConsent in app.js).
const CASCADE = [
    { collection: 'events',                 keyField: 'participantId' },
    { collection: 'sessions',               keyField: 'participantId' },
    { collection: 'consents',               keyField: 'pseudonym' },
    { collection: 'questionnaires',         keyField: 'studentId' },
    { collection: 'paper_micro_surveys',    keyField: 'studentId' },
    { collection: 'diagnosticResults',      keyField: 'pseudonym' },
    { collection: 'writingSubmissions',     keyField: 'pseudonym' },
    //   - pendingSubmissions: the Recorder's submitted text, keyed by
    //     `recorderStudentId`. app.js writes that field from `this.studentId`,
    //     which generateStudentId() keeps identical to the LA participantId
    //     (it returns LA.participantId when spec-format, and
    //     _assignPseudonymisedIds writes the minted S### back onto LA) — so
    //     the same spec-format pseudonym the request carries. Without the entry the
    //     text and its author id survived erasure permanently as status:'final'.
    { collection: 'pendingSubmissions',     keyField: 'recorderStudentId' },
    // `help-requests` carries `studentId` — the same spec-format
    // pseudonym as pendingSubmissions.recorderStudentId — AND `note`, the
    // free text a student types when they are stuck. It was never in the
    // cascade, so a learner who withdrew consent kept those notes on record
    // for ever, keyed to their pseudonym. Free text a student writes when
    // they are struggling is exactly what erasure is for.
    { collection: 'help-requests',          keyField: 'studentId' },
    { collection: 'pseudonymised_ids',      keyField: 'pseudoId' },
];

// The uid-keyed collections. `users` was the only one here, and `students` is
// the one that matters most: it is the ONLY collection in the whole cascade
// that holds a real identity rather than a pseudonym.
//
// student-login.html writes { name, email, uid, role, createdAt, lastSeen } to
// students/{auth uid} in three places. Every other collection erased here is
// keyed by a spec-format pseudonym — so a learner who withdrew had all of that
// removed and their ACTUAL NAME AND EMAIL left behind, permanently, in the one
// document that could re-identify every pseudonym in the study.
//
// Keyed by the same authUid `users` already uses, so it needs no new field and
// no backfill — only being named. Keep UID_KEYED in sync with
// scripts/process-deletion-requests.mjs.
// studentIdClaims/{uid} links the account to the S### it reserved
// (firestore.rules: one reservation per account), so it goes with them.
const UID_KEYED = ['users', 'students', 'studentIdClaims'];

// Every collection a request may have tagged — used by purge to find docs
// precisely by `_erasureRequestId`.
//
// DERIVED from both lists rather than repeating them. A collection named in
// only one place gets MARKed and then never purged — which is the failure
// exactly: an erasure that reports success and leaves the data behind.
const TAGGED_COLLECTIONS = [...CASCADE.map((c) => c.collection), ...UID_KEYED];

// Tag every doc matching (keyField == value) for soft-deletion. Returns count.
//
// Cursor pagination over the RAW page, tagged docs included. Tagging a doc
// does not remove it from the query's result set, so a filter-and-refetch
// loop would re-read the same first 500 docs (by then all tagged) on its
// second pass, filter them all out, and stop — for any collection holding
// more than 500 docs for one value, everything past the first 500 would
// never be marked. The cursor advances over the last RAW doc of each page,
// so the walk always reaches the end regardless of tag state.
async function markWhere(collection, keyField, value, requestId) {
    let total = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection(collection).where(keyField, '==', value)
            .orderBy('__name__').limit(500);
        if (cursor) q = q.startAfter(cursor);
        const plain = await q.get();
        if (plain.empty) break;
        const docs = plain.docs.filter((d) => d.get('_erasurePending') !== true);
        if (docs.length > 0) {
            const batch = db.batch();
            docs.forEach((d) => batch.update(d.ref, {
                _erasurePending: true,
                _erasureRequestId: requestId,
                _erasureMarkedAt: FieldValue.serverTimestamp(),
            }));
            await batch.commit();
            total += docs.length;
        }
        cursor = plain.docs[plain.docs.length - 1];
        if (plain.size < 500) break;
    }
    return total;
}

async function markUidDoc(collection, authUid, requestId) {
    if (!authUid) return 0;
    const ref = db.collection(collection).doc(authUid);
    const doc = await ref.get();
    if (!doc.exists || doc.get('_erasurePending') === true) return 0;
    await ref.update({
        _erasurePending: true,
        _erasureRequestId: requestId,
        _erasureMarkedAt: FieldValue.serverTimestamp(),
    });
    return 1;
}

/**
 * Triggered when an admin APPROVES a `deletionRequests` doc (status
 * pending -> approved, the one client update the rules allow). Tags
 * (soft-deletes) the matching data, writes an audit record, and flips status
 * approved -> marked with a grace deadline. The hard delete happens later in
 * purgeExpiredErasures.
 *
 * Not onCreate: a request is acted on only once approved, by
 * reviewDeletionRequest below or by an admin, because S### ids are
 * sequential and acting on creation let one script erase the whole cohort.
 * maxInstances caps what a burst of approvals can fan out to.
 */
exports.processDeletionRequest = functions
    .runWith({ maxInstances: 2 })
    .firestore
    .document('deletionRequests/{requestId}')
    .onUpdate(async (change, context) => {
        const before = change.before.data() || {};
        const after = change.after.data() || {};
        if (before.status === 'approved' || after.status !== 'approved') return;
        const snap = change.after;
        const { pseudonym, authUid } = after;
        const requestId = context.params.requestId;
        const counts = {};
        try {
            if (pseudonym) {
                for (const { collection, keyField } of CASCADE) {
                    counts[collection] = await markWhere(collection, keyField, pseudonym, requestId);
                }
            }
            if (authUid) {
                for (const collection of UID_KEYED) {
                    counts[collection] = await markUidDoc(collection, authUid, requestId);
                }
            }

            const purgeAfter = new Date(Date.now() + GRACE_DAYS * 24 * 60 * 60 * 1000);
            await db.collection('erasureAudit').doc(requestId).set({
                requestId, pseudonym: pseudonym || null, authUid: authUid || null,
                phase: 'marked', counts,
                markedAt: FieldValue.serverTimestamp(),
                purgeAfter, graceDays: GRACE_DAYS,
                processedBy: 'cloud-function:processDeletionRequest',
            });
            await snap.ref.update({
                status: 'marked',
                markedAt: FieldValue.serverTimestamp(),
                purgeAfter,
                processedBy: 'cloud-function:processDeletionRequest',
            });
            console.log(`[processDeletionRequest] ${requestId} marked: ${JSON.stringify(counts)}`);
            // (Counts only: the pseudonym/uid pairing never goes to logs.)
        } catch (err) {
            console.error(`[processDeletionRequest] ${requestId} failed:`, err);
            await snap.ref.update({
                status: 'failed',
                processedAt: FieldValue.serverTimestamp(),
                errorMessage: String(err.message || err),
            });
        }
    });

async function purgeByRequestId(requestId) {
    const counts = {};
    for (const collection of TAGGED_COLLECTIONS) {
        let total = 0;
        for (;;) {
            const snap = await db.collection(collection)
                .where('_erasureRequestId', '==', requestId).limit(500).get();
            if (snap.empty) break;
            const batch = db.batch();
            snap.docs.forEach((d) => batch.delete(d.ref));
            await batch.commit();
            total += snap.size;
            if (snap.size < 500) break;
        }
        if (total) counts[collection] = total;
    }
    return counts;
}

// ---- TEAMS REDACTION --------------------------------------------------

/**
 * The learner's identity inside `teams`, which the cascade cannot reach.
 *
 * A `teams` document holds
 *
 *     members: [{ id: <pseudonym>, name: <REAL NAME>, email: <REAL EMAIL>, … }]
 *     roster:  [<REAL EMAIL>, …]
 *
 * so a teams doc is not a stray pseudonym. It is the
 * SECOND collection carrying a real identity — the first was `students` — and
 * neither array is reachable by `where(keyField, '==', value)`: an
 * `array-contains` on an array of OBJECTS only matches a whole object exactly,
 * and `roster` is keyed by email, which an erasure request does not carry.
 *
 * TWO DELIBERATE DIFFERENCES FROM EVERY OTHER COLLECTION:
 *
 *   1. `teams` is NEVER MARKED, only redacted at purge. Marking sets
 *      `_erasurePending` on the DOCUMENT, and every reader filters those out —
 *      so tagging a team would make the whole team disappear for the three
 *      teammates who did NOT withdraw. That is also why the "filter the
 *      readers too" rule does not apply here: nothing is ever tagged, so no
 *      reader sees a different collection during the grace window.
 *
 *      The cost is stated rather than hidden: for the 7-day grace window the
 *      withdrawing learner stays visible in their team. The alternative is
 *      removing a team from students who did not ask for anything.
 *
 *   2. The document is REDACTED, never deleted. A team is shared, so deleting
 *      it would erase three other learners' membership along with it. A team
 *      whose members all withdraw is left in place as an empty team — it is a
 *      teacher's object, and other records reference it by id.
 *
 * The email comes from the MEMBER ENTRY ITSELF, not from `students/{authUid}`:
 * that document is in the cascade and may already be gone, and reading identity
 * out of one collection to find it in another is a dependency worth not having.
 */
async function redactTeamMembership(pseudonym) {
    if (!pseudonym) return { teamsRedacted: 0, membersRemoved: 0, rosterEntriesRemoved: 0 };
    let teamsRedacted = 0, membersRemoved = 0, rosterEntriesRemoved = 0;
    let cursor = null;

    for (;;) {
        let q = db.collection('teams').orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;

        for (const doc of snap.docs) {
            const data = doc.data() || {};
            const members = Array.isArray(data.members) ? data.members : null;
            const roster = Array.isArray(data.roster) ? data.roster : null;
            if (!members && !roster) continue;

            const leaving = (members || []).filter((m) => m && m.id === pseudonym);
            if (!leaving.length) continue;          // roster alone is not addressable

            const keptMembers = members.filter((m) => !(m && m.id === pseudonym));
            // Their own entries carry the address the roster was keyed by.
            const emails = leaving.map((m) => m && m.email).filter(Boolean);
            const keptRoster = roster
                ? roster.filter((e) => !emails.includes(e))
                : null;

            const update = { members: keptMembers };
            if (keptRoster && keptRoster.length !== roster.length) update.roster = keptRoster;

            await doc.ref.update(update);
            teamsRedacted++;
            membersRemoved += leaving.length;
            rosterEntriesRemoved += roster ? roster.length - (keptRoster || roster).length : 0;
        }

        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { teamsRedacted, membersRemoved, rosterEntriesRemoved };
}

/**
 * paperProgress/{specId} holds per-student attendance, writing grades, and
 * the teacher's free-text note keyed by the SAME spec-format pseudonym the
 * cascade erases everywhere else (students: ["S001",…], weeks.W1.S001 = {…};
 * legacy docs may hold {id,name} objects in students). The pseudonym sits in
 * an array element and in map KEYS, so no where(keyField, '==', value) can
 * reach it — same treatment as teams: never marked, redacted at purge,
 * document kept (it is shared per class). Mirror of the script's redactor.
 */
async function redactPaperProgress(pseudonym) {
    if (!pseudonym) return { paperProgressRedacted: 0 };
    let redacted = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection('paperProgress').orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;
        for (const doc of snap.docs) {
            const data = doc.data() || {};
            const students = Array.isArray(data.students) ? data.students : [];
            const holds = (s) => (s && typeof s === 'object') ? s.id === pseudonym : s === pseudonym;
            const weeks = (data.weeks && typeof data.weeks === 'object') ? data.weeks : {};
            const weekKeys = Object.keys(weeks).filter((w) =>
                weeks[w] && typeof weeks[w] === 'object' &&
                Object.prototype.hasOwnProperty.call(weeks[w], pseudonym));
            if (!students.some(holds) && weekKeys.length === 0) continue;
            const update = {};
            if (students.some(holds)) update.students = students.filter((s) => !holds(s));
            for (const w of weekKeys) update[`weeks.${w}.${pseudonym}`] = FieldValue.delete();
            await doc.ref.update(update);
            redacted++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { paperProgressRedacted: redacted };
}

/**
 * roleRotationHistory/{teamId}_w{week} docs carry a `roles` map of
 * role → S### pseudonym (map values — unreachable by the keyField cascade).
 * The withdrawing learner's entries are deleted; teammates' stay untouched.
 */
async function redactRoleRotation(pseudonym) {
    if (!pseudonym) return { roleRotationRedacted: 0 };
    let redacted = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection('roleRotationHistory').orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;
        for (const doc of snap.docs) {
            const roles = doc.get('roles');
            if (!roles || typeof roles !== 'object') continue;
            const held = Object.keys(roles).filter((r) => roles[r] === pseudonym);
            if (!held.length) continue;
            const update = {};
            for (const r of held) update[`roles.${r}`] = FieldValue.delete();
            await doc.ref.update(update);
            redacted++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { roleRotationRedacted: redacted };
}

/**
 * teamShares is the fifth collection the tagged cascade cannot reach.
 * app.js writes shares.<role> = { by: <pseudonym>, method: 'described_it' } on
 * a team+scenario+location doc, and a nested map value is not reachable by
 * where(field,'==',value) — the same shape that earned roleRotationHistory and
 * paperProgress their redactors. The residue is role-granular ("role R was
 * shared at location L by S###"), one doc per station, on a collection the
 * rules make broadly readable. The doc belongs to the TEAM, so only the
 * leaver's own role entries go.
 *
 * Kept byte-for-byte in step with scripts/process-deletion-requests.mjs; a
 * test asserts the two files declare the same set of redactors, which is the
 * check that would have caught teamShares being missed in the first place.
 */
async function redactTeamShares(pseudonym) {
    if (!pseudonym) return { teamSharesRedacted: 0 };
    let redacted = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection('teamShares').orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;
        for (const doc of snap.docs) {
            const shares = doc.get('shares');
            if (!shares || typeof shares !== 'object') continue;
            const mine = Object.keys(shares).filter(
                (r) => shares[r] && shares[r].by === pseudonym);
            if (!mine.length) continue;
            const update = {};
            for (const r of mine) update[`shares.${r}`] = FieldValue.delete();
            await doc.ref.update(update);
            redacted++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { teamSharesRedacted: redacted };
}

/**
 * commitSubmission stamps `finalizedBy: <pseudonym of the teammate whose
 * device won the commit race>` onto pendingSubmissions docs; the cascade
 * reaches that collection only by recorderStudentId, so the pseudonym
 * survives on TEAMMATES' submissions. Field-queryable, field-deleted — the
 * doc belongs to the teammate.
 */
async function redactFinalizedBy(pseudonym) {
    if (!pseudonym) return { finalizedByRedacted: 0 };
    let total = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection('pendingSubmissions')
            .where('finalizedBy', '==', pseudonym)
            .orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;
        for (const doc of snap.docs) {
            await doc.ref.update({ finalizedBy: FieldValue.delete() });
            total++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { finalizedByRedacted: total };
}

/**
 * deletedStudents/{uid} tombstones carry the real name and email. The uid
 * doc must SURVIVE erasure (it blocks re-registration), so the identity
 * fields are deleted and the tombstone kept, mirroring the admin purge path.
 */
async function scrubDeletedStudentTombstone(authUid) {
    if (!authUid) return { tombstonesScrubbed: 0 };
    const ref = db.collection('deletedStudents').doc(authUid);
    const doc = await ref.get();
    if (!doc.exists) return { tombstonesScrubbed: 0 };
    if (doc.get('name') == null && doc.get('email') == null) return { tombstonesScrubbed: 0 };
    await ref.update({ name: FieldValue.delete(), email: FieldValue.delete() });
    return { tombstonesScrubbed: 1 };
}

/**
 * Scheduled sweep: hard-delete the docs tagged for any request whose grace
 * window has elapsed, then mark the request done. Runs daily.
 */
// ---- AUTOMATIC REVIEW (mirror of scripts/process-deletion-requests.mjs) ----
// A request whose own fields prove the filer owns the pseudonym is approved
// on creation, which fires processDeletionRequest. See the script's comment
// for why each case proves ownership, and why research data written under a
// pseudonym does not. What neither confirms stays 'pending' for an admin;
// the script's daily run re-checks those. KEEP IN SYNC with ownershipOf in
// the script.
const FINAL_ID = /^S\d{3}$/;

async function ownershipOf(data) {
    const pseudonym = typeof data.pseudonym === 'string' && data.pseudonym ? data.pseudonym : null;
    const authUid = typeof data.authUid === 'string' && data.authUid ? data.authUid : null;
    if (!pseudonym) return 'own-account-only';
    if (!authUid) return null;
    if (FINAL_ID.test(pseudonym)) {
        const claim = await db.collection('studentIdClaims').doc(authUid).get();
        if (claim.exists && claim.get('pseudoId') === pseudonym) return 'id-claim';
    }
    return null;
}

exports.reviewDeletionRequest = functions
    .runWith({ maxInstances: 2 })
    .firestore
    .document('deletionRequests/{requestId}')
    .onCreate(async (snap) => {
        const data = snap.data() || {};
        if (data.status !== 'pending') return;
        const reason = await ownershipOf(data);
        const update = reason
            ? { status: 'approved', reviewedBy: 'auto', reviewedAt: FieldValue.serverTimestamp(),
                autoReview: { verified: true, reason, checkedAt: FieldValue.serverTimestamp() } }
            : { autoReview: { verified: false, reason: 'not-confirmed', checkedAt: FieldValue.serverTimestamp() } };
        try {
            await snap.ref.update(update, { lastUpdateTime: snap.updateTime });
        } catch (err) {
            console.error(`request ${snap.id}: left as it is (changed meanwhile):`, err.message || err);
        }
    });

exports.purgeExpiredErasures = functions
    .runWith({ maxInstances: 1 })
    .pubsub
    .schedule('every 24 hours')
    .onRun(async () => {
        const now = new Date();
        const snap = await db.collection('deletionRequests')
            .where('status', '==', 'marked')
            .where('purgeAfter', '<=', now)
            .limit(50).get();
        if (snap.empty) {
            console.log('[purgeExpiredErasures] nothing past grace window.');
            return null;
        }
        for (const reqDoc of snap.docs) {
            try {
                // The redactions first, by pseudonym/uid rather than
                // by tag: none of the redacted docs are ever marked (shared or
                // map-keyed — see each redactor), so purgeByRequestId cannot
                // find them.
                const teams = await redactTeamMembership(reqDoc.get('pseudonym'));
                const paper = await redactPaperProgress(reqDoc.get('pseudonym'));
                const rotation = await redactRoleRotation(reqDoc.get('pseudonym'));
                const finalized = await redactFinalizedBy(reqDoc.get('pseudonym'));
                const shares = await redactTeamShares(reqDoc.get('pseudonym'));
                const tombstone = await scrubDeletedStudentTombstone(reqDoc.get('authUid'));
                const counts = await purgeByRequestId(reqDoc.id);
                Object.assign(counts, teams, paper, rotation, finalized, shares, tombstone);
                await db.collection('erasureAudit').doc(reqDoc.id).set({
                    phase: 'purged', purgeCounts: counts,
                    purgedAt: FieldValue.serverTimestamp(),
                }, { merge: true });
                await reqDoc.ref.update({
                    status: 'done',
                    processedAt: FieldValue.serverTimestamp(),
                    processedBy: 'cloud-function:purgeExpiredErasures',
                });
                console.log(`[purgeExpiredErasures] ${reqDoc.id} purged: ${JSON.stringify(counts)}`);
            } catch (err) {
                console.error(`[purgeExpiredErasures] ${reqDoc.id} failed:`, err);
            }
        }
        return null;
    });
