/**
 * The teacher grading card shows an answer key.
 *
 * mcRenderSubmissions() draws one card per team report: the report text, a
 * suggested percentage, and a Grade button. The percentage comes from the CASES
 * auto-check, which grades every blank against
 * `writingTask.scaffolding.high.answers` (383 authored answers across 24 locations
 * in two specialisations). A teacher who sees only a wall of filled-in template
 * prose and a number cannot audit it: to disagree they would have to remember the
 * right answer to blank 7 of location 2 of hvac-refrigeration-03 (twelve to
 * twenty-five blanks per report, six scenarios per specialisation), so the
 * suggestion would be the grade in practice. The card therefore shows the key.
 *
 * It emits no new event data. The answers are authored content the Hub already
 * loads (SCENARIOS_DATA), and the report text is already on the submission, so the
 * key is DERIVED at render time. That is why it works on earlier reports, needs no
 * firestore.rules hasOnly() change, and adds no write to a path with known offline
 * problems.
 *
 * The load-bearing part: pairing the team's value with the right blank means
 * recovering per-blank values from a report serialized to flat text. A wrong
 * recovery shows a teacher one blank's answer next to another blank's expected
 * value, which is worse than nothing. So reconstructBlanks() is fail-closed: every
 * static run of template prose must be found, in order, and the recovered count
 * must equal the blank count, or it returns null and the card falls back to the
 * key alone. The tests exercise that against the REAL authored corpus, round-
 * tripping through a port of app.js's own serializer, with adversarial values that
 * impersonate template prose.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import vm from 'node:vm';
import { appSource, hubSource, repoSource } from './source.mjs';

const read = (rel) => repoSource(rel);

const HUB = hubSource();
const APP = appSource();
const CSS_SOURCE = HUB;
const I18N = read('ar-app/js/hub-i18n.js');

// ---------------------------------------------------------------------------
// Load the module under test, and the authored scenario corpus.
// ---------------------------------------------------------------------------

// Loaded with `new Function`, deliberately NOT vm.createContext: a module
// evaluated in a separate realm returns arrays whose prototype is that realm's
// Array, and deepStrictEqual compares prototypes — every round-trip assertion
// below would fail with "same structure but not reference-equal" while the
// code was perfectly correct.
function loadAnswerKey() {
    const src = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/answer-key.js');
    const load = new Function('window', 'module', src + '\nreturn window.AnswerKey;');
    return load({}, { exports: {} });
}

function loadScenarios() {
    const ctx = { window: {}, console };
    vm.createContext(ctx);
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) {
        vm.runInContext(read('ar-app/' + f), ctx, { filename: f });
    }
    return ctx.SCENARIOS_DATA || ctx.window.SCENARIOS_DATA;
}

/** Lift the CASES framework's own gradeAnswerBlank out of the student runtime. */
function loadCasesGrader() {
    const src = read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/cases-framework.js');
    const win = {};
    const mod = { exports: {} };
    const load = new Function('window', 'module', src + '\nreturn module.exports;');
    const Ctor = load(win, mod);
    assert.equal(typeof Ctor, 'function',
        'MARSVETFramework did not export — the grader could not be compared');
    const proto = Ctor.prototype;
    assert.equal(typeof proto.gradeAnswerBlank, 'function',
        'gradeAnswerBlank was renamed; the agreement test below is now vacuous');
    // A prototype-backed instance instead of a hand-listed bag of methods:
    // gradeAnswerBlank touches no other instance state, so a full construction
    // (which wants a DOM) is not needed and would only add failure modes - but
    // enumerating its internals here meant the test broke the moment the
    // grader gained a fourth one. Object.create keeps every prototype member,
    // including the _AM accessor that reaches the shared matcher.
    return (spec, value) => proto.gradeAnswerBlank.call(Object.create(proto), spec, value);
}

const AK = loadAnswerKey();
const DATA = loadScenarios();

/** Every location in the corpus that carries an authored answer key. */
function keyedLocations() {
    const out = [];
    for (const specData of Object.values(DATA)) {
        for (const sc of specData.scenarios || []) {
            (sc.locations || []).forEach((loc, li) => {
                const high = loc && loc.writingTask && loc.writingTask.scaffolding
                    && loc.writingTask.scaffolding.high;
                if (high && Array.isArray(high.answers) && high.answers.length) {
                    out.push({ id: sc.id, li, loc, high });
                }
            });
        }
    }
    return out;
}

