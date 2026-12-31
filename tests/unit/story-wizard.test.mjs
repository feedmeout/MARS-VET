// Story Creator with local form controls and an in-memory Firestore. Fails against the unmodified tree: 10 of 10.

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, loadMethod, loadUmd, MV_CORE, repoSource } from './source.mjs';

function control() {
    const fields = new Map();
    return {
        value: '', style: {}, dataset: {}, children: [], options: [{ value: 'first' }],
        set textContent(value) { this.text = value; this.children = []; },
        get textContent() { return this.text; },
        get lastElementChild() { return this.children.at(-1); },
        appendChild(el) { this.children.push(el); },
        insertBefore(el) { this.children.unshift(el); },
        setAttribute() {}, remove() {}, focus() { this.focused = true; }, scrollIntoView() { this.scrolled = true; },
        addEventListener(event, handler) { this[event] = handler; },
        querySelector(key) {
            if (!fields.has(key)) fields.set(key, control());
            return fields.get(key);
        },
        querySelectorAll() { return this.children; }
    };
}

function wizard(storage = new Map(), uid = 'teacher') {
    const body = control();
    const field = id => body.querySelector('#' + id);
    const media = n => body.querySelector(`.scene-media-list[data-scene="${n}"]`);
    const scenes = [control(), control()];
    const chars = field('characters-list');
    const decisions = field('decision-points-list');
    const vocab = field('vocab-list');
    const heard = {};
    const document = {
        body, readyState: 'loading', documentElement: {}, removeEventListener() {},
        addEventListener(event, handler) { (heard[event] ||= []).push(handler); },
        createElement: control,
        getElementById: id => id === 'template-info-banner' || id === 'story-preview-modal' || id === 'story-preview-close'
            ? [...field('story-wizard').children, ...body.children].find(el => el.id === id) : field(id),
        querySelector: key => key === 'title[data-i18n]' ? null : body.querySelector(key),
        querySelectorAll: key => ({
            '.character-card': chars.children,
            '.character-card .char-name': chars.children.map(c => c.querySelector('.char-name')),
            '.scene-card': scenes,
            '.scene-character': scenes.map(s => s.querySelector('.scene-character')),
            '.decision-point': decisions.children,
            '.scene-media-list': [media(1), media(2)],
            '.vocab-item': vocab.children
        })[key] || []
    };
    const docs = new Map(), prompts = [], alerts = [];
    let serial = 0;
    const hub = loadUmd([MV_CORE, 'ar-app/js/hub-i18n.js', 'ar-app/js/decision-text.js', 'ar-app/js/pages/hub/controller.js'], {
        document, setTimeout, clearTimeout, currentTeacher: { uid },
        localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
        MARSVET_uuid: () => 'draft-' + ++serial,
        MARSVET_normalizeScenarioShape: (s) => s,
        SubjectsRegistry: { labelFor: () => 'Subject', get: () => ({ name: { en: 'Subject' } }) },
        mvConfirm: async message => { prompts.push(message); return true; },
        mvAlert: message => alerts.push(message),
        firebase: { firestore: { FieldValue: { serverTimestamp: () => 1 } } },
        store: {
            collection: name => ({ doc: id => {
                assert.equal(name, 'customScenarios');
                return {
                    get: async () => ({ exists: docs.has(id), data: () => docs.get(id) }),
                    set: async value => docs.set(id, JSON.parse(JSON.stringify(value)))
                };
            } }),
            runTransaction: fn => fn({ get: ref => ref.get(), set: (ref, value) => ref.set(value) })
        }
    });
    vm.runInContext('db = store', hub);
    hub.offerStoryScene = async () => {};   // what follows a publish has its own tests (new-subject-path.test.mjs)
    field('story-title').value = 'Cold room!';
    field('story-week').value = '3';
    field('story-specialization').value = 'subject';
    field('scaffold-high').value = 'Note ___';
    scenes[0].querySelector('.scene-location').value = 'First';
    return { hub, field, scenes, chars, decisions, media, vocab, docs, prompts, alerts, storage, heard };
}

test('two drafts with colliding titles publish separately and a repeated publish keeps the draft id', async () => {
    const { hub, field, docs, prompts } = wizard();
    const first = hub.collectStoryData().id;
    await hub.publishStory();
    await hub.publishStory();
    assert.deepEqual([...docs.keys()], ['teacher__' + first]);
    assert.deepEqual(prompts, []);
    hub.showStoryMode('create');
    field('story-title').value = 'Cold room?';
    field('scaffold-high').value = '___';
    hub.document.querySelectorAll('.scene-card')[0].querySelector('.scene-location').value = 'Second';
    await hub.publishStory();
    assert.equal(docs.size, 2);
    assert.equal(docs.get('teacher__' + first).name.en, 'Cold room!');
    assert.deepEqual(prompts, []);
});

test('R2-MV-05: Create New Story asks before discarding a preview or edits to a saved draft', async () => {
    const { hub, field, prompts } = wizard();
    hub.collectStoryData();
    hub.showStoryMode('templates');
    hub.mvConfirm = async message => { prompts.push(message); return false; };
    await hub.showStoryMode('create');
    assert.equal(prompts.length, 1);
    assert.equal(field('story-title').value, 'Cold room!');
    hub.saveStoryDraft();
    field('scaffold-high').value = 'New work';
    hub.mvConfirm = async message => { prompts.push(message); return true; };
    await hub.showStoryMode('create');
    assert.equal(prompts.length, 2);
    assert.equal(field('story-title').value, '');
    assert.equal(field('scaffold-high').value, '');
});

