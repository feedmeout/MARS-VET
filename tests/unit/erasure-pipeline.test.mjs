// Fails against the unmodified tree: 11 of 14.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadMethod, repoSource } from './source.mjs';
import { eraseRecord, splitRecord } from '../../scripts/backup-lib.mjs';
import { deleteAuthAccount } from '../../scripts/erasure-auth-account.mjs';

const source = repoSource('scripts/process-deletion-requests.mjs');
const body = source.slice(source.indexOf('const CASCADE ='), source.indexOf('async function main()'));
const removed = Symbol('delete');
const FieldValue = { delete: () => removed, serverTimestamp: () => 'now', increment: () => 1 };

// A dotted field reaches into a map, as in Firestore.
const walk = (row, path, step) => {
    const keys = path.split('.');
    const last = keys.pop();
    const map = keys.reduce((m, k) => m?.[k], row);
    return map ? step(map, last) : undefined;
};
const field = (row, path) => walk(row, path, (m, k) => m[k]);

function processor(request, docs, dryRun = false, beforeWrite = () => {}) {
    const logs = [];
    const deleted = [];
    const log = (...args) => logs.push(args.join(' '));
    docs.deletionRequests = { req: { status: 'approved', ...request } };
    const req = docs.deletionRequests.req;
    const db = {
        collection(name) {
            const rows = docs[name] ||= {};
            function doc(id) {
                const ref = {
                    get: async () => ({
                        id, ref, exists: !!rows[id], data: () => ({ ...rows[id] }), get: (k) => field(rows[id], k),
                    }),
                    update(data) {
                        beforeWrite(name, id, data);
                        assert.ok(rows[id]);
                        for (const [k, v] of Object.entries(data)) {
                            walk(rows[id], k, (m, at) => { if (v === removed) delete m[at]; else m[at] = v; });
                        }
                    },
                    set(data, opts) {
                        if (!opts?.merge || !rows[id]) rows[id] = {};
                        ref.update(data);
                    },
                    delete() { delete rows[id]; },
                };
                return ref;
            }
            const filters = [];
            let limit = Infinity;
            return {
                doc,
                where(k, op, v) {
                    assert.ok(['==', '<='].includes(op));
                    filters.push((id) => op === '==' ? field(rows[id], k) === v : field(rows[id], k) <= v);
                    return this;
                },
                orderBy() { return this; },
                limit(n) { limit = n; return this; },
                startAfter(cursor) { filters.push((id) => id > cursor.id); return this; },
                async get() {
                    const ids = Object.keys(rows).sort().filter((id) => filters.every((f) => f(id))).slice(0, limit);
                    return { empty: !ids.length, size: ids.length, docs: await Promise.all(ids.map((id) => doc(id).get())) };
                },
            };
        },
        batch() {
            const ops = [];
            return {
                update: (ref, data) => ops.push(() => ref.update(data)),
                delete: (ref) => ops.push(() => ref.delete()),
                commit: async () => ops.forEach((op) => op()),
            };
        },
    };
    const load = new Function('db', 'FieldValue', 'auth', 'deleteAuthAccount', 'dryRun', 'console', 'GRACE_DAYS', 'process',
        body + '\nreturn { markRequest, markApproved, purgeExpired, cancelRequest };');
    const api = load(db, FieldValue, { deleteUser: (uid) => deleted.push(uid) }, deleteAuthAccount, dryRun,
        { log, warn: log, error: log }, 7, { env: {} });
    return {
        req, deleted, logs,
        run: () => api.markApproved(),
        mark: async () => api.markRequest(await db.collection('deletionRequests').doc('req').get()),
        purge: () => { req.purgeAfter = new Date(0); return api.purgeExpired(); },
        cancel: () => api.cancelRequest('req'),
    };
}

for (const target of ['erasureAudit', 'deletionRequests']) {
    test('an interrupted ' + target + ' write lets the next daily run finish marking', async () => {
        const docs = { students: { account: { name: 'Student' } }, events: { e: { participantId: 'S007' } } };
        let interrupted = false;
        const h = processor({ pseudonym: 'S007', authUid: 'account' }, docs, false, (name) => {
            if (name === target && !interrupted) {
                interrupted = true;
                throw new Error('unavailable');
            }
        });
        await h.run();
        assert.ok(interrupted);
        assert.equal(h.req.status, 'approved');
        assert.equal(h.req.attempts, 1);
        assert.ok(!h.req.purgeAfter);
        assert.equal(docs.events.e._erasurePending, true);
        await h.run();
        assert.equal(h.req.status, 'marked');
        assert.ok(h.req.purgeAfter > new Date());
        assert.equal(docs.erasureAudit.req.phase, 'marked');
        await h.purge();
        assert.equal(h.req.status, 'done');
        assert.deepEqual(docs.events, {});
        assert.deepEqual(docs.students, {});
    });
}

