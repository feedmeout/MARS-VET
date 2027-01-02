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
 *
 * The first form of the change waited for the refused report's draft to land, and then took back whatever stood at the station: the
 * report sent again meanwhile, or the teammate's. It also took an Undo for a refusal where the sender's phone, on a slow line, heard
 * of the Undo before it had the report's time. Against that form 3 of the 4 cases on it fail (the Undo with no connection passes).
 *
 * The last two cases are of 2 January 2027: a phone that lost the network again before it had read who has the seat kept the check
 * beside the teammate's report. Against the tree before them the first fails.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appSource, loadMethod } from './source.mjs';

const APP = appSource();
const ID = 'T1__tourism-01__loc0';
const STATION = { scenarioId: 'tourism-01', locationIndex: 0 };
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((ok) => setImmediate(ok)); };

/** @param {{landed?: boolean, seat?: string[], slow?: boolean, onLine?: boolean}} [opts] landed: the server takes the team's draft;
 *  seat: the holder at each reading of the record; slow: the drafts land when land() says so */
function phone({ landed = true, seat = ['critic'], slow = false, onLine = true } = {}) {
    const store = new Map(), alerts = [], drafts = [], strips = [], els = {}, landing = [], sends = [];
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
        if (slow) return new Promise((ok) => landing.push(ok));
        return landed ? Promise.resolve() : Promise.reject(Object.assign(new Error('refused'), { code: 'permission-denied' }));
    } }) }), runTransaction: async () => {} };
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
            writePendingSubmission: (sent) => { sends.push(sent); return new Promise((ok) => { answer = ok; }); }, commitSubmission: async () => ({}),
        },
    };
    const scope = {
        window,
        document: { activeElement: null, body: {}, createElement: () => el('new' + Math.random()),
            querySelector: (s) => (s === '.screen.active' ? { id: active } : null), querySelectorAll: () => [],
            getElementById: (id) => (['submit-btn', 'team-response', 'feedback-section', 'writing-result'].includes(id) ? el(id) : null) },
        localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
        MARSVETApp: { OFFLINE_SUBMIT_TIMEOUT_MS: 6000 }, navigator: { onLine },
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
        _showPendingSubmission() {}, _applyWritingRoleGate() {},
        _publishDraft() {}, _setWritingSurfacesReadOnly() {}, _roleLabel: (r) => r, showScreen(id) { active = id; }, renderCurrentLocation() {},
    };
    for (const name of ['submitWritingTask', '_submitWritingTaskInner', '_writingSubmitKey', '_writingSubmitKeyFor', '_seatHolder',
        '_onPendingSubmissionRemoved', '_pendingDocIsForCurrentLocation', '_noteTeamReportSent', '_reportSentHere',
        '_restoreSubmitButtonAffordance', '_localSubmitFallback', '_saveSubmissionReceipt', '_markWritingAnalyticsCommitted',
        '_retractTeamSubmission', '_dropReportCheck', '_forgetReportSent', '_finalizeTeamDraft', '_sendTurnedDown', '_tellSeatPassed', '_teamSentItself',
        '_stationReportSent', '_onPendingSubmissionAppeared', '_onPendingSubmissionFinalized', '_dropCheckOfReplaced']) {
        if (/^_drop/.test(name) && !APP.includes(name + '(data) {')) continue;   // the unmodified tree
        app[name] = loadMethod(APP, name, scope);
    }
    return {
        app, alerts, drafts, strips, feedback: el('feedback-section'), result: el('writing-result'), active: () => active,
        async submit() { await app.submitWritingTask(); await settle(); },
        async refused() { answer(null); await settle(); },
        async accepted() { answer(ID); await settle(); },
        async land(n) { landing[n](); await settle(); },
        /** The listener's word that the report is gone, with no server time: this phone had only its own copy. */
        async gone() { app._onPendingSubmissionRemoved(ID, { ...STATION, version: sends.at(-1).version, recordedAt: null, recorderStudentId: 'S1' }); await settle(); },
        /** A report of the station comes to this phone, a teammate's by default. */
        async came(report = {}) {
            const data = { ...STATION, version: 7, recordedAt: { toMillis: () => 1 }, recorderStudentId: 'S2', submittedByRole: 'critic',
                responseText: 'the coil is iced up', status: 'pending', ...report };
            app[data.status === 'final' ? '_onPendingSubmissionFinalized' : '_onPendingSubmissionAppeared'](ID, data, { remainingMs: 30000 });
            await settle();
        },
        sentVersion: () => sends.at(-1).version,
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

test('a report sent again before the refused one\'s draft lands stays sent', async () => {
    const p = phone({ seat: ['recorder'], slow: true });
    await p.submit();
    await p.refused();
    await p.gone();
    assert.equal(p.drafts.length, 1, 'the draft of the refused report is still on its way');
    await p.submit();
    assert.equal(p.drafts.length, 2);
    await p.land(0);
    await p.accepted();
    await p.land(1);
    assert.equal(p.drafts.length, 2, 'nothing is taken back');
    assert.equal(p.drafts[1].payload.submitted, true);
    assert.equal(p.app._stationReportSent(), true);
    assert.equal(p.feedback.style.display, 'block', 'its check stays on the page');
});

test('nor is a teammate\'s report, sent while that draft was on its way, taken back', async () => {
    const p = phone({ slow: true });
    await p.submit();
    await p.refused();
    p.app._noteTeamReportSent(STATION, true);
    await p.land(0);
    assert.equal(p.drafts.length, 1);
});

test('an Undo that the sender\'s phone hears of before the report\'s time is an Undo', async () => {
    const p = phone({ seat: ['recorder'], slow: true });
    await p.submit();
    await p.accepted();
    p.finish();
    await p.gone();
    assert.deepEqual(p.alerts, ['Report withdrawn']);
    assert.equal(p.drafts.length, 2, 'taken back at once, before a second Submit');
    assert.equal(p.drafts[1].payload.submitted, false);
});

test('an Undo with no connection is queued at once and stands when the line is back, also under a second report', async () => {
    const p = phone({ seat: ['recorder'], slow: true, onLine: false });
    await p.submit();
    p.strips.at(-1).options.onUndo();
    await settle();
    assert.deepEqual(p.drafts.map((d) => d.payload.submitted), [true, false]);
    await p.accepted();
    await p.gone();
    await p.land(0);
    await p.land(1);
    assert.equal(p.drafts.at(-1).payload.submitted, false);
    assert.equal(p.app._stationReportSent(), false);
    const before = p.drafts.length;
    await p.submit();
    for (let n = 2; n < before; n++) await p.land(n);
    assert.equal(p.drafts.length, before + 1);
    assert.equal(p.drafts.at(-1).payload.submitted, true);
    assert.equal(p.app._stationReportSent(), true);
});

test('the network gone again before the seat was read: the check goes when the teammate\'s report comes', async () => {
    for (const status of ['pending', 'final']) {
        const p = phone({ seat: ['recorder'] });
        await p.submit();
        await p.refused();
        assert.equal(p.feedback.style.display, 'block', 'the phone does not know why it was refused');
        await p.came({ status });
        assert.equal(p.feedback.style.display, 'none', status);
        assert.equal(p.result.textContent, '', status);
        assert.ok(!p.strips.some((s) => s.live), status);
    }
});

test('the check stays for this phone\'s own report that was taken late, and another station\'s page is left alone', async () => {
    for (const status of ['pending', 'final']) {
        const p = phone({ seat: ['recorder'], onLine: false });
        await p.submit();
        await p.accepted();
        await p.came({ status, version: p.sentVersion(), recorderStudentId: 'S1' });
        assert.equal(p.feedback.style.display, 'block', status);
        assert.match(p.result.textContent, /3 of 5/, status);

        const on = phone({ seat: ['recorder'] });
        await on.submit();
        await on.refused();
        on.app.currentLocationIndex = 1;
        await on.came({ status });
        assert.equal(on.feedback.style.display, 'block', status + ': the page shows the next station by now');
    }
});
