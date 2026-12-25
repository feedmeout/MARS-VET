/**
 * Reopening a report never loses or overwrites the team's answers, and the
 * lesson's end hands them in from wherever the Recorder is.
 *
 * Codex QA on 81b3c3d, Tourism Week 2, Station 1, four learners, all 17
 * blanks filled and seen by all four: the Recorder reloaded the writing page,
 * pressed Continue and reopened the report with no edits. Their form came up
 * with 17 blank fields; the broadcast on opening then replaced the team's
 * draft (teamDrafts) with the bare template, and End handed nothing in. The
 * emulator flows reproduce the blank form on 81b3c3d when the phone's own
 * copy of the draft is missing or was saved blank.
 *
 * Now:
 *   1. a blank form the writer has not typed into is broadcast only once the
 *      team's draft is known to hold no work (a fresh station still creates
 *      it, for the teacher's idle-writer card);
 *   2. the writer's device puts the team's answers back when its own copy
 *      holds nothing: on the station page (so End can hand them in without
 *      the report being reopened) and on the writing page, into the form,
 *      never over anything typed and never from another station. Since 23 Dec
 *      2026 the report the team sent keeps its blanks, and comes back to the
 *      writer's device the same way (another tablet, the teammate in the
 *      Recorder's seat): it came up blank there, and the first answer typed
 *      replaced the team's report, in a second lesson above all. Who writes
 *      is asked of the seat's record first, as the page has only just opened,
 *      and a report the team did not send itself is an earlier lesson's,
 *      whatever the clock of the phone that handed it in says. Typed into while
 *      the team's draft is still being read, the form keeps what was typed and
 *      follows the draft everywhere else, and nothing goes out before that: the
 *      first word typed on another tablet replaced the team's report, and on
 *      the same phone it stayed there unsent. So it does when the writer has
 *      gone on to another station by then, and Submit waits for the draft too;
 *   3. the end's capture finds the station from the device's own record
 *      when it is not in memory (AR view, reload, Team Setup), for the
 *      ending lesson only.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, methodBody } from './source.mjs';

const APP = appSource();
const realContent = loadMethod(APP, '_hasRealWrittenContent');

// ── 1. The blank broadcast ─────────────────────────────────────────────────

test('1. a form holds no work when every blank is empty and no box is ticked, or the free text is empty', () => {
    const none = loadMethod(APP, '_formHoldsNoWork');
    assert.equal(none(['', ' ', ''], [false, false], 'TEMPLATE ___'), true);
    assert.equal(none(['', 'worn', ''], [false], 'x'), false);
    assert.equal(none(['', ''], [false, true], 'x'), false);
    assert.equal(none(null, null, '   '), true);
    assert.equal(none(null, null, 'The coil is iced.'), false);
});

/** The real _sendDraftNow on a structured form, a fake db and a team draft. */
function sender({ values, edited = false, teamDoc = null, readFails = false }) {
    const writes = [];
    let reads = 0;
    const inputs = values.map((v) => ({ value: v }));
    const structured = {
        style: { display: 'block' },
        querySelectorAll: (sel) => (sel === 'input.template-field' ? inputs : []),
    };
    const document = { getElementById: (id) => (id === 'structured-response' ? structured : null) };
    const db = {
        collection: () => ({
            doc: () => ({
                set: (payload) => { writes.push(payload); return Promise.resolve(); },
                get: () => {
                    reads++;
                    if (readFails) return Promise.reject(new Error('offline'));
                    return Promise.resolve({ exists: !!teamDoc, data: () => teamDoc });
                },
            }),
        }),
    };
    const app = {
        currentScenario: { id: 'tourism-02' },
        currentLocationIndex: 0,
        _editedSinceOpen: edited,
        _draftPublishFor: null,
        _cancelDraftPublish() {},
        _isDesignatedWriter: () => true,
        _collectionWithdrawn: () => false,
        _revisionReadOnly: () => false,
        _teamChannelKey: () => 'team_1',
        _outsideTheLesson: () => false,
        _stationReportSent: () => false,
        _getDb: () => db,
        _draftWriterUid: () => 'uid-1',
        collectWritingResponse: () => 'NAME: ' + values.map((v) => v || '___').join(' '),
        _draftLocationKey: loadMethod(APP, '_draftLocationKey'),
        _teamDraftId() { return 'team_1__tourism-02__loc0'; },
        _teamDraftIdFor: () => 'team_1__tourism-02__loc0',
        _formHoldsNoWork: loadMethod(APP, '_formHoldsNoWork'),
        _teamDraftWritten: loadMethod(APP, '_teamDraftWritten'),
        _readTeamDraft: loadMethod(APP, '_readTeamDraft'),
        _hasRealWrittenContent: realContent,
    };
    app._sendDraftNow = loadMethod(APP, '_sendDraftNow', { document, window: {} });
    app._formState = loadMethod(APP, '_formState', { document });
    return { app, writes, reads: () => reads };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test('1. reopened blank and untouched, over a team draft that holds answers: nothing is sent', async () => {
    const s = sender({ values: ['', ''], teamDoc: { scenarioId: 'tourism-02', locationIndex: 0, text: 'A: worn B: torn', fields: ['worn', 'torn'], checks: [] } });
    s.app._sendDraftNow();
    await settle(); await settle();
    assert.equal(s.reads(), 1, 'the team draft is read first');
    assert.equal(s.writes.length, 0, 'the team\'s answers stay');
});

test('1. a blank untouched form over a submitted team draft: nothing is sent', async () => {
    const s = sender({ values: ['', ''], teamDoc: { scenarioId: 'tourism-02', locationIndex: 0, text: 'x', submitted: true } });
    s.app._sendDraftNow();
    await settle(); await settle();
    assert.equal(s.writes.length, 0);
});

test('1. a fresh station (no team draft yet): the blank form still goes out, once', async () => {
    const s = sender({ values: ['', ''], teamDoc: null });
    s.app._sendDraftNow();
    await settle(); await settle();
    assert.equal(s.writes.length, 1, 'the idle-writer card counts from it');
    assert.deepEqual(s.writes[0].fields, ['', '']);
});

test('1. an untouched form never goes out over a team draft the writer emptied (Codex QA on 9a5aa64)', async () => {
    const s = sender({ values: ['Network incident record', '6'],
        teamDoc: { scenarioId: 'tourism-02', locationIndex: 0, text: 'A: ___ B: ___', fields: ['', ''], checks: [] } });
    s.app._sendDraftNow();
    await settle(); await settle();
    assert.equal(s.writes.length, 0, 'the deletion stays');
});

test('1. a read that fails sends nothing blank', async () => {
    const s = sender({ values: ['', ''], readFails: true });
    s.app._sendDraftNow();
    await settle(); await settle();
    assert.equal(s.writes.length, 0);
});

test('1. typed into (answers cleared by the writer, or new ones): sent at once, no read', async () => {
    const cleared = sender({ values: ['', ''], edited: true, teamDoc: { text: 'x', fields: ['worn', 'torn'] } });
    cleared.app._sendDraftNow();
    assert.equal(cleared.writes.length, 1);
    assert.equal(cleared.reads(), 0);
    const typed = sender({ values: ['worn', ''], edited: true });
    typed.app._sendDraftNow();
    assert.equal(typed.writes.length, 1);
    assert.equal(typed.reads(), 0);
});

test('1. an untouched form holding an older copy never goes out over the team\'s answers (Codex QA on 9a5aa64)', async () => {
    const stale = sender({ values: ['Network incident record', '6'],
        teamDoc: { scenarioId: 'tourism-02', locationIndex: 0, text: 'A: Revised register B: 6', fields: ['Revised register', '6'], checks: [] } });
    stale.app._sendDraftNow();
    await settle(); await settle();
    assert.equal(stale.reads(), 1);
    assert.equal(stale.writes.length, 0, 'the newer shared answer stays');
});

test('1. the report is untouched when it opens, and touched once the writer types', () => {
    assert.match(methodBody(APP, 'showWritingTask'), /this\._editedSinceOpen = false;\s*this\._formStation = this\._draftLocationKey\(\);/);
    assert.match(methodBody(APP, '_noteWritingInput'), /^\{\s*\/\/[^\n]*\n\s*this\._editedSinceOpen = true;/);
});

// ── 2. The team's answers back on the writer's device ──────────────────────

const DOC = { scenarioId: 'tourism-02', locationIndex: 0, text: 'A: worn and torn B: 6', fields: ['worn and torn', '6'], checks: [], updatedAt: 2000 };

function recovery({ own = null, ownStash = null, ownAt = 0, ownWords, teamDoc = DOC, writer = true, sent = false, onPage = false,
    formValues = ['', ''], edited = false, loc = 0, station = null, role = 'recorder', receipt = false, form = 'structured', lessonStart = 1000,
    byHand = false, withdrawn = false, seatRead = null, groups = [], freeText = '', openedAgain = false, reopens = false, fromCache = false } = {}) {
    let reads = 0;
    const store = new Map();
    if (ownAt) store.set('marsvet-response-times', JSON.stringify({ 'tourism-02': { 'tourism-02-loc0': ownAt } }));
    if (receipt) store.set('marsvet-submitted-team_1__tourism-02__loc0', receipt === true ? '1' : String(receipt));
    if (openedAgain) store.set('marsvet-reopened-team_1__tourism-02__loc0', 'lesson');
    const inputs = formValues.map((v) => ({ value: v }));
    const boxes = groups.map((group) => ({ checked: false, dataset: group ? { group } : {} }));
    const structured = {
        style: { display: form === 'structured' ? 'block' : 'none' },
        querySelectorAll: (sel) => (sel === 'input.template-field' ? inputs : boxes),
    };
    const box = { value: freeText };
    const screen = { classList: { contains: (c) => c === 'active' && onPage } };
    const document = {
        getElementById: (id) => (id === 'structured-response' ? structured : id === 'writing-screen' ? screen
            : id === 'team-response' && form === 'textarea' ? box : null),
    };
    const did = [];
    const localStorage = { setItem: (k, v) => store.set(k, v), getItem: (k) => (store.has(k) ? store.get(k) : null) };
    const responses = { 'tourism-02': {} };
    if (own !== null) responses['tourism-02']['tourism-02-loc0'] = own;
    if (ownStash) responses['tourism-02']['tourism-02-loc0__structured'] = ownStash;
    if (ownWords !== undefined) responses['tourism-02']['tourism-02-loc0__userWords'] = ownWords;
    const db = {
        collection: () => ({ doc: () => ({ get: () => { reads++; return Promise.resolve({ exists: !!teamDoc, data: () => teamDoc, metadata: { fromCache } }); } }) }),
    };
    const app = {
        currentScenario: station ? null : { id: 'tourism-02', locations: [{}, {}] },
        currentLocationIndex: loc,
        currentRole: role,
        _liveSession: lessonStart ? { sessionId: 'lesson', liveStartTimeMs: lessonStart } : null,
        responses,
        forgotten: 0,
        navigation: 0,
        _forgetReportSent() { this.forgotten++; },
        _refreshLocationNav() { this.navigation++; },
        _reportInputMode: () => form,
        _editedSinceOpen: edited,
        _formStation: 'tourism-02__loc0',
        collectWritingResponse: () => (form === 'textarea' ? box.value
            : 'A: ' + inputs.map((i) => i.value || '___').join(' B: ')),
        saveDraft(silent, key) { this.keptAs = key; did.push(silent ? 'kept' : 'kept aloud'); },
        _publishDraft: () => did.push('shared'),
        _sendDraftNow: () => did.push('sent'),
        _reopenReportFromEarlierLesson: () => { if (reopens) did.push('open again'); return reopens; },
        _isDesignatedWriter: () => (typeof writer === 'function' ? writer() : writer),
        _collectionWithdrawn: () => withdrawn,
        _teamReportsSent: new Set(byHand ? ['tourism-02:0'] : []),   // the team pressed Submit
        _revisionReadOnly: () => false,
        _outsideTheLesson: () => false,
        _lessonScenarioId: () => 'tourism-02',
        _stationReportSent: () => sent,
        _isScenarioCompleted: () => false,
        _teamChannelKey: () => 'team_1',
        _getDb: () => db,
        _teamDraftIdFor: () => 'team_1__tourism-02__loc0',
        _hasRealWrittenContent: realContent,
        _draftLocationKey: loadMethod(APP, '_draftLocationKey'),
        _rehydrateStructuredFromText: loadMethod(APP, '_rehydrateStructuredFromText'),
    };
    const window = seatRead ? { MARSVET_RecorderSeat: { whenRead: () => seatRead } } : {};
    const scope = { document, localStorage, window };
    for (const m of ['_whenTeamRead', '_teamSentItself', '_writingSubmitKeyFor', '_recoverDraftFromTeam', '_fillFormFromOwnCopy', '_readTeamDraft', '_responseSavedAt', '_noteResponseSaved',
        '_reportReceipt', '_noteReportSentElsewhere', '_openedAgainHere', '_joinTeamAnswers', '_typedInto', '_holdDraftUntil']) {
        app[m] = loadMethod(APP, m, scope);
    }
    /** The report opens, and the writer types before the team's draft is there. */
    const typing = (keys) => {
        const read = app._recoverDraftFromTeam({ intoForm: true });
        app._editedSinceOpen = true;
        keys({ inputs, boxes, box });
        return read;
    };
    return { app, reads: () => reads, store, inputs, boxes, box, did, typing, scope };
}

const STASH = (fields) => ({ fields, checks: [], fieldCount: fields.length, checkCount: 0 });

// The first device's clock is three minutes fast. The second device
// corrects a shared field before the writer returns to the first one.
for (const timing of ['before', 'after']) {
    test('a correction on the slower phone survives an acknowledgement ' + timing + ' autosave', async () => {
        const values = ['first', '6'];
        const s = sender({ values, edited: true });
        const r = recovery({ formValues: values });
        const app = r.app;
        const save = loadMethod(APP, 'saveDraft', { ...r.scope, Date: { now: () => 181000 } });
        app._flashAutosaveIndicator = () => {};
        app._sameAnswers = loadMethod(APP, '_sameAnswers');
        if (APP.includes('    _noteSharedDraft(')) app._noteSharedDraft = loadMethod(APP, '_noteSharedDraft', r.scope);
        s.app._noteSharedDraft = (...args) => app._noteSharedDraft?.(...args);
        if (timing === 'after') save.call(app, true);
        s.app._sendDraftNow();
        await settle();
        if (timing === 'before') save.call(app, true);

        const reopen = (more = {}) => {
            const page = recovery({ own: 'A: first B: 6', ownAt: 181000, ownStash: STASH(values),
                onPage: true, formValues: values, ...more });
            for (const [k, v] of r.store) page.store.set(k, v);
            return page;
        };
        const cached = reopen({ fromCache: true });
        assert.equal(await cached.app._recoverDraftFromTeam(), false, 'a cache read cannot replace the local copy');
        const back = reopen();
        assert.equal(await back.app._recoverDraftFromTeam({ intoForm: true }), true);
        assert.deepEqual(back.inputs.map(i => i.value), DOC.fields);
        const typing = reopen();
        await typing.typing(({ inputs }) => { inputs[1].value = '8'; });
        assert.deepEqual(typing.inputs.map(i => i.value), ['worn and torn', '8']);
        r.inputs[0].value = 'still offline';
        loadMethod(APP, 'saveDraft', { ...r.scope, Date: { now: () => 182000 } }).call(app, true);
        const offline = reopen({ own: 'A: still offline B: 6', ownStash: STASH(['still offline', '6']) });
        assert.equal(await offline.app._recoverDraftFromTeam(), false, 'a later local edit has no acknowledgement');
    });
}

// Blur sends the answer before the one-second autosave. A larger draft
// can exceed quota while the small timestamp still fits.
for (const source of ['typing', 'team recovery']) {
    test(source + ' keeps the time of the stored text when the replacement does not fit', async () => {
        const key = 'tourism-02-loc0';
        const old = 'A: first B: 6';
        const r = recovery({ own: old, ownAt: 1000, formValues: DOC.fields });
        r.store.set('marsvet-responses', JSON.stringify(r.app.responses));
        r.scope.localStorage.setItem = (k, v) => {
            if (k === 'marsvet-responses') throw new Error('quota');
            r.store.set(k, v);
        };
        if (source === 'typing') {
            r.app._flashAutosaveIndicator = status => { assert.equal(status, 'error'); };
            const save = loadMethod(APP, 'saveDraft', { ...r.scope, console: { warn() {} }, Date: { now: () => 3000 } });
            save.call(r.app, true);
        } else {
            assert.equal(await r.app._recoverDraftFromTeam(), true);
        }
        assert.equal(r.app.responses['tourism-02'][key], DOC.text);
        assert.ok(r.app._responseSavedAt('tourism-02', key) >= DOC.updatedAt);
        const own = JSON.parse(r.store.get('marsvet-responses'))['tourism-02'][key];
        const ownAt = JSON.parse(r.store.get('marsvet-response-times'))['tourism-02'][key];
        const reload = recovery({ own, ownAt });
        assert.equal(await reload.app._recoverDraftFromTeam(), true);
        assert.equal(reload.app.responses['tourism-02'][key], DOC.text);
    });
}

test('2. the device\'s own copy is as new as the team\'s: nothing changes', async () => {
    const r = recovery({ own: 'A: mine B: 7', ownStash: STASH(['mine', '7']), ownAt: 5000 });
    assert.equal(await r.app._recoverDraftFromTeam(), false);
    assert.equal(r.app.responses['tourism-02']['tourism-02-loc0'], 'A: mine B: 7');
});

test('2. a copy kept before save times were recorded stays the device\'s, with no read', async () => {
    const r = recovery({ own: 'A: mine B: 7', ownStash: STASH(['mine', '7']), ownAt: 0 });
    assert.equal(await r.app._recoverDraftFromTeam(), false);
    assert.equal(r.reads(), 0);
});

test('2. own copy missing or blank: the team\'s answers are saved on the device, with their time', async () => {
    for (const [own, ownStash] of [[null, null], ['A: ___ B: ___', STASH(['', ''])]]) {
        const r = recovery({ own, ownStash });
        assert.equal(await r.app._recoverDraftFromTeam(), true);
        const saved = r.app.responses['tourism-02'];
        assert.equal(saved['tourism-02-loc0'], DOC.text);
        assert.deepEqual(JSON.parse(JSON.stringify(saved['tourism-02-loc0__structured'])), STASH(['worn and torn', '6']));
        assert.match(r.store.get('marsvet-responses'), /worn and torn/);
        assert.equal(JSON.parse(r.store.get('marsvet-response-times'))['tourism-02']['tourism-02-loc0'], 2000);
    }
});

test('2. an older own copy gives way to the newer team draft; the exact value, not only the count (Codex QA on 9a5aa64)', async () => {
    const r = recovery({ own: 'A: Network incident record B: 6', ownStash: STASH(['Network incident record', '6']), ownAt: 1500,
        teamDoc: { ...DOC, text: 'A: Revised register B: 6', fields: ['Revised register', '6'], updatedAt: 1800 } });
    assert.equal(await r.app._recoverDraftFromTeam(), true);
    assert.equal(r.app.responses['tourism-02']['tourism-02-loc0__structured'].fields[0], 'Revised register');
});

test('2. a newer team draft with every answer taken out is the writer\'s deletion: it replaces the older own copy, and the open form empties', async () => {
    const r = recovery({ onPage: true, formValues: ['Network incident record', '6'],
        own: 'A: Network incident record B: 6', ownStash: STASH(['Network incident record', '6']), ownAt: 1500,
        teamDoc: { ...DOC, text: 'A: ___ B: ___', fields: ['', ''], updatedAt: 1800 } });
    assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), true);
    assert.deepEqual(JSON.parse(JSON.stringify(r.app.responses['tourism-02']['tourism-02-loc0__structured'].fields)), ['', '']);
    assert.deepEqual(r.inputs.map((i) => i.value), ['', '']);
});

