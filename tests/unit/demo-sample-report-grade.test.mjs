/**
 * The demo's sample report comes with its suggested grade.
 *
 * The Grading tab says that a suggested grade shows where the app checked the
 * answers, and takes it from the check a student's device sends with the report
 * (cases_info_integration_validation). The sample report of the HVAC class
 * (js/demo-mode.js seedSample) carries that record too, so a teacher who practises
 * on the demo sees the suggestion. Its numbers are written down in the sample; the
 * test runs the app's own check on the sample's text and compares.
 *
 * Two clocks clear old events from the demo's store, and the sample report is a day
 * old: the one that moves the tourism class (js/demo-walkthrough.js prune) dropped
 * the check within a minute of opening the demo, and the one that moves the HVAC
 * class (js/demo-mode.js installHvacClassSim) dropped the whole report as soon as a
 * lesson of that class started. Both must leave it in place.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { appSource, repoSource } from './source.mjs';

const DEMO = repoSource('ar-app/js/demo-mode.js');

/** The demo's store as seedSample leaves it for a new visitor. */
function sampleStore() {
    const consts = (DEMO.slice(DEMO.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');
    const at = DEMO.indexOf('    try {', DEMO.indexOf('    function seedSample() {'));
    let depth = 0, i = DEMO.indexOf('{', at);
    for (; i < DEMO.length; i++) { if (DEMO[i] === '{') depth++; else if (DEMO[i] === '}' && --depth === 0) break; }
    const block = DEMO.slice(at, DEMO.indexOf('}', DEMO.indexOf('catch', i)) + 1);
    const cells = {};
    const localStorage = { getItem: (k) => cells[k] ?? null, setItem: (k, v) => { cells[k] = String(v); }, removeItem: (k) => { delete cells[k]; } };
    new Function('localStorage', 'window', consts + '\n' + block)(localStorage, { MARSVET_DEMO_STORAGE: { isolated: true, prefix: 'demo-open:' } });
    return JSON.parse(cells.__fakefs);
}

/** What the app's own check sends for a report on the first station of week 1. */
function check(text) {
    const none = () => null, storage = { getItem: none, setItem() {}, removeItem() {} };
    const document = { readyState: 'loading', addEventListener() {}, getElementById: none, querySelector: none, querySelectorAll: () => [], body: {}, documentElement: {} };
    const window = { document, addEventListener() {}, dispatchEvent() {}, localStorage: storage, location: { search: '' }, navigator: { userAgent: 'node' }, app: { currentLanguage: 'en' } };
    window.window = window;
    const ctx = vm.createContext({
        window, document, localStorage: storage, sessionStorage: storage, navigator: window.navigator, location: window.location,
        console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams,
        CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    });
    [repoSource('ar-app/scenarios-data.js'), appSource(), repoSource('ar-app/js/answer-match.js'), repoSource('ar-app/js/cases-framework.js')]
        .forEach((source) => vm.runInContext(source, ctx));
    const cases = vm.runInContext('window.CASES', ctx), app = vm.runInContext('Object.create(MARSVETApp.prototype)', ctx);
    const station = vm.runInContext('SCENARIOS_DATA', ctx)['hvac-refrigeration'].scenarios.find((s) => s.id === 'hvac-refrigeration-01').locations[0];
    const { template, answers } = station.writingTask.scaffolding.high;
    const plain = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const form = new RegExp('^' + template.trim().split(/(_{3,}|\[ \])/)
        .map((part) => (/^_{3,}$/.test(part) ? '(.*?)' : part === '[ ]' ? '\\[[ X]\\]' : plain(part))).join('') + '$', 's');
    const filled = text.match(form);
    assert.ok(filled, 'the sample report is the station’s form, filled in');
    const fieldValues = filled.slice(1);
    const sent = [];
    cases.initializeScenario('hvac-refrigeration-01', { currentRole: 'recorder', teamName: 'Team Phoenix' });
    cases.setRequiredInfoElements(0, app.extractRequiredInfoElements(station));
    cases.logResearchEvent = (type, data) => sent.push(['cases_' + type, data]);
    cases.validateInfoIntegration(0, text, {
        mode: 'structured', answers, fieldValues, fieldLabels: fieldValues.map((_v, i) => `Blank ${i + 1}`), userText: fieldValues.join('\n'),
        totalFields: fieldValues.length, filledFields: fieldValues.length, totalChecks: 1, checkedChecks: 1,
    });
    return JSON.parse(JSON.stringify(sent));
}

test('the sample report carries the result the app’s own check gives for its text', () => {
    const { events } = sampleStore();
    const report = Object.values(events).find((e) => e.eventType === 'writing_submission' && e.teamId === 'T002');
    const checked = Object.values(events).find((e) => e.eventType === 'cases_info_integration_validation' && e.sessionId === report.sessionId);
    assert.ok(checked, 'the check is stored beside the report');
    assert.deepEqual([[checked.eventType, checked.data]], check(report.data.responseText));
    assert.equal(checked.participantId, report.participantId);
});

/** The sample report's own records in a store: the report, the agreement, the check. */
const reportRecords = (store) => Object.keys(store.events).filter((id) => id.startsWith('evt_open_hvac_')).sort();
const RECORDS = ['evt_open_hvac_t002_loc0', 'evt_open_hvac_t002_loc0_check', 'evt_open_hvac_t002_loc0_consensus', 'evt_open_hvac_t002_loc0_help'];

test('the clean-up of old events leaves the sample report and its check', () => {
    const ctx = vm.createContext({ console, Date, Math, JSON, Object, Array, String, Number, RegExp, Error });
    ctx.window = ctx;
    vm.runInContext(repoSource('ar-app/js/demo-walkthrough.js'), ctx);
    const store = sampleStore();
    assert.deepEqual(reportRecords(store), RECORDS);
    store.events.evt_old = { eventId: 'evt_old', eventType: 'hotspot_tap', timestamp: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString() };
    ctx.MarsvetWalkthrough.prune(store, Date.now());
    assert.equal(store.events.evt_old, undefined, 'an old event leaves');
    assert.deepEqual(reportRecords(store), RECORDS);
});

/** The HVAC class's teams join a lesson that starts now, in `store`. No story is loaded, as on a hub that has only opened. */
function startHvacLesson(store, now) {
    const at = DEMO.indexOf('    function installHvacClassSim() {');
    const sim = DEMO.slice(at, DEMO.indexOf('\n    }\n', at) + 6);
    const consts = (DEMO.slice(DEMO.lastIndexOf('\n(function ()')).match(/^ {4}var DEMO_[A-Z_]+ = '[^']*';/gm) || []).join('\n');
    const lesson = { sessionId: 'session_1', state: 'active', classId: 'C00', classCode: 'X', scenarioId: 'hvac-refrigeration-01', startTime: new Date(now).toISOString(), liveStartTimeMs: now };
    store.classSessions = { session_1: lesson };
    const cells = {};
    const localStorage = { getItem: (k) => cells[k] ?? null, setItem: (k, v) => { cells[k] = String(v); } };
    const window = { location: { pathname: '/hub.html' }, addEventListener() {}, MARSVET_DEMO_DB: { read: () => store, mutate: (fn) => fn(store) } };
    new Function('window', 'localStorage', 'document', 'setInterval', consts + '\n' + sim + '\ninstallHvacClassSim();')(window, localStorage, { addEventListener() {} }, () => 0);
}

test('a lesson of the HVAC class leaves the sample report where it is', () => {
    const store = sampleStore(), now = Date.now(), old = `evt_${now - 3 * 60 * 60 * 1000}_hv1`;
    store.events[old] = { eventId: old, eventType: 'location_visit', timestamp: new Date(now - 3 * 60 * 60 * 1000).toISOString() };
    startHvacLesson(store, now);
    assert.ok(Object.keys(store.events).some((id) => /_hv\d+$/.test(id) && id !== old), 'the class is at work');
    assert.equal(store.events[old], undefined, 'its own old event leaves');
    assert.deepEqual(reportRecords(store), RECORDS);
});

test('the teams of the HVAC class start at a station their story has, also while no story is loaded yet', () => {
    const store = sampleStore();
    startHvacLesson(store, Date.now());
    const at = Object.values(store.sessions).filter((s) => s.classCode === 'X').map((s) => [s.teamName, s.currentLocationIndex]);
    assert.deepEqual([...new Set(at.map(([team]) => team))].sort(), ['Team Demo', 'Team Odyssey', 'Team Phoenix']);
    // The story has two stations: the live page showed Team Odyssey at “Station 3/2”.
    assert.deepEqual(at.filter(([, i]) => !(i === 0 || i === 1)), []);
});
