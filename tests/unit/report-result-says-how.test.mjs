/**
 * The result screen and the end page say what the numbers are.
 *
 * A percentage such as "41%" beside "2 of 3 checked answers match" needs a reason, an expected answer
 * for the wrong and the empty blanks, and an end page that does not say "Solid work. Your report uses
 * the scene evidence well" over 15 empty blanks; a "26%" beside "2 of 5", "8 new words" after none was
 * used, and "51% / 17%" need explaining.
 *
 * What this file pins:
 *   1. A wrong or empty blank shows one answer its key accepts, in English (AnswerKey.firstAnswer); a
 *      matching blank shows none.
 *   2. When the percentage is not the count, one line says what it mixes in; when it is the count, no
 *      line.
 *   3. The end page's verdict reads the reports' own result first: the lowest station report score, and
 *      never above "a start" when a sent report left half its blanks or more empty.
 *   4. The stamp's word total says how many of the word lists' words the reports used.
 *   5. Every new text has its Greek.
 *
 * Run via:  cd tests && node --test unit/report-result-says-how.test.mjs
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { appSource, withMV } from './source.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..');
const read = (rel) => readFileSync(resolve(repo, rel), 'utf8');
const APP = appSource();
const I18N = read('ar-app/js/login-i18n.js');
const AK = new Function('window', 'module', read('ar-app/js/answer-match.js') + '\n' + read('ar-app/js/answer-key.js') + '\nreturn window.AnswerKey;')({}, { exports: {} });

/** One App method's source ("    name(" or "    static name("), as an object-literal member. */
function method(signature) {
    const at = APP.indexOf('\n    ' + signature);
    assert.notEqual(at, -1, signature);
    const open = APP.indexOf('{', at + 5 + signature.length - 1);
    let depth = 0;
    for (let i = open; i < APP.length; i++) {
        if (APP[i] === '{') depth++;
        else if (APP[i] === '}' && --depth === 0) return APP.slice(at + 5, i + 1).replace(/^static /, '');
    }
    assert.fail('unbalanced ' + signature);
}

function lift(signatures, statics = [], extra = {}) {
    const ctx = { console: { log() {}, warn() {} }, Math, JSON, Number, String, Set, Array, Object, isFinite, ...extra };
    ctx.window = ctx;
    withMV(vm.createContext(ctx));
    vm.runInContext('globalThis.MARSVETApp = {' + statics.map(method).join(',\n') + '};', ctx);
    vm.runInContext('globalThis.__app = {' + signatures.map(method).join(',\n') + '};', ctx);
    return { app: ctx.__app, ctx };
}

function loadCollabUI(lang = 'en') {
    const makeEl = () => ({ className: '', id: '', innerHTML: '', textContent: '', style: {}, dataset: {}, appendChild() {}, addEventListener() {} });
    const document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: makeEl,
        head: { appendChild() {} }, body: { appendChild() {} }, addEventListener() {} };
    const window = { document, app: { currentLanguage: lang }, LoginI18n: null, ConditionSystem: null, addEventListener() {} };
    const ctx = { window, document, console };
    withMV(vm.createContext(ctx));
    vm.runInContext(`${read('ar-app/js/collaboration-ui.js')}\nthis.__ui = window.CollabUI;`, ctx);
    return ctx.__ui;
}

const result = (score, bd) => ({ score, graded: 'answers', feedback: [], missingElements: [], breakdown: bd });

test('a wrong or empty blank shows a matching answer in English; a matching blank does not', () => {
    const blanks = [
        { label: 'The Calibration Checklist has', value: '4', status: 'correct', expected: '4' },
        { label: 'The Bureau-Tron 3000 error code is', value: 'READY', status: 'wrong', expected: 'teamwork-required' },
        { label: 'The empty frame on the wall is reserved for', value: '', status: 'empty', expected: 'team' },
    ];
    const bd = { factualCorrect: 1, factualTotal: 3, openEarned: 1, openTotal: 7, integrationMatched: 0, integrationTotal: 4 };
    const html = loadCollabUI().createIntegrationFeedback(result(0.21, bd), { blanks }).innerHTML;
    assert.match(html, /<li class="blank-wrong">[^]*“READY”[^]*does not match the scene[^]*<span class="blank-expected">A matching answer: “teamwork-required”<\/span>/);
    assert.match(html, /<li class="blank-empty">[^]*left empty[^]*<span class="blank-expected">A matching answer: “team”<\/span>/);
    assert.doesNotMatch(html.slice(html.indexOf('<li class="blank-right">'), html.indexOf('<li class="blank-wrong">')), /blank-expected/);
    const el = loadCollabUI('el').createIntegrationFeedback(result(0.21, bd), { blanks }).innerHTML;
    assert.match(el, /Μια απάντηση που ταιριάζει: «<span lang="en">teamwork-required<\/span>»/, 'the answer stays English in Greek mode');
});

