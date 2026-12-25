/**
 * Field-level (answer-key) grading in cases-framework.js.
 *
 * Regression guard for the production bug where a student typed junk
 * ("DSADS") into 3 of ~12 template blanks, left the rest empty, and got
 * "Good Teamwork! 50%" — the score came from a length-only fallback that
 * counted the template's OWN boilerplate as 150 words.
 *
 * Exercises the real condenser location (hvac-refrigeration-01 loc[1])
 * end-to-end: extractRequiredInfoElements → setRequiredInfoElements →
 * validateInfoIntegration with the authored answers array.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const AR_APP = resolve(here, '..', '..', 'ar-app');

function makeContext() {
    const storage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    const document = {
        // A script tag runs MID-PARSE, so 'loading' is the honest value for
        // a stub standing in for the document while app.js is evaluated.
        // app.js now boots on readystatechange rather than DOMContentLoaded
        // (a hung deferred script means the latter never fires), and without
        // 'loading' the stub read as already-parsed and constructed the whole app
        // against a DOM that has none of its elements. The suite is about the
        // grading data, not the boot.
        readyState: 'loading',
        addEventListener() {}, getElementById() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; },
        body: {}, documentElement: {},
    };
    const window = {
        document, addEventListener() {}, dispatchEvent() {},
        localStorage: storage, location: { search: '' }, navigator: { userAgent: 'node' },
        app: { currentLanguage: 'en' },
    };
    window.window = window;
    return vm.createContext({
        console: { log() {}, warn() {}, error() {} },
        window, document, localStorage: storage, sessionStorage: storage,
        navigator: window.navigator, location: window.location,
        setTimeout, clearTimeout, setInterval, clearInterval,
        alert() {}, URLSearchParams,
        CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } },
    });
}

const ctx = makeContext();
vm.runInContext(readFileSync(resolve(AR_APP, 'scenarios-data.js'), 'utf8'), ctx, { filename: 'scenarios-data.js' });
vm.runInContext(appSource(), ctx, { filename: 'app.js' });
vm.runInContext(readFileSync(resolve(AR_APP, 'js', 'answer-match.js'), 'utf8'), ctx, { filename: 'answer-match.js' });
vm.runInContext(readFileSync(resolve(AR_APP, 'js', 'cases-framework.js'), 'utf8'), ctx, { filename: 'cases-framework.js' });

const CASES = vm.runInContext('window.CASES', ctx);
const app = vm.runInContext('Object.create(MARSVETApp.prototype)', ctx);
const DATA = vm.runInContext('SCENARIOS_DATA', ctx);

const condenser = DATA['hvac-refrigeration'].scenarios
    .find((s) => s.id === 'hvac-refrigeration-01').locations[1];
const ANSWERS = condenser.writingTask.scaffolding.high.answers;
const TEMPLATE = condenser.writingTask.scaffolding.high.template;
const BLANKS = (TEMPLATE.match(/_{3,}/g) || []).length;

function initCondenser() {
    CASES.initializeScenario('hvac-refrigeration-01', { currentRole: 'recorder', teamName: 't' });
    const req = app.extractRequiredInfoElements(condenser);
    CASES.setRequiredInfoElements(1, req);
    return req;
}

// Build a stats blob the way App._getWritingResponseStats() does.
function statsFor(fieldValues) {
    const filled = fieldValues.filter((v) => (v || '').trim().length > 0).length;
    return {
        mode: 'structured',
        totalFields: fieldValues.length,
        filledFields: filled,
        totalChecks: 4,
        checkedChecks: 0,
        fieldValues,
        fieldLabels: fieldValues.map((_, i) => `Blank ${i + 1}`),
        userText: fieldValues.map((v) => (v || '').trim()).filter(Boolean).join('\n'),
        answers: ANSWERS,
    };
}

// Derive a correct value for each authored blank WITHOUT hardcoding content:
// accept → first EN alternative, num → the value (+unit), range → midpoint,
// open (null) → a substantial sentence.
function correctValues() {
    return ANSWERS.map((spec) => {
        if (spec === null) {
            return 'The team discussed this section together and recorded the shared findings clearly.';
        }
        if (spec.num) return `${spec.num.value} ${spec.unit || ''}`.trim();
        if (spec.range) return `${(spec.range.min + spec.range.max) / 2} ${spec.unit || ''}`.trim();
        return spec.accept.en[0] || spec.accept.el[0];
    });
}

test('condenser answers array is present and aligned', () => {
    assert.ok(Array.isArray(ANSWERS));
    assert.equal(ANSWERS.length, BLANKS);
    assert.ok(ANSWERS.some((a) => a && a.num), 'condenser has a numeric blank (pressure)');
});

test('production repro: 3 junk fields of a mostly-empty template score < 0.2 (was 50%)', () => {
    initCondenser();
    const values = ANSWERS.map(() => '');
    values[0] = 'DSADS';
    values[1] = 'SDDF';
    values[2] = 'QWERT';
    const stats = statsFor(values);
    // The serialized response the app would produce still contains the
    // template's own prose — the scorer must NOT count it.
    const serialized = TEMPLATE.replace(/_{3,}/, 'DSADS');
    const r = CASES.validateInfoIntegration(1, serialized, stats);
    assert.ok(r.score < 0.2, `junk must score < 0.2, got ${r.score}`);
    assert.ok(!r.unvalidated, 'answers path grades — result is validated');
    assert.equal(r.graded, 'answers');
    const msgs = r.feedback.map((f) => f.message).join(' ');
    assert.ok(!/Response recorded \(\d+ words\)/.test(msgs),
        'must not fall into the length-only "Response recorded" fallback');
});

test('correct authored answers score > 0.7', () => {
    initCondenser();
    const r = CASES.validateInfoIntegration(1, 'serialized text (ignored)', statsFor(correctValues()));
    assert.equal(r.graded, 'answers');
    assert.ok(r.score > 0.7, `correct answers must score > 0.7, got ${r.score}`);
    assert.equal(r.breakdown.factualCorrect, r.breakdown.factualTotal,
        'every keyed blank graded correct');
});

test('wrong-but-filled never outscores correct', () => {
    initCondenser();
    const wrongValues = ANSWERS.map((spec) => {
        if (spec === null) return 'DSADS';
        if (spec.num || spec.range) return '99999 nonsense';
        return 'completely unrelated wrong entry';
    });
    const wrong = CASES.validateInfoIntegration(1, 'x', statsFor(wrongValues));
    initCondenser();
    const right = CASES.validateInfoIntegration(1, 'x', statsFor(correctValues()));
    assert.ok(wrong.score < right.score, `wrong (${wrong.score}) must be < correct (${right.score})`);
    assert.equal(wrong.breakdown.factualCorrect, 0, 'wrong-but-filled factual blanks earn 0');
});

// Found 25 Dec 2026: with every blank it asks for filled in ("11 of 11"), the report of week
// 1's first station got 7 open answers and lost marks for the words of "[ ] Other: ___", an
// option nobody had ticked. Fails without the change (7 open answers, 98 of 100).
test('a complete report gets full marks without the words of an option nobody ticked', () => {
    const cooler = DATA['hvac-refrigeration'].scenarios.find((s) => s.id === 'hvac-refrigeration-01').locations[0];
    const { answers } = cooler.writingTask.scaffolding.high, other = answers.length - 1;
    assert.equal(answers[other], null);
    CASES.initializeScenario('hvac-refrigeration-01', { currentRole: 'recorder', teamName: 't' });
    const req = app.extractRequiredInfoElements(cooler);
    CASES.setRequiredInfoElements(0, req);
    const cards = Object.values(req).flat().map((item) => item.terms[0]).join('; ');
    const values = answers.map((spec, i) => (spec === null ? `The whole team agreed on this part together: ${cards}` : spec.num ? String(spec.num.value) : spec.accept.en[0]))
        .map((v, i) => (i === other ? '' : v));
    const check = (optionalBlanks) => CASES.validateInfoIntegration(0, 'x', { ...statsFor(values), answers, optionalBlanks });
    const unticked = check([other]), ticked = check([]);
    assert.deepEqual([unticked.breakdown.openEarned, unticked.breakdown.openTotal, unticked.score], [other - 5, other - 5, 1]);
    assert.equal(ticked.breakdown.openTotal, other - 4, 'ticked: its words are asked for');
    assert.ok(ticked.score < 1);
    assert.equal(CASES.validateInfoIntegration(0, 'x', { ...statsFor(values), answers }).score, ticked.score, 'a form read without its boxes, as before');
});

test('empty template stays at score 0 (guard preserved)', () => {
    initCondenser();
    const values = ANSWERS.map(() => '');
    const stats = statsFor(values);
    const r = CASES.validateInfoIntegration(1, TEMPLATE, stats);
    assert.equal(r.score, 0);
});

test('per-blank feedback uses the authored hint, never the expected answer', () => {
    initCondenser();
    const values = ANSWERS.map(() => '');
    values[0] = 'wrong entry here';
    const r = CASES.validateInfoIntegration(1, 'x', statsFor(values));
    const recheck = r.feedback.filter((f) => f.type === 'recheck');
    assert.ok(recheck.length > 0, 'wrong/empty keyed blanks produce re-check items');
    const firstHint = ANSWERS[0].hint.en;
    assert.ok(recheck.some((f) => f.message.includes(firstHint)), 'authored hint is surfaced');
    // No accept alternative may leak into any feedback line.
    const allMsgs = r.feedback.map((f) => f.message).join(' ').toLowerCase();
    for (const alt of ANSWERS[0].accept.en) {
        assert.ok(!allMsgs.includes(alt.toLowerCase()),
            `expected answer "${alt}" leaked into feedback`);
    }
});

test('gradeAnswerBlank: accents, case, substring, numeric tolerance and boundaries', () => {
    const accept = { accept: { en: ['dirty'], el: ['βρωμικ'] }, hint: { en: 'h', el: 'h' } };
    assert.equal(CASES.gradeAnswerBlank(accept, 'Very DIRTY coils'), 'correct');
    assert.equal(CASES.gradeAnswerBlank(accept, 'Βρώμικα'), 'correct');   // accent/case-folded
    assert.equal(CASES.gradeAnswerBlank(accept, 'clean'), 'wrong');
    assert.equal(CASES.gradeAnswerBlank(accept, '   '), 'empty');

    const num = { num: { value: 22, tol: 1 }, unit: 'bar', hint: { en: 'h', el: 'h' } };
    assert.equal(CASES.gradeAnswerBlank(num, '22 bar'), 'correct');
    assert.equal(CASES.gradeAnswerBlank(num, '23'), 'correct');       // within tolerance
    assert.equal(CASES.gradeAnswerBlank(num, '22,5'), 'correct');     // comma decimal
    assert.equal(CASES.gradeAnswerBlank(num, '16'), 'wrong');

    const range = { range: { min: 3, max: 4 }, unit: 'months', hint: { en: 'h', el: 'h' } };
    assert.equal(CASES.gradeAnswerBlank(range, 'every 3 months'), 'correct');
    assert.equal(CASES.gradeAnswerBlank(range, '12'), 'wrong');

    // A numeric accept alternative must match as a standalone number.
    const numericAccept = { accept: { en: ['4'], el: [] }, hint: { en: 'h', el: 'h' } };
    assert.equal(CASES.gradeAnswerBlank(numericAccept, '4 stations'), 'correct');
    assert.equal(CASES.gradeAnswerBlank(numericAccept, '45 stations'), 'wrong');
});

test('structured template WITHOUT answers falls back to filled-ratio-capped scoring', () => {
    initCondenser();
    // 2 of 12 fields filled with text that happens to hit requirement terms —
    // the cap must keep the score at/below the filled ratio.
    const fieldValues = new Array(12).fill('');
    fieldValues[0] = 'The condenser coils were dirty and the compressor was working against 22 bar of pressure today';
    fieldValues[1] = 'We told Mr. Stavros about the pressure reading and the airflow blockage at the intake area';
    const stats = {
        mode: 'structured', totalFields: 12, filledFields: 2, totalChecks: 0, checkedChecks: 0,
        fieldValues,
        fieldLabels: fieldValues.map((_, i) => `Blank ${i + 1}`),
        userText: fieldValues.filter(Boolean).join('\n'),
        // no `answers` — teacher-authored / custom-scene template
    };
    const r = CASES.validateInfoIntegration(1, fieldValues.join(' '), stats);
    assert.ok(r.score <= 2 / 12 + 1e-9, `filled-ratio cap: got ${r.score}`);
});

test("legacy plain-text path still grades on role-integration keywords (e2e contract)", () => {
    initCondenser();
    // The station's facts: each role's piece gives
    // the grader its terms (the mulch's 14 days and 30 %, the 12:00 to 3:00
    // lunch, the 3-month interval, the owner's 10-15 % on the bill).
    const good = 'We found mulch laid 14 days ago blocking 30% of the condenser intake, so the compressor works harder. '
        + 'We will clean the coils during the 12:00 to 3:00 lunch break, keep the 3-month service interval, '
        + 'and explain to Mr. Stavros and the owner, Elena Dimitriou, that the high pressure adds 10-15% to her bill.';
    const r = CASES.validateInfoIntegration(1, good,
        { mode: 'plain', totalFields: 5, filledFields: 5, totalChecks: 1, checkedChecks: 1 });
    assert.ok(r.score > 0, 'plain path produces a keyword-based score');
    assert.ok(!r.graded, 'plain path does not use the answers grader');
});
