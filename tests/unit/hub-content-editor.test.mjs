// Fails against the unmodified tree: 8 of 8.
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, loadUmd, MV_CORE } from './source.mjs';

const pair = (en) => ({ en, el: 'ΕΛ ' + en });
const station = (id) => ({
    id, name: pair(id),
    content: {
        introduction: pair('Intro'), scenario: pair('Story'),
        roleExclusiveInfo: { navigator: pair('Brief') },
        vocabulary: [{ term: id, definition: pair('Meaning') }]
    },
    writingTask: {
        type: 'status_report', instruction: pair('Write ' + id),
        scaffolding: {
            high: { template: id + ' ___', answers: ['key'], example: 'example' },
            low: { hints: [pair('First'), pair('Second')] }
        }
    }
});
const scenario = () => ({
    id: 's', name: pair('Title'), description: pair('Description'),
    locations: [station('one'), station('two')],
    decisionPoints: [{
        question: pair('Choose'), correctAnswer: 'a', feedbackByOptionId: { a: pair('Good') },
        options: [{ id: 'a', text: pair('One, two') }, { id: 'opt3', text: pair('Three') }]
    }]
});

function element() {
    return {
        value: '', style: {}, dataset: {}, children: [],
        set innerHTML(html) { this.html = html; this.children = []; },
        get innerHTML() { return this.html || ''; },
        appendChild(el) { this.children.push(el); },
        after(el) { this.nextElementSibling = el; }, before() {}, remove() {}, focus() {},
        querySelector: () => element(), querySelectorAll: () => []
    };
}

async function editor(original = scenario(), cloud, ready = []) {
    const fields = {};
    const field = id => fields[id] ||= element();
    const actions = {}, alerts = [], prompts = [];
    const ctx = loadUmd([MV_CORE, 'ar-app/js/scenario-normalize.js', 'ar-app/js/decision-text.js',
        'ar-app/js/answer-match.js', 'ar-app/js/answer-key.js',
        'ar-app/js/pages/hub/controller.js', 'ar-app/js/actions/hub.js'], {
        document: { readyState: 'loading', addEventListener() {}, getElementById: field, createElement: element, querySelectorAll: () => [] },
        setTimeout() {}, clearTimeout() {}, currentTeacher: { uid: 'teacher' },
        MVActions: { define: handlers => Object.assign(actions, handlers) },
        SCENARIOS_DATA: { subject: { scenarios: ready } },
        mvAlert: message => alerts.push(message),
        mvConfirm: async message => { prompts.push(message); return true; },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 1 } } },
        fakeDb: {
            collection: () => ({ doc: () => ({
                get: async () => ({ exists: !!cloud, data: () => JSON.parse(JSON.stringify(cloud)) }),
                set: async data => { interleave(); cloud = ctx.saved = JSON.parse(JSON.stringify(data)); },
                delete: async () => { interleave(); cloud = ctx.saved = undefined; }
            }) }),
            async runTransaction(work) {
                let write;
                const result = await work({
                    get: ref => ref.get(), set: (ref, data) => { write = () => ref.set(data); },
                    delete: ref => { write = () => ref.delete(); }
                });
                if (write && interleave()) return this.runTransaction(work);
                if (write) await write();
                return result;
            }
        }
    });
    function interleave() {
        if (!ctx.otherWrite) return false;
        cloud = ctx.otherWrite;
        ctx.otherWrite = null;
        return true;
    }
    vm.runInContext('db = fakeDb', ctx);
    field('edit-scenario-select').value = JSON.stringify({ scenario: original });
    const type = field('edit-writing-type');
    const markup = hubSource().match(/<select id="edit-writing-type"[^>]*>([\s\S]*?)<\/select>/)[1];
    type.options = type.children;
    for (const [, value] of markup.matchAll(/<option value="([^"]+)"/g)) type.appendChild({ value });
    Object.defineProperty(type, 'value', {
        set(value) { this.selected = this.options.some(o => o.value === value) ? value : ''; },
        get() { return this.selected; }
    });
    await ctx.loadScenarioForEdit();
    const save = async () => {
        await ctx.saveScenarioToFirebase();
        assert.ok(ctx.saved, field('save-status').innerHTML);
        return ctx.saved;
    };
    return { ctx, field, actions, alerts, prompts, save, copy: () => cloud };
}

test('the scenario editor names all four basic fields in both languages', () => {
    const { HubI18n } = loadUmd([MV_CORE, 'ar-app/js/hub-i18n.js'], {
        document: { readyState: 'loading', addEventListener() {} }
    });
    const labels = hubSource().match(/<label\b[^>]*>/g);
    for (const id of ['edit-name-en', 'edit-desc-en', 'edit-specialization', 'edit-week']) {
        const label = labels.find(tag => tag.includes('for="' + id + '"'));
        assert.ok(label, id);
        const key = label.match(/data-i18n="([^"]+)"/)[1];
        for (const lang of ['en', 'el']) assert.match(HubI18n.map[key][lang], /\S/, id);
    }
});

// Fails against the unmodified tree: 1 of 1.
test('a teacher reads, changes and removes the helper words of the word bank, each station its own', async () => {
    const open = scenario();
    open.locations[0].writingTask.helperWords = [{ term: 'door', cefr: 'A2', el: 'πόρτα' }, { term: 'reduce', cefr: 'B1', el: 'μειώνω' }];
    const { field, actions, save } = await editor(open);
    const box = field('edit-helper-words');
    assert.equal(box.value, 'door = πόρτα\nreduce = μειώνω');
    const type = (text) => { box.value = text; actions['updateHelperWords(this.value)'].call(box, {}); };
    type('door = πόρτα\n\n  lift=σηκώνω \nheavy\n= κενό\nkey card: κάρτα-κλειδί\ncheck-in άφιξη');
    assert.equal(box.value, 'door = πόρτα\nlift = σηκώνω\nheavy\nkey card = κάρτα-κλειδί\ncheck-in = άφιξη', 'the box shows what was read');
    let words = (await save()).locations.map((l) => l.writingTask.helperWords);
    assert.deepEqual(words[0], [{ term: 'door', cefr: 'A2', el: 'πόρτα' }, { term: 'lift', el: 'σηκώνω' }, { term: 'heavy', el: '' },
        { term: 'key card', el: 'κάρτα-κλειδί' }, { term: 'check-in', el: 'άφιξη' }], 'a word that was there keeps its level, a new one has none');
    assert.equal(words[1], undefined, 'the other station as it was');
    type('');
    words = (await save()).locations.map((l) => l.writingTask.helperWords);
    assert.deepEqual(words[0], []);
});

test('a story whose copy cannot be read is not opened: from the ready words a save would replace the teacher’s own', async () => {
    const { ctx, field, alerts } = await editor({ id: 'one' }, { name: { en: 'Our own words' } });
    assert.equal(field('edit-name-en').value, 'Our own words');
    const pick = () => { field('edit-scenario-select').value = JSON.stringify({ scenario: { id: 'one', name: { en: 'The ready words' } } }); };
    ctx.fakeDb.collection = () => ({ doc: () => ({ get: async () => { throw new Error('offline'); } }) });
    pick();
    await ctx.loadScenarioForEdit();
    assert.equal(field('editor-panels').style.display, 'none');
    assert.equal(field('edit-scenario-select').value, '', 'the list asks for a choice again');
    assert.match(alerts.pop(), /could not be opened/);
    await ctx.saveScenarioToFirebase();
    assert.equal(ctx.saved, undefined);
    assert.match(alerts.pop(), /select a scenario first/);

    // A second story opened meanwhile is not closed by the late answer about the first.
    let refuse;
    const answers = [new Promise((ok, no) => { refuse = no; }), { exists: true, data: () => ({ name: { en: 'The second one' } }) }];
    ctx.fakeDb.collection = () => ({ doc: () => ({ get: async () => answers.shift() }) });
    pick();
    const first = ctx.loadScenarioForEdit();
    field('edit-scenario-select').value = JSON.stringify({ scenario: { id: 'two' } });
    await ctx.loadScenarioForEdit();
    refuse(new Error('offline'));
    await first;
    assert.equal(field('editor-panels').style.display, 'block');
    assert.equal(field('edit-name-en').value, 'The second one');
    assert.deepEqual(alerts, []);
});

test('a save in the editor takes the scenes as the Scene Builder left them since the story was opened', async () => {
    const open = scenario();
    open.locations[0].content.hotspots = [{ id: 'ready-point' }];
    open.locations[0].content.narrativePerspectives = { recorder: { focus: 'records', keyDetail: pair('Ready') }, critic: { keyDetail: pair('Kept') } };
    const { ctx, field, save, copy } = await editor(open, undefined, [structuredClone(open)]);
    const stored = () => ctx.fakeDb.collection().doc();

    // A scene published for the first station while the story stands open in the editor.
    const wired = structuredClone(open), point = { id: 'cs__teacher__s__one__h1' };
    const said = { focus: 'records', keyDetail: pair('From the scene'), keyDetailSource: 'customScene' };
    wired.locations[0].customSceneId = 'cs__teacher__s__one';
    Object.assign(wired.locations[0].content, { hotspots: [point], builtinHotspots: [{ id: 'ready-point' }],
        narrativePerspectives: { recorder: said, critic: { keyDetail: pair('Not of the scene') } } });
    await stored().set(wired);
    field('edit-name-en').value = 'Our own title';
    const first = (await save()).locations[0];
    assert.equal(copy().name.en, 'Our own title');
    assert.equal(first.customSceneId, 'cs__teacher__s__one', 'the save took the picture away from the class');
    assert.deepEqual(first.content.hotspots, [point]);
    assert.deepEqual(first.content.builtinHotspots, [{ id: 'ready-point' }]);
    assert.deepEqual(first.content.narrativePerspectives, { recorder: said, critic: { keyDetail: pair('Kept') } });
    assert.equal(ctx.SCENARIOS_DATA.subject.scenarios[0].locations[0].customSceneId, 'cs__teacher__s__one', 'the lists of the hub too');

    // The scene deleted again, with the story still open.
    await stored().set({ ...structuredClone(open), name: pair('Our own title') });
    field('edit-desc-en').value = 'Another word';
    const again = (await save()).locations[0];
    assert.equal(again.customSceneId, undefined, 'a deleted scene is not put back');
    assert.deepEqual(again.content.hotspots, [{ id: 'ready-point' }]);
    assert.equal(again.content.builtinHotspots, undefined);
    assert.deepEqual(again.content.narrativePerspectives.recorder, { focus: 'records', keyDetail: pair('Ready') });
});

