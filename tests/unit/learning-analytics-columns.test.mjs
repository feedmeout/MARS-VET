/**
 * Three columns of the teacher's learning_analytics / session_log tables
 * said something untrue, and one of them disagreed with the analysis-ready
 * export of the same lesson.
 *
 * 1. turn_balance — THE FOURTH COPY.
 *
 *    The fix unified three implementations of the contribution-type list onto
 *    js/contribution-types.js, because the old six-type literal omits
 *    `cases_collaborative_contribution`, the only role-tagged turn stream that
 *    exists in BOTH arms. analytics/data-export.js held a fourth copy that was
 *    never migrated — and it is the exporter hub.html and the teacher
 *    dashboard load. turn-balance-instrument.test.mjs never read the
 *    exporter, and its own comment said "A fourth copy would do it again".
 *
 *    Of the six it named, `cases_turn_taking` and `collaborative_action` have
 *    no producer, `writing_submission` / `writing_event` carry no role, and
 *    `cases_info_sharing` comes from the share button, which exists only in
 *    the ASYMMETRIC briefing. In a SYMMETRIC team only `decision_vote` could
 *    ever contribute.
 *
 *    Measured by running both implementations over one station with three
 *    role-tagged typing turns:
 *
 *        data-export.js               0
 *        research-analytics-export    0.75
 *
 *    Two files the same teacher downloads, disagreeing on the headline
 *    collaboration-equity variable, in the direction that flatters
 *    AR_ASYMMETRIC — the bias the fix exists to remove. And `let turnBalance = 0`
 *    published that as a MEASURED value where the sibling deliberately writes
 *    null ("a 0 would read as maximal inequality that was never observed").
 *
 * 2. team_id — empty on 100% of rows.
 *
 *    `pseudonymiseTeamId(sessionData.teamName || sessionData.teamId)`.
 *    la-module defaults teamName to 'Unknown Team', so it is always truthy and
 *    the teamId branch was unreachable; pseudonymiseTeamId then correctly
 *    fails closed on a student-chosen display name. Meanwhile teamId is
 *    ALREADY the exportable pseudonym — team-manager mints it through
 *    PseudonymisedIds.mintTeamId as T### — and passes straight through. So the
 *    column the fix added to make member-level rows joinable to team-level tables,
 *    "in a study whose unit of collaboration is the team", was blank
 *    everywhere. Five sites had the operands the same way round.
 *
 * 3. ar_technical_issue / used_backup_paper — a constant false.
 *
 *    `grep -rn setSessionFlags` over the whole tree returns one line: its own
 *    definition. Nothing writes the marsvet_session_flags_* key, so
 *    _getSessionFlags always fell through to its default. Both flags are
 *    protocol-fidelity variables: a lesson where the AR failed and the class
 *    worked from printed materials is an AR-arm session that delivered the
 *    PAPER treatment, and the export asserted on every row that nothing of
 *    the kind happened. Null makes the cell empty, which reads as "not recorded".
 *    Building the teacher control that would raise the flag is a product
 *    decision and is NOT part of the change pinned here.
 *
 * BEHAVIOURAL: both turn-balance implementations are lifted and run against
 * the same station.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const DE = read('ar-app/analytics/data-export.js');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const CANON = read('ar-app/js/contribution-types.js');

function method(src, sig) {
    const at = src.indexOf('\n    ' + sig);
    assert.notEqual(at, -1, sig + ' not found — renamed?');
    let depth = 0, i = src.indexOf('{', at), s = null, l = false, b = false;
    for (; i < src.length; i++) {
        const c = src[i], n = src[i + 1];
        if (l) { if (c === '\n') l = false; continue; }
        if (b) { if (c === '*' && n === '/') { b = false; i++; } continue; }
        if (s) { if (c === '\\') { i++; continue; } if (c === s) s = null; continue; }
        if (c === '/' && n === '/') { l = true; i++; continue; }
        if (c === '/' && n === '*') { b = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { s = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    assert.equal(depth, 0, sig + ' braces did not balance');
    return src.slice(at, i + 1).trim();
}

// The canon, executed.
const canonWin = {};
{
    const ctx = { window: canonWin };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(CANON, ctx);
}
const CANON_LIST = canonWin.MARSVET_ContributionTypes.list();

const DE_BLOCK = method(DE,
    '_assembleLocationMetricsFromEvents(events, sessionData, locationIndex) {');

/** data-export's real turn-balance arithmetic, lifted out of the method. */
function deTurnBalance(events, locationIndex) {
    const start = DE_BLOCK.indexOf('const CT = (typeof window');
    assert.notEqual(start, -1, 'data-export must read the canon');
    const end = DE_BLOCK.indexOf('// info_sharing_events', start);
    assert.ok(end > start, 'could not find the end of the turn-balance block');
    const ctx = { Object, Math, Array, console: { warn() {}, log() {} }, window: canonWin };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('function run(events, locationIndex) {\n'
        + DE_BLOCK.slice(start, end) + '\n  return turnBalance;\n}', ctx);
    return ctx.run(events, locationIndex);
}

