/**
 * The revision phase, built to the recorded spec.
 *
 *   "WHEN A STUDENT ID (I.E., A STUDENT COMPLETES ALL COURSES - WEEKS) CAN
 *    ACCESS THE CONTENT TO SEE THE CORRECT RESPONSES ETC. NOT TO RETAKE THE
 *    WEEKLY COURSES PER SE ACTIVELY."
 *
 * ── Why per-student revision is not the feature the fix turned off ──────────────
 *
 * That one was a per-CLASS broadcast: a teacher reaching the final week
 * published classSessions/revision_<classId> and every student whose snapshot
 * contained it flipped. Enabling it broke four things, all recorded in
 * revision-marker-stays-off.test.mjs, and it stays off.
 *
 * Read per-STUDENT, as the spec is written, all four disappear rather than need
 * fixing:
 *
 *   colliding revision_<classId> id    no doc is written at all
 *   unscoped cross-teacher read        nothing is read from classSessions
 *   it undid a teacher's Lock / End    branch 1 (live session) still returns first
 *   it fired a week early              finishing every week is the trigger, not
 *                                      a teacher unlocking week 6
 *
 * ── What was already there, and what was not ────────────────────────────────
 *
 * _revisionMode already stopped the timer, already opened _mayBrowseScenarios
 * and already retired a spent live-window cache. The BROWSING half was built
 * and only its trigger was unreachable.
 *
 * READ-ONLY did not exist at all, and it is the half the spec emphasises.
 * _revisionMode alone unlocked the scenario list and nothing else: a student
 * could replay a finished week and submit, and that submission would enter the
 * research dataset as ordinary work.
 *
 * ── MEASURED, three students on one build, no teacher action ────────────────
 *
 *   finished every week   revision: banner, scenario list, read-only form
 *   one week short        the ordinary waiting room
 *   finished nothing      the ordinary waiting room
 *
 * and for the first of them, opening a finished week:
 *
 *   writing screen opens          yes
 *   free-text area read-only      yes
 *   template blanks read-only     12 of 12
 *   model answers on screen       yes ("6 °C (±0.5)", with the authored hint)
 *   Submit                        refuses, and says why
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, appSource, hubSource, loadFn, loadMethod } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const APP = appSource();
const IDX = read('ar-app/index.html');
const I18N = read('ar-app/js/login-i18n.js');

/** A method body including its signature, brace-matched. */
function body(src, sig) {
    const at = src.indexOf(sig);
    assert.notEqual(at, -1, 'missing: ' + sig);
    let i = at + sig.length - 1;
    while (src[i] !== '{') i++;
    let depth = 0;
    for (let j = i; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(at, j + 1); }
    }
    throw new Error('unbalanced: ' + sig);
}

/** Strip comments — the test file's own prose quotes the code under test. */
function code(s) {
    return s.replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

// ── eligibility ─────────────────────────────────────────────────────────────

test('eligibility is the student\'s own completion, not a teacher broadcast', () => {
    const fn = code(body(APP, '    _courseComplete() {'));
    assert.match(fn, /localStorage\.getItem\('marsvet-completed-scenarios'\)/);
    assert.match(fn, /SCENARIOS_DATA/);
    assert.ok(!/classSessions/.test(fn),
        'reading classSessions is what leaked one teacher\'s marker into another\'s class');
});

test('week 0 does not count', () => {
    // It is the AR training mission and it exists in EVERY subject bucket, so
    // counting it would let a student who has only done the tutorial into
    // revision — with every answer in the course.
    const fn = code(body(APP, '    _courseComplete() {'));
    assert.match(fn, /if \(!Number\.isInteger\(w\) \|\| w <= 0\) return;/);
    assert.match(fn, /s\.practice === true/, 'the practice flag must be excluded too');
});

test('a one-week track cannot be "finished"', () => {
    const fn = code(body(APP, '    _courseComplete() {'));
    assert.match(fn, /if \(required\.size < 2\) return false;/,
        'a track mid-authoring holds one week; finishing it is not finishing a course');
});

test('every branch of it fails CLOSED', () => {
    // A student wrongly kept out sees the ordinary waiting room. A student
    // wrongly let in gets untimed access to every answer in the course.
    const fn = code(body(APP, '    _courseComplete() {'));
    const falses = (fn.match(/return false;/g) || []).length;
    assert.ok(falses >= 5, 'only ' + falses + ' closed exits — check the guards');
    assert.match(fn, /catch \(e\) \{\s*\n?\s*return false;\s*\n?\s*\}/,
        'a throw must not read as "course complete"');
    assert.match(fn, /_isGuestSolo\(\)\) return false;/,
        'a guest has no course to have finished');
});

