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
        after(el) { this.nextElementSibling = el; }, before() {}, remove() {},
        querySelector: () => element(), querySelectorAll: () => []
    };
}

async function editor(original = scenario(), cloud, ready = []) {
    const fields = {};
    const field = id => fields[id] ||= element();
    const actions = {}, alerts = [], prompts = [];
    const ctx = loadUmd([MV_CORE, 'ar-app/js/scenario-normalize.js', 'ar-app/js/decision-text.js',
        'ar-app/js/pages/hub/controller.js', 'ar-app/js/actions/hub.js'], {
        document: { readyState: 'loading', addEventListener() {}, getElementById: field, createElement: element, querySelectorAll: () => [] },
        setTimeout() {}, clearTimeout() {}, currentTeacher: { uid: 'teacher' },
        MVActions: { define: handlers => Object.assign(actions, handlers) },
        SCENARIOS_DATA: { subject: { scenarios: ready } },
        mvAlert: message => alerts.push(message),
        mvConfirm: async message => { prompts.push(message); return true; },
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 1 } } },
        fakeDb: { runTransaction: async fn => {
            let write;
            const result = await fn({ get: ref => ref.get(), set: (ref, data) => { write = () => ref.set(data); } });
            if (write) await write();
            return result;
        }, collection: () => ({ doc: () => ({
            get: async () => ({ exists: !!cloud, data: () => JSON.parse(JSON.stringify(cloud)) }),
            set: async data => { cloud = ctx.saved = JSON.parse(JSON.stringify(data)); },
            delete: async () => { cloud = ctx.saved = undefined; }
        }) }) }
    });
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
        const { save } = await editor({ id }, { locations });
        const saved = await save();
        locations.forEach((loc, i) => {
            const wt = saved.locations[i].writingTask;
            assert.equal(wt.instruction.en, loc.writingTask.prompt.en);
            assert.equal(wt.scaffolding.low.hints[0].el, loc.writingTask.lowScaffolding.promptQuestions[0].el);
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
    const [dp] = (await save()).decisionPoints;
    assert.equal(new Set(dp.options.map(o => o.id)).size, 3);
    assert.ok(dp.options[2].id);
    ctx.removeEditDecisionOption(0, 1);
    assert.equal((await save()).decisionPoints[0].correctAnswer, 'a');
    assert.equal(alerts.length, 0);
    ctx.removeEditDecisionOption(0, 0);
    assert.equal((await save()).decisionPoints[0].correctAnswer, undefined);
    assert.match(alerts[0], /correct answer/i);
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
