/**
 * A teacher's own subject leads from screen to screen: subject, story, scene, class.
 *
 * The four are made on four screens of the hub. Each screen offers the next one as a single button, worked out from
 * what the teacher already has (subjectNextStep). The Scene Builder lists the teacher's own stories first and says why
 * a subject without a story is not in its list; the story steps show examples from no one trade unless the subject is
 * HVAC; the objects that have a 3D model are marked. tests/e2e/new-subject-path.spec.mjs walks the path in the page.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { REPO, hubSource, fn, loadFn, loadUmd, MV_CORE, readSource, repoSource } from './source.mjs';

const HUB = hubSource();
const PAGE = readSource(resolve(REPO, 'ar-app/hub.html'), 'utf8');
const json = (rel) => JSON.parse(readSource(resolve(REPO, rel), 'utf8'));
const MAP = loadUmd([MV_CORE, 'ar-app/js/hub-i18n.js'], {
    document: {
        readyState: 'loading', documentElement: {}, addEventListener() {},
        querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
    },
    localStorage: { getItem: () => null, setItem() {} },
}).HubI18n.map;
const en = (key, fallback) => (MAP[key] ? MAP[key].en : fallback);

const LAB = 'subj-lab';
const TRAINING = { id: 'week0-ministry-01', specialization: 'hvac-refrigeration', locations: [{ id: 'loc_1' }] };
const story = (id, ...scenes) => ({
    id, specialization: LAB, name: { en: 'The ' + id + ' $& story' },
    locations: scenes.map((customSceneId, i) => ({ id: `loc_${i + 1}`, name: { en: `Place ${i + 1}` }, ...(customSceneId ? { customSceneId } : {}) })),
});

/** The path's functions over the given stories and classes. */
function path({ stories = [], classes = [] } = {}) {
    const ctx = vm.createContext({
        SCENARIOS_DATA: { [LAB]: { scenarios: [TRAINING, ...stories] } },
        getClasses: () => classes,
        mcClassSubjectId: (c) => (c.track === 'hvac' ? 'hvac-refrigeration' : c.track),
        customScenarioOwnerUid: () => 'me',
        subjT: en,
        hubText: (t) => t.en,
    });
    vm.runInContext(['subjectStories', 'subjectOnPath', 'storyHasScene', 'subjectNextStep', 'subjectNextWords'].map((n) => fn(HUB, n)).join('\n'), ctx);
    return ctx;
}

test('the next step follows from what the teacher has: a story, its scene, a class, then nothing', () => {
    const step = (world) => path(world).subjectNextStep(LAB).step;
    assert.equal(step({}), 'story', 'the training scenario every subject shares is not a story of the subject');
    assert.equal(step({ stories: [story('burner', null)] }), 'scene');
    assert.equal(step({ stories: [story('burner', 'cs__1')] }), 'class');
    assert.equal(step({ stories: [story('burner', 'cs__1')], classes: [{ name: 'A', track: 'hvac' }] }), 'class', 'a class of another subject');
    assert.equal(step({ stories: [story('burner', 'cs__1')], classes: [{ name: 'B', track: LAB }] }), 'done');
    assert.equal(step({ stories: [story('burner', 'cs__1'), story('spill', null)], classes: [{ name: 'B', track: LAB }] }), 'done',
        'a second story without a scene does not take a ready subject back');
});

test('only the teacher’s own subjects, or ones they have a story in, carry a next step', () => {
    const on = (s, world) => path(world).subjectOnPath({ id: LAB, ...s });
    assert.equal(on({ createdBy: 'me' }), true);
    assert.equal(on({ createdBy: 'someone-else' }), false, 'every teacher sees every subject');
    assert.equal(on({ createdBy: 'someone-else' }, { stories: [story('burner', null)] }), true, 'with a story of their own in it');
    assert.equal(on({ createdBy: 'me', active: false }), false, 'a hidden subject is not offered to a story');
    assert.equal(on({ builtin: true }), false);
    assert.equal(on({}), false, 'a subject without an owner');
});

test('the line says which step it is, and a title is shown as typed', () => {
    const words = (world) => path(world).subjectNextWords(LAB);
    assert.deepEqual({ ...words({}) }, { text: 'Step 2 of 4. Students need a story in it first.', button: 'Write its first story' });
    assert.equal(words({ stories: [story('burner', null)] }).text, 'Step 3 of 4. The story “The burner $& story” has no scene yet.');
    assert.match(words({ stories: [story('burner', 'cs__1')] }).text, /^Step 4 of 4\. /);
    const done = words({ stories: [story('burner', 'cs__1')], classes: [{ track: LAB }] });
    assert.match(done.text, /^Ready\. /);
    assert.equal(done.button, '', 'nothing left to press');
});