// An empty team is reclaimable on deletion. Its shared report keeps the id.
for (const target of ['pseudonymised_ids', 'teams']) {
    test('a purge interrupted at ' + target + ' still retires the last member’s team id', async () => {
        const docs = {
            pseudonymised_ids: { team_T004: { entityType: 'team', pseudoId: 'T004', internalId: 'T004' } },
            teams: { T004: { members: [{ id: 'S007' }], roster: [], captainId: 'S007' } },
            teamDrafts: { t: { teamId: 'T004', text: 'report' } },
        };
        let interrupted = false;
        const h = processor({ pseudonym: 'S007' }, docs, false, (name) => {
            if (name === target && !interrupted) {
                interrupted = true;
                throw new Error('unavailable');
            }
        });
        await h.run();
        await assert.rejects(h.purge(), /unavailable/);
        assert.equal(h.req.status, 'marked');
        await h.purge();
        assert.equal(h.req.status, 'done');
        const hadMembers = loadMethod(repoSource('ar-app/js/team-manager.js'), '_teamHadMembers');
        assert.equal(hadMembers(docs.teams.T004), false);
        assert.equal(docs.teamDrafts.t.teamId, 'T004');
        assert.equal(docs.pseudonymised_ids.team_T004.retired, true);
    });
}

test('a student removed during marking leaves a code and collection without a document path', async () => {
    const docs = { students: { account: { name: 'Student' } } };
    const detail = '5 NOT_FOUND: no entity to update: path < Element { type: "students" name: "account" } >';
    const h = processor({ pseudonym: 'S007', authUid: 'account' }, docs, false, (name) => {
        if (name !== 'students') return;
        delete docs.students.account;
        throw Object.assign(new Error(detail), { code: 5 });
    });
    await h.run();
    const audit = docs.erasureAudit.req;
    assert.doesNotMatch(h.logs.join(' '), /account|S007/);
    assert.equal(h.req.lastError, 'students: code 5');
    assert.deepEqual(audit.failures, ['students: code 5']);
    assert.equal(audit.counts.students, 'ERROR: code 5');
    h.req.lastError = detail;
    await h.run();
    await h.purge();
    assert.equal(h.req.status, 'done');
    assert.equal(h.req.lastError, undefined);
    const old = eraseRecord({ p: 'erasureAudit/req', d: audit }, [{ requestId: 'req', authUid: 'account' }]);
    assert.equal(old.d.failures, undefined);
    assert.ok(!('students' in old.d.counts));
    const req = eraseRecord({ p: 'deletionRequests/req', d: { status: 'done', lastError: detail } },
        [{ requestId: 'req' }]);
    assert.deepEqual(req.d, { status: 'done' });
});

test('one claim supplies the missing uid for marking, purge and the audit', async () => {
    const docs = {
        studentIdClaims: { account: { pseudoId: 'S007' }, other: { pseudoId: 'S008' } },
        students: { account: { name: 'Student' }, other: {} }, users: { account: {} },
        teamDrafts: { t: { writerUid: 'account', text: 'report' } },
    };
    const h = processor({ pseudonym: 'S007' }, docs);
    await h.mark();
    for (const key of ['users', 'students', 'studentIdClaims']) assert.equal(docs[key].account._erasureRequestId, 'req');
    assert.equal(docs.erasureAudit.req.authUid, 'account');
    await h.purge();
    for (const key of ['users', 'students', 'studentIdClaims']) assert.equal(docs[key].account, undefined);
    assert.deepEqual(docs.students.other, {});
    assert.deepEqual(docs.teamDrafts.t, { text: 'report' });
    assert.deepEqual(h.deleted, ['account']);
    assert.equal(h.req.namedAccount, true);
    assert.equal(h.req.authUid, undefined);
});

for (const n of [0, 2]) {
    test(`${n} claims leave accounts untouched and log the reason without identifiers`, async () => {
        const docs = {
            studentIdClaims: n ? { acctA: { pseudoId: 'S007' }, acctB: { pseudoId: 'S007' } } : {},
            users: { acctA: {}, acctB: {} }, events: { e: { participantId: 'S007' } },
        };
        const h = processor({ pseudonym: 'S007', authUid: null }, docs);
        await h.mark();
        assert.deepEqual(docs.users, { acctA: {}, acctB: {} });
        assert.equal(docs.events.e._erasureRequestId, 'req');
        assert.match(h.logs.join(' '), n ? /multiple|more than one/i : /no claim|no account/i);
        assert.doesNotMatch(h.logs.join(' '), /S007|acctA|acctB/);
    });
}

