/**
 * `PseudonymisedIds.loadFromFirebase()` is gone.
 *
 * It read the WHOLE `pseudonymised_ids` collection and rebuilt
 *
 *     mappings.reverseStudents[pseudoId] = internalId
 *
 * in localStorage. That is precisely the name → pseudonym reverse map the server-side
 * design exists to prevent — assembled on the device instead of stored on the server.
 * It had no callers, so it was a loaded gun rather than a live one.
 *
 * WHY DELETE RATHER THAN LEAVE IT UNUSED. Two reasons, and the second is the
 * one that makes the deletion more than tidying:
 *
 *   1. The fix closed `list` on that collection to teachers only, so on a student
 *      device it could no longer work anyway. A function that silently no-ops
 *      is worse than one that is gone: the next author debugs it instead of
 *      questioning it.
 *
 *   2. It is now actively WRONG. It derived every counter with
 *      `parseInt(pseudoId.replace('S', ''), 10)`, so after the fix gave the
 *      paper arm its own `P###` namespace a paper id yields NaN, no counter
 *      advances, and paper mappings land in the AR arm's bookkeeping. Reviving
 *      it would silently re-merge the two namespaces the fix had just
 *      separated — which is the whole namespace defect, restored by a helper
 *      nobody remembered was there.
 *
 * The tests pin the absence and the reasoning, because "delete dead code" is
 * exactly the kind of change a later author undoes for tidiness.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const SRC = read('ar-app/js/pseudonymised-ids.js');

const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

test('the method is gone from the module', () => {
    assert.ok(!/loadFromFirebase\s*\(/.test(code(SRC)),
        'loadFromFirebase must not be defined — it rebuilds the reverse map the server-side design removed');
});

test('and nothing anywhere in the app calls it', () => {
    // The row said "no callers". Verified rather than trusted, and pinned so a
    // caller cannot appear before the method does.
    const roots = ['ar-app', 'scripts', 'functions'];
    const hits = [];
    const walk = (dir) => {
        let entries;
        try { entries = readdirSync(dir); } catch { return; }
        for (const name of entries) {
            if (name === 'node_modules' || name.startsWith('.')) continue;
            const full = join(dir, name);
            if (statSync(full).isDirectory()) { walk(full); continue; }
            if (!/\.(js|mjs|html)$/.test(name)) continue;
            // Comments stripped first. The deletion left a comment NAMING the
            // method — that is the record of why it is gone, and a raw
            // substring scan counted it as a caller. A fact about prose,
            // reported as a fact about code.
            if (code(readFileSync(full, 'utf8')).includes('loadFromFirebase')) hits.push(full);
        }
    };
    roots.forEach((r) => walk(resolve(repo, r)));
    assert.deepEqual(hits, [], `loadFromFirebase is referenced in: ${hits.join(', ')}`);
});

test('the runtime object really does not expose it', () => {
    // A source-text check alone would pass if the method were re-added under a
    // different name and aliased. Load the module and ask it.
    const store = new Map();
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
        JSON, Math, Date, Object, Array, String, Number, Promise, Set, Map,
        crypto: { getRandomValues: (a) => a.fill(7) },
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(SRC, ctx);
    const ids = ctx.PseudonymisedIds;
    assert.ok(ids, 'the module must still load');
    assert.equal(typeof ids.loadFromFirebase, 'undefined');
    // Nothing else may have quietly taken over the job either: no remaining
    // method reads the collection wholesale.
    assert.ok(!/collection\('pseudonymised_ids'\)\s*\n?\s*\.get\(\)/.test(code(SRC)),
        'no method may read the whole pseudonym map into the device again');
});

test('the reason is recorded where the code used to be', () => {
    // The comment is load-bearing: the change is a deletion, and a deletion with no
    // explanation is one a later author reverses for tidiness. It has to say
    // BOTH why it was dead and why reviving it would now corrupt the paper-id namespace.
    assert.match(SRC, /loadFromFirebase\(\)`? USED TO BE HERE/);
    assert.match(SRC, /reverse map/i);
    assert.match(SRC, /#33b/, 'the P### incompatibility is the reason it cannot simply come back');
});

test('the incompatibility it would have caused is real — demonstrated', () => {
    // The deleted code derived counters with parseInt(pseudoId.replace('S','')).
    // Reproduced here so the claim in the comment is checked rather than
    // asserted: on a paper id it yields NaN, so no counter advances and the
    // mapping lands in the AR arm's bookkeeping.
    const oldDerivation = (pseudoId) => parseInt(String(pseudoId).replace('S', ''), 10);
    assert.equal(oldDerivation('S007'), 7, 'it worked for the AR arm');
    assert.ok(Number.isNaN(oldDerivation('P001')), 'and silently produces NaN for a paper id');
    // NaN >= n is false, so `nextStudentNum` would never advance — the exact
    // shape of a collision: two students, one code.
    assert.equal(oldDerivation('P001') >= 1, false);
});
