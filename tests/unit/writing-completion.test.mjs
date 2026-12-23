// Fails against the unmodified tree: 12 of 12.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Script } from 'node:vm';
import { appSource, loadUmd } from './source.mjs';

const script = new Script(appSource() + '\nnew class extends MARSVETApp { init() {} }()', { filename: 'app.js' });

function page(store = new Map()) {
    const timers = new Map();
    const els = {};
    for (const id of ['team-response', 'structured-response', 'guided-freeform', 'scaffold-content',
        'prev-location-btn', 'next-location-btn', 'writing-screen', 'ar-screen', 'task-instruction',
        'checklist-items', 'sentence-starters']) {
        els[id] = {
            style: {}, value: '', dataset: {}, listeners: {},
            addEventListener(type, fn) { this.listeners[type] = fn; },
            classList: { add() {}, remove() {}, contains: () => id === 'writing-screen' },
            querySelector: () => null, querySelectorAll: () => [],
        };
    }
    const ta = els['team-response'];
    const form = els['structured-response'];
    form.style.display = 'none';
    const document = {
        readyState: 'loading', addEventListener() {}, getElementById: id => els[id] || null,
        querySelector: () => null, querySelectorAll: () => [], body: {}, documentElement: {},
    };
    const localStorage = {
        getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k),
    };
    const window = {
        localStorage, document, navigator: {}, location: { search: '' }, addEventListener() {}, scrollTo() {},
        CollabUI: { trackTypingActivity() {} },
    };
    const app = script.runInNewContext({
        document, window, localStorage, sessionStorage: localStorage, navigator: window.navigator, location: window.location,
        console, URLSearchParams, mvAlert() {}, setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
    });
    window.i18nT = (k, fallback) => fallback;
    const task = { instruction: { en: 'Write the report', el: 'Γράψε την αναφορά' } };
    Object.assign(app, {
        currentScenario: { id: 's', locations: [{ writingTask: task }, { writingTask: task }] },
        currentLocationIndex: 1, teamId: 't', studentId: 'me',
        _fetchTeamCompletionTruth: async () => ({ drafts: [{ submitted: true, text: 'first' }] }),
        _renderFinishScenarioCta(show) { this.finish = show; },
        showCompletion() { this.completed = true; },
        _isPaperStudent: () => false, _revisionReadOnly: () => false, _isDesignatedWriter: () => true,
        _resolveWritingSupports: null, _setWritingHelpOnArrival: null, escapeHTML: s => s,
        _updateFillCount: null, _bindFillCount: null, _reportSentHere: null,
    });
    for (const name of ['_advanceNarrativeToStation', '_unsubscribeTeamDraft', '_relocateChromeIntoScreen',
        '_renderTaskTypeBadge', '_renderToldTicks', 'renderSceneObservations', '_renderDemoTeamShared',
        'loadScaffolding', '_renderTaskInstruction', 'updateWritingProgressStrip', 'renderHotspotChecklist',
        '_enterSeat', '_applyWritingRoleGate', '_noteWritingInput', '_flashAutosaveIndicator',
        'renderCurrentLocation', '_finalizeTeamDraft', '_noteTeamReportSent', '_setWritingSurfacesReadOnly',
        '_recoverDraftFromTeam']) {
        app[name] = () => {};
    }
    return { app, ta, form, els, timers, window };
}

test('a failed autosave cannot give the older device copy a newer timestamp', () => {
    const store = new Map();
    const { app, ta, window, els, timers } = page(store);
    delete app._flashAutosaveIndicator;
    const indicator = els['writing-autosave-indicator'] = { textContent: '', style: {} };
    ta.value = 'Older';
    app.saveDraft(true);
    app._noteResponseSaved('s', 's-loc1', 100);
    const set = window.localStorage.setItem;
    window.localStorage.setItem = (key, value) => {
        if (key === 'marsvet-responses') throw new Error('quota');
        set(key, value);
    };
    ta.value = 'Newer';
    app.saveDraft(true);
    const reopened = page(store).app;
    assert.equal(reopened.responses.s['s-loc1'], 'Older');
    assert.equal(reopened._responseSavedAt('s', 's-loc1'), 100);
    assert.equal(app.responses.s['s-loc1'], 'Newer');
    for (const fn of timers.keys()) fn();
    assert.match(indicator.textContent, /Could not save/);
    window.localStorage.setItem = set;
    app.saveDraft(true);
    assert.match(indicator.textContent, /Saved/);
});

test('MV-X-01: an autosave or checked box cannot enable Next or Finish', () => {
    const { app, ta, els } = page();
    ta.value = 'Draft';
    app.saveDraft(true);
    app._refreshLocationNav();
    assert.equal(app.finish, false);
    app.currentLocationIndex = 0;
    app.responses.s['s-loc0'] = '[X]';
    app._refreshLocationNav();
    assert.equal(els['next-location-btn'].disabled, true);
    assert.equal(app._resolveLocationResponse(app.responses.s, 0, null).text, '[X]');
});

