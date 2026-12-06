/**
 * The production-rules audit probes exactly the collections firestore.rules
 * gives a read rule, one paced request each, and the commands that run it
 * and the emulator suite it complements are wired.
 *
 * tests/audit-production-rules.mjs derives its expectation from
 * firestore.rules through intendedReadability() and fires one unauthenticated
 * request per collection found, paced by a fixed sleep so a flat-out run
 * cannot trip the rate limiter and read a throttle as a security verdict.
 * The cases measure that against the tree rather than against any stated
 * figure. Case 1 reads tests/package.json: test:rules must run the emulator
 * suite in tests/firestore-rules/ and test:prod-rules the audit. Case 2 lifts
 * main()'s probe loop and checks it iterates the parsed collections, probes
 * each once and pauses between. Case 3 recounts the collections with a read
 * clause by an independent line scan of firestore.rules and compares it with
 * the parser's result, so a rule the parser skips cannot go unprobed. Case 4
 * keeps a floor under the emulator suite's size so a renamed directory
 * cannot make the suite look empty.
 *
 * Fails against the unmodified tree: 3 of 4 — case 1 with test:rules pointed
 * away from tests/firestore-rules/, case 2 with the pause removed from the
 * probe loop, case 3 with a read clause the parser does not see added to
 * firestore.rules; case 4 measures the suite and passes either way.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments, intendedReadability } from '../audit-production-rules.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

const PROD_SRC = read('tests/audit-production-rules.mjs');
const RULES = read('firestore.rules');

/** Top-level test() blocks across the emulator suite. */
function rulesTestCount() {
    const dir = resolve(repo, 'tests/firestore-rules');
    let n = 0;
    for (const f of readdirSync(dir)) {
        if (!f.endsWith('.test.mjs')) continue;
        n += (readFileSync(resolve(dir, f), 'utf8').match(/^test\(/gm) || []).length;
    }
    return n;
}

test('case 1: tests/package.json wires the emulator suite and the audit as runnable commands', () => {
    const scripts = JSON.parse(read('tests/package.json')).scripts || {};
    assert.match(scripts['test:rules'] || '', /firebase emulators:exec[\s\S]*firestore-rules\/\*\.test\.mjs/,
        'test:rules must run the emulator suite in tests/firestore-rules/');
    assert.match(scripts['test:prod-rules'] || '', /audit-production-rules\.mjs/,
        'test:prod-rules must run the production audit');
});

test('case 2: the probe loop fires one paced request per parsed collection', () => {
    assert.match(PROD_SRC, /const intended = intendedReadability\(rules\);/,
        'the loop must be driven by the parser, not by a hand-kept list');
    const at = PROD_SRC.indexOf('for (const c of intended) {');
    assert.notEqual(at, -1, 'the probe loop must iterate the parsed collections');
    const loop = PROD_SRC.slice(at, PROD_SRC.indexOf('\n    }\n', at));
    assert.equal((loop.match(/await probe\(/g) || []).length, 1, 'exactly one probe per collection');
    assert.match(loop, /await sleep\(\d+\);/, 'and a pause between probes');
});

test('case 3: the parser sees every collection with a read clause in firestore.rules', () => {
    // An independent line scan over the comment-stripped rules: a top-level
    // match block counts when any allow line inside it grants read, get or list.
    const scanned = [];
    let cur = null;
    for (const line of stripComments(RULES).split('\n')) {
        const m = /^ {4}match \/([A-Za-z0-9_-]+)\/\{[^}]*\} \{/.exec(line);
        if (m) { cur = { name: m[1], read: false }; continue; }
        if (cur && /^ {4}\}/.test(line)) { if (cur.read) scanned.push(cur.name); cur = null; continue; }
        if (cur && /^\s*allow [a-z, ]*\b(read|get|list)\b[a-z, ]*:/.test(line)) cur.read = true;
    }
    const parsed = intendedReadability(RULES).map((c) => c.name);
    assert.deepEqual(parsed.sort(), scanned.sort(),
        'the parser and the scan disagree about which collections have a read rule');
    assert.ok(parsed.length >= 40, `only ${parsed.length} collections — the audit would probe almost nothing`);
});

test('case 4: the emulator suite is still the size the audit complements', () => {
    // A future rename of the suite files must not make the count silently zero.
    assert.ok(rulesTestCount() >= 300, 'the emulator suite shrank below 300 test() blocks — re-check the wiring');
});
