/**
 * Teammates paced differently subscribed to different decision documents.
 *
 * _teamDecisionDocId embedded `this.locationIndex`, which scene-viewer sets to
 * the VIEWING DEVICE's current location:
 *
 *     window.decisionSystem.locationIndex = currentLocation;
 *
 * But a decision is chosen globally — getNextUnansweredDecision() scans
 * Object.values(this.decisionPoints) with no location filter. So two teammates
 * on the same decision computed DIFFERENT doc ids: the Recorder still on
 * location 0 published to `team__scen__loc0__dp1` while a teammate who had
 * walked ahead to location 1 subscribed to `team__scen__loc1__dp1` — waiting on
 * "Waiting for your Recorder…" forever, watching a document nobody would write.
 *
 * Non-writers advance faster precisely because they have nothing to type, so
 * the desync is the common case rather than an edge case.
 *
 * WHY DROPPING THE SEGMENT IS SAFE, and not just convenient: decisionId is
 * already unique within a scenario. decisionPoints is one object per scenario
 * and the next-unanswered lookup matches dp.id across all of it, which only
 * works if ids do not repeat.
 *
 * WHY OTHER IDS KEEP THEIR loc SEGMENT: pendingSubmissions and teamDrafts are
 * genuinely per-location — each location has its own writing task — and they
 * are selected by location, not globally. The segment is correct there and
 * wrong here, which is the whole distinction the row turns on.
 *
 * BEHAVIOURAL: the real _teamDecisionDocId is lifted and run.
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
const DS = readFileSync(resolve(repo, 'ar-app', 'js', 'decision-system.js'), 'utf8');
const APP = readFileSync(resolve(repo, 'ar-app', 'app.js'), 'utf8');
const LOCK = readFileSync(resolve(repo, 'ar-app', 'js', 'session-lock.js'), 'utf8');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The real _teamDecisionDocId, brace-matched on its definition. */
function docIdMethod() {
    const at = DS.indexOf('\n    _teamDecisionDocId(decisionId) {');
    assert.notEqual(at, -1, '_teamDecisionDocId not found — renamed?');
    const open = DS.indexOf('{', at);
    let depth = 0, i = open, inStr = null;
    for (; i < DS.length; i++) {
        const c = DS[i];
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, 'braces did not balance');
    return DS.slice(at, i + 1).trim();
}

/** An object carrying the real method, with the given state. */
function sys({ teamId = 'T1', scenarioId = 'scen', locationIndex = 0 } = {}) {
    const ctx = { String, Object };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(`var obj = { teamId: null, scenarioId: null, locationIndex: 0,
                                 ${docIdMethod()} };`, ctx);
    Object.assign(ctx.obj, { teamId, scenarioId, locationIndex });
    return ctx.obj;
}

// ---------------------------------------------------------------------------
// The finding.
// ---------------------------------------------------------------------------

test('teammates on different locations compute the SAME decision doc id', () => {
    // The bug, stated directly. The two ids were different strings before.
    const recorder = sys({ locationIndex: 0 });
    const walkedAhead = sys({ locationIndex: 1 });
    assert.equal(recorder._teamDecisionDocId('dp1'), walkedAhead._teamDecisionDocId('dp1'));
});

test('the location index no longer appears in the id at all', () => {
    const s = sys({ locationIndex: 3 });
    const id = s._teamDecisionDocId('dp1');
    assert.ok(!/loc/.test(id), 'the id still carries a location segment: ' + id);
    assert.equal(id, 'T1__scen__dp1');
});

test('it agrees across every plausible pacing', () => {
    const ids = new Set([0, 1, 2, 5, 99].map((i) => sys({ locationIndex: i })._teamDecisionDocId('dp2')));
    assert.equal(ids.size, 1, 'pacing still splits the team: ' + [...ids].join(' | '));
});

// ---------------------------------------------------------------------------
// It must still separate everything it was separating before.
// ---------------------------------------------------------------------------

test('different decisions stay different', () => {
    const s = sys();
    assert.notEqual(s._teamDecisionDocId('dp1'), s._teamDecisionDocId('dp2'));
});

test('different teams stay different', () => {
    assert.notEqual(sys({ teamId: 'A' })._teamDecisionDocId('dp1'),
                    sys({ teamId: 'B' })._teamDecisionDocId('dp1'));
});

test('different scenarios stay different', () => {
    assert.notEqual(sys({ scenarioId: 's1' })._teamDecisionDocId('dp1'),
                    sys({ scenarioId: 's2' })._teamDecisionDocId('dp1'));
});

test('the missing-context fallbacks survive', () => {
    // A solo/guest session has no team; the id must still be well-formed
    // rather than containing "undefined".
    const s = sys({ teamId: null, scenarioId: null });
    const id = s._teamDecisionDocId('dp1');
    assert.equal(id, 'noteam__noscen__dp1');
    assert.ok(!/undefined|null/.test(id));
});

// ---------------------------------------------------------------------------
// The premise the fix rests on.
// ---------------------------------------------------------------------------

test('decisions really are selected globally, not per location', () => {
    // If the next-unanswered lookup were location-scoped, keying by location
    // would have been defensible and the fix would be wrong.
    const src = code(DS);
    assert.match(src, /Object\.values\(this\.decisionPoints\)/);
    assert.match(src, /allDecisions\.find\(dp => !answeredIds\.includes\(dp\.id\)\)/);
    // No location filter anywhere in that selection.
    const at = src.indexOf('const allDecisions = Object.values(this.decisionPoints)');
    const near = src.slice(at, at + 220);
    assert.ok(!/locationIndex/.test(near), 'the selection is location-aware after all');
});

// ---------------------------------------------------------------------------
// The ids that SHOULD keep their location segment.
// ---------------------------------------------------------------------------

test('pendingSubmissions is still keyed per location', () => {
    // Each location has its own writing task, and the per-location docs are selected BY
    // location — the segment is correct there. A sweeping "remove loc from
    // doc ids" change would have merged every location's submission into one.
    assert.match(code(LOCK), /\$\{teamId\}__\$\{scenarioId\}__loc\$\{locationIndex\}/);
    assert.match(code(APP), /\$\{team\}__\$\{scen\}__loc\$\{loc\}/);
});

test('teamDrafts is still keyed per location', () => {
    assert.match(code(APP), /teamDrafts'\)\.doc\(`\$\{channel\}__\$\{scen\}__loc\$\{i\}`\)/);
});

test('only the decision id was changed', () => {
    // The decision doc id is built in exactly one place; if a second copy
    // appears, the two can drift and the desync comes back.
    // Anchored on the DEFINITION (newline + class indent), not any call: the
    // subscribe path passes a variable that happens to be named decisionId,
    // so a bare name matches the caller too — which is how the assertion
    // failed first time.
    const built = (code(DS).match(/\n    _teamDecisionDocId\(/g) || []).length;
    assert.equal(built, 1, 'the decision doc id must have exactly one builder');
    // And every consumer goes through it.
    assert.ok(!/collection\('teamDecisions'\)\.doc\(`/.test(code(DS)),
        'no consumer may hand-build the decision doc id');
});
