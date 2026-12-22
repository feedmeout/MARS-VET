/**
 * The New class form picks no subject in advance.
 *
 * A class keeps the subject it starts with. A form that opens on HVAC gives a
 * teacher of another subject an HVAC class at one press of Create class, with no
 * way back but deleting it.
 *
 *  1. With several subjects on offer, none is picked when the form is drawn or
 *     opened; a single one is, as there is nothing to pick.
 *  2. Create class without a subject says so, puts the focus on the first subject
 *     and saves nothing; with one, the class is saved with it.
 *  3. What the form says stands under the field it is about: the form is longer
 *     than most screens, and the focus goes to that field.
 *
 * Opened for a subject (openClassFor), the form still has that subject picked:
 * new-subject-path.test.mjs.
 *
 * Run via:  cd tests && npm run test:unit
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { hubSource, fn, loadFn } from './source.mjs';

const HUB = hubSource();
const noop = () => {};

test('1. several subjects: none is picked when the form is drawn or opened', () => {
    const host = {};
    loadFn(HUB, 'mcV2RenderTrackOptions', {
        window: { SubjectsRegistry: true }, HubI18n: { getLanguage: () => 'en', apply: noop },
        SubjectsRegistry: { list: () => [{ id: 'hvac-refrigeration', name: { en: 'HVAC' } }, { id: 'tourism', name: { en: 'Tourism' } }, { id: 'lab', name: { en: 'Lab' } }] },
        document: { getElementById: () => host }, mcV2Escape: String,
    })();
    assert.deepEqual([...host.innerHTML.matchAll(/value="([^"]*)"/g)].map((m) => m[1]), ['hvac', 'tourism', 'lab']);
    assert.doesNotMatch(host.innerHTML, /\bchecked\b/);
    const box = HUB.slice(HUB.indexOf('<div id="mc-v2-track-options"'), HUB.indexOf('data-i18n="hub.mc.modal.track.keep"'));
    assert.match(box, /name="mc-v2-track"/, 'the page’s own list, before it is drawn again');
    assert.doesNotMatch(box, /\bchecked\b/);

    const open = (values) => {
        const radios = values.map((value) => ({ value, checked: value === 'hvac' }));
        const ctx = {
            document: {
                getElementById: (id) => (id === 'mc-v2-create-class-modal' ? { style: {} } : null),
                getElementsByName: (name) => (name === 'mc-v2-track' ? radios : []),
            },
            mcV2RenderTrackOptions: noop, mcV2SyncNewClassLocks: noop, mcV2SetCreateClassError: noop, window: {},
        };
        vm.runInNewContext('var mcV2NewClassOwnChoice;' + fn(HUB, 'mcV2OpenCreateClassModal') + '\nmcV2OpenCreateClassModal();', ctx);
        return radios.filter((r) => r.checked).map((r) => r.value);
    };
    assert.deepEqual(open(['hvac', 'tourism', 'lab']), []);
    assert.deepEqual(open(['tourism']), ['tourism'], 'a single subject leaves nothing to pick');
});

/** Press Create class with a name and the subject given. */
async function create(track, name = 'Lab A') {
    const saved = [], errors = [], fieldsSaid = [], first = { focus() { this.focused = true; } };
    const field = (value) => ({ value, focus: noop });
    const fields = { 'mc-v2-new-name': field(name), 'mc-v2-new-week': field('1'), 'mc-v2-track-options': {} };
    await loadFn(HUB, 'mcV2SubmitCreateClass', {
        document: { getElementById: (id) => fields[id] || null, getElementsByName: () => [first], querySelectorAll: () => [] },
        mcV2GetSelectedRadio: (name) => (name === 'mc-v2-track' ? track : ''),
        mcV2SetCreateClassError: (m, at) => { if (m) { errors.push(m); fieldsSaid.push(Object.keys(fields).find((id) => fields[id] === at)); } }, hubT: (_key, text) => text,
        getClasses: () => [], saveClasses: (list) => saved.push(...list), mcResearchModeOn: () => false,
        mcValidDeliberationSeconds: () => true, mcValidLeaderboardWeights: () => true, CONDITION_LABELS: {},
        mcV2CloseCreateClassModal: noop, mcRenderClassList: noop, mcRenderDetailHeader: noop, mcActiveSubtab: null,
        mcV2ApplyMode: noop, mcV2RenderClassScreen: noop, setTimeout: noop, window: {}, currentSession: null,
        SESSION_STATES: { ACTIVE: 'active' }, console: { warn: noop, error: noop, log: noop },
    })();
    return { saved, errors, under: fieldsSaid, focused: !!first.focused };
}

test('2. Create class asks for the subject before it saves anything', async () => {
    const without = await create('');
    assert.deepEqual(without.saved, []);
    assert.deepEqual(without.errors, ['Choose a subject.']);
    assert.ok(without.focused, 'the focus goes to the first subject');
    const picked = await create('lab');
    assert.deepEqual(picked.errors, []);
    assert.deepEqual(picked.saved.map((c) => [c.name, c.track]), [['Lab A', 'lab']]);
});

test('3. the message stands under its field', async () => {
    assert.deepEqual((await create('')).under, ['mc-v2-track-options']);
    assert.deepEqual((await create('lab', '')).under, ['mc-v2-new-name']);
    assert.deepEqual((await create('lab', 'Default Class')).under, ['mc-v2-new-name']);
    const box = { style: {} }, field = { after(el) { this.next = el; } };
    const say = loadFn(HUB, 'mcV2SetCreateClassError', { document: { getElementById: () => box } });
    say('Choose a subject.', field);
    assert.equal(field.next, box);
    assert.equal(box.style.display, 'block');
    say('');
    assert.equal(box.style.display, 'none');
});