// A shared tablet replays a queued row under the current account and keeps
// the original participant. The two students can withdraw independently.
for (const collection of ['events', 'sessions']) {
    test(collection + ' keep a classmate’s replay but forget the withdrawing uploader', async () => {
        const replay = { participantId: 'S002', userId: 'u1', teacherUid: 'teacher' };
        const other = { participantId: 'S003', userId: 'u3' };
        const docs = { [collection]: {
            replay: { ...replay }, other: { ...other }, own: { participantId: 'S001', userId: 'u1' },
        } };
        const h = processor({ pseudonym: 'S001', authUid: 'u1' }, docs);
        await h.mark();
        assert.deepEqual(docs[collection].replay, replay);
        await h.purge();
        assert.equal(h.req.status, 'done');
        assert.deepEqual(docs[collection], { replay: { participantId: 'S002', teacherUid: 'teacher' }, other });
    });

    test(collection + ' backups forget an uploader on both full and split records', () => {
        const row = { p: collection + '/replay', d: { participantId: 'S002', userId: 'u1' } };
        const erasures = [{ requestId: 'req', authUid: 'u1', pseudonym: 'S001' }];
        const { research, identity } = splitRecord(row);
        assert.deepEqual(eraseRecord(row, erasures), research);
        assert.deepEqual(eraseRecord(identity, erasures).d, { participantId: 'S002' });
        assert.equal(eraseRecord(research, erasures), research);
        assert.equal(eraseRecord(identity, [{ requestId: 'other', pseudonym: 'S002' }]), null);
    });
}

test('shared reports stay visible through mark and lose only matching authors at purge', async () => {
    const docs = {
        teamDrafts: { a: { text: 'ours', writerUid: 'u' }, b: { writerUid: 'other' } },
        pendingSubmissions: {
            a: { responseText: 'ours', userText: 'words', recorderStudentId: 'S001', finalizedBy: 'S002' },
            b: { recorderStudentId: 'S002', finalizedBy: 'S001', status: 'final' },
            c: { recorderStudentId: 'S001', finalizedBy: 'S001', submittedByRole: 'recorder' },
            d: { recorderStudentId: 'u', finalizedBy: 'u', responseText: 'fallback' },
        },
    };
    const h = processor({ pseudonym: 'S001', authUid: 'u' }, docs);
    const before = structuredClone([docs.teamDrafts, docs.pendingSubmissions]);
    await h.mark();
    assert.deepEqual([docs.teamDrafts, docs.pendingSubmissions], before);
    await h.purge();
    assert.deepEqual(docs.teamDrafts, { a: { text: 'ours' }, b: { writerUid: 'other' } });
    assert.deepEqual(docs.pendingSubmissions, {
        a: { responseText: 'ours', userText: 'words', finalizedBy: 'S002' },
        b: { recorderStudentId: 'S002', status: 'final' }, c: { submittedByRole: 'recorder' },
        d: { responseText: 'fallback' },
    });
});

// The teammate whose device records a report, or takes it back, logs an event
// of their own that names the student who sent it. Those events outlive the
// student's erasure, and kept their code (2 of 2 fail without the fix).
const reportEvents = () => ({
    sent: { eventType: 'writing_submission', participantId: 'S002', data: { recorderStudentId: 'S001', userText: 'ours' } },
    undone: { eventType: 'writing_submission_undone_by_team', participantId: 'S003', data: { recorderStudentId: 'S001' } },
    own: { eventType: 'writing_submission', participantId: 'S001', data: { recorderStudentId: 'S001' } },
    other: { eventType: 'writing_submission', participantId: 'S002', data: { recorderStudentId: 'S003' } },
    none: { eventType: 'writing_submission', participantId: 'S002', data: { recorderStudentId: null } },
});
const reportEventsAfter = () => {
    const { own, ...left } = reportEvents();
    left.sent.data.recorderStudentId = left.undone.data.recorderStudentId = 'erased';
    return left;
};

test('a report recorded on a teammate’s device forgets who sent it, and keeps the rest', async () => {
    const docs = { events: reportEvents() };
    const h = processor({ pseudonym: 'S001', authUid: 'u' }, docs);
    await h.mark();
    assert.equal(docs.events.sent.data.recorderStudentId, 'S001', 'the week in which it can be cancelled');
    await h.purge();
    assert.deepEqual(docs.events, reportEventsAfter());
    assert.equal(docs.erasureAudit.req.purgeCounts.reportEventsRedacted, 2);
});

