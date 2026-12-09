/**
 * The collab architecture doc does not list a 'decision-made' NPC-feedback
 * listener in dialogue-system as live wiring.
 *
 * DialogueSystem._setupLivingStoryListeners has no window 'decision-made'
 * handler (the per-option feedback is decision-system's job: the normalizer folds
 * the scenario's feedbackByOptionId into each option's npcResponse and
 * showFeedback() renders it), and a comment in the module says so. The "Realtime
 * wiring" list in docs/architecture/04-collab-realtime.md makes the same
 * statement, instead of pointing a reader at a listener that does not exist. The
 * other 'decision-made' mentions in the docs (living-story's activity feed and
 * decision-system's dispatch) are real listeners and stay.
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