test('2. one answer taken out, newer than the own copy: the copy without it wins', async () => {
    const r = recovery({ own: 'A: Network incident record B: 6', ownStash: STASH(['Network incident record', '6']), ownAt: 1500,
        teamDoc: { ...DOC, text: 'A: Network incident record B: ___', fields: ['Network incident record', ''], updatedAt: 1800 } });
    assert.equal(await r.app._recoverDraftFromTeam(), true);
    assert.deepEqual(JSON.parse(JSON.stringify(r.app.responses['tourism-02']['tourism-02-loc0__structured'].fields)), ['Network incident record', '']);
});

// Back from two minutes without a network, the phone still took itself for the writer when the Critic's
// empty form arrived: it was "newer", and every answer went from the phone. Fails against the unmodified tree.
test('2. a teammate\'s draft on a phone that was offline: it asks who writes before it gives up its own answers', async () => {
    const mine = { own: 'A: mine B: 7', ownStash: STASH(['mine', '7']), ownAt: 1500, onPage: true, formValues: ['mine', '7'],
        teamDoc: { ...DOC, role: 'critic', text: 'A: ___ B: ___', fields: ['', ''], updatedAt: 1800 } };
    for (const [holder, known, edited] of [['critic', true, false], ['critic', true, true], ['recorder', false, false], ['recorder', true, false]]) {
        let asked = 0;
        const seat = { sure: false, holder: 'recorder', unsure: () => !seat.sure, whenRead: async () => {
            // The first time the wait runs out offline; the next brings the record.
            if (++asked > 1) Object.assign(seat, { sure: known, holder });
        } };
        const r = recovery({ ...mine, edited, writer: () => seat.holder === 'recorder' });
        r.scope.window.MARSVET_RecorderSeat = seat;
        const theirs = holder === 'recorder' && known;     // an earlier lesson's, and the Recorder writes on in it
        assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), theirs);
        assert.equal(asked, 2);
        assert.deepEqual(r.inputs.map((i) => i.value), theirs ? ['', ''] : ['mine', '7']);
        assert.equal(r.app.responses['tourism-02']['tourism-02-loc0'], theirs ? 'A: ___ B: ___' : 'A: mine B: 7');
        assert.deepEqual(r.did, [], 'and nothing is saved over it');
    }
});