// ── where it fires ──────────────────────────────────────────────────────────

test('it is checked after the teacher marker, before the waiting room', () => {
    const fn = body(APP, '    _onLiveSessionSnapshot(snap) {');
    const iMarker = fn.indexOf("sessions.some(s => s.state === 'revision')");
    const iLocal = fn.indexOf('this._courseComplete()');
    const iWait = fn.indexOf("this._renderWaitingRoom(stoppedMidRun ? 'ended' : 'waiting')");
    assert.ok(iMarker !== -1 && iLocal !== -1 && iWait !== -1, 'a branch moved');
    assert.ok(iMarker < iLocal,
        'a teacher-published marker must keep precedence if it is ever reinstated');
    assert.ok(iLocal < iWait,
        'a student who finished the course must not be shown the waiting room');
});

test('a live session still wins over revision', () => {
    // The precedence that makes the third revision consequence impossible here: branch 1
    // returns before anything below it, and clears the flag on the way.
    const fn = body(APP, '    _onLiveSessionSnapshot(snap) {');
    const iLive = fn.indexOf('this._revisionMode = false;');
    const iLocal = fn.indexOf('this._courseComplete()');
    assert.ok(iLive !== -1 && iLive < iLocal,
        'the live-session branch must clear revision and return first');
});

test('the teacher-side publish is still OFF', () => {
    // The per-student phase replaces it; it must not quietly come back alongside.
    assert.ok(!/state: ?'revision'/.test(hubSource()),
        'the class broadcast is back — see the four things it broke in revision-marker-stays-off.test.mjs');
});

// ── read-only: the half the spec emphasises ─────────────────────────────────

test('submission is refused at the single entry every submit goes through', () => {
    const fn = code(body(APP, '    async _submitWritingTaskInner(isAutoSubmit = false) {'));
    const iGate = fn.indexOf('this._revisionReadOnly()');
    assert.notEqual(iGate, -1, 'a replay can be submitted as ordinary work again');
    assert.ok(iGate < 400,
        'the refusal must come before any of the write paths, not after');
    assert.match(fn, /this\._showRevisionRefusal\(\);/,
        'a Submit that silently does nothing is the help-request failure shape');
});

test('the keystroke-debounced broadcast is gated too', () => {
    // _publishDraft fires on a debounce, so a student typing into a revisited
    // week would broadcast to teammates without pressing anything.
    const fn = code(body(APP, '    _publishDraft() {'));
    assert.match(fn, /if \(this\._revisionReadOnly\(\)\) return;/);
});

test('and the finalizer, even though it is unreachable today', () => {
    const fn = code(body(APP, '    _finalizeTeamDraft(finalText, wordCount, writingStats, integrationResult) {'));
    assert.match(fn, /if \(this\._revisionReadOnly\(\)\) return;/,
        'a third caller appearing would overwrite the team\'s real submitted work');
});

test('one predicate, so the writers cannot drift apart', () => {
    // The same reason the fix put the consent check behind one helper.
    assert.match(APP, /_revisionReadOnly\(\) \{\s*\n\s*return this\._revisionMode === true;\s*\n\s*\}/);
    const uses = (APP.match(/this\._revisionReadOnly\(\)/g) || []).length;
    assert.ok(uses >= 4, 'only ' + uses + ' call sites — a writer is unguarded');
});

