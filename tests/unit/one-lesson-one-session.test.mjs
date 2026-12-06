/**
 * One LESSON is one session. It used to be one PAGE LOAD.
 *
 * LA minted a fresh random sessionId in startSession(), and startSession()
 * runs on every page load. The AR round trip (index.html -> scene-viewer.html
 * -> index.html) is a full page NAVIGATION that students take several times
 * per station.
 *
 * Measured against the emulator, one student walking ONE station of
 * hvac-refrigeration-01 exactly once:
 *
 *     3 session documents, 13 and 10 seconds apart
 *     50 events split 26 / 17 / 7 between them
 *
 * exportStations() iterates sessions and slices the events by sessionId, so
 * that one station came out as TWO rows of stations_export — the table
 * carrying the study's six core LA metrics — each computed from part of the
 * evidence. station_duration_sec, word_count, turn_balance,
 * info_sharing_events, hints_used and professional_vocab_ratio were all split,
 * and a naive analysis would read two observations where a student did one
 * thing once.
 *
 * The codebase already knew about the fragmentation — endSession()'s own note
 * says "every ar-screen → scene-viewer → report navigation is its own
 * session" — and had patched a symptom of it (the final write dropping live
 * progress fields). Nobody had followed it into the export.
 *
 * After the fix, re-measured on the same walk: 1 session document, 1 row.
 *
 * THE PHASE TIMER had the same root cause and its own state. PhaseTimer is
 * loaded only by index.html, keeps everything in memory, and the student's
 * Individual Discovery happens in scene-viewer.html. Measured: 6s on the AR
 * screen, 9s in the AR view, back — and the timer read "discovery, elapsed
 * 3s", having emitted no phase_complete and no location_phase_summary at all
 * for the first segment. After: "discovery, elapsed 27s", one continuous log.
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
const LA = read('ar-app/analytics/la-module.js');
const PT = read('ar-app/js/phase-timer.js');
const APP = read('ar-app/app.js');
const TIMER = read('ar-app/js/session-timer.js');

/** Comments quote the old behaviour; assertions must not read prose. */
const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

// ── the analytics session ────────────────────────────────────────────────

test('the session id is reused when the same station continues', () => {
    const body = code(LA);
    assert.match(body, /const resumed = this\._resumableSession\(scenarioId\);/);
    assert.match(body, /this\.sessionId = \(resumed && resumed\.sessionId\) \|\| this\.generateSessionId\(\);/,
        'a fresh id only when there is nothing to resume');
});

test('resuming keeps the ORIGINAL start time', () => {
    // Otherwise every navigation pushes the start forward and every duration
    // derived from it shrinks to the length of the last page view.
    assert.match(code(LA), /startTime: \(resumed && resumed\.startTime\) \|\| new Date\(\)\.toISOString\(\)/);
});

test('a resume is logged as a resume, not as a third session start', () => {
    assert.match(code(LA), /this\.logEvent\(resumed \? 'session_resume' : 'session_start'/);
});

test('the resume record is tab-scoped, and refreshed by the heartbeat', () => {
    const body = code(LA);
    assert.match(body, /sessionStorage\.getItem\(LA_SESSION_RESUME_KEY\)/,
        'sessionStorage: survives navigation and reload, dies with the tab');
    assert.ok(!/localStorage\.getItem\(LA_SESSION_RESUME_KEY\)/.test(body),
        'localStorage would outlive the lesson and the tab');
    const persist = body.slice(body.indexOf('_persistSessionDoc() {'));
    assert.match(persist.slice(0, 500), /this\._touchResumableSession\(\);/,
        'a lesson longer than the resume window must not age out mid-station');
});

/** The real guard logic, over a controllable sessionStorage. */
function resumableSession(stored, { participantId, scenarioId, now = 1000000 }) {
    const src = code(LA);
    const start = src.indexOf('_resumableSession(scenarioId) {');
    assert.notEqual(start, -1, '_resumableSession must exist');
    const open = src.indexOf('{', start);
    let depth = 0, i = open;
    for (; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) break; }
    }
    const body = src.slice(start, i + 1);
    const ctx = {
        JSON, String, Number, Date: { now: () => now },
        LA_SESSION_RESUME_KEY: 'k',
        LA_SESSION_RESUME_MAX_AGE_MS: 2 * 60 * 60 * 1000,
        sessionStorage: { getItem: () => (stored === null ? null : JSON.stringify(stored)) },
    };
    vm.createContext(ctx);
    vm.runInContext(`var o = { ${body} }; var __r = o._resumableSession.call(`
        + `{ participantId: ${JSON.stringify(participantId)} }, ${JSON.stringify(scenarioId)});`, ctx);
    return ctx.__r;
}

const REC = (over) => Object.assign({
    sessionId: 'sess_1', startTime: '2026-05-05T09:00:00.000Z',
    participantId: 'S001', scenarioId: 'hvac-refrigeration-01', lastSeenAt: 999000,
}, over || {});

test('the same student continuing the same scenario resumes', () => {
    const r = resumableSession(REC(), { participantId: 'S001', scenarioId: 'hvac-refrigeration-01' });
    assert.ok(r && r.sessionId === 'sess_1', 'the AR round trip is one session');
});