test('MV-X-01: a live team draft leaves the current station unfinished', async () => {
    const { app } = page();
    app._fetchTeamCompletionTruth = async () => ({ drafts: [
        { submitted: true, text: 'first' }, { submitted: false, text: 'still writing' },
    ] });
    await app.proceedAfterWriting();
    assert.ok(!app.completed);
    assert.equal(await app._firstUnfinishedWritingLocation(), 1);
    app._fetchTeamCompletionTruth = async () => ({ degraded: true });
    assert.equal(await app._firstUnfinishedWritingLocation(), null);
});

test('MV-X-01: a real submission survives reload, Undo removes its receipt and keeps the text', async () => {
    const store = new Map();
    const { app, ta } = page(store);
    ta.value = 'The report';
    app.proceedAfterWriting = () => {};
    await app._submitWritingTaskInner();
    app.teamId = 'other';
    assert.equal(await app._firstUnfinishedWritingLocation(), 1);
    const resumed = page(store).app;
    assert.equal(await resumed._firstUnfinishedWritingLocation(), null);
    resumed._refreshLocationNav();
    assert.equal(resumed.finish, true);
    resumed._retractTeamSubmission({ scenarioId: 's', locationIndex: 1 });
    assert.equal(resumed.finish, false);
    const undone = page(store).app;
    assert.equal(undone.responses.s['s-loc1'], 'The report');
    assert.equal(await undone._firstUnfinishedWritingLocation(), 1);
    undone._onPendingSubmissionFinalized('t__s__loc1', { scenarioId: 's', locationIndex: 1, responseText: 'Team report' });
    assert.equal(undone.finish, true);
    assert.equal(await page(store).app._firstUnfinishedWritingLocation(), null);
    const watcher = page();
    watcher.window.localStorage.setItem = () => { throw new Error('quota'); };
    watcher.app._onPendingSubmissionFinalized('t__s__loc1', { scenarioId: 's', locationIndex: 1, responseText: 'Team report' });
    assert.equal(watcher.app.finish, true);
});

test('MV-X-01: only a newer unsubmitted team draft on a healthy read invalidates a local receipt', () => {
    const store = new Map();
    const { app } = page(store);
    app._saveSubmissionReceipt(app._teamDraftId());
    const key = 'marsvet-submitted-t__s__loc1';
    const at = Number(store.get(key));
    const draft = { submitted: false, text: 'Draft', updatedAt: at };
    const truth = { drafts: [null, draft] };
    const resolve = (device, data) => device._resolveLocationResponse({ 's-loc1': 'Report' }, 1, data, true);
    assert.equal(resolve(app, truth).text, 'Report');
    draft.updatedAt++;
    assert.equal(resolve(app, { ...truth, degraded: true }).text, 'Report');
    const resumed = page(store).app;
    assert.equal(resolve(resumed, null).text, 'Report');
    assert.equal(resolve(resumed, truth), null);
    assert.ok(!store.has(key));
    assert.equal(resolve(app, truth), null);
    assert.equal(resolve(app, null), null);
    assert.ok(at > 1);
});

test('MV-X-01: a receipt saved before receipts carried a time still counts', () => {
    const store = new Map([['marsvet-submitted-t__s__loc1', '1']]);
    const { app } = page(store);
    const truth = { drafts: [null, { submitted: false, text: 'Draft', updatedAt: Date.now() }] };
    assert.equal(app._resolveLocationResponse({ 's-loc1': 'Report' }, 1, truth, true).text, 'Report');
    assert.equal(store.get('marsvet-submitted-t__s__loc1'), '1');
});

for (const surface of ['ta', 'form']) {
    test('MV-X-02: the ' + surface + ' timer saves under the key captured on input', () => {
        const p = page();
        p.app.showWritingTask();
        p.ta.value = 'Station two';
        if (surface === 'form') {
            p.form.style.display = 'block';
            p.form.querySelectorAll = sel => sel === 'input.template-field' ? [{ value: 'Station two' }] : [];
        }
        p[surface].listeners.input();
        p.app.currentLocationIndex = 0;
        for (const [fn, ms] of p.timers) if (ms === 1000) fn();
        assert.equal(p.app.responses.s['s-loc1'], 'Station two');
        assert.equal(p.app.responses.s['s-loc0'], undefined);
        if (surface === 'form') assert.equal(p.app.responses.s['s-loc1__structured'].fields[0], 'Station two');
    });
}

