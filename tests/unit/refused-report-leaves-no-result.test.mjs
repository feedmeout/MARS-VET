/**
 * No result stands on a student's page for a report that the server refused.
 *
 * The Recorder's phone was out of touch for more than 90 s, a teammate took the
 * seat, and the Recorder still pressed Submit. The page shows the report's check
 * at once, and the server refuses the report (firestore.rules,
 * currentReportWriter). The page took the check back only where its listener on
 * the team's reports had drawn the phone's own copy before the refusal: on a slow
 * phone whose listener had no first answer yet, the check, the mark that opens
 * Next and a finished story all stayed, with no report behind them. The team's
 * draft, accepted a moment after the refusal, counted as sent for every teammate.
 *
 * And a finished story that such a refusal opened again said "Your team withdrew
 * the last report", which nobody had.
 *
 * Fails against the unmodified tree: 4 of 5 (a teammate's Undo passes).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const ID = 'T1__tourism-01__loc0';
const STATION = { scenarioId: 'tourism-01', locationIndex: 0 };
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((ok) => setImmediate(ok)); };

/** @param {{landed?: boolean, seat?: string[]}} [opts] landed: the server takes the team's draft; seat: the holder at each reading of the record */
function phone({ landed = true, seat = ['critic'] } = {}) {
    const store = new Map(), alerts = [], drafts = [], strips = [], els = {};
    let answer, reads = 0, active = 'writing-screen';
    const el = (id) => (els[id] ||= {
        id, dataset: {}, style: {}, disabled: false, value: '', textContent: '', kids: [],
        get innerHTML() { return this.kids.length ? 'x' : ''; }, set innerHTML(v) { this.kids = []; this.textContent = v; },
        get firstChild() { return this.kids[0] || null; },
        appendChild(k) { this.kids.push(k); }, getClientRects: () => [], scrollIntoView() {}, focus() {},
        closest: () => null, querySelector: () => null, querySelectorAll: () => [], setAttribute() {},
        classList: { contains: () => true, add() {}, remove() {} },
    });
    const known = () => seat[Math.min(reads, seat.length) - 1] || 'recorder';
    const db = { collection: () => ({ doc: (id) => ({ id, set: (payload, opts) => {
        drafts.push({ payload, merge: !!(opts && opts.merge) });
        return landed ? Promise.resolve() : Promise.reject(Object.assign(new Error('refused'), { code: 'permission-denied' }));
    } }) }) };
    const window = {
        i18nT: (_k, fallback) => fallback,
        MARSVET_RecorderSeat: {
            state: () => ({ holder: known() }), unsure: () => known() === 'recorder',
            whenRead: async () => { reads++; }, lessonId: () => 'L1',
        },
        MarsStates: {
            showSubmitReview: async () => 'submit',
            showUndoWindow: (options) => { const s = { options, live: true, dispose() { s.live = false; }, confirm() {}, hide() {} }; strips.push(s); return s; },
            renderUndoStrip: () => ({ dismiss() {} }),
        },
        CASES: { validateInfoIntegration: () => ({ score: 0.6 }), exportResearchData: () => ({ summary: {} }) },
        CollabUI: { createIntegrationFeedback: () => ({ isConnected: true, querySelector: () => ({ textContent: 'Report check: 3 of 5 checked answers match' }) }) },
        SessionLock: {
            PENDING_COLLECTION: 'pendingSubmissions', PENDING_WINDOW_MS: 30000, isInitialized: false, db,
            writePendingSubmission: () => new Promise((ok) => { answer = ok; }), commitSubmission: async () => ({}),
        },
    };
    const scope = {
        window,
        document: { activeElement: null, body: {}, createElement: () => el('new' + Math.random()),
            querySelector: (s) => (s === '.screen.active' ? { id: active } : null), querySelectorAll: () => [],
            getElementById: (id) => (['submit-btn', 'team-response', 'feedback-section', 'writing-result'].includes(id) ? el(id) : null) },
        localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        MARSVETApp: { OFFLINE_SUBMIT_TIMEOUT_MS: 6000 }, navigator: { onLine: true },
        firebase: { apps: [{}], firestore: () => db },
        setTimeout: () => 0, clearTimeout() {}, requestAnimationFrame: (run) => run(), MutationObserver: undefined,
        mvAlert: (text, o) => { alerts.push((o && o.title) || text); return Promise.resolve(); }, LA: undefined,
        console: { warn() {}, error() {}, log() {} },
    };
    const text = el('team-response');
    text.value = 'the coil is covered with thick frost';
    const app = {
        teamId: 'T1', studentId: 'S1', currentRole: 'recorder', currentLanguage: 'en', collaborationEnabled: true, casesEnabled: true,
        currentScenario: { id: 'tourism-01', locations: [{ writingTask: {} }] }, currentLocationIndex: 0, responses: {},
        _revisionReadOnly: () => false, _isScenarioCompleted: () => false,
        _isDesignatedWriter: () => known() === 'recorder', _collectionWithdrawn: () => false,
        _outsideTheLesson: () => false, _writerNotInResearch: () => false, _reportClosed: () => false,
        _liveSessionEnded: () => false, _liveWindowSpent: () => false,
        _getWritingResponseStats: () => ({ mode: 'freeform', userText: text.value, filledFields: 1, checkedChecks: 0, totalFields: 0 }),
        collectWritingResponse: () => text.value, saveDraft() {}, _hidePhaseNotice() {}, _cancelDraftPublish() {}, _formState: () => null,
        _readCasesTileSnapshot: () => null, _teamChannelKey: () => 'T1', _teamDraftId: () => ID, _teamDraftIdFor: () => ID,
        _getDb: () => db, _draftWriterUid: () => 'uid-1', _refreshLocationNav() {}, proceedAfterWriting() {}, _persistWritingCommitted() {},
        _publishDraft() {}, _setWritingSurfacesReadOnly() {}, _roleLabel: (r) => r, showScreen(id) { active = id; }, renderCurrentLocation() {},
    };
    for (const name of ['submitWritingTask', '_submitWritingTaskInner', '_writingSubmitKey', '_writingSubmitKeyFor', '_seatHolder',
        '_onPendingSubmissionRemoved', '_pendingDocIsForCurrentLocation', '_noteTeamReportSent', '_reportSentHere',
        '_restoreSubmitButtonAffordance', '_localSubmitFallback', '_saveSubmissionReceipt', '_markWritingAnalyticsCommitted',
        '_retractTeamSubmission', '_dropReportCheck', '_forgetReportSent', '_finalizeTeamDraft', '_sendTurnedDown', '_tellSeatPassed', '_teamSentItself',
        '_stationReportSent']) {
        if (name === '_dropReportCheck' && !APP.includes('_dropReportCheck(data) {')) continue;   // the unmodified tree
        app[name] = loadMethod(APP, name, scope);
    }
    return {
        app, alerts, drafts, strips, feedback: el('feedback-section'), result: el('writing-result'), active: () => active,
        async submit() { await app.submitWritingTask(); await settle(); },
        async refused() { answer(null); await settle(); },
        finished: () => JSON.parse(store.get('marsvet-completed-scenarios') || '[]'),
        finish() { store.set('marsvet-completed-scenarios', '["tourism-01"]'); active = 'completion-screen'; },
    };
}