test('changing a published title asks before overwriting and respects cancel', async () => {
    const { hub, field, docs, prompts } = wizard();
    await hub.publishStory();
    const [key] = docs.keys();
    field('story-title').value = 'Cold room?';
    const confirm = hub.mvConfirm;
    hub.mvConfirm = async message => { prompts.push(message); return false; };
    await hub.publishStory();
    assert.match(prompts[0], /Cold room!/);
    assert.equal(docs.get(key).name.en, 'Cold room!');
    hub.mvConfirm = confirm;
    await hub.publishStory();
    assert.equal(docs.get(key).name.en, 'Cold room?');
    assert.equal(docs.size, 1);
});

// Fails with the wizard as it was before the check trimmed the title.
test('a title of spaces is no title: the story is not published with a blank name', async () => {
    const { hub, field, docs, alerts } = wizard();
    field('story-title').value = '   ';
    await hub.publishStory();
    assert.equal(docs.size, 0);
    assert.match(alerts[0], /title/i);
});

test('confirmation applies only to the published title the teacher saw', async () => {
    const { hub, field, docs, prompts } = wizard();
    await hub.publishStory();
    const [key] = docs.keys();
    field('story-title').value = 'New';
    hub.mvConfirm = async message => {
        prompts.push(message);
        docs.set(key, { name: { en: 'Concurrent edit' } });
        return prompts.length === 1;
    };
    await hub.publishStory();
    assert.match(prompts[1], /Concurrent edit/);
    assert.equal(docs.get(key).name.en, 'Concurrent edit');
});

test('a story published again keeps its scenes, and asks before it replaces what was written in the scenario editor', async () => {
    const { hub, scenes, docs, prompts } = wizard();
    const stored = () => [...docs.values()][0];
    hub.SCENARIOS_DATA = { subject: { scenarios: [] } };
    await hub.publishStory();
    const loc = stored().locations[0], point = { id: 'cs__teacher__draft-1__loc_1__h1' };
    loc.customSceneId = 'cs__teacher__draft-1__loc_1';
    loc.content.hotspots = [point];
    scenes[0].querySelector('.scene-narrative').value = 'A better word';
    await hub.publishStory();
    assert.deepEqual(prompts, [], 'nothing but the scene was added since');
    assert.equal(stored().locations[0].content.scenario.en, 'A better word');
    assert.equal(stored().locations[0].customSceneId, 'cs__teacher__draft-1__loc_1', 'the class lost the picture');
    assert.deepEqual(stored().locations[0].content.hotspots, [point]);
    assert.equal(hub.SCENARIOS_DATA.subject.scenarios[0].locations[0].customSceneId, 'cs__teacher__draft-1__loc_1', 'the lists of the hub too');

    // The Greek, written in the scenario editor.
    stored().name.el = 'Ψυκτικός θάλαμος';
    const confirm = hub.mvConfirm;
    hub.mvConfirm = async message => { prompts.push(message); return false; };
    await hub.publishStory();
    assert.equal(prompts.length, 1);
    assert.match(prompts[0], /Cold room!/);
    assert.equal(stored().name.el, 'Ψυκτικός θάλαμος');
    hub.mvConfirm = confirm;
    await hub.publishStory();
    assert.equal(prompts.length, 2, 'asked once, and then it is replaced');
    assert.equal(stored().name.el, '');
    assert.equal(stored().locations[0].customSceneId, 'cs__teacher__draft-1__loc_1');
    await hub.publishStory();
    assert.equal(prompts.length, 2);
});

test('a draft opened again on another day asks only when the published story says something else', async () => {
    const { hub, field, docs, prompts, storage } = wizard();
    field('writing-type').value = 'first';   // a list shows its first choice from the start
    await hub.publishStory();
    hub.saveStoryDraft();
    const [draft] = Object.values(JSON.parse(storage.get('storyDrafts'))), key = 'teacher__' + draft.id;
    docs.get(key).createdAt = 'another day';
    hub.fillStoryWizard();   // another story in between
    for (const [id, text] of [['story-title', 'Hotel'], ['story-week', '3'], ['story-specialization', 'subject'], ['scaffold-high', '___']]) field(id).value = text;
    hub.document.querySelectorAll('.scene-card')[0].querySelector('.scene-location').value = 'Lobby';
    await hub.publishStory();
    assert.equal(docs.size, 2);
    hub.fillStoryWizard(draft);
    await hub.publishStory();
    assert.deepEqual(prompts, []);
    assert.notEqual(docs.get(key).createdAt, 'another day');

    docs.get(key).description.el = 'Μια περιγραφή';
    hub.fillStoryWizard(draft);
    await hub.publishStory();
    assert.equal(prompts.length, 1);
});

