/**
 * The fail-open hub left the Teams condition picker locked forever.
 *
 * `js/team-manager-ui.js` keeps the research-condition <select> disabled,
 * reading "Loading condition…", until `window.__mcConditionsHydrated` is true.
 * Its comment states the contract it relies on, in as many words:
 *
 *     "The hub sets the flag in a `finally`, so a network failure unlocks
 *      rather than blocks."
 *
 * That was true of one path and false of the other. When the teachers/{uid}
 * read fails, the hub deliberately fails OPEN — it reveals the page and lets
 * the teacher work rather than ejecting them over a network error — but it
 * does so with an early `return` that never reaches the `finally` where the
 * latch is set. So on the one path the contract was written for, the picker
 * stayed disabled for the rest of the session, and no reconnect cleared it.
 *
 * The cost is not merely cosmetic. `createTeams` reads the disabled select's
 * value, which is '', and mints teams with `condition: null` — the wrong-arm
 * defect two earlier fixes exist to prevent: ConditionSystem resolves no arm
 * and those students' sessions export as `not_assigned`.
 *
 * The latch is now set on that path too, immediately before the return.
 *
 * Fails against the unmodified tree: 3 of 4
 * (cases 1, 2 and 3 — before the fix only ONE path set the latch, so the
 *  two-path assertion in case 3 fails too. Case 4 is the premise: the picker
 *  still gates on the hydration flag, and the contract is still documented there.)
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
const TMUI = read('ar-app/js/team-manager-ui.js');

/** The body of the `if (readFailed) { … }` fail-open branch. */
function failOpenBranch() {
    const at = HUB.indexOf('if (readFailed) {');
    assert.notEqual(at, -1, 'the fail-open branch must still exist');
    const open = HUB.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') {
            depth--;
            if (depth === 0) return HUB.slice(at, i + 1);
        }
    }
    throw new Error('unbalanced braces in the fail-open branch');
}

test('case 1: the fail-open path releases the condition picker', () => {
    const branch = failOpenBranch();
    assert.match(branch, /window\.__mcConditionsHydrated = true;/,
        'a teacher who fails open must not be left with a picker that never unlocks');
});

test('case 2: it releases it BEFORE returning', () => {
    const branch = failOpenBranch();
    const set = branch.indexOf('window.__mcConditionsHydrated = true;');
    const ret = branch.indexOf('return;');
    assert.notEqual(set, -1);
    assert.notEqual(ret, -1);
    assert.ok(set < ret, 'an assignment after the return would be dead code');
});

test('case 3: the normal path still sets the latch in a finally', () => {
    // The contract team-manager-ui.js quotes must remain true of BOTH paths.
    const occurrences = [...HUB.matchAll(/window\.__mcConditionsHydrated = true;/g)].length;
    assert.equal(occurrences, 2,
        'exactly two paths set the latch: the fail-open return and the hydration finally');
    assert.match(HUB, /\}\s*finally\s*\{[\s\S]{0,600}?window\.__mcConditionsHydrated = true;/,
        'the hydration path must still set it in a finally, not only on success');
});

test('case 4: the consumer still gates on the latch (the premise)', () => {
    assert.match(TMUI, /window\.__mcConditionsHydrated !== true/,
        'if the picker stops gating on this flag, this pin is measuring nothing');
    assert.match(TMUI, /a network failure unlocks rather than blocks/,
        'the stated contract this fix restores must still be documented there');
});
