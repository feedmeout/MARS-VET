/**
 * The collab architecture doc still listed dialogue-system's
 * 'decision-made' NPC-feedback listener as live wiring after the fix removed it.
 *
 * The fix deleted the window 'decision-made' handler from
 * DialogueSystem._setupLivingStoryListeners (the per-option feedback it
 * promised is decision-system's job: the normalizer folds the scenario's
 * feedbackByOptionId into each option's npcResponse and showFeedback()
 * renders it) and left a comment saying so. The "Realtime wiring" list in
 * docs/architecture/04-collab-realtime.md kept the bullet "`decision-made` →
 * shows the scenario's feedbackByOptionId[option.id] as a distinct NPC
 * reaction", pointing a reader at a listener that does not exist.
 *
 * Observed by grepping docs/ and ar-app/js/dialogue-system.js for
 * 'decision-made': the doc bullet, and in the module only the comment that
 * denies it.
 *
 * Fixed by replacing the bullet with the same statement the module's comment
 * makes. Deliberately NOT changed: the other 'decision-made' mentions in the
 * docs (living-story's activity feed and decision-system's dispatch) — those
 * listeners exist.
 *
 * Fails against the unmodified tree: case 1 (1 of 2).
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

const DOC = read('docs/architecture/04-collab-realtime.md');
const DS = read('ar-app/js/dialogue-system.js');

function wiringSection() {
    const at = DOC.indexOf('Realtime wiring (`_setupLivingStoryListeners`):');
    assert.ok(at !== -1, 'the wiring list moved');
    return DOC.slice(at, DOC.indexOf('## Collaboration UI', at));
}

test('case 1: the wiring list no longer presents a decision-made listener', () => {
    const s = wiringSection();
    assert.ok(!/`decision-made` → shows/.test(s), 'the removed listener is documented as live again');
    assert.match(s, /No `decision-made` listener/);
    assert.match(s, /showFeedback\(\)/);
    assert.match(s, /feedbackByOptionId/);
});

test('case 2: the premise — dialogue-system registers no decision-made listener', () => {
    assert.ok(!/addEventListener\(\s*['"]decision-made['"]/.test(DS));
    assert.match(DS, /No 'decision-made' listener here\./);
});