test('the check of a refused report goes, and the station counts as open again', async () => {
    const p = phone();
    await p.submit();
    assert.equal(p.feedback.style.display, 'block', 'the check shows at once');
    assert.match(p.result.textContent, /3 of 5/);
    await p.refused();
    assert.equal(p.feedback.style.display, 'none');
    assert.equal(p.result.textContent, '', 'nor is it read out');
    assert.equal(p.app._stationReportSent(), false, 'Next waits for the teammate\'s report');
    assert.ok(p.strips.length && !p.strips.some((s) => s.live), 'nothing is left to undo');
    assert.deepEqual(p.alerts, ['The critic now writes the report']);
});

test('the team\'s draft that landed after the refusal no longer counts as sent; one that was refused too is left to the teammate', async () => {
    const took = phone({ landed: true });
    await took.submit();
    assert.equal(took.drafts.at(-1).payload.submitted, true);
    await took.refused();
    assert.equal(took.drafts.length, 2);
    assert.equal(took.drafts[1].payload.submitted, false);
    assert.equal(took.drafts[1].merge, true, 'the words stay for the teammate');

    const kept = phone({ landed: false });
    await kept.submit();
    await kept.refused();
    assert.equal(kept.drafts.length, 1, 'the teammate\'s live draft is not touched');
    assert.equal(kept.app._stationReportSent(), false);
});

test('the seat\'s record may take longer than one reading', async () => {
    const p = phone({ seat: ['recorder', 'recorder', 'critic'] });
    await p.submit();
    await p.refused();
    assert.equal(p.feedback.style.display, 'none');
    assert.deepEqual(p.alerts, ['The critic now writes the report']);
});

test('a finished story is open again, and nobody is said to have withdrawn a report', async () => {
    for (const listener of [false, true]) {
        const p = phone();
        await p.submit();
        p.finish();
        if (listener) p.app._onPendingSubmissionRemoved(ID, { ...STATION, recordedAt: null, recorderStudentId: 'S1' });
        await p.refused();
        assert.deepEqual(p.finished(), []);
        assert.equal(p.active(), 'ar-screen');
        assert.deepEqual(p.alerts, ['The critic now writes the report']);
    }
});

test('a teammate\'s Undo still says so, and takes the team\'s record back', async () => {
    const p = phone({ seat: ['recorder'] });
    await p.submit();
    p.finish();
    p.app._onPendingSubmissionRemoved(ID, { ...STATION, recordedAt: { toMillis: () => 1 }, recorderStudentId: 'S1' });
    await settle();
    assert.deepEqual(p.alerts, ['Report withdrawn']);
    assert.equal(p.drafts.at(-1).payload.submitted, false);
});