test('the start screen shows only owned drafts, and re-saving replaces one entry', () => {
    const { hub, field, storage } = wizard();
    storage.set('storyDrafts', JSON.stringify({
        other: { ownerUid: 'other', meta: { title: 'Private' } },
        legacy: { meta: { title: 'Unknown' } }
    }));
    field('story-title').value = '<em>Test</em>';
    hub.saveStoryDraft();
    hub.saveStoryDraft();
    const saved = JSON.parse(storage.get('storyDrafts'));
    assert.equal(Object.keys(saved).length, 3);
    assert.equal(saved[hub.collectStoryData().id]?.ownerUid, 'teacher');
    hub.clSwitchSubtab('content-editor');
    const rows = field('story-draft-list').children;
    assert.equal(rows.length, 1);
    assert.match(rows[0].innerHTML, /&lt;em&gt;Test/);
    assert.match(rows[0].innerHTML, /Open/);
    assert.match(rows[0].innerHTML, /English only/);
    assert.doesNotMatch(rows[0].innerHTML, /Private|Unknown/);
    hub.currentTeacher.uid = 'other';
    field('story-title').value = '';
    rows[0].querySelector('button').click();
    assert.equal(field('story-title').value, '');
    hub.currentTeacher = null;
    hub.clSwitchSubtab('content-editor');
    assert.equal(field('story-draft-list').children.length, 0);
    const before = storage.get('storyDrafts');
    hub.saveStoryDraft();
    assert.equal(storage.get('storyDrafts'), before);
});

test('Open restores six steps, dynamic rows and guide selections after reload and republishes under the saved id', async () => {
    const { hub, field, chars, scenes, decisions, media, vocab, storage } = wizard();
    await hub.selectTemplate('ripple');
    field('story-week').value = '4';
    for (const name of ['First', 'Second']) {
        hub.addCharacter();
        for (const prop of ['name', 'role', 'description']) chars.lastElementChild.querySelector('.char-' + prop).value = name + prop;
        hub.addDecisionPoint();
        decisions.lastElementChild.querySelector('.decision-location').value = '2';
        decisions.lastElementChild.querySelector('.decision-question').value = name;
        decisions.lastElementChild.querySelector('.decision-options').value = 'one, two';
        hub.addVocabItemNew();
        for (const prop of ['term', 'definition', 'example']) vocab.lastElementChild.querySelector('.vocab-' + prop).value = name + prop;
    }
    hub.goToStep(3);
    scenes.forEach((scene, i) => {
        for (const prop of ['location', 'description', 'narrative']) scene.querySelector('.scene-' + prop).value = prop + i;
        scene.querySelector('.scene-character').value = i ? 'firstname' : 'secondname';
        hub.addMediaItem(i + 1);
        const row = media(i + 1).lastElementChild;
        row.querySelector('.media-url').value = 'https://example.org/file' + i;
        row.querySelector('.media-caption').value = 'caption' + i;
        row.querySelector('.media-type').value = 'video';
    });
    for (const role of ['navigator', 'narrator', 'recorder', 'critic']) field('collab-' + role + '-info').value = role;
    field('writing-type').value = 'service_report';
    for (const id of ['writing-instructions', 'scaffold-high-hints', 'scaffold-low', 'scaffold-low-hints']) field(id).value = id;
    hub.addMediaItem(2);
    media(2).lastElementChild.querySelector('.media-caption').value = 'URL pending';
    hub.addVocabItemNew();
    vocab.lastElementChild.querySelector('.vocab-definition').value = 'Term pending';
    hub.saveStoryDraft();
    const saved = JSON.parse(JSON.stringify(hub.collectStoryData(true)));
    const next = wizard(storage);
    next.hub.addCharacter();
    next.hub.addMediaItem(1);
    next.hub.clSwitchSubtab('content-editor');
    const row = next.field('story-draft-list').children[0];
    assert.ok(row);
    row.querySelector('button').click();
    next.hub.goToStep(3);
    assert.deepEqual(JSON.parse(JSON.stringify(next.hub.collectStoryData(true))), saved);
    assert.equal(next.hub.currentTemplate.week, 5);
    assert.equal(next.media(2).lastElementChild.querySelector('.media-caption').value, 'URL pending');
    assert.equal(next.vocab.lastElementChild.querySelector('.vocab-definition').value, 'Term pending');
    next.field('story-title').value = 'Revision';
    next.hub.saveStoryDraft();
    assert.deepEqual(Object.keys(JSON.parse(storage.get('storyDrafts'))), [saved.id]);
    await next.hub.publishStory();
    assert.equal(next.docs.get('teacher__' + saved.id).name.en, 'Revision');
});

test('full writing help needs a ___ blank in the Challenges tab, while light help accepts an empty template', async () => {
    const { hub, field, alerts, docs } = wizard();
    for (const template of ['', 'Notes __']) {
        field('scaffold-high').value = template;
        await hub.publishStory();
        assert.equal(docs.size, 0);
        assert.match(alerts.at(-1), /___/);
        assert.equal(field('step-5').style.display, 'block');
    }
    field('story-week').value = '4';
    field('scaffold-high').value = '';
    field('writing-instructions').value = 'Report what you found.';
    await hub.publishStory();
    assert.equal(docs.size, 1);
    hub.ResearchConfig = { getScaffoldingLevel: () => 'HIGH' };
    await hub.publishStory();
    assert.match(alerts.at(-1), /___/);
});

/**
 * From week 4 on there is no form, so without an instruction the students met
 * an empty writing task. In weeks 1 to 3 the form says what to write. Fails
 * against the unmodified tree: 1 of 1.
 */
test('from week 4 on, a story whose writing task has no instructions is not published', async () => {
    const { hub, field, alerts, docs } = wizard();
    for (const text of ['', '  \n']) {
        field('story-week').value = '4';
        field('writing-instructions').value = text;
        await hub.publishStory();
        assert.equal(docs.size, 0);
        assert.match(alerts.at(-1), /The writing task has no instructions.*“Challenges” tab/);
        assert.equal(field('step-5').style.display, 'block');
        assert.ok(field('writing-instructions').focused);
    }
    field('story-week').value = '3';
    await hub.publishStory();
    assert.equal(docs.size, 1, 'the form of week 3 is enough');
    field('story-week').value = '4';
    field('writing-instructions').value = 'Report what you found.';
    await hub.publishStory();
    assert.equal([...docs.values()][0].week, 4);
});

