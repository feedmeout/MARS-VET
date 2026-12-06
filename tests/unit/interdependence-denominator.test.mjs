/**
 * The score that would not say what it was measuring.
 *
 * ── The finding ───────────────────────────────────────────────────────────
 *
 * `collaboration_score` is `interdependenceScore`: four 25-point components.
 * One of them, turn balance, is only computed when at least two roles have
 * taken a turn — and `collaborationMetrics.turnTaking` is per-device
 * in-memory state. collaboration-ui.js records only the LOCAL student's
 * contributions, so a teammate typing on their own device never reaches the local
 * instance. One acting role is the NORMAL case, so the component is usually
 * skipped.
 *
 * The fix stopped that capping the metric at 75, by scoring out of the
 * components that could be measured. That is correct, and it is invisible: a
 * three-component 80 and a four-component 80 are different measurements
 * wearing the same number, and nothing in the exported data said which one a
 * row was.
 *
 * ── What landed ───────────────────────────────────────────────────────────
 *
 * The denominator now travels with the score — through
 * `exportResearchData()`, through the session doc la-module stamps, and out
 * to a `collaboration_score_components` CSV column.
 *
 * ── What deliberately did NOT land, and why ───────────────────────────────
 *
 * Making turn balance actually work means merging turns team-wide, and the
 * obvious channel is the `teamDrafts` doc — which anonymous clients can read
 * today (the anonymous-student writes, confirmed against production by
 * tests/audit-production-rules.mjs). Publishing per-student turn counts there
 * while App Check enforcement is off would put more behavioural data about
 * minors somewhere a stranger can read it, to fix a measurement rather than a
 * harm. The tests pin the honest-reporting fix, not that one.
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

const LA = read('ar-app/analytics/la-module.js');
const EXPORT = read('ar-app/analytics/data-export.js');

/** The real framework, lifted out of the student runtime. */
function loadFramework() {
    const src = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/cases-framework.js');
    const load = new Function('window', 'module', src + '\nreturn module.exports;');
    const win = {};
    const Ctor = load(win, { exports: {} });
    assert.equal(typeof Ctor, 'function', 'MARSVETFramework did not export');
    return { Ctor, win };
}

/**
 * A framework instance with controlled collaboration state.
 * `roles` is the list of roles that have taken a turn.
 */
function frameworkWith(roles) {
    const { win } = loadFramework();
    const f = win.MARSVET;
    assert.ok(f, 'the global instance is gone');
    f.collaborationMetrics.turnTaking = roles.map((role) => ({ role, action: 'typing', timestamp: 1 }));
    f.collaborationMetrics.negotiationEvents = [];
    f.infoSharing.infoSharingEvents = [];
    f.infoSharing.infoIntegrationScore = 0;
    return f;
}

// ---------------------------------------------------------------------------
// The premise, and the number itself.
// ---------------------------------------------------------------------------

test('the score really is rescaled over the measurable components', () => {
    // An earlier fix's behaviour, restated as the premise the row builds on. If the premise
    // ever stops being true, the denominator below is describing nothing.
    //
    // The counts dropped by one. NEGOTIATION is now gated too: its only
    // writer, trackNegotiationEvent, has no caller anywhere in the app, so the
    // count is 0 for every real team and scoring it 0/25 was a fixed 25-point
    // loss rather than a measurement. The fixtures here emit no negotiation
    // events, so they now correctly exclude that component. The BEHAVIOUR
    // under test — the denominator counts only what could be measured — is
    // unchanged and is what the numbers still assert.
    const solo = frameworkWith(['recorder', 'recorder']);
    solo.calculateInterdependenceScore();
    assert.equal(solo.collaborationMetrics.interdependenceComponents, 2,
        'one acting role skips turn balance, and nothing emits negotiation');

    const team = frameworkWith(['recorder', 'navigator']);
    team.calculateInterdependenceScore();
    assert.equal(team.collaborationMetrics.interdependenceComponents, 3,
        'two acting roles bring turn balance back');
});

test('a negotiation event, if one is ever emitted, restores the component', () => {
    // The gate is on the COUNT, not on a constant, so wiring an emitter later
    // needs no further change here. Pinned so nobody "simplifies" it into a
    // permanent exclusion.
    const f = frameworkWith(['recorder', 'navigator']);
    f.collaborationMetrics.negotiationEvents.push({ type: 'clarification', ts: 1 });
    f.calculateInterdependenceScore();
    assert.equal(f.collaborationMetrics.interdependenceComponents, 4,
        'an emitted negotiation event puts the fourth component back');
});

test('a perfect team still reads 100 on three components', () => {
    // The point of an earlier fix's rescaling: the ceiling must not depend on whether
    // turn data happened to be collectable. The rescaling is what makes a
    // three-component score comparable at all — and what makes recording the
    // denominator necessary rather than merely nice.
    const f = frameworkWith(['recorder', 'recorder']);
    // The sharing component scores rolesWhoShared against
    // _interdependenceRoleSlots(), which defaults to the team size (4 with no
    // window.app). Three sharers out of four slots is 18.75/25, not a perfect
    // team — the first draft of the test asserted 100 against exactly that
    // and read 92. Fill every slot rather than assume how many there are.
    const slots = f._interdependenceRoleSlots();
    assert.ok(slots >= 2, 'the role-slot helper returned nothing usable');
    f.infoSharing.infoSharingEvents = Array.from({ length: slots }, (_, i) => ({ role: 'r' + i }));
    f.infoSharing.infoIntegrationScore = 1;
    f.collaborationMetrics.negotiationEvents = [{}, {}, {}, {}, {}];
    const score = f.calculateInterdependenceScore();
    assert.equal(score, 100, 'a three-component team could not reach the top');
    assert.equal(f.collaborationMetrics.interdependenceComponents, 3);
});

