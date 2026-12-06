/**
 * `scaffolding_level_assigned` was null in the research export while
 * `week_number` beside it was populated.
 *
 * week_number always had a fallback (extractWeekFromScenario). The scaffolding
 * column had none — and NOTHING in the app ever writes `scaffoldingLevel` or
 * `scaffoldingLevelPerSession` onto a session: firebase-service.js has no
 * scaffolding field at all, and trackScaffoldingLevelForSession — the method
 * the LA module names as the setter — has no callers anywhere. So the column
 * was empty in every table that read it from the session.
 *
 * Two tables were reported. It is three: the AR table, the PAPER table, and
 * the per-location table (which spelled it `|| null`).
 *
 * Scaffolding is a pure function of the week in the study design — weeks 0-3 HIGH,
 * 4-6 LOW — so the value was derivable from a column sitting in the same row
 * the whole time. That makes the empty column a lost experimental FACTOR, not a
 * cosmetic gap: an analyst cannot cross scaffolding with condition on a null column.
 *
 * The two arms also disagreed: the AR table consulted
 * scaffoldingLevelPerSession first, the PAPER table never did — two different
 * rules for one column in a 2x2 comparison.
 *
 * Run via:  cd tests && npm run test:unit
 */

import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
// Research-data-export.js was deleted as a superseded, unreachable
// duplicate. The scaffolding invariant it carried is real and still holds; it
// now lives in the TWO modules a page actually loads, and the tests below pin it
// there instead. That is a coverage upgrade, not a relaxation: the old
// assertions were proving the rule on code nobody could run.
const RAE = read('ar-app/analytics/research-analytics-export.js');
const DE = read('ar-app/analytics/data-export.js');
const CONFIG = read('ar-app/js/research-config.js');
const LA = read('ar-app/analytics/la-module.js');

// The real resolver, lifted, with ResearchConfig injectable so both the
// authoritative path and the standalone fallback are exercised.
function makeResolver({ withConfig = true } = {}) {
    const at = RAE.indexOf('getScaffoldingLevel(weekNumber) {');
    assert.notEqual(at, -1, 'getScaffoldingLevel must exist');
    const open = RAE.indexOf('{', at);
    let depth = 0, i = open, inStr = null, inLine = false, inBlock = false;
    for (; i < RAE.length; i++) {
        const c = RAE[i], next = RAE[i + 1];
        if (inLine) { if (c === '\n') inLine = false; continue; }
        if (inBlock) { if (c === '*' && next === '/') { inBlock = false; i++; } continue; }
        if (inStr) {
            if (c === '\\') { i++; continue; }
            if (c === inStr) inStr = null;
            continue;
        }
        if (c === '/' && next === '/') { inLine = true; i++; continue; }
        if (c === '/' && next === '*') { inBlock = true; i++; continue; }
        if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
        if (c === '{') depth++;
        else if (c === '}') { depth--; if (depth === 0) break; }
    }
    const method = RAE.slice(at, i + 1);

    // The real ResearchConfig mapping, also lifted rather than reimplemented.
    const cfgAt = CONFIG.indexOf('getScaffoldingLevel(weekNumber) {');
    const cfgEnd = CONFIG.indexOf('\n    },', cfgAt);
    const cfgBody = CONFIG.slice(cfgAt, cfgEnd + 6);

    const win = withConfig
        ? { ResearchConfig: new Function('console', `return ({ ${cfgBody} });`)({ warn() {} }) }
        : {};
    // eslint-disable-next-line no-new-func
    const obj = new Function('window', `return ({
        ${method}
    });`)(win);
    return (week) => obj.getScaffoldingLevel(week);
}

const resolve_ = makeResolver();

// The surviving resolver takes a WEEK, not a session. The deleted copy
// also honoured a recorded per-session level and normalised its case; both
// branches were provably dead (see "nothing ever writes the field" below), so
// the reachable modules never carried them. The cases below are rewritten to the
// contract that actually ships, and the call-site week derivation — the part
// that DOES still happen — is pinned separately underneath.