const KEYED = keyedLocations();

/**
 * app.js's serializer, ported: renderStructuredTemplate turns each `___` run
 * into an <input> and each `[ ]`/`[X]` into a checkbox, a run of `═` into an
 * <hr>, and joins lines with <br>. _serializeStructuredTemplate then flattens
 * that back: input → value || '___', checkbox → '[X]'/'[ ]', <br> → '\n',
 * <hr> → '\n---\n', then collapses 3+ newlines and trims.
 *
 * Round-tripping through the port is what makes the reconstruction tests real
 * instead of a restatement of the implementation.
 */
function serializeLikeApp(template, values, checks) {
    let vi = 0, ci = 0;
    const out = String(template).split('\n').map((rawLine) => (
        rawLine.replace(/═+/g, '\u0000HR\u0000').replace(/(___+|\[ \]|\[X\])/g, (tok) => {
            if (tok.charAt(0) === '_') { const v = values[vi++]; return v || '___'; }
            return checks[ci++] ? '[X]' : '[ ]';
        })
    )).join('\n');
    return out.replace(/\u0000HR\u0000/g, '\n---\n').replace(/\n{3,}/g, '\n\n').trim();
}

const blankCount = (tpl) => (tpl.match(/___+/g) || []).length;
const checkCount = (tpl) => (tpl.match(/\[ \]|\[X\]/g) || []).length;

// ---------------------------------------------------------------------------
// The premise. Verify it before trusting anything built on it.
// ---------------------------------------------------------------------------

test('the corpus actually carries an answer key worth showing', () => {
    assert.ok(KEYED.length >= 20,
        `only ${KEYED.length} locations carry answers — the premise moved`);
    let blanks = 0;
    for (const k of KEYED) {
        assert.equal(typeof k.high.template, 'string',
            `${k.id}[${k.li}] template is not a plain string`);
        assert.equal(blankCount(k.high.template), k.high.answers.length,
            `${k.id}[${k.li}]: ${blankCount(k.high.template)} blanks vs ${k.high.answers.length} answers`);
        blanks += k.high.answers.length;
    }
    assert.ok(blanks > 300, `only ${blanks} authored blanks`);
});

// ---------------------------------------------------------------------------
// Labels — the teacher must read the name the student read.
// ---------------------------------------------------------------------------

test('blankLabels reproduces app.js\'s own aria-label derivation', () => {
    // The port is only trustworthy if the source it copies still says what it
    // said. The four transforms below are the ones that decide a label; if any is
    // edited in app.js without editing answer-key.js, the teacher starts
    // seeing a different field name from the student.
    const at = APP.indexOf('const labelSrc = prefix');
    assert.notEqual(at, -1, 'app.js\'s label derivation moved');
    const derivation = APP.slice(at, APP.indexOf('fieldOrdinal++;', at));
    for (const step of [
        /\.replace\(\/\^\\s\*\[•\\-\\\*\]\\s\*\/, ''\)/,
        /\.replace\(\/\[:\\-\]\\s\*\$\/, ''\)/,
        /\.replace\(\/\\s\+\/g, ' '\)/,
    ]) {
        assert.match(derivation, step, 'app.js changed a label transform');
    }
    const KEY = read('ar-app/js/answer-key.js');
    assert.match(KEY, /\.replace\(\/\^\\s\*\[•\\-\\\*\]\\s\*\/, ''\)/);
    assert.match(KEY, /\.replace\(\/\[:\\-\]\\s\*\$\/, ''\)/);
    assert.match(KEY, /Fill in the blank/, 'the numbered fallback is missing');
});

test('every blank in the corpus gets a non-empty label', () => {
    // A blank labelled '' is a row the teacher cannot identify.
    for (const k of KEYED) {
        const labels = AK.blankLabels(k.high.template);
        assert.equal(labels.length, k.high.answers.length,
            `${k.id}[${k.li}] label count drifted from the answers array`);
        labels.forEach((l, i) => assert.ok(String(l).trim().length > 0,
            `${k.id}[${k.li}] blank ${i} has no label`));
    }
});

test('a label is the prose before the blank, not the whole line', () => {
    const labels = AK.blankLabels([
        'TEMPERATURE CHECK:',
        'Actual temperature: ___ °C',
        '• Coil condition: _______________',
    ].join('\n'));
    assert.deepEqual(labels, ['Actual temperature', 'Coil condition']);
});

