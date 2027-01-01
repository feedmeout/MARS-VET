/**
 * A team's report outlives the student whose phone recorded it.
 *
 * A report counts in Grading and in the grade file through one event, under the
 * student and the session of the phone that sent it. The erasure hid that event
 * with the student's other rows and deleted it a week later: the report left
 * Grading, and the teammates' automatic marks fell with it, which the consent
 * text rules out (consent.rights.grades). The job now rewrites the event as the
 * team's own record (scripts/team-record.mjs), under the same document id.
 *
 * Run here: the real job on a Firestore of plain objects, the hub's real
 * Grading loader and the dashboard's real marks on what it leaves, and the
 * backups' own pass over the same documents.
 *
 * Fails without the change: the report is gone from the mark on.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, repoSource, fn, withMV } from './source.mjs';
import { processor } from './erasure-job.mjs';
import { completedErasures, eraseRecords, teamReportSessions } from '../../scripts/backup-lib.mjs';

const T = 'teacher-uid';
const TEXT = 'The compressor short cycles because the condenser coil is dirty.';

/** One lesson of a team of three, S001 the one who leaves, and a team beside it. */
function lesson() {
    let n = 0;
    const session = (participantId, more = {}) => ({
        participantId, userId: 'u-' + participantId, teacherUid: T, teamId: 'T001', teamName: 'Rovers', role: 'recorder',
        scenarioId: 'hvac-refrigeration-01', classId: 'C01', className: 'HVAC 2B', classCode: 'MARS-1', condition: 'AR_ASYMMETRIC',
        weekNumber: 1, device: { phone: 'model' }, startTime: '2026-11-20T09:03:11.000Z', endTime: '2026-11-20T09:41:09.000Z',
        lastActivityAt: '2026-11-20T09:41:09.000Z', ...more,
    });
    const event = (sessionId, participantId, eventType, data, more = {}) => ({
        eventId: `evt_1795167000000_${n++}`, sessionId, participantId, userId: 'u-' + participantId,
        teacherUid: T, classSessionId: 'session_1', teamId: 'T001', eventType, timestamp: `2026-11-20T09:3${data.locationIndex ?? 5}:00.000Z`, data, ...more,
    });
    const report = (sessionId, participantId, locationIndex, recorderStudentId, more) => event(sessionId, participantId, 'writing_submission', {
        locationIndex, responseText: TEXT, userText: TEXT, responseLength: TEXT.length, wordCount: 120, timeSpentSeconds: 431,
        recorderSubmittedAtMs: 1795167000000, typeTokenRatio: 0.9, professionalTermsUsed: ['condenser'], recorderStudentId, teamId: 'T001',
        pendingSubmissionId: `T001__hvac-refrigeration-01__loc${locationIndex}`, finalizedVia: 'pending-window',
    }, more);
    const alone = report('sess_alone', 'S001', 0, null, { teamId: null });
    delete alone.data.teamId;
    delete alone.data.pendingSubmissionId;
    return {
        classSessions: { c: { className: 'HVAC 2B', teacherId: T, classCode: 'MARS-1' } },
        sessions: {
            sess_1: session('S001'), sess_2: session('S002', { role: 'critic' }), sess_3: session('S003', { role: 'narrator' }),
            sess_9: session('S009', { teamId: 'T002', teamName: 'Harbour' }),
            sess_alone: session('S001', { teamId: null, teamName: 'Unknown Team' }),
        },
        events: {
            // Both stations of the team went through the phone of S001: the
            // first is their own report, the second one that S002 wrote.
            first: report('sess_1', 'S001', 0, 'S001'),
            second: report('sess_1', 'S001', 1, 'S002'),
            check: event('sess_1', 'S001', 'cases_info_integration_validation', { locationIndex: 0, score: 0.75, graded: 'answers', factualCorrect: 3, factualTotal: 4 }),
            tap: event('sess_1', 'S001', 'hotspot_tap', { hotspotId: 'h1' }),
            typing: event('sess_1', 'S001', 'text_change', { locationIndex: 0 }),
            mate: event('sess_2', 'S002', 'hotspot_tap', { hotspotId: 'h2' }),
            other: report('sess_9', 'S009', 0, 'S009', { teamId: 'T002', timestamp: '2026-11-20T09:33:00.000Z' }),
            alone,
        },
        gradingDecisions: { first: { graded: true, grade: '17/20', feedback: 'Well argued.', teacherUid: T } },
    };
}
const REQUEST = { pseudonym: 'S001', authUid: 'u-S001' };
const pending = (d) => d._erasurePending === true;