/** The canonical one, from research-analytics-export.js. */
function raeTurnBalance(events) {
    const ctx = {
        Object, Math, Array, console: { warn() {}, log() {} }, window: canonWin,
        ResearchAnalyticsExport: { TURN_BALANCE_ROLES: ['navigator', 'narrator', 'recorder', 'critic'] },
    };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var o = { ' + method(RAE, 'calculateTurnBalance(turnEvents) {') + ' };', ctx);
    return ctx.o.calculateTurnBalance(events.filter((e) => CANON_LIST.indexOf(e.eventType) !== -1));
}

const turn = (role) =>
    ({ eventType: 'cases_collaborative_contribution', data: { locationIndex: 0, role } });

// ── 1. the two exporters must agree ──────────────────────────────────────────

test('a station with three role-tagged typing turns reads the same in both', () => {
    // The measurement. Before: 0 here, 0.75 there.
    const station = [turn('navigator'), turn('narrator'), turn('recorder'),
                     { eventType: 'writing_submission', data: { locationIndex: 0 } }];
    const de = deTurnBalance(station, 0);
    assert.equal(de, raeTurnBalance(station), 'the two exports disagree on the same station');
    assert.ok(de > 0, 'and it is a real value, not the old flat zero');
});

test('they agree on an unbalanced station too', () => {
    // One student doing all the typing must not read as balanced in either.
    const station = [turn('recorder'), turn('recorder'), turn('recorder')];
    const de = deTurnBalance(station, 0);
    assert.equal(de, raeTurnBalance(station));
    assert.ok(de < deTurnBalance([turn('navigator'), turn('narrator'), turn('recorder')], 0),
        'one dominant role must score lower than an even trio');
});

test('nothing role-tagged is NULL in both, not zero', () => {
    // 0 reads as maximal inequality that was never observed; an empty cell
    // reads as missing. research-analytics-export says so in its own comment.
    const station = [{ eventType: 'writing_submission', data: { locationIndex: 0 } }];
    assert.equal(deTurnBalance(station, 0), null);
    assert.equal(raeTurnBalance(station), null);
    assert.equal(deTurnBalance([], 0), null, 'an empty station too');
});

test('and only this station counts', () => {
    // The filter still keys on locationIndex; a turn at station 1 must not
    // land in station 0's row.
    const other = { eventType: 'cases_collaborative_contribution',
                    data: { locationIndex: 1, role: 'navigator' } };
    assert.equal(deTurnBalance([other], 0), null);
    assert.ok(deTurnBalance([other], 1) !== null);
});

test('the exporter reads the canon rather than a fifth copy', () => {
    // turn-balance-instrument.test.mjs now enumerates data-export.js too; the
    // behavioural half is here — the list it actually uses is the canon's.
    assert.match(DE_BLOCK, /window\.MARSVET_ContributionTypes/);
    assert.ok(!/eventType === 'cases_turn_taking'/.test(DE_BLOCK),
        'the old inline chain must be gone');
    // A type only the canon knows about must reach the count.
    assert.ok(CANON_LIST.includes('cases_collaborative_contribution'));
    assert.ok(deTurnBalance([turn('navigator'), turn('narrator')], 0) !== null,
        'the live turn stream must be counted');
});

// ── 2. team_id ───────────────────────────────────────────────────────────────

test('every team-id expression asks for the id before the display name', () => {
    // Five sites had it the other way round. teamName is always truthy
    // (la-module defaults it to 'Unknown Team'), so name-first is unreachable
    // code and an empty column.
    const calls = [...DE.matchAll(/pseudonymiseTeamId\(\s*([^)]*?)\s*\)/gs)].map((m) => m[1]);
    const withBoth = calls.filter((c) => /teamId/.test(c) && /teamName/.test(c));
    assert.ok(withBoth.length >= 4, 'expected the id/name fallbacks, found ' + withBoth.length);
    for (const c of withBoth) {
        assert.ok(c.indexOf('teamId') < c.indexOf('teamName'),
            'name is asked first in: ' + c.replace(/\s+/g, ' '));
    }
});