test('the column is populated from the week', () => {
    // The finding: every real session takes the week path, because nothing writes the field.
    assert.equal(resolve_(2), 'HIGH');
    assert.equal(resolve_(5), 'LOW');
});

test('the design boundary is respected on both sides', () => {
    for (const wk of [1, 2, 3]) {
        assert.equal(resolve_(wk), 'HIGH', `week ${wk} is a HIGH week`);
    }
    for (const wk of [4, 5, 6]) {
        assert.equal(resolve_(wk), 'LOW', `week ${wk} is a LOW week`);
    }
});

test('week 0 is HIGH, not out-of-range', () => {
    // The training scenario deliberately runs with full support so students
    // meet the HIGH writing UI before weeks 1-3. A naive `wk >= 1` guard —
    // or a falsy check on 0 — would have mislabelled it.
    assert.equal(resolve_(0), 'HIGH');
});

test('with no week at all the column stays null rather than guessing', () => {
    // An honest null beats inventing HIGH for a row whose week is unknown —
    // that would put a fabricated factor level into the dataset.
    assert.equal(resolve_(null), null);
    assert.equal(resolve_(undefined), null);
});

test('the week itself is derived at the CALL SITE, week 0 included', () => {
    // The resolver only maps week -> level. Recovering the week from a
    // scenarioId when the session did not record one happens where the row is
    // built, and it must use ?? rather than || — week 0 is a real week and
    // `||` sends it down the fallback path. The fix corrected all five derivations.
    const derivations = RAE.match(/\?\?\s*this\.extractWeekNumber\(/g) || [];
    assert.ok(derivations.length >= 4,
        `expected the week derivations to use ??, saw ${derivations.length}`);
    assert.ok(!/\|\|\s*this\.extractWeekNumber\(/.test(RAE),
        'a || here silently reclassifies every week-0 row');
});

test('the standalone fallback matches ResearchConfig exactly', () => {
    // The module can load on a surface without ResearchConfig, and the two
    // must not disagree — a mismatched fallback would produce a dataset whose
    // factor depends on which page exported it.
    const withoutConfig = makeResolver({ withConfig: false });
    // The range now includes the OUT-OF-RANGE inputs, which is where the
    // two paths used to disagree: ResearchConfig warns and defaults to 'HIGH'
    // for the live UI, the standalone fallback said 'LOW', and the export
    // therefore depended on whether ResearchConfig happened to be loaded.
    // Both are null outside 0-6 now, so every input agrees.
    for (const wk of [0, 1, 2, 3, 4, 5, 6, 7, 9, -1]) {
        assert.equal(withoutConfig(wk), resolve_(wk),
            `week ${wk} must resolve the same either way`);
    }
});

test('an out-of-range week exports NULL, never a fabricated level', () => {
    // ResearchConfig answers 'HIGH' for any week outside 0-6 because it serves
    // the live UI, where showing a student full scaffolding is the safe error.
    // An export has the opposite duty: a week nobody knows must not arrive in
    // the dataset wearing a real-looking factor level. Reachable through a
    // teacher-authored scenario id ending -07, or one that parses negative.
    for (const wk of [7, 9, 42, -1]) {
        assert.equal(resolve_(wk), null, `week ${wk} is not a study week`);
    }
    // And the in-range answers are untouched.
    assert.equal(resolve_(0), 'HIGH');
    assert.equal(resolve_(6), 'LOW');
    // Both reachable exporters carry the same range check.
    for (const [name, src] of [['research-analytics-export', RAE], ['data-export', DE]]) {
        assert.match(src, /if \(weekNumber < 0 \|\| weekNumber > 6\) return null;/,
            `${name} must range-check before delegating to ResearchConfig`);
    }
    // The live UI keeps its safe default — that split is deliberate.
    assert.match(CONFIG, /Defaulting to HIGH/,
        'ResearchConfig itself is unchanged: the UI still fails safe');
});

test('every reachable table derives the level, none reads a raw field', () => {
    const uses = RAE.match(/scaffolding_level: this\.getScaffoldingLevel\(/g) || [];
    assert.ok(uses.length >= 2, `expected the analysis tables to derive it, saw ${uses.length}`);
    assert.match(RAE, /const scaffoldingLevel = this\.getScaffoldingLevel\(/,
        'and the per-location/station tables');
    assert.match(DE, /scaffolding_level: this\._getScaffoldingLevel\(/,
        'data-export derives it too — two reachable copies, one rule');
    for (const [name, src] of [['research-analytics-export', RAE], ['data-export', DE]]) {
        assert.ok(!/scaffolding_level(_assigned)?: session\.scaffolding/.test(src),
            `${name} must not read the session field directly`);
    }
});

test('the premise — nothing ever writes the field', () => {
    // If a writer appears, the derivation becomes a fallback rather than the
    // only source, and the row deserves revisiting.
    assert.match(LA, /scaffoldingLevelPerSession: null, \/\/ Set via trackScaffoldingLevelForSession\(\)/,
        'the LA module still names a setter');
    const callers = [read('ar-app/app.js'), read('ar-app/analytics/firebase-service.js')].join('\n');
    assert.ok(!/trackScaffoldingLevelForSession\(/.test(callers),
        'and that setter still has no callers — which is why the column was empty');
    assert.ok(!/scaffolding/i.test(read('ar-app/analytics/firebase-service.js')),
        'the session doc written to Firestore carries no scaffolding field at all');
});

test('the SPSS labels do not invent a level that never occurs', () => {
    // It used to say "(high, medium, low)" with value labels 1 high 2 medium
    // 3 low. There is no medium level — ResearchConfig returns HIGH or LOW —
    // so an analyst following it would have written syntax for a category that
    // never occurs. The fix moved the generator into a file the dashboard loads,
    // which puts it within reach of the console; no button calls it.
    //
    // REWRITTEN. The case used to pin `scaffolding_level 1 'HIGH' 2 'LOW'.` —
    // numeric codes. The column is emitted as the STRING 'HIGH' / 'LOW'
    // (getScaffoldingLevel), and SPSS rejects numeric value labels on a string
    // variable, so the form the pin required was itself syntax an analyst
    // could not run. The intent — exactly two levels, no invented middle one —
    // is unchanged; the labels now quote the strings the CSV contains.
    assert.match(RAE, /exportSpssSyntax\(tableName = 'analysis_main'\)/,
        'the SPSS generator must be here, not in a module no page loads');
    assert.match(RAE, /scaffolding_level 'HIGH' '[^']+' 'LOW' '[^']+'\./);
    assert.ok(!/2 'medium'/.test(RAE), 'no invented middle level');
    assert.ok(!/'MEDIUM'/.test(RAE), 'no invented middle level, in either form');
    assert.ok(!/Assigned scaffolding level \(high, medium, low\)/.test(RAE));
});

test('the label discloses that the level comes from the week', () => {
    // An analyst must be able to tell a recorded level from an inferred one.
    assert.match(RAE, /scaffolding_level: 'Scaffolding for that week \(1-3 HIGH, 4-6 LOW\)'/,
        'the SPSS variable label states the derivation rule outright');
});

test('ResearchConfig is still the authority for the mapping', () => {
    assert.match(CONFIG, /return weekNumber <= 3 \? 'HIGH' : 'LOW';/,
        'if the design changes, it changes here first');
    for (const [name, src] of [['research-analytics-export', RAE], ['data-export', DE]]) {
        assert.match(src, /window\.ResearchConfig\.getScaffoldingLevel\(/,
            `${name} must consult it rather than only its own copy`);
    }
});