/** Grading as the teacher sees it: every card of the class, with the hub's own loader. */
async function grading(docs) {
    const rows = (name, filters) => Object.entries(docs[name] || {})
        .filter(([, d]) => filters.every(([f, op, v]) => op === '==' ? d[f] === v : op === 'in' && v.includes(d[f])))
        .map(([id, d]) => ({ id, exists: true, data: () => structuredClone(d) }));
    const query = (name, filters = []) => ({
        where: (f, op, v) => query(name, [...filters, [f, op, v]]), orderBy: () => query(name, filters), limit: () => query(name, filters),
        get: async () => ({ metadata: { fromCache: false }, docs: rows(name, filters) }),
    });
    const els = { 'mc-pending-submissions': { innerHTML: '' }, 'mc-graded-submissions': { innerHTML: '' } };
    const AppState = { getSelectedClassName: () => 'HVAC 2B', getSelectedClassSpecId: () => 'C01' };
    const ctx = {
        console: { log() {}, warn() {}, error() {} }, document: { getElementById: (id) => els[id] || null },
        AppState, db: { collection: (name) => query(name) }, firebase: { firestore: {} },
        hubT: (k, f) => f, mcRenderAnswerMirror: (t) => t, mcScenarioDisplayName: (id) => id, mcGradingStudentName: (id) => id,
        window: { AppState, currentTeacher: { uid: T }, MarsErasure: { keep: (d) => d.filter((x) => !pending(x.data())) } },
    };
    withMV(vm.createContext(ctx));
    const HUB = hubSource();
    const decl = HUB.slice(HUB.indexOf('let _mcGradingReads = null;'), HUB.indexOf('async function mcLoadPendingSubmissions() {'));
    const escapeFn = HUB.match(/function mcV2Escape\(s\) \{[\s\S]*?\n {8}\}/)[0];
    vm.runInContext(`let _mcGradingLoadGen = 0;\n${decl}\n${escapeFn}\n${fn(HUB, 'mcLoadPendingSubmissions')}\nthis.run = mcLoadPendingSubmissions;`, ctx);
    await ctx.run();
    return { toGrade: els['mc-pending-submissions'].innerHTML, graded: els['mc-graded-submissions'].innerHTML };
}
/**
 * The teams' cards as text, without who sent them: that is the one thing that
 * goes. The card of a report handed in alone goes whole.
 */
const cards = async (docs) => Object.entries(await grading(docs)).flatMap(([list, html]) =>
    html.replace(/<!--[\s\S]*?-->/g, '').split('mc-grade-card').slice(1)
        .map((card) => `${list}: ${card.replace(/^[^>]*>|<[^>]*(>|$)/g, ' ').replace(/\s+/g, ' ').replaceAll('S001', 'Unknown')}`))
    .filter((card) => !card.includes('Team (unnamed)'));

