/**
 * The gradebook CSV (exportGrades) guards against formula injection.
 *
 * data-export.js escapeCSV and research-analytics-export.js formatExport both
 * prefix a value beginning with = + - @ (or a leading tab/CR) with an apostrophe,
 * because Excel and Sheets evaluate such a cell as a formula; quoting it does not
 * help. exportGrades applies the same guard, through a local `inert()` helper, to
 * its three free-text cells (team name, grade string, grader), after the
 * quote-doubling the pin expects. session.teamName is stamped client-side by
 * la-module startSession from the student's device state, and the grade string is
 * teacher free text, so `=HYPERLINK(...)` in either would run on open. The
 * likelihood in a classroom is low, but the project's convention applies to every
 * research export.
 *
 * exportGrades contains `/"/g` regex literals, which the brace-matcher misreads
 * (see the operations notes), so the helper is extracted on its own and the row
 * assembly is pinned statically.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSource } from './page-source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const TD = readSource(resolve(repo, 'ar-app/analytics/teacher-dashboard.html'), 'utf8');
const DX = readSource(resolve(repo, 'ar-app/analytics/data-export.js'), 'utf8');

/** Comments quote the old behaviour; assertions must not read prose. */
const code = (src) => src
    .replace(/^[ \t]*\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');

const fn = () => {
    const body = code(TD);
    const at = body.indexOf('async function exportGrades() {');
    assert.notEqual(at, -1, 'exportGrades must still exist');
    return body.slice(at, body.indexOf('function recalculateGrades()', at));
};

test('the guard is the same character class the research exports use', () => {
    const m = fn().match(/const inert = \(s\) => \((\/\^\[[^\]]+\]\/)\.test\(s\) \? "'" \+ s : s\);/);
    assert.ok(m, 'exportGrades must define the inert() guard');
    const ours = m[1];
    assert.ok(DX.includes(`if (${ours}.test(str)) str = "'" + str;`),
        'the character class must match data-export.js escapeCSV');
});

test('the helper neutralises a formula and leaves ordinary names alone', () => {
    const m = fn().match(/const inert = (\(s\) => \(.*\));/);
    assert.ok(m);
    // eslint-disable-next-line no-new-func
    const inert = new Function(`return ${m[1]};`)();
    assert.equal(inert('=HYPERLINK("http://x","Team")'), '\'=HYPERLINK("http://x","Team")');
    assert.equal(inert('+1'), '\'+1');
    assert.equal(inert('-cmd'), '\'-cmd');
    assert.equal(inert('@SUM(1)'), '\'@SUM(1)');
    assert.equal(inert('Team Alpha'), 'Team Alpha');
    assert.equal(inert('A'), 'A');
});

test('every free-text cell in the row goes through the guard', () => {
    const body = fn();
    assert.match(body, /inert\(String\(m\.teamName\)\.replace\(\/"\/g, '""'\)\)/, 'team name');
    assert.match(body, /inert\(hand\.grade\.replace\(\/"\/g, '""'\)\)/, 'teacher grade');
    assert.match(body, /inert\(String\(hand\.gradedBy\)\.replace\(\/"\/g, '""'\)\)/, 'grader');
});

test('the quote-doubling is still there, and still keyed on teamName', () => {
    // The formula guard is applied AFTER the doubling, so the quote pin keeps
    // matching and a leading quote is never mistaken for a formula prefix.
    assert.match(fn(), /String\(m\.teamName\)\.replace\(\/"\/g, '""'\)/);
});