test('2. an emptied team draft OLDER than the own copy, or no copy on either side: nothing changes', async () => {
    const older = recovery({ own: 'A: mine B: 7', ownStash: STASH(['mine', '7']), ownAt: 5000,
        teamDoc: { ...DOC, text: 'A: ___ B: ___', fields: ['', ''], updatedAt: 1800 } });
    assert.equal(await older.app._recoverDraftFromTeam(), false);
    assert.equal(older.app.responses['tourism-02']['tourism-02-loc0'], 'A: mine B: 7');
    const none = recovery({ teamDoc: { ...DOC, text: 'A: ___ B: ___', fields: ['', ''] } });
    assert.equal(await none.app._recoverDraftFromTeam(), false);
});

test('2. only the writing device, before the station was sent, from this station\'s own draft', async () => {
    assert.equal(await recovery({ writer: false }).app._recoverDraftFromTeam(), false);
    assert.equal(await recovery({ sent: true }).app._recoverDraftFromTeam(), false);
    assert.equal(await recovery({ teamDoc: { ...DOC, submitted: true } }).app._recoverDraftFromTeam(), false);
    assert.equal(await recovery({ teamDoc: { ...DOC, locationIndex: 1 } }).app._recoverDraftFromTeam(), false);
    assert.equal(await recovery({ teamDoc: { ...DOC, scenarioId: 'tourism-01' } }).app._recoverDraftFromTeam(), false);
    assert.equal(await recovery({ teamDoc: { ...DOC, text: 'A: ___ B: ___', fields: ['', ''] } }).app._recoverDraftFromTeam(), false);
    assert.equal(await recovery({ teamDoc: null }).app._recoverDraftFromTeam(), false);
});