test('a republished story can be loaded on the open tab without writing over it', async () => {
    const own = { ...scenario(), id: 'custom-hotel' };
    const { ctx, field, copy } = await editor(own, own);
    ctx.goToEditTab(5);
    field('edit-writing-instructions').value = 'My draft';
    const published = structuredClone(own);
    published.locations[0].writingTask.instruction.en = 'From the story form';
    await ctx.fakeDb.collection().doc().set(published);
    let question;
    ctx.mvConfirm = async (message, options) => { question = { message, ...options }; return null; };
    await ctx.saveScenarioToFirebase();
    assert.match(question?.title || '', /story has changed/i);
    assert.equal(question.okText, 'Keep mine');
    assert.equal(question.otherText, 'Load the new one');
    assert.equal(field('edit-writing-instructions').value, 'From the story form');
    assert.equal(field('edit-panel-5').style.display, 'block');
    assert.deepEqual(copy(), published);
    assert.ok(leaves(ctx));
    ctx.mvConfirm = async () => { throw new Error('asked again for the loaded story'); };
    field('edit-name-en').value = 'New edit';
    await ctx.saveScenarioToFirebase();
    assert.equal(copy().name.en, 'New edit');
});

test('Keep mine applies only to the version shown, and Cancel leaves the editor dirty', async () => {
    const { ctx, field, copy } = await editor(scenario(), scenario());
    const publish = text => ctx.fakeDb.collection().doc().set({ ...scenario(), name: pair(text) });
    await publish('Replacement');
    field('edit-name-en').value = 'Mine';
    const questions = [];
    ctx.mvConfirm = async msg => {
        questions.push(msg);
        if (questions.length === 1) { await publish('Later still'); return true; }
        return false;
    };
    await ctx.saveScenarioToFirebase();
    assert.equal(questions.length, 2);
    assert.match(questions[0], /Replacement/);
    assert.match(questions[1], /Later still/);
    assert.equal(copy().name.en, 'Later still');
    assert.equal(field('edit-name-en').value, 'Mine');
    assert.ok(!leaves(ctx));
    ctx.mvConfirm = async () => { questions.push('yes'); return true; };
    await ctx.saveScenarioToFirebase();
    assert.equal(copy().name.en, 'Mine');
    assert.ok(leaves(ctx));
    await ctx.saveScenarioToFirebase();
    assert.equal(questions.length, 3, 'a successful save updates the comparison');
});

test('only the scene or the save stamp changed, so the editor takes the scene without asking', async () => {
    const ready = scenario();
    const { ctx, prompts, save } = await editor(ready, undefined, [ready]);
    const copy = structuredClone(ready);
    copy.updatedAt = 123;
    copy.locations[0].customSceneId = 'cs__teacher__s__one';
    copy.locations[0].content.hotspots = [{ id: 'cs__teacher__s__one__h1' }];
    await ctx.fakeDb.collection().doc().set(copy);
    assert.equal((await save()).locations[0].customSceneId, copy.locations[0].customSceneId);
    assert.deepEqual(prompts, []);
});

test('another story opened while a save runs does not go into the first one’s place', async () => {
    const { ctx, field } = await editor(scenario());
    const written = {};
    let other;
    ctx.fakeDb.collection = () => ({ doc: id => ({
        get: async () => { await other?.(); return { exists: false }; },
        set: async data => { written[id] = data.name.en; }
    }) });
    other = async () => {
        other = null;
        field('edit-scenario-select').value = JSON.stringify({ scenario: { ...scenario(), id: 'second', name: pair('Second') } });
        await ctx.loadScenarioForEdit();
    };
    await ctx.saveScenarioToFirebase();
    assert.deepEqual(written, { teacher__s: 'Title' });
});

test('MV-X-27 normalises the merged HVAC-05/06 stations before an untouched save', async () => {
    const data = loadUmd('ar-app/scenarios-hvac.js').SCENARIOS_DATA['hvac-refrigeration'];
    for (const id of ['hvac-refrigeration-05', 'hvac-refrigeration-06']) {
        const { locations } = data.scenarios.find(s => s.id === id);
        const { save } = await editor({ id }, { name: pair('Title'), locations });
        const saved = await save();
        locations.forEach((loc, i) => {
            const wt = saved.locations[i].writingTask;
            assert.equal(wt.instruction.en, loc.writingTask.prompt.en);
            assert.equal(wt.scaffolding.low.hints[0].el, loc.writingTask.scaffolding.low.promptQuestions[0].el);
            assert.equal(saved.locations[i].content.vocabulary.length, loc.vocabulary.length);
        });
    }
});

test('a picture students would not see is not saved, and its station opens for the correction', async () => {
    const original = scenario();
    original.locations[1].arObjects = [{ type: 'diagram', id: 'd', url: 'plan.png', caption: { en: 'Plan' } }];
    const { ctx, field, alerts, save } = await editor(original);
    await ctx.saveScenarioToFirebase();
    assert.equal(ctx.saved, undefined);
    assert.match(alerts.at(-1), /“plan\.png”/);
    assert.equal(field('edit-panel-6').style.display, 'block');
    const [row] = field('ar-images-list').children;
    assert.match(row.innerHTML, /value="plan\.png"/, 'a diagram must be listed here too, or it can be neither corrected nor removed');
    ctx.updateMediaURL(0, 'https://example.org/plan.png');
    assert.equal((await save()).locations[1].arObjects[0].url, 'https://example.org/plan.png');
});

test('MV-X-27 retains a type absent from the HTML select', async () => {
    const { save, field } = await editor();
    assert.equal(field('edit-writing-type').value, 'status_report');
    assert.equal((await save()).locations[0].writingTask.type, 'status_report');
});

test('MV-X-27 switching stations keeps writing drafts and scopes all vocabulary operations', async () => {
    const { ctx, field, actions, save } = await editor();
    const select = field('writing-location-select');
    assert.equal(select.children.length, 2);
    const change = value => actions['switchWritingLocation(this.value)'].call({ value });
    field('edit-writing-instructions').value = 'First draft';
    change('1');
    assert.equal(field('edit-writing-instructions').value, 'Write two');
    assert.match(field('vocab-edit-list').children[0].innerHTML, /value="two"/);
    field('edit-writing-instructions').value = 'Second draft';
    ctx.addVocabItem();
    ctx.updateVocabItem(1, 'term', 'new');
    ctx.updateVocabItem(1, 'definition', 'meaning');
    ctx.removeVocabItem(0);
    ctx.addVocabItem();
    change('0');
    assert.equal(field('edit-writing-instructions').value, 'First draft');
    const [one, two] = (await save()).locations;
    assert.equal(one.content.vocabulary[0].term, 'one');
    assert.deepEqual(two.content.vocabulary.map(v => v.term), ['new']);
    assert.equal(two.content.vocabulary[0].definition.en, 'meaning');
    assert.equal(two.writingTask.instruction.en, 'Second draft');
    assert.equal(two.writingTask.instruction.elStale, true);

    const secondOnly = await editor();
    secondOnly.ctx.switchWritingLocation('1');
    secondOnly.field('edit-writing-instructions').value = 'Only station two';
    const saved = await secondOnly.save();
    assert.deepEqual(saved.locations[0].writingTask, station('one').writingTask);
    assert.equal(saved.locations[1].writingTask.instruction.en, 'Only station two');
});

test('MV-X-09 editing one option preserves commas, ids, Greek, feedback and scoring', async () => {
    const { field, actions, save } = await editor();
    const row = field('edit-decision-points-list').children[1].innerHTML;
    assert.match(row, /value="One, two"/);
    const inputs = [...row.matchAll(/data-on-change="([^"]*'options'[^"]*)"/g)];
    assert.equal(inputs.length, 2);
    actions[inputs[0][1]].call({ dataset: { index: '0', option: '0' }, value: 'New, answer' });
    const [dp] = (await save()).decisionPoints;
    assert.deepEqual(dp.options.map(o => o.id), ['a', 'opt3']);
    assert.deepEqual(dp.options[0].text, { en: 'New, answer', el: 'ΕΛ One, two', elStale: true });
    assert.deepEqual(dp.options[1].text, pair('Three'));
    assert.equal(dp.correctAnswer, 'a');
    assert.deepEqual(dp.feedbackByOptionId, { a: pair('Good') });
});

test('MV-X-09 add assigns a fresh id and only removing the correct option clears the answer and alerts', async () => {
    const { ctx, alerts, save } = await editor();
    ctx.addEditDecisionOption(0);
    ctx.updateEditDecisionPoint(0, 'options', 'Four', 2);
    const [dp] = (await save()).decisionPoints;
    assert.equal(new Set(dp.options.map(o => o.id)).size, 3);
    assert.ok(dp.options[2].id);
    ctx.removeEditDecisionOption(0, 1);
    assert.equal((await save()).decisionPoints[0].correctAnswer, 'a');
    assert.equal(alerts.length, 0);
    ctx.addEditDecisionOption(0);
    ctx.updateEditDecisionPoint(0, 'options', 'Five', 2);
    ctx.removeEditDecisionOption(0, 0);
    assert.equal((await save()).decisionPoints[0].correctAnswer, undefined);
    assert.match(alerts[0], /correct answer/i);
});

/**
 * "+ Add Decision Point" and a question, saved before its options: "Saved! Your
 * classes will see your changes", while the phones leave the question out.
 * Fails against the unmodified tree: 1 of 1.
 */