test('a picture students would not see is not published: the teacher is told its address and shown the tab', async () => {
    const { hub, field, media, alerts, docs } = wizard();
    hub.addMediaItem(1);
    const row = media(1).lastElementChild;
    const refused = [['image', 'photo.jpg'], ['image', 'http://example.org/a.jpg'], ['diagram', 'http://example.org/a.png'],
        ['video', 'clip.mp4'], ['document', 'C:\\notes.pdf'], ['image', 'https://'], ['image', '$& photo']];
    for (const [type, url] of refused) {
        row.querySelector('.media-type').value = type;
        row.querySelector('.media-url').value = url;
        alerts.length = 0;
        await hub.publishStory();
        assert.equal(docs.size, 0, `${type} ${url}`);
        assert.ok(alerts.at(-1).includes(`“${url}”`), `${type} ${url}: ${alerts.at(-1)}`);
        assert.equal(field('step-6').style.display, 'block');
    }
    const shown = [['image', 'https://example.org/my photo.jpg'], ['diagram', 'HTTPS://example.org/a.png'],
        ['video', 'http://example.org/clip'], ['document', 'https://example.org/notes.pdf'], ['image', '']];
    for (const [type, url] of shown) {
        docs.clear();
        alerts.length = 0;
        row.querySelector('.media-type').value = type;
        row.querySelector('.media-url').value = url;
        await hub.publishStory();
        assert.equal(docs.size, 1, `${type} ${url}: ${alerts.at(-1)}`);
        assert.deepEqual(Array.from([...docs.values()][0].locations[0].arObjects, m => m.url), url ? [url] : []);
    }
});

test('Next and Previous open a tab at its top, on its heading', () => {
    const { hub, field } = wizard();
    const tabs = hub.document.querySelector('#story-wizard .ce-steps');
    for (const [move, step] of [[hub.nextStep, 2], [hub.nextStep, 3], [hub.previousStep, 2]]) {
        const heading = hub.document.querySelector(`#step-${step} h3`);
        tabs.scrolled = heading.focused = false;
        move();
        assert.equal(field('step-' + step).style.display, 'block');
        assert.ok(tabs.scrolled, 'the page stays at the foot of the tab, where Next was pressed');
        assert.ok(heading.focused && heading.tabIndex === -1, 'a screen reader does not hear the new tab');
    }
});

test('the dialogue guide matches the selected character, including a non-ASCII fallback id', () => {
    const { hub, chars, scenes } = wizard();
    const speaker = loadMethod(repoSource('ar-app/js/dialogue-system.js'), '_guideSpeaker', { window: {} });
    for (const name of ['First', '  A. Guide  ', 'Άννα']) {
        hub.addCharacter();
        chars.lastElementChild.querySelector('.char-name').value = name;
    }
    hub.goToStep(3);
    const select = scenes[0].querySelector('.scene-character');
    for (const [index, id] of [[1, 'a_guide'], [2, 'char_3']]) {
        assert.equal(select.children[index].value, id);
        select.value = id;
        const scenario = hub.storyToScenario(hub.collectStoryData());
        const _guide = { characters: scenario.characters, locationCharacterId: scenario.locations[0].characterId };
        assert.equal(speaker.call({ _guide, resolveAvatarGlyph() {} }).name, scenario.characters[index].name);
    }
});

test('a character card left blank does not reach the students', () => {
    const { hub, chars } = wizard();
    hub.addCharacter();
    hub.addCharacter();
    chars.lastElementChild.querySelector('.char-name').value = 'Maria';
    assert.deepEqual(Array.from(hub.storyToScenario(hub.collectStoryData()).characters, c => c.name), ['Maria']);
});

test('MV-X-31: colliding guide names keep distinct selections through rename, draft reload and publish', async () => {
    const { hub, chars, scenes, storage } = wizard();
    for (const name of ['Ana Maria', 'Ana-Maria', 'Ana Maria']) {
        hub.addCharacter();
        chars.lastElementChild.querySelector('.char-name').value = name;
    }
    hub.goToStep(3);
    const select = scenes[0].querySelector('.scene-character');
    const ids = select.children.map(option => option.value);
    assert.deepEqual(ids, ['ana_maria', 'ana_maria_2', 'ana_maria_3']);
    select.value = ids[1];
    chars.children[1].querySelector('.char-name').value = 'Guide';
    hub.saveStoryDraft();
    const next = wizard(storage);
    next.hub.clSwitchSubtab('content-editor');
    next.field('story-draft-list').children[0].querySelector('button').click();
    assert.equal(next.scenes[0].querySelector('.scene-character').children[1].value, ids[1]);
    await next.hub.publishStory();
    const [story] = next.docs.values();
    assert.deepEqual(Array.from(story.characters, c => c.id), ids);
    const _guide = { characters: story.characters, locationCharacterId: story.locations[0].characterId };
    const speaker = loadMethod(repoSource('ar-app/js/dialogue-system.js'), '_guideSpeaker', { window: {} });
    assert.equal(speaker.call({ _guide, resolveAvatarGlyph() {} }).name, 'Guide');
});

