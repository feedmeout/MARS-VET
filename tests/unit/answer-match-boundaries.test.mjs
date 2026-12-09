/**
 * A wrong answer could be graded correct because accept-matching was a
 * bare substring test.
 *
 * Both graders (cases-framework.js for the student, answer-key.js for the
 * teacher's mirror) accepted an alternative if it appeared ANYWHERE in the
 * student's text:  a.length >= 2 && value.indexOf(a) !== -1
 *
 * The authored catalogue has thousands of accept alternatives, hundreds of
 * which are two to four characters long after normalisation (the measured
 * figures, and the purely-numeric exclusion they use, are stated in the
 * header of ar-app/js/answer-match.js and re-derived from the catalogue by a
 * unit test; PURELY numeric entries keep their own digit-boundary rule, mixed
 * ones such as "5th" take the text rule). Short
 * entries are used two incompatible ways: as deliberate STEMS for inflection
 * ("ζεστ" → ζεστός, "comm" → commissioning) and as WHOLE WORDS or acronyms
 * ("no", "id", "av", "hot", "spa", "vip"). A substring test cannot tell them
 * apart, so it graded wrong answers correct — measured against the real
 * grader, "I know" scored correct for a blank whose answer is "no", "a shot"
 * for "hot", "he said" for "id".
 *
 * Blank correctness feeds the writing score, which feeds the Greek grade,
 * which is study data — so the bug silently inflated a reported measure, and
 * unevenly, depending on how short each scenario's authored alternatives are.
 *
 * The rule now: Latin alternatives of three characters or fewer must match a
 * whole word; everything else matches at a word start, so stems survive in
 * both scripts. Numeric alternatives keep their digit-boundary rule.
 *
 * Measured over the authored corpus when the rule landed: 0 of 2505 alternatives
 * stopped self-matching, 0 of 2194 stem+suffix probes broke, and 2454 buried
 * mid-word probes started being rejected.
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

const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

/** The shipped catalogue, from the split files the deployed pages load. */
function loadCatalogue() {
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
    // The figures below are the twelve scenarios' and training's: the
    // library's extension scenarios (`extension: true`) are left out
    // explicitly, and extension-scenarios.test.mjs grades their alternatives.
    const out = [];
    for (const e of Object.values(ctx.window.SCENARIOS_DATA)) {
        out.push(...(e.scenarios || []).filter((s) => s.extension !== true));
    }
    assert.ok(out.length > 5, 'the catalogue must load');
    return out;
}

/** Every authored accept spec in the catalogue. */
function acceptSpecs() {
    const specs = [];
    const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (o.accept && (Array.isArray(o.accept.en) || Array.isArray(o.accept.el))) specs.push(o);
        for (const k of Object.keys(o)) walk(o[k]);
    };
    loadCatalogue().forEach(walk);
    assert.ok(specs.length > 100, `only ${specs.length} accept specs — the walk broke`);
    return specs;
}

const N = (s) => AM.normalizeAnswerText(s);
const matches = (alt, value) => AM.alternativeMatches(N(alt), N(value));

// ── The defect itself ────────────────────────────────────────────────────

test('an alternative buried inside a longer word no longer matches', () => {
    // Every answer below graded CORRECT before the change.
    assert.equal(matches('no', 'I know'), false);
    assert.equal(matches('hot', 'a shot'), false);
    assert.equal(matches('id', 'he said'), false);
    assert.equal(matches('av', 'I have no idea'), false);
    assert.equal(matches('spa', 'a vast space'), false);
});

test('a short Latin alternative must be a WHOLE word, not a prefix', () => {
    // "no", "id", "hot" are complete words in the catalogue, never stems.
    assert.equal(matches('no', 'no'), true);
    assert.equal(matches('no', 'now'), false);
    assert.equal(matches('no', 'nothing'), false);
    assert.equal(matches('hot', 'hot'), true);
    assert.equal(matches('hot', 'hotel lobby'), false);
    assert.equal(matches('hot', 'the coil is hot'), true, 'mid-sentence is still a whole word');
});

test('longer alternatives keep prefix matching, because they are stems', () => {
    assert.equal(matches('comm', 'commissioning'), true);
    assert.equal(matches('spec', 'specification'), true);
    assert.equal(matches('dirty', 'Very DIRTY coils'), true);
});

test('Greek stems keep working however short, because Greek inflects', () => {
    // Greek stems are the reason prefix matching exists at all.
    assert.equal(matches('ζεστ', 'Ζεστός'), true);
    assert.equal(matches('νερ', 'νερό'), true);
    assert.equal(matches('ορι', 'όριο'), true);
    assert.equal(matches('ηχ', 'ήχος'), true);
    assert.equal(matches('βρωμικ', 'Βρώμικα'), true, 'accent- and case-folded');
    // ...but still not buried mid-word.
    assert.equal(matches('ορι', 'θεωρία'), false);
});

test('numeric alternatives keep their digit boundaries, single digits included', () => {
    // Regression guard: hoisting the two-character floor above the numeric
    // branch silently broke every single-digit alternative.
    assert.equal(matches('4', '4 stations'), true);
    assert.equal(matches('4', '45 stations'), false);
    assert.equal(matches('22', 'about 22 bar'), true);
    assert.equal(matches('22', '223'), false);
});

test('a one-character text alternative matches only exactly', () => {
    assert.equal(matches('α', 'α'), true);
    assert.equal(matches('α', 'αυτό'), false);
});

