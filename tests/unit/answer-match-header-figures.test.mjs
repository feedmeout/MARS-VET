/**
 * The answer-match header's measured figures are re-derived from the
 * catalogue with the rule's own predicate.
 *
 * The header of ar-app/js/answer-match.js cites two figures as the rationale
 * for the word-boundary rule: the total number of authored accept
 * alternatives, and how many of the non-numeric ones are two to four
 * characters long after normalisation. "Non-numeric" there means not PURELY
 * numeric — alternativeMatches() hands the digit-boundary rule only to
 * entries matching /^\d+([.,:/]\d+)*$/, so a mixed entry such as "5th",
 * "9am" or "1 km" takes the text rule and is counted. Excluding everything
 * that merely STARTS with a digit gives a smaller number that no rule in the
 * file produces, and a figure the next person cannot reproduce is worse than
 * none.
 *
 * Case 1 walks the split catalogue the pages load and compares both cited
 * figures with the count made by the code's predicate. Case 2 pins that the
 * predicate the measurement uses is the one alternativeMatches() applies,
 * and that mixed entries really take the text rule. Case 3 checks the
 * measurement is the one the rule argues from.
 *
 * Fails against the unmodified tree: 1 of 3 — case 1 with either cited
 * figure changed in the header; case 2 fails only if alternativeMatches()
 * changes its digit predicate; case 3 measures the catalogue and passes
 * either way.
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

const AM = createRequire(import.meta.url)(resolve(repo, 'ar-app/js/answer-match.js'));
const SRC = read('ar-app/js/answer-match.js');
const HEADER = SRC.slice(0, SRC.indexOf('*/'));

/** Every authored accept spec in the split catalogue the deployed pages load. */
function acceptSpecs() {
    const ctx = {
        console: { log() {}, warn() {}, error() {} },
        Object, Array, String, Number, JSON, Math, Date, module: undefined,
    };
    ctx.window = ctx;
    vm.createContext(ctx);
    for (const f of ['ar-app/scenarios-shared.js', 'ar-app/scenarios-hvac.js',
                     'ar-app/scenarios-tourism.js']) {
        vm.runInContext(read(f), ctx, { filename: f });
    }
    const specs = [];
    const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (o.accept && (Array.isArray(o.accept.en) || Array.isArray(o.accept.el))) specs.push(o);
        for (const k of Object.keys(o)) walk(o[k]);
    };
    // The header's figures describe the twelve scenarios and training; the
    // library's extension scenarios (`extension: true`) are left out explicitly.
    for (const e of Object.values(ctx.window.SCENARIOS_DATA)) {
        (e.scenarios || []).filter((s) => s.extension !== true).forEach(walk);
    }
    assert.ok(specs.length > 100, `only ${specs.length} accept specs — the walk broke`);
    return specs;
}

/** The predicate alternativeMatches() uses to hand an entry the digit-boundary rule. */
const PURELY_NUMERIC = /^\d+([.,:/]\d+)*$/;

/** The measurement the header cites: total, and non-purely-numeric ones 2-4 chars long. */
function measure() {
    let total = 0;
    let short = 0;
    for (const spec of acceptSpecs()) {
        for (const alt of AM.acceptAlternatives(spec)) {
            const a = AM.normalizeAnswerText(alt);
            if (!a) continue;
            total++;
            if (!PURELY_NUMERIC.test(a) && a.length >= 2 && a.length <= 4) short++;
        }
    }
    return { total, short };
}

/** "contains N accept alternatives; M of the non-numeric ones are two to four". */
function citedFigures(text) {
    const m = text.match(/(\d+) accept alternatives; (\d+) of the\s*\n?\s*\*?\s*non-numeric\s*\n?\s*\*?\s*ones are two to four/);
    assert.ok(m, 'the header must state the total and the short non-numeric count in the measured form');
    return { total: Number(m[1]), short: Number(m[2]) };
}

test('case 1: the answer-match header figures match the catalogue', () => {
    const cited = citedFigures(HEADER);
    const real = measure();
    assert.equal(cited.total, real.total, 'total accept alternatives drifted');
    assert.equal(cited.short, real.short, 'short non-numeric alternatives drifted');
    assert.match(HEADER, /PURELY numeric/, 'the header must say which entries the count excludes');
});

test('case 2: the predicate the measurement uses is the one alternativeMatches() applies', () => {
    const at = SRC.indexOf('function alternativeMatches(a, v) {');
    assert.notEqual(at, -1, 'alternativeMatches moved');
    const fn = SRC.slice(at, SRC.indexOf('\n    }\n', at));
    assert.ok(fn.includes(`if (${PURELY_NUMERIC}.test(a)) {`),
        'the digit-boundary branch must test the purely-numeric predicate this file measures with');
    // Mixed entries are not purely numeric, so they take the text rule: a
    // whole word for a short Latin entry, a word start otherwise.
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['9am'] } }, 'at 9am sharp'), 'correct');
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['9am'] } }, 'at 19am'), 'wrong');
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['1 km'] } }, 'about 11 km away'), 'wrong');
});

test('case 3: the measurement is the one the rule argues from', () => {
    // The whole-word rule applies to short LATIN entries and the word-start
    // rule to everything else; numeric entries are handled before either.
    // So the cited count must exclude numerics and count normalised length.
    const { total, short } = measure();
    assert.ok(total > 2000, `corpus walk found only ${total} alternatives`);
    assert.ok(short > 0 && short < total);
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['no'] } }, 'I know'), 'wrong');
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['4'] } }, '45'), 'wrong');
});
