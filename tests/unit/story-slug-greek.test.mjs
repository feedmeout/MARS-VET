/**
 * A Greek story title slugged to empty, so every publish minted a new
 * scenario and lost the prefix the AR page keys on.
 *
 * `storyToScenario` built the scenario id from the title:
 *
 *     const titleSlug = String(story.meta.title || '')
 *         .toLowerCase()
 *         .normalize('NFD').replace(/[̀-ͯ]/g, '')
 *         .replace(/[^a-z0-9]+/g, '-')       // <- Greek is not [a-z0-9]
 *         ...
 *     id: titleSlug ? `custom-${titleSlug}` : story.id,
 *
 * Greek titles are the NORM here — the Story Creator's own placeholder is
 * Greek — and every Greek letter was stripped, so the slug came out ''. Two
 * consequences, both silent:
 *
 *   1. the id fell back to `story.id`, which is `'story_' + Date.now()` and is
 *      REMINTED on every collectStoryData call. So each publish of the same
 *      story created a brand-new scenario instead of overwriting it, and a
 *      teacher editing their own story accumulated duplicates.
 *
 *   2. the fallback dropped the `custom-` prefix, which scene-viewer uses to
 *      suppress the built-in HVAC fallback quiz — so a Greek-titled tourism
 *      scenario could serve refrigeration questions to a hospitality class.
 *
 * Greek is transliterated before the ASCII filter now, and any other
 * non-Latin script hashes to a stable per-title id rather than a timestamp,
 * so the prefix is unconditional.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const HUB = readFileSync(resolve(repo, 'ar-app', 'hub.html'), 'utf8');

/** The real slug + hash logic, lifted out of storyToScenario and run. */
function lift() {
    const at = HUB.indexOf('function storyToScenario(story) {');
    assert.notEqual(at, -1, 'storyToScenario is gone');
    const end = HUB.indexOf('const subject = window.SubjectsRegistry', at);
    assert.notEqual(end, -1);
    const body = HUB.slice(HUB.indexOf('{', at) + 1, end);
    // eslint-disable-next-line no-new-func
    return new Function('story', body + '\n return { titleSlug, id: `custom-${titleSlug || titleHash()}` };');
}
const idFor = (title) => lift()({ meta: { title } }).id;
const slugFor = (title) => lift()({ meta: { title } }).titleSlug;

test('a Greek title produces a real slug', () => {
    // The finding, in one assertion.
    assert.equal(idFor('Η Έκτακτη Ανάγκη στον Ψυκτικό Θάλαμο'),
        'custom-i-ektakti-anagki-ston-psyktiko-thalamo');
    assert.equal(idFor('Βλάβη Ψυγείου'), 'custom-vlavi-psygeioy');
});

test('the OLD filter really did strip Greek to nothing — demonstrated', () => {
    // The exact pre-fix expression, so the mechanism is on the record.
    const old = 'Βλάβη Ψυγείου'.toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    assert.equal(old, '', 'every Greek letter was outside [a-z0-9]');
});

test('English titles are untouched', () => {
    assert.equal(idFor('The Routine Check'), 'custom-the-routine-check');
    assert.equal(idFor('Walk-in Freezer Failure'), 'custom-walk-in-freezer-failure');
});

test('a mixed title keeps its Latin and its digits', () => {
    assert.equal(idFor('Έλεγχος 2024'), 'custom-elegchos-2024');
});

test('accents are folded, not transliterated twice', () => {
    // Ά/Έ/Ή carry a tonos; NFD strips it before the map runs, so the base
    // letter maps once. A double pass would emit doubled vowels.
    assert.equal(slugFor('ΆΈΉΊΌΎΏ'), 'aeiioyo');
});

test('the same title always yields the same id — the overwrite promise', () => {
    // The promise the timestamp fallback broke: publish twice, get two
    // scenarios.
    const t = 'Η Βλάβη στο Ψυγείο';
    assert.equal(idFor(t), idFor(t));
});

test('a non-Latin, non-Greek title still gets a STABLE id, not a timestamp', () => {
    const a = idFor('日本語のタイトル');
    const b = idFor('日本語のタイトル');
    assert.equal(a, b, 'the same title must not mint two scenarios');
    assert.match(a, /^custom-t[a-z0-9]+$/, 'hashed, and still prefixed');
    assert.notEqual(a, idFor('別のタイトル'), 'different titles must not collide');
});

test('the prefix is unconditional — no path returns story.id', () => {
    // scene-viewer keys on `custom-` to suppress the built-in fallback quiz.
    // An id without it serves the wrong subject's questions.
    for (const t of ['', '   ', '日本語', 'Βλάβη', 'Test']) {
        assert.match(idFor(t), /^custom-/, JSON.stringify(t) + ' lost the prefix');
    }
    const at = HUB.indexOf('function storyToScenario(story) {');
    const body = HUB.slice(at, at + 3000);
    assert.ok(!/id: titleSlug \? `custom-\$\{titleSlug\}` : story\.id/.test(body),
        'the story.id fallback must not come back');
});

test('an empty title does not produce a bare "custom-"', () => {
    assert.notEqual(idFor(''), 'custom-');
    assert.match(idFor(''), /^custom-t/);
});