test('the form itself is made read-only, not just the writes', () => {
    const enter = code(body(APP, '    _enterRevisionMode() {'));
    assert.match(enter, /_setWritingSurfacesReadOnly\(true\)/);
    // And again when a location's form is actually built, because entering
    // revision happens before any writing screen exists.
    const show = code(body(APP, '    showWritingTask() {'));
    assert.match(show, /if \(this\._revisionReadOnly\(\)\) \{[\s\S]{0,200}?_setWritingSurfacesReadOnly\(true\)/);
});

// ── the answers, which are the point ────────────────────────────────────────

test('index.html loads the answer key', () => {
    assert.match(IDX, /<script src="js\/answer-key\.js"><\/script>/,
        'it was hub-only; without it the student side has no mirror to render');
});

test('the mirror is rendered from the AUTHORED key, not reconstructed', () => {
    const fn = code(body(APP, '    _renderRevisionAnswers(location) {'));
    assert.match(fn, /window\.AnswerKey\.buildMirror\(location, '', lang\)/,
        "passing '' is deliberate: the original text is usually gone on a revisiting device");
    assert.match(fn, /if \(!mirror \|\| !Array\.isArray\(mirror\.rows\) \|\| mirror\.rows\.length === 0\) return;/,
        'buildMirror returns null for a template whose blank count no longer matches its key');
});

test('open-ended blanks are skipped rather than shown empty', () => {
    const fn = code(body(APP, '    _renderRevisionAnswers(location) {'));
    assert.match(fn, /if \(row\.open \|\| !row\.expected\) return;/,
        'an empty "expected" reads as a missing key, not as an open question');
    assert.match(fn, /if \(!list\.children\.length\) return;/,
        'a section with no rows must not render as an empty box');
});

test('it uses textContent, never innerHTML', () => {
    // Scenario data is authored content, but it is still data being put on a
    // page — and the function renders it for every location in the course.
    const fn = code(body(APP, '    _renderRevisionAnswers(location) {'));
    assert.ok(!/innerHTML/.test(fn), 'innerHTML in the answer renderer');
    assert.match(fn, /\.textContent = row\.expected;/);
});

// ── telling the student where they are ──────────────────────────────────────

test('a standing banner marks the mode', () => {
    // Without it the scenario list looks exactly like a live class and a
    // student would reasonably assume their work counts. The refusal toast
    // only fires on Submit, which is too late to set the expectation.
    const fn = code(body(APP, '    _showRevisionBanner() {'));
    assert.match(fn, /role', 'status'/);
    assert.match(fn, /app\.revision\.banner/);
    assert.match(fn, /if \(document\.getElementById\('revision-banner'\)\) return;/,
        'the snapshot handler runs repeatedly — this must not stack banners');
});

test('both new strings are bilingual', () => {
    for (const key of ['app.revision.readOnly', 'app.revision.banner',
                       'app.revision.answersTitle']) {
        const at = I18N.indexOf("'" + key + "'");
        assert.notEqual(at, -1, key + ' is missing');
        const line = I18N.slice(at, I18N.indexOf('\n', at));
        assert.match(line, /en: '/, key + ' has no English');
        assert.match(line, /el: '/, key + ' has no Greek');
    }
});

test('the refusal states what IS true rather than apologising', () => {
    const at = I18N.indexOf("'app.revision.readOnly'");
    const line = I18N.slice(at, I18N.indexOf('\n', at));
    assert.match(line, /finished the course/, 'it should not read as an error');
    assert.match(line, /is submitted or marked/, 'and must say what will not happen');
});

// ── "Nothing here is recorded." ─────────────────────────────────────────────
//
// Found 25 Dec 2026, at the end of a class's six weeks: the banner said so, and a library story
// opened in revision wrote a session and a dozen events, from the app and again from the AR view.
// Fails against the unmodified tree: 3 of 3.

/** A phone's two storages, and the app object with the real methods asked for. */
function shell(names, { revision, live = false, note = null, done = [], page = { getElementById: () => null } } = {}) {
    const store = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; } });
    const tab = note ? { 'marsvet-revision': note } : {};
    const scope = { localStorage: store({ 'marsvet-completed-scenarios': JSON.stringify(done), ...(live ? { 'marsvet-live-cache': JSON.stringify({ endMs: Date.now() + 60000 }) } : {}) }),
        sessionStorage: store(tab), document: page, window: {}, console };
    const app = { teamId: 'T001', _revisionMode: revision };
    for (const n of names) app[n] = loadMethod(APP, n, scope);
    return { app, tab };
}
const ASK = ['_unrecorded', '_revisionReadOnly', '_liveCacheStillActive'];

test('revision records nothing, also on the way back from the AR view; a lesson does', () => {
    const ask = (o) => shell(ASK, o).app._unrecorded();
    assert.equal(ask({ revision: true }), true);
    assert.equal(ask({ note: 'T001' }), true, 'the app loaded anew, before the class’s lessons are read');
    assert.equal(ask({}), false);
    assert.equal(ask({ note: 'T001', revision: false, live: true }), false, 'a lesson started in the same tab');
    assert.equal(ask({ note: 'T001', live: true }), false, 'and its own way back from the AR view');
    assert.equal(ask({ note: 'T002' }), false, 'another team’s note');
    const { app, tab } = shell(['_enterRevisionMode'], {});
    Object.assign(app, { _clearLiveSessionEnded() {}, _setWritingSurfacesReadOnly() {}, _showRevisionBanner() {}, showScreen() {} });
    app._enterRevisionMode();
    assert.equal(tab['marsvet-revision'], 'T001');
});

test('neither way into a story starts a learning session then', () => {
    // From the list, and by id (a live lesson, the way back from the AR view).
    assert.match(code(APP), /if \(window\.LA && this\._unrecorded\?\.\(\)\) \{\s*if \(window\.LA\.isActive\) window\.LA\.endSession\(\);\s*\} else if \(window\.LA\) \{[\s\S]{0,300}window\.LA\.trackSessionStart\(/);
    assert.match(code(APP), /if \(window\.LA && this\.teamName && this\.currentRole && !this\._unrecorded\?\.\(\) &&[\s\S]{0,400}window\.LA\.trackSessionStart\(/);
});

test('nor does the AR page', () => {
    const viewer = read('ar-app/js/pages/scene-viewer/controller.js');
    const run = (note, endMs) => {
        const started = [];
        const local = { 'marsvet-team': JSON.stringify({ teamId: 'T001', teamName: 'A', role: 'critic' }), 'marsvet-live-cache': JSON.stringify({ endMs }) };
        loadFn(viewer, 'armLearningAnalytics', {
            localStorage: { getItem: (k) => local[k] ?? null }, sessionStorage: { getItem: () => note },
            window: { LA: { isActive: false, trackSessionStart: (...a) => started.push(a) } }, currentRole: 'critic', scenarioId: 's'
        })();
        return started.length;
    };
    assert.equal(run('T001', 0), 0);
    assert.equal(run('T001', Date.now() + 60000), 1);
    assert.equal(run(null, 0), 1);
});

// Found 25 Dec 2026, on the way back from the AR view in review: the page had forgotten the mode, started a
// lesson's 45 minutes, and its form could be filled in. Kept in the mode, it still gave a Navigator who read
// alone the Recorder's place, and the form with it. Both fail without the change.
test('back from the AR view the station is still in review; in a lesson it is not', () => {
    const back = (o) => {
        const { app } = shell([...ASK, '_goOnInReview', '_enterResumedScene'], o);
        const did = [];
        Object.assign(app, { _showRevisionBanner: () => did.push('banner'), _rearmLiveFollowAfterNavigation() {},
            loadScenarioById() { did.push(this._revisionReadOnly() ? 'opens in review' : 'opens'); } });
        app._enterResumedScene({ scenarioId: 's', locationIndex: 0 });
        return did;
    };
    assert.deepEqual(back({ note: 'T001' }), ['banner', 'opens in review'], 'before the station starts its clock');
    assert.deepEqual(back({ note: 'T001', live: true }), ['opens']);
    assert.deepEqual(back({}), ['opens']);
});

// Found 25 Dec 2026: "Pick a scenario" on the progress page opens the list on a new page. In review it had
// forgotten the mode: no banner, no library stories, and a story with a lesson's clock and a form that sent.
// So had the list after a story that a reload finds finished. Fails without the change.
test('the list opened anew from the progress page is still in review; in a lesson it is not', () => {
    const list = (o, url, done = []) => {
        const { app } = shell([...ASK, '_goOnInReview', 'maybeResumeARScene'], { ...o, done });
        const did = [];
        Object.assign(app, url, { _showRevisionBanner: () => did.push('banner'), _rearmLiveFollowAfterNavigation() {}, _clearActiveScenario() {},
            _mayRunScenario: () => true, _liveSessionEnded: () => false, _liveWindowSpent: () => false, showScreen(id) { did.push(id, this._revisionReadOnly()); } });
        app.maybeResumeARScene();
        return did;
    };
    const progress = { _pendingView: 'scenarios' };
    const reload = { pendingScenario: { resume: 'ar', scenarioId: 's' } };
    assert.deepEqual(list({ note: 'T001' }, progress), ['banner', 'scenario-screen', true]);
    assert.deepEqual(list({ note: 'T001' }, reload, ['s']), ['banner', 'scenario-screen', true]);
    assert.deepEqual(list({ note: 'T001', live: true }, progress), ['scenario-screen', false]);
    assert.deepEqual(list({}, progress), ['scenario-screen', false]);
});

// Found 25 Dec 2026: a class that had finished the course played one more story. The tab's note outlived the
// lesson, so a page back from the AR view after its end was in review, and the report was never handed in.
// Fails without the change.
test('a lesson takes the review note away: after its end the station is no review', () => {
    const { app, tab } = shell([...ASK, '_onLiveSessionSnapshot'], { note: 'T001', revision: true });
    Object.assign(app, { _cacheActiveSession() {}, _dropIntoLiveScenario() {}, _flushDraftPublish() {} });
    app._onLiveSessionSnapshot([{ id: 'l', data: () => ({ state: 'active', scenarioId: 's', liveStartTimeMs: Date.now() - 60000, durationMs: 2700000 }) }]);
    assert.equal(app._inLiveScenario, true);
    assert.equal('marsvet-revision' in tab, false);
    assert.equal(app._unrecorded(), false, 'with no lesson\'s clock open any more');
});

// Found 25 Dec 2026: the list kept its line "Review mode — the course is complete. Nothing here is recorded."
// in a lesson that began on the same page, and the lesson was recorded. Fails without the change.
test('a lesson takes the review banner off the list', () => {
    let gone = 0;
    const page = { getElementById: (id) => (id === 'revision-banner' ? { remove() { gone++; } } : null) };
    const { app } = shell([...ASK, '_onLiveSessionSnapshot'], { note: 'T001', revision: true, page });
    Object.assign(app, { _cacheActiveSession() {}, _dropIntoLiveScenario() {}, _flushDraftPublish() {} });
    app._onLiveSessionSnapshot([{ id: 'l', data: () => ({ state: 'active', scenarioId: 's', liveStartTimeMs: Date.now() - 60000, durationMs: 2700000 }) }]);
    assert.equal(app._inLiveScenario, true);
    assert.equal(gone, 1);
});

test('in review the Recorder’s place passes to nobody', () => {
    const seat = (revision) => {
        const did = [];
        const window = { MARSVET_RecorderSeat: { enter: () => did.push('enter'), leave: () => did.push('leave') } };
        const app = { teamId: 'T001', currentScenario: { id: 's' }, currentRole: 'navigator', _revisionMode: revision, _seatFollowing: true, _collectionWithdrawn: () => false };
        for (const n of ['_enterSeat', '_revisionReadOnly']) app[n] = loadMethod(APP, n, { window, document: {} });
        app._enterSeat(true);
        return did;
    };
    assert.deepEqual(seat(true), ['leave']);
    assert.deepEqual(seat(false), ['enter']);
});

// Found 25 Dec 2026: in review nothing can be handed in, and Next waited for the report. A story the team had
// not finished could not be read past its first station. Fails without the change.
test('in review a report the team never wrote holds nobody at its station', () => {
    const nav = (revision, index, written = false) => {
        const els = Object.fromEntries(['prev-location-btn', 'next-location-btn', 'writing-task-btn', 'next-blocked-hint'].map((id) => [id, { style: {} }]));
        let finish = null;
        const app = { currentScenario: { id: 's', locations: [{ writingTask: {} }, { writingTask: {} }] }, currentLocationIndex: index, responses: {},
            _resolveLocationResponse: () => (written ? {} : null), _unrecorded: () => revision, _renderFinishScenarioCta(show) { finish = show; } };
        loadMethod(APP, '_refreshLocationNav', { document: { getElementById: (id) => els[id] || null }, window: { i18nT: (k) => k } }).call(app);
        return { next: !els['next-location-btn'].disabled, hint: els['next-blocked-hint'].textContent, finish };
    };
    assert.deepEqual(nav(true, 0), { next: true, hint: '', finish: false });
    assert.deepEqual(nav(true, 1), { next: false, hint: '', finish: false }, 'no story to finish at the last station');
    assert.deepEqual(nav(false, 0), { next: false, hint: 'ar.nav.finishWritingFirst', finish: false }, 'a lesson still waits for it');
    assert.deepEqual(nav(false, 1, true), { next: false, hint: '', finish: true });
});