/** The parts of the automatic mark that rest on the reports. */
const marks = (() => {
    const TD = repoSource('ar-app/js/pages/analytics-dashboard/controller.js');
    const parts = ['calculateGreekGrade', 'wordCountForSubmission', 'dashboardTeamKey', 'teamCodeWhereNeeded', 'newestReports',
        'stationsPerScenario', 'isStudentAction', 'computeTeamGradeMetrics'].map((n) => fn(TD, n)).join('\n');
    const compute = new Function('window', `${parts}; return computeTeamGradeMetrics;`)({ ResearchConfig: { STATIONS_PER_SESSION: 2 } });
    return (docs) => {
        const events = Object.values(docs.events).filter((e) => !pending(e));
        const all = Object.entries(docs.sessions).filter(([, s]) => !pending(s) && s.teamId)
            .map(([id, s]) => ({ session: s, events: events.filter((e) => e.sessionId === id) }));
        return Object.fromEntries(compute(all).map((m) => [m.teamName,
            { reports: m.submissionCount, completion: m.completionPct, writing: m.writingScore, sessions: m.sessionCount }]));
    };
})();

/** Everything of the team's record, for a look at what it must not hold. */
const recordsOf = (docs) => JSON.stringify([
    ...Object.entries(docs.events).filter(([, d]) => !d.participantId && !d.userId),
    ...Object.entries(docs.sessions).filter(([, d]) => !d.participantId),
]);
const nothingOfTheLeaver = (docs) => {
    const text = recordsOf(docs);
    for (const trace of ['S001', 'u-S001', 'sess_1', '09:03:11', '09:41:09', 'model', 'hotspot', 'text_change', '"role"', 'device']) {
        assert.ok(!text.includes(trace), `the team's record holds ${trace}`);
    }
};