test('one line says how the percentage is made when it is not the count, and none when it is', () => {
    const mixed = loadCollabUI().createIntegrationFeedback(result(0.41,
        { factualCorrect: 2, factualTotal: 3, openEarned: 0, openTotal: 7, integrationMatched: 1, integrationTotal: 4 }), { blanks: [] }).innerHTML;
    assert.match(mixed, /<div class="integration-score-how">The 41% mixes the checked answers \(most of it\) with how full your other answers are and how much of your teammates' information the report uses\.<\/div>/);
    const openOnly = loadCollabUI().createIntegrationFeedback(result(0.5,
        { factualCorrect: 2, factualTotal: 3, openEarned: 0, openTotal: 2, integrationMatched: 0, integrationTotal: 0 }), { blanks: [] }).innerHTML;
    assert.match(openOnly, /The 50% mixes the checked answers \(most of it\) with how full your other answers are\./);
    const countOnly = loadCollabUI().createIntegrationFeedback(result(2 / 3,
        { factualCorrect: 2, factualTotal: 3, openEarned: 0, openTotal: 0, integrationMatched: 0, integrationTotal: 0 }), { blanks: [] }).innerHTML;
    assert.doesNotMatch(countOnly, /integration-score-how/, '67% for 2 of 3 needs no line');
    const el = loadCollabUI('el').createIntegrationFeedback(result(0.41,
        { factualCorrect: 2, factualTotal: 3, openEarned: 0, openTotal: 7, integrationMatched: 1, integrationTotal: 4 }), { blanks: [] }).innerHTML;
    assert.match(el, /Το 41% συνδυάζει τις ελεγμένες απαντήσεις/);
});

test('the matching answer: the number with its unit, the range, or the key’s first wording', () => {
    assert.equal(AK.firstAnswer({ num: { value: 22, tol: 1 }, unit: 'bar' }), '22 bar');
    assert.equal(AK.firstAnswer({ range: { min: 3, max: 4 }, unit: 'months' }), '3–4 months');
    assert.equal(AK.firstAnswer({ accept: { en: ['worn', 'cracked'], el: ['φθαρμ'] } }), 'worn');
    assert.equal(AK.firstAnswer({ accept: { en: ['comm', 'communication'] } }), 'communication', 'a stem gives way to its word');
    assert.equal(AK.firstAnswer({ accept: { el: ['παγο'] } }), 'παγο');
    assert.equal(AK.firstAnswer(null), '');
    // Every keyed blank of the catalogue has one.
    const ctx = { window: {}, console };
    withMV(vm.createContext(ctx));
    for (const f of ['scenarios-shared.js', 'scenarios-hvac.js', 'scenarios-tourism.js']) vm.runInContext(read('ar-app/' + f), ctx);
    let n = 0;
    for (const bucket of Object.values(ctx.window.SCENARIOS_DATA)) {
        for (const sc of bucket.scenarios) {
            for (const loc of sc.locations || []) {
                const forms = (loc.writingTask && loc.writingTask.scaffolding) || {};
                for (const level of ['high', 'low']) {
                    for (const spec of (forms[level] && forms[level].answers) || []) {
                        if (!spec) continue;
                        n++;
                        assert.ok(AK.firstAnswer(spec).trim(), sc.id + ' ' + JSON.stringify(spec).slice(0, 80));
                    }
                }
            }
        }
    }
    assert.ok(n > 200, n + ' keyed blanks');
});

test('each checked blank carries its matching answer to the result', () => {
    const { app, ctx } = lift(['_checkedBlanks(stats, result) {']);
    ctx.AnswerKey = AK;
    ctx.CASES = { gradeAnswerBlank: (spec, v) => (v ? 'wrong' : 'empty') };
    const blanks = Array.from(app._checkedBlanks({
        answers: [null, { num: { value: 6, tol: 0.5 }, unit: '°C' }, { accept: { en: ['ice', 'iced'] } }],
        fieldValues: ['x', '9', ''], fieldLabels: ['a', 'Actual temperature', 'Coil condition'],
    }, { graded: 'answers' }));
    assert.deepEqual(blanks.map((b) => b.expected), ['6 °C', 'iced']);
});

function outcome(scenario) {
    const { app, ctx } = lift(['_reportOutcomeTier(teamTruth) {', '_safeTeamDrafts(teamTruth) {']);
    ctx.AnswerKey = AK;
    app.currentScenario = scenario;
    return (drafts) => app._reportOutcomeTier(drafts === null ? null : { drafts });
}

test('the end page’s verdict reads the reports: the lowest station score, and no praise over a half-empty form', () => {
    const tpl = 'Name: ___\nCode: ___\nNote: ___\nFrame: ___';
    const loc = { writingTask: { scaffolding: { high: { template: tpl } } } };
    const verdict = outcome({ locations: [loc, loc] });
    const full = 'Name: Ana\nCode: X1\nNote: ok\nFrame: team';
    const halfEmpty = 'Name: Ana\nCode: X1\nNote: ___\nFrame: ___';
    const d = (score, text = full) => ({ submitted: true, integrationScore: score, text });
    assert.equal(verdict([d(0.41), d(0.67)]), 'needs_improvement', 'p3: 41% and 67% is not "solid work"');
    assert.equal(verdict([d(0.85), d(0.9)]), 'exceptional');
    assert.equal(verdict([d(0.6), d(0.7)]), 'satisfactory');
    assert.equal(verdict([d(0.6), d(0.7, halfEmpty)]), 'needs_improvement', 'half the blanks empty: never above "a start"');
    assert.equal(verdict([d(0.2), d(0.9)]), 'challenging');
    assert.equal(verdict([d(0.85), null]), 'exceptional', 'a station not read does not count');
    assert.equal(verdict(null), null, 'nothing read: the caller keeps its own rule');
    assert.equal(verdict([]), null);
    // The summary asks it first, and a run alone keeps the neutral line.
    assert.match(APP, /const reportTier = tiles\.soloRun \? null : this\._reportOutcomeTier\(teamTruth\);\s*const outcomeTier = reportTier \|\| \(intgScore === null \? null/);
});

test('the stamp counts the word lists’ words the reports used, not the form’s own words', () => {
    const { app, ctx } = lift(['_completionVocabUsed(teamTruth) {', '_resolveLocationResponse(scenarioResponses, idx, teamTruth, submittedOnly = false) {',
        '_vocabularyUsed(text) {'], ['static _wordStem(word) {', 'static _sameWordFamily(a, b) {']);
    ctx.AnswerKey = AK;
    const tpl = 'Gasket condition: ___\nFan: ___';
    const loc = (terms) => ({ content: { vocabulary: terms.map((term) => ({ term })) }, writingTask: { scaffolding: { high: { template: tpl } } } });
    Object.assign(app, {
        currentScenario: { id: 's1', locations: [loc(['gasket', 'perished']), loc(['condenser'])] },
        responses: {},
        _sceneTermsLogged: () => [],
        _hasRealWrittenContent: () => true,
    });
    const truth = (a, b) => ({ drafts: [{ submitted: true, text: a }, { submitted: true, text: b }] });
    assert.equal(app._completionVocabUsed(truth('Gasket condition: ___\nFan: ___', 'Gasket condition: ___\nFan: ___')), 0,
        '"Gasket" in the form\'s own prose is not a word the team used');
    assert.equal(app._completionVocabUsed(truth('Gasket condition: perished gasket\nFan: ___', 'Gasket condition: ___\nFan: condenser fan')), 3);
    assert.equal(app._completionVocabUsed(null), null, 'no report to read');
    // The stamp uses it, and the stamp is painted again once the team's reports are read.
    assert.match(APP, /const vocabUsed = vocabCount \? this\._completionVocabUsed\(teamTruth \|\| null\) : null;/);
    assert.match(APP, /if \(teamTruth\) \{\s*try \{ this\._renderCompletionStamp\(teamTruth\); \}/);
});

test('every new text has its Greek in the student table', () => {
    for (const k of ['result.blank-expected', 'result.score-how', 'result.score-how-open', 'result.score-how-team',
        'comp.tilesHow', 'completion.n.vocabUsed.one', 'completion.n.vocabUsed.other']) {
        const at = I18N.indexOf(`'${k}':`);
        assert.notEqual(at, -1, k);
        const entry = I18N.slice(at, I18N.indexOf('},', at));
        assert.match(entry, /en: ['"][^'"]+/, k + ' English');
        assert.match(entry, /el: '[^']*[Ͱ-Ͽ][^']*'/, k + ' Greek');
    }
});

// Fails against the unmodified tree: 2 of 2.
test('the matching answer reads as the station writes it', () => {
    assert.equal(AK.firstAnswer({ range: { min: 10, max: 15 }, unit: '%' }), '10–15%');
    assert.equal(AK.firstAnswer({ num: { value: 6, tol: 0 }, unit: '/8' }), '6/8');
    const station = { clue: { en: 'Joint J7 is oxidised. Mr Harrington signed for floor 3.' }, answers: ['harrington'] };
    assert.equal(AK.firstAnswer({ accept: { en: ['harrington'] } }, station), 'Harrington');
    assert.equal(AK.firstAnswer({ accept: { en: ['oxidis'] } }, station), 'oxidised');
    assert.equal(AK.firstAnswer({ accept: { en: ['copper'] } }, station), 'copper', 'a word the station lacks stays');
});

test('the result list writes it with the words of the open station', () => {
    const src = read('ar-app/app.js');
    const at = src.indexOf('    _checkedBlanks(stats, result) {');
    const body = src.slice(at, src.indexOf('\n    }\n', at) + 6);
    const app = new Function('window', `return new (class { ${body} })();`)({
        AnswerKey: AK, CASES: { gradeAnswerBlank: () => 'wrong' } });
    app.currentScenario = { locations: [{}, { clue: { en: 'Booked by Mr Harrington.' } }] };
    app.currentLocationIndex = 1;
    const [blank] = app._checkedBlanks({ answers: [{ accept: { en: ['harrington'] } }], fieldValues: ['Smith'], fieldLabels: ['Guest'] },
        { graded: 'answers' });
    assert.equal(blank.expected, 'Harrington');
});
