/**
 * During a live lesson, an older AR link opens nothing for work.
 *
 * Codex QA of 18 Dec 2026, on the local emulators: Tourism Week 1 with all
 * four, Recorder and Critic on Station 1 in AR. The teacher ended Week 1 and
 * started Week 2. The same scene links, opened again in new tabs, still let
 * the Critic suggest and the Recorder confirm: Week 1's teamDecisions took
 * the answer, and decision_made and both session_start events carried the
 * Week 2 classSessionId. The picker, which closes other weeks during a
 * lesson (LESSON-SCENARIO-ONLY), was never opened.
 *
 * The AR page's guard now checks the lesson's scenario on entry, before
 * la-module or the controller runs; la-module starts no session on a closed
 * page, decision-system sends no suggestion, and the app checks the lesson's
 * scenario again before a report or a draft goes out. Outside a lesson
 * (practice, guest, demo, revision) there is no running clock, and nothing
 * changes.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadUmd, loadMethod, appSource, repoSource } from './source.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

const GUARD = 'ar-app/js/ar-session-guard.js';
const APP = appSource();
const LA = repoSource('ar-app/analytics/la-module.js');
const DS = repoSource('ar-app/js/decision-system.js');

const NOW = Date.now();

function storage(init) {
    const store = { ...init };
    return {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; },
    };
}

/** The device as the Week 2 lesson left it; `over` replaces any key. */
function lessonStore(over = {}) {
    const start = NOW - 5 * 60 * 1000;
    return {
        'marsvet-active-class-session': JSON.stringify({ sessionId: 'sess_w2', scenarioId: 'tourism-02' }),
        'marsvet-live-cache': JSON.stringify({
            sessionId: 'sess_w2', liveStartTimeMs: start, durationMs: 45 * 60 * 1000, endMs: start + 45 * 60 * 1000,
        }),
        ...over,
    };
}

/** Run the whole guard as scene-viewer.html does, on `?scenario=<page>`. */
function runGuard(page, store) {
    const appended = [];
    const went = [];
    const ctx = loadUmd([GUARD], {
        localStorage: storage(store),
        location: { search: page ? '?scenario=' + page + '&location=0' : '', replace: (to) => went.push(to) },
        URLSearchParams,
        document: {
            body: { appendChild: (n) => appended.push(n) },
            createElement: () => ({
                style: {}, setAttribute() {}, appendChild() {}, textContent: '', href: '',
            }),
            addEventListener() {},
        },
        setInterval: () => 1,
        clearInterval() {},
    });
    return { w: ctx, appended, went };
}

test('an old Week 1 AR link in the Week 2 lesson closes before anything starts', () => {
    const { w, appended } = runGuard('tourism-01', lessonStore());
    assert.equal(w.MARSVET_NOT_THIS_LESSON, true);
    assert.equal(w.MARSVET_SESSION_OVER, true, 'decision submits and LA events stop with it');
    assert.equal(appended.length, 1, 'one overlay sends the student back to the app');
});

test('the lesson\'s own scenario opens as before', () => {
    const { w, appended } = runGuard('tourism-02', lessonStore());
    assert.notEqual(w.MARSVET_NOT_THIS_LESSON, true);
    assert.notEqual(w.MARSVET_SESSION_OVER, true);
    assert.equal(appended.length, 0);
});

test('outside a lesson (practice, revision) an old link opens as before', () => {
    // Revision keeps the link on the finished lesson; no clock runs.
    const { w } = runGuard('tourism-01', lessonStore({ 'marsvet-live-cache': null }));
    assert.notEqual(w.MARSVET_NOT_THIS_LESSON, true);
    const spent = runGuard('tourism-01', lessonStore({
        'marsvet-live-cache': JSON.stringify({ sessionId: 'sess_w2', endMs: NOW - 1000 }),
        'marsvet-active-class-session': JSON.stringify({ sessionId: 'sess_w2', scenarioId: 'tourism-03' }),
    }));
    assert.notEqual(spent.w.MARSVET_NOT_THIS_LESSON, true, 'a spent clock is the session-over case, not this one');
    assert.deepEqual(spent.went, ['index.html'], 'which the app closes');
});

test('no class link (solo, guest, demo) changes nothing', () => {
    const { w } = runGuard('tourism-01', lessonStore({ 'marsvet-active-class-session': null }));
    assert.notEqual(w.MARSVET_NOT_THIS_LESSON, true);
});

test('a link and a clock of different sessions fail open', () => {
    const { w } = runGuard('tourism-01', lessonStore({
        'marsvet-active-class-session': JSON.stringify({ sessionId: 'sess_w1', scenarioId: 'tourism-02' }),
    }));
    assert.notEqual(w.MARSVET_NOT_THIS_LESSON, true);
});

test('the live classSessions doc closes the page too when it names another scenario', () => {
    // The backstop for a link written without a scenario.
    const src = repoSource(GUARD);
    const watch = src.slice(src.indexOf('function armSessionDocWatch'));
    assert.match(watch, /s\.state === 'active' && liveClockStillRunning\(\) &&\s*notThisLesson\(s\.scenarioId \|\| null\)/);
    assert.match(watch, /closeForAnotherLesson\(\);\s*return;/);
});

