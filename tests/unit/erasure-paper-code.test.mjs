/**
 * The answers that a student of a paper class gave at the shared computer.
 *
 * They stand under a P_ code made from the class and the typed name, with no
 * account, so nothing could delete them on request. Two ways do now, both in
 * scripts/process-deletion-requests.mjs:
 *   - a student who signed in and asks for their data to be deleted takes along
 *     the code that their own questionnaires name (followPaperCodes);
 *   - a teacher asks for the code of a student of a paper class, and the daily
 *     review approves it when every row under it is that teacher's (ownershipOf).
 * Two students can type the same name, so what is not certain is left for an
 * admin, with the reason, and the student's own part does not wait for it.
 *
 * BEHAVIOURAL: the job's own code runs on a Firestore of plain objects.
 *
 * Fails against the unmodified tree: 13 of 16 (the dry run, and the two in which a
 * teacher's request has to wait, pass).
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { processor } from './erasure-job.mjs';
import { completedErasures, eraseRecords } from '../../scripts/backup-lib.mjs';

const CODE = 'P_12ab34cd';
const T = 'teacherA';
const kiosk = (over = {}) => ({ studentId: CODE, teacherUid: T, timestamp: '2026-11-02T09:00:00.000Z', ...over });
const wave = (studentId, over = {}) => ({ studentId, teacherUid: T, timepoint: 'T1', paperStudentId: CODE, ...over });

/** S001 signed in once and answered at the shared computer; S002 and P_99… are others of the class. */
const lesson = (over = {}) => ({
    questionnaires: {
        q_app: wave('S001'), q_kiosk: kiosk({ timepoint: 'T2' }),
        q_mate: { studentId: 'S002', teacherUid: T, timepoint: 'T1' },
        ...over.questionnaires,
    },
    paper_micro_surveys: {
        m1: kiosk(), m2: kiosk(), m_mate: kiosk({ studentId: 'P_99999999' }),
        ...over.surveys,
    },
    pseudonymised_ids: {
        student_P_12ab34cd: { pseudoId: CODE, entityType: 'student' }, student_P_99999999: { pseudoId: 'P_99999999' },
    },
    paperProgress: {
        c: { teacherUid: T, students: ['S001', 'S002', CODE], weeks: { W1: { S001: { att: 1 }, S002: { att: 1 }, [CODE]: { grade: '15' } } } },
    },
    studentIdClaims: { u1: { pseudoId: 'S001' } },
    ...over.docs,
});
const ASK = { pseudonym: 'S001', authUid: 'u1', requestedAt: 'the day of the request', requestedAtIso: '2026-12-20T09:00:00.000Z' };
const copy = (v) => structuredClone(v);
const child = (docs) => docs.deletionRequests['req-paper-1'];
const tagged = (docs) => Object.entries(docs).flatMap(([name, rows]) =>
    Object.entries(rows).filter(([, d]) => d._erasurePending).map(([id]) => `${name}/${id}`)).sort();

/** What must be left once S001 and the code are gone. */
function assertOnlyMatesLeft(docs) {
    assert.deepEqual(Object.keys(docs.questionnaires), ['q_mate']);
    assert.deepEqual(Object.keys(docs.paper_micro_surveys), ['m_mate']);
    assert.deepEqual(Object.keys(docs.pseudonymised_ids), ['student_P_99999999']);
    assert.deepEqual(docs.paperProgress.c.students, ['S002']);
    assert.deepEqual(Object.keys(docs.paperProgress.c.weeks.W1), ['S002']);
}

