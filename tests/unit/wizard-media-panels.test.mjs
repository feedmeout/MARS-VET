/**
 * "Scene 3 Media" was a dead input.
 *
 * Step 6 of the Create New Story wizard offered three media panels. The
 * wizard can only ever produce TWO scenes: step 3 ships exactly two
 * `.scene-card` blocks, its own intro says "Define the 2 physical
 * locations", and there is no add-scene path anywhere in the file.
 *
 * `collectStoryData()` still gathered media rows for scenes 1..3, but
 * `storyToScenario()` attaches media with
 * `story.media.filter(m => m.scene === idx + 1)` over the (at most two)
 * locations, and the returned scenario has no root media field. So a teacher
 * who added AR images or videos under "Scene 3 Media" — a panel that sits
 * directly below Scene 1 and Scene 2 and looks identical — had them silently
 * dropped from the preview, the exported JSON and the published scenario.
 * `previewFullStory` shows no media at all, so nothing ever told them.
 *
 * That is precisely what docs/OPERATIONS.md forbids: "No dead code presented
 * as live." The panel, its collection loop entry and its now-unused i18n key
 * are gone.
 *
 * The pin is written as a CONSISTENCY rule rather than the literal number 2,
 * so it keeps holding if the wizard ever grows a real third scene: the media
 * panels, the collection loop's upper bound and the authored scene cards must
 * agree. Adding a panel without an add-scene path fails here again.
 *
 * Fails against the unmodified tree: 2 of 4
 * (cases 1 and 2 are the defect. Case 3 is a COUPLING guard and passes either
 *  way — before the fix the i18n table and the markup were consistently wrong
 *  together, three panels and three labels; it fires only if one is changed
 *  without the other. Case 4 is the premise.)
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
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const HUB = read('ar-app/hub.html');
const I18N = read('ar-app/js/hub-i18n.js');

const mediaPanels = () => [...HUB.matchAll(/class="scene-media-list" data-scene="(\d+)"/g)].map((m) => Number(m[1]));
const sceneCards = () => [...HUB.matchAll(/<div class="scene-card"/g)].length;

test('case 1: there is one media panel per scene the wizard can author', () => {
    const panels = mediaPanels();
    const cards = sceneCards();
    assert.ok(cards > 0, 'the wizard must still ship scene cards — the scan broke');
    assert.deepEqual(panels, Array.from({ length: cards }, (_, i) => i + 1),
        `media panels ${JSON.stringify(panels)} do not match the ${cards} authored scene card(s); ` +
        'a panel with no scene collects media that storyToScenario() drops');
});

test('case 2: the media collection loop stops at the last real scene', () => {
    const m = /for \(let s = 1; s <= (\d+); s\+\+\) \{\s*\n\s*const mediaList = document\.querySelector\(`\.scene-media-list/.exec(HUB);
    assert.ok(m, 'the media collection loop must still exist in collectStoryData');
    assert.equal(Number(m[1]), sceneCards(),
        'the loop upper bound must track the number of authored scenes');
});

test('case 3: no i18n key survives for a media panel that does not exist', () => {
    const declared = [...I18N.matchAll(/'hub\.ce\.s6\.scene(\d+)Media'/g)].map((x) => Number(x[1])).sort();
    assert.deepEqual(declared, mediaPanels(),
        'a scene-N media label is declared for a panel the page no longer renders');
    // And every panel that IS rendered still has its label in both languages.
    for (const n of mediaPanels()) {
        const row = new RegExp(`'hub\\.ce\\.s6\\.scene${n}Media':\\s*\\{[^}]*el:`).test(I18N);
        assert.ok(row, `hub.ce.s6.scene${n}Media is missing its Greek half`);
    }
});

test('case 4: the wizard still has no add-scene path (the premise)', () => {
    // If the case ever fails, the wizard grew dynamic scenes and case 1 should be
    // re-read: panels would then be created at runtime, not authored in markup.
    assert.ok(!/function addScene\b/.test(HUB),
        'the wizard now adds scenes dynamically — revisit the media-panel pin');
});