// The team's report as sent (_finalizeTeamDraft), with its blanks.
const SENT = { ...DOC, submitted: true, wordCount: 4, submittedAt: 2001 };
const RECEIPT = 'marsvet-submitted-team_1__tourism-02__loc0';

test('2. the report the team sent: on another device that writes, its answers are in the form and it counts as sent', async () => {
    for (const [byHand, at, why] of [
        [true, '2001', 'as on the device that sent it: nothing to hand in until it is edited'],
        [false, '999', 'the end of an earlier lesson handed it in, by a phone whose clock is ahead: before this one began'],
    ]) {
        const r = recovery({ onPage: true, teamDoc: SENT, byHand });
        assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), true);
        assert.deepEqual(r.inputs.map((i) => i.value), ['worn and torn', '6']);
        const saved = r.app.responses['tourism-02'];
        assert.equal(saved['tourism-02-loc0'], SENT.text);
        assert.deepEqual(JSON.parse(JSON.stringify(saved['tourism-02-loc0__structured'])), STASH(['worn and torn', '6']));
        assert.equal(r.store.get(RECEIPT), at, why);
        assert.equal(r.app.navigation, 1, 'and Next is open');
    }
});

test('2. whose device already holds the same answers: it counts as sent there too, from before the lesson once the lesson is known', async () => {
    const mine = { own: SENT.text, ownStash: STASH(SENT.fields), ownAt: 1990, teamDoc: SENT };
    const r = recovery(mine);
    assert.equal(await r.app._recoverDraftFromTeam(), false);
    assert.equal(r.store.get(RECEIPT), '999');
    const early = recovery({ ...mine, sent: true, receipt: 2001 });   // noted from the record before the lesson was known
    await early.app._recoverDraftFromTeam();
    assert.equal(early.store.get(RECEIPT), '999');
});

test('2. who writes is asked of the seat\'s record: a Recorder\'s phone whose seat has passed copies nothing', async () => {
    let known = false;
    let answer;
    const given = { onPage: true, writer: () => !known, seatRead: new Promise((r) => { answer = r; }) };
    const r = recovery(given);
    const going = r.app._recoverDraftFromTeam({ intoForm: true });
    await settle();
    assert.equal(r.reads(), 0, 'not before the seat is read');
    known = true;
    answer();
    assert.equal(await going, false);
    assert.deepEqual(r.inputs.map((i) => i.value), ['', '']);
    assert.deepEqual(Object.keys(r.app.responses['tourism-02']), []);

    const left = recovery({ seatRead: settle() });
    const wait = left.app._recoverDraftFromTeam();
    left.app.currentScenario = { id: 'tourism-03', locations: [{}] };
    assert.equal(await wait, false);
    assert.equal(left.reads(), 0, 'in another scenario by then');
});