test('a student who leaves takes along the answers they gave at the shared computer', async () => {
    const docs = lesson();
    const h = processor(ASK, docs);
    await h.run();
    // Both start their week in the same run.
    assert.equal(h.req.status, 'marked');
    assert.deepEqual({ ...child(docs), autoReview: 0, purgeAfter: 0 }, {
        pseudonym: CODE, authUid: null, fromRequest: 'req', source: 'paper-code', teacherUid: T,
        requestedAt: ASK.requestedAt, requestedAtIso: ASK.requestedAtIso,
        status: 'marked', reviewedBy: 'auto', reviewedAt: 'now', autoReview: 0,
        markedAt: 'now', purgeAfter: 0, processedBy: 'process-deletion-requests.mjs',
    });
    assert.deepEqual(tagged(docs), ['paper_micro_surveys/m1', 'paper_micro_surveys/m2',
        'pseudonymised_ids/student_P_12ab34cd', 'questionnaires/q_app', 'questionnaires/q_kiosk', 'studentIdClaims/u1']);
    assert.equal(await h.purge(), 2);
    assertOnlyMatesLeft(docs);
    assert.equal(child(docs).status, 'done');
    assert.ok(!JSON.stringify(docs.deletionRequests).includes(CODE));
    assert.equal(docs.erasureAudit['req-paper-1'].phase, 'purged', 'the backups apply it from here');
    // The log is public to everybody who can see the workflow's runs.
    assert.doesNotMatch(h.logs.join('\n'), /P_12ab34cd|S001|teacherA|u1\b/);
});

const HELD = {
    'the answers under it are of two teachers': [
        { surveys: { x: kiosk({ teacherUid: 'teacherB' }) } }, 'Paper code matches multiple teacher scopes'],
    'one answer under it names no teacher': [
        { surveys: { x: kiosk({ teacherUid: undefined }) } }, 'Paper code matches multiple teacher scopes'],
    'all the answers under it are of another teacher': [
        { surveys: { m1: kiosk({ teacherUid: 'teacherB' }), m2: kiosk({ teacherUid: 'teacherB' }) },
            questionnaires: { q_kiosk: kiosk({ teacherUid: 'teacherB' }) } }, 'Paper code matches multiple teacher scopes'],
    'a classmate\'s questionnaire names it as well': [
        { questionnaires: { x: wave('S002') } }, 'Paper code named by another student'],
    'the student\'s questionnaire names no teacher': [
        { questionnaires: { q_app: wave('S001', { teacherUid: undefined }) } }, 'Paper code named without a teacher'],
};
for (const [why, [over, reason]] of Object.entries(HELD)) {
    test(`the code is left for an admin when ${why}, and the student's own part goes`, async () => {
        const docs = lesson(over);
        const before = copy(docs.paper_micro_surveys);
        const h = processor(ASK, docs);
        await h.run();
        await h.review();
        await h.run();
        assert.equal(h.req.status, 'marked');
        assert.equal(child(docs).status, 'pending');
        assert.equal(child(docs).lastError, reason);
        assert.equal(child(docs).autoReview.verified, false);
        assert.equal(await h.purge(), 1);
        assert.deepEqual(docs.paper_micro_surveys, before);
        assert.ok(docs.questionnaires.q_kiosk);
        assert.ok(!docs.questionnaires.q_app);
        assert.equal(Object.keys(docs.deletionRequests).length, 2, 'asked once');
    });
}

test('an admin who knows whose the answers are approves, and they go', async () => {
    const docs = lesson({ questionnaires: { x: wave('S002') } });
    const h = processor(ASK, docs);
    await h.run();
    await h.purge();
    Object.assign(child(docs), { status: 'approved', reviewedBy: 'adminUid' });
    await h.run();
    assert.equal(child(docs).status, 'marked');
    await h.purge();
    assert.deepEqual(Object.keys(docs.paper_micro_surveys), ['m_mate']);
    assert.deepEqual(docs.questionnaires.x, { studentId: 'S002', teacherUid: T, timepoint: 'T1' },
        'the classmate keeps the questionnaire, without a code whose answers went');
});

