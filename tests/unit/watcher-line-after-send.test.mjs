/**
 * The line over a teammate's form says what the page under it says.
 *
 * When the Recorder sent the report, a teammate's phone showed "Recorder
 * submitted · your team has 30 s to undo" and "✓ Submitted", and over the form
 * still "The Recorder is writing. Tell them what you found." The line was drawn
 * once, as the page opened, and knew only of a report whose Undo had passed.
 * It now says that the report is sent, and after an Undo who writes again.
 *
 * Fails against the unmodified tree: 3 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, loadMethod, loadUmd } from './source.mjs';

const APP = appSource();
const DOC = 'T001__s__loc0';

/** A Navigator's phone on the writing page; the real gate, send and Undo. */
function teammate(lang) {
    const byId = {};
    const node = () => ({
        style: {}, dataset: {}, children: [], className: '', textContent: '', innerHTML: '', value: '', disabled: false,
        classList: { add() {}, remove() {}, contains: () => true },
        get firstChild() { return this.children[0]; },
        setAttribute() {},
        appendChild(n) { this.children.push(n); return n; },
        insertBefore(n) { this.children.unshift(n); if (n.id) byId[n.id] = n; },
        remove() { delete byId[this.id]; },
    });
    byId['submit-btn'] = node();
    const area = node();
    const document = {
        createElement: node, getElementById: (id) => byId[id] || null,
        querySelector: (s) => (s === '.writing-area' ? area : null),
    };
    const words = loadUmd('ar-app/js/login-i18n.js', {
        document: { readyState: 'complete', documentElement: {}, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, dispatchEvent() {} },
        localStorage: { getItem: () => null, setItem() {} }, CustomEvent: class {},
    }).LoginI18n.map;
    const window = {
        i18nT: (key, fallback) => (words[key] ? words[key][lang] : fallback),
        MarsStates: { renderUndoStrip: () => ({ dismiss() {} }) }, SessionLock: {},
    };
    const app = {
        currentLanguage: lang, currentRole: 'navigator', studentId: 'S002', teamId: 'T001',
        currentLocationIndex: 0, currentScenario: { id: 's' },
        _isDesignatedWriter: () => false, _reportClosed: () => false, _seatHolder: () => 'recorder',
        _teamDraftId: () => DOC, _collectionWithdrawn: () => false,
        _roleLabel: () => (lang === 'el' ? 'Καταγραφέας' : 'Recorder'),
    };
    for (const name of ['_ensureWritingGateStyle', '_ensureDraftInputWired', '_healTeamIdFromRoster', '_setWritingSurfacesReadOnly',
        '_applyResponsePlaceholder', '_applyDemoWriterNote', '_subscribeTeamDraft', '_cancelSubmitReview', '_retractTeamSubmission']) app[name] = () => {};
    const scope = { window, document, setTimeout: () => 0, clearTimeout() {} };
    for (const name of ['_applyWritingRoleGate', '_penLine', '_onPendingSubmissionAppeared', '_onPendingSubmissionRemoved',
        '_showPendingSubmission', '_pendingDocIsForCurrentLocation', '_restoreSubmitButtonAffordance', '_redrawWatcherLine']) {
        try { app[name] = loadMethod(APP, name, scope); } catch (e) { /* not in the unmodified tree */ }
    }
    app._applyWritingRoleGate();
    return {
        app, button: byId['submit-btn'],
        line: () => byId['writing-role-gate'].children[0].children[1].textContent,
        report: { version: 1, recordedAt: 1, scenarioId: 's', locationIndex: 0, recorderStudentId: 'S001', submittedByRole: 'recorder' },
    };
}

for (const [lang, writing, sent, submitted, go] of [
    ['en', 'The Recorder is writing. Tell them what you found.', 'Your team has sent the report.', '✓ Submitted', 'Continue'],
    ['el', 'Ο Καταγραφέας γράφει. Πες του τι βρήκες.', 'Η ομάδα σου έστειλε την αναφορά.', '✓ Στάλθηκε', 'Συνέχεια'],
]) {
    test(`the line turns with the send and the Undo (${lang})`, () => {
        const t = teammate(lang);
        assert.equal(t.line(), writing);
        t.app._onPendingSubmissionAppeared(DOC, t.report);
        assert.equal(t.line(), sent);
        assert.equal(t.button.textContent, submitted);
        assert.equal(t.button.disabled, true);
        t.app._onPendingSubmissionRemoved(DOC, t.report);
        assert.equal(t.line(), writing);
        assert.match(t.button.innerHTML, new RegExp(go));
        assert.equal(t.button.disabled, false);
    });
}

test('a teammate who opens the report within the Undo time reads that it is sent', () => {
    const t = teammate('en');
    t.app._onPendingSubmissionAppeared(DOC, t.report);
    t.app._applyWritingRoleGate();
    assert.equal(t.line(), 'Your team has sent the report.');
    // The next station's report is still being written.
    t.app.currentLocationIndex = 1;
    t.app._teamDraftId = () => 'T001__s__loc1';
    t.app._applyWritingRoleGate();
    assert.equal(t.line(), 'The Recorder is writing. Tell them what you found.');
});

// The seat's record comes a moment after the page opens and draws the gate
// again: a student who joined within the Undo time was left with a grey
// "Continue". Fails against the unmodified tree: 1 of 1.
test('the button still says that the report is sent when the seat\'s record comes in', () => {
    const t = teammate('en');
    t.app._onPendingSubmissionAppeared(DOC, t.report);
    t.button.innerHTML = '';
    t.app._applyWritingRoleGate();
    assert.equal(t.button.innerHTML, '', 'the label is left as it is');
    assert.equal(t.button.textContent, '✓ Submitted');
    t.app._onPendingSubmissionRemoved(DOC, t.report);
    assert.match(t.button.innerHTML, /Continue/, 'and Undo gives it back');
});
