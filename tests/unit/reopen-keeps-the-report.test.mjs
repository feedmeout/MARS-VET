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
 *      never over anything typed and never from another station;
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
        _teamDraftHoldsWork: loadMethod(APP, '_teamDraftHoldsWork'),
        _hasRealWrittenContent: realContent,
    };
    app._sendDraftNow = loadMethod(APP, '_sendDraftNow', { document, window: {} });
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

test('1. a fresh station (no team draft, or a blank one): the blank form still goes out, once', async () => {
    for (const teamDoc of [null, { scenarioId: 'tourism-02', locationIndex: 0, text: 'A: ___ B: ___', fields: ['', ''], checks: [] }]) {
        const s = sender({ values: ['', ''], teamDoc });
        s.app._sendDraftNow();
        await settle(); await settle();
        assert.equal(s.writes.length, 1, 'the idle-writer card counts from it');
        assert.deepEqual(s.writes[0].fields, ['', '']);
    }
});

test('1. a read that fails sends nothing blank', async () => {
    const s = sender({ values: ['', ''], readFails: true });
    s.app._sendDraftNow();
    await settle(); await settle();
    assert.equal(s.writes.length, 0);
});

test('1. typed into (answers cleared by the writer), or holding answers: sent at once, no read', async () => {
    const cleared = sender({ values: ['', ''], edited: true, teamDoc: { text: 'x', fields: ['worn', 'torn'] } });
    cleared.app._sendDraftNow();
    assert.equal(cleared.writes.length, 1);
    assert.equal(cleared.reads(), 0);
    const filled = sender({ values: ['worn', ''] });
    filled.app._sendDraftNow();
    assert.equal(filled.writes.length, 1);
    assert.equal(filled.reads(), 0);
});

test('1. the report is untouched when it opens, and touched once the writer types', () => {
    assert.match(methodBody(APP, 'showWritingTask'), /this\._editedSinceOpen = false;/);
    assert.match(methodBody(APP, '_noteWritingInput'), /^\{\s*\/\/[^\n]*\n\s*this\._editedSinceOpen = true;/);
});

// ── 2. The team's answers back on the writer's device ──────────────────────

const DOC = { scenarioId: 'tourism-02', locationIndex: 0, text: 'A: worn and torn B: 6', fields: ['worn and torn', '6'], checks: [] };

function recovery({ own = null, ownStash = null, teamDoc = DOC, writer = true, sent = false, onPage = false,
    formValues = ['', ''], edited = false, loc = 0 } = {}) {
    let reads = 0;
    const store = new Map();
    const inputs = formValues.map((v) => ({ value: v }));
    const structured = {
        style: { display: 'block' },
        querySelectorAll: (sel) => (sel === 'input.template-field' ? inputs : []),
    };
    const screen = { classList: { contains: (c) => c === 'active' && onPage } };
    const document = {
        getElementById: (id) => (id === 'structured-response' ? structured : id === 'writing-screen' ? screen : null),
    };
    const localStorage = { setItem: (k, v) => store.set(k, v), getItem: (k) => store.get(k) ?? null };
    const responses = { 'tourism-02': {} };
    if (own !== null) responses['tourism-02']['tourism-02-loc0'] = own;
    if (ownStash) responses['tourism-02']['tourism-02-loc0__structured'] = ownStash;
    const db = {
        collection: () => ({ doc: () => ({ get: () => { reads++; return Promise.resolve({ exists: !!teamDoc, data: () => teamDoc }); } }) }),
    };
    const app = {
        currentScenario: { id: 'tourism-02' },
        currentLocationIndex: loc,
        responses,
        _editedSinceOpen: edited,
        _isDesignatedWriter: () => writer,
        _collectionWithdrawn: () => false,
        _revisionReadOnly: () => false,
        _outsideTheLesson: () => false,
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
    app._recoverDraftFromTeam = loadMethod(APP, '_recoverDraftFromTeam', scope);
    app._fillBlankFormFromOwnCopy = loadMethod(APP, '_fillBlankFormFromOwnCopy', scope);
    return { app, reads: () => reads, store, inputs };
}

test('2. the device\'s own copy holds the answers: no read, nothing changes', async () => {
    const r = recovery({ own: 'A: mine B: 7', ownStash: { fields: ['mine', '7'], checks: [], fieldCount: 2, checkCount: 0 } });
    assert.equal(await r.app._recoverDraftFromTeam(), false);
    assert.equal(r.reads(), 0);
    assert.equal(r.app.responses['tourism-02']['tourism-02-loc0'], 'A: mine B: 7');
});

test('2. own copy missing or blank: the team\'s answers are saved on the device', async () => {
    for (const [own, ownStash] of [[null, null], ['A: ___ B: ___', { fields: ['', ''], checks: [], fieldCount: 2, checkCount: 0 }]]) {
        const r = recovery({ own, ownStash });
        assert.equal(await r.app._recoverDraftFromTeam(), true);
        const saved = r.app.responses['tourism-02'];
        assert.equal(saved['tourism-02-loc0'], DOC.text);
        assert.deepEqual(JSON.parse(JSON.stringify(saved['tourism-02-loc0__structured'])),
            { fields: ['worn and torn', '6'], checks: [], fieldCount: 2, checkCount: 0 });
        assert.match(r.store.get('marsvet-responses'), /worn and torn/);
    }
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

test('2. on the writing page: the blank, untouched form is filled; never over a typed answer', async () => {
    const r = recovery({ onPage: true });
    assert.equal(await r.app._recoverDraftFromTeam({ intoForm: true }), true);
    assert.deepEqual(r.inputs.map((i) => i.value), ['worn and torn', '6']);

    const typed = recovery({ onPage: true, edited: true });
    await typed.app._recoverDraftFromTeam({ intoForm: true });
    assert.deepEqual(typed.inputs.map((i) => i.value), ['', ''], 'the writer typed: the form is theirs');

    const partly = recovery({ onPage: true, formValues: ['', 'mine'] });
    await partly.app._recoverDraftFromTeam({ intoForm: true });
    assert.deepEqual(partly.inputs.map((i) => i.value), ['', 'mine']);
});

test('2. the station page and the writing page share one read, and the form still fills', async () => {
    const r = recovery({ onPage: true });
    const first = r.app._recoverDraftFromTeam();
    const second = r.app._recoverDraftFromTeam({ intoForm: true });
    await Promise.all([first, second]);
    assert.equal(r.reads(), 1);
    assert.deepEqual(r.inputs.map((i) => i.value), ['worn and torn', '6']);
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