test('the student\'s own earlier code is no other student', async () => {
    const docs = lesson({ questionnaires: { early: wave('S001-k3f9x2q') } });
    docs.deletionRequests = { early: { pseudonym: 'S001-k3f9x2q', authUid: 'u1', status: 'approved' } };
    const h = processor(ASK, docs);
    await h.run();
    assert.equal(child(docs).status, 'marked');
    // Not on the word of a request that nobody approved: it can name a classmate.
    const forged = lesson({ questionnaires: { mate: wave('S002') } });
    forged.deletionRequests = { forged: { pseudonym: 'S002', authUid: 'u1', status: 'pending' } };
    await processor(ASK, forged).run();
    assert.equal(child(forged).status, 'pending');
});

test('a classmate who names the code during the week of grace keeps the answers', async () => {
    const docs = lesson();
    const h = processor(ASK, docs);
    await h.run();
    docs.questionnaires.x = wave('S002');
    await h.purge();
    assert.equal(h.req.status, 'done');
    assert.equal(child(docs).status, 'pending');
    assert.equal(child(docs).lastError, 'Paper code named by another student');
    assert.deepEqual(tagged(docs), [], 'they show in the class\'s data again');
    assert.equal(docs.paper_micro_surveys.m1.studentId, CODE);
});

test('a cancel brings both back, and one that stopped half way can be repeated', async () => {
    const start = lesson();
    for (let stopAt = 0; ; stopAt++) {
        const docs = copy(start);
        let writes = -Infinity;
        const h = processor(ASK, docs, false, () => { if (writes++ === stopAt) throw new Error('the line went down'); });
        await h.run();
        writes = 0;
        let stopped = false;
        try { await h.cancel(); } catch { stopped = true; }
        writes = -Infinity;
        await h.cancel();
        for (const name of Object.keys(start)) assert.deepEqual(docs[name], start[name], `${name}, stopped at write ${stopAt}`);
        assert.equal(child(docs).status, 'cancelled');
        assert.equal(await h.purge(), 0);
        if (!stopped) break;
    }
});

test('a run that stops at any write is finished by the next one, with nothing of a classmate gone', async () => {
    let stops = 0;
    for (let stopAt = 0; ; stopAt++) {
        const docs = lesson();
        let writes = 0;
        const h = processor(ASK, docs, false, () => { if (writes++ === stopAt) throw new Error('the line went down'); });
        const step = async (f) => { try { await f(); } catch { /* the workflow runs again tomorrow */ } };
        await step(h.run); await step(h.run);
        await step(h.purge); await step(h.run); await step(h.purge); await step(h.purge);
        assertOnlyMatesLeft(docs);
        assert.equal(Object.keys(docs.deletionRequests).length, 2, `one request for the code, stopped at write ${stopAt}`);
        for (const r of Object.values(docs.deletionRequests)) assert.equal(r.status, 'done', `stopped at write ${stopAt}`);
        if (writes <= stopAt) break;
        stops++;
    }
    assert.ok(stops > 15, 'every write was tried');
});

test('a dry run changes nothing', async () => {
    const docs = lesson();
    const before = copy(docs);
    await processor(ASK, docs, true).run();
    for (const name of Object.keys(before)) assert.deepEqual(docs[name], before[name]);
    assert.deepEqual(Object.keys(docs.deletionRequests), ['req']);
});

// ─── The teacher's request ─────────────────────────────────────────────────

const TEACHER_ASK = { pseudonym: CODE, authUid: null, teacherUid: T, status: 'pending', source: 'hub-paper-answers' };

test('a teacher\'s request goes by itself when every answer under the code is theirs', async () => {
    const docs = lesson();
    const h = processor(TEACHER_ASK, docs);
    await h.review();
    assert.equal(h.req.status, 'approved');
    assert.equal(h.req.autoReview.reason, 'paper-code-of-teacher');
    await h.run();
    assert.equal(h.req.status, 'marked');
    assert.equal(await h.purge(), 1);
    assert.deepEqual(Object.keys(docs.paper_micro_surveys), ['m_mate']);
    assert.deepEqual(docs.questionnaires, {
        q_app: { studentId: 'S001', teacherUid: T, timepoint: 'T1' },
        q_mate: { studentId: 'S002', teacherUid: T, timepoint: 'T1' },
    }, 'what a student sent from their own account stays, and names the code no more');
    assert.deepEqual(docs.paperProgress.c.students, ['S001', 'S002']);
});

