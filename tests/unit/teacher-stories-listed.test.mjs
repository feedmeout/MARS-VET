/**
 * A teacher's own stories, wherever a story is named.
 *
 * The hub asked for them as the page was drawn, before the sign-in had been read, and had no owner to ask for. After
 * every load they were in no list until one was saved again: a subject with a story was told to write its first one, and
 * its class was offered an HVAC lesson. The live page looked for a story the teacher wrote, but named the stations of a
 * changed ready story as delivered, and the student's progress page showed the teacher's story by its id.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource, loadFn, loadMethod, loadUmd, repoSource } from './source.mjs';

const HUB = hubSource();
const later = () => new Promise((ok) => setImmediate(ok));

const catalogue = () => ({
    tourism: { scenarios: [{ id: 'week0' }, { id: 'tourism-01', name: { en: 'Four Out of Ten' } }] },
    hvac: { scenarios: [{ id: 'week0' }] },
});
const written = [
    { id: 'tourism-01', ownerUid: 't', specialization: 'tourism', name: { en: 'Our review' }, locations: [{ writingTask: {} }] },
    { id: 'custom-lab', ownerUid: 't', specialization: 'subj-lab', name: { en: 'The burner' }, locations: [{}, { writingTask: {} }] },
];
const store = (docs, asked = [], fromCache = false) => ({ collection: (name) => ({ where: (field, op, uid) => ({ get: async () => {
    asked.push([name, field, uid]);
    const rows = docs.map((d) => ({ data: () => structuredClone(d) }));
    return { empty: !rows.length, metadata: { fromCache }, forEach: (f) => rows.forEach(f) };
} }) }) });

test('the hub asks for the teacher’s stories once it knows who has signed in, however long that takes', async () => {
    const SCENARIOS_DATA = catalogue(), asked = [];
    let teacher = null, signedIn;
    const waits = [];
    const SubjectsRegistry = { get: (id) => (id === 'subj-lab' ? { id } : null), labelFor: () => 'Laboratory' };
    const overlay = loadFn(HUB, 'hubOverlayCustomScenarios', {
        SCENARIOS_DATA, db: store(written, asked), SubjectsRegistry, console,
        hubListStory: loadFn(HUB, 'hubListStory', {
            SCENARIOS_DATA, SubjectsRegistry, window: { SubjectsRegistry },
            MARSVET_DecisionText: loadUmd('ar-app/js/decision-text.js').MARSVET_DecisionText,
            hubReadyStories: new Map(SCENARIOS_DATA.tourism.scenarios.map(s => [s.id, s])),
        }),
        window: { SubjectsRegistry, MCStudentQuery: { whenTeacher: (ms) => { waits.push(ms); return new Promise((ok) => { signedIn = ok; }); } } },
        customScenarioOwnerUid: () => teacher,
    });
    const merged = overlay();
    await later();
    assert.deepEqual(asked, [], 'nothing is asked for a teacher the page does not know yet');
    teacher = 't';
    signedIn();
    assert.equal(await merged, true);
    assert.deepEqual(asked, [['customScenarios', 'ownerUid', 't']]);
    assert.equal(SCENARIOS_DATA.tourism.scenarios[1].name.en, 'Our review', 'their copy takes the ready story’s place');
    assert.deepEqual(SCENARIOS_DATA['subj-lab'].scenarios.map((s) => s.id), ['custom-lab'], 'a story of their own subject has one');

    // The wait it asks for has no end: a slow sign-in is still a sign-in.
    let clock = 0;
    const ticks = [];
    const query = { uid: null, _uid() { return this.uid; } };
    const when = loadMethod(HUB, 'whenTeacher', { setTimeout: (f) => ticks.push(f), Date: { now: () => clock } });
    let known = false;
    when.call(query, waits[0]).then(() => { known = true; });
    clock = 3600000;
    ticks.shift()();
    await later();
    assert.equal(known, false);
    query.uid = 't';
    ticks.shift()();
    await later();
    assert.equal(known, true);
});

test('a teacher without stories is told apart from a hub without a connection, which asks again', async () => {
    const read = (db) => loadFn(HUB, 'hubOverlayCustomScenarios', {
        SCENARIOS_DATA: catalogue(), db, console: { warn() {} }, window: { MCStudentQuery: { whenTeacher: async () => {} } }, customScenarioOwnerUid: () => 't',
    })();
    assert.equal(await read(store([])), false);
    assert.equal(await read(store([], [], true)), null, 'nothing in the browser’s own store');
    assert.equal(await read({ collection: () => { throw new Error('offline'); } }), null);

    const did = [], timers = [], answers = [null, null, true];
    const note = (what, value) => () => { did.push(what); return value?.(); };
    const start = loadFn(HUB, 'hubReadStories', {
        window: { SubjectsRegistry: true }, SubjectsRegistry: { load: note('subjects') }, document: { getElementById: () => ({ contentWindow: { renderFromCache: note('analytics') } }) }, mcActiveSubtab: 'grading',
        hubRefillStoryLists: note('lists'), hubOverlayCustomScenarios: note('stories', () => answers.shift()), mcLoadPendingSubmissions: note('reports'),
        setTimeout: (fn, ms, ...args) => timers.push([ms, () => fn(...args)]),
    });
    await start();
    assert.deepEqual(did.splice(0), ['subjects', 'lists', 'stories']);
    for (const lists of [[], ['lists', 'reports', 'analytics']]) {
        const [[ms, again]] = timers.splice(0);
        assert.equal(ms, 15000);
        await again();
        assert.deepEqual(did.splice(0), ['subjects', 'stories', ...lists]);
    }
    assert.deepEqual(timers, [], 'once they are read it stops');
});

test('the lists already on the page are filled again, and what nobody has opened is left alone', () => {
    const run = ({ stories = 1, session = false, subjects = false, typingIn = null } = {}) => {
        const did = [];
        const note = (name) => (...args) => { did.push([name, ...args]); };
        const lesson = { id: 'lesson' };
        const byId = { 'sb-scenario-select': { options: { length: stories } }, 'mc-session-scenario-select': session ? lesson : null };
        const scope = { document: { getElementById: (id) => byId[id] || null, activeElement: { closest: (part) => part === typingIn } },
            AppState: { getSelectedClassName: () => 'Class A' }, StationCards: { relabel: note('station cards') },
            renderSubjectsManager: Object.assign(note('subjects'), { _subscribed: subjects }) };
        scope.window = scope;
        for (const f of ['populateSpecializationDropdown', 'populateScenarioDropdown', 'populateCardsScenarioDropdown', 'populateEditScenarioSelect',
            'renderSceneBuilder', 'mcV2FillScenarioSelect', 'mcUpdateSessionUI']) scope[f] = note(f);
        loadFn(HUB, 'hubRefillStoryLists', scope)();
        return did.filter(([name]) => !name.startsWith('populate')).map(([name, , cls]) => (cls ? name + ' of ' + cls : name));
    };
    // The printed set follows its own list (populateCardsScenarioDropdown).
    const print = ['station cards'];
    assert.deepEqual(run(), print);
    assert.deepEqual(run({ stories: 14, session: true, subjects: true }),
        ['renderSceneBuilder', ...print, 'subjects', 'mcV2FillScenarioSelect of Class A', 'mcUpdateSessionUI']);
    assert.deepEqual(run({ stories: 14, typingIn: '#sb-editor' }), print, 'the keyboard stays with a point that is being written');
});

test('the student’s progress page names the teacher’s stories and counts their reports', async () => {
    const PROGRESS = repoSource('ar-app/js/pages/student-progress/progress.js');
    const page = async ({ link = '{"teacherUid":"t"}', firestore = () => store(written) } = {}) => {
        const SCENARIOS_DATA = catalogue();
        const scope = { SCENARIOS_DATA, window: {}, firebase: { firestore }, localStorage: { getItem: () => link }, console: { warn() {} } };
        await loadFn(PROGRESS, 'loadTeacherStories', scope)();
        const title = loadFn(PROGRESS, 'scenarioTitleForId', scope), reports = loadFn(PROGRESS, 'writingLocationCountFor', scope);
        return ['tourism-01', 'custom-lab'].map((id) => [title(id), reports(id)]);
    };
    assert.deepEqual(await page(), [['Our review', 1], ['The burner', 1]]);
    const ready = [['Four Out of Ten', null], ['custom-lab', null]];
    assert.deepEqual(await page({ link: null }), ready, 'no class joined: the ready stories alone');
    assert.deepEqual(await page({ firestore: () => { throw new Error('no app'); } }), ready, 'the page opened offline');
});
