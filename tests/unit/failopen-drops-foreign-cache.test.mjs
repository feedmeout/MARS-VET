/**
 * Fails against the unmodified tree: 1 of 5.
 * The hub's fail-open path does not show one teacher's classes to the next.
 *
 * A sweep drops the previous teacher's cached classes, selected class and
 * class->arm pins when `marsvet-classes-owner-uid` names a different uid than the
 * teacher signing in ("the guard exists for the teacher who never pressed logout").
 * It must also run on the degraded reveal, taken when the `teachers/{uid}` read
 * fails and the hub deliberately fails open instead of ejecting a signed-in
 * teacher over a network error. Otherwise a teacher signing in on a shared machine
 * while Firestore is briefly unreachable would be shown teacher A's classes and
 * rosters (their students' real names), opened on A's selected class, with A's
 * pins ready to restamp B's same-named classes on the next Teams paint, and A's
 * stale `marsvet-admin` verdict still advertising the admin-only Clear Data
 * button. The guard needs no Firestore, only `user.uid` and localStorage, both
 * known at the early return.
 *
 * It is a SECOND block, not a hoist of the first: two harnesses
 * (hub-class-cache-ownership and shared-browser-class) slice hub.html from the
 * literal `const CLASSES_OWNER_KEY = 'marsvet-classes-owner-uid';` forward and
 * EXECUTE the result, so moving it, or even re-declaring that const earlier,
 * silently retargets them across the early return and breaks roughly a dozen
 * tests. Case 4 pins that constraint.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { hubSource } from './source.mjs';

const HUB = hubSource();

/** The body of the `if (readFailed) { … }` degraded-reveal branch. */
function failOpenBranch() {
    const at = HUB.indexOf('if (readFailed) {');
    assert.notEqual(at, -1, 'the fail-open branch must still exist');
    const open = HUB.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < HUB.length; i++) {
        if (HUB[i] === '{') depth++;
        else if (HUB[i] === '}') { depth--; if (depth === 0) return HUB.slice(at, i + 1); }
    }
    throw new Error('unbalanced braces in the fail-open branch');
}

test('case 1: the degraded reveal drops a foreign teacher\'s cached data', () => {
    const b = failOpenBranch();
    assert.match(b, /localStorage\.getItem\('marsvet-classes-owner-uid'\)/,
        'the fail-open path must compare the cache owner against the signed-in uid');
    assert.match(b, /cachedOwner !== user\.uid/);
    for (const key of ['marsvet-classes', 'marsvet-selected-class', 'marsvet-condition-assignments']) {
        assert.ok(b.includes(`localStorage.removeItem('${key}')`),
            `${key} is the previous teacher's data and must be dropped`);
    }
});

test('case 2: the stale admin verdict goes too', () => {
    // The setItem that would correct it lives below the early return, so a
    // leftover '1' kept advertising the admin-only Clear Data button.
    assert.match(failOpenBranch(), /localStorage\.removeItem\('marsvet-admin'\)/);
});

test('case 3: only an empty or owned cache is claimed on a degraded reveal', () => {
    const b = failOpenBranch();
    assert.match(b, /localStorage\.setItem\('marsvet-classes-owner-uid', user\.uid\)/,
        'classes made during a degraded session must not read as the previous teacher\'s later');
    const reveal = new Function('localStorage', 'user', 'window', 'document', 'watchConditionPins',
        'const readFailed = true; ' + b);
    for (const owner of [null, 'A', 'B']) {
        const store = new Map([['marsvet-classes', '[{"id":"C01"}]'], ['marsvet-selected-class', 'C01']]);
        if (owner) store.set('marsvet-classes-owner-uid', owner);
        const doc = { documentElement: { style: {} } };
        reveal({ getItem: k => store.get(k), setItem: (k, v) => store.set(k, v),
            removeItem: k => store.delete(k) }, { uid: 'B' }, {}, doc, () => {});
        assert.equal(doc.documentElement.style.visibility, 'visible');
        assert.equal(store.has('marsvet-classes'), owner === 'B');
        assert.equal(store.has('marsvet-selected-class'), owner === 'B');
        assert.equal(store.get('marsvet-classes-owner-uid'), 'B');
    }
});

test('case 4: the constraint that shaped the fix — no earlier const, no return', () => {
    // hub-class-cache-ownership and shared-browser-class slice from the
    // exact declaration forward and execute it. A second declaration earlier
    // in the file retargets them across the early return.
    const decls = [...HUB.matchAll(/const CLASSES_OWNER_KEY = 'marsvet-classes-owner-uid';/g)];
    assert.equal(decls.length, 1,
        'exactly one declaration: a second one silently breaks two extraction harnesses');
    const b = failOpenBranch();
    assert.ok(!/^\s*return\s*;/m.test(b.slice(0, b.indexOf('visibility = \'visible\''))),
        'nothing may return before the reveal — the point of failing open is that the teacher works');
});

test('case 5: failing open still cannot be broken by storage', () => {
    // The whole sweep is inside one try/catch. A browser with storage disabled
    // (or a test harness with no localStorage binding) must still reveal the
    // page: the contract is that a teacher is never locked out by a failure they
    // cannot fix.
    const b = failOpenBranch();
    const guard = b.indexOf("localStorage.getItem('marsvet-classes-owner-uid')");
    const cat = b.indexOf('catch (_)', guard);
    const reveal = b.indexOf("visibility = 'visible'");
    assert.ok(guard !== -1 && cat !== -1 && cat < reveal,
        'the sweep must be caught before the reveal, not around it');
    assert.match(b, /storage unavailable/, 'and say so, as the sibling guard does');
});
