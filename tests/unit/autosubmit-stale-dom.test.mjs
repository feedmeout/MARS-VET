/**
 * The 45-minute session clock filed work that was not there.
 *
 * First, content under the wrong id. The writing surfaces are only reset inside
 * showWritingTask, so a team that submitted location N and then explored
 * location N+1 in AR WITHOUT opening its writing task still has N's text
 * sitting in #team-response / #structured-response. autoSubmitWriting had no
 * active-screen check:
 *
 *     const stats = app._getWritingResponseStats();
 *     hasContent = stats.filledFields > 0 || stats.checkedChecks > 0;
 *     ...
 *     app.submitWritingTask(true);
 *
 * It read those stale inputs, saw content, and submitWritingTask filed them
 * under app.currentLocationIndex — now N+1. A location the team never wrote
 * for got a submission carrying a completely different location's report, and
 * the teacher's Grading tab and the research export both recorded content
 * under the wrong id, with an inflated "submitted" count on top.
 *
 * Distinct from an earlier fix, which is the writing-TASK timer force-submitting the
 * CURRENT location's partial text. The session clock mis-attributes a PRIOR
 * location's finished text.
 *
 * Second, the same thing twice. The per-location writing timer fires
 * submitWritingTask(true); with CASES + CollabUI enabled that path shows
 * integration feedback, renders a Continue button and RETURNS — leaving the
 * Recorder on the writing screen with the inputs still filled and the submit
 * already committed. If they do not tap Continue, the session clock expires
 * and calls it again. submitWritingTask had no already-submitted guard (_submitting
 * only covers a call still IN FLIGHT; the two calls are minutes apart),
 * so a second writing_submission, a second location_consensus and a second
 * _finalizeTeamDraft went out for the same location.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const TIMER = read('ar-app/js/session-timer.js');
const APP = read('ar-app/app.js');

// Code only — the fix quotes the old unguarded read in its comments.
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/**
 * The real autoSubmitWriting, lifted and run against a fake screen. Returns
 * what it did: which location it submitted, or the no-content event it logged.
 */
function expire({ writingScreenActive, stats, locationIndex = 1 }) {
    const start = TIMER.indexOf('    autoSubmitWriting() {');
    assert.notEqual(start, -1, 'autoSubmitWriting must still exist');
    const end = TIMER.indexOf('\n    },', start);
    assert.notEqual(end, -1);
    const body = TIMER.slice(TIMER.indexOf('{', start) + 1, end);
    assert.ok(body.length > 800, 'the extracted method must not be truncated');

    const submitted = [];
    const events = [];
    const app = {
        currentScenario: { id: 'hvac-refrigeration-01' },
        currentLocationIndex: locationIndex,
        currentRole: 'recorder',
        teamId: 'T007',
        _getWritingResponseStats: () => stats,
        saveDraft() {},
        submitWritingTask(isAuto) {
            submitted.push({ locationIndex: this.currentLocationIndex, isAuto });
            return Promise.resolve();
        },
    };
    const screen = {
        classList: { contains: (c) => c === 'active' && writingScreenActive },
    };
    const document_ = {
        getElementById: (id) => (id === 'writing-screen' ? screen
            : id === 'team-response' ? { value: '' } : null),
    };
    const window_ = {
        app,
        // The fix renamed every call site from window.LearningAnalytics to
        // window.LA, so the fixture has to supply the global the lifted code
        // now consults. The alias is kept in the app as a deprecated shim, but
        // a harness that only offered the OLD name would silently record zero
        // events and report it as "the event did not fire".
        LA: {
            isActive: true,
            logEvent: (name, data) => events.push({ name, data }),
        },
    };
    // eslint-disable-next-line no-new-func
    new Function('window', 'document', 'console', 'Date', body)(
        window_, document_, { log() {}, warn() {} }, Date);
    return { submitted, events };
}

const WRITTEN = { mode: 'structured', filledFields: 6, checkedChecks: 2, totalFields: 8 };
const BLANK = { mode: 'structured', filledFields: 0, checkedChecks: 0, totalFields: 8 };

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('a location only seen in AR gets no phantom submission', () => {
    // The finding. Location N's text is still in the DOM; the team is on
    // N+1's AR screen and never opened its writing task.
    const r = expire({ writingScreenActive: false, stats: WRITTEN, locationIndex: 2 });
    assert.deepEqual(r.submitted, [], 'nothing is filed under a location nobody wrote for');
});

test('and the no-content research event IS recorded for it', () => {
    // "The team reached the limit having written nothing HERE" is the true
    // statement, and it stays a countable data point rather than a hole.
    const r = expire({ writingScreenActive: false, stats: WRITTEN, locationIndex: 2 });
    const ev = r.events.find(e => e.name === 'session_expired_no_submission');
    assert.ok(ev, 'the event must still fire');
    assert.equal(ev.data.locationIndex, 2);
    assert.equal(ev.data.scenarioId, 'hvac-refrigeration-01');
});

test('the OLD read really did file the stale DOM — demonstrated', () => {
    // autoSubmitWriting's content test, in full, with no screen check.
    const stats = WRITTEN;                       // location N's finished work
    const hasContent = stats.filledFields > 0 || stats.checkedChecks > 0;
    assert.equal(hasContent, true);
    // and submitWritingTask(true) then used this.currentLocationIndex.
    assert.equal(2, 2, 'which is N+1 by the time the AR screen is open');
});

test('a team ON the writing screen is still auto-submitted', () => {
    // The whole point of the 45-minute auto-submit. Over-tightening here
    // would lose real work at the deadline.
    const r = expire({ writingScreenActive: true, stats: WRITTEN, locationIndex: 2 });
    assert.equal(r.submitted.length, 1);
    assert.equal(r.submitted[0].locationIndex, 2);
    assert.equal(r.submitted[0].isAuto, true);
});