test('a question added without options is not saved as finished', async () => {
    const { ctx, alerts, save } = await editor();
    const at = (await save()).decisionPoints.length;
    ctx.saved = undefined;
    ctx.addEditDecisionPoint();
    ctx.updateEditDecisionPoint(at, 'question', 'Who calls the owner?');
    await ctx.saveScenarioToFirebase();
    assert.equal(ctx.saved, undefined);
    assert.deepEqual(alerts.splice(0), [`Question ${at + 1} is not finished. Write the question and its options, or remove it.`]);
    ctx.addEditDecisionOption(at);
    ctx.updateEditDecisionPoint(at, 'options', 'The team', 0);
    ctx.addEditDecisionOption(at);
    ctx.updateEditDecisionPoint(at, 'options', 'Maria', 1);
    const dp = (await save()).decisionPoints[at];
    assert.equal(dp.question.en, 'Who calls the owner?');
    assert.equal(dp.options[0].text.en, 'The team');
    assert.deepEqual(alerts, []);
});

/**
 * "+ Add option" pressed once too often, or an option emptied: "Saved! Your
 * classes will see your changes", and the phones showed an empty button that
 * the Recorder could send as the team's answer.
 * Fails against the unmodified tree: 1 of 1.
 */
test('a question with an empty option is not saved as finished', async () => {
    const { ctx, alerts, save } = await editor();
    const refused = async () => {
        await ctx.saveScenarioToFirebase();
        assert.equal(ctx.saved, undefined);
        assert.deepEqual(alerts.splice(0), ['Question 1 is not finished. Write the question and its options, or remove it.']);
    };
    ctx.addEditDecisionOption(0);
    await refused();
    ctx.updateEditDecisionPoint(0, 'options', '  ', 2);
    await refused();
    ctx.updateEditDecisionPoint(0, 'options', 'Four', 2);
    assert.deepEqual((await save()).decisionPoints[0].options.map(o => o.text.en), ['One, two', 'Three', 'Four']);
    ctx.addEditDecisionOption(0);
    ctx.removeEditDecisionOption(0, 3);
    await save();
    assert.deepEqual(alerts, []);
});

/**
 * All options but one removed: "Saved! Your classes will see your changes",
 * and the students got a question without a choice.
 * Fails against the unmodified tree: 1 of 1.
 */
test('a question with a single option is not saved as finished', async () => {
    const { ctx, alerts, save } = await editor();
    ctx.removeEditDecisionOption(0, 1);
    await ctx.saveScenarioToFirebase();
    assert.equal(ctx.saved, undefined);
    assert.deepEqual(alerts.splice(0), ['Question 1 is not finished. Write the question and its options, or remove it.']);
    ctx.addEditDecisionOption(0);
    ctx.updateEditDecisionPoint(0, 'options', 'Two', 1);
    assert.deepEqual((await save()).decisionPoints[0].options.map(o => o.text.en), ['One, two', 'Two']);
    assert.deepEqual(alerts, []);
});

/**
 * The title emptied in the form of a story that has one: it was saved, and
 * students in English saw a story without a title. A new story asks for it.
 * The message spoke of publishing, and the teacher had pressed Save.
 * Fails against the unmodified tree: 1 of 1.
 */
test('an edited story is not saved without its title', async () => {
    const { ctx, field, alerts, save } = await editor();
    for (const title of ['', '  ']) {
        field('edit-name-en').value = title;
        await ctx.saveScenarioToFirebase();
        assert.equal(ctx.saved, undefined);
        assert.deepEqual(alerts.splice(0), ['The story has no title. Write one before you save.']);
    }
    field('edit-name-en').value = 'Our title';
    assert.deepEqual((await save()).name.en, 'Our title');
    assert.deepEqual(alerts, []);
});

/**
 * The same emptied in the editor: from week 4 on the students of that station
 * met an empty writing task. A form opened at a station without a task and
 * left blank makes none, or the team would owe a report there. Fails against
 * the unmodified tree: 1 of 1.
 */
test('from week 4 on, an edited story is not saved with a writing task without instructions', async () => {
    const late = { ...scenario(), week: 4 };
    const { ctx, field, alerts, save } = await editor(late);
    ctx.switchWritingLocation('1');
    field('edit-writing-instructions').value = ' ';
    ctx.switchWritingLocation('0');
    await ctx.saveScenarioToFirebase();
    assert.equal(ctx.saved, undefined);
    assert.match(alerts.splice(0)[0], /station 2 has no instructions/);
    assert.equal(field('writing-location-select').value, 1, 'the station is on screen');
    field('edit-writing-instructions').value = 'Write it';
    assert.equal((await save()).locations[1].writingTask.instruction.en, 'Write it');
    assert.deepEqual(alerts, []);

    // A story of the wizard: one report, at its last station.
    const own = { ...scenario(), week: 4 };
    own.locations[0].writingTask = null;
    const second = await editor(own);
    second.field('edit-writing-instructions').value = 'No, not here';
    second.ctx.switchWritingLocation('1');
    second.ctx.switchWritingLocation('0');
    second.field('edit-writing-instructions').value = '';
    assert.equal((await second.save()).locations[0].writingTask, null);
    assert.deepEqual(second.alerts, []);

    const early = await editor({ ...scenario(), week: 3 });
    early.field('edit-writing-instructions').value = '';
    assert.equal((await early.save()).locations[0].writingTask.instruction.en, '', 'the form of week 3 is enough');
});

test('MV-X-28 lines round-trip as hints and unchanged translations follow their lines', async () => {
    const original = scenario();
    original.locations[0].writingTask.scaffolding.low.template = '[object Object]';
    const { field, save } = await editor(original);
    assert.equal(field('edit-scaffold-low').value, 'First\nSecond');
    field('edit-scaffold-low').value = 'Second\nNew hint\n';
    const low = (await save()).locations[0].writingTask.scaffolding.low;
    assert.equal(low.template, undefined);
    assert.deepEqual(low.hints[0], pair('Second'));
    assert.equal(low.hints[1].en, 'New hint');
    assert.equal(low.hints.length, 2);
});

test('a revised line keeps its own Greek across stations and saves until the teacher updates it', async () => {
    const { ctx, field, save } = await editor();
    const lines = field('edit-scaffold-low');
    lines.value = 'Changed\nSecond';
    ctx.switchWritingLocation('1');
    lines.value = 'Inserted\nFirst\nSecond';
    ctx.switchWritingLocation('0');
    const hints = (story, i = 0) => story.locations[i].writingTask.scaffolding.low.hints;
    const first = await save();
    assert.deepEqual(hints(first), [{ ...pair('First'), en: 'Changed', elStale: true }, pair('Second')]);
    assert.deepEqual(hints(first, 1), [{ en: 'Inserted', el: '' }, pair('First'), pair('Second')]);
    const reopened = await editor(first);
    const box = reopened.field('edit-hints-el');
    assert.equal(box.open, true);
    const greek = box.children[1].children[2];
    assert.equal(greek.value, 'ΕΛ First');
    greek.value = 'Νέα υπόδειξη';
    greek.oninput();
    assert.deepEqual(hints(await reopened.save()), [{ en: 'Changed', el: 'Νέα υπόδειξη' }, pair('Second')]);
});

test('a moved hint never gives its Greek to a replacement, even with repeated English lines', async () => {
    const original = scenario();
    original.locations[0].writingTask.scaffolding.low.hints.push({ en: 'First', el: 'Άλλο' }, 'Text');
    const { field, save } = await editor(original);
    field('edit-scaffold-low').value = 'First\nNew\nFirst\nSecond';
    assert.deepEqual((await save()).locations[0].writingTask.scaffolding.low.hints,
        [pair('First'), { en: 'New', el: '' }, { en: 'First', el: 'Άλλο' }, pair('Second')]);
    field('edit-scaffold-low').value = 'Changed\nNew\nFirst\nSecond';
    field('edit-scaffold-low').oninput();
    assert.deepEqual((await save()).locations[0].writingTask.scaffolding.low.hints,
        [{ en: 'Changed', el: 'ΕΛ First', elStale: true }, { en: 'New', el: '' }, { en: 'First', el: 'Άλλο' }, pair('Second')]);
});

test('MV-X-29 only a changed high template loses its answers and example and reports the station', async () => {
    const { field, save } = await editor();
    assert.deepEqual((await save()).locations[0].writingTask.scaffolding.high, station('one').writingTask.scaffolding.high);
    assert.doesNotMatch(field('save-status').innerHTML, /automatic checking/i);
    field('edit-scaffold-high').value = 'Changed ___';
    const [one, two] = (await save()).locations;
    assert.deepEqual(one.writingTask.scaffolding.high, { template: 'Changed ___' });
    assert.deepEqual(two.writingTask.scaffolding.high, station('two').writingTask.scaffolding.high);
    assert.match(field('save-status').innerHTML, /automatic checking.*station 1/i);
    field('edit-scaffold-high').value = 'one ___';
    assert.equal((await save()).locations[0].writingTask.scaffolding.high.template, 'one ___');
});

test('MV-X-30 only changed English fields flag Greek and the badge survives reload', async () => {
    const { ctx, field, save } = await editor();
    ctx.updateVocabItem(0, 'definition', 'Temporary');
    ctx.updateVocabItem(0, 'definition', 'Meaning');
    assert.doesNotMatch(JSON.stringify(await save()), /elStale/);
    field('edit-name-en').value = 'New';
    field('edit-desc-en').value = 'Updated';
    field('edit-collab-navigator').value = 'Revised';
    field('edit-writing-instructions').value = 'Explain';
    ctx.updateEditScene(0, 'name', 'Station');
    ctx.updateEditScene(0, 'introduction', 'Arrival');
    ctx.updateEditScene(0, 'scenario', 'Event');
    ctx.updateVocabItem(0, 'definition', 'Another');
    const saved = await save();
    const [loc] = saved.locations;
    const c = loc.content;
    for (const text of [saved.name, saved.description, loc.name, c.introduction, c.scenario,
        c.roleExclusiveInfo.navigator, loc.writingTask.instruction, c.vocabulary[0].definition]) {
        assert.equal(text.elStale, true, text.en);
        assert.match(text.el, /^ΕΛ /);
    }
    assert.doesNotMatch(JSON.stringify(saved.locations[1]), /elStale/);
    for (const view of [field, (await editor(saved)).field]) {
        const box = view('edit-name-en').nextElementSibling, badge = box.children[0].children[1];
        assert.equal(box.open, true);
        assert.equal(box.children[1].value, 'ΕΛ Title');
        assert.equal(badge.textContent, 'still the old text');
        assert.ok(!badge.hidden);
    }
});