test('a blank standing alone inherits the heading above it', () => {
    // The fallback that stops an unrelated earlier label leaking down.
    const labels = AK.blankLabels('SECTION 4 — THE MINISTRY MOTTO\n"___"');
    assert.deepEqual(labels, ['THE MINISTRY MOTTO']);
});

// ---------------------------------------------------------------------------
// Grading — the mirror and the auto-grade must never disagree.
// ---------------------------------------------------------------------------

test('gradeBlank agrees with cases-framework on the whole authored corpus', () => {
    const cases = loadCasesGrader();
    let compared = 0;
    for (const k of KEYED) {
        k.high.answers.forEach((spec) => {
            if (spec == null) return;              // 'open' has no CASES equivalent
            // The authored answer itself, near-misses of it, and junk.
            const probes = [''];
            if (spec.accept) {
                for (const alt of [].concat(spec.accept.en || [], spec.accept.el || [], spec.accept.also || [])) {
                    probes.push(alt, String(alt).toUpperCase(),
                        'the ' + alt, String(alt).slice(0, 2), alt + ' 45');
                }
            }
            if (spec.num) probes.push(String(spec.num.value), String(spec.num.value + 1),
                spec.num.value + ' ' + (spec.unit || ''), 'about ' + spec.num.value);
            if (spec.range) probes.push(String(spec.range.min), String(spec.range.max),
                String(spec.range.max + 5), String(spec.range.min - 5));
            probes.push('45', 'δεν ξέρω', '   ', 'N/A');
            for (const p of probes) {
                const mine = AK.gradeBlank(spec, p);
                const theirs = cases(spec, p);
                assert.equal(mine, theirs,
                    `disagreement on ${JSON.stringify(p)} for ${JSON.stringify(spec.accept || spec.num || spec.range)}`);
                compared++;
            }
        });
    }
    assert.ok(compared > 1000, `only ${compared} comparisons — the corpus walk broke`);
});

test('an everyday wording counts, and no key that a person reads shows it', () => {
    const spec = { accept: { en: ['was not informed'], el: ['δεν ενημερώθηκε'], also: ['not told', 'nobody told'] } };
    for (const answer of ['She was not told', 'nobody told her', 'was not informed']) assert.equal(AK.gradeBlank(spec, answer), 'correct', answer);
    for (const lang of ['en', 'el']) assert.equal(AK.expectedText(spec, lang), 'was not informed');
    assert.equal(AK.firstAnswer(spec), 'was not informed');
    let carried = 0;
    for (const k of KEYED) for (const real of k.high.answers) {
        if (!real?.accept?.also) continue;
        carried++;
        const bare = { ...real, accept: { en: real.accept.en, el: real.accept.el } };
        assert.equal(AK.expectedText(real, 'en', k.loc), AK.expectedText(bare, 'en', k.loc));
        assert.equal(AK.firstAnswer(real, k.loc), AK.firstAnswer(bare, k.loc));
    }
    assert.ok(carried > 200, `only ${carried} keys carry everyday wordings`);
});

test('an open blank is reported as open, not as wrong', () => {
    // 142 of the 383 authored blanks are open. Marking them wrong would make
    // every report look like a failure.
    assert.equal(AK.gradeBlank(null, ''), 'open');
    assert.equal(AK.gradeBlank(null, 'anything at all'), 'open');
    assert.equal(AK.gradeBlank(undefined, 'x'), 'open');
});

// ---------------------------------------------------------------------------
// Expected-answer rendering.
// ---------------------------------------------------------------------------

test('every authored spec shape renders to something readable', () => {
    assert.equal(AK.expectedText({ num: { value: 6, tol: 0.5 }, unit: '°C' }, 'en'), '6 °C (±0.5)');
    assert.equal(AK.expectedText({ num: { value: 6, tol: 0 }, unit: '°C' }, 'en'), '6 °C');
    assert.equal(AK.expectedText({ range: { min: 2, max: 4 }, unit: '°C' }, 'en'), '2–4 °C');
    assert.equal(AK.expectedText({ accept: { en: ['ice', 'frost'], el: ['πάγος'] } }, 'en'), 'ice / frost');
    assert.equal(AK.expectedText(null, 'en'), '');
});

