/**
 * Any teammate's Undo overwrote the Recorder's CURRENT draft.
 *
 * The 30-second Undo window is team-wide: anyone can tap it. But the Recorder
 * does not sit and wait — proceedAfterWriting moves them to location N+1, and
 * when no feedback panel is shown it does so immediately. So a watcher tapping
 * Undo on location N fired the removal handler on the Recorder's device while
 * they were typing location N+1, and:
 *
 *     if (data && data.recorderStudentId === this.studentId && data.responseText) {
 *         ta.value = data.responseText;      // N's finalized text, over N+1's draft
 *     }
 *
 * `recorderStudentId === studentId` is trivially true on the Recorder's own
 * device regardless of who tapped Undo, so it never guarded anything here. The
 * removed doc's locationIndex/scenarioId were never compared to what was on
 * screen — even though the analytics call two lines below reads both.
 *
 * app.js is ~8k lines and cannot be loaded in a VM, so the method is extracted
 * by brace-matching and invoked against a stub `this`. That exercises the real
 * shipped body rather than pattern-matching the source.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

// Pull one method out of app.js by matching braces from its signature.
function extractMethod(src, signature) {
    const start = src.indexOf(signature);
    assert.notEqual(start, -1, `${signature} not found — has it been renamed?`);
    const open = src.indexOf('{', start);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < src.length; i++) {
        const c = src[i], next = src[i + 1];
        // Comments must be skipped, not just strings: the handler body contains
        // apostrophes inside // comments ("every WATCHER's ..."), and treating
        // one as a string opener throws the brace matching off completely.
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, `${signature} braces did not balance — extraction is unreliable`);
    return src.slice(open, i + 1);
}

const APP_SRC = read('ar-app/app.js');
const BODY = extractMethod(APP_SRC, '_onPendingSubmissionRemoved(docId, data) {');
// The fix factored two helpers out of the handler — the role-aware button
// restorer and the same-location predicate the fix guards on. Lifted the same
// way and bound onto `self`, so the tests exercise the real collaborators
// rather than stubs that could drift from them.
const RESTORE_BTN = extractMethod(APP_SRC, '_restoreSubmitButtonAffordance() {');
const SAME_LOCATION = extractMethod(APP_SRC, '_pendingDocIsForCurrentLocation(data) {');

// Build a callable handler plus the stub state it reads.
function makeHandler({ studentId = 'S001', currentLocationIndex = 0,
                       scenarioId = 'hvac-1', textareaValue = '', isWriter = true } = {}) {
    const textarea = { value: textareaValue, readOnly: false };
    const submitBtn = { disabled: true, dataset: { pending: '1' }, textContent: '', style: {} };
    const events = [];
    const ctx = {
        window: {
            i18nT: (k, fallback) => fallback,
            LA: { logEvent: (name, payload) => events.push({ name, payload }) },
        },
        document: {
            getElementById: (id) => (id === 'team-response' ? textarea
                : id === 'submit-btn' ? submitBtn : null),
        },
        clearTimeout: () => {},
        console: { log() {}, warn() {}, error() {} },
        Date,
    };
    vm.createContext(ctx);
    const fn = vm.runInContext(`(function (docId, data) ${BODY})`, ctx);
    const restoreBtn = vm.runInContext(`(function () ${RESTORE_BTN})`, ctx);
    const sameLocation = vm.runInContext(`(function (data) ${SAME_LOCATION})`, ctx);

    const self = {
        studentId,
        currentLocationIndex,
        currentScenario: { id: scenarioId },
        _activePendingStrip: null,
        _pendingCommitTimer: null,
        _activePendingDocId: 'doc-1',
        _isDesignatedWriter: () => isWriter,
        _setWritingSurfacesReadOnly(ro) { textarea.readOnly = ro; },
        currentLanguage: 'en',
        _restoreSubmitButtonAffordance: restoreBtn,
        _pendingDocIsForCurrentLocation: sameLocation,
        // The fix added a team-truth retraction at the top of the handler. It is
        // covered by undo-retracts-team-record.test.mjs; stubbed here because
        // the cases here are about which TEXT survives an Undo, and a real
        // Firestore write in the middle of them would test neither.
        _retractTeamSubmission: () => {},
    };
    return {
        textarea, submitBtn, events, self,
        run: (data) => fn.call(self, 'doc-1', data),
    };
}

const pendingDoc = (over = {}) => ({
    recorderStudentId: 'S001',
    responseText: 'FINALIZED TEXT FROM LOCATION 0',
    scenarioId: 'hvac-1',
    locationIndex: 0,
    ...over,
});

test('an Undo for a PREVIOUS location leaves the current draft alone', () => {
    // The finding. Recorder has moved to location 1 and is typing; a teammate
    // undoes location 0.
    const h = makeHandler({ currentLocationIndex: 1, textareaValue: 'my in-progress work on 1' });
    h.run(pendingDoc({ locationIndex: 0 }));
    assert.equal(h.textarea.value, 'my in-progress work on 1',
        "a stale location's Undo must not overwrite the current draft");
});

test('an Undo from a DIFFERENT scenario leaves the draft alone', () => {
    const h = makeHandler({ scenarioId: 'hvac-1', textareaValue: 'current work' });
    h.run(pendingDoc({ scenarioId: 'tourism-3', locationIndex: 0 }));
    assert.equal(h.textarea.value, 'current work',
        'a doc from another scenario must not restore over the draft');
});

test('a SAME-location Undo still restores the text', () => {
    // The feature the handler exists for — the fix must not break it.
    const h = makeHandler({ currentLocationIndex: 0, textareaValue: '' });
    h.run(pendingDoc({ locationIndex: 0 }));
    assert.equal(h.textarea.value, 'FINALIZED TEXT FROM LOCATION 0',
        'undoing the location you are on must restore what was submitted');
});

test('the submit button is re-enabled regardless of location', () => {
    // Explicitly NOT gated on the location — otherwise a stale Undo would
    // leave the Recorder with a permanently disabled Submit on N+1.
    const h = makeHandler({ currentLocationIndex: 1 });
    h.run(pendingDoc({ locationIndex: 0 }));
    assert.equal(h.submitBtn.disabled, false, 'Submit must be re-enabled');
    assert.equal(h.submitBtn.dataset.pending, '', 'the pending marker must clear');
    // The label now goes through _restoreSubmitButtonAffordance, which
    // mirrors _applyWritingRoleGate's markup (icon + span) and picks the label
    // by role. The test device is the writer, so it gets the writer's. It used to
    // be a bare textContent, and unconditionally the writer's — which handed a
    // WATCHER "Submit Response" on a form they cannot type in.
    assert.match(h.submitBtn.innerHTML, /Submit Response/);
});

test('a WATCHER gets Continue back from an Undo, not Submit Response', () => {
    const h = makeHandler({ isWriter: false });
    h.run(pendingDoc());
    assert.equal(h.submitBtn.disabled, false);
    assert.match(h.submitBtn.innerHTML, /Continue/);
});

test('the read-only state is still resolved per device', () => {
    // A watcher must stay locked; the writer must be unlocked. Also unrelated
    // to the location guard.
    const writer = makeHandler({ isWriter: true, currentLocationIndex: 1 });
    writer.run(pendingDoc({ locationIndex: 0 }));
    assert.equal(writer.textarea.readOnly, false, 'the writer is unlocked');

    const watcher = makeHandler({ isWriter: false, currentLocationIndex: 1 });
    watcher.run(pendingDoc({ locationIndex: 0 }));
    assert.equal(watcher.textarea.readOnly, true, 'a watcher stays locked');
});

test('another student\'s draft is never restored onto this device', () => {
    // The original guard, still required — the location check is additional.
    const h = makeHandler({ studentId: 'S001', currentLocationIndex: 0, textareaValue: 'mine' });
    h.run(pendingDoc({ recorderStudentId: 'S999', locationIndex: 0 }));
    assert.equal(h.textarea.value, 'mine',
        "another recorder's text must not land in this textarea");
});

test('the restore is still logged with its location for diagnosis', () => {
    // The analytics call already carried locationIndex/scenarioId — the data
    // the guard needed was right there.
    const h = makeHandler({ currentLocationIndex: 1 });
    h.run(pendingDoc({ locationIndex: 0 }));
    const logged = h.events.find(e => e.name === 'writing_submission_draft_restored');
    assert.ok(logged, 'the removal must still be logged');
    assert.equal(logged.payload.locationIndex, 0);
    assert.equal(logged.payload.scenarioId, 'hvac-1');
});