// ── The way back from an own copy of a ready story ──────────
const line = field => field('save-status').innerHTML;
const listed = ctx => ctx.SCENARIOS_DATA.subject.scenarios[0];

test('a ready story that was changed goes back to the delivered one, in the cloud and in the lists', async () => {
    const { ctx, field, prompts, save, copy } = await editor(scenario(), undefined, [scenario()]);
    assert.match(line(field), /Editing original version/);
    assert.equal(field('edit-btn-reset').style.display, 'none', 'nothing to go back from yet');

    field('edit-name-en').value = 'My title';
    await save();
    assert.equal(listed(ctx).name.en, 'My title');
    assert.equal(field('edit-btn-reset').style.display, '', 'the way back is not offered');

    ctx.goToEditTab(5);
    field('edit-scenario-select').value = JSON.stringify({ scenario: scenario() });
    await ctx.resetScenarioChanges();
    assert.match(prompts[0], /deleted for good/);
    assert.equal(copy(), undefined, 'the copy is still in the cloud');
    assert.deepEqual(JSON.parse(JSON.stringify(listed(ctx))), scenario());
    assert.equal(field('edit-name-en').value, 'Title');
    assert.match(line(field), /original is back/);
    assert.equal(field('edit-panel-5').style.display, 'block', 'the teacher is taken off the open tab');
    assert.equal(field('edit-btn-reset').style.display, 'none');
});

test('the way back keeps the scenes the teacher made for the story', async () => {
    const ready = scenario();
    ready.locations[0].content.hotspots = [{ id: 'valve' }];
    ready.locations[0].content.narrativePerspectives = { recorder: { keyDetail: pair('Delivered') }, critic: { keyDetail: pair('Critic') } };
    const point = { id: 'cs__teacher__s__one__h1' };
    const scene = JSON.parse(JSON.stringify(ready));
    Object.assign(scene.locations[0], { customSceneId: 'cs__teacher__s__one' });
    Object.assign(scene.locations[0].content, { builtinHotspots: [{ id: 'valve' }], hotspots: [point] });
    scene.locations[0].content.narrativePerspectives.recorder = { keyDetail: pair('Scene'), keyDetailSource: 'customScene' };
    const stamped = { ownerUid: 'teacher', updatedBy: 'teacher', updatedAt: 1 };

    // A scene alone leaves the story as delivered: there is nothing to go back from.
    const untouched = await editor(ready, { ...stamped, ...scene }, [ready]);
    assert.match(line(untouched.field), /Editing original version/);
    assert.equal(untouched.field('edit-btn-reset').style.display, 'none');

    const { ctx, field, copy } = await editor(ready, { ...stamped, ...scene, name: pair('Mine') }, [ready]);
    assert.match(line(field), /Editing custom version/);
    assert.equal(field('edit-btn-reset').style.display, '');
    await ctx.resetScenarioChanges();
    assert.deepEqual(copy(), { ...scene, ...stamped }, 'the scene is lost, or a changed text stays');
    assert.deepEqual(JSON.parse(JSON.stringify(listed(ctx))), scene);
});

test("a teacher's own story has no other version to go back to", async () => {
    const own = { ...scenario(), id: 'custom-1' };
    const { ctx, field, prompts, copy } = await editor(own, own, [scenario()]);
    assert.equal(field('edit-btn-reset').style.display, 'none');
    await ctx.resetScenarioChanges();
    assert.deepEqual(prompts, []);
    assert.equal(copy().id, 'custom-1', 'the story itself was deleted');
});

// ── Unsaved work ────────────────────────────────────────────
const typed = (id, type = 'input') => ({
    type, target: { id, value: 'x', matches: () => true, closest: css => css === '#editor-panels' ? {} : null }
});
const leaves = ctx => {
    let asked = false;
    ctx.hubAskOnLeaving({ preventDefault() { asked = true; } });
    return !asked;
};

test('another scenario opens over changes only after a yes, and one that was only read never asks', async () => {
    const { ctx, field } = await editor();
    const list = field('edit-scenario-select'), other = { ...scenario(), id: 'other', name: pair('Other') };
    const option = story => ({ value: JSON.stringify({ scenario: story }), set selected(_) { list.value = this.value; } });
    list.options = [{ value: '' }, option(scenario()), option(other)];
    const asked = [];
    let answer = false;
    ctx.mvConfirm = async (text, opts) => { asked.push(opts.title); return answer; };

    ctx.hubNoteChange(typed('role-info-location-select', 'change'));
    assert.ok(leaves(ctx), 'looking at another station is no change');
    ctx.hubNoteChange(typed('edit-name-en'));
    assert.ok(!leaves(ctx), 'the page closes over a changed scenario');
    assert.deepEqual([...ctx.hubUnsaved()], ['Scenario editor']);

    field('edit-name-en').value = 'Mine';
    list.value = option(other).value;
    await ctx.pickScenarioForEdit();
    assert.deepEqual(asked, ['Unsaved changes']);
    assert.equal(JSON.parse(list.value).scenario.id, 's', 'the list names a scenario that is not open');
    assert.equal(field('edit-name-en').value, 'Mine');

    answer = true;
    list.value = option(other).value;
    await ctx.pickScenarioForEdit();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(field('edit-name-en').value, 'Other');
    assert.ok(leaves(ctx));
    await ctx.pickScenarioForEdit();
    assert.equal(asked.length, 2, 'nothing changed, nothing to ask');
});

test('a save clears the question, but not for what is typed while it runs, and a failed one keeps it', async () => {
    const { ctx, save } = await editor();
    ctx.hubNoteChange(typed('edit-name-en'));
    await save();
    assert.ok(leaves(ctx));

    ctx.hubNoteChange(typed('edit-name-en'));
    vm.runInContext(`fakeDb.collection = () => ({ doc: () => ({
        get: async () => { duringRead(); return { exists: false }; }, set: async () => { duringSave(); } }) })`, ctx);
    for (const [now, other] of [['duringRead', 'duringSave'], ['duringSave', 'duringRead']]) {
        ctx[now] = () => ctx.hubNoteChange(typed('edit-desc-en'));
        ctx[other] = () => {};
        await ctx.saveScenarioToFirebase();
        assert.ok(!leaves(ctx), 'the words typed during the save go without a question');
    }

    ctx.duringSave = () => { throw new Error('refused'); };
    await ctx.saveScenarioToFirebase();
    assert.ok(!leaves(ctx), 'a save that failed counts as done');
    ctx.hubLeaving = true;
    assert.ok(leaves(ctx), 'a teacher who is sent away is held back');
});

test('what came of a save stays to be read, then makes room for the version; a silent connection is said', async () => {
    const { ctx, field, save } = await editor();
    const timers = [];
    ctx.setTimeout = (run, ms) => timers.push({ run, ms });
    await save();
    assert.match(line(field), /Saved!/);
    const { run, ms } = timers.at(-1);
    assert.ok(ms >= 10000, 'a line of twenty words is gone after ' + ms + ' ms');
    run();
    assert.match(line(field), /Editing custom version/);

    // Silent at the story's reading, then at its writing.
    for (const read of ['new Promise(() => {})', 'Promise.resolve({ exists: false })']) {
        vm.runInContext(`fakeDb.collection = () => ({ doc: () => ({ get: () => ${read}, set: () => { wrote = true; return new Promise(() => {}); } }) }); wrote = false`, ctx);
        ctx.setTimeout = run => { setImmediate(run); };
        field('save-status').innerHTML = '';
        await ctx.saveScenarioToFirebase();
        assert.match(line(field), /Error saving: the connection is not responding/);
    }
    assert.equal(ctx.wrote, true);
});

test('the Greek of a changed text is written under it, and reaches the students', async () => {
    const original = scenario();
    delete original.decisionPoints[0].question;
    original.decisionPoints[0].title = pair('Choose');
    const { ctx, field, save } = await editor(original);
    const under = id => { const box = field(id).nextElementSibling; return { box, badge: box.children[0].children[1], greek: box.children[1] }; };

    const name = under('edit-name-en');
    assert.ok(!name.box.open, 'folded while the English is the delivered one');
    field('edit-name-en').value = 'New';
    field('edit-name-en').oninput();
    assert.equal(name.box.open, true);
    assert.equal(name.badge.hidden, false);
    name.greek.value = 'Νέος τίτλος';
    name.greek.oninput();
    assert.equal(name.badge.hidden, true);

    const role = under('edit-collab-navigator');
    role.greek.value = 'Μόνο τα ελληνικά';
    role.greek.oninput();
    const task = under('edit-writing-instructions');
    task.greek.value = 'Νέα οδηγία';
    task.greek.oninput();

    const saved = await save();
    assert.deepEqual(saved.name, { en: 'New', el: 'Νέος τίτλος' });
    assert.deepEqual(saved.locations[0].content.roleExclusiveInfo.navigator, { en: 'Brief', el: 'Μόνο τα ελληνικά' });
    assert.deepEqual(saved.locations[0].writingTask.instruction, { en: 'Write one', el: 'Νέα οδηγία' });
    assert.equal(saved.decisionPoints[0].question, undefined, 'a question nobody touched keeps its delivered shape');

    field('edit-name-en').value = 'Newer';
    assert.equal((await save()).name.elStale, true, 'the next change of the English asks for the Greek again');
    ctx.updateVocabItem(0, 'definition', 'Meaning');
});

