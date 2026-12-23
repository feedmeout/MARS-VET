/**
 * Typing in the structured template counts as typing turns (MV-X-22).
 *
 * The typing turns (cases_collaborative_contribution, through
 * CollabUI.trackTypingActivity) are the main stream of the exported
 * turn_balance. In the full-support weeks, and after a teacher's support
 * bump, the team types into the structured template instead of the free
 * writing box, so the template's input listener has to count turns too, or
 * the measure changes meaning with the week and with the intervention. The
 * words it passes are the ones typed into the blanks, never the template's
 * printed labels, which CASES would add to wordsContributed.
 *
 * BEHAVIOURAL: app.js is loaded, showWritingTask binds its real listeners on
 * stand-in elements, and the listeners are fired.
 *
 * Fails against the unmodified tree: 1 of 4.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Script } from 'node:vm';
import { appSource } from './source.mjs';

const script = new Script(appSource() + '\nnew class extends MARSVETApp { init() {} }()', { filename: 'app.js' });

function page({ collaboration = true } = {}) {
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
    const document = {
        readyState: 'loading', addEventListener() {}, getElementById: (id) => els[id] || null,
        querySelector: () => null, querySelectorAll: () => [], body: {}, documentElement: {},
    };
    const store = new Map();
    const localStorage = {
        getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k),
    };
    const turns = [];
    const timers = [];
    const window = {
        localStorage, document, navigator: {}, location: { search: '' }, addEventListener() {}, scrollTo() {},
        CollabUI: { trackTypingActivity: (role, text) => turns.push([role, text]) },
    };
    const app = script.runInNewContext({
        document, window, localStorage, sessionStorage: localStorage, navigator: window.navigator, location: window.location,
        console, URLSearchParams, mvAlert() {}, setTimeout: (fn, ms) => { timers.push(ms); return timers.length; },
        clearTimeout() {},
    });
    window.i18nT = (k, fallback) => fallback;
    const task = { instruction: { en: 'Write the report', el: 'Γράψε την αναφορά' } };
    Object.assign(app, {
        currentScenario: { id: 's', locations: [{ writingTask: task }] },
        currentLocationIndex: 0, teamId: 't', studentId: 'S001', currentRole: 'recorder',
        collaborationEnabled: collaboration,
        _isPaperStudent: () => false, _revisionReadOnly: () => false, _isDesignatedWriter: () => true,
        _resolveWritingSupports: null, _setWritingHelpOnArrival: null, escapeHTML: (s) => s,
        _updateFillCount: null, _bindFillCount: null, _reportSentHere: null,
    });
    for (const name of ['_advanceNarrativeToStation', '_unsubscribeTeamDraft', '_relocateChromeIntoScreen',
        '_renderTaskTypeBadge', '_renderToldTicks', 'renderSceneObservations', '_renderDemoTeamShared',
        'loadScaffolding', '_renderTaskInstruction', 'updateWritingProgressStrip', 'renderHotspotChecklist',
        '_enterSeat', '_applyWritingRoleGate', '_noteWritingInput', '_flashAutosaveIndicator',
        'renderCurrentLocation', '_finalizeTeamDraft', '_noteTeamReportSent', '_setWritingSurfacesReadOnly',
        'saveDraft']) {
        app[name] = () => {};
    }
    // The HIGH-support surface: the template shown, two blanks filled, and its
    // printed labels around them.
    const form = els['structured-response'];
    const blanks = [
        { value: 'Coil iced over', getAttribute: () => 'Coil condition' },
        { value: ' Fan stopped ', getAttribute: () => 'Fan' },
        { value: '', getAttribute: () => 'Door seal' },
    ];
    const template = {
        querySelectorAll: (sel) => (sel === 'input.template-field' ? blanks : []),
    };
    form.querySelector = (sel) => (sel === '.structured-template' ? template : null);
    return { app, els, form, turns, timers, window };
}

test('one character after a restored report is not a paste, but a new long addition still counts', () => {
    const { app, els, form, window } = page();
    const text = 'The temperature is too high. Please check the fan and the door seal.';
    app.responses = { s: { 's-loc0': text } };
    form.style.display = 'none';
    app.showWritingTask();
    const changes = [];
    window.LA = { trackTextChange: (_, type, data) => changes.push([type, data.charsAdded]) };
    const ta = els['team-response'];
    assert.equal(ta.value, text);
    ta.value += 'x';
    ta.listeners.input();
    assert.deepEqual(changes, []);
    ta.value += 'y'.repeat(60);
    ta.listeners.input();
    assert.deepEqual(changes, [['rapid_addition', 60]]);
});

test('the first edit after a teammate’s report arrives starts from its length', () => {
    const { app, els, form, window } = page();
    form.style.display = 'none';
    app.showWritingTask();
    app._isDesignatedWriter = () => false;
    app._announceWatchUpdate = () => {};
    const ta = els['team-response'];
    app._applyDraftToReadOnlyForm({ text: 'a'.repeat(75), locationIndex: 0 });
    assert.equal(ta.value.length, 75);
    app._isDesignatedWriter = () => true;
    window.LA = { trackTextChange: assert.fail };
    ta.value += 'x';
    ta.listeners.input();
});

test('typing in the structured template is a typing turn, with the words typed into the blanks', () => {
    const { app, els, form, turns } = page();
    app.showWritingTask();
    form.style.display = 'block';
    els['guided-freeform'].style.display = 'none';
    assert.equal(typeof form.listeners.input, 'function', 'the template has an input listener');
    form.listeners.input();
    assert.equal(turns.length, 1, 'one call per input; the 5 s turn window is CollabUI\'s');
    assert.equal(turns[0][0], 'recorder');
    assert.equal(turns[0][1], 'Coil iced over\nFan stopped');
    assert.doesNotMatch(turns[0][1], /Coil condition|Door seal/, 'no printed label is counted as typed');
});

test('the free-writing box still counts its own text', () => {
    const { app, els, turns } = page();
    app.showWritingTask();
    els['team-response'].value = 'The coil is iced';
    els['team-response'].listeners.input();
    assert.deepEqual(turns.map((t) => t.slice()), [['recorder', 'The coil is iced']]);
});

test('both surfaces follow the same switch: collaboration off counts no turns', () => {
    const { app, els, form, turns } = page({ collaboration: false });
    app.showWritingTask();
    form.style.display = 'block';
    form.listeners.input();
    els['team-response'].listeners.input && els['team-response'].listeners.input();
    assert.equal(turns.length, 0);
});

test('a failing tracker never stops the template\'s autosave', () => {
    const { app, form, timers } = page();
    app.showWritingTask();
    form.style.display = 'block';
    app.collectWritingResponse = () => { throw new Error('boom'); };
    app._getWritingResponseStats = () => { throw new Error('boom'); };
    const before = timers.filter((ms) => ms === 1000).length;
    assert.doesNotThrow(() => form.listeners.input());
    assert.equal(timers.filter((ms) => ms === 1000).length, before + 1, 'the 1 s autosave was still scheduled');
});