// A Greek hub must not show «παγο / παγωμ / παγετ» as the expected answer
// beside an English report. The report is English, so
// the key is English in either language, in whole words, each spelling once.
// The matcher is untouched: these are display rules only.
test('R3: a Greek hub shows the English answer, never the Greek stems', () => {
    const spec = { accept: { en: ['ice', 'frost'], el: ['παγο', 'παγωμ', 'παγετ'] } };
    assert.equal(AK.expectedText(spec, 'el'), 'ice / frost');
    assert.equal(AK.expectedText(spec, 'en'), 'ice / frost');
    // Greek strays inside the English list are matching data too.
    assert.equal(AK.expectedText({ accept: { en: ['9 am', '9 π.μ.', '???'] } }, 'el'), '9 am');
});

test('R3: a stem is spelt out as the word the location uses', () => {
    const loc = { intro: { en: 'The guest has a nut allergy. Allergies must be logged. Her donation was approved.' } };
    const spec = { accept: { en: ['dietary', 'allerg', 'approv', 'donat'] } };
    assert.equal(AK.expectedText(spec, 'el', loc), 'dietary / allergy / approved / donation');
});

test('a name or a code keeps the capitals of the station\'s texts', () => {
    const loc = { text: 'Ms Brennan has the route code MA-45. Heat was found. The heat rose.', desk: 'Guest Relations desk: open' };
    const spec = { accept: { en: ['brennan', 'ma-45', 'guest relations', 'heat', 'xk-7'] } };
    assert.equal(AK.expectedText(spec, 'en', loc), 'Brennan / MA-45 / Guest Relations / heat / xk-7');
    // Without the texts, as the key writes them.
    assert.equal(AK.expectedText(spec, 'en'), 'brennan / ma-45 / guest relations / heat / xk-7');
    // The matcher asks for no capitals, whatever the teacher reads.
    assert.equal(AK.gradeBlank(spec, 'ma-45'), 'correct');
});

test('an ordinary word gets no capital from the start of a line, a label, a quotation or a tick box, nor from stress', () => {
    const loc = {
        form: 'Briefing or start: ____\nFan speed: Reduced\n[ ] Normal  [ ] Reduced',
        task: 'Note that NO ice is present.',
        log: '• Poor window sealing\nTechnician\'s answer: \'Working fine\'\n│ Copper pipe, 1/4 inch'
    };
    const spec = { accept: { en: ['briefing', 'reduced', 'normal', 'poor', 'working fine', 'copper', 'no ice'] } };
    assert.equal(AK.expectedText(spec, 'en', loc), 'briefing / reduced / normal / poor / working fine / copper / no ice');
    // In the stories too: the fan of the first cooler runs "reduced".
    const cooler = KEYED.find((k) => k.id === 'hvac-refrigeration-01' && k.li === 0);
    const words = cooler.high.answers.map((a) => AK.expectedText(a, 'en', cooler.loc));
    assert.ok(words.some((w) => /(^| \/ )reduced( \/ |$)/.test(w)), words.join(' | '));
    assert.ok(!words.some((w) => /Reduced/.test(w)), words.join(' | '));
});

test('R3: a real word is never turned into a different word', () => {
    const loc = { text: 'Her testimony shows a shortage of slow-building pressure.' };
    const spec = { accept: { en: ['test', 'short', 'slow'] } };
    assert.equal(AK.expectedText(spec, 'en', loc), 'test / short / slow');
});

test('R3: spelling variants of one answer show once', () => {
    const spec = { accept: { en: ['wi-fi', 'wifi', '09:15', '9:15', '9.15', '18,500', '18.500', '18500', 'sea view', 'sea-view'] } };
    assert.equal(AK.expectedText(spec, 'en'), 'wi-fi / 09:15 / 18,500 / sea view');
});

test('R3: no expected answer in the corpus shows Greek letters or an empty cell', () => {
    for (const k of KEYED) {
        for (const lang of ['en', 'el']) {
            const m = AK.buildMirror(k.loc, '', lang);
            if (!m) continue;
            m.rows.forEach((r, i) => {
                if (r.open) return;
                assert.ok(r.expected.trim().length > 0, `${k.id}[${k.li}] blank ${i} renders nothing in ${lang}`);
                assert.doesNotMatch(r.expected, /[Ͱ-Ͽἀ-῿]/,
                    `${k.id}[${k.li}] blank ${i} shows Greek in ${lang}: ${r.expected}`);
            });
        }
    }
});