// The app writes a member's e-mail as the account spells it and the roster in
// lower case, so a capital letter kept the address (fails without the fix).
test('an e-mail with capital letters leaves the team’s roster too, and the backups', async () => {
    const team = () => ({
        roster: ['maria@school.gr', 'nikos@school.gr'],
        members: [{ id: 'S001', email: 'Maria@School.gr' }, { id: 'S002', email: 'nikos@school.gr' }],
    });
    const after = { roster: ['nikos@school.gr'], members: [{ id: 'S002', email: 'nikos@school.gr' }] };
    const docs = { teams: { a: team() } };
    const h = processor({ pseudonym: 'S001', authUid: 'u' }, docs);
    await h.mark();
    await h.purge();
    assert.deepEqual(docs.teams.a, after);
    assert.deepEqual(eraseRecord({ p: 'teams/a', d: team() }, [{ requestId: 'req', pseudonym: 'S001' }]).d, after);
});

test('the backups forget who sent a report the same way', () => {
    const erasures = [{ requestId: 'req', pseudonym: 'S001', authUid: 'u' }];
    const left = Object.entries(reportEvents())
        .map(([id, d]) => eraseRecord({ p: 'events/' + id, d }, erasures)).filter(Boolean);
    assert.deepEqual(Object.fromEntries(left.map((r) => [r.p.split('/')[1], r.d])), reportEventsAfter());
});

const tagged = { _erasurePending: true, _erasureRequestId: 'req', _erasureMarkedAt: 'then' };
for (const action of ['cancel', 'purge']) {
    test(`${action} clears old submission tags and keeps the text`, async () => {
        const doc = { responseText: 'ours', recorderStudentId: 'S001' };
        const docs = { pendingSubmissions: { old: { ...doc, ...tagged } } };
        const h = processor({ pseudonym: 'S001', status: 'marked' }, docs);
        await h[action]();
        assert.deepEqual(docs.pendingSubmissions.old, action === 'cancel' ? doc : { responseText: 'ours' });
    });
}

test('backups preserve both report copies without the author or old tags', () => {
    const done = [{ requestId: 'req', pseudonym: 'S001', authUid: 'u' }];
    const draft = { p: 'teamDrafts/a', d: { text: 'ours', writerUid: 'u' } };
    const report = { p: 'pendingSubmissions/a', d: { ...tagged, responseText: 'ours', recorderStudentId: 'S001', finalizedBy: 'S002' } };
    assert.deepEqual(eraseRecord(draft, done).d, { text: 'ours' });
    assert.deepEqual(eraseRecord(report, done).d, { responseText: 'ours', finalizedBy: 'S002' });
    assert.deepEqual(eraseRecord({ p: report.p, d: { recorderStudentId: 'u', finalizedBy: 'u', status: 'final' } }, done).d,
        { status: 'final' });
});

// A second phone of the learner, offline until the erasure was over, still sent
// what it held under the old number, and it stayed for good (fails without the fix).
test('rows a second phone sends after the purge go with the next daily run', async () => {
    const mate = { participantId: 'S002' };
    const docs = { events: { own: { participantId: 'S001' }, mate }, studentIdClaims: { u: { pseudoId: 'S001' } } };
    const h = processor({ pseudonym: 'S001', authUid: 'u' }, docs);
    await h.mark();
    await h.purge();
    assert.equal(h.req.status, 'done');
    const late = () => {
        docs.events.late = { participantId: 'S001', userId: 'new', data: { text: 'mine' } };
        docs.sessions = { late: { participantId: 'S001' } };
        docs.questionnaires = { late: { studentId: 'S001' }, mate: { studentId: 'S002' } };
    };
    late();
    await h.purge();
    assert.deepEqual([docs.events, docs.sessions, docs.questionnaires], [{ mate }, {}, { mate: { studentId: 'S002' } }]);
    assert.doesNotMatch(h.logs.join(' '), /S001|"u"/, 'the log is public');

    // A number that an account holds now belongs to that account.
    late();
    docs.studentIdClaims.other = { pseudoId: 'S001' };
    await h.purge();
    assert.ok(docs.events.late && docs.sessions.late && docs.questionnaires.late);
});

test('a paper code’s later answers are not taken by an erasure that is over', async () => {
    const docs = { questionnaires: { a: { studentId: 'P_12ab34cd', teacherUid: 't' } } };
    const h = processor({ pseudonym: 'P_12ab34cd' }, docs);
    await h.mark();
    await h.purge();
    assert.deepEqual(docs.questionnaires, {});
    docs.questionnaires.b = { studentId: 'P_12ab34cd', teacherUid: 't' };
    await h.purge();
    assert.ok(docs.questionnaires.b);
});