for (const exit of ['Back', 'Previous']) {
    test('MV-X-02: ' + exit + ' flushes both pending autosaves before changing station', () => {
        const { app, ta, form, timers } = page();
        app.showWritingTask();
        ta.value = 'Station two';
        ta.listeners.input();
        form.listeners.input();
        assert.equal(timers.size, 2);
        if (exit === 'Back') app.showScreen('ar-screen');
        else app.navigateLocation(-1);
        assert.equal(timers.size, 0);
        assert.equal(app.responses.s['s-loc1'], 'Station two');
        if (exit === 'Back') app.navigateLocation(-1);
        assert.equal(app.responses.s['s-loc0'], undefined);
    });
}

test('MV-X-10: HIGH without controls accepts free writing, including a prose-only template', () => {
    const { app, ta, form, els } = page();
    form.querySelectorAll = sel => sel === 'input[type="checkbox"]' && form.innerHTML.includes('type="checkbox"') ? [{}] : [];
    for (const template of ['', 'Instructions only', 'Status: [ ] Ready']) {
        app.currentScaffolding = { high: { template } };
        app.switchScaffoldLevel('high');
        const free = !template.includes('[ ]');
        assert.equal(els['guided-freeform'].style.display, free ? 'block' : 'none');
        assert.equal(form.style.display, free ? 'none' : 'block');
        if (free) {
            ta.value = 'A free answer';
            assert.equal(app._getWritingResponseStats().filledFields, 1);
            assert.equal(app.collectWritingResponse(), ta.value);
        }
    }
});

test('MV-X-41: only the other choices on the same labelled line are unticked before saving', () => {
    const { app, form } = page();
    app.showWritingTask();
    const html = app.renderStructuredTemplate('Status: [X] Normal [ ] Warning [ ] Critical\nStatus: [X] Yes [ ] No\n| [X] | [X] |');
    const boxes = [...html.matchAll(/<input type="checkbox"[^>]*>/g)].map(([tag]) => ({
        dataset: { group: tag.match(/data-group="([^"]+)"/)?.[1] }, checked: tag.includes(' checked'), matches: () => true,
    }));
    form.querySelectorAll = () => boxes;
    let saved;
    app.saveDraft = () => { saved = boxes.map(b => b.checked); };
    boxes[2].checked = true;
    form.listeners.change({ target: boxes[2] });
    assert.deepEqual(saved, [false, false, true, true, false, true, true]);
    assert.ok(boxes[0].dataset.group);
    assert.equal(boxes[0].dataset.group, boxes[1].dataset.group);
    assert.notEqual(boxes[0].dataset.group, boxes[3].dataset.group);
    assert.equal(boxes[5].dataset.group, undefined);
});

test('MV-C-25: a replacement gets a new version and rejects the previous Undo and commit', async () => {
    let now = 1000, doc;
    const { SessionLock: lock } = loadUmd('ar-app/js/session-lock.js', {
        document: { addEventListener() {} }, Date: { now: () => now },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => now } } },
    });
    lock.db = {
        collection: () => ({ doc: () => ({ set(data) { doc = data; } }) }),
        runTransaction: fn => fn({
            get: () => ({ exists: !!doc, data: () => doc }),
            delete() { doc = null; }, update(ref, data) { Object.assign(doc, data); },
        }),
    };
    const data = { teamId: 't', scenarioId: 's', locationIndex: 1 };
    const id = await lock.writePendingSubmission({ ...data, responseText: 'first' });
    const first = doc.version;
    now += 5000;
    assert.equal(await lock.writePendingSubmission({ ...data, responseText: 'second' }), id);
    assert.equal((await lock.undoSubmission(id, 'critic', first)).undone, false);
    assert.equal((await lock.commitSubmission(id, first)).committed, false);
    assert.equal(doc.responseText, 'second');
    assert.equal(doc.version, now);
    assert.equal((await lock.commitSubmission(id, now)).committed, true);
    assert.equal(doc.status, 'final');
    await lock.writePendingSubmission(data);
    assert.equal((await lock.undoSubmission(id, 'critic', now)).undone, true);
    assert.equal(doc, null);
    const rescued = [];
    lock.commitSubmission = async (...args) => rescued.push(args);
    lock.db.collection = () => ({ where: () => ({ onSnapshot(fn) {
        fn({ docChanges: () => [{ type: 'added', doc: { id, data: () => ({ status: 'pending', version: first, pendingUntilMs: 1 }) } }] });
    } }) });
    lock.initPendingSubmissionsListener({ teamId: 't' });
    assert.deepEqual(rescued, [[id, first]]);
});