test('R3: the teacher\'s key does not print the students\' hints', () => {
    // The hints are what students read while writing; under "Expected" they
    // read as part of the key.
    const start = HUB.indexOf('const rows = mirror.rows.map(');
    const end = HUB.indexOf('const note = mirror.aligned');
    assert.ok(start > 0 && end > start, 'the key rows renderer moved; point this test at it');
    assert.doesNotMatch(HUB.slice(start, end), /r\.hint/);
    assert.doesNotMatch(HUB, /mc-key-hint/);
});

test('a missing Greek list falls back to English rather than an empty cell', () => {
    // Showing a Greek-reading teacher nothing, where an answer exists, is the
    // panels-that-said-nothing failure again.
    assert.equal(AK.expectedText({ accept: { en: ['bottom'] } }, 'el'), 'bottom');
});

test('no authored spec renders an empty expected answer', () => {
    for (const k of KEYED) {
        k.high.answers.forEach((spec, i) => {
            if (spec == null) return;
            for (const lang of ['en', 'el']) {
                assert.ok(AK.expectedText(spec, lang).trim().length > 0,
                    `${k.id}[${k.li}] blank ${i} renders nothing in ${lang}`);
            }
        });
    }
});

// ---------------------------------------------------------------------------
// Reconstruction — the load-bearing part.
// ---------------------------------------------------------------------------

test('every keyed location round-trips through app.js\'s serializer', () => {
    for (const k of KEYED) {
        const tpl = k.high.template;
        const n = blankCount(tpl);
        const values = Array.from({ length: n }, (_, i) => (i % 4 === 3 ? '' : 'VAL' + i));
        const checks = Array.from({ length: checkCount(tpl) }, (_, i) => i % 2 === 0);
        const got = AK.reconstructBlanks(tpl, serializeLikeApp(tpl, values, checks));
        assert.deepEqual(got, values, `${k.id}[${k.li}] did not round-trip`);
    }
});

test('values that impersonate template prose still land in the right blank', () => {
    // The failure the whole design guards against: a team writes "Status:
    // READY FOR PRESSURE TEST" into a blank and the walk anchors on it as if
    // it were the template's own prose, shifting every later pairing by one.
    const NASTY = [
        'Date: 12/05', '___', 'Normal', '[X] yes', 'ΕΛΕΓΧΟΣ: εντάξει', '6 °C',
        'because the coil is iced and the fan is weak, see TEMPERATURE CHECK above',
        '2-4', 'N/A', 'Technician(s)', '1.', 'Status: READY FOR PRESSURE TEST',
        'we did not know', '   spaced   ', 'a'.repeat(200), '---', 'ODU-1 (Floors 1-3)',
    ];
    let cases = 0;
    for (const k of KEYED) {
        const tpl = k.high.template;
        const n = blankCount(tpl);
        const nc = checkCount(tpl);
        for (let seed = 0; seed < NASTY.length; seed++) {
            const values = Array.from({ length: n }, (_, i) => NASTY[(i * 7 + seed * 13) % NASTY.length]);
            const checks = Array.from({ length: nc }, (_, i) => (i + seed) % 2 === 0);
            const got = AK.reconstructBlanks(tpl, serializeLikeApp(tpl, values, checks));
            const want = values.map((v) => (v.trim() === '___' ? '' : v.trim()));
            assert.deepEqual(got, want, `${k.id}[${k.li}] seed ${seed}`);
            cases++;
        }
    }
    assert.ok(cases > 300, `only ${cases} adversarial cases ran`);
});

test('reconstruction refuses rather than guesses when the report does not fit', () => {
    // Reports predating a template edit, freeform textarea submissions, and
    // custom scenarios all land here. Every one of them must return null.
    const tpl = 'Date: ___\nTechnician: ___';
    assert.equal(AK.reconstructBlanks(tpl, 'something else entirely'), null);
    assert.equal(AK.reconstructBlanks(tpl, ''), null);
    assert.equal(AK.reconstructBlanks('', 'Date: x'), null);
    assert.equal(AK.reconstructBlanks('no blanks here', 'no blanks here'), null);
    // Two blanks side by side on one line cannot be split unambiguously.
    assert.equal(AK.reconstructBlanks('Pair: ___ ___', 'Pair: a b'), null);
});

