/**
 * Follow the same session through the station and session exports.
 * A measured zero belongs in a numeric column. Missing data stays empty.
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd, loadMethod, repoSource } from './source.mjs';

const start = '2026-10-12T08:00:00.000Z';
const session = (over = {}) => ({
    sessionId: 'session_1', participantId: 'S001', teamId: 'T001', classId: 'C001',
    scenarioId: 'hvac-refrigeration-01', teacherUid: 'teacher', role: 'recorder',
    weekNumber: 1, startTime: start, condition: 'AR_ASYMMETRIC', ...over
});
const event = (eventType, data = {}, ms = 0, sessionId = 'session_1') => ({
    eventType, sessionId, timestamp: new Date(Date.parse(start) + ms).toISOString(),
    data: { locationIndex: 0, ...data }
});

function exportsFor(sessions = [], events = []) {
    const win = loadUmd([
        'ar-app/js/shared/mv-core.js', 'ar-app/js/research-config.js', 'ar-app/js/pseudonymised-ids.js',
        'ar-app/js/contribution-types.js', 'ar-app/analytics/erasure-filter.js',
        'ar-app/analytics/study-windows.js', 'ar-app/analytics/report-credit.js',
        'ar-app/analytics/data-export.js', 'ar-app/analytics/research-analytics-export.js'
    ], { localStorage: { getItem: () => null }, console: { log() {}, warn() {}, error() {} } });
    const ex = win.ResearchAnalyticsExport;
    ex.getSessions = async () => sessions;
    ex.getEvents = async () => events;
    ex.getPaperMicroSurveys = async () => [];
    ex.getPretestSurveys = async () => [];
    ex.getPosttestSurveys = async () => [];
    ex.getDelayedSurveys = async () => [];
    return { ex, de: win.DataExport, win };
}

test('the first input in 300 ms exports as zero whole seconds, distinct from no input', async () => {
    const events = [event('location_visit')];
    const track = loadMethod(repoSource('ar-app/analytics/la-module.js'), 'trackTimeToFirstInput');
    track.call({ isActive: true, logEvent: (type, data) => events.push(event(type, data, 300)) }, 0, 300, 'report');
    assert.equal(events[1].data.timeToFirstInputSec, 0);
    const { ex } = exportsFor([session()], events);
    const first = async () => JSON.parse(await ex.exportStations({ format: 'json' }))[0].time_to_first_input_sec;
    assert.equal(await first(), 0);
    const [header, values] = (await ex.exportStations()).split('\n');
    assert.equal(values.split(',')[header.split(',').indexOf('time_to_first_input_sec')], '0');
    delete events[1].data.timeToFirstInputSec;
    assert.equal(await first(), 0.3);
    events.pop();
    assert.equal(await first(), null);
    const paper = session({ condition: 'PAPER_ASYMMETRIC' });
    assert.equal(ex.buildStationRecord(paper, 1, [event('time_to_first_input', { timeToFirstInputSec: 0 })])
        .time_to_first_input_sec, null);
});