test('the denominator is a component COUNT, not a point total', () => {
    // applicable is in points (25 each). Exporting 75 where an analyst
    // expects 3 would be a new unit nobody was told about.
    const f = frameworkWith(['recorder']);
    f.calculateInterdependenceScore();
    const n = f.collaborationMetrics.interdependenceComponents;
    assert.ok(n >= 1 && n <= 4, `expected 1-4 components, got ${n}`);
});

// ---------------------------------------------------------------------------
// It travels with the score, everywhere the score goes.
// ---------------------------------------------------------------------------

test('exportResearchData carries it beside the score, in both places', () => {
    const f = frameworkWith(['recorder']);
    f.scenarioId = 'hvac-refrigeration-01';
    f.initialized = true;
    f.sessionStartTime = Date.now();
    const rd = f.exportResearchData();
    assert.equal(typeof rd.collaborativeDiscourse.interdependenceComponents, 'number',
        'the detailed block reports a score with no denominator');
    assert.equal(typeof rd.summary.interdependenceComponents, 'number',
        'the summary block reports a score with no denominator');
    assert.equal(rd.summary.interdependenceComponents,
        rd.collaborativeDiscourse.interdependenceComponents,
        'the two blocks disagree about the same number');
});

test('la-module stamps it onto the session doc the export reads', () => {
    // Without the stamp the CSV column is blank for every live session, and the
    // whole row is decoration.
    const at = LA.indexOf('interdependenceScore: score');
    assert.notEqual(at, -1, "la-module's stamp moved");
    const block = LA.slice(at, LA.indexOf('return out;', at));
    assert.match(block, /interdependenceComponents/,
        'the score is stamped without its denominator');
});

test('an unresolvable denominator is left ABSENT, never written as 0', () => {
    // la-module's own documented rule. A 0 would claim the score came from no
    // components at all, which no row can mean — the same "absent, not
    // fabricated" discipline the rest of that method already follows.
    const at = LA.indexOf('const parts = f.collaborationMetrics?.interdependenceComponents');
    assert.notEqual(at, -1, 'the guarded stamp is gone');
    const block = LA.slice(at, at + 400);
    assert.match(block, /typeof parts === 'number' && isFinite\(parts\) && parts > 0/,
        'a missing or zero denominator would be written as a real value');
});

// ---------------------------------------------------------------------------
// The export column.
// ---------------------------------------------------------------------------

test('the sessions CSV carries the column', () => {
    assert.match(EXPORT, /'collaboration_score_components'/);
    assert.match(EXPORT, /session\.collaborationMetrics\?\.interdependenceComponents \?\? ''/,
        'the cell is not populated from the stamped field');
});

test('it is APPENDED, so positional imports do not shift', () => {
    // The recorded decision established appending for its two columns and the reason is
    // unchanged: inserting beside collaboration_score reads better and
    // silently breaks every import already written against the CSV.
    const at = EXPORT.indexOf("'collaboration_score_components'");
    assert.notEqual(at, -1);
    assert.ok(EXPORT.indexOf("'collaboration_score'") < at, 'it was inserted, not appended');
    assert.ok(EXPORT.indexOf("'info_sharing_double_counted'") < at,
        'it was placed before the decided columns, shifting them');
    assert.ok(EXPORT.indexOf("'cefr_level'") < at);
});

test('the header row and the data row agree on width', () => {
    // A column added to one and not the other produces a CSV that every tool
    // parses and every analyst mis-reads.
    const start = EXPORT.indexOf("'collaboration_score',");
    const colsEnd = EXPORT.indexOf('];', start);
    const header = EXPORT.slice(EXPORT.lastIndexOf('const columns = [', start), colsEnd);
    const names = [...header.matchAll(/^\s*'([a-z0-9_]+)',?$/gm)].map((m) => m[1]);
    assert.ok(names.length >= 15, `only ${names.length} columns parsed`);

    const rowStart = EXPORT.indexOf('return [', colsEnd);
    const rowEnd = EXPORT.indexOf("].join(',');", rowStart);
    const rowSrc = EXPORT.slice(rowStart, rowEnd);
    // Count top-level commas in the row array — nesting is one level at most
    // here (function calls), so track depth rather than splitting blindly.
    let depth = 0, cells = 1, inStr = null, inLine = false;
    for (let i = 'return ['.length; i < rowSrc.length; i++) {
        const c = rowSrc[i], n = rowSrc[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && n === '/') { inLine = true; i++; continue; }
        if (c === "'" || c === '"' || c === '`') { inStr = c; continue; }
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') depth--;
        else if (c === ',' && depth === 0) cells++;
    }
    assert.equal(cells, names.length,
        `${names.length} headers but ${cells} cells — the CSV is misaligned`);
});

test('the codebook says what the column means and what it does not', () => {
    // A bare column name is how a denominator gets read as a count of
    // something else. It must also record why turn balance was NOT fixed, or
    // the next person reads the gap as an oversight.
    const at = EXPORT.indexOf('`collaboration_score_components`, the denominator of');
    assert.notEqual(at, -1, 'the codebook entry is missing');
    const block = EXPORT.slice(at, EXPORT.indexOf('const MARSVET_O07_SEAM', at));
    assert.ok(block.length > 600, 'the codebook entry is suspiciously short');
    assert.match(block, /Blank, never 0/);
    assert.match(block, /teamDrafts/, 'it does not say why turn balance stays unfixed');
    assert.match(block, /App Check/, 'it does not name the blocker');
});