test('templates promise no scene count, and the banner plans both stations, the writing and the language', async () => {
    const { hub, prompts } = wizard();
    for (const id of ['guided-protocol', 'reconstruction', 'parallel-worlds', 'inheritance', 'ripple', 'confluence']) {
        await hub.selectTemplate(id);
        assert.doesNotMatch(prompts.at(-1), /Scenes:/);
        assert.match(hub.document.getElementById('template-info-banner').innerHTML,
            /Location 1:<\/strong> \w.*Location 2:<\/strong> \w.*Writing task:<\/strong> \w[^]*Key Language Focus:<\/strong> \w/, id);
    }
});

test('the publish step and story preview card share the bilingual English-only notice', () => {
    const { hub, storage } = wizard();
    const opener = control();
    hub.document.activeElement = opener;
    hub.previewFullStory();
    const card = hub.document.getElementById('story-wizard').children[0];
    assert.ok(card && card.scrolled);
    const close = card.querySelector('#story-preview-close');
    assert.ok(close.focused);
    const preview = card.innerHTML;
    close.click();
    assert.ok(opener.focused);
    assert.match(preview, /English only/);
    const html = hubSource();
    const publish = html.slice(html.indexOf('id="step-6"'), html.indexOf('data-on-click="publishStory()"'));
    assert.match(publish, /data-i18n="hub.ce.englishOnly"/);
    storage.set('marsvet_language', 'el');
    hub.previewFullStory();
    assert.match(hub.document.getElementById('story-wizard').children[0].innerHTML, /μόνο στα αγγλικά/);
});

test('the published story card shows the notice for wizard stories and clears it for built-ins', async () => {
    const { hub, field } = wizard();
    for (const name of ['renderEditCharactersList', 'renderEditScenesList', 'renderEditCollaboration',
        'renderEditWritingTask', 'renderARImagesList', 'renderVocabEditList', 'goToEditTab',
        'trackEditTranslation', 'populateWritingLocationSelector']) hub[name] = () => {};
    const scenario = hub.storyToScenario(hub.collectStoryData());
    field('edit-scenario-select').value = JSON.stringify({ scenario });
    await hub.loadScenarioForEdit();
    assert.equal(field('edit-story-english-only').hidden, false);
    field('edit-scenario-select').value = JSON.stringify({ scenario: { id: 'built-in', name: { en: 'Example' } } });
    await hub.loadScenarioForEdit();
    assert.equal(field('edit-story-english-only').hidden, true);
});

test('the second card keeps its own media and questions when it is the only filled station', async () => {
    const { hub, media, scenes, decisions, docs } = wizard();
    scenes[0].querySelector('.scene-location').value = '';
    scenes[1].querySelector('.scene-location').value = 'Plant room';
    hub.addMediaItem(2);
    media(2).lastElementChild.querySelector('.media-url').value = 'https://example.org/dial.jpg';
    hub.addDecisionPoint();
    decisions.lastElementChild.querySelector('.decision-location').value = '2';
    decisions.lastElementChild.querySelector('.decision-question').value = 'Is the dial red?';
    decisions.lastElementChild.querySelector('.decision-options').value = 'Yes, No';
    await hub.publishStory();
    const [story] = docs.values();
    assert.equal(story.locations.length, 1);
    assert.equal(story.locations[0].arObjects[0]?.url, 'https://example.org/dial.jpg');
    assert.equal(story.locations[0].id, story.decisionPoints[0].location);
    assert.equal(story.locations[0].id, 'loc_2');
    assert.equal(story.locations[0].order, 1);
    assert.ok(story.locations[0].writingTask);
});

for (const item of ['media', 'question']) {
    test('before publishing, point out ' + item + ' assigned to an empty station', async () => {
        const { hub, media, scenes, decisions, docs, alerts, field } = wizard();
        if (item === 'media') {
            hub.addMediaItem(2);
            media(2).lastElementChild.querySelector('.media-url').value = 'https://example.org/dial.jpg';
        } else {
            hub.addDecisionPoint();
            decisions.lastElementChild.querySelector('.decision-location').value = '2';
            decisions.lastElementChild.querySelector('.decision-question').value = 'Is the dial red?';
            decisions.lastElementChild.querySelector('.decision-options').value = 'Yes, No';
        }
        await hub.publishStory();
        assert.equal(docs.size, 0);
        assert.match(alerts[0], /station 2/i);
        assert.equal(field('step-3').style.display, 'block');
        scenes[1].querySelector('.scene-location').value = 'Plant room';
        await hub.publishStory();
        assert.equal(docs.size, 1);
    });
}

test('clearing a station in the wizard cannot hide a published picture from the class and its author', async () => {
    const { hub, scenes, docs, alerts } = wizard();
    scenes[1].querySelector('.scene-location').value = 'Plant room';
    await hub.publishStory();
    const [key] = docs.keys();
    docs.get(key).locations[1].customSceneId = 'cs__teacher__draft-1__loc_2';
    docs.get(key).locations[1].content.hotspots = [{ id: 'cs__teacher__draft-1__loc_2__h1' }];
    let asked = 0;
    hub.mvConfirm = async () => ++asked <= 1;
    scenes[1].querySelector('.scene-location').value = '';
    await hub.publishStory();
    assert.equal(docs.get(key).locations[1]?.customSceneId, 'cs__teacher__draft-1__loc_2');
    assert.match(alerts[0], /Plant room.*Scene Builder/);
    delete docs.get(key).locations[1].customSceneId;
    docs.get(key).locations[1].content.hotspots = [];
    await hub.publishStory();
    assert.equal(docs.get(key).locations.length, 1);
});

