/**
 * team-record.mjs — what stays of a team's report when the student whose
 * phone recorded it has their data deleted.
 *
 * A report is written by a team and reaches `events` once, from one phone of
 * it, under that phone's student and session. The report is the team's: it
 * stays in Grading and in the grade file, with its text, its automatic mark and
 * its hand grade (the consent text promises it, consent.rights.grades). So the
 * erasure rewrites the report's event as the team's own record, under the same
 * document id (gradingDecisions is keyed by it), and gives it a session of the
 * team, because Grading and the dashboard find a report through its session.
 *
 * Both are built from lists of the fields that may stay. A field that is not
 * named here does not: no code, no account, no name, no session of the student,
 * nothing that measures one person.
 *
 * Pure functions, used by the erasure job (process-deletion-requests.mjs) and
 * by the backups (backup-lib.mjs), which must come to the same record.
 */
import { createHash } from 'node:crypto';

/** The report itself, and the automatic check that Grading joins to it. */
const REPORT_TYPES = ['writing_submission', 'cases_info_integration_validation', 'cases_integration_validation'];

const EVENT_FIELDS = ['eventId', 'eventType', 'timestamp', 'savedAt', 'syncedAt', 'teacherUid', 'classSessionId', 'teamId'];
const DATA_FIELDS = [
    'locationIndex', 'teamId', 'pendingSubmissionId', 'finalizedVia',
    // The text and what is counted in it.
    'responseText', 'userText', 'responseLength', 'wordCount', 'uniqueWords', 'avgWordLength', 'typeTokenRatio',
    'professionalVocabCount', 'professionalVocabRatio', 'professionalTermsUsed',
    // The automatic mark (cases-framework.js).
    'score', 'graded', 'unvalidated', 'guarded', 'answerMatchVersion', 'factualCorrect', 'factualTotal',
    'openEarned', 'openTotal', 'integrationMatched', 'integrationTotal', 'matchedCount', 'totalRequired',
    'missingElements',
];
/** The writer's own: they stay only where the writer is a teammate. */
export const WRITER_FIELDS = ['timeSpentSeconds', 'recorderSubmittedAtMs'];
const SESSION_FIELDS = ['teamId', 'teamName', 'scenarioId', 'classId', 'className', 'classCode', 'teacherUid', 'condition', 'weekNumber'];

const pick = (from, keys) => Object.fromEntries(keys
    .filter((k) => from[k] !== undefined && from[k] !== null).map((k) => [k, from[k]]));

export const isTeamReport = (event) =>
    !!event && REPORT_TYPES.includes(event.eventType) && typeof event.sessionId === 'string' && !!event.sessionId;

export const teamIdOf = (event) => event.teamId || (event.data && event.data.teamId) || null;

/**
 * The id of the team's session that takes the place of a student's. The same
 * one every time, so a run that stopped half way finds it again, and one-way,
 * so it does not lead back to the student's session.
 */
export const teamSessionId = (sessionId) =>
    'teamrecord_' + createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 24);

/**
 * The team's session in place of a student's, or null when neither the session
 * nor the report names a team: a report handed in alone is that student's.
 * It starts and ends at the full hour, for the lists that go by date: the
 * minute is when the student came and went.
 */
export function teamSession(sessionId, session, teamId) {
    if (!session) return null;
    const own = pick(session, SESSION_FIELDS);
    if (!own.teamId && teamId) own.teamId = teamId;
    if (!own.teamId && (!own.teamName || own.teamName === 'Unknown Team')) return null;
    const hour = /^\d{4}-\d\d-\d\dT\d\d:/.test(session.startTime) ? session.startTime.slice(0, 13) + ':00:00.000Z' : null;
    return { ...own, sessionId: teamSessionId(sessionId), ...(hour ? { startTime: hour, endTime: hour } : {}), teamRecord: true };
}

/**
 * What a report and its team's document (or null) say of a session that is
 * gone, for teamSession above. The story stands in the id of the sent report,
 * `<team>__<story>__loc<n>` (js/session-lock.js).
 */
export function sessionOfReport(event, team) {
    const own = event.teacherUid || null;
    const owner = team && team.createdBy !== 'teacher' ? team.createdBy : null;
    // A team id can be another teacher's too, where a team never reached the cloud.
    const known = team && (!own || !owner || owner === own) ? team : {};
    const sent = String((event.data && event.data.pendingSubmissionId) || '').split('__');
    return {
        teamId: teamIdOf(event), teamName: known.name, classId: known.classId, condition: known.condition,
        teacherUid: own || owner, scenarioId: sent.length > 2 ? sent[sent.length - 2] : null, startTime: event.timestamp,
    };
}

/** The report's event as the team's own record. `leavers` holds the codes of those who go. */
export function teamReport(event, leavers) {
    const data = event.data && typeof event.data === 'object' ? event.data : {};
    const writer = data.recorderStudentId;
    const teammate = typeof writer === 'string' && writer && writer !== 'erased' && !leavers.has(writer);
    return {
        ...pick(event, EVENT_FIELDS),
        sessionId: teamSessionId(event.sessionId),
        teamRecord: true,
        data: {
            ...pick(data, DATA_FIELDS),
            ...(teammate ? pick(data, WRITER_FIELDS) : {}),
            // The marker an erased writer leaves on a teammate's event too.
            ...(event.eventType === 'writing_submission' ? { recorderStudentId: teammate ? writer : 'erased' } : {}),
        },
    };
}