test('a published story offers its scene, and Later leaves the teacher where they are', async () => {
    const opened = [], asked = [];
    const offer = (answer) => loadFn(HUB, 'offerStoryScene', {
        mvConfirm: async (message, opts) => { asked.push([message, opts]); return answer; },
        hubT: en,
        openSceneBuilderFor: (id) => opened.push(id),
    })('custom-burner');
    await offer(false);
    assert.deepEqual(opened, []);
    await offer(true);
    assert.deepEqual(opened, ['custom-burner']);
    assert.equal(asked[0][1].okText, 'Build its scene');
    assert.equal(asked[0][1].cancelText, 'Later');
});

/** The Scene Builder's scenario list, built from the given buckets. */
function sceneList(data) {
    const node = (tag) => ({ tag, children: [], appendChild(o) { this.children.push(o); }, querySelector: () => null });
    const select = node('select');
    loadFn(HUB, 'renderSceneBuilder', {
        document: { getElementById: (id) => (id === 'sb-scenario-select' ? select : null), createElement: node },
        SCENARIOS_DATA: data, CSS: { escape: String }, mcV2Escape: String, sbT: en, hubT: en,
        scenarioSubjectLabel: (s) => s.subject, scenarioLibraryLabel: () => '',
        hubText: (t) => t.en, hubScenarioName: (s) => s.name.en,
        sbSelectScenario() {}, sbRenderNoStory() {},
    })();
    return select.children.map((g) => [g.tag, g.label, g.children.map((o) => o.value)]);
}

test('the Scene Builder lists the teacher’s own stories first, then the built-in ones by subject', () => {
    const s = (id, subject) => ({ id, subject, week: 1, name: { en: id } });
    const week0 = s('week0-ministry-01', 'Onboarding');
    assert.deepEqual(sceneList({
        'hvac-refrigeration': { scenarios: [week0, s('hvac-01', 'HVAC'), s('custom-own-hvac', 'HVAC')] },
        tourism: { scenarios: [week0, s('tourism-01', 'Tourism')] },
        [LAB]: { scenarios: [s('custom-burner', 'Lab')] },
    }), [
        ['optgroup', 'Your stories', ['custom-own-hvac', 'custom-burner']],
        ['optgroup', 'Onboarding', ['week0-ministry-01']],
        ['optgroup', 'HVAC', ['hvac-01']],
        ['optgroup', 'Tourism', ['tourism-01']],
    ]);
    assert.deepEqual(sceneList({ tourism: { scenarios: [s('tourism-01', 'Tourism')] } }), [['optgroup', 'Tourism', ['tourism-01']]],
        'no empty group for a teacher without stories');
});

test('after a scene: the story’s next station, then the class, and nothing for a built-in story', () => {
    const run = (scenario, step, at = 'loc_1') => {
        const shown = [];
        loadFn(HUB, 'sbRenderNext', {
            sbState: { scenarioId: scenario.id, locationId: at }, sbFindScenario: () => scenario,
            SubjectsRegistry: { get: (id) => ({ id, builtin: id !== LAB }) }, window: { SubjectsRegistry: true },
            subjectNextStep: () => ({ step }), sbT: en, hubText: (t) => t.en,
            hubNextStep: (host, text, button) => shown.push([host, text, button]), openSceneBuilderFor() {}, openClassFor() {},
        })();
        return shown.at(-1);
    };
    assert.deepEqual(run({ ...story('x', 'cs__1', null), id: 'custom-x' }, 'class'), ['sb-next', 'The station “Place 2” has no scene yet.', 'Build its scene']);
    assert.deepEqual(run({ ...story('x', 'cs__1', 'cs__2'), id: 'custom-x' }, 'class'), ['sb-next', 'No class teaches the subject yet.', 'Create a class for it']);
    assert.equal(run({ ...story('x', 'cs__1'), id: 'custom-x' }, 'done')[1], '');
    assert.equal(run({ ...story('x', null, null), id: 'hvac-01' }, 'class')[1], '', 'a built-in story');
});

test('the New class form opens on the subject it was asked for', () => {
    const radios = ['hvac', 'tourism', LAB].map((value) => ({ value, checked: value === 'hvac' }));
    const calls = [];
    const scope = { gotoTab: (t) => calls.push(t), mcV2OpenCreateClassModal: () => calls.push('form'), document: { getElementsByName: () => radios } };
    loadFn(HUB, 'openClassFor', scope)(LAB);
    assert.deepEqual(calls, ['my-classes', 'form']);
    assert.equal(radios[2].checked, true);
    radios[2].checked = false;
    loadFn(HUB, 'openClassFor', scope)('subj-gone');
    assert.equal(radios[0].checked, true, 'an unknown subject leaves the form’s own choice');
});

