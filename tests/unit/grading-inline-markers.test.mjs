/**
 * The grading mirror marks the report itself.
 *
 * The key column numbers its rows; the report beside it was one block of
 * prose. Screenshots from live use make the cost concrete: to check "3. System
 * pressure" a teacher had to count blanks by eye across both columns at once
 * — "very hard, if not impossible, when reading in parallel."
 *
 * answer-key.js's alignment walker always knew where each recovered value
 * sits in the report text; reconstructBlankSpans() now returns those
 * positions, buildMirror() carries them (aligned reports only), and the hub
 * wraps each value in a numbered, status-coloured inline marker that shares
 * its row number and glyph with the key row it answers.
 *
 * ONE walker serves both reconstructBlanks and the spans — the 125-case
 * corpus suite (grading-answer-key.test.mjs) pins that refactor; the suite here
 * pins the spans' own contract and the hub wiring.
 *
 * Fails against the unmodified tree: every case (7 of 7).
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');

function loadAnswerKey() {
    const ctx = { console, Math, JSON, Object, Array, String, Number, RegExp };
    ctx.globalThis = ctx;
    ctx.window = ctx;
    vm.createContext(ctx);
    vm.runInContext(read('ar-app/js/answer-match.js'), ctx);
    vm.runInContext(read('ar-app/js/answer-key.js'), ctx);
    return ctx.AnswerKey;
}

const AK = loadAnswerKey();

const TPL = [
    'CONDITION OF CONDENSER:',
    '• The cooling coils are ___',
    '• Debris blocking airflow: ___',
    '• System pressure: ___ bar (normal: 16-18 bar)',
].join('\n');

// As app.js serializes a filled template: values replace the inputs.
const REPORT = [
    'CONDITION OF CONDENSER:',
    '• The cooling coils are SDA',
    '• Debris blocking airflow: DDSA',
    '• System pressure: ___ bar (normal: 16-18 bar)',
].join('\n');

test('spans index the original report text', () => {
    const spans = AK.reconstructBlankSpans(TPL, REPORT);
    assert.ok(Array.isArray(spans));
    assert.equal(spans.length, 3);
    assert.equal(REPORT.slice(spans[0].start, spans[0].end), 'SDA');
    assert.equal(REPORT.slice(spans[1].start, spans[1].end), 'DDSA');
    assert.equal(spans[0].value, 'SDA');
    assert.equal(spans[1].value, 'DDSA');
});

test('an untouched blank keeps its span (the marker needs somewhere to land)', () => {
    const spans = AK.reconstructBlankSpans(TPL, REPORT);
    assert.equal(spans[2].value, '', "'___' reads back as empty, as it always did");
    assert.equal(REPORT.slice(spans[2].start, spans[2].end), '___',
        'but the span still covers the underscores');
});

test('spans agree with reconstructBlanks exactly', () => {
    const values = AK.reconstructBlanks(TPL, REPORT);
    const spans = AK.reconstructBlankSpans(TPL, REPORT);
    assert.deepEqual(spans.map((s) => s.value), values);
});

test('spans are ordered and non-overlapping', () => {
    const spans = AK.reconstructBlankSpans(TPL, REPORT);
    for (let i = 0; i < spans.length; i++) {
        assert.ok(spans[i].end >= spans[i].start);
        if (i > 0) assert.ok(spans[i].start >= spans[i - 1].end, 'monotonic');
    }
});

test('buildMirror carries spans for an aligned report', () => {
    const location = { writingTask: { scaffolding: { high: {
        template: TPL,
        answers: [
            { accept: { en: ['dirty', 'dusty'], el: ['βρώμικα'] } },
            { accept: { en: ['leaves', 'debris'], el: ['φύλλα'] } },
            { num: { value: 22, tol: 1 }, unit: 'bar' },
        ],
    } } } };
    const mirror = AK.buildMirror(location, REPORT, 'en');
    assert.equal(mirror.aligned, true);
    assert.equal(mirror.spans.length, 3);
    assert.equal(mirror.rows[0].status, 'wrong', 'SDA is not dirty/dusty');
    assert.equal(mirror.rows[2].status, 'empty');
});

test('an unaligned report carries NO spans', () => {
    const location = { writingTask: { scaffolding: { high: {
        template: TPL,
        answers: [null, null, null],
    } } } };
    const mirror = AK.buildMirror(location, 'free prose that never used the template', 'en');
    assert.ok(mirror, 'the key itself still renders');
    assert.equal(mirror.aligned, false);
    assert.equal(mirror.spans, null,
        'a marker on the wrong stretch of prose misleads worse than none');
});

test('the hub wraps each value in a numbered, status-classed marker', () => {
    const HUB = read('ar-app/hub.html');
    assert.match(HUB, /mirror\.aligned && Array\.isArray\(mirror\.spans\)/,
        'annotation is gated on certain alignment');
    assert.match(HUB, /<mark class="mc-rb \$\{mk\.cls\}"/,
        'the marker carries the key row\'s status class');
    assert.match(HUB, /<sup class="mc-rb-n" aria-hidden="true">\$\{i \+ 1\}<\/sup>/,
        'and the key row\'s number');
    assert.match(HUB, /\.mc-rb\.is-wrong/, 'with the key palette in the stylesheet');
});