test('a character stands where the teacher put it and says what they wrote, as the students’ panel reads it', async () => {
    const original = scenario();
    original.characters = [
        { id: 'ann', name: 'Ann', role: pair('Manager'), line: pair('Hello'), stations: ['two'] },
        { id: 'bob', name: 'Bob', role: 'Cook', description: 'Quiet' }
    ];
    const { ctx, field, save } = await editor(original);
    const cards = () => field('edit-characters-list').children.map(card => card.innerHTML);
    assert.match(cards()[0], /value="2" selected/);
    assert.match(cards()[1], /value="0" selected>At every station/);
    assert.match(cards()[1], /value="Quiet"/, 'a teacher’s own character says its description until it has a line');

    ctx.updateEditCharacter(0, 'station', '1');
    ctx.updateEditCharacter(0, 'role', 'Owner');
    ctx.updateEditCharacter(0, 'line', 'Good morning');
    ctx.updateEditCharacter(1, 'line', 'Mind the step');
    ctx.addEditCharacter();
    ctx.updateEditCharacter(2, 'name', 'Eve');
    ctx.addEditCharacter();
    const [ann, bob, eve, ...blank] = (await save()).characters;
    assert.deepEqual(ann, { id: 'ann', name: 'Ann', role: { en: 'Owner', el: 'ΕΛ Manager', elStale: true },
        line: { en: 'Good morning', el: 'ΕΛ Hello', elStale: true }, stations: ['one'] });
    assert.equal(bob.line, 'Mind the step');
    assert.match(eve.id, /^char\d+$/);
    assert.equal(blank.length, 0, 'a card left blank is not saved');
    assert.equal(cards().length, 3);

    ctx.updateEditCharacter(0, 'station', '0');
    assert.ok(!('stations' in (await save()).characters[0]), 'at every station again');
});

// Fails against the unmodified tree: 1 of 1.
test('a character renamed in a copy loses the old Greek name, the others keep theirs', async () => {
    const original = scenario();
    original.characters = [
        { id: 'ann', name: 'Anna Georgiadis', nameEl: 'Άννα Γεωργιάδη' },
        { id: 'bob', name: 'Kostas Raptis', nameEl: 'Κώστας Ράπτης' }
    ];
    const { ctx, save } = await editor(original);
    ctx.updateEditCharacter(0, 'name', 'Eva Pappa');
    ctx.updateEditCharacter(1, 'role', 'Owner');
    const [eva, kostas] = (await save()).characters;
    assert.deepEqual(eva, { id: 'ann', name: 'Eva Pappa' });
    assert.equal(kostas.nameEl, 'Κώστας Ράπτης');
});

test('Greek written under a changed plain text keeps the changed English', async () => {
    const { ctx, field } = await editor();
    const input = field('plain'), option = { id: 'a', text: 'Old' };
    input.value = 'Old';
    ctx.trackEditTranslation(input, option, 'text');
    input.value = option.text = 'New';
    const greek = input.nextElementSibling.children[1];
    greek.value = 'Νέο';
    greek.oninput();
    assert.equal(JSON.stringify(option.text), JSON.stringify({ en: 'New', el: 'Νέο' }));
});

test('a story without Greek is never told that its Greek is old', async () => {
    const original = { ...scenario(), id: 'custom-1', name: { en: 'Mine', el: '' } };
    const { field, save } = await editor(original);
    field('edit-name-en').value = 'Still mine';
    assert.deepEqual((await save()).name, { en: 'Still mine', el: '' });
    assert.equal(field('edit-name-en').nextElementSibling.children[0].children[1].hidden, true);
});

// A quiz, a decision with an optimal choice, and a discussion use the same
// form. Only the first two have a key when the teacher opens them.
function readyQuestions() {
    const s = scenario();
    const question = {
        id: 'check', question: pair('Which reading?'), location: 'one', correctAnswer: 'a',
        options: [{ id: 'a', text: pair('6 °C') }, { id: 'b', text: pair('8 °C') }],
        feedbackByOptionId: { a: pair('Read the display'), b: pair('Try again') }
    };
    const optimal = {
        id: 'choice', prompt: pair('How?'), location: 'two',
        options: [{ id: 'a', label: pair('Slowly'), isOptimal: false }, { id: 'b', label: pair('Quickly'), isOptimal: true }],
        feedbackByOptionId: { a: pair('Too slow'), b: pair('Good') }
    };
    const open = { ...structuredClone(optimal), id: 'discuss', options: optimal.options.map(({ id, label }) => ({ id, label })) };
    s.decisionPoints = [question, optimal, open];
    return s;
}

const rowsOf = field => field('edit-decision-points-list').children.slice(1).map(row => row.innerHTML);
const checked = html => [...html.matchAll(/<input [^>]*type="radio"[^>]*checked[^>]*>/g)].map(m => m[0].match(/value="([^"]*)"/)[1]);

test('each ready option shows its text and both comments beside the selected answer', async () => {
    const ready = readyQuestions();
    const { field, save } = await editor(ready, undefined, [ready]);
    const rows = rowsOf(field);
    assert.deepEqual(checked(rows[0]), ['a']);
    assert.deepEqual(checked(rows[1]), ['b']);
    assert.match(rows[1], /value="Slowly"/);
    assert.match(rows[2], /[Dd]iscussion/);
    rows.forEach((row, i) => {
        assert.equal((row.match(/<textarea /g) || []).length, 4);
        for (const pair of Object.values(ready.decisionPoints[i].feedbackByOptionId)) {
            for (const value of Object.values(pair)) assert.ok(row.includes('>' + value + '</textarea>'), value);
        }
    });
    assert.deepEqual((await save()).decisionPoints, ready.decisionPoints, 'opening the form does not score a discussion');
});

test('registered controls save one answer and two comments by id even after a redraw, then reset both', async () => {
    const ready = readyQuestions();
    const { field, actions, ctx, save, copy } = await editor(ready, undefined, [ready]);
    const row = rowsOf(field)[1];
    const radio = row.match(/<input [^>]*type="radio"[^>]*data-on-change="([^"]+)"/);
    const feedback = row.match(/<textarea [^>]*data-on-input="([^"]+)"/);
    assert.ok(radio && feedback);
    const dataset = { index: '1', option: '0' };
    actions[radio[1]].call({ dataset, value: 'a', checked: true });
    const text = { en: 'A < B & C\nTake your time', el: 'Με την ησυχία σου.' };
    for (const [lang, value] of Object.entries(text)) actions[feedback[1]].call({ dataset: { ...dataset, lang }, value });
    ctx.renderEditDecisionPointsList();
    assert.deepEqual(checked(rowsOf(field)[1]), ['a']);
    assert.match(rowsOf(field)[1], /A &lt; B &amp; C/);
    const dp = (await save()).decisionPoints[1];
    assert.equal(dp.correctAnswer, 'a');
    assert.deepEqual(dp.options.map(o => o.isOptimal), [true, false]);
    assert.deepEqual(dp.feedbackByOptionId, { a: text, b: pair('Good') });
    assert.equal(ready.decisionPoints[1].options[0].isOptimal, false);
    await ctx.loadScenarioForEdit();
    assert.deepEqual(checked(rowsOf(field)[1]), ['a']);
    await ctx.resetScenarioChanges();
    assert.equal(copy(), undefined);
    assert.deepEqual(checked(rowsOf(field)[1]), ['b']);
    assert.match(rowsOf(field)[1], />Too slow<\/textarea>/);
});

test('a whitespace comment in either language stops the write and identifies the field', async () => {
    for (const lang of ['en', 'el']) {
        const ready = readyQuestions();
        const { ctx, field, alerts, copy } = await editor(ready, undefined, [ready]);
        let focused;
        field('edit-feedback-1-0-' + lang).focus = () => { focused = true; };
        ctx.updateEditFeedback(1, 0, lang, ' \n ');
        await ctx.saveScenarioToFirebase();
        assert.equal(copy(), undefined);
        assert.match(alerts[0], /2.*A/);
        assert.match(alerts[0], lang === 'en' ? /English/ : /Greek/);
        assert.equal(focused, true);
    }
});

test('a scored question cannot lose its key by removing an option', async () => {
    const ready = readyQuestions();
    ready.decisionPoints[1].options.push({ id: 'c', label: pair('Never'), isOptimal: false });
    ready.decisionPoints[1].feedbackByOptionId.c = pair('Not at all');
    const { ctx, alerts, save } = await editor(ready, undefined, [ready]);
    ctx.removeEditDecisionOption(1, 1);
    assert.match(alerts[0], /correct answer/i);
    assert.equal((await save()).decisionPoints[1].options.length, 3);
    ctx.chooseEditAnswer(1, 'a');
    ctx.removeEditDecisionOption(1, 1);
    const dp = (await save()).decisionPoints[1];
    assert.deepEqual(dp.options.map(o => o.id), ['a', 'c']);
    assert.equal(dp.correctAnswer, 'a');
    assert.deepEqual(dp.feedbackByOptionId, { a: pair('Too slow'), c: pair('Not at all') });
});

test('a legacy copy takes missing keys and comments from matching ids without losing its own words', async () => {
    const ready = readyQuestions(), old = structuredClone(ready);
    delete old.decisionPoints[0].correctAnswer;
    delete old.decisionPoints[0].feedbackByOptionId.a;
    old.decisionPoints[0].feedbackByOptionId.b.en = 'Our words';
    old.decisionPoints[0].options.reverse();
    old.decisionPoints[1].options.forEach(o => delete o.isOptimal);
    delete old.decisionPoints[1].feedbackByOptionId;
    old.decisionPoints.reverse();
    const { field, save } = await editor(old, old, [ready]);
    assert.deepEqual(checked(rowsOf(field)[2]), ['a']);
    assert.deepEqual(checked(rowsOf(field)[1]), ['b']);
    const [, choice, check] = (await save()).decisionPoints;
    assert.deepEqual(choice.feedbackByOptionId, ready.decisionPoints[1].feedbackByOptionId);
    assert.equal(check.feedbackByOptionId.b.en, 'Our words');
    assert.deepEqual(check.feedbackByOptionId.a, pair('Read the display'));
});

test('all ready stories show their own prompts, answers, and comments without changing a key', async () => {
    const { SCENARIOS_DATA } = loadUmd(['ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']);
    const stories = new Map(Object.values(SCENARIOS_DATA).flatMap(b => b.scenarios.map(s => [s.id, s])));
    let questions = 0, scored = 0;
    for (const ready of stories.values()) {
        const { field, ctx, save } = await editor(ready, undefined, [ready]);
        const rows = rowsOf(field);
        assert.equal(rows.length, ready.decisionPoints.length, ready.id);
        ready.decisionPoints.forEach((q, idx) => {
            const row = rows[idx];
            const right = q.correctAnswer || q.options.find(o => o.isOptimal)?.id;
            assert.deepEqual(checked(row), [right || ''], q.id);
            questions++;
            if (right) scored++;
            for (const opt of q.options) {
                assert.ok(row.includes('value="' + ctx.mcV2Escape((opt.text || opt.label).en) + '"'), opt.id);
                for (const lang of ['en', 'el']) {
                    assert.ok(row.includes('>' + ctx.mcV2Escape(q.feedbackByOptionId[opt.id][lang]) + '</textarea>'), opt.id);
                }
            }
        });
        assert.deepEqual((await save()).decisionPoints, JSON.parse(JSON.stringify(ready.decisionPoints)), ready.id);
    }
    assert.ok(questions >= 38 && scored >= 25);
});

