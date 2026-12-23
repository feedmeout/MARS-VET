/**
 * A send that got no answer within OFFLINE_SUBMIT_TIMEOUT_MS leaves the form
 * open under the phone's own 30-second strip. What the writer does there, a
 * correction sent again or an Undo and more typing, is newer than whatever
 * the server answers afterwards.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const ID = 'T1__tourism-01__loc0';
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(ok => setImmediate(ok)); };

function phone() {
    const timers = [], strips = [], sent = [], published = [], els = {}, store = new Map();
    let answer, server = null;
    const el = id => (els[id] ||= { id, dataset: {}, style: {}, disabled: false, readOnly: false, value: '', textContent: '',
        focus() {}, closest: () => null, querySelectorAll: () => [], setAttribute() {}, classList: { contains: () => true, add() {}, remove() {} } });
    const text = el('team-response');
    const scope = {
        window: {
            i18nT: (_key, fallback) => fallback,
            MarsStates: {
                showSubmitReview: async () => 'submit',
                showUndoWindow: options => { const strip = { options, dispose() {}, confirm() {}, hide() {} }; strips.push(strip); return strip; },
                renderUndoStrip: () => ({ dismiss() {} })
            },
            SessionLock: {
                PENDING_COLLECTION: 'pendingSubmissions', PENDING_WINDOW_MS: 30000, isInitialized: false,
                db: {
                    collection: () => ({ doc: id => ({ id, set: async () => {} }) }),
                    runTransaction: work => work({ get: async () => ({ exists: !!server, data: () => server }), delete: () => { server = null; } })
                },
                writePendingSubmission: report => { sent.push(report); return new Promise(ok => { answer = ok; }); },
                commitSubmission: async () => ({})
            }
        },
        document: { activeElement: null, body: {}, querySelector: () => null, querySelectorAll: () => [],
            getElementById: id => ['submit-btn', 'team-response'].includes(id) ? el(id) : null },
        localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
        MARSVETApp: { OFFLINE_SUBMIT_TIMEOUT_MS: 6000 }, navigator: { onLine: true }, firebase: undefined,
        setTimeout: (run, ms) => { timers.push({ run, ms }); return timers.length; },
        clearTimeout: id => { if (id) timers[id - 1].ms = null; }, requestAnimationFrame: run => run(),
        mvAlert() {}, console: { warn() {}, error() {}, log() {} }
    };
    const app = {
        teamId: 'T1', studentId: 'S1', currentRole: 'recorder', currentLanguage: 'en',
        currentScenario: { id: 'tourism-01', locations: [{ writingTask: {} }, {}] }, currentLocationIndex: 0,
        _revisionReadOnly: () => false, _isScenarioCompleted: () => false, _isDesignatedWriter: () => true,
        _outsideTheLesson: () => false, _writerNotInResearch: () => false, _reportClosed: () => false,
        _getWritingResponseStats: () => ({ mode: 'freeform', userText: text.value, filledFields: 1, checkedChecks: 0, totalFields: 0 }),
        collectWritingResponse: () => text.value, _vocabularyUsed: () => [], saveDraft() {}, _finalizeTeamDraft() {}, _hidePhaseNotice() {},
        _teamDraftId: () => ID, _teamDraftIdFor: () => ID, _draftWriterUid: () => null, _refreshLocationNav() {},
        proceedAfterWriting() {}, _persistWritingCommitted() {}, _publishDraft: () => published.push(text.value),
        _setWritingSurfacesReadOnly(on) { text.readOnly = on; }
    };
    for (const name of ['submitWritingTask', '_submitWritingTaskInner', '_writingSubmitKey', '_writingSubmitKeyFor',
        '_onPendingSubmissionAppeared', '_onPendingSubmissionRemoved', '_showPendingSubmission', '_pendingDocIsForCurrentLocation',
        '_noteTeamReportSent', '_reportSentHere', '_restoreSubmitButtonAffordance', '_localSubmitFallback', '_saveSubmissionReceipt',
        '_markWritingAnalyticsCommitted', '_retractTeamSubmission', '_forgetReportSent']) {
        app[name] = loadMethod(APP, name, scope);
    }
    return {
        app, text, sent, strips, published,
        async write(words) { text.value = words; await app.submitWritingTask(); await settle(); },
        async noAnswer() { timers.filter(t => t.ms === 6000).forEach(t => { t.ms = null; t.run(); }); await settle(); },
        /** The server takes the last report: the listener brings it, then the write settles. */
        async answered() {
            server = { ...sent.at(-1), status: 'pending', recordedAt: { toMillis: () => 1 } };
            app._onPendingSubmissionAppeared(ID, server, { remainingMs: 28000 });
            answer(ID);
            await settle();
        },
        async gone(report = sent.at(-1)) { app._onPendingSubmissionRemoved(ID, report); await settle(); }
    };
}

test('a correction goes out after a slow first send, whether or not the first one arrived meanwhile', async () => {
    for (const arrived of [true, false]) {
        const p = phone();
        await p.write('first text');
        await p.noAnswer();
        if (arrived) await p.answered();
        assert.equal(p.text.readOnly, false, 'the form is open');
        await p.write('corrected text');
        assert.deepEqual(p.sent.map(report => report.responseText), ['first text', 'corrected text']);
    }
});

test('a report another phone sent meanwhile still stops this one', async () => {
    const p = phone();
    p.text.value = 'mine';
    const sending = p.app.submitWritingTask();
    p.app._noteTeamReportSent({ scenarioId: 'tourism-01', locationIndex: 0 }, true);
    await sending;
    assert.deepEqual(p.sent, []);
});

test('what is typed after Undo stays when the network answers later, and the team gets to see it', async () => {
    const p = phone();
    await p.write('first text');
    await p.noAnswer();
    p.strips[0].options.onUndo();
    p.text.value = 'first text, and three sentences more';
    await p.answered();
    await p.gone();
    assert.equal(p.text.value, 'first text, and three sentences more');
    assert.deepEqual(p.published, ['first text, and three sentences more']);

    p.text.value = '';
    await p.gone();
    assert.equal(p.text.value, 'first text', 'an empty box gets the report back');
});

test('after Undo the report can be sent again at once', async () => {
    const p = phone();
    await p.write('first text');
    await p.noAnswer();
    await p.answered();
    p.strips[0].options.onUndo();
    await p.write('second text');
    assert.deepEqual(p.sent.map(report => report.responseText), ['first text', 'second text']);
});