test('2. a teammate in the Recorder\'s seat, whose device kept the accepted report as its text: the answers too', async () => {
    const r = recovery({ own: SENT.text, ownWords: 4, sent: true, receipt: 2500, teamDoc: SENT });
    assert.equal(await r.app._recoverDraftFromTeam(), true);
    const saved = r.app.responses['tourism-02'];
    assert.deepEqual(JSON.parse(JSON.stringify(saved['tourism-02-loc0__structured'])), STASH(['worn and torn', '6']));
    assert.equal('tourism-02-loc0__userWords' in saved, false, 'its words are counted from the answers from now on');
    assert.equal(r.store.get(RECEIPT), '2500', 'the receipt it has stays');
});

test('2. on the device that sent it, nothing changes, and what was typed after Submit stays', async () => {
    const same = recovery({ own: SENT.text, ownStash: STASH(SENT.fields), ownAt: 1990, sent: true, receipt: 1995, teamDoc: SENT });
    assert.equal(await same.app._recoverDraftFromTeam(), false);
    assert.equal(same.store.get(RECEIPT), '1995');
    const typed = recovery({ own: 'A: worn and torn B: 7', ownStash: STASH(['worn and torn', '7']), ownAt: 2600, sent: true, receipt: 1995, teamDoc: SENT });
    assert.equal(await typed.app._recoverDraftFromTeam(), false);
    assert.equal(typed.app.responses['tourism-02']['tourism-02-loc0__structured'].fields[1], '7');
});

test('2. sent from this device and written on since on another one: the newer answers, and it is open again', async () => {
    const newer = { ...DOC, text: 'A: worn and torn B: 7', fields: ['worn and torn', '7'], updatedAt: 3000 };
    const mine = { own: DOC.text, ownStash: STASH(DOC.fields), ownAt: 1990, sent: true };
    const r = recovery({ ...mine, receipt: 1995, teamDoc: newer });
    assert.equal(await r.app._recoverDraftFromTeam(), true);
    assert.equal(r.app.responses['tourism-02']['tourism-02-loc0__structured'].fields[1], '7');
    assert.equal(r.app.forgotten, 1);
    for (const receipt of [3500, true]) {   // a draft older than the receipt, a receipt kept without its time
        const stays = recovery({ ...mine, receipt, teamDoc: newer });
        assert.equal(await stays.app._recoverDraftFromTeam(), false);
        assert.equal(stays.app.forgotten, 0);
    }
});

test('2. a teammate\'s device in a later lesson: the report counts as sent and Next opens; its answers stay the writer\'s', async () => {
    const mate = { writer: false, role: 'navigator', onPage: true };
    const r = recovery({ ...mate, teamDoc: SENT, lessonStart: 9000 });
    assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), false);
    assert.equal(r.store.get(RECEIPT), '2001');
    assert.equal(r.app.navigation, 1);
    assert.deepEqual(Object.keys(r.app.responses['tourism-02']), []);
    const fast = recovery({ ...mate, teamDoc: SENT });
    await fast.app._recoverDraftFromTeam();
    assert.equal(fast.store.get(RECEIPT), '999', 'handed in by a phone whose clock is ahead');
    const outside = recovery({ ...mate, writer: true, role: 'recorder', withdrawn: true, teamDoc: SENT, lessonStart: 9000 });
    assert.equal(await outside.app._recoverDraftFromTeam({ intoForm: true }), false);
    assert.equal(outside.app.navigation, 1, 'Next opens for a student who is not in the research too');
    assert.deepEqual(Object.keys(outside.app.responses['tourism-02']), []);
    for (const [why, given] of Object.entries({
        'sent in the running lesson: the submission itself tells them, after its Undo': { teamDoc: SENT, byHand: true },
        'not sent': { lessonStart: 9000 },
        'no lesson is running': { teamDoc: SENT, lessonStart: 0 },
    })) {
        const no = recovery({ ...mate, ...given });
        assert.equal(await no.app._recoverDraftFromTeam(), false);
        assert.equal(no.store.has(RECEIPT), false, why);
    }
    const known = recovery({ ...mate, teamDoc: SENT, lessonStart: 9000, receipt: 1500 });
    await known.app._recoverDraftFromTeam();
    assert.equal(known.reads(), 0, 'it has its own receipt');
});

test('2. a report sent without its blanks (before 23 Dec 2026) cannot fill the form; a free text can', async () => {
    const { fields, checks, ...bare } = SENT;
    const r = recovery({ onPage: true, teamDoc: bare });
    assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), false);
    assert.equal(r.store.has(RECEIPT), false);
    const text = recovery({ teamDoc: { ...bare, text: 'The coil was worn and torn.' }, form: 'textarea', byHand: true });
    assert.equal(await text.app._recoverDraftFromTeam(), true);
    assert.equal(text.app.responses['tourism-02']['tourism-02-loc0'], 'The coil was worn and torn.');
    assert.equal(text.store.get(RECEIPT), '2001');
});

test('2. the sent report keeps its blanks, within what the database rules take', () => {
    const fin = methodBody(APP, '_finalizeTeamDraft');
    assert.match(fin, /const form = this\._formState\(\);\s*if \(form && form\.fields\.join\('\|'\)\.length <= 60000\) Object\.assign\(payload, form\);\s*db\.collection\('teamDrafts'\)/);
});

test('2. on Team Setup (the station the device recorded): the Recorder\'s copy is brought up to the team\'s; nobody else\'s, and not after a receipt', async () => {
    const st = { scenarioId: 'tourism-02', locationIndex: 0, role: 'recorder' };
    const r = recovery({ station: st });
    assert.equal(await r.app._recoverDraftFromTeam({ station: st }), true);
    assert.equal(r.app.responses['tourism-02']['tourism-02-loc0'], DOC.text);
    const nav = { ...st, role: 'navigator' };
    assert.equal(await recovery({ station: nav, role: 'navigator' }).app._recoverDraftFromTeam({ station: nav }), false);
    assert.equal(await recovery({ station: st, receipt: true }).app._recoverDraftFromTeam({ station: st }), false);
    const other = { ...st, scenarioId: 'tourism-01' };
    assert.equal(await recovery({ station: other }).app._recoverDraftFromTeam({ station: other }), false, 'another lesson');
    assert.equal(await recovery({ station: st, teamDoc: SENT }).app._recoverDraftFromTeam({ station: st }), false, 'sent: nothing left to hand in');
});