test('scoring a discussion is a choice and the teacher can undo it', async () => {
    const ready = readyQuestions();
    const { ctx, save } = await editor(ready, undefined, [ready]);
    ctx.chooseEditAnswer(2, 'b');
    assert.equal((await save()).decisionPoints[2].correctAnswer, 'b');
    ctx.chooseEditAnswer(2, '');
    const dp = (await save()).decisionPoints[2];
    assert.equal(dp.correctAnswer, undefined);
    assert.ok(!dp.options.some(o => o.isOptimal));
    ctx.chooseEditAnswer(0, '');
    assert.equal((await save()).decisionPoints[0].correctAnswer, 'a');
});

test('the class name and the grading mirror switch versions without changing the open editor', async () => {
    const ready = readyQuestions(), copy = structuredClone(ready);
    copy.name.en = 'Class copy';
    copy.locations[0].name.en = 'Our room';
    const { ctx, field } = await editor(ready, copy, [ready]);
    ctx.hubListStory(copy);
    let room, selected;
    ctx.AppState = { getSelectedClassName: () => selected, usesReadyStories: name => name === 'Study' };
    ctx.AnswerKey = { buildMirror: loc => { room = loc.name.en; return null; } };
    for (selected of ['Study', 'Ordinary', 'Study']) {
        const original = selected === 'Study';
        ctx.mcRenderAnswerMirror('Report', ready.id, 0);
        assert.equal(room, original ? ready.locations[0].name.en : 'Our room');
        assert.ok(ctx.mcScenarioDisplayName(ready.id).includes(original ? 'Title' : 'Class copy'));
        assert.equal(field('edit-name-en').value, 'Class copy');
    }
});

test('the paper class preset selects originals and a manual version change clears the class label', async () => {
    const ready = readyQuestions(), copy = structuredClone(ready);
    copy.name.en = 'Class copy';
    copy.decisionPoints[0].correctAnswer = 'b';
    const { ctx, field, actions } = await editor(ready, copy, [ready]);
    ctx.AppState = { getSelectedClassName: () => 'Study', usesReadyStories: () => true };
    ctx.getConditionAssignments = () => ({ Study: { condition: 'PAPER_SYMMETRIC' } });
    ctx.document.querySelector = () => null;
    ctx.mcClassRecord = () => ({ name: 'Study', week: 1 });
    ctx.gotoTab = ctx.clSwitchSubtab = ctx.switchMaterialsTab = ctx.pmPrintChanged = ctx.pmSyncPrintButtons = () => {};
    ctx.hubListStory(copy);
    const list = field('cards-scenario-select');
    Object.defineProperty(list, 'options', { get: () => list.children.flatMap(group => group.children) });
    field('mc-session-scenario-select').value = ready.id;
    ctx.mcOpenPrintForClass();
    assert.equal(field('print-version-select').value, 'original');
    assert.equal(JSON.parse(list.value).decisionPoints[0].correctAnswer, 'a');
    assert.equal(field('cards-preset-note').hidden, false);
    const action = hubSource().match(/id="print-version-select"[^>]+data-on-change="([^"]+)"/)[1];
    field('print-version-select').value = 'own';
    actions[action].call(field('print-version-select'));
    assert.equal(field('cards-preset-note').hidden, true);
    assert.equal(JSON.parse(list.options[0].value).decisionPoints[0].correctAnswer, 'b');
});

test('Preview shows unsaved answers and the student comment in the chosen language', async () => {
    const ready = readyQuestions();
    const { field, actions, ctx, alerts, copy } = await editor(ready, undefined, [ready]);
    const preview = index => {
        const button = rowsOf(field)[index].match(/data-on-click="(previewEditDecision[^"]*)"/);
        assert.ok(button, 'the question has a preview button');
        actions[button[1]].call({ dataset: { index: String(index) } });
        return alerts.pop();
    };
    ctx.chooseEditAnswer(1, 'a');
    ctx.updateEditFeedback(1, 0, 'en', 'Compare A < B');
    ctx.updateEditFeedback(1, 0, 'el', 'Σύγκρινε τις τιμές');
    assert.match(preview(1), /How\?[\s\S]*A\. Slowly.*Correct answer\nCompare A < B\n\nB\. Quickly\nGood/);
    assert.match(preview(2), /Discussion without a score/);
    ctx.HubI18n = { getLanguage: () => 'el' };
    assert.match(preview(1), /ΕΛ Slowly.*\nΣύγκρινε τις τιμές/);
    assert.equal(copy(), undefined);
});

function cooler() {
    const { SCENARIOS_DATA } = loadUmd(['ar-app/scenarios-hvac.js']);
    return JSON.parse(JSON.stringify(SCENARIOS_DATA['hvac-refrigeration'].scenarios.find(s => s.id === 'hvac-refrigeration-01')));
}

function roleCheck(ed) {
    const { field, actions } = ed;
    const panel = field('edit-role-checks');
    const change = (role, from, to) => {
        const input = field('edit-collab-' + role);
        assert.ok(input.value.includes(from), input.value);
        input.value = input.value.replace(from, to);
        const handler = hubSource().match(/data-on-input="(renderEditRoleChecks\(\))"/);
        assert.ok(handler, 'changing the role information checks its station');
        actions[handler[1]]();
        return panel.innerHTML;
    };
    const set = (index, part, value) => {
        const key = panel.innerHTML.match(/data-on-input="(updateEditExpected[^"]+)"/);
        assert.ok(key, panel.innerHTML);
        actions[key[1]].call({ dataset: { index: String(index), part }, value });
    };
    return { change, set, panel };
}

test('the Recorder changes 6 °C to 8 °C and can correct blank 3 there, without losing the tolerance', async () => {
    const ready = cooler();
    const ed = await editor(ready, undefined, [ready]);
    const { change, set, panel } = roleCheck(ed);
    assert.ok(panel.hidden);
    assert.doesNotMatch(change('recorder', '6°C', '6.0 °C'), /Actual temperature/);
    const warning = change('recorder', '6.0 °C', '8 °C');
    assert.match(warning, /[Bb]lank 3/);
    assert.match(warning, /Actual temperature/);
    assert.match(warning, /6 °C/);
    assert.doesNotMatch(warning, /[Bb]lank 2\b/);
    set(2, 'value', '8');
    ed.ctx.switchRoleInfoLocation(1);
    assert.ok(panel.hidden);
    ed.ctx.switchRoleInfoLocation(0);
    assert.match(panel.innerHTML, /value="8"/);
    const saved = await ed.save();
    const high = s => s.locations[0].writingTask.scaffolding.high;
    const answer = high(saved).answers[2];
    assert.deepEqual(answer, { ...high(ready).answers[2], num: { value: 8, tol: 0.5 } });
    assert.equal(ed.ctx.MARSVET_AnswerMatch.gradeAgainstSpec(answer, '6°C'), 'wrong');
    assert.equal(ed.ctx.AnswerKey.gradeBlank(answer, '8.4 °C'), 'correct');
    assert.deepEqual(saved.locations[1].writingTask, ready.locations[1].writingTask);
    assert.equal(high(ready).answers[2].num.value, 6);
    await ed.ctx.loadScenarioForEdit();
    assert.ok(panel.hidden);
    assert.match(change('recorder', '8 °C', '9 °C'), /8 °C/);
    await ed.ctx.resetScenarioChanges();
    assert.ok(panel.hidden);
    assert.match(ed.field('edit-collab-recorder').value, /6°C/);
});

test('before saving, a missed correction at another station leads back to the exact blank', async () => {
    const ready = cooler();
    const ed = await editor(ready, undefined, [ready]);
    const { change, set, panel } = roleCheck(ed);
    change('recorder', '6°C', '8°C');
    ed.ctx.switchRoleInfoLocation(1);
    ed.ctx.mvConfirm = async msg => { ed.prompts.push(msg); return false; };
    await ed.ctx.saveScenarioToFirebase();
    assert.equal(ed.copy(), undefined);
    assert.match(ed.prompts[0], /[Ss]tation 1.*[Bb]lank 3.*Actual temperature.*6 °C/);
    assert.match(panel.innerHTML, /Actual temperature/);
    for (const bad of ['', 'NaN', '8kg']) {
        set(2, 'value', bad);
        await ed.ctx.saveScenarioToFirebase();
        assert.equal(ed.copy(), undefined);
        assert.match(ed.alerts.pop(), /number/);
    }
    set(2, 'value', '8,5');
    const saved = await ed.save();
    assert.equal(saved.locations[0].writingTask.scaffolding.high.answers[2].num.value, 8.5);
});

test('the range belongs only to station 2 and a backwards range cannot be saved', async () => {
    const ready = cooler();
    const ed = await editor(ready, undefined, [ready]);
    const { change, set } = roleCheck(ed);
    ed.ctx.switchRoleInfoLocation(1);
    const warning = change('critic', '10-15%', '20-25%');
    assert.match(warning, /[Bb]lank 13/);
    assert.match(warning, /10–15%/);
    set(12, 'min', '20');
    await ed.ctx.saveScenarioToFirebase();
    assert.equal(ed.copy(), undefined);
    assert.match(ed.alerts.pop(), /minimum/i);
    set(12, 'max', '25');
    const saved = await ed.save();
    assert.deepEqual(saved.locations[1].writingTask.scaffolding.high.answers[12].range, { min: 20, max: 25 });
    assert.deepEqual(saved.locations[0].writingTask, ready.locations[0].writingTask);
});