test('the guard loads before la-module, decision-system and the controller', () => {
    // The page as served: repoSource puts the pages scripts inline.
    const html = readFileSync(resolve(REPO, 'ar-app/scene-viewer.html'), 'utf8');
    const at = (f) => html.indexOf('<script src="' + f + '"');
    const guard = at('js/ar-session-guard.js');
    assert.ok(guard > 0);
    for (const f of ['analytics/la-module.js', 'js/decision-system.js', 'js/pages/scene-viewer/controller.js']) {
        assert.ok(at(f) > guard, f + ' loads after the guard');
    }
});

// ── la-module and decision-system on a closed page ──────────────────────────

test('la-module starts no session on a page closed for another lesson', () => {
    const window = { MARSVET_NOT_THIS_LESSON: true, MARSVET_isGuestMode: () => false };
    const startSession = loadMethod(LA, 'startSession', { window, localStorage: storage({}) });
    const self = { isActive: true, participantId: 'S001' };
    assert.equal(startSession.call(self, 'Team', 'critic', 'tourism-01'), null);
    assert.equal(self.isActive, false);
});

test('a suggestion goes nowhere once the page is closed', () => {
    const window = { MARSVET_SESSION_OVER: true };
    const suggestOption = loadMethod(DS, 'suggestOption', { window });
    let wrote = 0;
    const self = {
        answerSelected: false,
        currentRole: 'critic',
        recordVote: () => { wrote++; },
        _publishSuggestion: () => { wrote++; },
        _researchWithdrawn: () => false,
    };
    suggestOption.call(self, { id: 'opt1' }, null);
    assert.equal(wrote, 0);
});

// ── the app, before a report or a draft goes out ────────────────────────────

function lessonOf({ live, link }) {
    const fn = loadMethod(APP, '_lessonScenarioId', {
        localStorage: storage(link ? { 'marsvet-active-class-session': JSON.stringify(link) } : {}),
    });
    return fn.call({ _liveSession: live });
}

test('the lesson\'s scenario: the live session first, then the class link of the same session', () => {
    assert.equal(lessonOf({ live: { sessionId: 's2', scenarioId: 'tourism-02' } }), 'tourism-02');
    // After the AR round trip the follow is re-armed from the live cache,
    // which keeps no scenario.
    assert.equal(lessonOf({ live: { sessionId: 's2' }, link: { sessionId: 's2', scenarioId: 'tourism-02' } }), 'tourism-02');
    assert.equal(lessonOf({ live: { sessionId: 's2' }, link: { sessionId: 's1', scenarioId: 'tourism-01' } }), null);
    assert.equal(lessonOf({ live: null, link: { sessionId: 's1', scenarioId: 'tourism-01' } }), null,
        'no lesson running (revision keeps the old link): nothing is closed');
});

test('a report of another week is refused before anything is written', () => {
    const inner = loadMethod(APP, '_submitWritingTaskInner', {
        window: { i18nT: (k, f) => f },
        mvAlert: () => {},
    });
    const seen = [];
    const self = {
        _revisionReadOnly: () => false,
        _writingSubmitKey: () => null,
        currentScenario: { id: 'tourism-01' },
        _isScenarioCompleted: () => false,
        _outsideTheLesson: () => true,
        _lessonScenarioId: () => 'tourism-02',
        _notThisLessonText: () => 'text',
        showScreen: (s) => seen.push(s),
        _isDesignatedWriter: () => { throw new Error('reached the writer check'); },
    };
    return inner.call(self, false).then(() => {
        assert.deepEqual(seen, ['scenario-screen']);
    });
});

test('the timer\'s auto-submit on another week returns without a word', () => {
    const inner = loadMethod(APP, '_submitWritingTaskInner', {
        window: { i18nT: (k, f) => f },
        mvAlert: () => { throw new Error('no alert at the bell'); },
    });
    const self = {
        _revisionReadOnly: () => false,
        _writingSubmitKey: () => null,
        _submittedLocations: new Set(),
        currentScenario: { id: 'tourism-01' },
        _isScenarioCompleted: () => false,
        _outsideTheLesson: () => true,
        showScreen: () => { throw new Error('no screen change at the bell'); },
        _isDesignatedWriter: () => { throw new Error('reached the writer check'); },
    };
    return inner.call(self, true);
});

test('the live draft of another week is not shared', () => {
    const send = loadMethod(APP, '_sendDraftNow', {});
    let dbAsked = false;
    send.call({
        _draftPublishFor: null,
        _cancelDraftPublish() {},
        _isDesignatedWriter: () => true,
        _collectionWithdrawn: () => false,
        _revisionReadOnly: () => false,
        _teamChannelKey: () => 'team_1',
        _outsideTheLesson: () => true,
        _getDb: () => { dbAsked = true; return null; },
    });
    assert.equal(dbAsked, false);
});