test('a template carrying the walk\'s own sentinel is refused, not mis-split', () => {
    // The skeleton walk marks blanks with . If a template ever contained
    // that character the split would produce an extra part and every pairing
    // after it would be one row out of step — the exact harm the module
    // exists to prevent, arriving silently.
    const tpl = 'Date: ___\nOddfield: ___';
    assert.equal(AK.reconstructBlanks(tpl, 'Date: x\nOddfield: y'), null);
});

test('an empty blank comes back empty, not as three underscores', () => {
    const tpl = 'Date: ___\nTechnician: ___';
    assert.deepEqual(AK.reconstructBlanks(tpl, 'Date: ___\nTechnician: Maria'), ['', 'Maria']);
});

// ---------------------------------------------------------------------------
// buildMirror — what the card actually renders.
// ---------------------------------------------------------------------------

test('buildMirror pairs the team\'s value with the right expected answer', () => {
    const k = KEYED.find((x) => x.id === 'hvac-refrigeration-01' && x.li === 0);
    assert.ok(k, 'the sample location moved');
    const tpl = k.high.template;
    const n = blankCount(tpl);
    const labels = AK.blankLabels(tpl);
    const values = Array.from({ length: n }, () => '');
    // Answer the numeric blank correctly and leave the rest empty.
    const numIdx = k.high.answers.findIndex((s) => s && s.num);
    assert.notEqual(numIdx, -1, 'this location no longer has a numeric blank');
    values[numIdx] = String(k.high.answers[numIdx].num.value);

    const report = serializeLikeApp(tpl, values, Array.from({ length: checkCount(tpl) }, () => false));
    const mirror = AK.buildMirror(k.loc, report, 'en');
    assert.ok(mirror, 'no mirror was built for a location that has a key');
    assert.equal(mirror.aligned, true);
    assert.equal(mirror.rows.length, k.high.answers.length);
    assert.equal(mirror.rows[numIdx].status, 'correct');
    assert.equal(mirror.rows[numIdx].value, String(k.high.answers[numIdx].num.value));
    assert.equal(mirror.rows[numIdx].label, labels[numIdx]);
    // Every other factual blank was left empty, and says so.
    mirror.rows.forEach((r, i) => {
        if (i === numIdx || r.open) return;
        assert.equal(r.status, 'empty', `blank ${i} should read as empty`);
    });
    assert.equal(mirror.counts.correct, 1);
});

test('buildMirror still returns the key when the report cannot be aligned', () => {
    // The fallback. A teacher who cannot see which value went where must
    // still get the answers.
    const k = KEYED[0];
    const mirror = AK.buildMirror(k.loc, 'a report from an older template', 'en');
    assert.ok(mirror);
    assert.equal(mirror.aligned, false);
    assert.equal(mirror.rows.length, k.high.answers.length);
    assert.ok(mirror.rows.some((r) => r.expected.length > 0), 'the key itself vanished too');
    mirror.rows.forEach((r) => assert.equal(r.value, null,
        'an unaligned mirror must not claim to know what the team wrote'));
});

test('buildMirror refuses a location whose template and key disagree', () => {
    // A template edited without its answers array. Rendering the key off by
    // one is exactly the harm answer-key.js exists to prevent.
    const broken = { writingTask: { scaffolding: { high: {
        template: 'A: ___\nB: ___\nC: ___',
        answers: [null, null],
    } } } };
    assert.equal(AK.buildMirror(broken, 'A: x\nB: y\nC: z', 'en'), null);
});

test('buildMirror returns null for a location with no key at all', () => {
    assert.equal(AK.buildMirror({}, 'text', 'en'), null);
    assert.equal(AK.buildMirror({ writingTask: { scaffolding: { high: { template: 'A: ___' } } } }, 'A: x', 'en'), null);
});

// ---------------------------------------------------------------------------
// The Hub actually uses it, and only the Hub does.
// ---------------------------------------------------------------------------

test('the Hub loads the module', () => {
    assert.match(HUB, /<script src="js\/answer-key\.js"><\/script>/);
});

test('it loads before the grading code that calls it', () => {
    const mod = HUB.indexOf('js/answer-key.js');
    const call = HUB.indexOf('AnswerKey.buildMirror');
    assert.notEqual(mod, -1);
    assert.notEqual(call, -1);
    assert.ok(mod < call, 'the grading pane would call an undefined global');
});