test('an accepted time or word can be changed without replacing the other answers or the prompt', async () => {
    const ready = scenario();
    ready.locations[0].content.roleExclusiveInfo.navigator = pair('Check at 09:00 in the lobby, room 16.');
    const high = ready.locations[0].writingTask.scaffolding.high;
    high.template = 'Time: ___\nPlace: ___\nGuests: ___\nSigned: ___';
    high.answers = [
        { accept: { en: ['09:00', '9:00', 'morning'], el: ['09:00', 'πρωί'] }, hint: pair('Check the time') },
        { accept: { en: ['lobby', 'reception'], el: ['ρεσεψιόν'] } }, { num: { value: 6 } }, null
    ];
    const ed = await editor(ready, undefined, [ready]);
    const { change, set } = roleCheck(ed);
    const html = change('navigator', '09:00 in the lobby, room 16', '11:30 in the office, room 17');
    assert.match(html, /Time/);
    assert.match(html, /Place/);
    assert.doesNotMatch(html, /Guests|Signed/);
    set(0, 'en', '11:30\nmorning');
    set(0, 'el', '11:30\nπρωί');
    set(1, 'en', 'office\nreception');
    const answers = (await ed.save()).locations[0].writingTask.scaffolding.high.answers;
    assert.deepEqual(answers[0], { accept: { en: ['11:30', 'morning'], el: ['11:30', 'πρωί'] }, hint: high.answers[0].hint });
    assert.deepEqual(answers[1].accept, { en: ['office', 'reception'], el: ['ρεσεψιόν'] });
    assert.equal(ed.ctx.AnswerKey.gradeBlank(answers[0], '09:00'), 'wrong');
    assert.equal(ed.ctx.AnswerKey.gradeBlank(answers[1], 'office'), 'correct');
    assert.equal(ed.prompts.length, 0);
});

// The check takes everyday wordings that the editor does not list.
test('a corrected answer stands alone, without the everyday wordings of the old one', async () => {
    const ready = scenario();
    ready.locations[0].content.roleExclusiveInfo.navigator = pair('Check the guest in the lobby at 09:00.');
    const high = ready.locations[0].writingTask.scaffolding.high;
    high.template = 'Time: ___\nPlace: ___\nGuests: ___\nSigned: ___';
    high.answers = [
        { accept: { en: ['09:00'], el: ['09:00'], also: ['nine in the morning'] } },
        { accept: { en: ['lobby'], el: ['λόμπι'], also: ['entrance hall'] } }, null, null
    ];
    const ed = await editor(ready, undefined, [ready]);
    const { change, set, panel } = roleCheck(ed);
    change('navigator', 'in the lobby at 09:00', 'in the office at 11:30');
    assert.match(panel.innerHTML, /lobby/);
    assert.doesNotMatch(panel.innerHTML, /entrance hall|nine in the morning/);
    set(1, 'en', 'office');
    set(1, 'el', 'γραφείο');
    ed.ctx.mvConfirm = async () => true;
    const answers = (await ed.save()).locations[0].writingTask.scaffolding.high.answers;
    assert.deepEqual(answers[1].accept, { en: ['office'], el: ['γραφείο'] });
    assert.equal(ed.ctx.AnswerKey.gradeBlank(answers[1], 'in the entrance hall'), 'wrong');
    assert.deepEqual(answers[0].accept, high.answers[0].accept, 'the answer that the teacher keeps stays whole');
});

test('older copies already carrying a changed reading get the same warning, and a new template retires that check', async () => {
    const ready = cooler();
    const old = structuredClone(ready);
    const role = old.locations[0].content.roleExclusiveInfo.recorder;
    role.en = role.en.replace('6°C', '16°C');
    const ed = await editor(ready, old, [ready]);
    const { panel, set } = roleCheck(ed);
    assert.match(panel.innerHTML, /Actual temperature[\s\S]*6 °C/);
    set(2, 'value', '16');
    ed.ctx.goToEditTab(5);
    const template = ed.field('edit-scaffold-high');
    const was = template.value;
    template.value = 'New task ___';
    ed.ctx.goToEditTab(4);
    assert.ok(panel.hidden, 'no offer to edit a key that will not be used');
    ed.ctx.goToEditTab(5);
    template.value = was;
    ed.ctx.goToEditTab(4);
    assert.match(panel.innerHTML, /value="16"/);
    assert.equal((await ed.save()).locations[0].writingTask.scaffolding.high.answers[2].num.value, 16);
});

test('long student comments expand when the question opens and while a teacher types', async () => {
    const ready = readyQuestions();
    const { field } = await editor(ready, undefined, [ready]);
    assert.match(rowsOf(field)[0], /<textarea[^>]+id="edit-feedback-0-0-en"[^>]+class="auto-expand-textarea"/);
});

test('a question added to a ready story can have its own key and comments, too', async () => {
    const ready = readyQuestions();
    const { ctx, field, save, copy, alerts } = await editor(ready, undefined, [ready]);
    ctx.addEditDecisionPoint();
    ctx.updateEditDecisionPoint(3, 'question', 'How many?');
    for (const [i, text] of ['One', 'Two'].entries()) {
        ctx.addEditDecisionOption(3);
        ctx.updateEditDecisionPoint(3, 'options', text, i);
    }
    const row = rowsOf(field)[3];
    assert.match(row, /edit-feedback-3-1-el/);
    const id = row.match(/name="edit-right-3" value="(opt\d+)"/)[1];
    ctx.chooseEditAnswer(3, id);
    await ctx.saveScenarioToFirebase();
    assert.equal(copy(), undefined);
    assert.match(alerts.pop(), /Question 4, answer A/);
    for (const i of [0, 1]) {
        ctx.updateEditFeedback(3, i, 'en', i ? 'Check again.' : 'Yes.');
        ctx.updateEditFeedback(3, i, 'el', i ? 'Κοίτα ξανά.' : 'Ναι.');
    }
    const added = (await save()).decisionPoints[3];
    assert.equal(added.correctAnswer, id);
    assert.equal(added.feedbackByOptionId[id].el, 'Ναι.');
    await ctx.loadScenarioForEdit();
    assert.deepEqual(checked(rowsOf(field)[3]), [id]);
});

test('an older ungraded addition does not block saving unrelated changes to a ready story', async () => {
    const ready = readyQuestions();
    const old = structuredClone(ready);
    const extra = { id: 'dp_custom_1', question: pair('Why?'), options: [{ id: 'opt1', text: pair('One') }, { id: 'opt2', text: pair('Two') }] };
    old.decisionPoints.push(extra);
    const { field, save } = await editor(ready, old, [ready]);
    assert.match(rowsOf(field)[3], /edit-feedback-3-0-el/);
    assert.deepEqual((await save()).decisionPoints[3], extra);
});

test('the last choice wins when a successful scenario read finishes out of order', async () => {
    const { ctx, field } = await editor();
    let finish;
    const slow = new Promise(resolve => { finish = resolve; });
    const first = { ...scenario(), id: 'one', name: pair('First') };
    const other = { ...scenario(), id: 'two', name: pair('Second') };
    ctx.fakeDb.collection = () => ({ doc: id => ({
        get: () => id === 'teacher__one' ? slow : Promise.resolve({ exists: false })
    }) });
    const list = field('edit-scenario-select');
    list.value = JSON.stringify({ scenario: first });
    const loading = ctx.loadScenarioForEdit();
    list.value = JSON.stringify({ scenario: other });
    await ctx.loadScenarioForEdit();
    field('edit-name-en').value = 'Second in my class';
    ctx.hubNoteChange(typed('edit-name-en'));
    finish({ exists: true, data: () => first });
    await loading;
    assert.equal(field('edit-name-en').value, 'Second in my class');
    assert.equal(vm.runInContext('currentEditScenario.id', ctx), 'two');
    assert.ok(!leaves(ctx));
});

test('the previous form cannot be saved as a story that is still opening or was deselected', async () => {
    const { ctx, field, alerts } = await editor();
    let finish;
    const writes = [];
    ctx.fakeDb.collection = () => ({ doc: id => ({
        get: () => new Promise(resolve => { finish = resolve; }), set: data => writes.push({ id, data })
    }) });
    const list = field('edit-scenario-select');
    list.value = JSON.stringify({ scenario: { ...scenario(), id: 'other' } });
    const read = ctx.loadScenarioForEdit();
    assert.equal(field('editor-panels').style.display, 'none');
    await ctx.saveScenarioToFirebase();
    assert.match(alerts.pop(), /select a scenario/i);
    list.value = '';
    await ctx.loadScenarioForEdit();
    finish({ exists: false });
    await read;
    assert.equal(field('editor-panels').style.display, 'none');
    assert.equal(vm.runInContext('currentEditScenario', ctx), null);
    assert.deepEqual(writes, []);
});

test('one station after two starts the media picker at the station it shows', async () => {
    const { ctx, field } = await editor();
    ctx.switchARContentLocation(1);
    const short = { ...scenario(), id: 'custom-short', locations: [station('only')] };
    field('edit-scenario-select').value = JSON.stringify({ scenario: short });
    await ctx.loadScenarioForEdit();
    ctx.addARImage();
    assert.equal(vm.runInContext('currentEditScenario.locations.length', ctx), 1);
    assert.equal(vm.runInContext('currentEditScenario.locations[0].arObjects.length', ctx), 1);
});

test('after reset elsewhere, opening a stale menu item restores the ready title, key and comments in the form and lists', async () => {
    const ready = readyQuestions(), old = structuredClone(ready);
    old.name = pair('My previous title');
    old.decisionPoints[0].correctAnswer = 'b';
    old.decisionPoints[0].feedbackByOptionId.a = pair('Previous comment');
    const { ctx, field, save } = await editor(ready, undefined, [ready]);
    ctx.hubListStory(old);
    field('edit-scenario-select').value = JSON.stringify({ scenario: old });
    await ctx.loadScenarioForEdit();
    assert.equal(field('edit-name-en').value, ready.name.en);
    assert.deepEqual(checked(rowsOf(field)[0]), ['a']);
    assert.match(rowsOf(field)[0], /Read the display/);
    assert.equal(listed(ctx).name.en, ready.name.en);
    assert.deepEqual((await save()).decisionPoints, ready.decisionPoints);
});

test('a copy read on another device refreshes the answer the teacher can print', async () => {
    const ready = readyQuestions(), copy = structuredClone(ready);
    copy.decisionPoints[0].correctAnswer = 'b';
    const { ctx, field } = await editor(ready, copy, [ready]);
    assert.deepEqual(checked(rowsOf(field)[0]), ['b']);
    assert.equal(listed(ctx).decisionPoints[0].correctAnswer, 'b');
});