test('the premise — a display name cannot be pseudonymised, a T### can', () => {
    // Which is why name-first emptied the column rather than leaking anything,
    // and why id-first fills it. The passthrough test is delegated: it lives in
    // PseudonymisedIds.isExportablePseudonym, which owns the definition.
    const body = method(DE, 'pseudonymiseTeamId(value) {');
    assert.match(body, /this\._isExportable\(translated\)/,
        'the exportable-pseudonym check is what lets a T### through');
    assert.match(body, /return null;/, 'and an unmappable display name fails closed');
    assert.match(method(DE, '_isExportable(value) {'),
        /window\.PseudonymisedIds\.isExportablePseudonym\(value\)/);
    // Run the real predicate: T### through, a student-chosen name refused.
    const ids = read('ar-app/js/pseudonymised-ids.js');
    const ctx = { window: {}, localStorage: { getItem: () => null, setItem() {} },
                  JSON, String, Math, Date, console: { warn() {}, log() {} } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(ids, ctx);
    const P = ctx.window.PseudonymisedIds;
    assert.equal(P.isExportablePseudonym('T001'), true);
    assert.equal(P.isExportablePseudonym('Οι Ταξιδιώτες'), false);
});

test('and the session record really carries teamId', () => {
    // Read off the emulator during the trio lesson: the session document's
    // keys include teamId beside teamName. If la-module stops writing it,
    // id-first silently falls back to the name and the column empties again.
    assert.match(read('ar-app/analytics/la-module.js'), /teamId: \(\(\) => \{/);
});

// ── 3. the protocol-fidelity flags ───────────────────────────────────────────

test('an unrecorded session flag is null, not a measured false', () => {
    const ctx = { JSON, localStorage: { getItem: () => null }, console: { warn() {} } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var o = { ' + method(DE, '_getSessionFlags(sessionId) {') + ' };', ctx);
    const flags = ctx.o._getSessionFlags('sess_1');
    assert.equal(flags.ar_technical_issue, null);
    assert.equal(flags.used_backup_paper, null);
});

test('a flag that WAS recorded still reports its boolean', () => {
    // Null must mean "nobody said", not "the feature is off".
    const store = { marsvet_session_flags_sess_1: JSON.stringify({ ar_technical_issue: true }) };
    const ctx = { JSON, localStorage: { getItem: (k) => store[k] ?? null }, console: { warn() {} } };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext('var o = { ' + method(DE, '_getSessionFlags(sessionId) {') + ' };', ctx);
    const flags = ctx.o._getSessionFlags('sess_1');
    assert.equal(flags.ar_technical_issue, true);
    assert.equal(flags.used_backup_paper, false, 'present record, absent key, is a real false');
});

test('the CSV writer renders an unrecorded flag as an empty cell', () => {
    const body = method(DE, '_sessionLogToCSV(records) {');
    assert.match(body, /if \(val === null \|\| val === undefined\) return '';/);
    assert.match(body, /'ar_technical_issue',/);
});

test('there is still no writer, which is why the default is what ships', () => {
    // If a teacher control is ever built, the test fails and the note in
    // _getSessionFlags should be revisited rather than deleted.
    const writers = [];
    for (const rel of ['ar-app/hub.html', 'ar-app/analytics/teacher-dashboard.html',
                       'ar-app/teacher-dashboard/dashboard.js', 'ar-app/app.js']) {
        if (/setSessionFlags\s*\(/.test(read(rel))) writers.push(rel);
    }
    assert.deepEqual(writers, [],
        'a capture control now exists — the flags are measurable, so revisit the null default');
});
