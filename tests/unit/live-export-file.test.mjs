/**
 * The file Export saves on the live page after the lesson has ended.
 *
 * After End the page keeps its Export button, but the file held no session
 * and no teams, and its duration was how long the page had been open. It
 * holds the lesson that has just ended now, with the lesson's own duration.
 * A page opened after the lesson ended never had its teams: it shows no
 * Export.
 *
 * Fails against the unmodified tree: 2 of 3.
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoSource, loadMethod } from './source.mjs';

const DASH = repoSource('ar-app/teacher-dashboard/dashboard.js');
const START = '2026-12-01T09:00:00.000Z';
const NOW = Date.parse(START) + 30 * 60000;

class At extends Date {
    constructor(...a) { super(...(a.length ? a : [NOW])); }
    static now() { return NOW; }
}

function page() {
    const saved = [];
    const els = {};
    const el = (id) => (els[id] = els[id] || { style: {}, hidden: false });
    const scope = {
        Date: At, console,
        Blob: class { constructor(parts) { saved.push(JSON.parse(parts.join(''))); } },
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
        document: { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} }, getElementById: el },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        window: {}
    };
    const session = { sessionId: 's1', className: 'A', startTime: START, state: 'active' };
    const self = {
        classSession: session, pageOpenedAt: NOW - 5000, _endSummary: null,
        groups: { T001: { sessions: [] } },
        alerts: [{ groupId: 'T001' }],
        activityLog: [],
        renderGroups() {}, updateKPIs() {}, updateSpatialVisualization() {}, _clearSelection() {},
        _clearSessionAutoLock() {}, _paintEndSummary() {}, _dashboardClassName: () => 'A',
        _activityMs: (t) => Date.parse(t), _renderHeaderContext() {}
    };
    for (const m of ['exportSession', '_endSummaryFor', '_showEndSummary', '_clearClassSession']) {
        self[m] = loadMethod(DASH, m, scope);
    }
    self.updateSessionLockUI = () => {};
    return { self, saved, els, session, scope };
}

test('after End the file still holds the lesson: its teams, its alerts, its length', () => {
    const { self, saved, session } = page();
    const summary = self._endSummaryFor(session, '2026-12-01T09:20:00.000Z');
    self._clearClassSession();
    self._showEndSummary(summary);
    // The session listener shows the same end again, with the teams gone.
    self._showEndSummary(self._endSummaryFor(session, '2026-12-01T09:20:00.000Z'));
    self.exportSession();
    assert.deepEqual(Object.keys(saved[0].groups), ['T001']);
    assert.equal(saved[0].alerts.length, 1);
    assert.equal(saved[0].classSession.sessionId, 's1');
    assert.equal(saved[0].classSession.state, 'ended');
    assert.equal(saved[0].classSession.endTime, '2026-12-01T09:20:00.000Z');
    assert.equal(saved[0].sessionDuration, 20 * 60000);
});

test('the next lesson\'s file is its own', () => {
    const { self, saved, session } = page();
    self._showEndSummary(self._endSummaryFor(session, '2026-12-01T09:20:00.000Z'));
    self.classSession = { sessionId: 's2', className: 'A', startTime: START, state: 'active' };
    self.groups = { T002: {} };
    self.exportSession();
    assert.equal(saved[0].classSession.sessionId, 's2');
    assert.deepEqual(Object.keys(saved[0].groups), ['T002']);
});

test('Export is hidden only on a page opened after the lesson ended', () => {
    const { self, els, session, scope } = page();
    const paint = loadMethod(DASH, 'updateSessionLockUI', scope);
    const shown = (state) => {
        paint.call(Object.assign(Object.create(self), state));
        return els['export-btn'] ? els['export-btn'].style.display : 'never painted';
    };
    const summary = self._endSummaryFor(session, '2026-12-01T09:20:00.000Z');
    assert.equal(shown({ classSession: null, _endSummary: { ...summary, lesson: undefined } }), 'none');
    assert.equal(shown({ classSession: null, _endSummary: summary }), '');
    assert.equal(shown({ classSession: null, _endSummary: null }), '');
});
