/**
 * The pendingSubmissions comments count the fields the client writes.
 *
 * isValidPendingSubmission's header, the /pendingSubmissions block and
 * docs/DATA_MODEL.md state the number of keys the Recorder writes (14, not "exact
 * 12-field"): session-lock.js writePendingSubmission writes 14 keys (including
 * userText and submittedByRole) and the hasOnly allowlist has 14. The rules-test
 * fixture that claims to "mirror" the literal carries all of them. The count below is
 * derived from the client (brace-matching the literal and the allowlist and counting),
 * so a future field lands here instead of in a stale comment. The rule itself matches
 * the client, and allows the running lesson too (sessionId), which is no part of the literal.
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

const RULES = read('firestore.rules');
const LOCK = read('ar-app/js/session-lock.js');
const RULES_TEST = read('tests/firestore-rules/pending-submissions.test.mjs');
const DATA_MODEL = read('docs/DATA_MODEL.md');

/** Brace-match an object literal starting at `open` (the `{`). */
function literalAt(src, open) {
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
    }
    throw new Error('unbalanced literal');
}

/** Top-level keys of an object literal, ignoring comment lines. */
function keysOf(literal) {
    const body = literal.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    const keys = [];
    let depth = 0;
    for (const line of body.split('\n')) {
        if (depth === 1) {
            const m = /^\s*([A-Za-z_]\w*)\s*:/.exec(line);
            if (m) keys.push(m[1]);
        }
        for (const ch of line) {
            if (ch === '{' || ch === '[') depth++;
            else if (ch === '}' || ch === ']') depth--;
        }
    }
    return keys;
}

function clientKeys() {
    const fn = LOCK.indexOf('async writePendingSubmission(');
    assert.notEqual(fn, -1);
    const open = LOCK.indexOf('const doc = {', fn) + 'const doc = '.length;
    return keysOf(literalAt(LOCK, open));
}

function allowlist() {
    const at = RULES.indexOf('function isValidPendingSubmission()');
    assert.notEqual(at, -1);
    const clause = RULES.slice(at, RULES.indexOf('strUnder', at));
    const stripped = clause.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    return [...stripped.matchAll(/'([A-Za-z]\w*)'/g)].map((m) => m[1]);
}

/** The comment block immediately above a line in the rules. */
function commentAbove(needle) {
    const at = RULES.indexOf(needle);
    assert.notEqual(at, -1, `${needle} is gone`);
    const lines = RULES.slice(0, at).split('\n');
    const out = [];
    for (let i = lines.length - 2; i >= 0 && /^\s*\/\//.test(lines[i]); i--) out.unshift(lines[i]);
    return out.join('\n');
}

// Every "N-field" and "all N fields" a comment cites ("control-field" and
// "Per-field" carry no digit and are ignored).
const citedCounts = (text) => [
    ...[...text.matchAll(/\b(\d+)-field\b/g)].map((m) => Number(m[1])),
    ...[...text.matchAll(/rewrites all (\d+) fields/g)].map((m) => Number(m[1])),
];

test('case 1: the client literal and the hasOnly allowlist are the same key set', () => {
    const client = clientKeys();
    const allowed = allowlist();
    assert.equal(client.length, 14);
    // The running lesson is no part of the literal.
    assert.deepEqual([...client, 'sessionId'].sort(), [...allowed].sort());
});

test('case 2: every field count in the rules comments is the real one', () => {
    const n = clientKeys().length;
    const header = commentAbove('function isValidPendingSubmission()');
    const block = commentAbove('match /pendingSubmissions/{submissionId} {');
    const cited = [...citedCounts(header), ...citedCounts(block)];
    assert.ok(cited.length >= 4, 'the counts this test checks are no longer cited — re-anchor');
    for (const c of cited) assert.equal(c, n, `rules comment says ${c}-field; the client writes ${n}`);
});

test('case 3: DATA_MODEL.md cites the real count', () => {
    const n = clientKeys().length;
    const lines = DATA_MODEL.split('\n').filter((l) => /pendingSubmission|Recorder writes/i.test(l));
    const cited = citedCounts(lines.join('\n'));
    assert.ok(cited.length >= 2, 'DATA_MODEL no longer cites the count — re-anchor');
    for (const c of cited) assert.equal(c, n, `DATA_MODEL.md says ${c}-field; the client writes ${n}`);
});

test('case 4: the rules-test fixture really mirrors the client literal', () => {
    const at = RULES_TEST.indexOf('function validPending(');
    assert.notEqual(at, -1);
    const open = RULES_TEST.indexOf('return {', at) + 'return '.length;
    const fixture = keysOf(literalAt(RULES_TEST, open));
    const client = clientKeys();
    assert.deepEqual([...fixture].sort(), [...client].sort(),
        'a fixture that omits keys the client sends is not a mirror');
    // userText and submittedByRole are the keys a fixture can drop by mistake.
    for (const key of ['userText', 'submittedByRole']) {
        assert.ok(fixture.includes(key), `the fixture dropped ${key} again`);
    }
});