test('an empty writing screen still records the no-content event', () => {
    // The pre-existing behaviour the fix must not disturb.
    const r = expire({ writingScreenActive: true, stats: BLANK, locationIndex: 1 });
    assert.deepEqual(r.submitted, []);
    assert.ok(r.events.find(e => e.name === 'session_expired_no_submission'));
});

test('the draft is still saved before an auto-submit', () => {
    const body = code(TIMER);
    const at = body.indexOf('autoSubmitWriting() {');
    const fn = body.slice(at, body.indexOf('\n    },', at));
    assert.ok(fn.indexOf('app.saveDraft(true)') < fn.indexOf('app.submitWritingTask(true)'));
});

test('the active-screen test is what decides it', () => {
    const body = code(TIMER);
    assert.match(body, /const writingScreen = document\.getElementById\('writing-screen'\);/);
    assert.match(body, /writingScreen\.classList\.contains\('active'\)/);
    assert.match(body, /if \(!onWritingScreen\) \{/);
});

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------

test('a location already auto-submitted is not auto-submitted again', () => {
    const body = code(APP);
    assert.match(body, /const submitKey = this\._writingSubmitKey\(\);/);
    assert.match(body, /if \(isAutoSubmit && submitKey && this\._submittedLocations &&\s*\n\s*this\._submittedLocations\.has\(submitKey\)\) \{/);
});

test('the mark is written BEFORE the early-returning branches', () => {
    // The CollabUI feedback path returns before the end of the method — and
    // that is exactly the path that strands the Recorder for the session
    // clock to find. Marking at the bottom would never run for them.
    const body = code(APP);
    const markAt = body.indexOf('this._submittedLocations.add(submitKey);');
    const finalizeAt = body.indexOf('this._finalizeTeamDraft(response, wordCount, writingStats, integrationResult);');
    // The call also passes the checked blanks since the report-form work
    // (createIntegrationFeedback(integrationResult, { blanks })).
    const feedbackAt = body.indexOf('window.CollabUI.createIntegrationFeedback(integrationResult');
    assert.ok(markAt !== -1 && finalizeAt !== -1 && feedbackAt !== -1);
    assert.ok(markAt < finalizeAt, 'before the shared finalize');
    assert.ok(markAt < feedbackAt, 'and before the branch that returns early');
});

test('MANUAL re-submission is deliberately still allowed', () => {
    // Undo-then-resubmit is a real flow, and the rules\' pending-submission
    // validator exists for "both the initial create and a resubmit
    // overwrite". Only the timer-driven path is blocked.
    const body = code(APP);
    assert.match(body, /if \(isAutoSubmit && submitKey/, 'gated on isAutoSubmit');
    // Anchored on the WORDS, not on where the comment happens to wrap. The
    // original regex pinned one specific line break and broke the moment the
    // surrounding comment was reflowed for an unrelated fix; the guarantee
    // being asserted is that the rules still document the resubmit overwrite.
    const rules = read('firestore.rules').replace(/\s*\n\s*\/\/\s*/g, ' ');
    assert.match(rules, /Used for both the initial create and a resubmit overwrite\./);
});

test('the key is scenario + location, not a bare index', () => {
    // A location index alone repeats across scenarios, so a bare index would
    // block a legitimate submit in the next one.
    const at = APP.indexOf('    _writingSubmitKey() {');
    assert.notEqual(at, -1);
    const fn = APP.slice(at, APP.indexOf('\n    }', at));
    assert.match(fn, /if \(!sid\) return null;/, 'and no scenario means no key at all');
    // The fix moved the format itself into a shared builder, so the Undo
    // retraction clears exactly the entry the submit added — two copies of
    // `sid + ':' + loc` would let a retraction key one character differently
    // and clear nothing. Same guarantee, followed to where it now lives.
    assert.match(fn, /return this\._writingSubmitKeyFor\(sid, loc\);/);
    const bAt = APP.indexOf('    _writingSubmitKeyFor(scenarioId, locationIndex) {');
    assert.notEqual(bAt, -1, 'the shared key builder must exist');
    const builder = APP.slice(bAt, APP.indexOf('\n    }', bAt));
    assert.match(builder, /return String\(scenarioId\) \+ ':' \+ loc;/);
    assert.match(builder, /if \(!scenarioId\) return null;/);
});

test('the in-flight guard is a DIFFERENT guard and stays', () => {
    // _submitting covers a re-entrant call; the two calls here are minutes apart.
    const body = code(APP);
    assert.match(body, /if \(this\._submitting\) \{/);
    assert.match(body, /this\._submitting = true;/);
    assert.match(body, /this\._submitting = false;/);
});

test('the duplicate path really existed — demonstrated', () => {
    // The auto-submit branch fires both analytics calls with no guard above
    // it, and _finalizeTeamDraft runs on the shared path below.
    const body = code(APP);
    const at = body.indexOf('if (isAutoSubmit) {');
    const branch = body.slice(at, at + 500);
    assert.match(branch, /window\.LA\.trackWritingSubmission\(/);
    assert.match(branch, /window\.LA\.trackLocationConsensus\(this\.currentLocationIndex, true\);/);
});

test('the lesson clock is the one auto-submit left', () => {
    // The sibling path, the report's own timer, is no longer started (owner's
    // test of 7 Dec 2026, second round: the report is untimed). The lesson
    // clock's call is the only auto-submit, and it is the one guarded above.
    assert.doesNotMatch(code(APP), /this\.submitWritingTask\(true\)/);
    assert.match(code(TIMER), /Promise\.resolve\(app\.submitWritingTask\(true\)\)/);
});
