/**
 * The manipulation-check table: team x week, telemetry beside self-report.
 *
 * Paper 3 (Collaborative orchestration): "A manipulation-check telemetry
 * module records per-team role-exclusive access, cross-role sharing, and
 * turn-taking balance which are triangulated with three in-app self-report
 * items at two timepoints."
 *
 * The inputs are logged: station_content_delivered and hotspot_tap carry the role
 * and whether the content was role-only, cases_info_sharing and rashomon_sharing
 * record the shares, the contribution events carry the role, and the T2/T3
 * questionnaire waves carry manip_asymmetry, manip_sharing and manip_role_clarity.
 * ResearchAnalyticsExport.exportManipulationCheck puts them side by side, one row
 * per team x week, and the batch export lists it with the other research tables.
 *
 * The rows are built from synthetic sessions, events and survey responses by the
 * shipped module, in node:vm, with the real pseudonym module loaded so S### / T###
 * ids pass the export's fail-closed id check.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { readSource } from './page-source.mjs';
import { withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');
const RAE = read('ar-app/analytics/research-analytics-export.js');
const TD = read('ar-app/analytics/teacher-dashboard.html');

function exporter() {
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        console: { log() {}, warn() {}, error() {} },
        document: { addEventListener() {}, createElement: () => ({ style: {}, click() {} }),
            body: { appendChild() {}, removeChild() {} } },
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        setTimeout: () => 0, clearTimeout() {},
        module: undefined,
    };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext(read('ar-app/js/pseudonymised-ids.js'), ctx);
    vm.runInContext(read('ar-app/js/contribution-types.js'), ctx);
    vm.runInContext(read('ar-app/analytics/erasure-filter.js'), ctx);
    vm.runInContext(RAE, ctx);
    const ex = ctx.window.ResearchAnalyticsExport;
    ex.db = null;
    return ex;
}

const ROLES = ['navigator', 'narrator', 'recorder', 'critic'];
const T = '2026-03-02T09:';
let n = 0;
const ev = (sessionId, eventType, data, min = 10) =>
    ({ eventId: 'e' + (++n), sessionId, eventType, data, timestamp: `${T}${String(min).padStart(2, '0')}:00.000Z` });

/** Team T001, AR_ASYMMETRIC, week 2: four devices, one per role. */
function teamWeek({ teamId = 'T001', condition = 'AR_ASYMMETRIC', week = 2, classId = 'C01', first = 1 } = {}) {
    const sessions = ROLES.map((role, i) => ({
        sessionId: `${teamId}_w${week}_${role}`, participantId: `S${String(first + i).padStart(3, '0')}`,
        teamId, classId, condition, weekNumber: week, scenarioId: 'hvac-02', role,
        startTime: `2026-03-0${week}T09:00:00.000Z`,
    }));
    const sid = (role) => `${teamId}_w${week}_${role}`;
    const events = [];
    for (const role of ROLES) {
        for (const loc of [0, 1]) {
            events.push(ev(sid(role), 'station_content_delivered',
                { locationIndex: loc, contentType: 'role-specific', visibility: 'role', role }));
        }
    }
    // Role-only hotspot taps (two by the navigator, one by the critic) and
    // one on a shared hotspot, which is not role-exclusive access.
    events.push(ev(sid('navigator'), 'hotspot_tap', { locationKey: 'a', role: 'navigator', visibility: 'role', marked: true }));
    events.push(ev(sid('navigator'), 'hotspot_tap', { locationKey: 'a', role: 'navigator', visibility: 'role', marked: true }));
    events.push(ev(sid('critic'), 'hotspot_tap', { locationKey: 'a', role: 'critic', visibility: 'role', marked: true }));
    events.push(ev(sid('critic'), 'hotspot_tap', { locationKey: 'a', role: 'critic', visibility: 'shared', marked: true }));
    // Shares. The narrator's single press at station 1 logged THREE events
    // (the pre-O-07 double cases_info_sharing plus rashomon_sharing); the
    // critic shared at both stations. 3 distinct acts, 5 raw events.
    events.push(ev(sid('narrator'), 'cases_info_sharing', { role: 'narrator', locationIndex: 0 }, 12));
    events.push(ev(sid('narrator'), 'cases_info_sharing', { role: 'narrator', locationIndex: 0 }, 12));
    events.push(ev(sid('narrator'), 'rashomon_sharing', { role_shared: 'narrator', location_index: 0 }, 12));
    events.push(ev(sid('critic'), 'cases_info_sharing', { role: 'critic', locationIndex: 0 }, 13));
    events.push(ev(sid('critic'), 'cases_info_sharing', { role: 'critic', locationIndex: 1 }, 33));
    // Turns. Station 1: one typing turn per role; station 2: the recorder
    // alone, four. The shares above are turns too (cases_info_sharing is in
    // the canonical set; rashomon_sharing is not), so station 1 counts
    // navigator 1, narrator 3, recorder 1, critic 2 (balance 0.75) and
    // station 2 recorder 4, critic 1 (balance 0.35).
    for (const role of ROLES) {
        events.push(ev(sid(role), 'cases_collaborative_contribution', { role, locationIndex: 0 }, 14));
    }
    for (let k = 0; k < 4; k++) {
        events.push(ev(sid('recorder'), 'cases_collaborative_contribution', { role: 'recorder', locationIndex: 1 }, 35));
    }
    return { sessions, events };
}

