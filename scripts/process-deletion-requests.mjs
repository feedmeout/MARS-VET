#!/usr/bin/env node
/**
 * Process GDPR right-to-erasure requests — soft-delete with a grace window.
 *
 * WHY REVIEW, THEN SOFT-DELETE: the erasure cascade keys off `pseudonym`, and
 * the rules cannot prove that whoever filed a `deletionRequests` doc owns
 * that pseudonym. S### ids are sequential, so a script could file one request
 * per id and destroy the whole cohort's research data. Three defences:
 *   1. A new request is 'pending'. The processor acts on approved requests
 *      only, so it never touches a pending one.
 *   2. AUTOMATIC REVIEW (autoReview, every default run): a request whose own
 *      fields prove the filer owns the pseudonym is approved with no person
 *      in the loop (see ownershipOf). Anything it cannot confirm stays
 *      pending, with the reason on the request, for an admin to approve or
 *      reject in the hub; --check-review turns the run red after 14 days.
 *   3. Even an approved request is never hard-deleted on the first pass.
 * The processor runs in four modes:
 *
 *   (default)   REVIEW + MARK — approve the requests that prove ownership,
 *                        then, for each approved request, tag the matching docs with
 *                        `_erasurePending` + `_erasureRequestId` + a timestamp,
 *                        write an `erasureAudit` record, and move the request
 *                        to status="marked" with a `purgeAfter` deadline. The
 *                        team's reports among them stay, without the student
 *                        (keepTeamReport).
 *   --purge            — repeat the mark and delete tagged docs for requests whose
 *                        grace window has elapsed (status="marked",
 *                        purgeAfter <= now), delete the learner's Firebase
 *                        Auth account (never a teacher's), then status="done".
 *                        The request keeps no pseudonym or account id after
 *                        that; erasureAudit drops them ERASURE_KEEP_PAIR_DAYS
 *                        (default 35) later (see unlinkFinishedErasures).
 *                        A request waits while another one of the same account
 *                        is still pending.
 *   --cancel <id>      — un-tag every doc marked for <id> and set the request
 *                        status="cancelled". Use --cancel to undo abuse caught
 *                        during the grace window.
 *   --check-review     — exit non-zero when a request has waited for review
 *                        longer than REVIEW_ALERT_DAYS (default 14), so the
 *                        scheduled run turns red well before GDPR's one month.
 *
 * Logs name requests by id only. The pairing of a pseudonym with an auth uid
 * is the re-identification link the rules keep admin-only, and Actions logs
 * are readable by everyone with access to the repository.
 *
 * Marked data still EXISTS during the grace window — downstream consumers
 * (analytics exports, dashboards) MUST exclude docs where
 * `_erasurePending == true` so the learner's data is not used while their
 * erasure is in flight. The grace window (default 7 days, override with
 * ERASURE_GRACE_DAYS) stays well within the GDPR "without undue delay /
 * within one month" requirement while leaving time to catch abuse.
 *
 * This script is the only erasure processor: the project is on the Spark
 * plan, which runs no Cloud Functions. .github/workflows/erasure-processor.yml
 * runs it daily.
 *
 * On a mark failure the script leaves the request 'approved' so the next run
 * retries it, rather than a terminal 'failed' that needs a person to notice:
 * the common case is a transient Firestore error. A request never advances to
 * 'marked' on a partial failure.
 *
 * Authentication: no key file. In CI, scripts/ci-google-auth.sh signs in
 * keylessly (Workload Identity Federation). Locally, the Admin SDK uses gcloud
 * application-default credentials (docs/DEPLOY.md, "Admin scripts without a
 * key file"). Never create a service-account key for it.
 *
 * Usage (FIREBASE_PROJECT_ID names the project; it defaults to ar-vet):
 *   node scripts/process-deletion-requests.mjs
 *   ... --dry-run                 # show what each mode would do, change nothing
 *   ... --purge                   # hard-delete expired, grace-elapsed requests
 *   ... --cancel <requestId>      # undo a marked request
 *   ... --check-review            # fail when a request waits too long for review
 *
 * Schedule: run the default (mark), `--purge` and `--check-review` daily. All
 * are idempotent.
 */

import { appendFileSync } from 'node:fs';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { deleteAuthAccount } from './erasure-auth-account.mjs';
import { WRITER_FIELDS, isTeamReport, sessionOfReport, teamIdOf, teamReport, teamSession, teamSessionId } from './team-record.mjs';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'ar-vet';
const GRACE_DAYS = Number(process.env.ERASURE_GRACE_DAYS || 7);
// GDPR allows one month. Two weeks of an unreviewed request is the alarm.
const REVIEW_ALERT_DAYS = Number(process.env.ERASURE_REVIEW_ALERT_DAYS || 14);
// How long erasureAudit keeps a finished erasure's pseudonym and account id:
// the backup re-applies the erasure to the backups kept by that pair, and the
// monthly backup must run at least once in between (docs/DEPLOY.md).
const KEEP_PAIR_DAYS = Number(process.env.ERASURE_KEEP_PAIR_DAYS || 35);
const DAY_MS = 24 * 60 * 60 * 1000;
const dryRun = process.argv.includes('--dry-run');
const doPurge = process.argv.includes('--purge');
const doCheckReview = process.argv.includes('--check-review');
const cancelIdx = process.argv.indexOf('--cancel');
const cancelId = cancelIdx !== -1 ? process.argv[cancelIdx + 1] : null;

// CI sets GOOGLE_APPLICATION_CREDENTIALS to its keyless federation file
// (scripts/ci-google-auth.sh). Run locally (a --cancel, say) with it unset,
// the Admin SDK signs in through gcloud's application-default credentials, so
// no key file is needed (scripts/project-guard.mjs says how).
initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID });
const db = getFirestore();
const auth = getAuth();