const EXAMPLES = vm.runInNewContext('(' + HUB.match(/const STORY_EXAMPLES = (\{[\s\S]*?\});/)[1] + ')');

test('the examples follow the subject: HVAC keeps its own, any other gets general ones, and back', () => {
    const field = (key) => ({ key, dataset: {}, placeholder: '', getAttribute() { return this.key; }, setAttribute(_, v) { this.key = v; } });
    const fields = [field('hub.ce.ph.scenarioTitle'), field('hub.ce.row.ph.charDesc'), field('hub.ce.ph.charName')];
    const select = { value: LAB };
    const apply = loadFn(HUB, 'applyStoryExamples', {
        document: { getElementById: () => select, querySelectorAll: () => fields }, STORY_EXAMPLES: EXAMPLES, hubT: en,
    });
    apply();
    assert.deepEqual(fields.map((f) => f.key), ['hub.ce.ph.any.scenarioTitle', 'hub.ce.ph.any.charDesc', 'hub.ce.ph.charName']);
    assert.equal(fields[0].placeholder, MAP['hub.ce.ph.any.scenarioTitle'].en);
    select.value = 'hvac-refrigeration';
    apply();
    assert.deepEqual(fields.map((f) => f.key), ['hub.ce.ph.scenarioTitle', 'hub.ce.row.ph.charDesc', 'hub.ce.ph.charName']);
});

test('the general examples name no trade and keep the shape of the HVAC ones', () => {
    for (const [own, any] of Object.entries(EXAMPLES)) {
        assert.ok(MAP[own] && MAP[any], own + ' and ' + any + ' are in the table');
        for (const lang of ['en', 'el']) {
            assert.doesNotMatch(MAP[any][lang], /HVAC|cooler|condens|refrigerat|temperature|suction|ψυκτικ|ψύξη|θερμοκρασ|συμπυκνωτ/i, `${any} (${lang})`);
        }
    }
    for (const lang of ['en', 'el']) {
        assert.ok(MAP['hub.ce.ph.any.scaffHigh'][lang].match(/___/g).length >= 8, 'full writing help is a text with blanks');
        assert.ok(!MAP['hub.ce.ph.any.scaffLow'][lang].includes('___'), 'light writing help has no template');
    }
});

test('every object marked 3D is in the pool', () => {
    const pool = json('ar-app/assets/object-pool/marsvet-stem/pack.json');
    const ids = new Set(pool.objects.map((o) => pool.id + '/' + o.id));
    const marked = Object.keys(json('ar-app/assets/models/stock/models.json').objects);
    assert.ok(marked.length > 0);
    assert.deepEqual(marked.filter((k) => !ids.has(k)), []);
    assert.match(HUB, /const SB_MODELS_LIST = 'assets\/models\/stock\/models\.json';/);
});

test('Help has the path in four steps, each one press from its screen', () => {
    const card = PAGE.slice(PAGE.indexOf('id="help-new-subject"'));
    const steps = [...card.matchAll(/data-on-click="subjHelpGo\('(\w+)'\)"/g)].map((m) => m[1]);
    assert.deepEqual(steps, ['subject', 'story', 'scene', 'class']);
    const actions = repoSource('ar-app/js/actions/hub.js');
    for (const s of steps) assert.ok(actions.includes(`"subjHelpGo('${s}')"`), s + ' has its handler');
    const words = [...card.matchAll(/data-i18n="(hub\.help\.subj\.[\w.]+)">([^<]+)</g)];
    assert.equal(words.length, 13);
    for (const [, key, text] of words) assert.equal(MAP[key].en, text, key);
});

test('"Story Complete!" can be read on its dark panel', () => {
    const at = PAGE.indexOf('data-i18n="hub.ce.h.storyComplete"');
    assert.match(PAGE.slice(PAGE.lastIndexOf('<h3', at), at), /color: white;/);
});

test('no string on the hub is missing from its table', () => {
    // A key without an entry shows its English fallback to a Greek teacher: the Scene Builder's animation block did.
    const used = new Set([
        ...[...HUB.matchAll(/\b(?:hubT|sbT|subjT|i18nT)\(\s*'(hub\.[\w.-]+)'/g)].map((m) => m[1]),
        ...[...HUB.matchAll(/data-i18n(?:-placeholder|-aria-label|-title|-html)?="(hub\.[\w.-]+)"/g)].map((m) => m[1]),
    ]);
    assert.ok(used.size > 900, 'the scan reads the hub');
    assert.deepEqual([...used].filter((k) => !MAP[k]).sort(), []);
});
