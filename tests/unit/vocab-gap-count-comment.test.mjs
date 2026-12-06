/**
 * The comment beside chipFor states the vocabulary gap against the corpus
 * the code resolves against, and its figures are re-derived from the
 * catalogue.
 *
 * The print kit in hub.html resolves a hotspot's vocabularyLink against ONE
 * scenario-wide corpus pooled from every station's word bank. Counted
 * against a hotspot's OWN station only, more links miss — the difference is
 * exactly the cross-station links (hvac-03 "set point", hvac-05 "cold chain",
 * hvac-06 "PUE", tourism-03 "incident report"), which DO resolve. A comment
 * quoting the per-station number would send a content owner looking for
 * definitions that are already present. Case 1 measures the catalogue:
 * total links, pooled misses, own-station misses and the cross-station set.
 * Case 2 checks the miss count the comment states is the pooled one. Case 3
 * checks the total it states and that it credits the pooled corpus with the
 * cross-station links, in the number measured.
 *
 * Fails against the unmodified tree: 2 of 3 — case 2 with the comment
 * restated against the own-station count, case 3 with a stale total; case 1
 * measures the catalogue and passes either way.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const HUB = read('ar-app/hub.html');

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n) => WORDS[n] || String(n);

/** The shipped catalogue, normalised the way the hub normalises it. */
function catalogue() {
    const ctx = { console: { log() {}, warn() {}, error() {} }, Object, Array, String, Number, JSON, Math, Date, module: undefined };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js', 'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const normalizeShape = createRequire(import.meta.url)(resolve(repo, 'ar-app/js/scenario-normalize.js'));
    const out = [];
    for (const entry of Object.values(ctx.window.SCENARIOS_DATA)) {
        // The figures are the twelve scenarios' and training's: the library's
        // extension scenarios (`extension: true`) are left out explicitly.
        out.push(...((Array.isArray(entry) ? entry : (entry && entry.scenarios) || [])
            .filter((s) => s.extension !== true).map((s) => normalizeShape(s))));
    }
    return out;
}

const termOf = (v) => String(typeof v.term === 'string' ? v.term : (v.term && (v.term.en || v.term.el)) || '').toLowerCase();

/** links, misses against the pooled corpus, misses against the own station's bank. */
function counts() {
    let total = 0, pooledMiss = 0, ownMiss = 0;
    const crossStation = [];
    for (const s of catalogue()) {
        const pooled = new Set();
        (s.locations || []).forEach((l) => (((l.content || {}).vocabulary) || []).forEach((v) => pooled.add(termOf(v))));
        (s.locations || []).forEach((l) => {
            const own = new Set((((l.content || {}).vocabulary) || []).map(termOf));
            (((l.content || {}).hotspots) || []).forEach((h) => {
                if (!h || !h.vocabularyLink) return;
                total++;
                const k = String(h.vocabularyLink).toLowerCase();
                if (!pooled.has(k)) pooledMiss++;
                if (!own.has(k)) { ownMiss++; if (pooled.has(k)) crossStation.push(`${s.id}:${h.vocabularyLink}`); }
            });
        });
    }
    return { total, pooledMiss, ownMiss, crossStation };
}

test('1. the premise: 132 links, 43 miss the pooled corpus, 47 miss their own station', () => {
    const c = counts();
    assert.equal(c.total, 132);
    assert.equal(c.pooledMiss, 43);
    assert.equal(c.ownMiss, 47);
    assert.deepEqual(c.crossStation.sort(), [
        'hvac-refrigeration-03:set point', 'hvac-refrigeration-05:cold chain',
        'hvac-refrigeration-06:PUE', 'tourism-03:incident report'
    ].sort(), 'the four links the header enumerates are exactly the difference');
});

test('2. the comment beside chipFor states the pooled-corpus number', () => {
    const at = HUB.indexOf('const chipFor = (item) => {');
    assert.notEqual(at, -1);
    const comment = HUB.slice(at - 1200, at);
    const m = /(\d+) of the catalogue's 132 vocabularyLink values name a term/.exec(comment);
    assert.ok(m, 'the gap comment must still sit on the lookup');
    assert.equal(Number(m[1]), counts().pooledMiss, 'the comment must match the corpus the code resolves against');
});

test('3. the comment states the catalogue total and credits the pooled corpus with the cross-station links', () => {
    const at = HUB.indexOf('const chipFor = (item) => {');
    assert.notEqual(at, -1);
    const comment = HUB.slice(at - 1200, at).replace(/^\s*\/\/\s?/gm, '').replace(/\s+/g, ' ');
    const m = /(\d+) of the catalogue's (\d+) vocabularyLink values name a term/.exec(comment);
    assert.ok(m, 'the gap comment must still sit on the lookup');
    const c = counts();
    assert.equal(Number(m[2]), c.total, 'the total must match the catalogue');
    assert.match(comment, new RegExp(`${word(c.crossStation.length)} more resolve only in the scenario's OTHER station, which the pooled corpus below covers`),
        `the comment must credit the pooled corpus with the ${c.crossStation.length} cross-station links`);
    assert.equal(c.ownMiss - c.pooledMiss, c.crossStation.length, 'and those links are exactly the difference between the two counts');
});