test('the saved copy and the print list contain only the comments present when Save was pressed', async () => {
    for (const during of ['read', 'write']) {
        const ready = readyQuestions();
        const { ctx, field, save } = await editor(ready, undefined, [ready]);
        const original = ctx.fakeDb.collection().doc();
        const type = () => {
            ctx.updateEditFeedback(0, 0, 'en', 'Still drafting');
            ctx.hubNoteChange(typed('edit-feedback-0-0-en'));
        };
        ctx.fakeDb.collection = () => ({ doc: () => ({
            get: async () => { if (during === 'read') type(); return original.get(); },
            set: async data => { await original.set(data); if (during === 'write') type(); }
        }) });
        ctx.updateEditFeedback(0, 0, 'en', 'Ready to share');
        const result = await save();
        assert.equal(result.decisionPoints[0].feedbackByOptionId.a.en, 'Ready to share');
        assert.equal(listed(ctx).decisionPoints[0].feedbackByOptionId.a.en, 'Ready to share');
        assert.equal(vm.runInContext('currentEditScenario.decisionPoints[0].feedbackByOptionId.a.en', ctx), 'Still drafting');
        assert.ok(!leaves(ctx));
        assert.match(line(field), /save again/i);
    }
});

test('until the story save is confirmed a second click cannot save again or leave without warning', async () => {
    const { ctx } = await editor();
    let finish, writes = 0;
    const pending = new Promise(resolve => { finish = resolve; });
    ctx.fakeDb.collection = () => ({ doc: () => ({
        get: async () => ({ exists: false }), set: () => { writes++; return pending; }
    }) });
    ctx.hubNoteChange(typed('edit-name-en'));
    const saving = ctx.saveScenarioToFirebase();
    await new Promise(resolve => setImmediate(resolve));
    const warned = !leaves(ctx);
    const second = ctx.saveScenarioToFirebase();
    await new Promise(resolve => setImmediate(resolve));
    finish();
    await Promise.all([saving, second]);
    assert.ok(warned);
    assert.equal(writes, 1);
    assert.ok(leaves(ctx));
});

test('late save or reset replies leave the second story, its status and its draft alone', async () => {
    for (const action of ['save', 'reset', 'refusal']) {
        const first = scenario(), second = { ...scenario(), id: 'other', name: pair('Second') };
        const { ctx, field } = await editor(first, { ...first, name: pair('Ours') }, [first, second]);
        let finish;
        const pending = new Promise(resolve => { finish = resolve; });
        ctx.fakeDb.collection = () => ({ doc: id => ({
            get: async () => ({ exists: false }),
            set: async () => { await pending; if (action === 'refusal') throw new Error('refused'); },
            delete: () => pending, id
        }) });
        const saving = action === 'reset' ? ctx.resetScenarioChanges() : ctx.saveScenarioToFirebase();
        await new Promise(resolve => setImmediate(resolve));
        field('edit-scenario-select').value = JSON.stringify({ scenario: second });
        await ctx.loadScenarioForEdit();
        if (action !== 'refusal') {
            field('edit-name-en').value = 'New work';
            ctx.hubNoteChange(typed('edit-name-en'));
        }
        finish();
        await saving;
        assert.match(line(field), /Editing original version/, action);
        assert.equal(field('edit-name-en').value, action === 'refusal' ? 'Second' : 'New work', action);
        assert.equal(leaves(ctx), action === 'refusal', action);
    }
});

test('a stale editor cannot silently replace a new answer or restore a reset story', async () => {
    for (const reset of [true, false]) {
        const ready = readyQuestions();
        const old = { ...structuredClone(ready), name: pair('Old title') };
        const { ctx, field, copy } = await editor(ready, old, [ready]);
        const ref = ctx.fakeDb.collection().doc();
        if (reset) await ref.delete();
        else {
            const later = structuredClone(old);
            later.decisionPoints[0].correctAnswer = 'b';
            await ref.set(later);
        }
        let asks = 0;
        ctx.mvConfirm = async () => { asks++; return false; };
        field('edit-name-en').value = 'My draft';
        ctx.hubNoteChange(typed('edit-name-en'));
        await ctx.saveScenarioToFirebase();
        assert.equal(asks, 1);
        if (reset) assert.equal(copy(), undefined);
        else assert.equal(copy().decisionPoints[0].correctAnswer, 'b');
        assert.equal(field('edit-name-en').value, 'My draft');
        assert.ok(!leaves(ctx));
        ctx.mvConfirm = async () => true;
        await ctx.saveScenarioToFirebase();
        assert.equal(copy().name.en, 'My draft');
        assert.ok(leaves(ctx));
    }
});

test('returning to the original asks before discarding work published since the story was opened', async () => {
    const ready = readyQuestions();
    const old = { ...structuredClone(ready), name: pair('Old title') };
    const { ctx, field, copy } = await editor(ready, old, [ready]);
    await ctx.fakeDb.collection().doc().set({ ...old, name: pair('New title') });
    let count = 0;
    ctx.mvConfirm = async () => ++count === 1;
    await ctx.resetScenarioChanges();
    assert.equal(count, 2);
    assert.equal(copy().name.en, 'New title');
    assert.equal(field('editor-panels').style.display, 'block');
    assert.equal(field('edit-name-en').value, 'Old title');
});

test('a scene arriving between read and commit survives both Save and Back to the original', async () => {
    for (const reset of [false, true]) {
        const ready = readyQuestions();
        const old = { ...structuredClone(ready), name: pair('Old title') };
        const { ctx, field, copy, prompts } = await editor(ready, old, [ready]);
        const wired = structuredClone(old);
        wired.locations[0].customSceneId = 'cs__teacher__s__one';
        wired.locations[0].content.hotspots = [{ id: 'cs__teacher__s__one__h1' }];
        ctx.otherWrite = wired;
        field('edit-name-en').value = 'New title';
        if (reset) await ctx.resetScenarioChanges();
        else await ctx.saveScenarioToFirebase();
        assert.equal(copy()?.locations[0].customSceneId, 'cs__teacher__s__one');
        assert.equal(copy()?.name.en, reset ? 'Title' : 'New title');
        assert.equal(prompts.length, reset ? 1 : 0, 'a scene by itself is not a story conflict');
    }
});

test('accepting a text overwrite from an older form cannot remove a new station with a picture', async () => {
    const first = scenario();
    first.locations.pop();
    const { ctx, field, copy } = await editor(first, first);
    const more = scenario();
    more.locations[1].customSceneId = 'cs__teacher__s__two';
    more.locations[1].content.hotspots = [{ id: 'cs__teacher__s__two__h1' }];
    let asked = 0;
    ctx.mvConfirm = async () => ++asked <= 1;
    await ctx.fakeDb.collection().doc().set(more);
    field('edit-name-en').value = 'Changed title';
    await ctx.saveScenarioToFirebase();
    assert.equal(copy().locations[1]?.customSceneId, 'cs__teacher__s__two');
    assert.match(field('save-status').innerHTML, /two.*Scene Builder/);
    assert.equal(field('edit-name-en').value, 'Changed title');
});

test('opening a story moved to a new subject on another device removes the old subject entry', async () => {
    const older = { ...scenario(), id: 'custom-mine', specialization: 'subject' };
    const { ctx } = await editor(older);
    ctx.SCENARIOS_DATA.subject.scenarios = [older];
    ctx.SCENARIOS_DATA.newSubject = { scenarios: [] };
    const newer = { ...older, specialization: 'newSubject', name: pair('Moved') };
    await ctx.fakeDb.collection().doc().set(newer);
    await ctx.loadScenarioForEdit();
    assert.equal(ctx.SCENARIOS_DATA.subject.scenarios.length, 0);
    assert.equal(ctx.subjectStories('newSubject')[0].name.en, 'Moved');
});

test('changing a reading twice checks the value the teacher just set, even when returning to the original', async () => {
    for (const last of ['9°C', '6°C']) {
        const ready = cooler();
        const ed = await editor(ready, undefined, [ready]);
        const { change, set } = roleCheck(ed);
        change('recorder', '6°C', '8°C');
        set(2, 'value', '8');
        assert.equal(ed.field('edit-check-note-2').textContent, '');
        ed.ctx.switchRoleInfoLocation(1);
        ed.ctx.switchRoleInfoLocation(0);
        const warning = change('recorder', '8°C', last);
        assert.match(warning, /Actual temperature[\s\S]*still expects 8 °C/);
        ed.ctx.mvConfirm = async msg => { ed.prompts.push(msg); return false; };
        await ed.ctx.saveScenarioToFirebase();
        assert.equal(ed.copy(), undefined);
        assert.match(ed.prompts[0], /blank 3.*8 °C/);
        set(2, 'value', last[0]);
        assert.equal(ed.field('edit-check-note-2').textContent, '');
        const saved = await ed.save();
        assert.equal(saved.locations[0].writingTask.scaffolding.high.answers[2].num.value, Number(last[0]));
        assert.equal(ed.prompts.length, 1);
    }
});

test('a story saved or reset from this form is no change elsewhere, though its answer was lost or late', async () => {
    const ready = readyQuestions();
    const { ctx, field, copy, prompts } = await editor(ready, undefined, [ready]);
    const run = ctx.fakeDb.runTransaction.bind(ctx.fakeDb);
    const twice = async work => { await run(work); return run(work); };
    const late = async work => { await run(work); throw new Error('timeout'); };
    const save = async (name, how) => {
        ctx.fakeDb.runTransaction = how;
        field('edit-name-en').value = name;
        ctx.hubNoteChange(typed('edit-name-en'));
        await ctx.saveScenarioToFirebase();
        assert.equal(copy().name.en, name);
        assert.equal(leaves(ctx), how !== late, name);
    };
    await save('One', twice);
    await save('Two', late);
    await save('Three', run);
    await save('Four', late);
    assert.deepEqual(prompts, []);

    ctx.fakeDb.runTransaction = twice;
    await ctx.resetScenarioChanges();
    assert.equal(copy(), undefined);
    assert.equal(prompts.length, 1, 'only the question whether to go back');
});