test('the answer key renderer is only where a student can legitimately use it', () => {
    // The answers ship to students
    // regardless — `scenarios-hvac.js` and `scenarios-tourism.js` are loaded
    // by index.html and carry the authored `answers` arrays in full
    // (`"accept": {"en": ["4","four"], ...}`), because cases-framework.js
    // grades against them ON THE DEVICE and cannot do that without them.
    // Withholding the RENDERER would hide nothing: it would only stop the app
    // from showing an answer deliberately, while every answer stays readable to
    // anyone who opened devtools. Students see the correct responses once they
    // have finished the course (the revision phase). What is worth holding is
    // the narrower, true property: the renderer belongs on the two
    // surfaces that have a legitimate use for it, and nowhere else.
    const ALLOWED = ['ar-app/hub.html', 'ar-app/index.html'];
    const FORBIDDEN = ['ar-app/scene-viewer.html', 'ar-app/student-login.html',
                       'ar-app/student-progress.html', 'ar-app/paper-survey.html'];
    for (const page of ALLOWED) {
        assert.ok(read(page).includes('answer-key.js'),
            `${page} should load the answer key`);
    }
    for (const page of FORBIDDEN) {
        assert.ok(!read(page).includes('answer-key.js'),
            `${page} has no use for the answer key — do not widen its reach by habit`);
    }
});