test('Open reads the draft as last saved, even when its row predates another tab’s edits', async () => {
    const { hub, field, storage } = wizard();
    hub.saveStoryDraft();
    const next = wizard(storage);
    next.hub.renderStoryDrafts();
    const open = next.field('story-draft-list').children[0].querySelector('button');
    field('story-title').value = 'Newer title';
    hub.saveStoryDraft();
    await open.click();
    assert.equal(next.field('story-title').value, 'Newer title');
});

test('a stale draft save confirms only the changes the other tab had made when the question opened', async () => {
    const { hub, field, storage } = wizard();
    hub.saveStoryDraft();
    const other = wizard(storage);
    other.hub.renderStoryDrafts();
    await other.field('story-draft-list').children[0].querySelector('button').click();
    other.field('story-title').value = 'My revision';
    const savedTitle = () => Object.values(JSON.parse(storage.get('storyDrafts')))[0].meta.title;
    field('story-title').value = 'A newer revision';
    hub.saveStoryDraft();
    other.hub.mvConfirm = async message => {
        other.prompts.push(message);
        if (other.prompts.length === 1) {
            field('story-title').value = 'One more revision';
            hub.saveStoryDraft();
            return true;
        }
        return false;
    };
    await other.hub.saveStoryDraft();
    assert.equal(other.prompts.length, 2);
    assert.equal(savedTitle(), 'One more revision');
    assert.equal(other.field('story-title').value, 'My revision');
    assert.equal(vm.runInContext('storyUnsaved()', other.hub), true);
    other.hub.mvConfirm = async () => true;
    await other.hub.saveStoryDraft();
    assert.equal(savedTitle(), 'My revision');
    assert.equal(vm.runInContext('storyUnsaved()', other.hub), false);
});

test('a full device keeps the last draft and the new words in the form, with a way to retry', async () => {
    const { hub, field, alerts, storage } = wizard();
    await hub.saveStoryDraft();
    const before = storage.get('storyDrafts');
    const write = hub.localStorage.setItem;
    hub.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    field('story-title').value = 'My unsaved revision';
    alerts.length = 0;
    await hub.saveStoryDraft();
    assert.match(alerts[0], /could not save.*tab open/i);
    assert.equal(storage.get('storyDrafts'), before);
    assert.equal(field('story-title').value, 'My unsaved revision');
    assert.equal(vm.runInContext('storyUnsaved()', hub), true);
    hub.localStorage.setItem = write;
    await hub.saveStoryDraft();
    assert.equal(vm.runInContext('storyUnsaved()', hub), false);
    assert.equal(Object.values(JSON.parse(storage.get('storyDrafts')))[0].meta.title, 'My unsaved revision');
});

test('if the list cannot be read, saving a new draft cannot wipe the other drafts on this device', async () => {
    const { hub, storage, alerts } = wizard();
    const original = JSON.stringify({ first: { id: 'first', ownerUid: 'teacher', meta: { title: 'First' } } });
    storage.set('storyDrafts', original);
    hub.localStorage.getItem = () => { throw new Error('storage unavailable'); };
    await hub.saveStoryDraft();
    assert.equal(storage.get('storyDrafts'), original);
    assert.match(alerts[0], /could not save.*tab open/i);
});

test('moving a published story to another subject removes its older version from lesson and picture lists', async () => {
    const { hub, field, docs } = wizard();
    const shared = { id: 'week0', name: { en: 'Practice' } };
    hub.SCENARIOS_DATA = { subject: { scenarios: [shared] }, second: { scenarios: [shared] } };
    await hub.publishStory();
    const [key] = docs.keys();
    const id = docs.get(key).id;
    field('story-specialization').value = 'second';
    field('story-title').value = 'Hotel kitchen';
    await hub.publishStory();
    assert.equal(docs.get(key).specialization, 'second');
    assert.equal(hub.sbFindScenario(id).name.en, 'Hotel kitchen');
    assert.equal(hub.subjectStories('subject').length, 0);
    assert.equal(hub.subjectStories('second').length, 1);
    assert.deepEqual(hub.SCENARIOS_DATA.subject.scenarios, [shared]);
    assert.equal(hub.SCENARIOS_DATA.second.scenarios[0], shared);
});

test('Write its first story cannot silently move an unpreviewed story into the selected subject', async () => {
    const { hub, field, prompts } = wizard();
    const select = field('story-specialization');
    select.options = [{ value: 'subject' }, { value: 'new-subject' }];
    hub.hubNoteChange({ type: 'input', target: {
        closest: key => key === '#story-wizard', matches: () => true, value: 'Cold room!'
    } });
    hub.mvConfirm = async msg => { prompts.push(msg); return false; };
    await hub.startStoryFor('new-subject');
    assert.equal(prompts.length, 1);
    assert.equal(select.value, 'subject');
    assert.equal(field('story-title').value, 'Cold room!');
    hub.mvConfirm = async () => true;
    await hub.startStoryFor('new-subject');
    assert.equal(select.value, 'new-subject');
    assert.equal(field('story-title').value, '');
});