// The seat had passed to the Critic while the Recorder was offline, and the page then listed the Recorder's
// own answers. Loaded anew (back from the AR view, a reload), it opened with the Critic's draft in their
// place: the list was gone, and the answers with it. Found 25 Dec 2026; fails without the change.
test('2. on Team Setup, a draft a teammate wrote does not take the place of the Recorder\'s own answers', async () => {
    const st = { scenarioId: 'tourism-02', locationIndex: 0, role: 'recorder' };
    const mine = { station: st, own: 'A: mine B: 7', ownStash: STASH(['mine', '7']), ownAt: 1500 };
    const text = (r) => r.app.responses['tourism-02']['tourism-02-loc0'];
    const kept = recovery({ ...mine, teamDoc: { ...DOC, role: 'critic', updatedAt: 1800 } });
    assert.equal(await kept.app._recoverDraftFromTeam({ station: st }), false);
    assert.equal(text(kept), 'A: mine B: 7');
    // The Recorder's own newer draft, from another device, still comes; and so does a teammate's to an empty phone.
    const newer = recovery({ ...mine, teamDoc: { ...DOC, role: 'recorder', updatedAt: 1800 } });
    assert.equal(await newer.app._recoverDraftFromTeam({ station: st }), true);
    assert.equal(text(newer), DOC.text);
    const empty = recovery({ station: st, teamDoc: { ...DOC, role: 'critic' } });
    assert.equal(await empty.app._recoverDraftFromTeam({ station: st }), true);
    assert.equal(text(empty), DOC.text);
});

test('2. on the writing page: the untouched form shows the team\'s copy; never over anything typed', async () => {
    const r = recovery({ onPage: true });
    assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), true);
    assert.deepEqual(r.inputs.map((i) => i.value), ['worn and torn', '6']);

    const typed = recovery({ onPage: true, edited: true, formValues: ['mine', '7'] });
    await typed.app._recoverDraftFromTeam({ intoForm: true });
    assert.deepEqual(typed.inputs.map((i) => i.value), ['mine', '7'], 'the writer typed: the form is theirs');

    const older = recovery({ onPage: true, formValues: ['Network incident record', '6'],
        own: 'A: Network incident record B: 6', ownStash: STASH(['Network incident record', '6']), ownAt: 1500,
        teamDoc: { ...DOC, text: 'A: Revised register B: 6', fields: ['Revised register', '6'], updatedAt: 1800 } });
    await older.app._recoverDraftFromTeam({ intoForm: true });
    assert.deepEqual(older.inputs.map((i) => i.value), ['Revised register', '6'], 'the untouched older copy follows');
});

// ── Typed while the team's draft is being read ─────────────────────────────

const values = (r) => r.inputs.map((i) => i.value);

test('2. typed before the team\'s answers came, on a form that opened blank: what was typed stays, the rest is the team\'s', async () => {
    for (const teamDoc of [DOC, SENT]) {
        const r = recovery({ onPage: true, teamDoc });
        assert.equal(await r.typing(({ inputs }) => { inputs[1].value = '7'; }), true);
        assert.deepEqual(values(r), ['worn and torn', '7']);
        assert.deepEqual(r.did, ['kept', 'shared'], 'kept on the device and shared, as one text');
        assert.equal(r.store.get(RECEIPT), teamDoc === SENT ? '999' : undefined, 'handed in by an earlier lesson\'s end, it counts as sent until it opens again');
    }
    const back = recovery({ teamDoc: DOC });   // straight back to the station
    await back.typing(({ inputs }) => { inputs[1].value = '7'; });
    assert.deepEqual(values(back), ['worn and torn', '7']);
    const next = recovery({ teamDoc: DOC });   // the form on the page is another station's
    next.app._formStation = 'tourism-02__loc1';
    await next.typing(({ inputs }) => { inputs[1].value = '7'; });
    assert.deepEqual(values(next), ['', '7']);
    const none = recovery({ onPage: true, teamDoc: { ...DOC, text: 'A: ___ B: ___', fields: ['', ''] } });
    assert.equal(await none.typing(({ inputs }) => { inputs[1].value = '7'; }), false);
    assert.deepEqual(none.did, [], 'the team has written nothing yet');
});