test('purge catches late rows past a page of marks, new uid docs and a late submission', async () => {
    const docs = { events: {}, students: {}, pendingSubmissions: {} };
    for (let i = 0; i < 500; i++) docs.events[i] = { participantId: 'S001' };
    const h = processor({ pseudonym: 'S001', authUid: 'u' }, docs);
    await h.mark();
    docs.events.late = { participantId: 'S001' };
    docs.events.other = { participantId: 'S002' };
    docs.students.u = {};
    docs.pendingSubmissions.new = { recorderStudentId: 'S001', responseText: 'ours' };
    await h.purge();
    assert.deepEqual(docs.events, { other: { participantId: 'S002' } });
    assert.deepEqual(docs.students, {});
    assert.deepEqual(docs.pendingSubmissions.new, { responseText: 'ours' });
    assert.equal(h.req.status, 'done');
    assert.equal(docs.erasureAudit.req.purgeCounts.events, 501);
});

for (const second of [{ teacherUid: 'schoolB' }, {}]) {
    test(`paper id spanning schoolA and ${second.teacherUid || 'missing teacher'} is held before any mark`, async () => {
        const docs = {
            questionnaires: { a: { studentId: 'P_same', teacherUid: 'schoolA' } },
            paper_micro_surveys: { b: { studentId: 'P_same', ...second } }, users: { u: {} },
        };
        const h = processor({ pseudonym: 'P_same', authUid: 'u' }, docs);
        await h.mark();
        assert.equal(h.req.status, 'pending');
        assert.equal(h.req.autoReview.verified, false);
        assert.match(h.logs.join(' '), /teacher/i);
        assert.doesNotMatch(h.logs.join(' '), /P_same|schoolA|schoolB/);
        assert.doesNotMatch(JSON.stringify(docs), /_erasure/);
        assert.equal(await h.purge(), 0);
    });
}

test('a late paper collision returns to review and releases earlier tags', async () => {
    const a = { studentId: 'P_same', teacherUid: 't1' };
    const docs = { questionnaires: { a: { ...a } } };
    const h = processor({ pseudonym: 'P_same' }, docs);
    await h.mark();
    assert.equal(docs.questionnaires.a._erasureRequestId, 'req');
    docs.questionnaires.b = { studentId: 'P_same', teacherUid: 't2' };
    assert.equal(await h.purge(), 0);
    assert.equal(h.req.status, 'pending');
    assert.deepEqual(docs.questionnaires.a, a);
    assert.equal(docs.questionnaires.b.teacherUid, 't2');
});

test('a different teacher past the first page blocks the whole paper request', async () => {
    const docs = { events: {} };
    for (let i = 0; i < 500; i++) docs.events[i] = { participantId: 'P_same', teacherUid: 't1' };
    docs.events.last = { participantId: 'P_same', teacherUid: 't2' };
    const h = processor({ pseudonym: 'P_same' }, docs);
    await h.mark();
    assert.equal(h.req.status, 'pending');
    assert.doesNotMatch(JSON.stringify(docs.events), /_erasure/);
});

test('a dry run leaves a paper collision and a shared report unchanged', async () => {
    const docs = { questionnaires: { a: { studentId: 'P_one' }, b: { studentId: 'P_one', teacherUid: 't' } } };
    const h = processor({ pseudonym: 'P_one' }, docs, true);
    await h.mark();
    assert.equal(h.req.status, 'approved');
    assert.doesNotMatch(JSON.stringify(docs), /_erasure/);
    const report = { teamDrafts: { t: { text: 'ours', writerUid: 'u' } }, pendingSubmissions: { t: { recorderStudentId: 'S007' } } };
    const dry = processor({ pseudonym: 'S007', authUid: 'u', status: 'marked' }, report, true);
    assert.equal(await dry.purge(), 0);
    assert.equal(dry.req.status, 'marked');
    assert.equal(report.teamDrafts.t.writerUid, 'u');
    assert.equal(report.pendingSubmissions.t.recorderStudentId, 'S007');
    assert.deepEqual(dry.deleted, []);
});

test('a single paper scope, including all missing teachers, still purges', async () => {
    for (const scope of [{ teacherUid: 't' }, {}]) {
        const docs = { questionnaires: { a: { studentId: 'P_one', ...scope }, b: { studentId: 'P_one', ...scope } } };
        const h = processor({ pseudonym: 'P_one' }, docs);
        await h.mark();
        assert.equal(h.req.status, 'marked');
        await h.purge();
        assert.deepEqual(docs.questionnaires, {});
    }
});