test('visiting Create new subject from a story does not move it to the first subject in the menu', () => {
    const { hub, field } = wizard();
    const select = field('story-specialization');
    select.id = 'story-specialization';
    select.options = [{ value: 'first' }, { value: 'tourism' }, { value: '__create__' }];
    Object.defineProperty(select, 'selectedIndex', { set(i) { this.value = this.options[i].value; } });
    hub.clSwitchSubtab = () => {};
    hub.openSubjectEditor = () => {};
    select.value = 'tourism';
    hub.handleOtherOption(select, 'story-specialization-other');
    select.value = '__create__';
    hub.handleOtherOption(select, 'story-specialization-other');
    assert.equal(hub.collectStoryData().meta.specialization, 'tourism');
});

function subjectMenu(hub, field) {
    const select = field('story-specialization');
    let items = [{ value: 'first' }], picked = 0;
    Object.defineProperties(select, {
        options: { get: () => items },
        value: { get: () => items[picked]?.value || '', set: id => { picked = items.findIndex(item => item.value === id); } },
        innerHTML: { set: () => { items = []; picked = -1; } }
    });
    select.appendChild = option => { items.push(option); if (picked < 0 && !option.disabled) picked = items.length - 1; };
    select.querySelector = query => items.find(o => query.includes('"' + o.value + '"'));
    hub.CSS = { escape: id => id };
    hub.SubjectsRegistry.list = () => [{ id: 'first' }];
    hub.SubjectsRegistry.get = id => hub.SubjectsRegistry.list().find(s => s.id === id);
    return select;
}

test('a saved draft opened before its subject loads retains the correct subject when the list arrives', async () => {
    const { hub, field, docs } = wizard();
    const draft = hub.collectStoryData(true);
    const select = subjectMenu(hub, field);
    hub.fillStoryWizard(draft);
    assert.equal(hub.collectStoryData().meta.specialization, 'subject');
    hub.SubjectsRegistry.list = () => [{ id: 'first' }, { id: 'subject', name: { en: 'My subject' } }];
    hub.populateSpecializationDropdown();
    assert.equal(select.value, 'subject');
    await hub.publishStory();
    assert.equal([...docs.values()][0].specialization, 'subject');
});

test('removing the selected subject while writing cannot silently publish the story to the first subject', async () => {
    const { hub, field, docs, alerts } = wizard();
    const select = subjectMenu(hub, field);
    select.appendChild({ value: 'subject' });
    select.value = 'subject';
    hub.populateSpecializationDropdown();
    assert.equal(hub.collectStoryData().meta.specialization, 'subject');
    await hub.publishStory();
    assert.equal(docs.size, 0);
    assert.match(alerts[0], /pick a subject/i);
});

test('reopening an older draft in the same tab cannot undo a published revision with the same title', async () => {
    const { hub, field, scenes, prompts, docs } = wizard();
    field('writing-type').value = 'first';
    await hub.saveStoryDraft();
    scenes[0].querySelector('.scene-narrative').value = 'The compressor stopped at noon.';
    await hub.publishStory();
    await field('story-draft-list').children[0].querySelector('button').click();
    assert.equal(scenes[0].querySelector('.scene-narrative').value, '');
    hub.mvConfirm = async message => { prompts.push(message); return false; };
    await hub.publishStory();
    assert.equal(prompts.length, 1);
    assert.equal([...docs.values()][0].locations[0].content.scenario.en, 'The compressor stopped at noon.');
});

function holdPublish(hub) {
    const run = hub.store.runTransaction;
    const offers = [];
    hub.offerStoryScene = id => offers.push(id);
    let release, calls = 0;
    const wait = new Promise(ok => { release = ok; });
    hub.store.runTransaction = async work => { calls++; await wait; return run(work); };
    return { release, offers, calls: () => calls };
}

test('a late Publish does not open a scene or dirty another saved draft', async () => {
    const { hub, field, docs } = wizard();
    const held = holdPublish(hub);
    const publishing = hub.publishStory();
    hub.fillStoryWizard();
    field('story-title').value = 'Another story';
    await hub.saveStoryDraft();
    held.release();
    await publishing;
    assert.equal([...docs.values()][0].name.en, 'Cold room!');
    assert.deepEqual(held.offers, []);
    assert.equal(vm.runInContext('storyUnsaved()', hub), false);
    assert.equal(field('story-title').value, 'Another story');
});

test('a delayed Publish leaves the newer local draft saved and names the earlier version', async () => {
    const { hub, field, docs, alerts } = wizard();
    const held = holdPublish(hub);
    const publishing = hub.publishStory();
    field('story-title').value = 'A newer revision';
    await hub.saveStoryDraft();
    held.release();
    await publishing;
    assert.equal([...docs.values()][0].name.en, 'Cold room!');
    assert.equal(vm.runInContext('storyUnsaved()', hub), false);
    assert.deepEqual(held.offers, []);
    assert.match(alerts[alerts.length - 1], /Cold room!.*publish again/i);
});

test('two Publish clicks share one pending write and one offer to make its scene', async () => {
    const { hub } = wizard();
    await hub.saveStoryDraft();
    const held = holdPublish(hub);
    const pending = Promise.all([hub.publishStory(), hub.publishStory()]);
    const calls = held.calls();
    const warned = hub.hubUnsaved().length;
    held.release();
    await pending;
    assert.equal(calls, 1);
    assert.ok(warned);
    assert.equal(held.offers.length, 1);
    assert.equal(hub.hubUnsaved().length, 0);
});

