/**
 * The short values of a teacher's own story are text on every page that shows them.
 *
 * Titles, briefings and hints were escaped. The week and the minutes on the student's scenario card, the id of an
 * observation and, in the hub's story wizard, the name of a station in the list "where does the character stand" were
 * not: a value with a tag in it became part of the page, and a station called "Room <B>" lost its letter in the list.
 *
 * Fails against the unmodified tree: 3 of 3.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { appSource, hubSource, loadFn, loadMethod, loadMV } from './source.mjs';

const MV = loadMV();
const APP = appSource();
const HUB = hubSource();
const TAG = '<img src=x>"';
const i18nT = (key, text) => text;

test('the week and the minutes of a story are text on the student’s scenario card', () => {
    const cards = [];
    const element = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, addEventListener() {}, appendChild(c) { cards.push(c); } });
    const list = element();
    const load = loadMethod(APP, 'loadScenarioList', {
        SCENARIOS_DATA: { hvac: { scenarios: [
            { id: 'own', week: `1${TAG}`, estimatedDuration: `30${TAG}`, name: 'Mine', description: 'A story', locations: [{}] },
            { id: 'ready', week: 1, name: 'Ready', description: 'A story', locations: [{}] },
        ] } },
        window: { i18nT }, localStorage: { getItem: () => null }, console,
        document: { getElementById: (id) => (id === 'scenario-list' ? list : null), createElement: element },
    });
    load.call({
        currentSpecialization: 'hvac', currentLanguage: 'en',
        escapeHTML: loadMethod(APP, 'escapeHTML', { MV }),
        getText: (v) => v, getCurrentWeek: () => 6, refreshClassWeek() {}, _isDemoMode: () => false,
        _isGuestSolo: () => false, _isVerificationTeam: () => false, _lessonScenarioId: () => null, _teamSizeRange: () => '3-4',
    });
    const [own, ready] = cards.filter((c) => c.className === 'scenario-card' || /^scenario-card /.test(c.className)).map((c) => c.innerHTML)
        .sort((a) => (a.includes('Mine') ? -1 : 1));
    assert.ok(!own.includes('<img'), 'nothing of the story becomes a tag');
    assert.ok(own.includes('30&lt;img'));
    assert.ok(ready.includes('Week 1<') && ready.includes('</span> 45 min'), 'a ready story reads as before');
});

test('the id of an observation stays inside its attribute', () => {
    const html = loadMethod(APP, 'buildHotspotPanelHTML', { window: { i18nT } }).call({
        currentLanguage: 'en', escapeHTML: loadMethod(APP, 'escapeHTML', { MV }), _escapeHtml: loadMethod(APP, '_escapeHtml', { MV }),
    }, { condition: 'PAPER_ASYM', markedTotal: 0, total: 1, complete: false,
        items: [{ id: `gauge">${TAG}`, label: 'Gauge', required: true }] });
    assert.ok(html.includes('data-hotspot-toggle="gauge&quot;'));
    assert.ok(!html.includes('<img'));
});

test('a station’s name is text in the wizard’s list for a character', () => {
    const cards = ['Room <B>', ''].map((value) => ({ querySelector: () => ({ value }) }));
    const options = loadFn(HUB, 'getLocationOptionsForCharacters', {
        document: { querySelectorAll: () => cards }, hubT: i18nT, mcV2Escape: (v) => MV.html.escape(v),
    })();
    assert.ok(options.includes('<option value="location_1">Room &lt;B&gt;</option>'));
    assert.ok(options.includes('<option value="location_2">Location 2</option>'), 'an unnamed station keeps its number');
});