const wave = (studentId, a, s, r) => ({ studentId, manip_asymmetry: a, manip_sharing: s, manip_role_clarity: r });

test('MV-C-13: teachers with the same team name and student code have separate telemetry and wave means', () => {
    const sessions = ['first', 'second'].map(teacherUid => ({
        teacherUid, sessionId: teacherUid, teamName: 'Blue', participantId: 'S001', weekNumber: 2, condition: 'AR_ASYMMETRIC',
    }));
    const rows = exporter().buildManipulationCheckRows({
        sessions, events: [ev('first', 'hotspot_tap', { visibility: 'role' })],
        posttests: sessions.map(({ teacherUid }, i) => ({ teacherUid, ...wave('S001', 1 + i, 3, 4) })),
        delayeds: sessions.map(({ teacherUid }, i) => ({ teacherUid, ...wave('S001', 5 - i, 3, 4) })),
    });
    assert.deepEqual(Array.from(rows, r => [r.sessions, r.role_only_taps, r.t2_manip_asymmetry, r.t3_manip_asymmetry]).sort(),
        [[1, 0, 2, 4], [1, 1, 1, 5]]);
});

test('one row per team x week, with the three telemetry measures and both waves', () => {
    const ex = exporter();
    const { sessions, events } = teamWeek();
    const rows = ex.buildManipulationCheckRows({
        sessions, events,
        posttests: [wave('S001', 5, 4, 5), wave('S002', 3, 4, 4), wave('S003', '', 4, 3)],
        delayeds: [wave('S004', 4, 5, 5)],
    });
    assert.equal(rows.length, 1);
    const r = rows[0];
    assert.equal(r.team_id, 'T001');
    assert.equal(r.class_id, 'C01');
    assert.equal(r.condition, 'AR_ASYM');
    assert.equal(r.medium, 'AR');
    assert.equal(r.mechanism, 'ASYMMETRIC');
    assert.equal(r.week_number, 2);
    assert.equal(r.sessions, 4);
    // Role-exclusive access.
    assert.equal(r.role_only_deliveries, 8, 'four roles x two stations');
    assert.equal(r.role_only_taps, 3, 'the shared-hotspot tap is not role-exclusive');
    assert.equal(r.roles_with_role_only_access, 4);
    // Cross-role sharing, de-duplicated.
    assert.equal(r.cross_role_shares, 3, 'one act per role per location');
    assert.equal(r.cross_role_share_events_raw, 5, 'the raw count ships beside it');
    // Turn balance: the mean of the two stations' balances, 0.75 and 0.35.
    assert.equal(r.turn_balance_mean, 0.55);
    assert.equal(r.turn_balance_stations, 2);
    // Self-report: the team's mean per item per wave; a blank answer is not a 0.
    assert.equal(r.t2_manip_asymmetry, 4);
    assert.equal(r.t2_manip_sharing, 4);
    assert.equal(r.t2_manip_role_clarity, 4);
    assert.equal(r.t2_responses, 3);
    assert.equal(r.t3_manip_asymmetry, 4);
    assert.equal(r.t3_manip_role_clarity, 5);
    assert.equal(r.t3_responses, 1);
});

test('weeks and teams are separate rows, and the waves repeat on each week of the team', () => {
    const ex = exporter();
    const a2 = teamWeek({ week: 2 });
    const a3 = teamWeek({ week: 3 });
    const b2 = teamWeek({ teamId: 'T002', condition: 'AR_SYMMETRIC', first: 5 });
    const rows = ex.buildManipulationCheckRows({
        sessions: [...a2.sessions, ...a3.sessions, ...b2.sessions],
        events: [...a2.events, ...a3.events, ...b2.events.slice(0, 3)],
        posttests: [wave('S001', 5, 5, 5), wave('S005', 2, 2, 2)],
    });
    // Spread: the rows are built in the vm realm.
    assert.deepEqual([...rows.map((r) => `${r.team_id}/${r.week_number}`)], ['T001/2', 'T001/3', 'T002/2']);
    assert.deepEqual([...rows.map((r) => r.t2_manip_sharing)], [5, 5, 2], 'each team its own members');
    assert.equal(rows[2].mechanism, 'SYMMETRIC');
    assert.equal(rows[2].role_only_deliveries, 3, 'events land in their own team-week only');
    assert.equal(rows[2].t3_responses, 0);
    assert.equal(rows[2].t3_manip_asymmetry, null, 'no T3 is empty, never 0');
});

