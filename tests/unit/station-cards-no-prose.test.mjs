/**
 * The station cards print no scenario prose.
 *
 * js/station-cards.js builds the printed cards the camera AR mode tracks: target art, the station number and the scenario's
 * name (and a QR code on the camera demo's). The texts students read before the scene reach the printed kit through the case-mat generator only, so the
 * cards must not read any of those texts, or a card printed before a rewrite of them would carry the old ones. The test runs the
 * module's own functions (scenarioList, scenarioName, buildSheets, and mount with the camera switch on) over a catalogue whose
 * scenarios record every property read, and checks that only a scenario's id and name were read. A second case reads the source for
 * the names of the prose fields, so a reader the first case does not drive is caught too.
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
const SRC = readSource(resolve(here, '..', '..', 'ar-app', 'js', 'station-cards.js'), 'utf8');

/** A scenario object that records the path of every property read. */
function recording(target, reads, path = '') {
    return new Proxy(target, {
        get(t, key, recv) {
            if (typeof key === 'symbol' || key === 'toJSON') return Reflect.get(t, key, recv);
            const p = path ? path + '.' + key : key;
            reads.add(p);
            const v = Reflect.get(t, key, recv);
            return v && typeof v === 'object' ? recording(v, reads, p) : v;
        },
    });
}

/** Just enough DOM for the module to build its preview and controls. */
function fakeDocument() {
    const el = (tag) => {
        const node = {
            tagName: String(tag).toUpperCase(), children: [], dataset: {}, style: {}, attributes: {},
            className: '', textContent: '', value: '', id: '',
            appendChild(c) { this.children.push(c); if (c && !c.parentNode) c.parentNode = this; return c; },
            setAttribute(k, v) { this.attributes[k] = String(v); },
            addEventListener() {},
            get firstChild() { return this.children[0] || null; },
        };
        return node;
    };
    const byId = {};
    const doc = {
        readyState: 'complete',
        head: el('head'),
        createElement: el,
        createDocumentFragment: () => el('#fragment'),
        getElementById: (id) => byId[id] || null,
        addEventListener() {},
    };
    byId['qr-section'] = el('section');
    return doc;
}

function load() {
    const window = {
        CameraARConfig: { enabled: () => true, copy: (lang, key) => key },
        location: { href: 'http://127.0.0.1/hub.html' },
        setTimeout,
    };
    const fetch = async () => ({ ok: true, json: async () => ({ targets: { one: { scenarioId: PROSE.id } } }) });
    const ctx = vm.createContext({ window, URL, Promise, fetch, console: { log() {}, warn() {}, error() {} } });
    vm.runInContext(SRC, ctx, { filename: 'station-cards.js' });
    return window;
}

const PROSE = {
    id: 'hvac-refrigeration-05', name: { en: 'The Ripple', el: 'Ο Κυματισμός' },
    description: { en: 'Picker card text', el: '…' }, week: 5,
    locations: [{
        id: 'walk-in-cooler', name: { en: 'Walk-in Cooler', el: '…' }, description: { en: '…', el: '…' },
        keyInformation: [{ en: '…', el: '…' }],
        content: {
            scenario: { en: 'Station line', el: '…' }, introduction: { en: '…', el: '…' },
            roleExclusiveInfo: { navigator: { en: 'NAVIGATOR ONLY: …', el: '…' } },
            roleInstructions: { navigator: { en: '…', el: '…' } },
            narrativePerspectives: { navigator: { timeframe: { en: '7:30 PM', el: '…' }, witness: { en: '…', el: '…' }, scene: { en: '…', el: '…' }, keyDetail: { en: '…', el: '…' } } },
        },
        roleSpecificInstructions: { navigator: { en: '…', el: '…' } },
    }],
};

test('the cards read a scenario\'s id and name, and nothing else', async () => {
    const window = load();
    const reads = new Set();
    const scenario = recording(JSON.parse(JSON.stringify(PROSE)), reads);
    window.SCENARIOS_DATA = { 'hvac-refrigeration': { scenarios: [scenario] }, tourism: { scenarios: [scenario] } };
    const SC = window.StationCards;
    assert.ok(SC && typeof SC.buildSheets === 'function', 'the module registers window.StationCards');

    const list = SC.scenarioList();
    assert.equal(list.length, 1, 'one entry per scenario id');
    assert.equal(SC.scenarioName(list[0]), 'The Ripple');
    const doc = fakeDocument();
    const built = SC.buildSheets(doc, list[0], [{ locationIndex: 0, art: 'images/scenes/x_target.svg' }]);
    assert.equal(built.fragment.children.length, 1, 'one sheet per station');
    // The camera demo's sheets, with a QR code.
    const demo = SC.buildSheets(doc, list[0], [{ locationIndex: 0, art: 'images/scenes/x_target.svg' }], () => 'https://example.test/camera-demo.html?station=x');
    assert.equal(demo.fragment.children.length, 1);
    SC.mount(doc);
    await SC.loadManifest();

    const allowed = new Set(['id', 'name', 'name.en', 'name.el']);
    const other = [...reads].filter((p) => !allowed.has(p));
    assert.deepEqual(other, [], `station-cards.js read scenario fields beyond its id and name: ${other.join(', ')}`);
    assert.ok(reads.has('id') && reads.has('name'), 'the recording saw the reads it should');
});

test('the source names none of the pre-scene prose fields', () => {
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    const fields = ['content', 'scenario\\.scenario', 'introduction', 'description', 'keyInformation', 'roleExclusiveInfo',
        'roleInstructions', 'roleSpecificInstructions', 'narrativePerspectives', 'keyDetail', 'witness', 'timeframe', 'locations'];
    const hits = fields.filter((f) => new RegExp('[.\\[\'"]' + f + '\\b').test(code));
    assert.deepEqual(hits, [], 'js/station-cards.js reads a prose field');
});
