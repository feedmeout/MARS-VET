/**
 * The completion screen's fail-safe is reachable.
 *
 * _hadCompanyThisRun wraps its own read and states the intent plainly:
 * "unreadable → assume company, so nothing is hidden wrongly". Hiding a real
 * team's collaboration scores is the bad outcome, so an unreadable team truth must
 * never be mistaken for working alone. _completionTileMetrics therefore must not
 * read teamTruth.drafts first and unguarded: anything that threw on that access
 * would throw out of the metrics before the fail-safe could run, and
 * showCompletion switches to the completion screen BEFORE computing the tiles, so
 * a throw would leave the student on a completion screen whose content was never
 * filled in (the summary gone, with both "Start New Scenario" and the leaderboard
 * link). The end of a scenario is the wrong place to let an exception decide
 * whether there is a way onward.
 *
 * THE TRAP: returning [] on failure is tidier and silently INVERTS the fail-safe:
 * "no drafts" is evidence of working alone, so an unreadable truth would be read
 * as a solo run and the real team's scores would be hidden. So the reader
 * distinguishes "none" ([]) from "could not tell" (null), and the tests pin both
 * directions.
 *
 * BEHAVIOURAL: the real _completionTileMetrics, _hadCompanyThisRun and
 * _safeTeamDrafts are lifted and run, with a team truth whose `drafts` accessor
 * throws.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource } from './source.mjs';

const APP = appSource();

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function member(sig) {
    const at = APP.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    const open = APP.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < APP.length; i++) {
        const c = APP[i], next = APP[i + 1];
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
    assert.equal(depth, 0, sig + ' braces did not balance');
    return APP.slice(at, i + 1).trim();
}

/** The three real methods, with no CASES data (so drafts are the only signal). */
function app({ cases = undefined } = {}) {
    const src = [member('_completionTileMetrics(researchData, teamTruth)'),
                 member('_safeTeamDrafts(teamTruth)'),
                 member('_hadCompanyThisRun(teamTruth)')].join('\n');
    const C = new Function('window', 'return class S {\n'
        + '  _readCasesTileSnapshot() { return null; }\n'
        + src.replace(/^\s*/, '') + '\n}')({ CASES: cases });
    return new C();
}

const RD = { summary: {
    interdependenceScore: 8, integrationScore: 0,
    totalSharingEvents: 1, totalContributions: 1
} };

const hostile = () => ({ get drafts() { throw new Error('unreadable'); } });

// ---------------------------------------------------------------------------
// The unreadable case.
// ---------------------------------------------------------------------------

test('an unreadable team truth does not throw out of the tile computation', () => {
    // The computation threw before the guard existed, which blanked the completion screen.
    const tiles = app()._completionTileMetrics(RD, hostile());
    assert.ok(tiles && typeof tiles === 'object', 'no tiles were produced');
});

test('and it is NOT reported as a solo run', () => {
    // The fail-safe, now actually reachable. Reporting solo here would hide a
    // real team's scores on the strength of a failed property read.
    const tiles = app()._completionTileMetrics(RD, hostile());
    assert.equal(tiles.soloRun, false,
        'an unreadable team truth was mistaken for working alone');
    assert.notEqual(tiles.interdependence, null, 'the score was hidden anyway');
    assert.notEqual(tiles.integration, null, 'the score was hidden anyway');
});

test('_hadCompanyThisRun says company for an unreadable truth', () => {
    assert.equal(app()._hadCompanyThisRun(hostile()), true);
});

// ---------------------------------------------------------------------------
// "none" and "could not tell" must stay distinguishable — the trap in the fix.
// ---------------------------------------------------------------------------

test('the reader returns null for unreadable and [] for genuinely absent', () => {
    // THE REGRESSION GUARD. Collapsing the two cases into [] is the tidier-looking
    // fix that reverses the fail-safe.
    const a = app();
    assert.equal(a._safeTeamDrafts(hostile()), null, 'unreadable must be distinguishable');
    assert.deepEqual(a._safeTeamDrafts({}), [], 'no drafts field → empty list');
    assert.deepEqual(a._safeTeamDrafts(null), [], 'no truth at all → empty list');
    assert.deepEqual(a._safeTeamDrafts({ drafts: 'not-an-array' }), [], 'wrong type → empty list');
});

test('a genuinely empty team truth IS still a solo run', () => {
    // The other direction. If the fix made everything "assume company", the
    // original defect returns — a student alone is shown a meaningless
    // "relying on each other" percentage.
    const tiles = app()._completionTileMetrics(RD, { drafts: [] });
    assert.equal(tiles.soloRun, true);
    assert.equal(tiles.interdependence, null);
    assert.equal(tiles.integration, null);
});

test('one participant\'s draft is still a solo run', () => {
    const tiles = app()._completionTileMetrics(RD, {
        drafts: [{ role: 'navigator', submitted: true, text: 'x', integrationScore: 0.5 }]
    });
    assert.equal(tiles.soloRun, true);
});

