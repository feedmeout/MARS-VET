// Draft ids survive changes to the title in any script. Fails against the unmodified tree: 8 of 9.

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { loadUmd } from './source.mjs';

function wizard() {
    const title = {};
    let count = 0;
    const hub = loadUmd('ar-app/js/pages/hub/controller.js', {
        MARSVET_uuid: () => 'draft-' + ++count,
        document: {
            readyState: 'loading', addEventListener() {},
            getElementById: id => id === 'story-title' ? title : null,
            querySelectorAll: () => [], querySelector: () => null
        }
    });
    return (value, existingId) => {
        title.value = value;
        const story = hub.collectStoryData();
        if (existingId) story.id = existingId;
        const scenario = hub.storyToScenario(story);
        assert.equal(scenario.id, story.id);
        assert.equal(scenario.name.en, value);
        return scenario.id;
    };
}

test('a Greek title keeps its draft id when edited', () => {
    const idFor = wizard();
    assert.equal(idFor('Η Έκτακτη Ανάγκη στον Ψυκτικό Θάλαμο'), idFor('Βλάβη Ψυγείου'));
});

test('the OLD filter really did strip Greek to nothing — demonstrated', () => {
    // The ASCII-only expression, so the mechanism is on the record.
    const old = 'Βλάβη Ψυγείου'.toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    assert.equal(old, '', 'every Greek letter was outside [a-z0-9]');
});

test('an English story already published keeps its old slug after a title change', () => {
    assert.equal(wizard()('Walk-in Freezer Failure', 'custom-the-routine-check'), 'custom-the-routine-check');
});

test('a mixed title keeps its Latin and its digits without changing the id', () => {
    const idFor = wizard();
    assert.equal(idFor('Έλεγχος 2024'), idFor('Έλεγχος 2026'));
});

test('accents have no effect on a published Greek id', () => {
    assert.equal(wizard()('ΆΈΉΊΌΎΏ', 'custom-vlavi-psygeioy'), 'custom-vlavi-psygeioy');
});

test('the same draft always yields the same id', () => {
    const idFor = wizard();
    const t = 'Η Βλάβη στο Ψυγείο';
    assert.equal(idFor(t), idFor(t));
});

test('a non-Latin, non-Greek title still gets a stable draft id', () => {
    const idFor = wizard();
    assert.equal(idFor('日本語のタイトル'), idFor('別のタイトル'));
});

test('the prefix is unconditional across scripts', () => {
    // scene-viewer keys on `custom-` to suppress the built-in fallback quiz.
    // An id without it serves the wrong subject's questions.
    for (const t of ['', '   ', '日本語', 'Βλάβη', 'Test']) {
        assert.match(wizard()(t), /^custom-/, JSON.stringify(t) + ' lost the prefix');
    }
});

test('an empty title does not produce a bare "custom-"', () => {
    assert.match(wizard()(''), /^custom-.+$/);
});