test('a non-AR arm carries no telemetry values, and the condition filter applies', () => {
    const ex = exporter();
    const ar = teamWeek();
    const odd = teamWeek({ teamId: 'T003', condition: 'not_assigned', first: 9 });
    const rows = ex.buildManipulationCheckRows({ sessions: [...ar.sessions, ...odd.sessions],
        events: [...ar.events, ...odd.events] });
    const unassigned = rows.find((r) => r.team_id === 'T003');
    assert.equal(unassigned.medium, 'UNKNOWN');
    for (const c of ['role_only_deliveries', 'role_only_taps', 'cross_role_shares', 'turn_balance_mean']) {
        assert.equal(unassigned[c], null, `${c} must be null outside the AR arms`);
    }
    const filtered = ex.buildManipulationCheckRows({ sessions: [...ar.sessions, ...odd.sessions],
        events: [...ar.events, ...odd.events], conditionFilter: 'AR_ASYM' });
    assert.deepEqual([...filtered.map((r) => r.team_id)], ['T001']);
});

test('a session without a team or a week joins no row', () => {
    const ex = exporter();
    const { sessions, events } = teamWeek();
    sessions[0] = { ...sessions[0], teamId: undefined, teamName: undefined };
    sessions[1] = { ...sessions[1], weekNumber: null, scenarioId: 'custom' };
    const rows = ex.buildManipulationCheckRows({ sessions, events });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].sessions, 2);
});

test('exportManipulationCheck fetches, builds and formats; CSV header in column order', async () => {
    const ex = exporter();
    const { sessions, events } = teamWeek();
    ex.getEvents = async () => events;
    ex.getSessions = async () => sessions;
    ex.getPosttestSurveys = async () => [wave('S001', 4, 4, 4)];
    ex.getDelayedSurveys = async () => [];
    const csv = await ex.exportManipulationCheck({ format: 'csv' });
    assert.equal(csv.split('\n')[0], ['team_id', 'class_id', 'condition', 'medium', 'mechanism', 'week_number',
        'sessions', 'role_only_deliveries', 'role_only_taps', 'roles_with_role_only_access',
        'cross_role_shares', 'cross_role_share_events_raw', 'turn_balance_mean', 'turn_balance_stations',
        't2_manip_asymmetry', 't2_manip_sharing', 't2_manip_role_clarity', 't2_responses',
        't3_manip_asymmetry', 't3_manip_sharing', 't3_manip_role_clarity', 't3_responses',
        // Appended: sequence or library extension (export-scenario-kind.test.mjs).
        'scenario_kind',
        // and the study of the arm (same-tool-study.test.mjs).
        'study_type'].join(','));
    const json = JSON.parse(await ex.exportManipulationCheck({ format: 'json' }));
    assert.equal(json.length, 1);
    assert.equal(json[0].t2_manip_asymmetry, 4);
});

test('the batch export and the dashboard list the table with the other research tables', () => {
    const at = RAE.indexOf('async exportAllTables(options = {}) {');
    const body = RAE.slice(at, RAE.indexOf('\n    }\n', at));
    assert.match(body, /MARSVET_manipulation_check_\$\{exportDate\}\.\$\{format\}/);
    assert.match(body, /await this\.exportManipulationCheck\(\{ format, dateRange \}\)/);
    // The Research Export panel offers it, both formats, and ships the register beside it.
    assert.match(TD, /data-on-click="exportManipulationCheckDataset\('json'\)"/);
    assert.match(TD, /data-on-click="exportManipulationCheckDataset\('csv'\)"/);
    const fn = TD.slice(TD.indexOf('async function exportManipulationCheckDataset(format) {'));
    assert.match(fn.slice(0, 2500), /ex\.exportManipulationCheck\(\{ format \}\)/);
    assert.match(fn.slice(0, 2500), /MARSVET_downloadDiscontinuityRegister\(/);
    for (const key of ['td.research.manip.name', 'td.research.manip.desc']) {
        assert.equal(TD.split(`'${key}':`).length - 1, 2, `${key} needs an en and an el entry`);
    }
});
