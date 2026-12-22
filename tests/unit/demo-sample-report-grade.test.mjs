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
