/**
 * The fixed inputs every golden file in this folder is computed from, and the
 * one way to compare a run with its golden file.
 *
 * Each CSV writer and HTML escaper in the app is run over the same values:
 * the missing ones, numbers (negative, fractional, NaN, the infinities),
 * booleans, and text carrying every character one of them treats specially
 * (& < > " ' , ; CR LF tab, the formula starters = + - @, a leading tab or CR),
 * Greek and an emoji. Its outputs are written as JSON and compared with the
 * committed file byte for byte, so a change that merges these copies into one
 * shared helper shows exactly which output, for which input, it changed.
 *
 * Add an input only at the end: the labels are the keys of every golden file.
 * To rewrite the goldens on purpose, run the test with UPDATE_GOLDENS=1 and
 * say in the pull request which outputs changed and why.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { strict as assert } from 'node:assert';

export const INPUTS = [
    ['null', null],
    ['undefined', undefined],
    ['number 0', 0],
    ['number 42', 42],
    ['number -3', -3],
    ['number 3.5', 3.5],
    ['number -0.25', -0.25],
    ['number NaN', NaN],
    ['number Infinity', Infinity],
    ['number -Infinity', -Infinity],
    ['boolean true', true],
    ['boolean false', false],
    ['empty string', ''],
    ['plain text', 'plain text'],
    ['ampersand', 'Tom & Jerry'],
    ['angle brackets', '<b>bold</b>'],
    ['script tag', '<script>alert("x")</script>'],
    ['double quote', 'say "hi"'],
    ['single quote', "it's"],
    ['attribute breakout', '" onmouseover="alert(1)'],
    ['already escaped', '&amp; &lt;'],
    ['comma', 'a,b'],
    ['semicolon', 'a;b'],
    ['CR inside', 'line1\rline2'],
    ['LF inside', 'line1\nline2'],
    ['CRLF inside', 'line1\r\nline2'],
    ['tab inside', 'a\tb'],
    ['leading =', '=SUM(A1:A2)'],
    ['leading +', '+1'],
    ['leading -', '-1'],
    ['leading @', '@cmd'],
    ['leading tab', '\tx'],
    ['leading CR', '\rx'],
    ['space then =', ' =1'],
    ['numeric text', '42'],
    ['negative numeric text', '-3'],
    ['padded numeric text', ' 7 '],
    ['exponent text', '1e3'],
    ['Greek', 'Καλημέρα, κόσμε'],
    ['emoji', 'team 🚀 "go"'],
    ['everything', '=HYPERLINK("http://x","<click>"), & \'more\'\n'],
    ['array', ['a', 'b']],
    ['object', { a: 1 }],
];

/** What `f` gives for each input, by label; a throw is recorded as { throws }. */
export function outputs(f) {
    const out = {};
    for (const [label, value] of INPUTS) {
        try {
            const r = f(value);
            out[label] = r === undefined ? { returns: 'undefined' } : r;
        } catch (e) {
            out[label] = { throws: `${e.name}: ${e.message}` };
        }
    }
    return out;
}

/**
 * Compare `data` with the golden file at `url`, byte for byte. With
 * UPDATE_GOLDENS=1 the file is written instead, unless `frozen`: a frozen
 * golden is only ever compared (it is written once, when it does not exist).
 */
export function matchGolden(url, data, { frozen = false } = {}) {
    const text = JSON.stringify(data, null, 2) + '\n';
    const update = process.env.UPDATE_GOLDENS === '1' && !frozen;
    if (update || !existsSync(url)) {
        writeFileSync(url, text);
        if (!update) assert.fail(`${url.pathname}: golden file written; commit it and run again`);
        return;
    }
    const want = readFileSync(url, 'utf8');
    if (text === want) return;
    // Name the first entry that differs, then fail on the whole text.
    const old = JSON.parse(want);
    for (const id of new Set([...Object.keys(old), ...Object.keys(data)])) {
        assert.deepEqual(data[id], old[id], `${id}: differs from the golden file`);
    }
    assert.equal(text, want, 'the golden file differs in formatting or order');
}
