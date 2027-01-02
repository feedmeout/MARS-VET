/**
 * A temperature is written one way everywhere: 6°C.
 *
 * The texts wrote 6°C about 380 times and 6 °C about 200 times, often both in
 * one station: the card said one, the sentence in the scene and the expected
 * answer the other. Without the space the line never breaks between the number
 * and its unit.
 *
 * What a student types may have the space: js/answer-match.js reads both.
 * Left out on purpose: the pictures of the stations, which are printed on the
 * cards that the camera reads, and the researchers' register of changes
 * (analytics/export-seams.js), which quotes what students write.
 *
 * Fails against the unmodified tree: 2 of 3 (the keys took both forms already).
 *
 * Run via:  cd tests && node --test unit/degrees-are-written-one-way.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ar-app');
const read = (rel) => readFileSync(join(app, rel), 'utf8');
const AK = new Function('window', 'module', read('js/answer-match.js') + '\n' + read('js/answer-key.js') + '\nreturn window.AnswerKey;')({}, { exports: {} });

/** The .js and .html files of the site that hold texts for a person. */
function pages(dir = app) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        const path = join(dir, e.name);
        if (e.isDirectory()) return /^(vendor|images|fonts)$/.test(e.name) ? [] : pages(path);
        return /\.(js|html)$/.test(e.name) ? [path] : [];
    }).filter((p) => !p.endsWith('export-seams.js'));
}

test('no text puts a space between a number, or a blank, and °C', () => {
    const spaced = [];
    for (const path of pages()) {
        readFileSync(path, 'utf8').split('\n').forEach((line, i) => {
            if (/^\s*(\/\/|\/?\*)/.test(line)) return;              // a comment
            const text = line.replace(/(^|\s)\/\/ .*$/, '');
            for (const m of text.matchAll(/(?:[\d_]|['"`}])(?:[ \u00a0\u202f]|&nbsp;)+°C/g)) {
                spaced.push(`${relative(app, path)}:${i + 1} ${text.slice(Math.max(0, m.index - 25), m.index + 12).trim()}`);
            }
        });
    }
    assert.deepEqual(spaced, []);
});

test('the expected answers are written the same way, the other units as before', () => {
    const text = (unit) => [AK.expectedText({ num: { value: 6, tol: 0.5 }, unit }, 'en'), AK.firstAnswer({ range: { min: 2, max: 4 }, unit })];
    assert.deepEqual(text('°C'), ['6°C (±0.5)', '2–4°C']);
    assert.deepEqual(text('%'), ['6% (±0.5)', '2–4%']);
    assert.deepEqual(text('minutes'), ['6 minutes (±0.5)', '2–4 minutes']);
});

test('a student may type it either way', () => {
    const spec = { num: { value: 6, tol: 0.5 }, unit: '°C' };
    for (const typed of ['6°C', '6 °C', '6 C', '6 degrees', '6']) assert.equal(AK.gradeBlank(spec, typed), 'correct', typed);
    assert.equal(AK.gradeBlank(spec, '8 °C'), 'wrong');
});