function pendingPage() {
    const p = page();
    delete p.app._setWritingSurfacesReadOnly;
    const strips = [], commits = [], undos = [];
    p.window.MarsStates = { renderUndoStrip(opts) {
        const strip = { ...opts, dismissed: false, dismiss() { this.dismissed = true; } };
        strips.push(strip);
        return strip;
    } };
    p.window.SessionLock = {
        commitSubmission: (...args) => commits.push(args), undoSubmission: (...args) => undos.push(args),
    };
    const button = p.els['submit-btn'] = { disabled: false, dataset: {}, style: {} };
    p.app.currentRole = 'recorder';
    const data = { scenarioId: 's', locationIndex: 1, version: 10 };
    const appear = (id, report) => p.app._onPendingSubmissionAppeared(id, report, { isLive: true });
    return { ...p, data, appear, strips, commits, undos, button };
}

test('MV-C-25: a new version restarts the strip and timer once, with the right version on both callbacks', () => {
    const { appear, data, strips, commits, undos, timers } = pendingPage();
    appear('a', data);
    const [old] = timers.keys();
    appear('a', data);
    assert.equal(strips.length, 1);
    appear('a', { ...data, version: 11 });
    assert.equal(strips.length, 2);
    assert.ok(strips[0].dismissed);
    assert.ok(!timers.has(old));
    assert.equal(timers.size, 1);
    strips[1].onUndo();
    assert.deepEqual(undos, [['a', 'recorder', 11]]);
    for (const fn of timers.keys()) fn();
    assert.deepEqual(commits, [['a', 11]]);
});

test('a disconnect when Undo expires retries only the same pending version', async () => {
    const { app, window, appear, data, timers, strips } = pendingPage();
    const calls = [];
    window.SessionLock.commitSubmission = async (...args) => {
        calls.push(args);
        return calls.length === 2 ? { committed: true } :
            { committed: false, reason: 'error', error: { code: 'unavailable' } };
    };
    const fire = async () => {
        const [fn] = timers.keys();
        timers.delete(fn);
        await fn();
    };
    appear('a', data);
    await fire();
    assert.equal(timers.size, 1, 'no new snapshot arrives when the connection returns');
    await fire();
    assert.deepEqual(calls, [['a', 10], ['a', 10]]);
    assert.equal(timers.size, 0);
    assert.equal(strips.length, 1, 'the retry never restarts Undo');
    appear('b', data);
    const attempt = fire();
    app._onPendingSubmissionRemoved('b', data);
    await attempt;
    assert.equal(timers.size, 0, 'removal while the transaction runs cancels the retry');
});

test('MV-C-26: returning restores the pending report without restarting it, and local Undo handles stay independent', () => {
    const { app, appear, data, strips, timers, ta, button, window, undos } = pendingPage();
    const id = 't__s__loc1';
    const other = { ...data, locationIndex: 0 };
    appear(id, data);
    const [timer] = timers.keys();
    app._hideUndoStrips();
    app.currentLocationIndex = 0;
    app._applyWritingRoleGate = () => app._setWritingSurfacesReadOnly(false);
    app.showWritingTask();
    assert.ok(!ta.readOnly && !button.disabled && strips[0].dismissed);
    app.currentLocationIndex = 1;
    app.showWritingTask();
    assert.ok(ta.readOnly && button.disabled);
    assert.equal(button.dataset.pending, 'true');
    assert.equal(button.textContent, '✓ Submitted');
    assert.equal(strips.length, 2);
    assert.equal(strips[1].pendingUntil, strips[0].pendingUntil);
    assert.deepEqual([...timers.keys()], [timer]);
    strips[1].onUndo();
    assert.deepEqual(undos, [[id, 'recorder', data.version]]);
    app._onPendingSubmissionRemoved(id, data);
    const disposed = [];
    window.MarsStates.showUndoWindow = () => {
        const index = app.currentLocationIndex;
        return { dispose() { disposed.push(index); } };
    };
    app._localSubmitFallback({ ...data, key: 's:1' });
    app.currentLocationIndex = 0;
    app._localSubmitFallback({ ...other, key: 's:0' });
    app._onPendingSubmissionRemoved(id, data);
    assert.deepEqual(disposed, [1]);
    app._onPendingSubmissionFinalized('t__s__loc0', other);
    assert.deepEqual(disposed, [1, 0]);
});

test('MV-C-26: other stations have their own timers and never lock or clear this report', () => {
    const { app, appear, data, strips, timers, commits, ta, button } = pendingPage();
    const other = { ...data, locationIndex: 0 };
    appear('b', other);
    assert.ok(!ta.readOnly && !button.disabled);
    appear('a', data);
    const active = strips.at(-1);
    app._onPendingSubmissionFinalized('old', { ...other, scenarioId: 'week-0' });
    assert.equal(timers.size, 2);
    app._onPendingSubmissionRemoved('b', other);
    assert.equal(timers.size, 1);
    assert.ok(!active.dismissed && ta.readOnly && button.disabled);
    for (const fn of timers.keys()) fn();
    assert.deepEqual(commits, [['a', 10]]);
    app._onPendingSubmissionFinalized('a', data);
    assert.ok(active.dismissed);
    assert.ok(!button.disabled);
});