test('the reports stay in Grading and in the marks, to the digit, from the mark on and after the purge', async () => {
    const docs = lesson();
    const before = { cards: await cards(docs), marks: marks(docs) };
    assert.equal(before.cards.length, 3);
    assert.match(before.cards.find((c) => c.startsWith('graded')), /17\/20.*Rovers|Rovers.*17\/20/);
    assert.match(before.cards.join(), /Auto-grade suggestion: 75\/100/);
    assert.equal(before.marks.Rovers.completion, 100);

    const h = processor(REQUEST, docs);
    await h.mark();
    assert.equal(h.req.status, 'marked');
    for (const phase of ['the days of grace', 'after the purge']) {
        if (phase === 'after the purge') { await h.purge(); assert.equal(h.req.status, 'done'); }
        assert.deepEqual(await cards(docs), before.cards, phase);
        // The visits of the student go; the team's record of the report is not one.
        assert.deepEqual(marks(docs), { ...before.marks, Rovers: { ...before.marks.Rovers, sessions: 2 } }, phase);
        nothingOfTheLeaver(docs);
    }
    // Nothing of S001 is left anywhere, and nobody else lost anything.
    assert.doesNotMatch(JSON.stringify([docs.events, docs.sessions, docs.erasureHeld]), /S001|sess_1"|sess_alone/);
    const was = lesson();
    for (const id of ['mate', 'other']) assert.deepEqual(docs.events[id], was.events[id]);
    for (const id of ['sess_2', 'sess_3', 'sess_9']) assert.deepEqual(docs.sessions[id], was.sessions[id]);
    assert.deepEqual(docs.gradingDecisions, was.gradingDecisions);
});

// The report keeps the check of its own sender. A teammate's older draft, handed in
// by the lesson's end, has a check of its own and a later time: without the leaver's
// code the suggestion fell back to that one. Fails without the change: 1 of 1.
test('the suggested mark stays that of the report the leaver sent, whichever phone recorded it', async () => {
    for (const phone of ['sess_1', 'sess_2']) {
        const docs = lesson();
        docs.events.lateCheck = { ...structuredClone(docs.events.check), eventId: 'evt_1795167000000_99', sessionId: 'sess_2', participantId: 'S002', userId: 'u-S002',
            timestamp: '2026-11-20T09:39:00.000Z', data: { ...docs.events.check.data, score: 0.25, factualCorrect: 1 } };
        if (phone === 'sess_2') Object.assign(docs.events.first, { sessionId: 'sess_2', participantId: 'S002', userId: 'u-S002' });
        delete docs.gradingDecisions.first;   // not graded yet: the suggestion is shown
        const suggested = async () => (await cards(docs)).filter((c) => /Rovers/.test(c)).map((c) => (c.match(/suggestion: (\d+)\/100/) || [])[1]).filter(Boolean);
        assert.deepEqual(await suggested(), ['75'], phone);
        const h = processor(REQUEST, docs);
        await h.mark();
        assert.deepEqual(await suggested(), ['75'], phone + ', the days of grace');
        await h.purge();
        assert.deepEqual(await suggested(), ['75'], phone + ', after the purge');
    }
});

test('the student’s own measures go; a teammate who wrote the report keeps theirs', async () => {
    const docs = lesson();
    await processor(REQUEST, docs).mark();
    assert.equal(docs.events.first.data.recorderStudentId, 'erased');
    assert.equal(docs.events.first.data.timeSpentSeconds, undefined);
    assert.equal(docs.events.first.data.recorderSubmittedAtMs, undefined);
    assert.equal(docs.events.second.data.recorderStudentId, 'S002');
    assert.equal(docs.events.second.data.timeSpentSeconds, 431);
    assert.equal(docs.events.first.data.responseText, TEXT);
    // The mirror: a report that S001 wrote and a teammate's phone recorded.
    const other = lesson();
    Object.assign(other.events.first, { participantId: 'S002', userId: 'u-S002', sessionId: 'sess_2' });
    const h = processor(REQUEST, other);
    await h.mark();
    await h.purge();
    assert.deepEqual([other.events.first.participantId, other.events.first.data.recorderStudentId], ['S002', 'erased']);
    assert.equal(other.events.first.data.timeSpentSeconds, undefined, 'how long S001 wrote is theirs');
});

test('a cancelled erasure puts everything back as it was, with no second report', async () => {
    const docs = lesson();
    const h = processor(REQUEST, docs);
    await h.mark();
    await h.cancel();
    const was = lesson();
    assert.deepEqual(docs.events, was.events);
    assert.deepEqual(docs.sessions, was.sessions);
    assert.deepEqual(docs.erasureHeld, {});
});

test('a grade given in the days of grace stays with its report, purged or cancelled', async () => {
    for (const end of ['purge', 'cancel']) {
        const docs = lesson();
        const h = processor(REQUEST, docs);
        await h.mark();
        docs.gradingDecisions.second = { graded: true, grade: '14/20', feedback: '', teacherUid: T };
        await h[end]();
        assert.match((await grading(docs)).graded, /14\/20/, end);
    }
});

test('a run that stops at any write leaves each report once, and the next run finishes', async () => {
    const before = await cards(lesson());
    for (const steps of [['mark'], ['mark', 'purge'], ['mark', 'cancel']]) {
        for (let stop = 1; ; stop++) {
            const docs = lesson();
            let left = Infinity;
            const h = processor(REQUEST, docs, false, () => { if (--left === 0) throw Object.assign(new Error('unavailable'), { code: 14 }); });
            for (const step of steps.slice(0, -1)) await h[step]();
            left = stop;
            const last = steps.at(-1);
            try { await h[last](); } catch (err) { assert.equal(err.message, 'unavailable'); }
            const stopped = left <= 0;
            left = Infinity;
            if (last !== 'cancel') assert.deepEqual(await cards(docs), before, `${steps} stopped at write ${stop}`);
            if (h.req.status !== { mark: 'marked', purge: 'done', cancel: 'cancelled' }[last]) await h[last]();
            assert.deepEqual(await cards(docs), before, `${steps} after the run that followed write ${stop}`);
            if (last === 'cancel') assert.deepEqual([docs.events, docs.sessions], [lesson().events, lesson().sessions]);
            else nothingOfTheLeaver(docs);
            if (!stopped) break;
            assert.ok(stop < 200);
        }
    }
});

test('reports that an earlier version of the job had hidden come back', async () => {
    const docs = lesson();
    const before = await cards(docs);
    for (const id of ['first', 'second', 'check', 'tap']) Object.assign(docs.events[id], { _erasurePending: true, _erasureRequestId: 'req', _erasureMarkedAt: 'then' });
    for (const id of ['sess_1', 'sess_alone']) Object.assign(docs.sessions[id], { _erasurePending: true, _erasureRequestId: 'req' });
    const h = processor({ ...REQUEST, status: 'marked' }, docs);
    await h.purge();
    assert.equal(h.req.status, 'done');
    assert.deepEqual(await cards(docs), before);
    nothingOfTheLeaver(docs);
});

test('a report that a phone sends after the purge is the team’s too, and the rest of that phone goes', async () => {
    const docs = lesson();
    const late = docs.events.second;
    delete docs.events.second;
    const h = processor(REQUEST, docs);
    await h.mark();
    await h.purge();
    docs.events.second = late;
    docs.events.tapped = lesson().events.tap;
    await h.purge();
    assert.deepEqual(await cards(docs), await cards(lesson()));
    assert.equal(docs.events.tapped, undefined);
    assert.deepEqual(docs.erasureHeld, {});
    nothingOfTheLeaver(docs);
});

test('a late report keeps its place when no report of that session came before', async () => {
    const want = await cards(lesson());
    const wantMarks = marks(lesson());
    const docs = lesson();
    docs.teams = { T001: { name: 'Rovers', classId: 'C01', condition: 'AR_ASYMMETRIC', createdBy: T, members: [{ id: 'S001', email: 'e' }], captainId: 'S002' } };
    const late = Object.fromEntries(['check', 'first', 'second', 'alone'].map((id) => [id, docs.events[id]]));
    for (const id of Object.keys(late)) delete docs.events[id];
    const h = processor(REQUEST, docs);
    await h.mark();
    await h.purge();
    assert.ok(!Object.values(docs.sessions).some((s) => s.teamRecord), 'nothing was kept of that session');
    Object.assign(docs.events, late);
    await h.purge();
    assert.deepEqual(await cards(docs), want);
    assert.deepEqual(marks(docs), { ...wantMarks, Rovers: { ...wantMarks.Rovers, sessions: 2 } });
    nothingOfTheLeaver(docs);
    assert.doesNotMatch(JSON.stringify([docs.events, docs.sessions]), /S001|sess_1"/);
    // Nothing says whose the report without a team is: it goes, and the job says so.
    assert.equal(docs.events.alone, undefined);
    assert.match(h.logs.join('\n'), /LATE REPORT alone names no team/);
    assert.match(h.logs.join('\n'), /"reportsWithoutTeam":1/);
    assert.doesNotMatch(h.logs.join('\n'), /S001|sess_|LATE REPORT (first|second|check)/);

    // Another teacher's team under the same id lends it neither name nor class.
    const other = lesson();
    other.teams = { T001: { name: 'Harbour', classId: 'C09', createdBy: 'other-teacher' } };
    delete other.sessions.sess_1;
    await processor(REQUEST, other).mark();
    const [made] = Object.values(other.sessions).filter((s) => s.teamRecord);
    assert.deepEqual([made.teamId, made.teamName, made.classId, made.teacherUid, made.scenarioId, made.startTime],
        ['T001', undefined, undefined, T, 'hvac-refrigeration-01', '2026-11-20T09:00:00.000Z']);
});

// A phone files one request for each id it has had, here the code of its first
// minutes and the final one. The first report went out under the first code.
const EARLY = 'S001-k3f9x2q';
const twoIds = (early) => {
    const docs = lesson();
    for (const id of ['first', 'check']) docs.events[id].participantId = EARLY;
    docs.events.first.data.recorderStudentId = EARLY;
    docs.deletionRequests = { early: { pseudonym: EARLY, authUid: 'u-S001', requestedAtIso: 'then', ...early } };
    return docs;
};
const unnamed = (list) => list.map((card) => card.replaceAll(EARLY, 'Unknown').replaceAll('Unknown-k3f9x2q', 'Unknown'));

// It was dropped as a row of the erased student, and that backup, restored, did
// not have it. Fails without the change.
test('a backup taken while a late report waits for the next run holds it as that run leaves it', async () => {
    const docs = lesson();
    const late = Object.fromEntries(['check', 'first', 'second', 'alone'].map((id) => [id, docs.events[id]]));
    for (const id of Object.keys(late)) delete docs.events[id];
    const h = processor(REQUEST, docs);
    await h.mark();
    await h.purge();
    Object.assign(docs.events, late);
    docs.teams = { T001: { name: 'Rovers', classId: 'C01', condition: 'AR_ASYMMETRIC', createdBy: T } };
    const erasures = completedErasures([{ id: 'req', phase: 'purged', pseudonym: 'S001', authUid: 'u-S001' }]);
    const file = (name) => Object.entries(structuredClone(docs[name])).map(([id, d]) => ({ p: `${name}/${id}`, d }));
    const pass = (files) => {
        const reports = teamReportSessions(files.flat(), erasures);
        return files.map((f) => eraseRecords(f, erasures, reports).records);
    };
    const plain = (records) => Object.fromEntries(records.filter(({ p }) => !p.startsWith('teams/'))
        .map(({ p, d: { savedAt, ...d } }) => [p, d]));
    // Each page as it is read, before it is written; then the pass over the files.
    const pages = ['teams', 'sessions', 'events'].map(file).map((page) => eraseRecords(page, erasures).records);
    assert.doesNotMatch(JSON.stringify(pages), /S001|sess_1"|sess_alone/);
    const backup = pass(pages);
    await h.purge();
    const want = plain([...file('events'), ...file('sessions')]);
    assert.ok(want['events/first'] && want['events/second'] && !want['events/alone']);
    assert.deepEqual(plain(backup.flat()), want);
    assert.deepEqual(plain(pass(backup).flat()), want, 'and another pass adds nothing');
});

test('a cancel of one request leaves the reports of the other their session', async () => {
    const want = unnamed(await cards(twoIds()));
    for (const cancelled of ['early', 'req']) {
        for (const otherIsPurged of [false, true]) {
            const docs = twoIds({ status: 'approved' });
            const h = processor(REQUEST, docs);
            await h.run();
            assert.deepEqual([h.req.status, docs.deletionRequests.early.status], ['marked', 'marked']);
            const other = cancelled === 'req' ? docs.deletionRequests.early : h.req;
            if (otherIsPurged) {
                const wait = docs.deletionRequests[cancelled];
                wait.status = 'approved';
                await h.purge();
                wait.status = 'marked';
                assert.equal(other.status, 'done');
            }
            await h.cancel(cancelled);
            const kept = Object.values(docs.events).filter((e) => e.teamRecord);
            assert.ok(kept.length, 'the reports of the other request are kept');
            for (const e of kept) assert.ok(docs.sessions[e.sessionId], `${cancelled} cancelled, other purged: ${otherIsPurged}`);
            assert.deepEqual(docs.events[cancelled === 'early' ? 'first' : 'second'], twoIds().events[cancelled === 'early' ? 'first' : 'second']);
            if (otherIsPurged) continue;
            // With the second cancelled too, everything is as it was.
            await h.cancel(cancelled === 'early' ? 'req' : 'early');
            assert.deepEqual([docs.events, docs.sessions], [twoIds().events, twoIds().sessions]);
            assert.deepEqual(unnamed(await cards(docs)), want);
        }
    }
});

test('the purge waits while another request of the same account has no decision', async () => {
    const want = unnamed(await cards(twoIds()));
    for (const decision of ['approved', 'rejected']) {
        const docs = twoIds({ status: 'pending' });
        docs.deletionRequests.mate = { pseudonym: 'S003', authUid: 'u-S003', status: 'approved' };
        docs.deletionRequests.stranger = { pseudonym: 'S777', authUid: 'u-S777', status: 'pending' };
        const h = processor(REQUEST, docs);
        await h.run();
        assert.equal(await h.purge(), 1, 'the request of a classmate waits for nobody');
        assert.deepEqual([h.req.status, docs.deletionRequests.mate.status], ['marked', 'done']);
        assert.ok(docs.sessions.sess_1, 'the session is there for the report that waits');
        assert.deepEqual(h.deleted, ['u-S003']);
        assert.match(h.logs.join('\n'), /PURGE req waits: request early of the same account has no decision yet/);
        assert.doesNotMatch(h.logs.join('\n'), /S001|u-S/);
        docs.deletionRequests.early.status = decision;
        await h.run();
        await h.purge();
        assert.equal(h.req.status, 'done', decision);
        assert.ok(h.deleted.includes('u-S001'));
        if (decision === 'rejected') continue;
        assert.equal(docs.deletionRequests.early.status, 'done');
        assert.deepEqual(unnamed(await cards(docs)), want);
        nothingOfTheLeaver(docs);
        assert.doesNotMatch(JSON.stringify([docs.events, docs.sessions]), /S001|sess_1"/);
    }
});

test('a teammate who leaves later takes nothing of the team with them', async () => {
    const docs = lesson();
    const before = await cards(docs);
    const first = processor(REQUEST, docs);
    await first.mark();
    await first.purge();
    const second = processor({ pseudonym: 'S002', authUid: 'u-S002' }, docs);
    await second.mark();
    await second.purge();
    const anon = (list) => list.map((card) => card.replaceAll('S002', 'Unknown'));
    assert.deepEqual(anon(await cards(docs)), anon(before));
    assert.doesNotMatch(JSON.stringify([docs.events, docs.sessions]), /S00[12]|sess_[12]"/);
    assert.equal(docs.events.second.data.timeSpentSeconds, undefined);
});

test('a dry run changes nothing', async () => {
    const docs = lesson();
    const h = processor(REQUEST, docs, true);
    await h.mark();
    await h.purge();
    assert.deepEqual([docs.events, docs.sessions], [lesson().events, lesson().sessions]);
});

test('the backups come to the same record, whichever file a stopped pass had reached', async () => {
    const docs = lesson();
    const h = processor(REQUEST, docs);
    await h.mark();
    await h.purge();
    const erasures = completedErasures([{ id: 'req', phase: 'purged', pseudonym: 'S001', authUid: 'u-S001' }]);
    const file = (name, from) => Object.entries(from[name]).map(([id, d]) => ({ p: `${name}/${id}`, d }));
    const settle = (files) => {
        const reports = teamReportSessions(files.flat(), erasures);
        return files.map((f) => eraseRecords(f, erasures, reports).records);
    };
    const plain = (records) => Object.fromEntries(records.map(({ p, d: { savedAt, ...d } }) => [p, d]));
    const want = plain([...file('events', docs), ...file('sessions', docs)]);
    const old = [file('events', lesson()), file('sessions', lesson())];
    const whole = settle(old);
    assert.deepEqual(plain(whole.flat()), want);
    // Stopped after either file, then run again; and run once more.
    assert.deepEqual(plain(settle([whole[0], old[1]]).flat()), want);
    assert.deepEqual(plain(settle([old[0], whole[1]]).flat()), want);
    assert.deepEqual(plain(settle(whole).flat()), want);
    // A backup taken in the days of grace holds the original as well.
    const grace = lesson();
    await processor(REQUEST, grace).mark();
    assert.deepEqual(plain(settle([file('events', grace), file('sessions', grace), file('erasureHeld', grace)]).flat()), want);
});
