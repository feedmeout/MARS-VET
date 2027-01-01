/**
 * The answer-match header's short-alternative count uses the exclusion the
 * code has (purely numeric entries) and not a stricter one.
 *
 * ar-app/js/answer-match.js cites how many of the non-numeric accept
 * alternatives are two to four characters long after normalisation, and says
 * "non-numeric" means not PURELY numeric: the digit-boundary rule in
 * alternativeMatches() applies only to entries matching /^\d+([.,:/]\d+)*$/,
 * and a mixed entry such as "5th", "9am" or "1 km" takes the text rule.
 * Excluding anything that merely STARTS with a digit (/^\d/) would drop those
 * mixed entries too and give a figure that cannot be reproduced from the
 * rule the header points at, in the one place the next person re-measures
 * before touching that rule.
 *
 * Case 1 walks the shipped catalogue in node:vm and checks the cited count is
 * the one the code's predicate produces. Case 2 checks the predicate the
 * header quotes is byte-for-byte the one alternativeMatches() tests. Case 3
 * pins that the file carries no starts-with-a-digit exclusion and that the
 * numeric branch runs before the two-character floor. Case 4 shows the two
 * definitions really differ on the catalogue and that mixed entries take the
 * text rule.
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

/** Code only — the header quotes the predicate in prose. */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

/** The predicate alternativeMatches() actually uses, pinned to the source. */
const PURELY_NUMERIC = /^\d+([.,:/]\d+)*$/;
assert.ok(SRC.includes('if (/^\\d+([.,:/]\\d+)*$/.test(a)) {'),
    'the digit-boundary predicate moved — re-measure before trusting this test');

/** alternativeMatches(), brace-delimited by its indentation. */
function alternativeMatches() {
    const at = SRC.indexOf('function alternativeMatches(a, v) {');
    assert.notEqual(at, -1, 'alternativeMatches moved');
    return SRC.slice(at, SRC.indexOf('\n    }\n', at));
}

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

function measure() {
    let total = 0, purelyExcluded = 0, startsDigitExcluded = 0;
    const mixed = [];
    for (const spec of acceptSpecs()) {
        for (const alt of AM.acceptAlternatives(spec)) {
            // The marks for the start and the end of a clause are no characters of the wording.
            const a = AM.normalizeAnswerText(alt).replace(/^\^|\$$/g, '');
            if (!a) continue;
            total++;
            const short = a.length >= 2 && a.length <= 4;
            if (short && !PURELY_NUMERIC.test(a)) purelyExcluded++;
            if (short && !/^\d/.test(a)) startsDigitExcluded++;
            if (short && /^\d/.test(a) && !PURELY_NUMERIC.test(a)) mixed.push(a);
        }
    }
    return { total, purelyExcluded, startsDigitExcluded, mixed };
}

function citedFigures(text) {
    const m = text.match(/(\d+) accept alternatives; (\d+) of the\s*\n?\s*\*?\s*non-numeric\s*\n?\s*\*?\s*ones are two to four/);
    assert.ok(m, 'the header must state the total and the short non-numeric count');
    return { total: Number(m[1]), short: Number(m[2]) };
}

test('case 1: the answer-match header carries the purely-numeric-excluded count and says so', () => {
    const real = measure();
    const cited = citedFigures(HEADER);
    assert.equal(cited.total, real.total);
    assert.equal(cited.short, real.purelyExcluded, 'the header must use the rule\'s own exclusion');
    assert.match(HEADER, /PURELY numeric/);
});

test('case 2: the predicate the header quotes is the one alternativeMatches() tests', () => {
    const quoted = /the (\/\^\\d\+\(\[\.,:\/\]\\d\+\)\*\$\/) test\b/.exec(HEADER);
    assert.ok(quoted, 'the header must quote the predicate it excludes by');
    const applied = /if \((\/.+?\/)\.test\(a\)\) \{/.exec(alternativeMatches());
    assert.ok(applied, 'the digit-boundary branch must test a regex against the alternative');
    assert.equal(quoted[1], applied[1], 'the header and the code must name the same predicate');
    assert.equal(applied[1], String(PURELY_NUMERIC), 'and it is the one this file measures with');
});

test('case 3: the rule excludes only purely numeric entries, and does so before the length floor', () => {
    const fn = code(alternativeMatches());
    assert.ok(!/\/\^\\d\//.test(fn), 'a starts-with-a-digit exclusion is in the rule');
    assert.ok(!/\/\^\\d\//.test(code(SRC)), 'nothing in the file excludes by /^\\d/');
    assert.ok(fn.indexOf('.test(a)) {') < fn.indexOf('if (a.length < 2) return false;'),
        'the digit-boundary branch must run before the two-character floor');
});

test('case 4: the two definitions really differ, and the mixed entries take the text rule', () => {
    const real = measure();
    assert.ok(real.purelyExcluded > real.startsDigitExcluded,
        'if these ever coincide the distinction in the header is moot');
    assert.deepEqual(real.mixed.sort(), ['0 a', '0a', '1 km', '10k', '12 m', '12m', '15 m', '168k', '1km', '28°c', '28°c', '2h30', '3 m', '3 of', '35 %', '35%',
        '3m', '4 kw', '4 kw', '40th', '48h', '5k', '5th', '5ο', '60 %', '60%', '60%', '9 am', '9am']);
    // "5th" is not purely numeric: whole-word text rule, no digit boundary.
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['5th'] } }, 'the 5th floor'), 'correct');
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['5th'] } }, 'the 15th floor'), 'wrong');
    assert.equal(AM.gradeAgainstSpec({ accept: { en: ['4'] } }, '45'), 'wrong');
});
