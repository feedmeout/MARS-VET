/**
 * The scenario editor's list names the training story by its own subject.
 *
 * The training story sits in every sector's list and is shown once, so it was
 * listed under the first sector (HVAC), while the fields of the same story
 * named it "Onboarding".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hubSource, fn } from './source.mjs';

const HUB = hubSource();

function list() {
    const training = { id: 'week0-ministry-01', week: 0, specialization: 'Onboarding', name: 'The Ministry' };
    const SCENARIOS_DATA = {
        'hvac-refrigeration': { name: 'HVAC', scenarios: [training, { id: 'hvac-01', week: 1, specialization: 'hvac-refrigeration', name: 'The Routine Check' }] },
        'tourism-hospitality': { name: 'Tourism', scenarios: [training, { id: 'tourism-01', week: 1, specialization: 'tourism-hospitality', name: 'The VIP Check-In' }] },
    };
    const options = [];
    const select = { value: '', innerHTML: '', appendChild: (o) => options.push(o) };
    const document = { getElementById: () => select, createElement: () => ({}) };
    new Function('SCENARIOS_DATA', 'document', 'window', 'hubT', 'scenarioLibraryLabel', 'hubScenarioName',
        [fn(HUB, 'hubSectorLabel'), fn(HUB, 'scenarioSubjectLabel'), fn(HUB, 'populateEditScenarioSelect'),
            'populateEditScenarioSelect();'].join('\n'))(
        SCENARIOS_DATA, document, {}, (key, fallback) => fallback, () => null, (s) => s.name);
    return options.map((o) => o.textContent);
}

test('the training story is listed once, under its own subject; the others keep their sector', () => {
    assert.deepEqual(list(), [
        'Onboarding - Training: The Ministry',
        'HVAC - Week 1: The Routine Check',
        'Tourism - Week 1: The VIP Check-In',
    ]);
});