test('2. and on to the next station before they came: the report is put together all the same, under its own station', async () => {
    const r = recovery({ onPage: true });
    const read = r.typing(({ inputs }) => { inputs[1].value = '7'; });
    r.app.currentLocationIndex = 1;               // the form stays on the page until the next one opens
    assert.equal(await read, true);
    assert.deepEqual(values(r), ['worn and torn', '7']);
    assert.deepEqual(r.did, ['kept'], 'not shared as the next station\'s');
    assert.equal(r.app.keptAs, 'tourism-02-loc0');
    // The next station's report is open by then: they wait for this one to open again.
    const left = recovery({ onPage: true });
    const coming = left.typing(({ inputs }) => { inputs[1].value = '7'; });
    Object.assign(left.app.responses['tourism-02'], { 'tourism-02-loc0': 'A: ___ B: 7', 'tourism-02-loc0__structured': STASH(['', '7']) });
    left.app._noteResponseSaved('tourism-02', 'tourism-02-loc0', 5000);
    left.app.currentLocationIndex = 1;
    left.app._formStation = 'tourism-02__loc1';
    assert.equal(await coming, false);
    assert.deepEqual(values(left), ['', '7'], 'not into the other station\'s form');
    const late = left.app._lateDrafts.get('team_1__tourism-02__loc0');
    assert.deepEqual([late.text, late.stash.fields[0], late.base.text], [DOC.text, 'worn and torn', undefined]);
    await left.app._recoverDraftFromTeam({ loc: 0 });
    left.app._formStation = 'tourism-02__loc0';          // showWritingTask fills the form with the device's copy, and then:
    assert.equal(left.app._joinTeamAnswers(late.base, late.text, late.stash, 'tourism-02-loc0'), true);
    assert.deepEqual(values(left), ['worn and torn', '7']);
    assert.match(methodBody(APP, 'showWritingTask'), /this\._rehydrateStructuredFromText\(structuredEl, savedDraftForRehydrate\);\s*\}[^{]*if \(late\) \{\s*this\._lateDrafts\.delete\([^;]*;\s*this\._editedSinceOpen = true;\s*this\._joinTeamAnswers\(late\.base, late\.text, late\.stash, draftKeyForRehydrate\);/);
    const seen = recovery({ onPage: true, own: DOC.text, ownStash: STASH(DOC.fields), ownAt: 1500 });
    const again = seen.typing(({ inputs }) => { inputs[1].value = '7'; });
    Object.assign(seen.app.responses['tourism-02'], { 'tourism-02-loc0': 'A: worn and torn B: 7' });
    seen.app._noteResponseSaved('tourism-02', 'tourism-02-loc0', 5000);
    seen.app._formStation = 'tourism-02__loc1';
    await again;
    assert.ok(!seen.app._lateDrafts, 'the form had opened with the team\'s answers: nothing is late');
    const back = recovery({ loc: 1 });            // the end asks for a station other than the one on screen
    assert.equal(await back.app._recoverDraftFromTeam({ loc: 0, intoForm: true }), true);
    assert.equal(back.app.responses['tourism-02']['tourism-02-loc0'], DOC.text);
    assert.ok(!back.app._teamDraftComing, 'and holds up nothing typed here');
});

test('2. on a form that opened with an older copy: only what the writer changed since is theirs', async () => {
    const newer = { ...DOC, text: 'A: Revised register B: 8 C: ___', fields: ['Revised register', '8', ''], updatedAt: 1800 };
    const mine = { onPage: true, formValues: ['Network incident record', '6', 'gone since'],
        own: 'A: Network incident record B: 6 C: gone since', ownStash: STASH(['Network incident record', '6', 'gone since']), ownAt: 1500 };
    const r = recovery({ ...mine, teamDoc: newer });
    await r.typing(({ inputs }) => { inputs[1].value = '7'; });
    assert.deepEqual(values(r), ['Revised register', '7', ''], 'an answer the team took out goes too');
    const emptied = recovery({ ...mine, teamDoc: newer });
    await emptied.typing(({ inputs }) => { inputs[0].value = ''; });
    assert.deepEqual(values(emptied), ['', '8', ''], 'and one the writer has just taken out stays out');
    for (const [why, given] of Object.entries({
        'the device\'s copy is as new': { ...mine, ownAt: 1900, teamDoc: newer },
        'the same answers': { ...mine, teamDoc: { ...newer, text: mine.own } },
    })) {
        const same = recovery(given);
        assert.equal(await same.typing(({ inputs }) => { inputs[1].value = '7'; }), false);
        assert.deepEqual(values(same), ['Network incident record', '7', 'gone since'], why);
    }
    const other = recovery({ onPage: true, teamDoc: { ...DOC, fields: ['one'] } });
    await other.typing(({ inputs }) => { inputs[1].value = '7'; });
    assert.deepEqual(values(other), ['', '7'], 'a form of another shape takes nothing by place');
});

test('2. the boxes: a question the writer has answered stays theirs, the others are the team\'s', async () => {
    const teamDoc = { ...DOC, checks: [true, false, false, true, true] };
    const r = recovery({ onPage: true, teamDoc, groups: ['1', '1', '2', '2', ''] });
    await r.typing(({ boxes }) => { boxes[1].checked = true; });
    assert.deepEqual(r.boxes.map((b) => b.checked), [false, true, false, true, true], 'one answer to a question');
});

test('2. in a free text the team\'s comes first and what was typed follows it, or stands where it was typed, once', async () => {
    const teamDoc = { scenarioId: 'tourism-02', locationIndex: 0, text: 'The coil was iced.', updatedAt: 2000 };
    const free = { onPage: true, form: 'textarea', teamDoc };
    const r = recovery(free);
    const first = r.app._recoverDraftFromTeam();   // the station page asks too
    await Promise.all([first, r.typing(({ box }) => { box.value = 'We cleaned it.'; })]);
    assert.equal(r.box.value, 'The coil was iced.\nWe cleaned it.');
    const older = recovery({ ...free, own: 'The coil', ownAt: 1500, freeText: 'The coil' });
    await older.typing(({ box }) => { box.value += ', and the fan.'; });
    assert.equal(older.box.value, 'The coil was iced., and the fan.');
    const newer = { ...teamDoc, text: 'The fan is worn. The coil is iced.' };
    for (const [typed, becomes, why] of [
        ['The big fan is worn.', 'The big fan is worn. The coil is iced.', 'in the middle'],
        ['The fan is worn and torn.', 'The fan is worn and torn. The coil is iced.', 'before the last full stop'],
        ['The fan is broken!', 'The fan is broken! The coil is iced.', 'one word for another'],
        ['The fan is.', 'The fan is. The coil is iced.', 'a word taken out stays out'],
    ]) {
        const middle = recovery({ ...free, teamDoc: newer, own: 'The fan is worn.', ownAt: 1500, freeText: 'The fan is worn.' });
        const station = middle.app._recoverDraftFromTeam();
        await Promise.all([station, middle.typing(({ box }) => { box.value = typed; })]);
        assert.equal(middle.box.value, becomes, why);
    }
    // The text it stood in is gone: after the team's, in whole words.
    for (const [typed, becomes] of [
        ['A fan. Very worn.', 'The fan is worn. The coil is iced.\nVery worn.'],
        ['A fan.', newer.text],
    ]) {
        const other = recovery({ ...free, teamDoc: newer, own: 'A fan. Worn.', ownAt: 1500, freeText: 'A fan. Worn.' });
        await other.typing(({ box }) => { box.value = typed; });
        assert.equal(other.box.value, becomes);
    }
});

test('2. a report opened again in the lesson does not count as sent once more, and one typed into before the app knew opens then', async () => {
    const mine = { onPage: true, own: SENT.text, ownStash: STASH(SENT.fields), ownAt: 1990, formValues: SENT.fields, teamDoc: SENT };
    const opened = recovery({ ...mine, openedAgain: true });
    await opened.typing(({ inputs }) => { inputs[1].value = '7'; });
    assert.equal(opened.store.has(RECEIPT), false, 'so what is typed leaves the phone');
    assert.equal(opened.app.navigation, 0, 'and Next stays closed');
    const blank = recovery({ onPage: true, teamDoc: SENT, openedAgain: true });   // left open, and the form blank since
    await blank.app._recoverDraftFromTeam({ intoForm: true });
    assert.equal(blank.store.has(RECEIPT), false);
    const early = recovery({ ...mine, sent: true, receipt: 1995, reopens: true });
    await early.typing(({ inputs }) => { inputs[1].value = '7'; });
    assert.deepEqual(early.did, ['open again', 'shared']);
    assert.deepEqual(values(early), ['worn and torn', '7']);
    const left = recovery({ ...mine, sent: true, receipt: 1995, reopens: true });
    await left.app._recoverDraftFromTeam({ intoForm: true });
    assert.deepEqual(left.did, [], 'untouched, it stays sent');
});

test('2. nothing typed goes out before the team\'s draft has been read, or half a minute has passed', async () => {
    const s = sender({ values: ['mine', ''], edited: true });
    s.app._teamDraftComing = { at: 'tourism-02__loc0', words: false };
    s.app._sendDraftNow();
    assert.equal(s.writes.length, 0);
    assert.equal(s.app._teamDraftComing.words, true, 'it waits');
    s.app._teamDraftComing = { at: 'tourism-02__loc1', words: false };
    s.app._formStation = 'tourism-02__loc1';
    s.app._sendDraftNow();
    assert.equal(s.writes.length, 0, 'a form still in the page from the station before goes out under none');
    s.app._formStation = 'tourism-02__loc0';
    s.app._sendDraftNow();
    assert.equal(s.writes.length, 1, 'another station\'s draft holds nothing up');

    const holds = (at = 'tourism-02__loc0') => {
        const h = { sent: 0, timers: [] };
        h.app = { _sendDraftNow() { h.sent++; }, _draftLocationKey: () => at };
        h.read = new Promise((go) => { h.answer = go; });
        loadMethod(APP, '_holdDraftUntil', { setTimeout: (f, ms) => h.timers.push([f, ms]), clearTimeout() {} }).call(h.app, h.read, 'tourism-02__loc0');
        return h;
    };
    const words = holds();
    words.app._teamDraftComing.words = true;
    let over = null;
    words.app._teamDraftComing.over.then(() => { over = words.sent; });
    await settle();
    assert.equal(over, null);
    words.answer();
    await settle();
    assert.equal(words.sent, 1, 'the read is back');
    assert.equal(words.app._teamDraftComing, null);
    assert.equal(over, 1, 'and Submit, or the lesson\'s end, goes on');
    const slow = holds();
    slow.app._teamDraftComing.words = true;
    assert.equal(slow.timers[0][1], 30000);
    slow.timers[0][0]();
    assert.equal(slow.sent, 1, 'no answer');
    for (const [why, h, typed] of [['nothing was typed', holds(), false], ['at another station by then', holds('tourism-02__loc1'), true]]) {
        h.app._teamDraftComing.words = typed;
        h.answer();
        await settle();
        assert.equal(h.sent, 0, why);
    }
    const setup = recovery({ station: { scenarioId: 'tourism-02', locationIndex: 0, role: 'recorder' } });
    await setup.app._recoverDraftFromTeam({ station: { scenarioId: 'tourism-02', locationIndex: 0, role: 'recorder' } });
    assert.equal('_teamDraftComing' in setup.app, false, 'Team Setup has no form to hold');
});

test('2. Submit, pressed before the team\'s answers came, waits for them, 5 s at most; the lesson\'s end calls it off', async () => {
    const submits = async (then) => {
        const timers = [];
        let came;
        const app = {
            at: 'tourism-02__loc0',
            _draftLocationKey() { return this.at; },
            _teamDraftComing: { at: 'tourism-02__loc0', over: new Promise((r) => { came = r; }) },
        };
        let goesOn = 'waits';
        const wait = loadMethod(APP, '_waitForTeamDraft', { setTimeout: (f, ms) => timers.push([f, ms]) });
        wait.call(app).then((r) => { goesOn = r; });
        await settle();
        assert.equal(goesOn, 'waits');
        then({ app, came, timers });
        await settle();
        assert.equal(app._cancelSubmitReview, null);
        return goesOn;
    };
    assert.equal(await submits(({ came }) => came()), true);
    assert.equal(await submits(({ timers }) => { assert.equal(timers[0][1], 5000); timers[0][0](); }), true);
    assert.equal(await submits(({ app }) => app._cancelSubmitReview()), false, 'the end hands the report in itself');
    assert.equal(await submits(({ app, came }) => { app.at = 'tourism-02__loc1'; came(); }), false, 'at another station by then');
});

test('2. the station page and the writing page share one read, and the form still fills', async () => {
    const r = recovery({ onPage: true });
    const first = r.app._recoverDraftFromTeam();
    const second = r.app._recoverDraftFromTeam({ intoForm: true });
    await Promise.all([first, second]);
    assert.equal(r.reads(), 1);
    assert.deepEqual(r.inputs.map((i) => i.value), ['worn and torn', '6']);
});

test('2. the phone saves its copy as the page hides or unloads, not a second later', () => {
    const wired = methodBody(APP, '_ensureDraftInputWired');
    assert.match(wired, /if \(document\.visibilityState === 'hidden'\) \{ this\._flushDraftAutosave\(\); this\._flushDraftPublish\(\); \}/);
    assert.match(wired, /addEventListener\('pagehide', \(\) => \{ this\._flushDraftAutosave\(\); this\._flushDraftPublish\(\); \}\)/);
    assert.match(methodBody(APP, 'saveDraft'), /this\._noteResponseSaved\(this\.currentScenario\.id, draftKey, Date\.now\(\), writeOk\);/);
});

test('2. the writing page asks on opening, and the station page once per station', () => {
    const open = methodBody(APP, 'showWritingTask');
    assert.match(open, /if \(!quiet\) this\._recoverDraftFromTeam\(\{ intoForm: true \}\);/);
    assert.match(open, /if \(\(savedDraftForRehydrate \|\| savedStashForRehydrate\) && structuredEl/);
    const render = methodBody(APP, 'renderCurrentLocation');
    assert.match(render, /if \(!this\._draftRecoveryTried\.has\(at\)\) \{\s*this\._draftRecoveryTried\.add\(at\);\s*this\._recoverDraftFromTeam\(\);/);
});

// ── 3. The end's station, from the device's own record ──────────────────────

function station({ inMemory = null, pointer = null, lesson = 'tourism-02', role = 'recorder' } = {}) {
    const started = [];
    const SCEN = { id: 'tourism-02', locations: [{}, {}, {}] };
    const app = {
        currentScenario: inMemory,
        currentLocationIndex: 0,
        currentRole: role,
        teamName: 'Team Summit',
        _endingLessonScenarioId: lesson,
        _readActiveScenario: () => pointer,
        _scenarioDataById: (id) => (id === 'tourism-02' ? SCEN : id === 'tourism-01' ? { id, locations: [{}] } : null),
        _seatHolder: () => 'recorder',
        _enterSeat() {},
    };
    const window = { LA: { isActive: false, trackSessionStart: (...a) => started.push(a) } };
    app.restore = loadMethod(APP, '_restoreStationForCapture', { window });
    return { app, started };
}

test('3. the station in memory, of the ending lesson: as it is', () => {
    const s = station({ inMemory: { id: 'tourism-02', locations: [{}] } });
    assert.equal(s.app.restore(), true);
});

test('3. none in memory (AR view, reload, Team Setup): the station the device\'s record names, for the ending lesson only', () => {
    const s = station({ pointer: { scenarioId: 'tourism-02', locationIndex: 1, role: 'recorder' } });
    assert.equal(s.app.restore(), true);
    assert.equal(s.app.currentScenario.id, 'tourism-02');
    assert.equal(s.app.currentLocationIndex, 1);
    assert.equal(s.started.length, 1, 'the analytics session starts, so the report reaches Grading');

    assert.equal(station({ pointer: { scenarioId: 'tourism-01', locationIndex: 0 } }).app.restore(), false, 'another lesson');
    assert.equal(station({ pointer: null }).app.restore(), false);
    assert.equal(station({ inMemory: { id: 'tourism-01', locations: [{}] }, pointer: null }).app.restore(), false,
        'another week open in memory is not the lesson\'s');
});

test('3. no role on the device and none in its record: nothing is sent', () => {
    assert.equal(station({ role: '', pointer: { scenarioId: 'tourism-02', locationIndex: 0 } }).app.restore(), false);
    const s = station({ role: '', pointer: { scenarioId: 'tourism-02', locationIndex: 0, role: 'recorder' } });
    assert.equal(s.app.restore(), true);
    assert.equal(s.app.currentRole, 'recorder');
});
