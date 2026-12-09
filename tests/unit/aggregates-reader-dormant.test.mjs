/**
 * The /aggregates rules comment presented getAggregates as a live
 * reader that "sees an empty doc".
 *
 * r43 corrected the block's writer claim (nothing writes the collection)
 * but kept a reader claim: "the one reader
 * (analytics/data-export.js getAggregates) sees an empty doc". getAggregates
 * is called only from DataExport.exportAll, and data-export.js's own header
 * records that exportAll and the getAggregates fetcher have no caller on any
 * page or script — hub.html and the dashboard call exportAllTables, a
 * different method. Observed with a grep over ar-app/, scripts/ and tests/
 * for `.exportAll(`, `.quickExport(`, `.processQueue(` and `getAggregates(`
 * outside data-export.js: no hits. So the collection has neither a writer
 * nor a reachable reader.
 *
 * Fixed by saying so in the comment. NOT changed: the rule (read signed-in,
 * write teacher) — aggregates-comment pins it, and the write gate is what
 * stops a student forging stats if the aggregator is ever wired back in.
 *
 * Fails against the unmodified tree: case 2 (1 of 2).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const RULES = readFileSync(resolve(repo, 'firestore.rules'), 'utf8');

function sources(dir) {
    const out = [];
    for (const name of readdirSync(dir)) {
        if (name === 'vendor' || name === 'node_modules') continue;
        const p = join(dir, name);
        if (statSync(p).isDirectory()) out.push(...sources(p));
        else if (/\.(js|html|mjs)$/.test(name)) out.push(p);
    }
    return out;
}

function aggregatesComment() {
    const at = RULES.indexOf('match /aggregates/{docId} {');
    assert.notEqual(at, -1, 'the /aggregates block is gone');
    const lines = RULES.slice(0, at).split('\n');
    const out = [];
    for (let i = lines.length - 2; i >= 0 && /^\s*\/\//.test(lines[i]); i--) out.unshift(lines[i]);
    return out.join('\n');
}

test('case 1: the fact — nothing outside data-export.js reaches getAggregates', () => {
    const callers = [...sources(resolve(repo, 'ar-app')), ...sources(resolve(repo, 'scripts'))]
        .filter((p) => !p.replace(/\\/g, '/').endsWith('analytics/data-export.js'))
        .filter((p) => /\.(exportAll|quickExport|processQueue)\(|getAggregates\(/.test(readFileSync(p, 'utf8')));
    assert.deepEqual(callers, [],
        'something now calls the exportAll family — the rules comment must say who reads aggregates');
});

test('case 2: the comment says the reader is unreachable, not that it "sees" the doc', () => {
    const c = aggregatesComment();
    assert.doesNotMatch(c, /sees an empty doc/, 'getAggregates has no caller; it sees nothing');
    assert.match(c, /reachable only through[\s\S]*DataExport\.exportAll/);
    assert.match(c, /which no page or script calls/);
    assert.match(c, /dormant on both sides/);
});