// Collections that may hold per-user research data, keyed by their
// per-collection identifier field. The cascade walks each collection,
// queries for matching docs, and marks/purges them in batches.
//
// keyField is the field that actually CARRIES the learner's pseudonym in
// each collection — it is NOT uniformly named `pseudonym`:
//   - events/sessions: the LA module writes the spec-format pseudonym as
//     `participantId` (la-module.js). The cascade previously queried a
//     `pseudonym` field the docs never had, so the two collections
//     holding ALL the research data were silently skipped.
//   - paper_micro_surveys / questionnaires: the survey pages write it as
//     `studentId`.
//   - pseudonymised_ids: the mapping docs carry it as `pseudoId`
//     (pseudonymised-ids.js writes {entityType, internalId, pseudoId, ...}).
// The deletionRequest's `pseudonym` value is the same spec-format ID in
// every case (see ConsentManager.revokeConsent in app.js).
//
// learnerProfiles (doc id = sanitised email) stays deliberately excluded:
// erasure-by-pseudonym can't reach it, resolving pseudonym→email here would
// defeat the pseudonymisation firewall, and its writer module
// (cefr-learner-model.js) is loaded by no page. If it is wired in later it
// MUST be re-keyed by pseudonym to stay erasable, and only then added here.
//
// roleRotationHistory is not in the keyField cascade either — but NOT for
// the reason the note used to give ("unpopulated"). app.js DOES populate
// it: {teamId}_w{week} docs whose `roles` map holds role → S### pseudonym.
// The pseudonym sits in map VALUES, unreachable by any
// where(keyField, '==', value), so it is redacted at purge time instead —
// see redactRoleRotation, alongside the teams treatment.
const CASCADE = [
    { collection: 'events',                 keyField: 'participantId' },
    { collection: 'sessions',               keyField: 'participantId' },
    { collection: 'consents',               keyField: 'pseudonym' },
    { collection: 'questionnaires',         keyField: 'studentId' },
    { collection: 'paper_micro_surveys',    keyField: 'studentId' },
    { collection: 'diagnosticResults',      keyField: 'pseudonym' },
    { collection: 'writingSubmissions',     keyField: 'pseudonym' },
    // `help-requests` carries `studentId` — the same spec-format
    // pseudonym as pendingSubmissions.recorderStudentId — AND `note`, the
    // free text a student types when they are stuck. It was never in the
    // cascade, so a learner who withdrew consent kept those notes on record
    // for ever, keyed to their pseudonym. Free text a student writes when
    // they are struggling is exactly what erasure is for.
    { collection: 'help-requests',          keyField: 'studentId' },
    // The student's own copy of a team report, for the days in which the
    // erasure can be cancelled (keepTeamReport). Written tagged, by this job
    // only, in a collection that the rules open to nobody.
    { collection: 'erasureHeld',            keyField: 'participantId' },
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
// no backfill — only being named.
// studentIdClaims/{uid} links the account to the S### it reserved
// (firestore.rules: one reservation per account), so it goes with them.
const UID_KEYED = ['users', 'students', 'studentIdClaims'];

// Every collection a request may have tagged — used by purge/cancel to find
// docs precisely by `_erasureRequestId` (independent of the original key).
//
// DERIVED from both lists rather than repeating them. A collection named in
// only one place gets MARKed and then never purged or cancelled — which is
// the failure exactly: an erasure that reports success and leaves the data
// tagged but present.
const TAGGED_COLLECTIONS = [...CASCADE.map((c) => c.collection), ...UID_KEYED];

// ---- THE TEAM'S REPORTS ------------------------------------------------

/**
 * A report belongs to the team, whoever's phone recorded it. Hidden with the
 * student who leaves, it left Grading and the grade file, and the marks of the
 * teammates who stayed fell.
 *
 * So the mark rewrites the report's event as the team's own record, without
 * the student (team-record.mjs says what stays), under a session of the team.
 * The document id stays the same: the teacher's grade is kept under it, and
 * one report can never become two. The original waits in `erasureHeld`, tagged
 * like every other row of the student: the purge deletes it, a cancel puts it
 * back. All of it is one batch, so a run that stops half way leaves each
 * report either as it was or done, and the next run goes on from there.
 *
 * Without a requestId (rows that arrive after the purge) nothing is held.
 * Returns false for an event that is not a team's report, or that no team is
 * known for.
 */
async function keepTeamReport(doc, pseudonym, requestId) {
    const event = doc.data();
    if (!isTeamReport(event)) return false;
    const sessions = db.collection('sessions');
    const own = await sessions.doc(event.sessionId).get();
    const teams = sessions.doc(teamSessionId(event.sessionId));
    let session = null;
    if (own.exists) session = teamSession(event.sessionId, own.data(), teamIdOf(event));
    else {
        // The student's session went with an earlier purge. The team's is there
        // if a report came before; if not, the report and its team make one.
        const kept = await teams.get();
        if (kept.exists && kept.get('scenarioId')) session = {};
        else {
            const teamId = teamIdOf(event);
            const team = teamId ? await db.collection('teams').doc(teamId).get() : null;
            session = teamSession(event.sessionId, sessionOfReport(event, team && team.exists ? team.data() : null), teamId);
            if (kept.exists) session = { ...session, ...kept.data() };
        }
    }
    if (!session) return false;
    if (dryRun) return true;
    const batch = db.batch();
    // The time tells a Grading page that is open since before to read it.
    batch.set(teams, { ...session, savedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (requestId) {
        batch.set(db.collection('erasureHeld').doc(doc.id), {
            ...event,
            ...(event._erasurePending === true ? {} : {
                _erasurePending: true,
                _erasureRequestId: requestId,
                _erasureMarkedAt: FieldValue.serverTimestamp(),
            }),
        });
    }
    batch.set(doc.ref, {
        ...teamReport(event, new Set([pseudonym])),
        // A late row is new to the backups too: they read what was saved since.
        ...(requestId ? {} : { savedAt: FieldValue.serverTimestamp() }),
    });
    await batch.commit();
    return true;
}

/**
 * Cancel: each held report goes back as it was, and the team's session goes,
 * unless a report kept for the student's other request still stands under it.
 */
async function releaseHeldReports(requestId) {
    let total = 0;
    for (;;) {
        const snap = await db.collection('erasureHeld')
            .where('_erasureRequestId', '==', requestId).limit(200).get();
        if (snap.empty) break;
        if (dryRun) return snap.size;
        const batch = db.batch();
        for (const doc of snap.docs) {
            const event = { ...doc.data() };
            for (const tag of ['_erasurePending', '_erasureRequestId', '_erasureMarkedAt']) delete event[tag];
            batch.set(db.collection('events').doc(doc.id), event);
            batch.delete(doc.ref);
        }
        const back = new Set(snap.docs.map((d) => d.id));
        for (const id of new Set(snap.docs.map((d) => d.get('sessionId')))) {
            // The kept reports are asked, not erasureHeld: the purge of the
            // other request empties that, and its reports stay.
            let used = false;
            for await (const report of rowsWhere('events', 'sessionId', teamSessionId(id))) {
                used = !back.has(report.id);
                if (used) break;
            }
            if (!used) batch.delete(db.collection('sessions').doc(teamSessionId(id)));
        }
        await batch.commit();
        total += snap.size;
        if (snap.size < 200) break;
    }
    return total;
}

// ---- PAPER CODES ------------------------------------------------------

/**
 * A student of a paper class answers at the shared computer under a P_ code,
 * made from the class and the name they type. Two students who type the same
 * name share it, and so can two teachers' students. So the answers under a code
 * go without a person's decision only when all of them are of one teacher:
 *   - in a request of that teacher (`teacherUid`, which firestore.rules let
 *     only the teacher write), or
 *   - when a questionnaire of a student who left names the code as their own
 *     (followPaperCodes).
 */
const PAPER_CODE = /^P_[0-9a-f]{8}$/;
// The hub's Erasure requests section explains each of these to the admin.
const PAPER_SCOPES = 'Paper code matches multiple teacher scopes';
const PAPER_NAMESAKE = 'Paper code named by another student';
const PAPER_NO_TEACHER = 'Paper code named without a teacher';

async function* rowsWhere(collection, field, value) {
    let cursor = null;
    for (;;) {
        let q = db.collection(collection).where(field, '==', value).orderBy('__name__').limit(500);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        yield* snap.docs;
        if (snap.size < 500) return;
        cursor = snap.docs[snap.docs.length - 1];
    }
}

/**
 * Why this teacher's word is not enough for the answers under a paper code, or
 * null when it is. `own` holds the codes of the student who left; without it
 * nobody left and the teacher decides for everybody who used the name.
 */
async function paperCodeHeld(code, teacherUid, own) {
    if (!teacherUid) return PAPER_NO_TEACHER;
    for (const { collection, keyField } of CASCADE) {
        // The registry's entry is made on the device and names no teacher.
        if (collection === 'pseudonymised_ids') continue;
        for await (const row of rowsWhere(collection, keyField, code)) {
            if (row.get('teacherUid') !== teacherUid) return PAPER_SCOPES;
        }
    }
    // The questionnaires of signed-in students that name the code as their own.
    for await (const row of rowsWhere('questionnaires', 'paperStudentId', code)) {
        if (own && !own.has(row.get('studentId'))) return PAPER_NAMESAKE;
        if (row.get('teacherUid') !== teacherUid) return PAPER_SCOPES;
    }
    return null;
}

/** The codes of the student behind a request: a phone files one request for each id it has had. */
async function codesOfPerson(requestId) {
    const requests = db.collection('deletionRequests');
    const request = await requests.doc(requestId).get();
    const own = new Set([request.get('pseudonym')]);
    if (request.get('authUid')) {
        const all = await requests.where('authUid', '==', request.get('authUid')).limit(50).get();
        // Only what was approved: anybody can file a request that names a classmate's code.
        for (const d of all.docs) if (['approved', 'marked'].includes(d.get('status'))) own.add(d.get('pseudonym'));
    }
    return own;
}

/**
 * The answers that a student of a paper class gave at the shared computer go
 * with the rest of their data: their own questionnaires say which code is
 * theirs, and this runs before those go. Each code becomes a request of its
 * own, with its own grace week, so the student's part waits for nothing. One
 * that is not safe to follow starts as pending, with the reason, for an admin.
 * A code that has its request already gets no second one.
 */
async function followPaperCodes(reqDoc, pseudonym) {
    const named = new Map();
    for await (const row of rowsWhere('questionnaires', 'studentId', pseudonym)) {
        const code = row.get('paperStudentId');
        if (!PAPER_CODE.test(code)) continue;
        named.set(code, (named.get(code) || new Set()).add(row.get('teacherUid') || null));
    }
    if (!named.size) return 0;
    const requests = db.collection('deletionRequests');
    const filed = (await requests.where('fromRequest', '==', reqDoc.id).limit(50).get()).docs;
    const known = new Set(filed.map((d) => d.get('pseudonym')));
    const own = await codesOfPerson(reqDoc.id);
    let next = filed.length;
    for (const [code, teachers] of named) {
        if (known.has(code)) continue;
        const teacherUid = teachers.size === 1 ? [...teachers][0] : null;
        const held = await paperCodeHeld(code, teacherUid, own);
        console.log(`  request ${reqDoc.id}: a paper code ${held ? 'is left for an admin: ' + held : 'is followed'}`);
        next++;
        if (dryRun) continue;
        await requests.doc(`${reqDoc.id}-paper-${next}`).set({
            pseudonym: code, authUid: null, fromRequest: reqDoc.id, source: 'paper-code',
            // The month that the law allows counts from the student's request.
            requestedAt: reqDoc.get('requestedAt') || FieldValue.serverTimestamp(),
            requestedAtIso: reqDoc.get('requestedAtIso') || new Date().toISOString(),
            ...(held
                ? { status: 'pending', lastError: held }
                : { status: 'approved', teacherUid, reviewedBy: 'auto', reviewedAt: FieldValue.serverTimestamp() }),
            autoReview: { verified: !held, reason: held || 'paper-code-of-student', checkedAt: FieldValue.serverTimestamp() },
        });
    }
    return named.size;
}

// ---- MARK -------------------------------------------------------------

// Tag every doc matching (keyField == value) for soft-deletion. Returns count.
//
// Cursor pagination over the RAW page, tagged docs included. Tagging a doc
// does not remove it from the query's result set, so the previous
// filter-and-refetch loop re-read the same first 500 docs (by then all
// tagged) on its second pass, filtered them all out, and stopped — for any
// collection holding more than 500 docs for one value, everything past the
// first 500 was never marked, never purged, and exported as normal once the
// request read 'done'. The cursor advances over the last RAW doc of each
// page, so the walk always reaches the end regardless of tag state.
async function markWhere(collection, keyField, value, requestId, paper) {
    let total = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection(collection).where(keyField, '==', value)
            .orderBy('__name__').limit(500);
        if (cursor) q = q.startAfter(cursor);
        const plain = await q.get();
        if (plain.empty) break;
        // The registry's entry for a paper code names no teacher (js/pseudonymised-ids.js).
        if (paper && collection !== 'pseudonymised_ids') {
            for (const doc of plain.docs) paper.teachers.add(doc.get('teacherUid') || null);
        }
        // The tagged ones too: before this step existed, a mark hid the reports.
        const kept = new Set();
        if (collection === 'events' && !paper) {
            for (const doc of plain.docs) if (await keepTeamReport(doc, value, requestId)) kept.add(doc.id);
        }
        total += kept.size;
        const docs = plain.docs.filter((d) => !kept.has(d.id) && d.get('_erasurePending') !== true);
        if (docs.length > 0) {
            if (dryRun) {
                total += docs.length;
            } else {
                const batch = db.batch();
                docs.forEach((d) => batch.update(d.ref, {
                    _erasurePending: true,
                    _erasureRequestId: requestId,
                    _erasureMarkedAt: FieldValue.serverTimestamp(),
                }));
                // A paper code can belong to several schools. Commit only after checking every collection.
                if (paper) paper.batches.push({ collection, batch });
                else await batch.commit();
                total += docs.length;
            }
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
    if (!dryRun) {
        await ref.update({
            _erasurePending: true,
            _erasureRequestId: requestId,
            _erasureMarkedAt: FieldValue.serverTimestamp(),
        });
    }
    return 1;
}

async function markRequest(reqDoc) {
    let { pseudonym, authUid, status, attempts, teacherUid, reviewedBy, fromRequest } = reqDoc.data();
    const refreshing = status === 'marked';
    const requestId = reqDoc.id;
    // By id only: see the header on why the pseudonym and uid stay out of logs.
    console.log(`[${dryRun ? 'DRY-RUN' : 'LIVE'}] MARK ${requestId}`);

    const counts = {};
    // A per-collection catch that only RECORDED the error, and then let
    // the request advance to 'marked' regardless.
    //
    // Purge deletes only docs tagged with _erasureRequestId, so an errored
    // collection's docs were never tagged and never removed — while the
    // request went on to 'done' and erasureAudit showed it purged. An erasure
    // that reports success and leaves data behind is worse than an obvious
    // failure: it defeats the audit trail the whole design rests on for
    // compliance. And markPending re-scans only status == 'pending', so a
    // request that reached 'marked' was never retried.
    //
    // The per-collection catch is kept — it still records WHICH collection
    // failed, which a single try/catch around the loop would lose — but a
    // failure now stops the advance.
    const failures = [];
    // Error messages can include the document path and its account id.
    const recordFailure = (collection, err) => {
        const code = err && err.code;
        const reason = Number.isInteger(code) && code >= 0 && code <= 16 ? `code ${code}` : 'failed';
        counts[collection] = `ERROR: ${reason}`;
        failures.push(`${collection}: ${reason}`);
    };
    if (!refreshing && !authUid && FINAL_ID.test(pseudonym)) {
        try {
            const claims = await db.collection('studentIdClaims').where('pseudoId', '==', pseudonym).limit(2).get();
            if (claims.size === 1) authUid = claims.docs[0].id;
            else console.warn(`  request ${requestId}: ${claims.empty ? 'no claim' : 'multiple claims'}, skipping uid marks`);
        } catch (err) {
            recordFailure('studentIdClaims', err);
        }
    }
    const paper = /^P_/.test(pseudonym) ? { teachers: new Set(), batches: [] } : null;
    if (pseudonym) {
        for (const { collection, keyField } of CASCADE) {
            // A session hidden before its reports became the team's would take
            // them out of Grading until the next run.
            if (collection === 'sessions' && failures.length) continue;
            try {
                counts[collection] = await markWhere(collection, keyField, pseudonym, requestId, paper);
            } catch (err) {
                recordFailure(collection, err);
            }
        }
    }
    let reason = paper && paper.teachers.size > 1 ? PAPER_SCOPES : null;
    // What nobody decided on is checked again each time: a week is enough for
    // another student to answer under the same name.
    if (paper && !reason && !failures.length && teacherUid && reviewedBy === 'auto') {
        reason = await paperCodeHeld(pseudonym, teacherUid, fromRequest && await codesOfPerson(fromRequest));
    }
    if (reason) {
        console.warn(`  request ${requestId}: ${reason}, held for admin review`);
        if (!dryRun) {
            if (refreshing || attempts) await unmarkRequest(requestId);
            await reqDoc.ref.update({
                status: 'pending', lastError: reason,
                autoReview: { verified: false, reason, checkedAt: FieldValue.serverTimestamp() },
                markedAt: FieldValue.delete(), purgeAfter: FieldValue.delete(),
            });
        }
        return false;
    }
    if (paper && !failures.length) {
        for (const { collection, batch } of paper.batches) {
            try {
                await batch.commit();
            } catch (err) {
                recordFailure(collection, err);
            }
        }
    }
    if (authUid && !(paper && failures.length)) {
        for (const collection of UID_KEYED) {
            try {
                counts[collection] = await markUidDoc(collection, authUid, requestId);
            } catch (err) {
                recordFailure(collection, err);
            }
        }
    }

    if (pseudonym && !paper) {
        try {
            const followed = await followPaperCodes(reqDoc, pseudonym);
            if (followed) counts.paperCodes = followed;
        } catch (err) {
            recordFailure('paperCodes', err);
        }
    }

    if (refreshing) {
        if (failures.length) throw new Error(`Re-mark failed for ${requestId}: ${failures.join('; ')}`);
        return true;
    }

    if (failures.length) {
        // Left as 'approved', deliberately, so the next run picks it up —
        // markApproved selects exactly that. 'failed' would be terminal and
        // need a person to notice, and a transient Firestore error is the
        // common case here.
        console.error(`  MARK INCOMPLETE for ${requestId} — leaving it approved for retry:`,
            failures.join('; '));
        if (!dryRun) {
            await db.collection('erasureAudit').doc(requestId).set({
                requestId, pseudonym: pseudonym || null, authUid: authUid || null,
                phase: 'mark-failed', counts, failures,
                attemptedAt: FieldValue.serverTimestamp(),
                processedBy: 'process-deletion-requests.mjs',
            }, { merge: true });
            await reqDoc.ref.update({
                lastError: failures.join('; '),
                lastAttemptAt: FieldValue.serverTimestamp(),
                attempts: FieldValue.increment(1),
            });
        }
        return;
    }

    const purgeAfter = new Date(Date.now() + GRACE_DAYS * 24 * 60 * 60 * 1000);
    console.log('  marked:', JSON.stringify(counts), '| purgeAfter:', purgeAfter.toISOString());

    if (!dryRun) {
        await db.collection('erasureAudit').doc(requestId).set({
            requestId, pseudonym: pseudonym || null, authUid: authUid || null,
            phase: 'marked', counts,
            markedAt: FieldValue.serverTimestamp(),
            purgeAfter, graceDays: GRACE_DAYS,
            processedBy: 'process-deletion-requests.mjs',
        });
        await reqDoc.ref.update({
            status: 'marked',
            ...(authUid ? { authUid } : {}),
            markedAt: FieldValue.serverTimestamp(),
            purgeAfter,
            processedBy: 'process-deletion-requests.mjs',
        });
    }
}

// ---- PURGE ------------------------------------------------------------

async function purgeByRequestId(requestId) {
    const counts = {};
    for (const collection of TAGGED_COLLECTIONS) {
        let total = 0;
        for (;;) {
            const snap = await db.collection(collection)
                .where('_erasureRequestId', '==', requestId).limit(500).get();
            if (snap.empty) break;
            if (dryRun) { total += snap.size; break; }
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

async function purgeExpired() {
    const now = new Date();
    const snap = await db.collection('deletionRequests')
        .where('status', '==', 'marked')
        .where('purgeAfter', '<=', now)
        .limit(500).get();
    if (snap.empty) console.log('[purge] no requests past their grace window.');
    else console.log(`[purge] ${snap.size} request(s) past grace window.`);
    // A phone files one request for each id it has had, and both can name rows
    // of one session. While an admin has still to decide on one, the other
    // waits: its purge would take the session that the reports of both need.
    // Fifty a run, and one that waits takes no place from the next.
    const due = [];
    for (const reqDoc of snap.docs) {
        if (due.length === 50) break;
        const authUid = reqDoc.get('authUid');
        const ofPerson = authUid && await db.collection('deletionRequests').where('authUid', '==', authUid).limit(50).get();
        const open = ofPerson && ofPerson.docs.find((d) => d.get('status') === 'pending');
        if (open) console.log(`  PURGE ${reqDoc.id} waits: request ${open.id} of the same account has no decision yet`);
        else due.push(reqDoc);
    }
    let done = 0;
    try {
        for (const reqDoc of due) {
            console.log(`[${dryRun ? 'DRY-RUN' : 'LIVE'}] PURGE ${reqDoc.id}`);
            if (!await markRequest(reqDoc)) continue;
            // The redactions first, by pseudonym/uid rather than by tag:
            // none of the redacted docs are ever marked (they are shared or map-keyed —
            // see each redactor), so purgeByRequestId cannot find them.
            const teams = await redactTeamMembership(reqDoc.get('pseudonym'));
            const paper = await redactPaperProgress(reqDoc.get('pseudonym'));
            const rotation = await redactRoleRotation(reqDoc.get('pseudonym'));
            const finalized = await redactFinalizedBy(reqDoc.get('pseudonym'), reqDoc.get('authUid'));
            const recorderStudentIdRedacted = await redactReportField('pendingSubmissions', 'recorderStudentId', reqDoc.get('pseudonym'), reqDoc.get('authUid'));
            const writerUidRedacted = await redactReportField('teamDrafts', 'writerUid', reqDoc.get('authUid'));
            await unmarkRequest(reqDoc.id, ['pendingSubmissions']);
            const shares = await redactTeamShares(reqDoc.get('pseudonym'));
            const tombstone = await scrubDeletedStudentTombstone(reqDoc.get('authUid'));
            const counts = await purgeByRequestId(reqDoc.id);
            // A shared device can upload another participant's queued work.
            counts.eventUploadersRedacted = await redactReportField('events', 'userId', reqDoc.get('authUid'));
            counts.sessionUploadersRedacted = await redactReportField('sessions', 'userId', reqDoc.get('authUid'));
            // After the purge, so only the events of others are left to read.
            counts.reportEventsRedacted = await redactReportEvents(reqDoc.get('pseudonym'));
            // A signed-in student's questionnaire must not name a code whose answers went.
            if (PAPER_CODE.test(reqDoc.get('pseudonym'))) {
                counts.paperCodesUnnamed = await redactReportField('questionnaires', 'paperStudentId', reqDoc.get('pseudonym'));
            }
            Object.assign(counts, teams, paper, rotation, finalized, shares, tombstone, { recorderStudentIdRedacted, writerUidRedacted });
            // Last, the learner's sign-in account, which keeps an e-mail address
            // and a display name. An error here is thrown before the request is
            // marked done, so the next run retries it.
            counts.authAccount = await deleteAuthAccount({
                auth, db, authUid: reqDoc.get('authUid'), dryRun,
            });
            console.log('  purged:', JSON.stringify(counts));
            if (!dryRun) {
                await db.collection('erasureAudit').doc(reqDoc.id).set({
                    phase: 'purged', purgeCounts: counts,
                    purgedAt: FieldValue.serverTimestamp(),
                }, { merge: true });
                // The request needs the pair no longer. erasureAudit keeps it a
                // while for the backups (unlinkFinishedErasures).
                await reqDoc.ref.update({
                    status: 'done',
                    processedAt: FieldValue.serverTimestamp(),
                    processedBy: 'process-deletion-requests.mjs',
                    lastError: FieldValue.delete(),
                    errorMessage: FieldValue.delete(),
                    pseudonym: FieldValue.delete(),
                    authUid: FieldValue.delete(),
                    namedAccount: !!reqDoc.get('authUid'),
                });
                done++;
            }
        }
    } finally {
        // Completed requests need backup cleanup even if a later request fails.
        reportPurged(done);
    }
    await purgeLateRows();
    return done;
}

/**
 * A second phone of the learner can hold rows from before the withdrawal and
 * send them after the purge, when no request looks for them any more. While
 * the audit record still names the pseudonym, every run looks again.
 *
 * Not for a paper code: it comes from the class and the name, so the learner's
 * later paper answers carry it too. Nor for a number an account holds now.
 */
async function purgeLateRows() {
    const audits = await db.collection('erasureAudit').where('phase', '==', 'purged').get();
    for (const audit of audits.docs) {
        const pseudonym = audit.get('pseudonym');
        if (!pseudonym || /^P_/.test(pseudonym)) continue;
        const claims = await db.collection('studentIdClaims').where('pseudoId', '==', pseudonym).limit(1).get();
        if (!claims.empty) continue;
        const counts = {};
        for (const { collection, keyField } of CASCADE) {
            for (;;) {
                const snap = await db.collection(collection).where(keyField, '==', pseudonym).limit(500).get();
                if (snap.empty) break;
                counts[collection] = (counts[collection] || 0) + snap.size;
                if (dryRun) break;
                const batch = db.batch();
                for (const d of snap.docs) {
                    // A team report that a phone sent late is the team's as well.
                    if (collection === 'events' && await keepTeamReport(d, pseudonym, null)) continue;
                    if (collection === 'events' && d.get('eventType') === 'writing_submission') {
                        // Handed in alone, so it is the student's own. Said, in case it was not.
                        console.log(`  LATE REPORT ${d.id} names no team: deleted with the student's other rows`);
                        counts.reportsWithoutTeam = (counts.reportsWithoutTeam || 0) + 1;
                    }
                    batch.delete(d.ref);
                }
                await batch.commit();
                if (snap.size < 500) break;
            }
        }
        if (Object.keys(counts).length) {
            console.log(`[${dryRun ? 'DRY-RUN' : 'LIVE'}] LATE ROWS ${audit.id}:`, JSON.stringify(counts));
        }
    }
}

// ---- UNLINK -----------------------------------------------------------

/**
 * Drop the pseudonym and account id from the records of finished erasures.
 *
 * Together the two re-identify a pseudonym, the link the erasure set out to
 * end. The purge drops them from the request at once; erasureAudit keeps
 * them KEEP_PAIR_DAYS longer, because scripts/backup-firestore.mjs re-applies
 * a finished erasure to the backups it keeps by that pair. What shows the
 * erasure was done stays on both records: the request id, the dates, the
 * counts, the phase and status, and whether an account was named.
 *
 * The request first, then the audit record, so a run that stops halfway is
 * finished by the next: the audit record still carries the pair it looks for.
 */
async function unlinkFinishedErasures() {
    const cutoff = Date.now() - KEEP_PAIR_DAYS * DAY_MS;
    let unlinked = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection('erasureAudit').orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;
        for (const doc of snap.docs) {
            const a = doc.data() || {};
            if (a.phase !== 'purged') continue;
            if (a.pseudonym == null && a.authUid == null) continue;
            const purgedMs = a.purgedAt && typeof a.purgedAt.toMillis === 'function'
                ? a.purgedAt.toMillis() : null;
            if (purgedMs === null || purgedMs > cutoff) continue;
            console.log(`[${dryRun ? 'DRY-RUN' : 'LIVE'}] UNLINK ${doc.id}`);
            unlinked++;
            if (dryRun) continue;
            const reqRef = db.collection('deletionRequests').doc(doc.id);
            const req = await reqRef.get();
            if (req.exists && (req.get('pseudonym') != null || req.get('authUid') != null ||
                req.get('lastError') || req.get('errorMessage'))) {
                await reqRef.update({
                    ...(req.get('lastError') ? { lastError: FieldValue.delete() } : {}),
                    ...(req.get('errorMessage') ? { errorMessage: FieldValue.delete() } : {}),
                    pseudonym: FieldValue.delete(),
                    authUid: FieldValue.delete(),
                    namedAccount: !!(req.get('authUid') || a.authUid),
                });
            }
            await doc.ref.update({
                pseudonym: FieldValue.delete(),
                authUid: FieldValue.delete(),
                namedAccount: !!a.authUid,
                pairRemovedAt: FieldValue.serverTimestamp(),
            });
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    console.log(`[unlink] ${unlinked} finished erasure record(s) unlinked` +
        ` (pair kept ${KEEP_PAIR_DAYS} day(s) after the purge).`);
    return unlinked;
}

/**
 * Tell the workflow how many erasures this run completed, so its summary
 * asks for the backups to be brought into line (.github/workflows/
 * erasure-processor.yml). Nothing outside a workflow run.
 */
function reportPurged(n) {
    const out = process.env.GITHUB_OUTPUT;
    if (out) appendFileSync(out, `purged=${n}\n`);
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
 *
 * `captainId` holds the first joiner's pseudonym too. It is handed on, and
 * the freed seat reopened, by the rule a teacher's removal of the student
 * follows (TeamManager.stripMemberFromTeamCloud), so the team works as before.
 * The registry keeps the T### while reports still use it.
 */
async function redactTeamMembership(pseudonym) {
    if (!pseudonym) {
        return { teamsRedacted: 0, membersRemoved: 0, rosterEntriesRemoved: 0, captainsCleared: 0, teamIdsRetired: 0 };
    }
    let teamsRedacted = 0, membersRemoved = 0, rosterEntriesRemoved = 0, captainsCleared = 0;
    let teamIdsRetired = 0;
    let cursor = null;

    for (;;) {
        let q = db.collection('teams').orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;

        for (const doc of snap.docs) {
            const data = doc.data() || {};
            const members = Array.isArray(data.members) ? data.members : [];
            const roster = Array.isArray(data.roster) ? data.roster : null;

            const leaving = members.filter((m) => m && m.id === pseudonym);
            const captain = data.captainId === pseudonym;
            if (!leaving.length && !captain) continue;   // roster alone is not addressable

            const keptMembers = members.filter((m) => !(m && m.id === pseudonym));
            // Their own entries carry the address the roster was keyed by,
            // but as the account spells it: the roster is in lower case.
            const plain = (e) => String(e || '').trim().toLowerCase();
            const emails = leaving.map((m) => plain(m && m.email)).filter(Boolean);
            const keptRoster = roster
                ? roster.filter((e) => !emails.includes(plain(e)))
                : null;

            const update = {};
            if (leaving.length) {
                update.members = keptMembers;
                if (data.isFull && (!data.maxSize || keptMembers.length < data.maxSize)) update.isFull = false;
            }
            if (keptRoster && keptRoster.length !== roster.length) update.roster = keptRoster;
            if (captain) {
                const next = keptMembers.find((m) => m && m.id);
                update.captainId = next ? next.id : null;
                if (!keptMembers.length) { update.isConfigured = false; update.maxSize = null; }
                captainsCleared++;
            }

            // A retry can find the seat only until this update removes it.
            teamIdsRetired += await retireTeamId(doc.id);
            if (!dryRun) await doc.ref.update(update);
            teamsRedacted++;
            membersRemoved += leaving.length;
            rosterEntriesRemoved += roster ? roster.length - keptRoster.length : 0;
        }

        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { teamsRedacted, membersRemoved, rosterEntriesRemoved, captainsCleared, teamIdsRetired };
}

/**
 * Mark a T### team id retired in the id registry, as the hub does when it
 * frees a seat (PseudonymisedIds.retireTeamId). Once the redaction leaves a
 * team with no trace of anyone having sat on it, the census could otherwise
 * mint the number again after the team is deleted, while the team's kept
 * records (teamDrafts, teamDecisions) still carry it. An id whose mint-time
 * registry write never landed is registered in the minted shape first.
 * Returns 1 when it marks the id (or would, in a dry run), 0 otherwise.
 */
async function retireTeamId(teamId) {
    if (!/^T\d{3,}$/.test(teamId || '')) return 0;
    const ref = db.collection('pseudonymised_ids').doc('team_' + teamId);
    const snap = await ref.get();
    if (snap.exists && snap.get('retired') === true) return 0;
    if (dryRun) return 1;
    const mark = { retired: true, retiredAt: new Date().toISOString() };
    if (snap.exists) await ref.update(mark);
    else await ref.set({ entityType: 'team', internalId: teamId, pseudoId: teamId, assignedAt: mark.retiredAt, ...mark });
    return 1;
}

// ---- PAPER-PROGRESS REDACTION ------------------------------------------

/**
 * paperProgress/{specId} holds per-student attendance, writing grades, and
 * the teacher's free-text note keyed by the SAME spec-format pseudonym the
 * cascade erases everywhere else:
 *
 *     students: [ "S001", … ]            (legacy docs may hold {id,name})
 *     weeks:    { W1: { "S001": { att, s1, s2, grade, note } } }
 *
 * The pseudonym sits in an array element and in map KEYS, so no
 * where(keyField, '==', value) can reach it — same treatment as teams:
 * never marked, redacted at purge, document kept (it is shared per class).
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
            if (!dryRun) await doc.ref.update(update);
            redacted++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { paperProgressRedacted: redacted };
}

// ---- ROLE-ROTATION REDACTION -------------------------------------------

/**
 * roleRotationHistory/{teamId}_w{week} docs (written by app.js role
 * coordination) carry a `roles` map of role → S### pseudonym. Map VALUES are
 * unreachable by the keyField cascade, so the withdrawing learner's entries
 * are deleted here at purge time; teammates' entries stay untouched.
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
            if (!dryRun) await doc.ref.update(update);
            redacted++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { roleRotationRedacted: redacted };
}

// ---- TEAM-SHARE REDACTION ----------------------------------------------

/**
 * `teamShares` is the fifth collection that the tagged cascade cannot
 * reach, and it was the one nobody had noticed.
 *
 * app.js writes `shares.<role> = { by: <pseudonym>, method: 'described_it', ... }`
 * on a doc keyed by team+scenario+location. The pseudonym is a NESTED MAP
 * VALUE, so `where('shares.navigator.by', '==', p)` cannot find it without a
 * composite index per role, and `purgeByRequestId` never sees the doc at all —
 * exactly the shape that earned roleRotationHistory and paperProgress their
 * own redactors.
 *
 * What survives without the redactor is role-granular rather than clue-granular:
 * `method` is the hardcoded literal 'described_it', so the residue is "role R
 * was shared at location L by S###", one doc per station the withdrawing
 * student shared at. That is still retained personal data on a collection the
 * rules make broadly readable, against the study's own erasure guarantee.
 *
 * The doc belongs to the TEAM, not the leaver, so only their own role entries
 * are deleted — a teammate's share at the same station is untouched.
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
            if (!dryRun) await doc.ref.update(update);
            redacted++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return { teamSharesRedacted: redacted };
}

// ---- FINALIZED-BY REDACTION --------------------------------------------

// The teammate who won the commit race may differ from the Recorder.
async function redactFinalizedBy(pseudonym, authUid) {
    return { finalizedByRedacted: await redactReportField('pendingSubmissions', 'finalizedBy', pseudonym, authUid) };
}

async function redactReportField(collection, field, ...values) {
    let total = 0;
    for (const value of new Set(values.filter(Boolean))) {
        total += await redactMatchingField(collection, field, value);
    }
    return total;
}

/**
 * A team report is recorded, and an undo logged, as an event in the session
 * of whichever teammate's device did it, naming the student who sent the
 * report in data.recorderStudentId. That event is the teammate's and stays;
 * the name in it goes. A marker replaces it rather than nothing: without one
 * the Grading card and the exports would read the teammate as the sender.
 */
async function redactReportEvents(pseudonym) {
    if (!pseudonym) return 0;
    // How long the student wrote, and when they pressed Send, go with the name.
    const writer = Object.fromEntries(WRITER_FIELDS.map((f) => [`data.${f}`, FieldValue.delete()]));
    let total = 0;
    // A held copy (keepTeamReport) goes back to `events` when its own request is cancelled.
    for (const collection of ['events', 'erasureHeld']) {
        total += await redactMatchingField(collection, 'data.recorderStudentId', pseudonym, 'erased', writer);
    }
    return total;
}

async function redactMatchingField(collection, field, value, to = FieldValue.delete(), more = {}) {
    let total = 0;
    let cursor = null;
    for (;;) {
        let q = db.collection(collection)
            .where(field, '==', value)
            .orderBy('__name__').limit(200);
        if (cursor) q = q.startAfter(cursor);
        const snap = await q.get();
        if (snap.empty) break;
        for (const doc of snap.docs) {
            if (!dryRun) await doc.ref.update({ [field]: to, ...more }, { lastUpdateTime: doc.updateTime });
            total++;
        }
        cursor = snap.docs[snap.docs.length - 1];
        if (snap.size < 200) break;
    }
    return total;
}

// ---- TOMBSTONE SCRUB ---------------------------------------------------

/**
 * deletedStudents/{uid} tombstones (written when a teacher removes a
 * student) carry the real name and email — the same identity class that put
 * `students` in UID_KEYED. The uid doc itself must SURVIVE erasure (it is
 * what blocks a re-registration), so the identity fields are deleted and
 * the tombstone kept, mirroring what the admin purge path already does.
 */
async function scrubDeletedStudentTombstone(authUid) {
    if (!authUid) return { tombstonesScrubbed: 0 };
    const ref = db.collection('deletedStudents').doc(authUid);
    const doc = await ref.get();
    if (!doc.exists) return { tombstonesScrubbed: 0 };
    if (doc.get('name') == null && doc.get('email') == null) return { tombstonesScrubbed: 0 };
    if (!dryRun) {
        await ref.update({ name: FieldValue.delete(), email: FieldValue.delete() });
    }
    return { tombstonesScrubbed: 1 };
}

// ---- CANCEL -----------------------------------------------------------

// Earlier runs could tag pendingSubmissions before reports became redaction-only.
async function unmarkRequest(requestId, collections = [...TAGGED_COLLECTIONS, 'pendingSubmissions']) {
    const counts = {};
    for (const collection of collections) {
        let total = 0;
        if (collection === 'erasureHeld') {
            const released = await releaseHeldReports(requestId);
            if (released) counts[collection] = released;
            continue;
        }
        for (;;) {
            const snap = await db.collection(collection)
                .where('_erasureRequestId', '==', requestId).limit(500).get();
            if (snap.empty) break;
            if (dryRun) { total += snap.size; break; }
            const batch = db.batch();
            snap.docs.forEach((d) => batch.update(d.ref, {
                _erasurePending: FieldValue.delete(),
                _erasureRequestId: FieldValue.delete(),
                _erasureMarkedAt: FieldValue.delete(),
            }));
            await batch.commit();
            total += snap.size;
            if (snap.size < 500) break;
        }
        if (total) counts[collection] = total;
    }
    return counts;
}

async function cancelRequest(requestId) {
    console.log(`[${dryRun ? 'DRY-RUN' : 'LIVE'}] CANCEL ${requestId} — un-marking tagged docs`);
    const counts = await unmarkRequest(requestId);
    console.log('  un-marked:', JSON.stringify(counts));
    if (!dryRun) {
        await db.collection('erasureAudit').doc(requestId).set({
            phase: 'cancelled', cancelCounts: counts,
            cancelledAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        await db.collection('deletionRequests').doc(requestId).update({
            status: 'cancelled',
            processedAt: FieldValue.serverTimestamp(),
            processedBy: 'process-deletion-requests.mjs',
        });
    }
    // The student's paper codes were followed from this request (followPaperCodes).
    const paper = await db.collection('deletionRequests').where('fromRequest', '==', requestId).limit(50).get();
    for (const doc of paper.docs) {
        if (['pending', 'approved', 'marked'].includes(doc.get('status'))) await cancelRequest(doc.id);
    }
}

// ---- AUTOMATIC REVIEW -------------------------------------------------
//
// Some requests prove themselves, and those are approved here, so a
// withdrawal waits on nobody remembering the hub. The rules pin `authUid`
// to the filer's own account, so these facts are the filer's, not claims:
//   - no pseudonym: only the filer's own uid-keyed documents are touched;
//   - the account holds the claim on that S### (studentIdClaims, created
//     with the reservation and never pointed at someone else's id);
//   - a teacher asks for the answers under a paper code, and every row under
//     it is that teacher's (paperCodeHeld).
// What neither confirms stays 'pending' for an admin. Knowing a pseudonym
// proves nothing: teammates see each other's (shared submissions, role
// rotation), provisional ids included, and a paper-arm P_ id is derived
// from class and name. Nor does research data written under it: any
// signed-in session, anonymous included, may write an event or a session
// naming any participantId with its own userId. That used to count as a
// proof, so two writes per S### approved the erasure of the whole cohort.
const FINAL_ID = /^S\d{3}$/;

/** The proof, null without one, or { held } with the reason that a paper code is not safe to erase. */
async function ownershipOf(data) {
    const pseudonym = typeof data.pseudonym === 'string' && data.pseudonym ? data.pseudonym : null;
    const authUid = typeof data.authUid === 'string' && data.authUid ? data.authUid : null;
    if (!pseudonym) return 'own-account-only';
    if (data.teacherUid && !data.fromRequest && !authUid && PAPER_CODE.test(pseudonym)) {
        const held = await paperCodeHeld(pseudonym, data.teacherUid);
        return held ? { held } : 'paper-code-of-teacher';
    }
    if (!authUid) return null;
    if (FINAL_ID.test(pseudonym)) {
        const claim = await db.collection('studentIdClaims').doc(authUid).get();
        if (claim.exists && claim.get('pseudoId') === pseudonym) return 'id-claim';
    }
    return null;
}

// Re-checked on every run until a decision is made.
async function autoReview() {
    const snap = await db.collection('deletionRequests')
        .where('status', '==', 'pending').limit(200).get();
    if (snap.empty) { console.log('[review] no pending requests.'); return; }
    let approved = 0;
    let held = 0;
    for (const reqDoc of snap.docs) {
        let reason = null;
        let paper = null;
        try {
            reason = await ownershipOf(reqDoc.data());
            if (reason && reason.held) [reason, paper] = [null, reason.held];
        } catch {
            console.error(`  request ${reqDoc.id}: ownership check failed`);
            held++;
            continue;
        }
        if (reason) approved++; else held++;
        if (dryRun) continue;
        const update = reason
            ? { status: 'approved', reviewedBy: 'auto', reviewedAt: FieldValue.serverTimestamp(),
                // What held it on an earlier day holds no more.
                lastError: FieldValue.delete(),
                autoReview: { verified: true, reason, checkedAt: FieldValue.serverTimestamp() } }
            : { autoReview: { verified: false, reason: 'not-confirmed', checkedAt: FieldValue.serverTimestamp() } };
        // As followPaperCodes stores it: the hub tells the admin from here.
        if (paper) {
            update.lastError = paper;
            update.autoReview.reason = paper;
        }
        try {
            // Only if nobody decided meanwhile: an admin's reject in the hub
            // must not be overwritten by a run that read the request earlier.
            await reqDoc.ref.update(update, { lastUpdateTime: reqDoc.updateTime });
        } catch {
            console.error(`  request ${reqDoc.id}: review update failed`);
        }
    }
    console.log(`[review] ${approved} approved automatically, ${held} left for an admin` +
        (dryRun ? ' (DRY-RUN: nothing written)' : '') + '.');
}

// ---- ENTRY ------------------------------------------------------------

// Approved requests only. A 'pending' request has not been confirmed yet
// and is never touched here (see the header). Selecting on 'approved' also
// means a flood of forged pending requests cannot crowd a real one out of
// the batch: only autoReview or an admin can put a request in this set.
async function markApproved() {
    const done = new Set();
    // The second pass takes the paper codes that the first one followed (followPaperCodes).
    for (const pass of [1, 2]) {
        const snap = await db.collection('deletionRequests')
            .where('status', '==', 'approved').limit(50).get();
        const docs = snap.docs.filter((d) => !done.has(d.id));
        if (!docs.length) { if (pass === 1) console.log('[mark] no approved requests.'); return; }
        console.log(`[mark] ${docs.length} approved request(s).`);
        for (const reqDoc of docs) {
            done.add(reqDoc.id);
            try {
                await markRequest(reqDoc);
            } catch {
                console.error(`  MARK INCOMPLETE for ${reqDoc.id} — leaving it approved for retry`);
                if (!dryRun) {
                    // A failed acknowledgement can follow a successful mark. Keep its status.
                    await reqDoc.ref.update({
                        lastAttemptAt: FieldValue.serverTimestamp(),
                        attempts: FieldValue.increment(1),
                    });
                }
            }
        }
    }
}

function requestedMillis(data) {
    const ts = data.requestedAt;
    if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
    const iso = Date.parse(data.requestedAtIso || '');
    return Number.isFinite(iso) ? iso : null;
}

// Requests still waiting for an admin's review. Returns the number overdue
// (waiting longer than REVIEW_ALERT_DAYS); main() turns that into a failing
// exit code so the scheduled workflow goes red and GitHub emails the owner.
async function checkReview() {
    const snap = await db.collection('deletionRequests')
        .where('status', '==', 'pending').limit(1000).get();
    const cutoff = Date.now() - REVIEW_ALERT_DAYS * 24 * 60 * 60 * 1000;
    const overdue = snap.docs.filter((d) => {
        const ms = requestedMillis(d.data());
        return ms === null || ms <= cutoff;
    });
    console.log(`[review] ${snap.size} request(s) the automatic review could not confirm,` +
        ` waiting for an admin in the hub (Admin → Erasure requests).`);
    if (overdue.length) {
        console.error(`[review] ${overdue.length} of them waited more than ${REVIEW_ALERT_DAYS} day(s):`,
            overdue.map((d) => d.id).join(', '));
        console.error('[review] GDPR allows one month from the request. Approve or reject them in the hub.');
    }
    return overdue.length;
}

async function main() {
    console.log(`[erasure] grace window = ${GRACE_DAYS} day(s)${dryRun ? ' (DRY-RUN)' : ''}`);
    if (cancelId) { await cancelRequest(cancelId); }
    else if (doPurge) {
        await purgeExpired();
        await unlinkFinishedErasures();
    }
    else if (doCheckReview) {
        if (await checkReview()) process.exitCode = 3;
    }
    else { await autoReview(); await markApproved(); }
    console.log('[erasure] done.');
}

main().catch((err) => {
    console.error('[erasure] processing failed', Number.isInteger(err && err.code) ? err.code : '');
    process.exit(1);
});
