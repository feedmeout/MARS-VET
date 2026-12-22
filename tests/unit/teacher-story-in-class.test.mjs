/**
 * A teacher's own story works in class from the first station to the last.
 *
 * It differs from the built-in stories in four ways the student pages did not allow for: it reaches the device after the
 * page has started, it has no authored perspectives (only what each role is told), it has no answer key, and its report is
 * at the last station alone. So the way back from the AR view read "Scenario not found", the team's panel stood at "0 of 4
 * told", a full report read "0%: few answers match", and the stations before the last offered a Writing Task that was not
 * there. tests/e2e/teacher-story-in-class.spec.mjs plays one through in the page.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { appSource, hubSource, fn, loadMethod, loadUmd, MV_CORE, repoSource } from './source.mjs';

const APP = appSource();
const plain = (v) => JSON.parse(JSON.stringify(v));

// ── The way back ────────────────────────────────────────────────────────────

function device({ lands = null, again = null, pointer = null, delays = [] } = {}) {
    const SCENARIOS_DATA = { tourism: { scenarios: [{ id: 'tourism-01' }] }, 'subj-lab': { scenarios: [] } };
    const log = [];
    const put = (id) => {
        if (id === 'tourism-01') SCENARIOS_DATA.tourism.scenarios[0] = { id, ownerUid: 't' };
        else if (id) SCENARIOS_DATA['subj-lab'].scenarios.push({ id, ownerUid: 't' });
    };
    const self = {
        _teacherStories: new Promise((ok) => setTimeout(() => { log.push('stories'); put(lands); ok(); }, 5)),
        loadCustomScenarios: async () => { log.push('again'); put(again); },
        _readActiveScenario: () => pointer,
    };
    const when = loadMethod(APP, '_whenScenarioHere', { SCENARIOS_DATA, setTimeout: (fn, ms) => { delays.push({ fn, ms }); } }).bind(self);
    return { when, log, self, words: () => (SCENARIOS_DATA.tourism.scenarios[0].ownerUid ? 'edited' : 'original') };
}

test('a built-in scenario is entered at once, and nothing is loaded for it', () => {
    const { when, log } = device();
    when('tourism-01', () => log.push('in'));
    assert.deepEqual(log, ['in']);
});

test('a teacher’s story is entered when the stories the page started loading have landed', async () => {
    const { when, log } = device({ lands: 'custom-x' });
    await new Promise((ok) => when('custom-x', () => { log.push('in'); ok(); }));
    assert.deepEqual(log, ['stories', 'in'], 'with no second read');
});

test('it looks once more when the first load ran before the class link, and goes on whatever comes', async () => {
    const late = device({ again: 'custom-x' });
    await new Promise((ok) => late.when('custom-x', () => { late.log.push('in'); ok(); }));
    assert.deepEqual(late.log, ['stories', 'again', 'in']);

    const gone = device();
    gone.self._teacherStories = Promise.reject(new Error('offline'));
    gone.self.loadCustomScenarios = async () => { throw new Error('offline'); };
    await new Promise((ok) => gone.when('custom-x', () => { gone.log.push('in'); ok(); }));
    assert.deepEqual(gone.log, ['in'], 'a story that is really gone still gets its message');
});

test('a ready-made story the teacher edited is waited for, so the student comes back to the teacher’s words', async () => {
    const pointer = { scenarioId: 'tourism-01', teacherCopy: true };
    const back = device({ lands: 'tourism-01', pointer });
    await new Promise((ok) => back.when('tourism-01', () => { back.log.push(back.words()); ok(); }));
    assert.deepEqual(back.log, ['stories', 'edited']);

    // A pointer of another story says nothing about the one asked for.
    const other = device({ lands: 'tourism-01', pointer: { scenarioId: 'hvac-01', teacherCopy: true } });
    other.when('tourism-01', () => other.log.push(other.words()));
    assert.deepEqual(other.log, ['original']);
});

test('with the original to fall back on, a slow network holds the student up for five seconds at most', async () => {
    const delays = [];
    const slow = device({ pointer: { scenarioId: 'tourism-01', teacherCopy: true }, delays });
    slow.self._teacherStories = new Promise(() => {});
    const went = new Promise((ok) => slow.when('tourism-01', () => { slow.log.push(slow.words()); ok(); }));
    assert.deepEqual(delays.map((d) => d.ms), [5000]);
    delays[0].fn();
    await went;
    assert.deepEqual(slow.log, ['original']);

    // A story that is not on the device has nothing to fall back on, so no clock runs.
    const none = [];
    const mine = device({ lands: 'custom-x', pointer: { scenarioId: 'custom-x', teacherCopy: true }, delays: none });
    await new Promise((ok) => mine.when('custom-x', ok));
    assert.deepEqual(none, []);
});

test('the pointer says when the device shows a teacher’s copy, and is unchanged for a story as shipped', () => {
    const write = (currentScenario) => {
        let kept = null;
        loadMethod(APP, '_persistActiveScenario', { localStorage: { setItem: (k, v) => { kept = JSON.parse(v); } } })
            .call({ currentScenario, currentLocationIndex: 1, currentRole: 'critic' });
        return kept;
    };
    assert.equal(write({ id: 'tourism-01', ownerUid: 't' }).teacherCopy, true);
    assert.deepEqual(Object.keys(write({ id: 'tourism-01' })), ['scenarioId', 'locationIndex', 'role', 'ts']);
});

test('the closing line leaves out the stations of a teacher’s story that had no report', () => {
    const line = (id) => {
        const el = { textContent: '' };
        loadMethod(APP, '_renderClosingLine', { document: { getElementById: () => el }, window: { i18nT: (k, f) => f } }).call({
            currentScenario: { id, name: { en: 'The burner' }, locations: [{}, { writingTask: { type: 'incident_report' } }] },
            _safeTeamDrafts: () => [null, { submitted: true, integrationScore: 0.9 }], _reportInputMode: () => 'structured', getText: (t) => t.en,
        });
        return el.textContent;
    };
    assert.equal(line('custom-x'), 'You completed "The burner". Report scores: Station 2: 90%.');
    assert.match(line('tourism-01'), /Station 1: – · Station 2: 90%/, 'a built-in story lists every station, as before');
});

test('every way back goes through it', () => {
    for (const name of ['maybeResumeARScene', '_resumeSavedScenario']) {
        const body = loadMethod(APP, name, {}).toString();
        assert.match(body, /this\._whenScenarioHere\(/, name);
    }
});

// ── The team's pieces ───────────────────────────────────────────────────────

function rashomon() {
    const ctx = loadUmd([MV_CORE, 'ar-app/js/rashomon-narrative.js'], {
        document: { dispatchEvent() {}, addEventListener() {} },
        CustomEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
        console: { log() {}, warn() {}, error() {} },
    });
    return ctx.RashomonNarrative;
}

test('a role of a teacher’s story counts as told, though the story has no authored perspectives', () => {
    const rn = rashomon();
    rn.init({ id: 'custom-x', locations: [{ id: 'loc_1', content: { roleExclusiveInfo: { recorder: { en: 'The last entry is from 08:40.' } } } }] }, 'recorder', 0, { teamSize: 4 });
    assert.deepEqual(plain(rn.assemblePerspectives('en').timeline), []);
    rn.applyRemoteShare('recorder', 'described_it', 1);
    rn.applyRemoteShare('navigator', 'described_it', 2);
    const told = plain(rn.assemblePerspectives('en').timeline);
    assert.deepEqual(told.map((t) => t.role).sort(), ['navigator', 'recorder']);
    assert.equal(told[0].keyDetail, '', 'nothing is invented for it');
});

// ── The report ──────────────────────────────────────────────────────────────

function cases() {
    const events = [];
    const ctx = loadUmd(['ar-app/js/answer-match.js', 'ar-app/js/cases-framework.js'], {
        document: { addEventListener() {}, dispatchEvent() {} }, CustomEvent: class {},
        localStorage: { getItem: () => null, setItem() {} }, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout,
    });
    const C = ctx.CASES;
    C.logResearchEvent = (type, data) => events.push({ type, data });
    C.emitEvent = () => {};
    C.initializeScenario('custom-x', {});
    C.setRequiredInfoElements(0, { recorder: [{ id: 'key_information', terms: ['08:40'] }] });
    return { C, events };
}
const form = (values, extra) => ({ mode: 'structured', totalFields: values.length, filledFields: values.filter(Boolean).length, totalChecks: 0, checkedChecks: 0, fieldValues: values, fieldLabels: values.map(() => ''), userText: values.filter(Boolean).join('\n'), ...extra });

test('a report without an answer key is not checked, however short, and is kept out of the averages', () => {
    for (const values of [['Chemistry bench', '08:45', 'the burner was lit'], ['bench', '08:45']]) {
        const { C, events } = cases();
        const r = C.validateInfoIntegration(0, values.join(' '), form(values, { noAnswerKey: true }));
        assert.equal(r.unvalidated, true, values.join(', '));
        assert.equal(events.filter((e) => e.type === 'info_integration_validation').at(-1).data.unvalidated, true);
    }
});

test('an empty form still earns its zero, and a built-in story is checked as before', () => {
    const { C } = cases();
    const empty = C.validateInfoIntegration(0, '___', form(['', ''], { noAnswerKey: true }));
    assert.equal(empty.score, 0);
    assert.notEqual(empty.unvalidated, true);
    const words = 'we met the team at the bench and wrote down what we saw there today'.split(' ');
    const checked = C.validateInfoIntegration(0, words.join(' '), form([words.join(' ')]));
    assert.notEqual(checked.unvalidated, true, 'without the flag the role information is still matched');
});

test('only a teacher’s own story without answers is marked as having no key', () => {
    const stats = (scenario) => {
        const input = { value: 'x', getAttribute: () => '' };
        const tpl = { querySelectorAll: (sel) => (sel.includes('template-field') ? [input] : []) };
        const box = { style: {}, querySelector: () => tpl };
        const self = { currentScenario: scenario, currentLocationIndex: 0 };
        self._isTeacherStory = loadMethod(APP, '_isTeacherStory', {}).bind(self);
        return loadMethod(APP, '_getWritingResponseStats', { document: { getElementById: (id) => (id === 'structured-response' ? box : null) } }).call(self);
    };
    const story = (id, answers) => ({ id, locations: [{ writingTask: { scaffolding: { high: { template: '___', answers } } } }] });
    assert.equal(stats(story('custom-x')).noAnswerKey, true);
    assert.equal(stats(story('custom-x', ['x'])).noAnswerKey, undefined, 'a key, if it has one, is used');
    assert.equal(stats(story('tourism-01')).noAnswerKey, undefined);
});

test('a station without a report offers no Writing Task, and one with a report does', () => {
    const els = Object.fromEntries(['prev-location-btn', 'next-location-btn', 'writing-task-btn'].map((id) => [id, { style: {} }]));
    const nav = (index) => loadMethod(APP, '_refreshLocationNav', { document: { getElementById: (id) => els[id] || null }, window: { i18nT: (k, f) => f } }).call({
        currentScenario: { id: 'custom-x', locations: [{}, { writingTask: { type: 'incident_report' } }] }, currentLocationIndex: index,
        responses: {}, _resolveLocationResponse: () => null, _renderFinishScenarioCta() {},
    });
    nav(0);
    assert.equal(els['writing-task-btn'].style.display, 'none');
    assert.equal(els['next-location-btn'].disabled, false, 'the way on is open');
    nav(1);
    assert.equal(els['writing-task-btn'].style.display, '');
});

// ── The teacher's preview ───────────────────────────────────────────────────

test('the story preview shows everything the teacher wrote, and names the document in words', () => {
    const made = [];
    const ctx = vm.createContext({
        MV: { html: { escape: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;'), focusCard: () => () => {} } },
        hubT: (k, f) => f, scenarioSubjectLabel: () => 'Laboratory Assistant',
        collectStoryData: () => ({
            meta: { title: 'The unattended burner', specialization: 'subj-lab', week: 1 },
            characters: [{ id: 'eleni', name: 'Eleni Markou', role: 'Supervisor', description: '' }],
            scenes: [{ location: 'Chemistry bench', characterId: 'eleni', description: 'Arrive', narrative: 'It is lit' }],
            collaboration: { roleInfo: { navigator: { exclusiveInfo: 'The tap is <here>' }, critic: { exclusiveInfo: '' } }, decisionPoints: [] },
            writingTask: { type: 'incident_report', instructions: 'Write it', scaffolding: { high: { template: 'Place: ___', hints: 'Use the past tense' }, low: { template: 'Write a full report', hints: '' } } },
            media: [{ scene: 1, type: 'image', url: 'a.png', caption: 'The bench' }], vocabulary: [],
        }),
        document: {
            getElementById: (id) => ({
                'story-wizard': { insertBefore: (el) => made.push(el), firstChild: null },
                'writing-type': { options: [{ value: 'service_report', textContent: 'Service Report' }, { value: 'incident_report', textContent: 'Incident Report' }] },
            })[id] || null,
            createElement: () => ({ style: {}, setAttribute() {}, remove() {}, querySelector: () => ({ addEventListener() {} }) }),
            addEventListener() {}, removeEventListener() {},
        },
    });
    vm.runInContext(fn(hubSource(), 'hubRoleNames') + fn(hubSource(), 'previewFullStory') + '\npreviewFullStory();', ctx);
    const html = made[0].innerHTML;
    for (const part of ['Chemistry bench', '· Eleni Markou', 'The tap is &lt;here>', 'Incident Report', 'Place: ___', 'Use the past tense', 'Write a full report', 'The bench']) {
        assert.ok(html.includes(part), 'shows ' + part);
    }
    assert.ok(!html.includes('incident_report'), 'never the code it is stored as');
    assert.ok(!/Critic/.test(html), 'a role with nothing of its own is left out');
});

test('the labels of the Scenario editor say where the student meets each thing', () => {
    const table = repoSource('ar-app/js/hub-i18n.js');
    assert.match(table, /'hub\.ce\.f\.introArrival':\s*\{ en: 'Introduction \(students open it in the AR view\)'/);
    assert.match(table, /'hub\.ce\.i\.writingTask':\s*\{ en: '[^']*Students write it at the last station\.'/);
});