test('a story published once is no older version to replace, though the answer was lost on the way', async () => {
    const { hub, field, docs, prompts } = wizard();
    const run = hub.store.runTransaction;
    hub.offerStoryScene = () => {};
    hub.store.runTransaction = async work => { await run(work); return run(work); };
    await hub.publishStory();
    field('story-title').value = 'Cold room, second edition';
    await hub.publishStory();
    assert.equal([...docs.values()][0].name.en, 'Cold room, second edition');
    assert.equal(prompts.length, 1, 'the new title is asked about once');
});

/**
 * A question typed without its options. The phones leave such a question out
 * and the printed set prints it, so it was published as "done" and no student
 * with a phone ever met it.
 * Fails against the unmodified tree: 1 of 1.
 */
test('a question without options, or options without a question, is named before the story is published', async () => {
    const { hub, decisions, docs, alerts } = wizard();
    const ask = (question, options) => {
        hub.addDecisionPoint();
        decisions.lastElementChild.querySelector('.decision-question').value = question;
        decisions.lastElementChild.querySelector('.decision-options').value = options;
        decisions.lastElementChild.querySelector('.decision-location').value = '1';
        return decisions.lastElementChild;
    };
    ask('', '');   // a row left blank is no question
    const row = ask('Who calls the owner?', ' , ');
    await hub.publishStory();
    assert.equal(docs.size, 0);
    assert.deepEqual(alerts.splice(0), ['Question 2 is not finished. Write the question and its options, or remove it.']);
    row.querySelector('.decision-question').value = '';
    row.querySelector('.decision-options').value = 'The team, Maria';
    await hub.publishStory();
    assert.equal(docs.size, 0);
    assert.match(alerts.splice(0)[0], /^Question 2 is not finished/);
    row.querySelector('.decision-question').value = 'Who calls the owner?';
    await hub.publishStory();
    const [story] = docs.values();
    assert.deepEqual(story.decisionPoints.map(dp => [dp.question.en, dp.options.map(o => o.text.en)]),
        [['Who calls the owner?', ['The team', 'Maria']]]);
});

/**
 * A Greek teacher writes "2,5 bar". The options and the hints are separated
 * with commas, so the students chose between "2" and "5 bar".
 * Fails against the unmodified tree: 1 of 1.
 */
test('the comma of a decimal number does not cut an option or a hint in two', async () => {
    const { hub, field, decisions, docs } = wizard();
    hub.addDecisionPoint();
    decisions.lastElementChild.querySelector('.decision-question').value = 'What should the gauge read?';
    decisions.lastElementChild.querySelector('.decision-options').value = '2,5 bar, 3 bar,About 4,25 bar';
    decisions.lastElementChild.querySelector('.decision-location').value = '1';
    field('scaffold-high-hints').value = '2,5 bar, gauge';
    await hub.publishStory();
    const [story] = docs.values();
    assert.deepEqual(story.decisionPoints[0].options.map(o => o.text.en), ['2,5 bar', '3 bar', 'About 4,25 bar']);
    assert.match(JSON.stringify(story), /"2,5 bar","gauge"|"en":"2,5 bar"[^\]]*"en":"gauge"/);
});

/**
 * The rule for the decimal comma took every comma before a digit for one:
 * "5 bar,10 bar,15 bar", typed without spaces, went out as a question with a
 * single option.
 * Fails against the unmodified tree: 2 of 2.
 */
test('options typed without spaces are a list, whatever they begin with', async () => {
    for (const [typed, options] of [
        ['5 bar,10 bar,15 bar', ['5 bar', '10 bar', '15 bar']],
        ['1,2,3', ['1', '2', '3']],
        ['2,5 bar,3 bar', ['2,5 bar', '3 bar']],
    ]) {
        const { hub, decisions, docs } = wizard();
        hub.addDecisionPoint();
        decisions.lastElementChild.querySelector('.decision-question').value = 'What should the gauge read?';
        decisions.lastElementChild.querySelector('.decision-options').value = typed;
        decisions.lastElementChild.querySelector('.decision-location').value = '1';
        await hub.publishStory();
        const [story] = docs.values();
        assert.deepEqual(story.decisionPoints[0].options.map(o => o.text.en), options, typed);
    }
});

test('a question with a single option is named before the story is published', async () => {
    const { hub, decisions, docs, alerts } = wizard();
    hub.addDecisionPoint();
    decisions.lastElementChild.querySelector('.decision-question').value = 'What should the gauge read?';
    decisions.lastElementChild.querySelector('.decision-options').value = '10,20';
    decisions.lastElementChild.querySelector('.decision-location').value = '1';
    await hub.publishStory();
    assert.equal(docs.size, 0);
    assert.match(alerts[0], /^Question 1 is not finished/);
});

/**
 * The language changed while "Edit Existing" or the templates stood in front of
 * the form: a template opens the form as it was, and its button stayed in the
 * language before.
 * Fails against the unmodified tree: 1 of 1.
 */
test('the form\'s Next button follows a language changed while the form was hidden', async () => {
    const { hub, field, heard } = wizard();
    let lang = 'en';
    hub.i18nT = (key, fallback) => hub.HubI18n.map[key]?.[lang] || fallback;
    hub.goToStep(1);
    assert.equal(field('btn-next').textContent, 'Next: Characters →');
    await hub.showStoryMode('templates');
    lang = 'el';
    heard['marsvet-language-changed'].forEach((follow) => { try { follow(); } catch (_) { /* other panels are not drawn here */ } });
    await hub.selectTemplate('confluence');
    assert.equal(field('btn-next').textContent, 'Επόμενο: Χαρακτήρες →');
});
