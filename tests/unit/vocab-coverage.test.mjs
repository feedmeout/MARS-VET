/**
 * The pronunciation dictionary covers EVERY authored vocabulary term.
 *
 * The Speak / slow-playback feature works off vocab-spec.json's dict, which
 * was hand-grown to 16 entries while the scenario catalogue authored 161
 * vocabulary terms — the listening feature reached ~10% of the vocabulary in
 * an ESL study. Full coverage was decided 2026-08-23:
 * every catalogue term now carries a dictionary entry with the Greek term,
 * an IPA transcription, and the catalogue's own bilingual definition.
 *
 * The pin makes coverage a property, not a moment: a newly authored
 * scenario term with no dict entry fails here, so vocabulary can never
 * silently fall back out of Speak coverage.
 *
 * Fails against the unmodified tree: cases 1 and 3 (2 of 4).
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

const spec = JSON.parse(read('ar-app/js/vocab-spec.json'));
const CATALOGUE = read('ar-app/scenarios-data.js');

const catalogueTerms = [...new Set(
    [...CATALOGUE.matchAll(/"term":\s*"([^"]+)"/g)].map((m) => m[1])
)];
const dictEns = new Set(
    Object.values(spec.dict).map((v) => String(v.en || '').trim().toLowerCase())
);

test('case 1: every authored catalogue term has a dictionary entry', () => {
    const uncovered = catalogueTerms.filter((t) => !dictEns.has(t.trim().toLowerCase()));
    assert.deepEqual(uncovered, [],
        uncovered.length + ' authored term(s) unreachable by Speak: ' + uncovered.slice(0, 8).join(', '));
});

test('case 2: the catalogue actually authors a real vocabulary (sanity)', () => {
    // If the extraction regex ever rots, case 1 would pass vacuously.
    assert.ok(catalogueTerms.length >= 150,
        'expected the authored vocabulary, found ' + catalogueTerms.length + ' terms');
});

test('case 3: every dictionary entry is complete and well-formed', () => {
    const bad = [];
    const greek = /[Ͱ-Ͽἀ-῿]/;
    for (const [slug, v] of Object.entries(spec.dict)) {
        if (!v.en || !String(v.en).trim()) bad.push(slug + ': empty en');
        if (!v.el || !greek.test(v.el)) bad.push(slug + ': el is not Greek');
        if (!v.ipa || !/^\/.+\/$/.test(String(v.ipa).trim())) bad.push(slug + ': ipa not slash-delimited');
        if (!v.def || !v.def.en || !v.def.el) bad.push(slug + ': missing bilingual def');
        if (!/^[a-z0-9-]+$/.test(slug)) bad.push(slug + ': non-kebab slug');
    }
    assert.deepEqual(bad, [], bad.slice(0, 10).join(' | '));
});

test('case 4: catalogue definitions were carried VERBATIM, not re-authored', () => {
    // The defs are research content; the dictionary must quote them, byte for
    // byte, for every entry whose en matches a catalogue term.
    const catalogueDefs = new Map();
    for (const m of CATALOGUE.matchAll(/"term":\s*"([^"]+)",\s*\n\s*"definition":\s*\{\s*"en":\s*"([^"]*)"/g)) {
        if (!catalogueDefs.has(m[1])) catalogueDefs.set(m[1], JSON.parse('"' + m[2] + '"'));
    }
    const drifted = [];
    for (const v of Object.values(spec.dict)) {
        const src = catalogueDefs.get(v.en);
        if (src !== undefined && v.def.en !== src) drifted.push(v.en);
    }
    assert.deepEqual(drifted, [],
        'dictionary def diverged from the authored catalogue def: ' + drifted.slice(0, 8).join(', '));
});
