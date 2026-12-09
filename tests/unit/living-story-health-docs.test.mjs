/**
 * Living-story.js's file header and calculateHealth() docblock describe the
 * health metrics the code tracks: two, at 70/30.
 *
 * Only infoSharingProgress and timeOnTask exist, combined as 0.70 / 0.30. The
 * header and the docblock must not list "Participation balance", "Negotiation
 * activity" or "Integration quality", nor weights of 25/25/20/20/10, since
 * anyone reading an exported living_story_health breakdown against them would
 * expect five components. The health computation itself is pinned by
 * living-story-lifecycle and asymmetric-briefing-and-trend.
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
const LS = readFileSync(resolve(repo, 'ar-app/js/living-story.js'), 'utf8');

/** The docblock immediately above calculateHealth(). */
function healthDocblock() {
    const at = LS.indexOf('    calculateHealth() {');
    assert.notEqual(at, -1, 'calculateHealth moved');
    const open = LS.lastIndexOf('/**', at);
    return LS.slice(open, at);
}

/** The weights the code actually applies, read from the overall formula. */
function codeWeights() {
    const body = LS.slice(LS.indexOf('    calculateHealth() {'));
    const share = body.match(/breakdown\.infoSharingProgress \* (0\.\d+)/);
    const time = body.match(/breakdown\.timeOnTask \* (0\.\d+)/);
    assert.ok(share && time, 'the two-term formula moved');
    return { share: Math.round(Number(share[1]) * 100), time: Math.round(Number(time[1]) * 100) };
}

test('case 1: the calculateHealth docblock states the weights the code applies', () => {
    const doc = healthDocblock();
    const w = codeWeights();
    assert.match(doc, new RegExp(`info sharing ${w.share}%`), `docblock must say info sharing ${w.share}%`);
    assert.match(doc, new RegExp(`time on task ${w.time}%`), `docblock must say time on task ${w.time}%`);
    for (const gone of ['participation', 'negotiation', 'integration']) {
        assert.equal(new RegExp(`${gone} \\d+%`).test(doc), false,
            `docblock still weights the removed "${gone}" metric`);
    }
});

test('case 2: the file header lists only the metrics the breakdown carries', () => {
    const header = LS.slice(0, LS.indexOf('class LivingStory'));
    assert.match(header, /Info sharing progress/);
    assert.match(header, /Time on task/);
    for (const gone of ['Participation balance', 'Negotiation activity', 'Integration quality']) {
        assert.equal(header.includes(gone), false, `header still lists "${gone}" as tracked`);
    }
});

test('case 3: the breakdown really is those two metrics, weighted 70/30', () => {
    assert.match(LS, /this\._healthBreakdown = \{\s*infoSharingProgress: 0,\s*timeOnTask: 50\s*\}/);
    assert.deepEqual(codeWeights(), { share: 70, time: 30 });
});