test('a DIFFERENT student on a shared device never inherits a session', () => {
    // The classroom case the guard exists for: one tablet, next student.
    // Inheriting would file their work under someone else's pseudonym.
    assert.equal(resumableSession(REC(), { participantId: 'S002', scenarioId: 'hvac-refrigeration-01' }), null);
});

test('a different scenario is a different lesson', () => {
    assert.equal(resumableSession(REC(), { participantId: 'S001', scenarioId: 'hvac-refrigeration-02' }), null);
});

test('a tab left open overnight does not resume yesterday', () => {
    const old = REC({ lastSeenAt: 1000000 - (3 * 60 * 60 * 1000) });
    assert.equal(resumableSession(old, { participantId: 'S001', scenarioId: 'hvac-refrigeration-01' }), null);
    // …but a long lesson still resumes.
    const recent = REC({ lastSeenAt: 1000000 - (30 * 60 * 1000) });
    assert.ok(resumableSession(recent, { participantId: 'S001', scenarioId: 'hvac-refrigeration-01' }));
});

test('junk, absence and a half-written record all mean "start fresh"', () => {
    assert.equal(resumableSession(null, { participantId: 'S001', scenarioId: 'x' }), null);
    assert.equal(resumableSession(REC({ sessionId: null }), { participantId: 'S001', scenarioId: 'hvac-refrigeration-01' }), null);
    assert.equal(resumableSession(REC({ startTime: null }), { participantId: 'S001', scenarioId: 'hvac-refrigeration-01' }), null);
    assert.equal(resumableSession(REC({ lastSeenAt: 'soon' }), { participantId: 'S001', scenarioId: 'hvac-refrigeration-01' }), null);
});

// ── the phase timer ──────────────────────────────────────────────────────

test('the phase log survives the AR navigation', () => {
    const body = code(PT);
    assert.match(body, /const resumed = this\._readSnapshot\(scenarioId, locationIndex, normalised\);/);
    assert.match(body, /this\._startedAtSec = resumed \? resumed\.startedAtSec : nowSec\(\);/,
        'the elapsed clock continues rather than restarting');
    assert.match(body, /this\._phaseLog = resumed \? resumed\.phaseLog : \[\];/);
    assert.match(body, /if \(!resumed\) \{[\s\S]{0,400}this\._enterPhase\(0\);/,
        'a resumed station must not re-enter phase 1');
});

test('a resumed station catches up at once, not at the next tick', () => {
    assert.match(code(PT), /if \(resumed\) this\._tick\(\);/);
});

test('the snapshot is written at every state change', () => {
    // A log that is only saved on entry would lose the phase that completed
    // while the student was in the AR view.
    const body = code(PT);
    assert.ok((body.match(/this\._saveSnapshot\(\);/g) || []).length >= 6,
        'start, phase enter, phase complete, warning, pause and resume');
    assert.match(body, /this\._clearSnapshot\(\);/, 'and dropped when the station ends');
});

test('the snapshot refuses anything but the same station', () => {
    const body = code(PT);
    const at = body.indexOf('_readSnapshot(scenarioId, locationIndex, normalised) {');
    assert.notEqual(at, -1);
    const fn = body.slice(at, body.indexOf('\n        },', at));
    assert.match(fn, /s\.scenarioId !== scenarioId/);
    assert.match(fn, /Number\(s\.locationIndex\) !== Number\(locationIndex\)/);
    assert.match(fn, /s\.phaseIds\.join\('\|'\) !== normalised\.map\(p => p\.id\)\.join\('\|'\)/,
        'a changed phase structure is a different lesson');
    assert.match(fn, /age >= 0 && age </, 'and a stale snapshot is refused');
});

test('it is tab-scoped, like the analytics session id', () => {
    const body = code(PT);
    assert.match(body, /sessionStorage\.setItem\(SNAPSHOT_KEY/);
    assert.ok(!/localStorage/.test(body), 'localStorage would outlive the lesson');
});

// ── closing the log when the LESSON ends, not just the station ───────────

test('every way a lesson ends closes the phase log', () => {
    const body = code(APP);
    assert.match(body, /_endPhaseLog\(why\) \{/, 'one helper, so the next path added cannot be a third hole');
    assert.match(body, /this\._endPhaseLog\('session locked'\);/, 'teacher Lock/End');
    assert.match(body, /this\._endPhaseLog\('scenario complete'\);/, 'the completion path, now routed through it');
    assert.match(code(TIMER), /window\.app\._endPhaseLog\('session expired'\)/, 'the clock running out');
});

test('the expiry path closes the log AFTER the auto-submit', () => {
    // Otherwise the phase log stops just before the work it is timing.
    const body = code(TIMER);
    const submit = body.indexOf('this.autoSubmitWriting();');
    const end = body.indexOf("_endPhaseLog('session expired')");
    assert.ok(submit > 0 && end > submit, 'auto-submit first, then close the log');
});

test('the helper is a no-op when no station is running', () => {
    const body = code(APP);
    const at = body.indexOf('_endPhaseLog(why) {');
    const fn = body.slice(at, body.indexOf('\n    }', at));
    assert.match(fn, /if \(!window\.PhaseTimer/, 'the module may be absent');
    assert.match(fn, /if \(!window\.PhaseTimer\.isActive\(\)\) return;/);
    assert.match(fn, /catch \(e\)/, 'and a throw here must not break the lockout');
});
