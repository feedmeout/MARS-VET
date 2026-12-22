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
 *      replaced the team's report, in a second lesson above all;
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
    assert.match(methodBody(APP, 'showWritingTask'), /this\._editedSinceOpen = false;/);
    assert.match(methodBody(APP, '_noteWritingInput'), /^\{\s*\/\/[^\n]*\n\s*this\._editedSinceOpen = true;/);
});

// ── 2. The team's answers back on the writer's device ──────────────────────

const DOC = { scenarioId: 'tourism-02', locationIndex: 0, text: 'A: worn and torn B: 6', fields: ['worn and torn', '6'], checks: [], updatedAt: 2000 };

function recovery({ own = null, ownStash = null, ownAt = 0, ownWords, teamDoc = DOC, writer = true, sent = false, onPage = false,
    formValues = ['', ''], edited = false, loc = 0, station = null, role = 'recorder', receipt = false, form = 'structured', lessonStart = 1000 } = {}) {
    let reads = 0;
    const store = new Map();
    if (ownAt) store.set('marsvet-response-times', JSON.stringify({ 'tourism-02': { 'tourism-02-loc0': ownAt } }));
    if (receipt) store.set('marsvet-submitted-team_1__tourism-02__loc0', receipt === true ? '1' : String(receipt));
    const inputs = formValues.map((v) => ({ value: v }));
    const structured = {
        style: { display: 'block' },
        querySelectorAll: (sel) => (sel === 'input.template-field' ? inputs : []),
    };
    const screen = { classList: { contains: (c) => c === 'active' && onPage } };
    const document = {
        getElementById: (id) => (id === 'structured-response' ? structured : id === 'writing-screen' ? screen : null),
    };
    const localStorage = { setItem: (k, v) => store.set(k, v), getItem: (k) => (store.has(k) ? store.get(k) : null) };
    const responses = { 'tourism-02': {} };
    if (own !== null) responses['tourism-02']['tourism-02-loc0'] = own;
    if (ownStash) responses['tourism-02']['tourism-02-loc0__structured'] = ownStash;
    if (ownWords !== undefined) responses['tourism-02']['tourism-02-loc0__userWords'] = ownWords;
    const db = {
        collection: () => ({ doc: () => ({ get: () => { reads++; return Promise.resolve({ exists: !!teamDoc, data: () => teamDoc }); } }) }),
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
        _isDesignatedWriter: () => writer,
        _collectionWithdrawn: () => false,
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
    const scope = { document, localStorage };
    for (const m of ['_recoverDraftFromTeam', '_fillFormFromOwnCopy', '_readTeamDraft', '_responseSavedAt', '_noteResponseSaved',
        '_reportReceipt', '_noteReportSentElsewhere']) {
        app[m] = loadMethod(APP, m, scope);
    }
    return { app, reads: () => reads, store, inputs };
}

const STASH = (fields) => ({ fields, checks: [], fieldCount: fields.length, checkCount: 0 });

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
    const r = recovery({ onPage: true, teamDoc: SENT });
    assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), true);
    assert.deepEqual(r.inputs.map((i) => i.value), ['worn and torn', '6']);
    const saved = r.app.responses['tourism-02'];
    assert.equal(saved['tourism-02-loc0'], SENT.text);
    assert.deepEqual(JSON.parse(JSON.stringify(saved['tourism-02-loc0__structured'])), STASH(['worn and torn', '6']));
    assert.equal(r.store.get(RECEIPT), '2001', 'as on the device that sent it: nothing to hand in until it is edited');
    assert.equal(r.app.navigation, 1, 'and Next is open');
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
    for (const [why, given] of Object.entries({
        'sent in the running lesson: the submission itself tells them, after its Undo': { teamDoc: SENT },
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
    const text = recovery({ teamDoc: { ...bare, text: 'The coil was worn and torn.' }, form: 'textarea' });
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

test('2. on the writing page: the untouched form shows the team\'s copy; never over anything typed', async () => {
    const r = recovery({ onPage: true });
    assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), true);
    assert.deepEqual(r.inputs.map((i) => i.value), ['worn and torn', '6']);

    const typed = recovery({ onPage: true, edited: true });
    await typed.app._recoverDraftFromTeam({ intoForm: true });
    assert.deepEqual(typed.inputs.map((i) => i.value), ['', ''], 'the writer typed: the form is theirs');

    const older = recovery({ onPage: true, formValues: ['Network incident record', '6'],
        own: 'A: Network incident record B: 6', ownStash: STASH(['Network incident record', '6']), ownAt: 1500,
        teamDoc: { ...DOC, text: 'A: Revised register B: 6', fields: ['Revised register', '6'], updatedAt: 1800 } });
    await older.app._recoverDraftFromTeam({ intoForm: true });
    assert.deepEqual(older.inputs.map((i) => i.value), ['Revised register', '6'], 'the untouched older copy follows');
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
    assert.match(methodBody(APP, 'saveDraft'), /this\._noteResponseSaved\(this\.currentScenario\.id, draftKey, Date\.now\(\)\);/);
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
