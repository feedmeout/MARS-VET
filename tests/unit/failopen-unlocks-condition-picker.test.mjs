/**
 * The fail-open hub unlocks the Teams condition picker.
 *
 * `js/team-manager-ui.js` keeps the research-condition <select> disabled, reading
 * "Loading condition…", until `window.__mcConditionsHydrated` is true. Its comment
 * states the contract: "The hub sets the flag in a `finally`, so a network failure
 * unlocks instead of blocks."
 *
 * When the teachers/{uid} read fails, the hub deliberately fails OPEN (it reveals
 * the page and lets the teacher work instead of ejecting them over a network
 * error) with an early `return` that skips that `finally`, so the latch is also set
 * on that path, immediately before the return. Otherwise the picker would stay
 * disabled for the rest of the session, and `createTeams` would read the disabled
 * select's value, '', and mint teams with `condition: null`: ConditionSystem
 * resolves no arm and those students' sessions export as `not_assigned`.
 *
 * Case 4 is the premise: the picker still gates on the hydration flag, and the
 * contract is still documented there.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource, hubSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readSource(resolve(repo, rel), 'utf8');

const HUB = hubSource();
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

test('case 5: the lesson under way is looked for on this path too', () => {
    // Without it a hub that opened on a bad line went on saying "No active
    // session" through the lesson, also once the line was back.
    const run = new Function('readFailed', 'user', 'window', 'document', 'localStorage', 'watchConditionPins', 'loadActiveSession',
        failOpenBranch());
    const window = {};
    let uid = null;
    run(true, { uid: 'uid-t' }, window, { documentElement: { style: {} } }, { getItem: () => null, setItem() {}, removeItem() {} },
        () => {}, async () => { uid = window.currentTeacher && window.currentTeacher.uid; });
    assert.equal(uid, 'uid-t', 'asked once the teacher is known');
});
