/**
 * Narrative-branching.js said reputation and customerTrust "drive the
 * outcome TEXT on the completion card"; the card stopped reading them.
 *
 * getNarrativeSummary() still computes narrativeOutcome and an English-only
 * outcomeDescription from the two narrative counters, and recordDecision()'s
 * comment presented that as what the completion card shows. Its only
 * consumer, app.js _renderCompletionSummary(), derives the Story Outcome tier
 * from the team's integration score (tiles.integration) with translated
 * comp.outcome.* strings — the block's own comment says the narrative
 * reputation defaults were replaced because they "told a team that wrote
 * nothing 'the customer is satisfied'" — and reads only totalDecisions /
 * scoredDecisions / optimalDecisions from the summary. No file reads
 * .narrativeOutcome or .outcomeDescription.
 *
 * The comment and the getNarrativeSummary docblock now say that. The
 * counters, the tier and the persisted record are deliberately left as they
 * are: three pins (narrative-branch-records, reflection-not-a-miss,
 * narrative-persists) assert on narrativeState and narrativeOutcome, and
 * the English paragraphs reach no screen, so there is no i18n defect to fix.
 *
 * Fails against the unmodified tree: cases 1 and 2 (2 of 3).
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
const NB = read('ar-app/js/narrative-branching.js');
const APP = read('ar-app/app.js');

/** The comment block above the reputation delta in recordDecision(). */
function deltaComment() {
    const end = NB.indexOf('const delta = isOptimal ? 10 : -10;');
    assert.notEqual(end, -1, 'the reputation delta moved');
    const start = NB.lastIndexOf('// NARRATIVE score', end);
    assert.notEqual(start, -1, 'the narrative-score label moved (narrative-branch-records pins it)');
    return NB.slice(start, end);
}

/** The docblock immediately above getNarrativeSummary(). */
function summaryDocblock() {
    const at = NB.indexOf('    getNarrativeSummary() {');
    assert.notEqual(at, -1, 'getNarrativeSummary moved');
    return NB.slice(NB.lastIndexOf('/**', at), at);
}

test('case 1: the delta comment no longer claims the card shows the narrative tier', () => {
    const c = deltaComment();
    assert.equal(/drive the outcome TEXT on the\s*\n?\s*\/\/ completion card/.test(c), false,
        'the comment still says reputation drives the completion-card text');
    assert.match(c, /integration score/, 'it must say where the card\'s tier really comes from');
    assert.match(c, /_renderCompletionSummary/, 'and point at the consumer');
});

test('case 2: the getNarrativeSummary docblock says what app.js reads from it', () => {
    const d = summaryDocblock();
    assert.match(d, /totalDecisions \/ scoredDecisions \/ optimalDecisions/);
    assert.match(d, /not displayed/);
});

test('case 3: the premise — the completion card reads counts only, and no file reads the tier', () => {
    const at = APP.indexOf('_renderCompletionSummary(teamTruth) {');
    assert.notEqual(at, -1, '_renderCompletionSummary moved');
    const fn = APP.slice(at, APP.indexOf('\n    }\n', APP.indexOf('narrativeSummary.totalDecisions', at)));
    assert.match(fn, /narrativeSummary\.optimalDecisions/);
    assert.match(fn, /narrativeSummary\.scoredDecisions/);
    assert.match(fn, /narrativeSummary\.totalDecisions/);
    assert.match(fn, /tiles\.integration/, 'the tier is keyed on the integration score');
    for (const field of ['narrativeOutcome', 'outcomeDescription', 'narrativeState']) {
        assert.equal(fn.includes('narrativeSummary.' + field), false,
            `the card reads narrativeSummary.${field}`);
    }
    // And nothing else in the app reads them either.
    for (const src of ['ar-app/app.js', 'ar-app/scene-viewer.html', 'ar-app/index.html',
                       'ar-app/js/cases-framework.js', 'ar-app/analytics/la-module.js']) {
        const s = read(src);
        assert.equal(/\.narrativeOutcome\b|\.outcomeDescription\b/.test(s), false,
            `${src} reads the narrative tier`);
    }
});