test('two participants\' drafts are not', () => {
    const tiles = app()._completionTileMetrics(RD, {
        drafts: [
            { role: 'navigator', submitted: true, text: 'x', integrationScore: 0.5 },
            { role: 'recorder', submitted: true, text: 'y', integrationScore: 0.9,
              teamMetrics: { interdependenceScore: 71, totalSharingEvents: 4, totalContributions: 6 } }
        ]
    });
    assert.equal(tiles.soloRun, false);
    assert.equal(tiles.interdependence, 71);
    assert.equal(tiles.integration, 70, 'mean of the two submitted integration scores');
    assert.equal(tiles.sharingEvents, 4);
    assert.equal(tiles.contributions, 6);
});

// ---------------------------------------------------------------------------
// The reports did not load in time (`degraded`). Found 25 Dec 2026: on a slow
// connection the Recorder's teammates read "0 %" and, in red, "Most of the
// report doesn't match the scene evidence" over a report marked 60 %. Without
// the change the first assertion fails (0).
// ---------------------------------------------------------------------------

test('reports that did not load give no figure and no verdict; a report the device checked keeps its own', () => {
    const late = { drafts: [null, null], decisions: null, degraded: true, participantRoles: ['navigator', 'critic'] };
    const tiles = app()._completionTileMetrics(RD, late);
    assert.equal(tiles.soloRun, false);
    assert.equal(tiles.integration, null, 'null: "–" on the tile, "Your teacher will review the report" under it');
    assert.match(APP, /: tiles\.integration === null \? null /, 'the outcome line gives no tier for it');

    const own = app()._completionTileMetrics({ summary: { ...RD.summary, integrationScore: 60 } }, late);
    assert.equal(own.integration, 60, "the Recorder's own device checked the report");
    const read = app()._completionTileMetrics(RD, { ...late, drafts: [{ role: 'recorder', submitted: true, integrationScore: 0 }, null] });
    assert.equal(read.integration, 0, 'a report that was read keeps its real 0');
    assert.equal(app()._completionTileMetrics(RD, { ...late, degraded: false }).integration, 0, 'nothing was submitted, and that was read');
});

// ---------------------------------------------------------------------------
// The counts survive a solo run — they are true either way.
// ---------------------------------------------------------------------------

test('a solo run keeps its two COUNTS', () => {
    // "You shared something once" is true whether or not anyone was listening,
    // and the student did do it. Only the relational measures go.
    const tiles = app()._completionTileMetrics(RD, { drafts: [] });
    assert.equal(tiles.sharingEvents, 1);
    assert.equal(tiles.contributions, 1);
});

test('no research data at all still produces usable tiles', () => {
    const tiles = app()._completionTileMetrics(undefined, undefined);
    assert.equal(tiles.sharingEvents, 0);
    assert.equal(tiles.contributions, 0);
    assert.equal(tiles.soloRun, true);
});

// ---------------------------------------------------------------------------
// Both readers go through the one reader.
// ---------------------------------------------------------------------------

test('neither function reads teamTruth.drafts directly any more', () => {
    // Two independent reads is how they came to disagree about what an
    // unreadable truth means.
    for (const sig of ['_completionTileMetrics(researchData, teamTruth)',
                       '_hadCompanyThisRun(teamTruth)']) {
        const body = strip(member(sig));
        assert.ok(!/Array\.isArray\(teamTruth\.drafts\)/.test(body),
            sig + ' still reads teamTruth.drafts itself');
        assert.match(body, /_safeTeamDrafts\(teamTruth\)/, sig + ' does not use the shared reader');
    }
});

test('the shared reader cannot throw', () => {
    const body = strip(member('_safeTeamDrafts(teamTruth)'));
    assert.match(body, /try \{/, 'not guarded');
    assert.match(body, /return null;/, 'no unreadable signal');
});

test('the tile path treats null as empty rather than crashing on it', () => {
    // The other half of keeping the two cases distinct: the metrics do not care
    // WHY there are no drafts, only _hadCompanyThisRun does. If the null leaked
    // into the fold-in loops they would throw on .filter.
    assert.match(strip(member('_completionTileMetrics(researchData, teamTruth)')),
        /_safeTeamDrafts\(teamTruth\) \|\| \[\]/,
        'the null is not normalised before the drafts are iterated');
});

test('showCompletion still switches screen before building the summary', () => {
    // The ordering that turns a throw here into a blank completion screen. If it
    // ever reverses, the reasoning in the test file needs revisiting — and the
    // hardening becomes less urgent, not more.
    const src = strip(APP);
    const screenAt = src.indexOf("this.showScreen('completion-screen')");
    const tilesAt = src.indexOf('this._completionTileMetrics(researchData, teamTruth)');
    assert.notEqual(screenAt, -1, 'the completion screen is no longer shown by id');
    assert.notEqual(tilesAt, -1, 'the tile call is gone');
    assert.ok(screenAt < tilesAt,
        'the summary is now built before the screen is shown — re-read the note above');
});