test('a teacher\'s request waits for an admin when one row under the code is not theirs', async () => {
    const foreign = {
        surveys: { surveys: { x: kiosk({ teacherUid: 'teacherB' }) } },
        unowned: { surveys: { x: kiosk({ teacherUid: undefined }) } },
        questionnaire: { questionnaires: { x: kiosk({ teacherUid: 'teacherB' }) } },
        named: { questionnaires: { x: wave('S777', { teacherUid: 'teacherB' }) } },
        help: { docs: { 'help-requests': { x: kiosk({ teacherUid: 'teacherB' }) } } },
        event: { docs: { events: { x: { participantId: CODE, teacherUid: 'teacherB' } } } },
    };
    for (const [what, over] of Object.entries(foreign)) {
        const docs = lesson(over);
        const before = copy(docs);
        const h = processor(TEACHER_ASK, docs);
        await h.review();
        await h.run();
        assert.equal(h.req.status, 'pending', what);
        assert.equal(h.req.autoReview.verified, false, what);
        assert.equal(h.req.autoReview.reason, 'Paper code matches multiple teacher scopes', what);
        assert.equal(h.req.lastError, 'Paper code matches multiple teacher scopes', what);
        for (const name of Object.keys(before)) assert.deepEqual(docs[name], before[name], `${what}: ${name}`);
    }
});

test('the reason goes from the request once it holds no more', async () => {
    const docs = lesson({ surveys: { x: kiosk({ teacherUid: 'teacherB' }) } });
    const h = processor(TEACHER_ASK, docs);
    await h.review();
    assert.equal(h.req.lastError, 'Paper code matches multiple teacher scopes');
    delete docs.paper_micro_surveys.x;
    await h.review();
    assert.equal(h.req.status, 'approved');
    assert.equal(h.req.autoReview.reason, 'paper-code-of-teacher');
    assert.ok(!('lastError' in h.req));
});

test('another teacher\'s student who answers under the code in the week of grace keeps the answers', async () => {
    const docs = lesson();
    const h = processor(TEACHER_ASK, docs);
    await h.review();
    await h.run();
    docs.questionnaires.x = wave('S777', { teacherUid: 'teacherB' });
    assert.equal(await h.purge(), 0);
    assert.equal(h.req.status, 'pending');
    assert.deepEqual(tagged(docs), []);
    await h.review();
    assert.equal(h.req.status, 'pending');
});

// ─── The backups ───────────────────────────────────────────────────────────

test('the backups lose the same answers, and keep what the name answers later', () => {
    const purgedAt = { toMillis: () => Date.parse('2026-12-28T03:15:00.000Z') };
    const erasures = completedErasures([
        { id: 'req', phase: 'purged', pseudonym: 'S001', authUid: 'u1', purgedAt },
        { id: 'req-paper-1', phase: 'purged', pseudonym: CODE, authUid: null, purgedAt },
    ]);
    const docs = lesson({
        questionnaires: { x: wave('S002') }, surveys: { later: kiosk({ timestamp: '2027-01-12T09:00:00.000Z' }) },
    });
    const { records } = eraseRecords(Object.entries(docs).flatMap(([name, rows]) =>
        Object.entries(rows).map(([id, d]) => ({ p: `${name}/${id}`, d }))), erasures);
    const left = Object.fromEntries(records.map((r) => [r.p, r.d]));
    assert.deepEqual(Object.keys(left).filter((p) => /^(questionnaires|paper_)/.test(p)),
        ['questionnaires/q_mate', 'questionnaires/x', 'paper_micro_surveys/m_mate', 'paper_micro_surveys/later']);
    assert.deepEqual(left['questionnaires/x'], { studentId: 'S002', teacherUid: T, timepoint: 'T1' });
    assert.deepEqual(left['paperProgress/c'].students, ['S002']);
});