// ── Corpus-wide guarantees ───────────────────────────────────────────────

test('every authored alternative still grades itself correct', () => {
    // The regression that would matter most: tightening the rule must not
    // make an authored right answer wrong.
    let checked = 0;
    const broken = [];
    for (const spec of acceptSpecs()) {
        for (const alt of AM.acceptAlternatives(spec)) {
            const a = N(alt);
            if (!a) continue;
            checked++;
            if (AM.gradeAgainstSpec(spec, alt) !== 'correct') broken.push(alt);
        }
    }
    // 2505 when the rule landed; 2769 after the re-test of 3 Dec 2026 added the
    // scenes' own wordings to the keys (answer-keys-accept-scene-facts.test.mjs);
    // 2787 once tourism-04's deadline keys took the critic's 3 October date.
    // 2788 when the hvac-04 bend key also took «κάμψη», the radius's Greek word.
    // 2795 after the Greek review of tourism-05 and tourism-06 added its new
    // Greek wordings to the keys.
    assert.equal(checked, 2795, 'the corpus walk found a different number of alternatives');
    assert.deepEqual(broken, [], 'these authored answers stopped being accepted');
});

test('every authored stem still catches an inflected form', () => {
    let checked = 0;
    const broken = [];
    for (const spec of acceptSpecs()) {
        for (const alt of AM.acceptAlternatives(spec)) {
            const a = N(alt);
            if (a.length < 4 || /^\d/.test(a)) continue;
            const inflected = a + (/[Ͱ-Ͽἀ-῿]/.test(a) ? 'ος' : 'ing');
            checked++;
            if (!AM.alternativeMatches(a, inflected)) broken.push(a + ' -/-> ' + inflected);
        }
    }
    // 1823 alternatives are 4+ chars and non-numeric, i.e. plausible stems.
    // A floor, not an equality — the point is that the walk is not vacuous.
    assert.ok(checked > 1500, `only ${checked} stems checked — the corpus walk broke`);
    assert.deepEqual(broken.slice(0, 10), [], 'prefix matching regressed for these stems');
});

test('burying an alternative mid-word is rejected across the whole corpus', () => {
    let buried = 0, rejected = 0;
    for (const spec of acceptSpecs()) {
        for (const alt of AM.acceptAlternatives(spec)) {
            const a = N(alt);
            if (!a || /^\d/.test(a)) continue;
            const greek = /[Ͱ-Ͽἀ-῿]/.test(a);
            const probe = (greek ? 'κ' : 'x') + a + (greek ? 'ο' : 'z');
            buried++;
            if (!AM.alternativeMatches(a, probe)) rejected++;
        }
    }
    // Not 100%: an alternative that itself starts with the padding letter, or
    // contains a space, can still legitimately match. The point is that the
    // overwhelming majority no longer do.
    assert.ok(rejected / buried > 0.95,
        `only ${rejected}/${buried} buried probes rejected`);
});

// ── One implementation, not two ──────────────────────────────────────────

test('both graders delegate to the shared matcher', () => {
    const ak = code(read('ar-app/js/answer-key.js'));
    const cf = code(read('ar-app/js/cases-framework.js'));
    for (const [name, src] of [['answer-key.js', ak], ['cases-framework.js', cf]]) {
        assert.match(src, /MARSVET_AnswerMatch/, `${name} must reach the shared matcher`);
        assert.doesNotMatch(src, /a\.length >= 2 && v\.(indexOf\(a\) !== -1|includes\(a\))/,
            `${name} still carries its own substring matcher`);
        assert.doesNotMatch(src, /\.normalize\('NFD'\)/,
            `${name} still carries its own normaliser — that is how the two drifted`);
    }
});

test('the shared matcher is loaded by both pages, and precached', () => {
    // Anchored on the ORDER, not on adjacency. The checks were
    // "<answer-match> immediately followed by <consumer>", which broke the
    // moment index.html gained answer-key.js between them for the revision
    // phase — while the property they exist for (the matcher is parsed before
    // anything that calls it) was still perfectly true. Adjacency was never
    // the requirement.
    const order = (page, first, second) => {
        const src = read(page);
        const a = src.indexOf('<script src="js/' + first + '"></script>');
        const b = src.indexOf('<script src="js/' + second + '"></script>');
        assert.notEqual(a, -1, page + ' no longer loads ' + first);
        assert.notEqual(b, -1, page + ' no longer loads ' + second);
        assert.ok(a < b, page + ' must load ' + first + ' before ' + second);
    };
    order('ar-app/index.html', 'answer-match.js', 'cases-framework.js');
    order('ar-app/hub.html', 'answer-match.js', 'answer-key.js');
    // Wherever answer-key is loaded, the matcher it calls comes first.
    order('ar-app/index.html', 'answer-match.js', 'answer-key.js');
    assert.match(read('ar-app/sw.js'), /'\/js\/answer-match\.js',/,
        'an offline student must get it too, or grading throws');
});

test('open-blank key terms use the same boundary rule', () => {
    // _gradeOpenBlank promotes 0.5 to 1 when the student used a key term. A
    // term buried inside an unrelated word is not evidence they used it.
    const cf = code(read('ar-app/js/cases-framework.js'));
    assert.match(cf, /const hit = this\._AM\.mentionsAnyTerm\(keyTerms, v\);/);
    assert.equal(AM.mentionsAnyTerm(['id'], N('he said')), false);
    assert.equal(AM.mentionsAnyTerm(['id'], N('check the id badge')), true);
});