test('and it only RENDERS once the course is finished', () => {
    // The real control is not which page parses the module, it is when the
    // app puts an answer on screen. Only the revision path calls it.
    const app = appSource();
    const calls = app.match(/_renderRevisionAnswers\(/g) || [];
    assert.equal(calls.length, 2, 'expected one definition and one call site');
    const at = app.indexOf('this._renderRevisionAnswers(location)');
    assert.notEqual(at, -1, 'the only call site moved');
    const before = app.slice(Math.max(0, at - 400), at);
    assert.match(before, /if \(this\._revisionReadOnly\(\)\) \{/,
        'the answer render must sit behind the revision gate');
});

test('the mirror renders both columns', () => {
    assert.match(HUB, /mc-grading-split/, 'the two-column shell is missing');
    assert.match(HUB, /function mcRenderAnswerMirror\(/);
    // The mirror must reach the pending AND the graded card. The defect
    // was those two views rendering the same report differently; a mirror on
    // only one of them is that defect again. Counted as CALL sites — the
    // definition matches a bare name too, and would make the count pass with zero
    // callers.
    const calls = HUB.match(/\$\{mcRenderAnswerMirror\(/g) || [];
    assert.equal(calls.length, 2,
        `the mirror is rendered from ${calls.length} card(s); pending and graded both need it`);
});

test('it collapses to one column on a phone', () => {
    // Teachers grade on a phone between classes; two columns at 390px would
    // make both unreadable.
    const at = CSS_SOURCE.indexOf('.mc-grading-split {');
    assert.notEqual(at, -1);
    const block = CSS_SOURCE.slice(at, at + 900);
    assert.match(block, /grid-template-columns:\s*1fr;/,
        'the base (narrow) rule must be a single column');
    // The pane's own width decides, not the window's: beside the
    // Needs-attention panel a window-wide rule would leave the report in a 230px
    // strip.
    assert.match(CSS_SOURCE, /#mc-sub-grading \{ container-type: inline-size; \}/);
    assert.match(CSS_SOURCE, /@container \(min-width: 820px\)[\s\S]{0,400}\.mc-grading-split \{[\s\S]{0,200}grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\);/,
        'the two-column rule must be the wide-pane enhancement, not the default');
    assert.doesNotMatch(CSS_SOURCE, /@media \(min-width: 900px\)\s*\{\s*\.mc-grading-split/);
});

test('the team\'s value and the expected answer are both escaped', () => {
    // Student free text and authored content both land in innerHTML here.
    const at = HUB.indexOf('function mcRenderAnswerMirror');
    assert.notEqual(at, -1);
    const body = HUB.slice(at, HUB.indexOf('\n        }', at));
    assert.ok(body.length > 400, 'the extracted renderer is suspiciously short');
    assert.match(body, /esc\(r\.value/, 'the team\'s own text is injected raw');
    assert.match(body, /esc\(r\.expected\)/, 'the authored answer is injected raw');
    assert.match(body, /esc\(r\.label\)/);
});

// ---------------------------------------------------------------------------
// Bilingual, like every other string in MARS-VET.
// ---------------------------------------------------------------------------

test('every new grading-mirror string ships EN and EL', () => {
    const keys = [
        'hub.mc.grading.mirrorTitle',
        'hub.mc.grading.mirrorReport',
        'hub.mc.grading.mirrorKey',
        'hub.mc.grading.mirrorField',
        'hub.mc.grading.mirrorTeamWrote',
        'hub.mc.grading.mirrorExpected',
        'hub.mc.grading.mirrorOpen',
        'hub.mc.grading.mirrorBlank',
        'hub.mc.grading.mirrorCorrect',
        'hub.mc.grading.mirrorWrong',
        'hub.mc.grading.mirrorUnknown',
        'hub.mc.grading.mirrorUnaligned',
        'hub.mc.grading.mirrorNoKey',
        'hub.mc.grading.mirrorTally',
    ];
    for (const key of keys) {
        const at = I18N.indexOf(`'${key}'`);
        assert.notEqual(at, -1, key + ' is not defined');
        const entry = I18N.slice(at, at + 600);
        assert.match(entry, /en: '/, key + ' needs English');
        assert.match(entry, /el: '/, key + ' needs Greek');
        assert.match(entry, /[Ͱ-Ͽ]/, key + "'s Greek is not Greek");
    }
});

test('the Hub resolves those keys through hubT, not hard-coded English', () => {
    const at = HUB.indexOf('function mcRenderAnswerMirror');
    const body = HUB.slice(at, HUB.indexOf('\n        }', at));
    assert.match(body, /hubT\('hub\.mc\.grading\.mirrorExpected'/);
    assert.match(body, /hubT\('hub\.mc\.grading\.mirrorTeamWrote'/);
});

// ---------------------------------------------------------------------------
// Adversarial: a student must not be able to hang their teacher's screen.
// ---------------------------------------------------------------------------

test('a hostile report cannot make the mirror slow', () => {
    // reconstructBlanks() builds a RegExp out of template prose and runs it
    // over text a STUDENT typed. If any input made that super-linear, one
    // student could freeze the grading pane — and it renders every pending
    // card on the page, so it would take the whole screen with it.
    //
    // Measured, not assumed: the budget is generous enough not to be flaky on
    // a loaded CI runner, and still ~1000x below anything a person would call
    // a hang.
    const k = KEYED.reduce((a, b) => (b.high.template.length > a.high.template.length ? b : a));
    const tpl = k.high.template;
    const n = blankCount(tpl);
    const checks = Array.from({ length: checkCount(tpl) }, (_, i) => i % 2 === 0);

    const PAYLOADS = [
        ['half a megabyte in one blank', 'A'.repeat(500000)],
        ['ten thousand spaces', ' '.repeat(10000) + 'x'],
        ['regex metacharacters', '\\'.repeat(5000) + '((((('],
        ['the template\'s own prose, repeated', 'Date: Technician: Client: '.repeat(500)],
        ['a near-miss of every anchor', 'Date'.repeat(10000)],
    ];

    for (const [name, payload] of PAYLOADS) {
        const values = Array.from({ length: n }, (_, i) => (i === 3 ? payload : 'v' + i));
        const report = serializeLikeApp(tpl, values, checks);
        const t0 = process.hrtime.bigint();
        const got = AK.reconstructBlanks(tpl, report);
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        assert.ok(ms < 2000, `${name}: took ${ms.toFixed(0)}ms on a ${report.length}b report`);
        // And it must still be CORRECT, not fast because it gave up.
        assert.ok(Array.isArray(got), `${name}: refused a report that does align`);
        assert.equal(got[3], String(payload).trim(), `${name}: recovered the wrong value`);
    }
});

test('every blank hostile at once still aligns exactly', () => {
    // The strongest version: every blank carries text that impersonates the
    // template's own first anchor. Values are compared TRIMMED because
    // reconstructBlanks trims by design — comparing untrimmed is what made
    // the case look like a mis-alignment the first time it was run.
    const k = KEYED.reduce((a, b) => (b.high.template.length > a.high.template.length ? b : a));
    const tpl = k.high.template;
    const n = blankCount(tpl);
    const val = 'Date: '.repeat(2000);
    const report = serializeLikeApp(tpl, Array.from({ length: n }, () => val),
        Array.from({ length: checkCount(tpl) }, () => false));
    const got = AK.reconstructBlanks(tpl, report);
    assert.ok(Array.isArray(got), 'refused a report built from its own template');
    assert.equal(got.length, n);
    assert.ok(got.every((g) => g === val.trim()),
        'a value impersonating the first anchor shifted the alignment');
});
